import {
  ballInHand,
  beyondArc,
  blockedBall,
  CHARGE_RATE,
  contestOf,
  COURT,
  COURT_STATE_TYPE,
  CourtEvent,
  CourtPhase,
  createRng,
  DRIVE_SPOT,
  DUNK_RELEASE,
  dunkLaunch,
  FINAL_SECONDS,
  GAME_TO,
  GRAB_RANGE,
  HOOP,
  hoopHeading,
  inDunkRange,
  INTERCEPT_RANGE,
  JOIN_PAD,
  JUMP_SPEED,
  launch,
  LEAVE_PAD,
  LONG_SHOT,
  LOOSE_SECONDS,
  OFFENSE_SPOTS,
  onCourt,
  outOfBounds,
  PASS_WINDUP,
  passTicks,
  PER_SIDE,
  PRIZE,
  PRIZE_EFFORT,
  PropKind,
  REACH,
  ResultFlag,
  SHOT_CLOCK,
  HoopShot,
  shotWindow,
  SIDES,
  sideSlots,
  SLOTS,
  startFlight,
  STEAL_RANGE,
  stepFlight,
  teammatesOf,
  teamOf,
  TICK_DT,
  type CourtPass,
  type CourtShot,
  type CourtStateMessage,
  type Flight,
  type Launch,
  type Rng,
  type Simulation,
  type Wallet,
} from '@game/shared';

/** What the court needs from the room: the regulars are pedestrians it posts and steers, and the prize is cash. */
export interface CourtHooks {
  post(x: number, z: number, yaw: number, look: number): number;
  steer(id: number, x: number, z: number, yaw: number, y?: number): void;
  isAlive(id: number): boolean;
  wallet: Pick<Wallet, 'give'>;
}

const SECOND = Math.round(1 / TICK_DT);
/** A regular who was hurt off the court is back this long later. */
const REGULAR_RETURN_TICKS = 45 * SECOND;
/** Where a regular waits while a player has their slot: just off each sideline, slot by slot. */
const BENCH = [0, 1, 2, 3, 4, 5].map((slot) => ({ x: COURT.x + (teamOf(slot) ? 1 : -1) * (COURT.width / 2 + 1.2), z: COURT.z + 3.6 - (slot % PER_SIDE) * 1.5 }));
/** Where each slot's regular first stands. */
const START = [
  { x: COURT.x - 2.7, z: COURT.z + 0.7 },
  { x: COURT.x - 4.2, z: COURT.z + 3.4 },
  { x: COURT.x - 1.2, z: COURT.z - 2.4 },
  { x: COURT.x + 2.7, z: COURT.z + 3.8 },
  { x: COURT.x + 4.2, z: COURT.z + 1.2 },
  { x: COURT.x + 1.2, z: COURT.z - 1.8 },
] as const;
/**
 * Seconds a player with the ball has before the guard first reaches in. The old game gave 1.15 s, which with a network
 * round trip left too little time to charge a long shot standing still (the window's centre needs up to 1.2 s of charge).
 */
const FIRST_REACH = 2.2;
/** Seconds into a possession (or after a catch) before anyone can reach in for the ball. */
const STEAL_GRACE = 0.8;
/** Seconds a player's reach takes before they can reach again (a miss leaves them a step behind). */
const REACH_COOLDOWN = 1;
/** A regular who was passed the ball by a player holds it this long before shooting, so the player can call for it back. */
const GIVE_AND_GO = 1.2;
/** A regular feeds an open player on their side this long after catching (or getting) the ball. */
const FEED = 1;
/** After a make, seconds before the other side takes it out (the ball drops through the net first). */
const MADE_PAUSE = 0.7;
/** The share of a jump shot a regular in a shooter's face blocks, and of a dunk one under the rim blocks. */
const BLOCK_CHANCE = { shot: 0.16, dunk: 0.22 } as const;
/** Seconds after the release a regular's block meets the ball (a dunk's: at its release over the rim). */
const BLOCK_AT = 0.15;
/** Passes a side of regulars makes before somebody has to shoot. */
const MAX_PASSES = 3;
/** The radius (m) around the court within which players get its state. */
export const COURT_VIEW_RADIUS = 80;

const GRAVITY = 9.81;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const turnTo = (from: number, to: number, max: number): number => from + clamp(Math.atan2(Math.sin(to - from), Math.cos(to - from)), -max, max);

interface Regular {
  id: number;
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  /** Tick their jump left the floor, 0 on the ground. */
  jumpAt: number;
  /** Tick a replacement walks on after this one was hurt, 0 while they're fine. */
  back: number;
}

/** Someone on the court as the game sees them: a player or a regular. */
interface Actor {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  /** How high their feet are off the floor (in a jump). */
  air: number;
  human: boolean;
}

/** What a regular with the ball means to do with it. */
type Plan = 'shoot' | 'drive' | 'pass';

/**
 * Server side of Harbor Key basketball (shared/leisure/basketball): three on three on a half court, to 21. Players join
 * with Use on the court and leave with Use again (or by walking off), taking a slot from its court regular, who waits
 * by the bench. The regulars play the rest: on offence they spread out, take the ball back past the arc, shoot when
 * open, drive when the lane is clear, pass to the open man and feed players on their side; on defence they play
 * man-to-man, contest and block shots, reach for steals and crash the boards. With nobody playing, the six regulars
 * keep a game going on their own.
 */
