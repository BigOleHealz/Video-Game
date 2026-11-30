import {
  ballInHand,
  CHARGE_RATE,
  COURT,
  COURT_STATE_TYPE,
  CourtPhase,
  DRIVE_SPOT,
  DUNK_RELEASE,
  dunkLaunch,
  FINAL_SECONDS,
  flightOver,
  GAME_TO,
  HOLD_SECONDS,
  HOOP,
  hoopHeading,
  HOT_STREAK,
  inDunkRange,
  JOIN_PAD,
  launch,
  LEAVE_PAD,
  onCourt,
  passTicks,
  PRIZE,
  PRIZE_EFFORT,
  REGULAR_OFFSETS,
  REGULAR_SPOTS,
  ResultFlag,
  shotWindow,
  SIDES,
  teamOf,
  SLOTS,
  startFlight,
  stepFlight,
  teammateOf,
  TICK_DT,
  type CourtPass,
  type CourtShot,
  type CourtStateMessage,
  type Flight,
  type Launch,
  type Simulation,
  type Wallet,
  PropKind,
} from '@game/shared';

/** What the court needs from the room: the regulars are pedestrians it posts and steers, and the prize is cash. */
export interface CourtHooks {
  post(x: number, z: number, yaw: number, look: number): number;
  steer(id: number, x: number, z: number, yaw: number): void;
  isAlive(id: number): boolean;
  wallet: Pick<Wallet, 'give'>;
}

const SECOND = Math.round(1 / TICK_DT);
/** A regular who was hurt off the court is back this long later. */
const REGULAR_RETURN_TICKS = 45 * SECOND;
/** Where a regular waits while a player has their slot: just off each sideline, slot by slot. */
const BENCH = [
  { x: COURT.x - COURT.width / 2 - 1.2, z: COURT.z + 3.2 },
  { x: COURT.x - COURT.width / 2 - 1.2, z: COURT.z + 1.6 },
  { x: COURT.x + COURT.width / 2 + 1.2, z: COURT.z + 3.2 },
  { x: COURT.x + COURT.width / 2 + 1.2, z: COURT.z + 1.6 },
] as const;
/** Where each slot's regular first stands. */
const START = [
  { x: COURT.x - 2.7, z: COURT.z + 0.7 },
  { x: COURT.x - 4.2, z: COURT.z + 3.4 },
  { x: COURT.x + 2.7, z: COURT.z + 3.8 },
  { x: COURT.x + 4.2, z: COURT.z + 1.2 },
] as const;
/**
 * Seconds a holder has before the guard first reaches in. The old game gave 1.15 s, which with a network round trip
 * left too little time to charge a long shot standing still (the window's centre needs up to 1.2 s of charge).
 */
const FIRST_REACH = 2.2;
/** A regular who was passed the ball by a player holds it this long before shooting, so the player can call for it back. */
const GIVE_AND_GO = 1.5;
/** A regular feeds a player on their side this long after catching (or getting) the ball. */
const FEED = 0.8;
/** The radius (m) around the court within which players get its state. */
export const COURT_VIEW_RADIUS = 80;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const turnTo = (from: number, to: number, max: number): number => from + clamp(Math.atan2(Math.sin(to - from), Math.cos(to - from)), -max, max);

interface Regular {
  id: number;
  x: number;
  z: number;
  yaw: number;
  /** Tick a replacement walks on after this one was hurt, 0 while they're fine. */
  back: number;
}

/** What two regulars on a side do with a possession, by the shot count: shoot, swing it to the other, or drive. */
const PLAYS = ['shoot', 'pass', 'drive', 'shoot', 'pass'] as const;

/**
 * Server side of Harbor Key basketball (shared/leisure/basketball): the turn-based pickup game from the old game's
 * basketball-game.js, two a side. Players join with Use on the court and leave with Use again (or by walking off),
 * taking a slot from its court regular, who waits by the bench. The regulars play the rest: they shoot, pass, drive
 * for dunks, feed a player on their side, guard the ball and can steal it from a player. With nobody playing, the
 * four regulars keep a game going on their own.
 */