export class Basketball {
  /** Player ids by slot (side * 3 + k), 0 where the regular plays. */
  readonly players: number[] = new Array<number>(SLOTS).fill(0);
  readonly scores: [number, number] = [0, 0];
  /** Points each slot's player scored or passed for (the prize needs PRIZE_EFFORT). */
  private readonly earned: number[] = new Array<number>(SLOTS).fill(0);
  private readonly regulars: Regular[];
  private readonly rng: Rng;
  turn = 0;
  phase: CourtPhase = CourtPhase.Held;
  /** The slot with the ball (or that shot it, or is being passed it), on the side whose turn it is. */
  holderSlot = 0;
  charge = 0;
  /** How hard the holder is guarded right now (0..1). */
  contest = 0;
  /** Seconds left on the shot clock. */
  clock = SHOT_CLOCK;
  /** True once this possession has had the ball past the arc. */
  cleared = false;
  private holding = false;
  /** Tick the current phase began (for a holder, when they got the ball). */
  private since = 0;
  /** No reaching in before this tick. */
  private graceUntil = 0;
  private attempt = 0;
  private passes = 0;
  private events = 0;
  /** Games finished (serials the final score). */
  private finals = 0;
  /** Possessions so far (deals the regulars' spots out differently each time). */
  private possessions = 0;
  /** Passes this possession. */
  private passCount = 0;
  private shot: CourtShot | null = null;
  private flight: Flight | null = null;
  /** The slot that shot the ball in the air (for the result), and when a make went through. */
  private shooterSlot = 0;
  private madeAt = -1;
  /** The side that touched the ball last (out of bounds goes to the other). */
  private lastTouch = 0;
  /** A regular's block planned at the release: who, and the tick it meets the ball. */
  private blockPlan: { slot: number; at: number } | null = null;
  private pass: CourtPass | null = null;
  /** The slot that threw the pass in the air. */
  private passFrom = 0;
  /** Whether a regular in this pass's lane gets a hand to it. */
  private passLuck = false;
  /** The slot whose pass the holder caught this possession (for assists), -1 for none. */
  private assist = -1;
  /** The slot that passed the holder the ball this possession, if it was a player (the regular then shoots a give-and-go). */
  private fedBy = -1;
  /** A player who called for the ball back while their pass to a regular was in the air: a one-two on the catch. */
  private callBack = -1;
  /** A player who called for the ball from the regular holding it. */
  private call = -1;
  private resolved = false;
  private result: CourtStateMessage['result'] = null;
  private event: CourtStateMessage['event'] = null;
  private final: CourtStateMessage['final'] = null;
  /** A regular's reach for a player's ball: who, and how far into it. */
  private reach: { slot: number; age: number } | null = null;
  /** Seconds into the hold before the guard may reach again. */
  private reachReady = FIRST_REACH;
  /** The tick each slot's player may next reach in, and their Fire and pass buttons last input (edges). */
  private readonly reachAt: number[] = new Array<number>(SLOTS).fill(0);
  private readonly fireDown: boolean[] = new Array<boolean>(SLOTS).fill(false);
  private readonly passDown: boolean[] = new Array<boolean>(SLOTS).fill(false);
  /** What the regular with the ball means to do. */
  private plan: Plan = 'shoot';
  /** A defender a regular's drive got past: slowed until the tick. */
  private beaten: { slot: number; until: number } | null = null;
  /** Tick this possession began (the off-ball regulars rotate spots as it goes on). */
  private possessionAt = 0;
  /** How close (m) the regulars play the ball this touch: some touches they crowd it, some they give a step. */
  private tight = 1;
  private tick = 0;

  constructor(
    private sim: Simulation,
    private hooks: CourtHooks,
    seed = 0x6b5c,
  ) {
    this.rng = createRng(seed);
    this.regulars = START.map((p, slot) => ({ id: hooks.post(p.x, p.z, 0, this.look(slot)), x: p.x, z: p.z, yaw: 0, vx: 0, vz: 0, jumpAt: 0, back: 0 }));
    this.possession(0);
    this.cleared = true;
  }

  private look(slot: number): number {
    return SIDES[teamOf(slot)]!.looks[slot % PER_SIDE]!;
  }

  /** The player's slot, or -1. */
  slotOf(id: number): number {
    return id ? this.players.indexOf(id) : -1;
  }

  /** The player's side, or -1. */
  sideOf(id: number): number {
    const slot = this.slotOf(id);
    return slot < 0 ? -1 : teamOf(slot);
  }

  isPlaying(id: number): boolean {
    return this.slotOf(id) >= 0;
  }

  /** Who plays a slot: its player, else its regular (0 while sidelined). */
  private idAt(slot: number): number {
    return this.players[slot] || this.regulars[slot]!.id;
  }

  /** Use on the court: join (the side with fewer players), or leave if already playing. */
  use(id: number, tick: number): void {
    this.tick = tick;
    const mine = this.slotOf(id);
    if (mine >= 0) return this.leave(mine);
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || Math.abs(p.y - COURT.y) > 0.52 || !onCourt(p.x, p.z, JOIN_PAD)) return;
    const count = (side: number): number => sideSlots(side).filter((s) => this.players[s]).length;
    const order = count(1) < count(0) ? [1, 0] : [0, 1];
    let slot = -1;
    for (const side of order) {
      slot = sideSlots(side).find((s) => !this.players[s]) ?? -1;
      if (slot >= 0) break;
    }
    if (slot < 0) return;
    // The regulars' own game doesn't carry over: the first player starts a new one, with the ball.
    const first = this.players.every((v) => v === 0);
    this.players[slot] = id;
    this.earned[slot] = 0;
    this.fireDown[slot] = false;
    this.passDown[slot] = false;
    this.reachAt[slot] = 0;
    if (first) {
      this.scores.fill(0);
      this.final = null;
      this.possession(teamOf(slot), slot);
    } else if (this.phase === CourtPhase.Held && this.holderSlot === slot) {
      // Their regular had the ball: it's theirs now.
      this.since = this.tick;
      this.charge = 0;
      this.holding = false;
    }
  }

  /** A player who left the game (or the server). */
  remove(id: number): void {
    const slot = this.slotOf(id);
    if (slot >= 0) this.leave(slot);
  }

  private leave(slot: number): void {
    this.players[slot] = 0;
    this.earned[slot] = 0;
    if (this.call === slot) this.call = -1;
    if (this.callBack === slot) this.callBack = -1;
    // Their regular takes the ball if it was theirs (from the bench, so it stays with the side).
    if (this.phase === CourtPhase.Held && this.holderSlot === slot) {
      this.charge = 0;
      this.holding = false;
      this.since = this.tick;
    }
  }

  /** True while `id` holds the ball. */
  private holds(id: number): boolean {
    return this.phase === CourtPhase.Held && this.players[this.holderSlot] === id;
  }

  /**
   * Each input a playing player sends. With the ball, holding Fire charges their shot and letting go shoots (or dunks,
   * under the rim), once the possession has been taken back past the arc. On defence, pressing Fire reaches for the ball.
   */
  fire(id: number, down: boolean, tick: number): void {
    this.tick = tick;
    const slot = this.slotOf(id);
    if (slot < 0) return;
    const press = down && !this.fireDown[slot];
    this.fireDown[slot] = down;
    if (this.holds(id)) {
      if (!this.cleared) {
        this.charge = 0;
        this.holding = false;
        return;
      }
      if (down) {
        this.holding = true;
        this.charge = Math.min(1, this.charge + CHARGE_RATE * TICK_DT);
      } else if (this.holding) {
        const p = this.sim.players.get(id);
        if (p) this.release(p.x, p.y, p.z, p.yaw, this.charge, false);
      }
      return;
    }
    if (press && teamOf(slot) !== this.turn) this.playerReach(slot);
  }

  /**
   * The pass button (an edge on `down`): pass to the teammate we face if it's ours, call for it from the regular who
   * has it, or, while our own pass to a regular is in the air, call for it straight back (a one-two).
   */
  passInput(id: number, down: boolean, tick: number): void {
    this.tick = tick;
    const slot = this.slotOf(id);
    if (slot < 0) return;
    const press = down && !this.passDown[slot];
    this.passDown[slot] = down;
    if (!press || teamOf(slot) !== this.turn) return;
    if (this.phase === CourtPhase.Pass && this.passFrom === slot && !this.players[this.holderSlot]) {
      this.callBack = slot;
      return;
    }
    if (this.phase !== CourtPhase.Held) return;
    if (this.holderSlot === slot) {
      if (this.holding) return;
      const target = this.passTarget(slot);
      if (target >= 0) this.passTo(target);
    } else if (!this.players[this.holderSlot]) this.call = slot;
  }

  /** The teammate a player passes to: the one most squarely in front of them, of those on the court. */
  private passTarget(slot: number): number {
    const me = this.actor(slot);
    if (!me) return -1;
    let best = -1;
    let score = -Infinity;
    for (const s of teammatesOf(slot)) {
      const a = this.actor(s);
      if (!a) continue;
      const to = Math.atan2(-(a.x - me.x), -(a.z - me.z));
      const c = Math.cos(to - me.yaw);
      if (c > score) {
        score = c;
        best = s;
      }
    }
    return best;
  }

  private elapsed(): number {
    return (this.tick - this.since) * TICK_DT;
  }

  /** A slot's actor: their player, or their regular (null while the regular is sidelined). */
  private actor(slot: number): Actor | null {
    const id = this.players[slot]!;
    if (id) {
      const p = this.sim.players.get(id);
      return p ? { id, x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: p.vx, vz: p.vz, air: Math.max(0, p.y - COURT.y), human: true } : null;
    }
    const r = this.regulars[slot]!;
    if (!r.id) return null;
    const air = this.regularAir(r);
    return { id: r.id, x: r.x, y: COURT.y + air, z: r.z, yaw: r.yaw, vx: r.vx, vz: r.vz, air, human: false };
  }

  /** How high a regular's jump has them (m). */
  private regularAir(r: Regular): number {
    if (!r.jumpAt) return 0;
    const t = (this.tick - r.jumpAt) * TICK_DT;
    return Math.max(0, JUMP_SPEED * t - 0.5 * GRAVITY * t * t);
  }

  /** A regular jumps (to block, contest or rebound), unless they're already in the air. */
  private jump(slot: number): void {
    const r = this.regulars[slot]!;
    if (this.players[slot] || !r.id || (r.jumpAt && this.regularAir(r) > 0)) return;
    if (r.jumpAt && this.tick - r.jumpAt < (2 * JUMP_SPEED) / GRAVITY / TICK_DT + 6) return;
    r.jumpAt = this.tick;
  }

  /** The other side's actors on the court. */
  private defenders(): { slot: number; a: Actor }[] {
    const out: { slot: number; a: Actor }[] = [];
    for (const slot of sideSlots(1 - this.turn)) {
      const a = this.actor(slot);
      if (a) out.push({ slot, a });
    }
    return out;
  }

  /**
   * The side gets the ball: given to `slot`, else to a player on the side, else to whoever can take it. A new
   * possession has to take the ball back past the arc, and gets a fresh shot clock.
   */
  private possession(side: number, slot = -1): void {
    if (!this.final && this.scores.some((s) => s >= GAME_TO)) return this.finish();
    const slots = sideSlots(side);
    const pick = slot >= 0 && this.actor(slot) ? slot : (slots.find((s) => this.players[s] && this.actor(s)) ?? slots.find((s) => this.actor(s)) ?? slots[0]!);
    this.turn = side;
    this.holderSlot = pick;
    // A car knocked the hoop over mid-game: it's back up for the next possession.
    this.sim.restoreKind(PropKind.Hoop);
    this.phase = CourtPhase.Held;
    this.shot = null;
    this.flight = null;
    this.blockPlan = null;
    this.charge = 0;
    this.holding = false;
    this.since = this.tick;
    this.graceUntil = this.tick + Math.round(STEAL_GRACE * SECOND);
    this.reach = null;
    this.reachReady = FIRST_REACH;
    this.assist = -1;
    this.fedBy = -1;
    this.callBack = -1;
    this.call = -1;
    this.clock = SHOT_CLOCK;
    this.cleared = false;
    this.passCount = 0;
    this.possessions++;
    this.possessionAt = this.tick;
    this.beaten = null;
    this.lastTouch = side;
    this.choosePlan();
  }

  /** The side keeps the ball with `slot` (an offensive rebound): no clearing it, and the shot clock starts again. */
  private keep(slot: number): void {
    this.holderSlot = slot;
    this.phase = CourtPhase.Held;
    this.shot = null;
    this.flight = null;
    this.blockPlan = null;
    this.charge = 0;
    this.holding = false;
    this.since = this.tick;
    this.graceUntil = this.tick + Math.round(STEAL_GRACE * SECOND);
    this.reach = null;
    this.reachReady = FIRST_REACH;
    this.assist = -1;
    this.fedBy = -1;
    this.call = -1;
    this.clock = SHOT_CLOCK;
    this.passCount = 0;
    this.lastTouch = this.turn;
    this.choosePlan();
  }

  private news(kind: CourtEvent, side: number, by: number): void {
    this.event = { serial: ++this.events & 0xffff, kind, side, by };
  }

  private passTo(to: number): void {
    const from = this.holderSlot;
    const a = this.actor(from);
    const b = this.actor(to);
    if (!a || !b) return;
    this.pass = {
      serial: ++this.passes & 0xffff,
      from: this.idAt(from),
      to: this.idAt(to),
      tick: this.tick,
      ticks: passTicks(Math.hypot(b.x - a.x, b.z - a.z)),
    };
    this.phase = CourtPhase.Pass;
    this.passFrom = from;
    this.passLuck = this.rng.next() < 0.5;
    this.holderSlot = to;
    this.assist = from;
    this.fedBy = this.players[from] ? from : -1;
    this.since = this.tick;
    this.charge = 0;
    this.holding = false;
    this.reach = null;
    this.call = -1;
    this.passCount++;
  }

  /** Where a pass in the air is now (the server's straight line, from the passer's hands to the receiver's). */
  private passBall(): { x: number; y: number; z: number; t: number } | null {
    const p = this.pass;
    const a = this.actor(this.passFrom);
    const b = this.actor(this.holderSlot);
    if (!p || !a || !b) return null;
    const windup = PASS_WINDUP / TICK_DT;
    const t = clamp((this.tick - p.tick - windup) / Math.max(1, p.ticks - windup), 0, 1);
    return { x: a.x + (b.x - a.x) * t, y: COURT.y + 1.3, z: a.z + (b.z - a.z) * t, t };
  }

  /** A defender standing in the passing lane takes the ball out of the air. */
  private checkIntercept(): boolean {
    const ball = this.passBall();
    if (!ball || ball.t < 0.15 || ball.t > 0.8) return false;
    for (const { slot, a } of this.defenders()) {
      if (Math.hypot(a.x - ball.x, a.z - ball.z) > INTERCEPT_RANGE || ball.y > a.y + REACH) continue;
      // A regular gets a hand to it about half the time (decided once a pass); a player who's there takes it.
      if (!a.human && !this.passLuck) continue;
      const side = teamOf(slot);
      // The pass ends in the defender's hands, so every client draws it there.
      this.pass = { ...this.pass!, to: a.id, ticks: Math.max(1, this.tick - this.pass!.tick) };
      this.news(CourtEvent.Intercept, side, a.id);
      this.possession(side, slot);
      return true;
    }
    return false;
  }

  private catchPass(): void {
    // A receiver who left (and whose regular is off the court) can't catch: the passer keeps it.
    if (!this.actor(this.holderSlot)) this.holderSlot = this.passFrom;
    if (!this.actor(this.holderSlot)) return this.possession(1 - this.turn);
    this.phase = CourtPhase.Held;
    this.since = this.tick;
    this.reach = null;
    this.reachReady = FIRST_REACH;
    this.choosePlan();
    const back = this.callBack;
    this.callBack = -1;
    if (back >= 0 && back === this.passFrom && this.players[back] && !this.players[this.holderSlot]) this.passTo(back);
  }

  private finish(): void {
    const winner = this.scores[0] >= GAME_TO ? 0 : 1;
    const loser = 1 - winner;
    const rival = sideSlots(loser).some((s) => this.players[s] !== 0);
    const amount = PRIZE[rival ? 'human' : 'npc'];
    let paid = 0;
    for (const slot of sideSlots(winner)) {
      const id = this.players[slot]!;
      if (!id || this.earned[slot]! < PRIZE_EFFORT) continue;
      paid |= 1 << slot;
      this.hooks.wallet.give(id, amount, `won ${this.scores[winner]}-${this.scores[loser]} at Harbor Key basketball`);
    }
    this.phase = CourtPhase.Final;
    this.since = this.tick;
    this.charge = 0;
    this.shot = null;
    this.flight = null;
    this.reach = null;
    this.final = { serial: ++this.finals & 0xffff, winner, scores: [this.scores[0], this.scores[1]], prize: paid ? amount : 0, paid };
  }

  private rematch(): void {
    const loser = 1 - (this.final?.winner ?? 1);
    this.scores.fill(0);
    this.earned.fill(0);
    this.final = null;
    this.result = null;
    this.possession(loser);
  }

  private release(x: number, y: number, z: number, yaw: number, power: number, assist: boolean): void {
    const dunk = inDunkRange(x, y, z);
    const contest = this.contest;
    const l: Launch = dunk ? dunkLaunch(x, z, power, assist, contest) : launch(x, y, z, yaw, power, assist, contest);
    // Clients replay the flight from these floats, so the server flies exactly the same numbers.
    const f = Math.fround;
    this.shot = {
      serial: ++this.attempt & 0xffff,
      side: this.turn,
      by: this.idAt(this.holderSlot),
      tick: this.tick,
      x: f(l.x),
      y: f(l.y),
      z: f(l.z),
      vx: f(l.vx),
      vy: f(l.vy),
      vz: f(l.vz),
      points: l.points,
      timing: l.timing,
      kind: dunk ? HoopShot.Dunk : HoopShot.Shot,
    };
    this.flight = startFlight(this.shot);
    this.shooterSlot = this.holderSlot;
    this.lastTouch = this.turn;
    this.madeAt = -1;
    this.resolved = false;
    this.phase = CourtPhase.Flight;
    this.since = this.tick;
    this.charge = 0;
    this.holding = false;
    this.reach = null;
    this.call = -1;
    this.planBlock(x, z, dunk);
  }

  /** A regular squarely in the shooter's face may go up and block it (decided now, it meets the ball a moment later). */
  private planBlock(x: number, z: number, dunk: boolean): void {
    this.blockPlan = null;
    let best: { slot: number; gap: number } | null = null;
    for (const { slot, a } of this.defenders()) {
      if (a.human) continue;
      const gap = Math.hypot(a.x - x, a.z - z);
      if (gap > (dunk ? 1.6 : 1.3) || contestOf({ x, z }, [a]) < 0.45) continue;
      if (!best || gap < best.gap) best = { slot, gap };
    }
    if (!best) return;
    // Up for it either way (a contest), and sometimes it's got.
    this.jump(best.slot);
    if (this.rng.next() < (dunk ? BLOCK_CHANCE.dunk : BLOCK_CHANCE.shot)) this.blockPlan = { slot: best.slot, at: this.tick + Math.round(((dunk ? DUNK_RELEASE : 0) + BLOCK_AT) * SECOND) };
  }

  /** The shot in the air is knocked away by `slot`: it becomes a loose ball, and a miss. */
  private block(slot: number): void {
    const a = this.actor(slot);
    if (!a || !this.flight || !this.shot) return;
    if (!this.resolved) this.resolve(false);
    const b = this.flight.ball;
    const side = this.rng.next() * 2 - 1;
    const loose = blockedBall(b, side);
    const f = Math.fround;
    this.shot = { ...this.shot, serial: ++this.attempt & 0xffff, by: a.id, tick: this.tick, x: f(loose.x), y: f(loose.y), z: f(loose.z), vx: f(loose.vx), vy: f(loose.vy), vz: f(loose.vz), points: 0, kind: HoopShot.Loose };
    this.flight = startFlight(this.shot, true);
    this.blockPlan = null;
    this.lastTouch = teamOf(slot);
    this.since = this.tick;
    this.news(CourtEvent.Block, this.turn, a.id);
  }

  /** A player in the air can block a shot on its way up: their hands reach the ball. */
  private checkPlayerBlock(): boolean {
    const f = this.flight;
    const s = this.shot;
    if (!f || !s || s.kind === HoopShot.Loose || f.age > 0.45 || f.ball.vy < -2) return false;
    for (const { slot, a } of this.defenders()) {
      if (!a.human || a.air < 0.15) continue;
      if (Math.hypot(a.x - f.ball.x, a.z - f.ball.z) > 0.85 || f.ball.y > a.y + REACH + 0.1) continue;
      this.block(slot);
      return true;
    }
    return false;
  }

  private resolve(made: boolean): void {
    this.resolved = true;
    const side = this.turn;
    const points = made ? this.shot!.points : 0;
    this.scores[side] = this.scores[side]! + points;
    this.earned[this.shooterSlot] = this.earned[this.shooterSlot]! + points;
    // The pass that set the shot up counts towards the passer's share too.
    const assist = made && this.assist >= 0 && this.assist !== this.shooterSlot ? this.assist : -1;
    if (assist >= 0) this.earned[assist] = this.earned[assist]! + points;
    if (made) this.madeAt = this.tick;
    this.result = { serial: this.shot!.serial, points, flags: made ? ResultFlag.Made : 0, assist: assist >= 0 ? this.idAt(assist) : 0 };
  }

  /** Where the ball is now (in hands, passed, in the air, or resting at centre court). */
  private ballAt(): { x: number; y: number; z: number } {
    if (this.flight) return this.flight.ball;
    if (this.phase === CourtPhase.Pass) {
      const b = this.passBall();
      if (b) return b;
    }
    const a = this.phase === CourtPhase.Held ? this.actor(this.holderSlot) : null;
    return a ? ballInHand(a.x, a.y, a.z, a.yaw) : { x: COURT.x, y: COURT.y, z: COURT.z };
  }

  /** Whoever gets their hands on a ball off the rim (or a block) has it: the side that shot keeps it, the other takes it. */
  private checkRebound(): boolean {
    const f = this.flight!;
    if (f.made !== false || f.age < 0.25) return false;
    const b = f.ball;
    let best: { slot: number; a: Actor; gap: number } | null = null;
    for (let slot = 0; slot < SLOTS; slot++) {
      const a = this.actor(slot);
      if (!a) continue;
      const gap = Math.hypot(a.x - b.x, a.z - b.z);
      if (gap > GRAB_RANGE || b.y > a.y + REACH) continue;
      if (!best || gap < best.gap) best = { slot, a, gap };
    }
    if (!best) return false;
    const side = teamOf(best.slot);
    if (side === this.turn) {
      this.news(CourtEvent.OffensiveRebound, side, best.a.id);
      this.keep(best.slot);
    } else {
      this.news(CourtEvent.Rebound, side, best.a.id);
      this.possession(side, best.slot);
    }
    return true;
  }

  /** The actor nearest (x, z), of `slots`. */
  private nearest(slots: number[], x: number, z: number): number {
    let best = -1;
    let gap = Infinity;
    for (const s of slots) {
      const a = this.actor(s);
      if (!a) continue;
      const d = Math.hypot(a.x - x, a.z - z);
      if (d < gap) {
        gap = d;
        best = s;
      }
    }
    return best;
  }

  /**
   * Who each defender guards: slot for slot across (k guards k), except that the regular nearest the ball steps up
   * when the holder's own man is a player who isn't on them, or isn't there.
   */
  private assignments(): number[] {
    const def = 1 - this.turn;
    const marks = sideSlots(def).map((s) => this.turn * PER_SIDE + (s % PER_SIDE));
    if (this.phase !== CourtPhase.Held && this.phase !== CourtPhase.Pass) return marks;
    const holder = this.actor(this.holderSlot);
    if (!holder) return marks;
    const k = sideSlots(def).findIndex((_, i) => marks[i] === this.holderSlot);
    const own = this.actor(def * PER_SIDE + k);
    const covered = own && (!own.human || Math.hypot(own.x - holder.x, own.z - holder.z) < 2.5);
    if (covered) return marks;
    // The nearest regular switches onto the ball, and his man goes to whoever was guarding the ball.
    let best = -1;
    let gap = Infinity;
    for (let i = 0; i < PER_SIDE; i++) {
      const a = this.actor(def * PER_SIDE + i);
      if (!a || a.human) continue;
      const d = Math.hypot(a.x - holder.x, a.z - holder.z);
      if (d < gap) {
        gap = d;
        best = i;
      }
    }
    if (best >= 0 && best !== k) [marks[best], marks[k]] = [marks[k]!, marks[best]!];
    return marks;
  }

  /** The regular guarding the holder, or -1 (a player has them, or nobody does). */
  private guardSlot(): number {
    const marks = this.assignments();
    const i = marks.indexOf(this.holderSlot);
    const slot = (1 - this.turn) * PER_SIDE + i;
    return i >= 0 && !this.players[slot] && this.regulars[slot]!.id ? slot : -1;
  }

  /** The offensive spot a regular heads to this possession (dealt out so the three spread out). */
  private spotFor(slot: number): readonly [number, number] {
    // Off the ball they rotate every few seconds (a cut to the rim, a lift to the wing), so somebody gets open.
    const rotation = slot === this.holderSlot ? 0 : Math.floor((this.tick - this.possessionAt) / (3.2 * SECOND));
    return OFFENSE_SPOTS[(slot % PER_SIDE + this.possessions * 2 + rotation * 3) % OFFENSE_SPOTS.length]!;
  }

  /** How open an actor is: the distance to the nearest defender. */
  private openness(a: { x: number; z: number }): number {
    let gap = Infinity;
    for (const { a: d } of this.defenders()) gap = Math.min(gap, Math.hypot(d.x - a.x, d.z - a.z));
    return gap;
  }

  /** True when no defender stands in the way between (x, z) and the rim. */
  private laneOpen(x: number, z: number): boolean {
    const len = Math.max(0.01, Math.hypot(HOOP.x - x, HOOP.z - z));
    const [ux, uz] = [(HOOP.x - x) / len, (HOOP.z - z) / len];
    for (const { a } of this.defenders()) {
      const along = (a.x - x) * ux + (a.z - z) * uz;
      if (along < 0 || along > len) continue;
      const across = Math.abs((a.x - x) * uz - (a.z - z) * ux);
      if (across < 1.1) return false;
    }
    return true;
  }

  /** What the regular with the ball means to do with this touch. */
  private choosePlan(): void {
    this.tight = 0.95 + this.rng.next() * 0.75;
    const a = this.actor(this.holderSlot);
    if (!a || a.human) return;
    const r = this.rng.next();
    this.plan = r < 0.35 ? 'drive' : r < 0.75 ? 'shoot' : 'pass';
  }

  /** Walks a regular towards where they should be; true once they're there. */
  private moveRegular(slot: number, marks: number[]): boolean {
    const r = this.regulars[slot]!;
    if (!r.id) return false;
    const dt = TICK_DT;
    const side = teamOf(slot);
    const k = slot % PER_SIDE;
    let tx: number;
    let tz: number;
    let speed: number;
    let face: { x: number; z: number } | null = null;
    const live = this.phase !== CourtPhase.Final;
    const owns = side === this.turn && live;
    const loose = this.phase === CourtPhase.Flight && this.flight && this.flight.made === false;
    if (this.players[slot]) {
      // A player has this slot: wait by the bench.
      tx = BENCH[slot]!.x;
      tz = BENCH[slot]!.z;
      speed = 1.6;
    } else if (!live) {
      tx = COURT.x + (side ? 4.65 : -4.65);
      tz = COURT.z + 1.8 + k * 1.4;
      speed = 1.95;
    } else if (loose && this.flight) {
      // Off the rim (or a block): everyone goes for the ball, and goes up for it once it's near.
      const b = this.flight.ball;
      tx = b.x;
      tz = b.z;
      speed = 4.6;
      face = b;
      if (Math.hypot(b.x - r.x, b.z - r.z) < 1.1 && b.y > REACH - 0.1 && b.y < REACH + 1.2 && b.vy < 0) this.jump(slot);
    } else if (this.phase === CourtPhase.Flight) {
      // A shot in the air: the shooter's side holds its spots, the defence turns and boxes in towards the rim.
      const mark = this.actor(marks[k]!);
      if (owns || !mark) {
        const [sx, sz] = this.spotFor(slot);
        tx = COURT.x + sx;
        tz = COURT.z + sz;
      } else {
        const d = Math.max(0.01, Math.hypot(HOOP.x - mark.x, HOOP.z - mark.z));
        tx = mark.x + ((HOOP.x - mark.x) / d) * 1;
        tz = mark.z + ((HOOP.z - mark.z) / d) * 1;
      }
      speed = 3.2;
      face = this.flight?.ball ?? null;
    } else if (owns) {
      if (slot === this.holderSlot && this.phase === CourtPhase.Held) {
        if (!this.cleared) {
          // Take it back past the arc: the top of the key, on our side of it.
          tx = clamp(r.x, COURT.x - 3, COURT.x + 3);
          tz = COURT.z + 1.6;
          speed = 3.4;
        } else if (this.plan === 'drive') {
          tx = COURT.x + DRIVE_SPOT[0] * (r.x < COURT.x ? -1 : 1);
          tz = COURT.z + DRIVE_SPOT[1];
          speed = 4.4;
        } else {
          const [sx, sz] = this.spotFor(slot);
          tx = COURT.x + sx;
          tz = COURT.z + sz;
          speed = 3.4;
        }
        face = this.cleared ? HOOP : null;
      } else {
        // Off the ball: an open spot, away from the ball.
        const [sx, sz] = this.spotFor(slot);
        tx = COURT.x + sx;
        tz = COURT.z + sz;
        speed = 3.4;
      }
    } else {
      // Man to man: between their man and the rim, up close on the ball, sagging off it otherwise.
      const markSlot = marks[k]!;
      const m = this.actor(markSlot);
      const onBall = this.phase === CourtPhase.Held && markSlot === this.holderSlot;
      const denying = this.phase === CourtPhase.Pass && markSlot === this.holderSlot;
      if (m) {
        const d = Math.max(0.01, Math.hypot(HOOP.x - m.x, HOOP.z - m.z));
        // On the ball: as tight as this touch's guard plays it, giving a step more far from the rim.
        // A player standing still with it gets crowded, and reached in on (checkSteal).
        const crowd = onBall && m.human && Math.hypot(m.vx, m.vz) < 0.6 && this.elapsed() > FIRST_REACH - 0.6;
        const off = crowd ? 0.9 : onBall ? this.tight + (d > 7.2 ? 0.5 : 0) : denying ? 1.1 : 1.6;
        tx = m.x + ((HOOP.x - m.x) / d) * Math.min(off, d * 0.6);
        tz = m.z + ((HOOP.z - m.z) / d) * Math.min(off, d * 0.6);
        if (!onBall && !denying) {
          // Help: a step towards the ball.
          const b = this.ballAt();
          tx += (b.x - tx) * 0.2;
          tz += (b.z - tz) * 0.2;
        }
        face = onBall ? m : this.ballAt();
      } else {
        tx = COURT.x + (side ? 2 : -2);
        tz = HOOP.z + 2.5;
      }
      // Plant for the reach, so a well-timed drive can break contact.
      const beaten = this.beaten?.slot === slot && this.tick < this.beaten.until;
      speed = this.reach?.slot === slot ? 0 : beaten ? 2.2 : onBall ? 4.8 : denying ? 4.2 : 4;
    }
    tz = clamp(tz, HOOP.boardZ + 0.3, COURT.z + COURT.length / 2 + (this.players[slot] ? 2 : -0.2));
    tx = clamp(tx, COURT.x - COURT.width / 2 - 2, COURT.x + COURT.width / 2 + 2);
    const dx = tx - r.x;
    const dz = tz - r.z;
    const dist = Math.hypot(dx, dz);
    const travel = Math.min(dist, speed * dt);
    const [ox, oz] = [r.x, r.z];
    if (dist > 0.01) {
      r.x += (dx / dist) * travel;
      r.z += (dz / dist) * travel;
    }
    // Nobody walks through anybody.
    if (!this.players[slot]) {
      for (let other = 0; other < SLOTS; other++) {
        if (other === slot) continue;
        const a = this.actor(other);
        if (!a) continue;
        const gx = r.x - a.x;
        const gz = r.z - a.z;
        const g = Math.hypot(gx, gz);
        if (g < 0.55 && g > 1e-4) {
          r.x = a.x + (gx / g) * 0.55;
          r.z = a.z + (gz / g) * 0.55;
        }
      }
    }
    r.vx = (r.x - ox) / dt;
    r.vz = (r.z - oz) / dt;
    const moving = travel > 0.02;
    let goal: number;
    if (face && (!moving || dist < 0.6 || owns === false)) goal = Math.atan2(-(face.x - r.x), -(face.z - r.z));
    else if (moving) goal = Math.atan2(-dx, -dz);
    else goal = Math.atan2(-(this.ballAt().x - r.x), -(this.ballAt().z - r.z));
    r.yaw = turnTo(r.yaw, goal, dt * 9);
    const air = this.regularAir(r);
    if (r.jumpAt && air <= 0 && this.tick > r.jumpAt + 2) r.jumpAt = 0;
    this.hooks.steer(r.id, r.x, r.z, r.yaw, COURT.y + air);
    return dist < 0.14;
  }

  /** A player on defence reaches for the ball: close enough, facing it, they may knock it loose and take it. */
  private playerReach(slot: number): void {
    if (this.phase !== CourtPhase.Held || this.tick < this.reachAt[slot]!) return;
    this.reachAt[slot] = this.tick + Math.round(REACH_COOLDOWN * SECOND);
    if (this.tick < this.graceUntil) return;
    const me = this.actor(slot);
    const holder = this.actor(this.holderSlot);
    if (!me || !holder) return;
    const ball = ballInHand(holder.x, holder.y, holder.z, holder.yaw);
    const hand = { x: me.x - 0.45 * Math.sin(me.yaw), z: me.z - 0.45 * Math.cos(me.yaw) };
    const gap = Math.hypot(ball.x - hand.x, ball.z - hand.z);
    const toBall = Math.atan2(-(ball.x - me.x), -(ball.z - me.z));
    if (gap > STEAL_RANGE || Math.cos(toBall - me.yaw) < 0.3) return;
    // Harder from someone on the move, easier from someone standing with it (or rising into a shot).
    const speed = Math.hypot(holder.vx, holder.vz);
    const chance = 0.55 - 0.25 * Math.min(1, speed / 4) + (this.holding ? 0.15 : 0);
    if (this.rng.next() >= chance) return;
    this.news(CourtEvent.Steal, teamOf(slot), me.id);
    this.possession(teamOf(slot), slot);
  }

  /** The regular guarding a player with the ball can reach in and take it when they're close and facing it. */
  private checkSteal(holder: Actor): void {
    const slot = this.guardSlot();
    if (slot < 0 || (this.reach && this.reach.slot !== slot) || this.tick < this.graceUntil) {
      this.reach = null;
      return;
    }
    const guard = this.regulars[slot]!;
    const ball = ballInHand(holder.x, holder.y, holder.z, holder.yaw);
    const gap = Math.hypot(ball.x - guard.x, ball.z - guard.z);
    const elapsed = this.elapsed();
    if (!this.reach) {
      if (elapsed < this.reachReady || gap > 0.7 || holder.air > 0.45) return;
      this.reach = { slot, age: 0 };
      this.reachReady = elapsed + 2.25;
    }
    this.reach.age += TICK_DT;
    if (this.reach.age < 0.43) return;
    const toBall = Math.atan2(-(ball.x - guard.x), -(ball.z - guard.z));
    if (gap <= 0.75 && Math.cos(toBall - guard.yaw) > 0.6 && holder.air <= 0.45) {
      this.news(CourtEvent.Steal, teamOf(slot), guard.id);
      this.possession(teamOf(slot), slot);
    } else if (this.reach.age > 0.6) this.reach = null;
  }

  /** A regular with the ball: take it back, feed a player, drive, shoot when open, or move it to the open man. */
  private regularHolds(holder: Actor, placed: boolean): void {
    this.reach = null;
    const slot = this.holderSlot;
    const elapsed = this.elapsed();
    // A player called for it.
    if (this.call >= 0 && this.actor(this.call) && elapsed > 0.3) return this.passTo(this.call);
    // A regular's guard pokes at it now and then.
    const guard = this.nearest(sideSlots(1 - this.turn).filter((s) => !this.players[s]), holder.x, holder.z);
    if (guard >= 0 && this.tick >= this.graceUntil && this.tick % SECOND === 0) {
      const g = this.actor(guard)!;
      if (Math.hypot(g.x - holder.x, g.z - holder.z) < 1 && this.rng.next() < 0.04) {
        this.news(CourtEvent.Steal, teamOf(guard), g.id);
        return this.possession(teamOf(guard), guard);
      }
    }
    if (!this.cleared) return;
    // A player passed it here: shoot it back off a give-and-go, unless they call for it.
    if (this.fedBy >= 0) {
      if (elapsed < GIVE_AND_GO) return;
    } else {
      // Feed an open player on our side.
      const open = teammatesOf(slot).find((s) => this.players[s] && this.actor(s) && this.openness(this.actor(s)!) > 1.4);
      if (open !== undefined && elapsed > FEED) return this.passTo(open);
    }
    const open = this.openness(holder);
    const late = this.clock < 3;
    if (this.plan === 'drive') {
      // A first step past the guard, now and then.
      if (!this.beaten && elapsed > 0.2) {
        const g = this.guardSlot();
        this.beaten = { slot: g, until: g >= 0 && this.rng.next() < 0.55 ? this.tick + Math.round(1.3 * SECOND) : this.tick };
      }
      // At the rim: dunk it. Cut off on the way: pull up, or kick it out.
      if (inDunkRange(holder.x, COURT.y, holder.z)) return this.regularShoots(holder, true);
      if (!this.laneOpen(holder.x, holder.z) && elapsed > 0.9) this.plan = open > 1.3 ? 'shoot' : 'pass';
      if (!late) return;
    }
    // Open: let it fly, quicker off the catch.
    const ready = placed || open > 1.7;
    if (this.plan === 'pass' && !late && this.passCount < MAX_PASSES && elapsed > 0.6) {
      const target = this.openTeammate(slot, holder);
      if (target >= 0) return this.passTo(target);
      this.plan = 'shoot';
    }
    if (!late && (!ready || elapsed < 0.35)) return;
    if (!late && open < 1.25 && this.passCount < MAX_PASSES && elapsed > 1) {
      const target = this.openTeammate(slot, holder);
      if (target >= 0) return this.passTo(target);
      if (elapsed > 1.8 && this.passCount < MAX_PASSES && this.laneOpen(holder.x, holder.z)) this.plan = 'drive';
      if (elapsed < 2.4) return;
    }
    const { center } = shotWindow(holder.x, holder.z);
    this.charge = Math.min(center, this.charge + TICK_DT * CHARGE_RATE * 2);
    if (this.charge >= center || late) this.regularShoots(holder, false);
  }

  /** The most open teammate with a clear lane to them, or -1. */
  private openTeammate(slot: number, from: Actor): number {
    let best = -1;
    let score = 1.3;
    for (const s of teammatesOf(slot)) {
      const a = this.actor(s);
      if (!a) continue;
      // A defender near the line between them would pick it off.
      const len = Math.max(0.01, Math.hypot(a.x - from.x, a.z - from.z));
      const [ux, uz] = [(a.x - from.x) / len, (a.z - from.z) / len];
      let lane = Infinity;
      for (const { a: d } of this.defenders()) {
        const along = (d.x - from.x) * ux + (d.z - from.z) * uz;
        if (along < 0.3 || along > len) continue;
        lane = Math.min(lane, Math.abs((d.x - from.x) * uz - (d.z - from.z) * ux));
      }
      if (lane < 1) continue;
      const open = this.openness(a) + (a.human ? 0.5 : 0) + (Math.hypot(HOOP.x - a.x, HOOP.z - a.z) < 3 ? 0.4 : 0);
      if (open > score) {
        score = open;
        best = s;
      }
    }
    return best;
  }

  /**
   * A regular lets it go: off the centre of the window by a random amount that grows with the contest (and a little
   * for threes), so an open look falls about three times in five and a hand in the face cuts that to one in five.
   */
  private regularShoots(holder: Actor, dunk: boolean): void {
    const { center } = shotWindow(holder.x, holder.z);
    const open = shotWindow(holder.x, holder.z).halfWidth;
    const far = Math.hypot(HOOP.x - holder.x, HOOP.z - holder.z) >= LONG_SHOT;
    const spread = dunk ? 1.1 + this.contest : (1.5 + 1.3 * this.contest) * (far ? 1.12 : 1);
    const power = center + (this.rng.next() * 2 - 1) * open * spread;
    this.release(holder.x, holder.y, holder.z, hoopHeading(holder.x, holder.z), power, !dunk);
  }

  step(tick: number): void {
    this.tick = tick;
    // Players who died, got in a car or walked off the court are out of the game.
    for (let slot = 0; slot < SLOTS; slot++) {
      const id = this.players[slot]!;
      if (!id) continue;
      const p = this.sim.players.get(id);
      if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || !onCourt(p.x, p.z, LEAVE_PAD) || Math.abs(p.y - COURT.y) > 1.7) this.leave(slot);
    }
    // A regular who was hurt leaves the court; another walks on later.
    for (const [slot, r] of this.regulars.entries()) {
      if (r.id && !this.hooks.isAlive(r.id)) {
        r.id = 0;
        r.back = tick + REGULAR_RETURN_TICKS;
      } else if (!r.id && tick >= r.back) {
        r.x = BENCH[slot]!.x;
        r.z = BENCH[slot]!.z;
        r.id = this.hooks.post(r.x, r.z, 0, this.look(slot));
        r.back = 0;
        r.jumpAt = 0;
      }
    }
    const marks = this.assignments();
    const placed = this.regulars.map((_, slot) => this.moveRegular(slot, marks));
    if (this.phase === CourtPhase.Final) {
      if (this.elapsed() >= FINAL_SECONDS) this.rematch();
      return;
    }
    if (this.phase === CourtPhase.Pass && this.pass) {
      this.clock = Math.max(0, this.clock - TICK_DT);
      if (this.checkIntercept()) return;
      if (tick - this.pass.tick >= this.pass.ticks) this.catchPass();
      return;
    }
    if (this.phase === CourtPhase.Flight && this.flight) return this.stepBall();
    const holder = this.actor(this.holderSlot);
    if (!holder) {
      // The holder is gone: a teammate takes it, or the other side if nobody can.
      const mate = teammatesOf(this.holderSlot).find((s) => this.actor(s));
      if (mate !== undefined) this.keepWith(mate);
      else this.possession(1 - this.turn);
      return;
    }
    if (!this.cleared && beyondArc(holder.x, holder.z)) this.cleared = true;
    this.contest = contestOf(holder, this.defenders().map(({ a }) => a));
    this.clock = Math.max(0, this.clock - TICK_DT);
    if (this.clock <= 0) {
      this.news(CourtEvent.ShotClock, 1 - this.turn, holder.id);
      return this.possession(1 - this.turn);
    }
    if (!holder.human) return this.regularHolds(holder, placed[this.holderSlot]!);
    this.checkSteal(holder);
  }

  /** The ball passes to a teammate without a new possession (the holder left the court). */
  private keepWith(slot: number): void {
    this.holderSlot = slot;
    this.since = this.tick;
    this.charge = 0;
    this.holding = false;
    this.choosePlan();
  }

  /** A shot or loose ball in the air: blocks, the rim, a make, rebounds and the ball going out. */
  private stepBall(): void {
    const f = this.flight!;
    const shot = this.shot!;
    // A dunk's ball stays in the hand until the dunker reaches the rim.
    const dunkHeld = shot.kind === HoopShot.Dunk && (this.tick - shot.tick) * TICK_DT < DUNK_RELEASE;
    if (this.blockPlan && this.tick >= this.blockPlan.at) {
      this.block(this.blockPlan.slot);
      return;
    }
    if (dunkHeld) return;
    if (this.checkPlayerBlock()) return;
    stepFlight(f, TICK_DT);
    if (!this.resolved && f.made !== null) this.resolve(f.made);
    if (f.made === true) {
      if (this.madeAt >= 0 && (this.tick - this.madeAt) * TICK_DT >= MADE_PAUSE) {
        // The side that was scored on takes it from under the rim.
        const side = 1 - this.turn;
        const human = this.nearest(sideSlots(side).filter((s) => this.players[s]), HOOP.x, HOOP.z);
        this.possession(side, human >= 0 ? human : this.nearest(sideSlots(side), HOOP.x, HOOP.z));
      }
      return;
    }
    if (this.checkRebound()) return;
    if (outOfBounds(f.ball)) {
      const side = 1 - this.lastTouch;
      this.news(CourtEvent.OutOfBounds, side, 0);
      return this.possession(side);
    }
    if (f.age > LOOSE_SECONDS) {
      // Nobody got to it: the nearest has it.
      const slot = this.nearest([0, 1, 2, 3, 4, 5], f.ball.x, f.ball.z);
      const side = slot >= 0 ? teamOf(slot) : 1 - this.turn;
      if (side === this.turn && slot >= 0) this.keep(slot);
      else this.possession(side, slot);
    }
  }

  state(): CourtStateMessage {
    const holder = this.phase === CourtPhase.Held ? this.idAt(this.holderSlot) : 0;
    return {
      type: COURT_STATE_TYPE,
      tick: this.tick,
      phase: this.phase,
      turn: this.turn,
      scores: [this.scores[0], this.scores[1]],
      players: [...this.players],
      regulars: this.regulars.map((r, slot) => (this.players[slot] ? 0 : r.id)),
      holder,
      charge: this.charge,
      contest: this.phase === CourtPhase.Held ? this.contest : 0,
      clock: this.clock,
      cleared: this.cleared,
      shot: this.shot,
      pass: this.pass,
      result: this.result,
      event: this.event,
      final: this.final,
    };
  }

  /** Ids of the regulars on the court, by slot, for tests. */
  regularIds(): number[] {
    return this.regulars.map((r) => r.id);
  }

  /** Players near enough to the court to be sent its state. */
  near(ids: Iterable<number>): number[] {
    const out: number[] = [];
    for (const id of ids) {
      const p = this.sim.players.get(id);
      if (p && Math.hypot(p.x - COURT.x, p.z - COURT.z) <= COURT_VIEW_RADIUS) out.push(id);
    }
    return out;
  }
}