export class Basketball {
  /** Player ids by slot (side * 2 + k), 0 where the regular plays. */
  readonly players: number[] = new Array<number>(SLOTS).fill(0);
  readonly scores: [number, number] = [0, 0];
  readonly streaks: [number, number] = [0, 0];
  /** Points each slot's player scored or passed for (the prize needs PRIZE_EFFORT). */
  private readonly earned: number[] = new Array<number>(SLOTS).fill(0);
  private readonly regulars: Regular[];
  turn = 0;
  phase: CourtPhase = CourtPhase.Held;
  /** The slot with the ball (or that shot it, or passed it), on the side whose turn it is. */
  holderSlot = 0;
  charge = 0;
  private holding = false;
  /** Tick the current phase began (for a holder, when they got the ball). */
  private since = 0;
  private attempt = 0;
  private passes = 0;
  private shot: CourtShot | null = null;
  private flight: Flight | null = null;
  private pass: CourtPass | null = null;
  /** The slot whose pass the holder caught this possession (for assists), -1 for none. */
  private assist = -1;
  /** True once the holder was passed the ball this possession by their teammate (regulars then shoot it). */
  private caught = false;
  /** A player who called for the ball back while their pass to their regular was in the air: a one-two on the catch. */
  private callBack = -1;
  private resolved = false;
  private result: CourtStateMessage['result'] = null;
  private steal: CourtStateMessage['steal'] = null;
  private final: CourtStateMessage['final'] = null;
  private reach: { slot: number; age: number } | null = null;
  /** Seconds into the hold before the guard may reach again. */
  private reachReady = FIRST_REACH;
  private tick = 0;

  constructor(
    private sim: Simulation,
    private hooks: CourtHooks,
  ) {
    this.regulars = START.map((p, slot) => ({ id: hooks.post(p.x, p.z, 0, this.look(slot)), x: p.x, z: p.z, yaw: 0, back: 0 }));
    this.possession(0);
  }

  private look(slot: number): number {
    return SIDES[teamOf(slot)]!.looks[slot & 1]!;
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
    const count = (side: number): number => (this.players[side * 2] ? 1 : 0) + (this.players[side * 2 + 1] ? 1 : 0);
    const order = count(1) < count(0) ? [1, 0] : [0, 1];
    let slot = -1;
    for (const side of order) {
      slot = [side * 2, side * 2 + 1].find((s) => !this.players[s]) ?? -1;
      if (slot >= 0) break;
    }
    if (slot < 0) return;
    // The regulars' own game doesn't carry over: the first player starts a new one, with the ball.
    const first = this.players.every((v) => v === 0);
    this.players[slot] = id;
    this.earned[slot] = 0;
    if (first) {
      this.scores.fill(0);
      this.streaks.fill(0);
      this.final = null;
      this.possession(teamOf(slot), slot);
    } else if (this.phase === CourtPhase.Held && this.turn === teamOf(slot) && this.holderSlot === slot) {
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
    // Their regular takes the ball if it was theirs.
    if (this.phase === CourtPhase.Held && this.turn === teamOf(slot) && this.holderSlot === slot) this.possession(teamOf(slot), slot);
  }

  /** True while `id` holds the ball. */
  private holds(id: number): boolean {
    return this.phase === CourtPhase.Held && this.players[this.holderSlot] === id && teamOf(this.holderSlot) === this.turn;
  }

  /** Each input a playing player sends: holding Fire charges their shot, letting go shoots (or dunks, under the rim). */
  fire(id: number, down: boolean, tick: number): void {
    this.tick = tick;
    if (!this.holds(id)) return;
    if (down) {
      this.holding = true;
      this.charge = Math.min(1, this.charge + CHARGE_RATE * TICK_DT);
    } else if (this.holding) {
      const p = this.sim.players.get(id);
      if (p) this.release(p.x, p.y, p.z, p.yaw, this.charge, false);
    }
  }

  /** The pass button: pass to the teammate if it's ours, or call for it if our teammate has it. */
  passInput(id: number, tick: number): void {
    this.tick = tick;
    const slot = this.slotOf(id);
    if (slot < 0 || teamOf(slot) !== this.turn) return;
    // Calling for it back while our pass to our regular is still in the air: they give it straight back on the catch.
    if (this.phase === CourtPhase.Pass && this.holderSlot === teammateOf(slot) && !this.players[this.holderSlot]) {
      this.callBack = slot;
      return;
    }
    if (this.phase !== CourtPhase.Held) return;
    if (this.holderSlot === slot) {
      if (!this.holding) this.passTo(teammateOf(slot));
    } else if (this.holderSlot === teammateOf(slot) && !this.players[this.holderSlot]) {
      // Our regular has it: they give it back.
      this.passTo(slot);
    }
  }

  private elapsed(): number {
    return (this.tick - this.since) * TICK_DT;
  }

  /** Where a slot's actor stands: their player, or their regular (null while the regular is sidelined). */
  private actor(slot: number): { x: number; y: number; z: number; yaw: number } | null {
    const id = this.players[slot]!;
    if (id) {
      const p = this.sim.players.get(id);
      return p ? { x: p.x, y: p.y, z: p.z, yaw: p.yaw } : null;
    }
    const r = this.regulars[slot]!;
    return r.id ? { x: r.x, y: 0, z: r.z, yaw: r.yaw } : null;
  }

  /** The side gets the ball: given to `slot`, else to a player on the side, else to whoever can take it. */
  private possession(side: number, slot = -1): void {
    if (!this.final && this.scores.some((s) => s >= GAME_TO)) return this.finish();
    const slots = [side * 2, side * 2 + 1];
    const pick = slot >= 0 && this.actor(slot) ? slot : (slots.find((s) => this.players[s] && this.actor(s)) ?? slots.find((s) => this.actor(s)) ?? side * 2);
    this.turn = side;
    this.holderSlot = pick;
    // A car knocked the hoop over mid-game: it's back up for the next possession.
    this.sim.restoreKind(PropKind.Hoop);
    this.phase = CourtPhase.Held;
    this.shot = null;
    this.flight = null;
    this.charge = 0;
    this.holding = false;
    this.since = this.tick;
    this.reach = null;
    this.reachReady = FIRST_REACH;
    this.assist = -1;
    this.caught = false;
    this.callBack = -1;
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
    this.holderSlot = to;
    this.assist = from;
    this.since = this.tick;
    this.charge = 0;
    this.holding = false;
    this.reach = null;
  }

  private catchPass(): void {
    // A receiver who left (and whose regular is off the court) can't catch: the passer keeps it.
    if (!this.actor(this.holderSlot)) this.holderSlot = teammateOf(this.holderSlot);
    if (!this.actor(this.holderSlot)) return this.possession(1 - this.turn);
    this.phase = CourtPhase.Held;
    this.since = this.tick;
    this.caught = true;
    this.reach = null;
    this.reachReady = FIRST_REACH;
    const back = this.callBack;
    this.callBack = -1;
    if (back >= 0 && back === teammateOf(this.holderSlot) && this.players[back] && !this.players[this.holderSlot]) this.passTo(back);
  }

  private finish(): void {
    const winner = this.scores[0] >= GAME_TO ? 0 : 1;
    const loser = 1 - winner;
    const rival = this.players[loser * 2] !== 0 || this.players[loser * 2 + 1] !== 0;
    const amount = PRIZE[rival ? 'human' : 'npc'];
    let paid = 0;
    for (const slot of [winner * 2, winner * 2 + 1]) {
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
    this.final = { serial: ((this.final?.serial ?? 0) + 1) & 0xffff, winner, scores: [this.scores[0], this.scores[1]], prize: paid ? amount : 0, paid };
  }

  private rematch(): void {
    const loser = 1 - (this.final?.winner ?? 1);
    this.scores.fill(0);
    this.streaks.fill(0);
    this.earned.fill(0);
    this.final = null;
    this.result = null;
    this.possession(loser);
  }

  private release(x: number, y: number, z: number, yaw: number, power: number, assist: boolean): void {
    const dunk = inDunkRange(x, y, z);
    const l: Launch = dunk ? dunkLaunch(x, z, power, assist) : launch(x, y, z, yaw, power, assist);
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
      dunk,
    };
    this.flight = startFlight(this.shot);
    this.resolved = false;
    this.phase = CourtPhase.Flight;
    this.since = this.tick;
    this.charge = 0;
    this.holding = false;
    this.reach = null;
  }

  private resolve(made: boolean): void {
    this.resolved = true;
    const side = this.turn;
    const hot = this.streaks[side]! >= HOT_STREAK;
    const points = made ? this.shot!.points + (hot ? 1 : 0) : 0;
    this.streaks[side] = made ? this.streaks[side]! + 1 : 0;
    this.scores[side] = this.scores[side]! + points;
    this.earned[this.holderSlot] = this.earned[this.holderSlot]! + points;
    // The pass that set the shot up counts towards the passer's share too.
    const assist = made && this.assist >= 0 && this.assist !== this.holderSlot ? this.assist : -1;
    if (assist >= 0) this.earned[assist] = this.earned[assist]! + points;
    let flags = made ? ResultFlag.Made : 0;
    if (made && hot) flags |= ResultFlag.Bonus;
    if (made && this.streaks[side] === HOT_STREAK) flags |= ResultFlag.Heated;
    if (!made && hot) flags |= ResultFlag.Cooled;
    this.result = { serial: this.shot!.serial, points, flags, assist: assist >= 0 ? this.idAt(assist) : 0 };
  }

  /** Where the ball is now (in hands, passed, in the air, or resting at centre court). */
  private ballAt(): { x: number; y: number; z: number } {
    if (this.flight) return this.flight.ball;
    if (this.phase === CourtPhase.Pass && this.pass) {
      const a = this.actor(teammateOf(this.holderSlot));
      const b = this.actor(this.holderSlot);
      if (a && b) {
        const t = clamp((this.tick - this.pass.tick) / this.pass.ticks, 0, 1);
        return { x: a.x + (b.x - a.x) * t, y: COURT.y + 1.2, z: a.z + (b.z - a.z) * t };
      }
    }
    const a = this.phase === CourtPhase.Held ? this.actor(this.holderSlot) : null;
    return a ? ballInHand(a.x, a.y, a.z, a.yaw) : { x: COURT.x, y: COURT.y, z: COURT.z };
  }

  /** What two regulars do with this possession. */
  private play(): (typeof PLAYS)[number] {
    return PLAYS[this.attempt % PLAYS.length]!;
  }

  /** Walks a regular towards where they should be; true once they're there. */
  private moveRegular(slot: number): boolean {
    const r = this.regulars[slot]!;
    if (!r.id) return false;
    const dt = TICK_DT;
    const side = teamOf(slot);
    let tx: number;
    let tz: number;
    let speed: number;
    let guarding = false;
    const live = this.phase !== CourtPhase.Final;
    const owns = side === this.turn && live;
    const k = slot & 1;
    if (this.players[slot]) {
      // A player has this slot: wait by the bench.
      tx = BENCH[slot]!.x;
      tz = BENCH[slot]!.z;
      speed = 1.6;
    } else if (owns) {
      const spot = (n: number): readonly [number, number] => REGULAR_SPOTS[n % REGULAR_SPOTS.length]!;
      if (slot === this.holderSlot && this.phase === CourtPhase.Held) {
        const pairs = !this.players[teammateOf(slot)];
        const [sx, sz] = pairs && !this.caught && this.play() === 'drive' ? DRIVE_SPOT : spot(this.attempt + (side ? 2 : 0));
        tx = COURT.x + sx;
        tz = COURT.z + sz;
      } else {
        // Off the ball: an open spot, away from the shooter's.
        const [sx, sz] = spot(this.attempt + (side ? 2 : 0) + 3);
        tx = COURT.x + sx;
        tz = COURT.z + sz;
      }
      speed = 2.9;
    } else if (live) {
      // One regular guards the ball (see guardSlot) and closes on it; the other marks the other attacker.
      const guard = this.guardSlot();
      const holder = this.phase === CourtPhase.Held && slot === guard;
      const mark = holder ? this.holderSlot : guard >= 0 ? teammateOf(this.holderSlot) : (1 - side) * 2 + k;
      const m = this.actor(mark);
      guarding = holder && !!m;
      if (m && holder) {
        // Close on the ball side, leaving a moving player room to drive past.
        tx = clamp(m.x - 0.95 * Math.sin(m.yaw), COURT.x - 6.9, COURT.x + 6.9);
        tz = clamp(m.z - 0.95 * Math.cos(m.yaw), HOOP.boardZ + 0.27, COURT.z + 6.85);
      } else if (m) {
        // Between their man and the hoop.
        const d = Math.max(0.01, Math.hypot(HOOP.x - m.x, HOOP.z - m.z));
        tx = m.x + ((HOOP.x - m.x) / d) * 1.4;
        tz = m.z + ((HOOP.z - m.z) / d) * 1.4;
      } else {
        tx = COURT.x + (side ? 4.65 : -4.65);
        tz = COURT.z + 1.8 + k * 1.6;
      }
      // Plant for the reach, so a well-timed drive can break contact.
      speed = this.reach?.slot === slot ? 0 : guarding ? 3.65 : 2.4;
    } else {
      tx = COURT.x + (side ? 4.65 : -4.65);
      tz = COURT.z + 1.8 + k * 1.6;
      speed = 1.95;
    }
    const dx = tx - r.x;
    const dz = tz - r.z;
    const dist = Math.hypot(dx, dz);
    const travel = Math.min(dist, speed * dt);
    if (dist > 0.01) {
      r.x += (dx / dist) * travel;
      r.z += (dz / dist) * travel;
    }
    const moving = travel > 0.02;
    let goal: number;
    if (moving && (!guarding || dist > 0.48)) goal = Math.atan2(-dx, -dz);
    else if (owns && slot === this.holderSlot) goal = hoopHeading(r.x, r.z);
    else {
      const b = this.ballAt();
      goal = Math.atan2(-(b.x - r.x), -(b.z - r.z));
    }
    r.yaw = turnTo(r.yaw, goal, dt * 8);
    this.hooks.steer(r.id, r.x, r.z, r.yaw);
    return dist < 0.14;
  }

  /**
   * The defending regular who guards the ball: the one across from the holder (slot for slot), else the other one if
   * a player or nobody has that slot. -1 if the defence has no regular on the court.
   */
  private guardSlot(): number {
    const side = 1 - this.turn;
    const k = this.holderSlot & 1;
    return [side * 2 + k, side * 2 + (1 - k)].find((s) => !this.players[s] && this.regulars[s]!.id) ?? -1;
  }

  /** The regular guarding a player with the ball can reach in and take it when they're close and facing it. */
  private checkSteal(holderId: number): void {
    const side = 1 - this.turn;
    const slot = this.guardSlot();
    const p = this.sim.players.get(holderId);
    if (slot < 0 || !p || (this.reach && this.reach.slot !== slot)) {
      this.reach = null;
      return;
    }
    const guard = this.regulars[slot]!;
    const ball = ballInHand(p.x, p.y, p.z, p.yaw);
    const gap = Math.hypot(ball.x - guard.x, ball.z - guard.z);
    const elapsed = this.elapsed();
    if (!this.reach) {
      if (elapsed < this.reachReady || gap > 0.7 || Math.abs(p.y - COURT.y) > 0.45) return;
      this.reach = { slot, age: 0 };
      this.reachReady = elapsed + 2.25;
    }
    this.reach.age += TICK_DT;
    if (this.reach.age < 0.43) return;
    const toBall = Math.atan2(-(ball.x - guard.x), -(ball.z - guard.z));
    if (gap <= 0.75 && Math.cos(toBall - guard.yaw) > 0.6 && Math.abs(p.y - COURT.y) <= 0.45) {
      this.steal = { serial: ((this.steal?.serial ?? 0) + 1) & 0xffff, side, by: guard.id };
      this.possession(side, slot);
    } else if (this.reach.age > 0.6) this.reach = null;
  }

  /** A regular with the ball: feed a player on their side, swing it to the other regular, or shoot (a dunk if they drove). */
  private regularHolds(placed: boolean): void {
    this.reach = null;
    const slot = this.holderSlot;
    const a = this.actor(slot)!;
    const mate = teammateOf(slot);
    const elapsed = this.elapsed();
    if (this.players[mate]) {
      // A player on the side gets it, unless they just passed it here (then it's a give-and-go: shoot it).
      if (!this.caught && elapsed > FEED) return this.passTo(mate);
      if (this.caught && elapsed < GIVE_AND_GO) return;
    } else if (!this.caught && this.play() === 'pass' && this.actor(mate) && placed && elapsed > 0.9) return this.passTo(mate);
    const { center } = shotWindow(a.x, a.z);
    if (placed && elapsed > 0.65) this.charge = Math.min(center, this.charge + TICK_DT * CHARGE_RATE);
    if (this.charge >= center && elapsed > 0.9) this.release(a.x, a.y, a.z, hoopHeading(a.x, a.z), center + REGULAR_OFFSETS[this.attempt % REGULAR_OFFSETS.length]!, true);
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
      }
    }
    const placed = this.regulars.map((_, slot) => this.moveRegular(slot));
    if (this.phase === CourtPhase.Final) {
      if (this.elapsed() >= FINAL_SECONDS) this.rematch();
      return;
    }
    if (this.phase === CourtPhase.Pass && this.pass) {
      if (tick - this.pass.tick >= this.pass.ticks) this.catchPass();
      return;
    }
    if (this.phase === CourtPhase.Flight && this.flight) {
      // A dunk's ball stays in the hand until the dunker reaches the rim.
      if (this.shot?.dunk && (tick - this.shot.tick) * TICK_DT < DUNK_RELEASE) return;
      stepFlight(this.flight, TICK_DT);
      if (!this.resolved && this.flight.made !== null) this.resolve(this.flight.made);
      if (flightOver(this.flight)) {
        if (!this.resolved) this.resolve(false);
        this.possession(1 - this.turn);
      }
      return;
    }
    if (!this.actor(this.holderSlot)) {
      // The holder is gone: their teammate takes it, or the other side if nobody can.
      const mate = teammateOf(this.holderSlot);
      if (this.actor(mate)) this.possession(this.turn, mate);
      else if (this.actor((1 - this.turn) * 2) || this.actor((1 - this.turn) * 2 + 1)) this.possession(1 - this.turn);
      return;
    }
    const id = this.players[this.holderSlot]!;
    if (!id) return this.regularHolds(placed[this.holderSlot]!);
    if (!this.holding && this.elapsed() > HOLD_SECONDS) return this.possession(1 - this.turn);
    this.checkSteal(id);
  }

  state(): CourtStateMessage {
    const holder = this.phase === CourtPhase.Held ? this.idAt(this.holderSlot) : 0;
    return {
      type: COURT_STATE_TYPE,
      tick: this.tick,
      phase: this.phase,
      turn: this.turn,
      scores: [this.scores[0], this.scores[1]],
      streaks: [this.streaks[0], this.streaks[1]],
      players: [...this.players],
      regulars: this.regulars.map((r, slot) => (this.players[slot] ? 0 : r.id)),
      holder,
      charge: this.charge,
      shot: this.shot,
      pass: this.pass,
      result: this.result,
      steal: this.steal,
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
