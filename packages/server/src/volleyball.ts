import {
  aimAcross,
  atVolleyCourt,
  canServe,
  clearNet,
  contactFor,
  courtPoint,
  courtSide,
  createRng,
  gameOver,
  GAME_PAUSE,
  halfOf,
  halfSign,
  hitsNet,
  HIT_WINDOW,
  idealTick,
  qualityFromTiming,
  HUMAN_SERVE_DELAY,
  IDEAL,
  isJumping,
  landsIn,
  LONG_RALLY,
  MAX_REWIND_TICKS,
  MAX_TOUCHES,
  netTick,
  NPC_SERVE_DELAY,
  partnerOf,
  passTarget,
  POINT_PAUSE,
  Quality,
  restSpot,
  sampleFlight,
  SERVE_CHARGE_TICKS,
  SERVE_MAX_TICKS,
  serveShot,
  serviceSpot,
  setTarget,
  SHOTS,
  slotSide,
  spikeable,
  spikeSpare,
  SPIKE_RECOVERY,
  SPIKE_WINDUP,
  SPREAD,
  SWITCH_EVERY,
  SWITCH_PAUSE,
  swappedAt,
  teamSlots,
  tickAtHeight,
  TICK_DT,
  ATHLETE_LOOKS,
  VOLLEY_BALL_RADIUS,
  VOLLEY_COURT,
  VOLLEY_PRIZE,
  VOLLEY_PRIZE_EFFORT,
  VOLLEY_STATE_TYPE,
  VolleyPhase,
  volleyYaw,
  PartyAct,
  type Callout,
  type VolleyContact,
  type Intent,
  type PointReason,
  type Rng,
  type ShotKind,
  type Simulation,
  type VolleyBall,
  type VolleyFlight,
  type VolleyShot,
  type VolleyStateMessage,
  type Wallet,
  PropKind,
} from '@game/shared';

/**
 * What the court needs from the room: the athletes and the crowd are pedestrians it posts and stages (where they
 * stand, how fast they're going, what they're doing and at what height, for a jump), and the prize is cash.
 */
export interface VolleyHooks {
  post(x: number, z: number, yaw: number, look: number): number;
  stage(id: number, x: number, z: number, yaw: number, speed: number, act: number, y: number): void;
  isAlive(id: number): boolean;
  wallet: Pick<Wallet, 'give'>;
}

const SECOND = Math.round(1 / TICK_DT);
/** An athlete who was hurt is replaced this long later. */
const ATHLETE_RETURN_TICKS = 45 * SECOND;
/** Ticks between a player's presses that count. */
const STRIKE_COOLDOWN = 8;
/** Players further than this from the court's lines are out of the game. */
const LEAVE_MARGIN = 3.6;
const JOIN_MARGIN = 1.65;
/** The radius (m) around the court within which players get its state. */
export const VOLLEY_VIEW_RADIUS = 80;
/** How fast an athlete runs for the ball, and walks into place. */
const RUN = 6.2;
const JOG = 3.4;
/** Ticks an athlete takes to read a spike before they move for it. */
const SPIKE_READ = 7;
/** An athlete's jump (spike or block): this high, this long. */
const HOP_HEIGHT = 0.72;
const HOP_TICKS = 20;
/** A dive: the lunge, then this long on the sand. */
const DIVE_DOWN_TICKS = 24;
/** A block counts while the blocker is in the air within this many ticks of the ball crossing the net. */
const BLOCK_AIR_WINDOW = 12;
/** How close to the net, and to the ball's line, a blocker must be. */
const BLOCK_NET = 1.35;
const BLOCK_LANE = 1.05;
/** The crowd along the sidelines: where each stands. */
export const CROWD_SPOTS: readonly { x: number; z: number; look: number }[] = [
  { x: 51.0, z: -237.6, look: 3 },
  { x: 50.7, z: -231.2, look: 8 },
  { x: 51.1, z: -226.0, look: 15 },
  { x: 65.0, z: -234.4, look: 5 },
  { x: 65.2, z: -228.8, look: 10 },
];

/** The net tape's height at the middle, for a block's rebound. */
const NET_TAPE = VOLLEY_COURT.y + 2.33;
const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const C = VOLLEY_COURT;

/** Where an athlete waits while a player has their slot: off the sideline, by their own half. */
export function benchSpot(slot: number, swapped = false): { x: number; z: number } {
  return { x: C.x + (slot % 2 ? 5.7 : -5.7), z: C.z + halfSign(halfOf(slotSide(slot), swapped)) * 3.4 };
}

interface Athlete {
  id: number;
  x: number;
  z: number;
  yaw: number;
  /** Tick a replacement walks on after this one was hurt, 0 while they're fine. */
  back: number;
  /** When they last left the sand for a spike or a block (-1e9 if never). */
  hop: number;
  /** A block jump they're waiting to make, 0 for none. */
  blockAt: number;
  /** Laid out after a dive until this tick. */
  down: number;
  /** Arms up (a set, a celebration) until this tick. */
  cheer: number;
}

interface Crowd {
  id: number;
  x: number;
  z: number;
  yaw: number;
  cheer: number;
}

/** A press waiting for the ball: a touch for HIT_WINDOW ticks, or a spike wound up for SPIKE_WINDUP. */
interface Pending {
  shot: VolleyShot;
  until: number;
  intent: Intent;
  spike: boolean;
  /** How many ticks behind the server the player was drawing the ball when they pressed. */
  lag: number;
  yaw: number;
  /** The (rewound) tick the press meant to meet the ball at: the press, or a spike's press plus its approach. */
  pressed: number;
}

/** An athlete's next touch: when and where they'll meet the ball, as what, and how well. */
interface Plan {
  serial: number;
  intent: Intent;
  tick: number;
  x: number;
  z: number;
  spike: boolean;
  quality: Quality;
}

interface Feet {
  x: number;
  y: number;
  z: number;
}

/**
 * Server side of Harbor Key beach volleyball (shared/leisure/volleyball): two a side, three touches, timed contacts,
 * jump blocks and dives, rally scoring to 21 with changes of ends every 7 points. Four beach athletes keep a game
 * going on their own; a player joins with Use on the sand and takes a free slot (their own half and lane first),
 * and that slot's athlete walks off to the sideline. The athletes play roles: one receives and attacks, the other
 * sets; on defence one blocks at the net while the other digs deep. Partnered with a player, an athlete takes
 * whichever role the player leaves.
 *
 * A press is judged against the ball where the player's client was drawing it (the input's view tick, rewound at
 * most MAX_REWIND_TICKS), and the new flight starts from that moment. Every flight is a pure function of the tick,
 * so a ball hit "in the past" plays out identically on every client.
 */
export class Volleyball {
  readonly players: [number, number, number, number] = [0, 0, 0, 0];
  readonly scores: [number, number] = [0, 0];
  phase: VolleyPhase = VolleyPhase.Serve;
  server = 0;
  until = 0;
  hits = 0;
  /** The side that touched last in this rally (-1 before the serve), and how many touches it has made. */
  touchSide = -1;
  touches = 0;
  swapped = false;
  flight: VolleyShot | null = null;
  private lastSlot = -1;
  private lastWasBlock = false;
  private windup: VolleyStateMessage['windup'] = null;
  private point: VolleyStateMessage['point'] = null;
  private final: VolleyStateMessage['final'] = null;
  private winner = 0;
  private serial = 0;
  private netChecked = false;
  private readonly athletes: Athlete[];
  private readonly crowd: Crowd[];
  private readonly pending: (Pending | null)[] = [null, null, null, null];
  private readonly plans: (Plan | null)[] = [null, null, null, null];
  private readonly cooldown = new Map<number, number>();
  private readonly held = new Map<number, boolean>();
  private readonly reloadHeld = new Map<number, boolean>();
  /** Input samples Fire has been held for the serve, -1 once it's gone (until Fire is let go). */
  private readonly charge = new Map<number, number>();
  /** The last tick each player was in the air (a jump), for blocks. */
  private readonly airborne = new Map<number, number>();
  /** Each side's last server, so the serve alternates between partners each time a side wins it back. */
  private readonly lastServer: [number, number] = [-1, -1];
  /** Points each player has been on the court for (the prize needs VOLLEY_PRIZE_EFFORT). */
  private readonly played = new Map<number, number>();
  private readonly rng: Rng;
  private tick = 0;

  constructor(
    private sim: Simulation,
    private hooks: VolleyHooks,
    seed = 0x5eaba11,
  ) {
    this.rng = createRng(seed);
    this.athletes = [0, 1, 2, 3].map((slot) => {
      const { x, z } = restSpot(slot);
      const yaw = volleyYaw(x, z, C.x, C.z);
      return { id: hooks.post(x, z, yaw, ATHLETE_LOOKS[slot]!), x, z, yaw, back: 0, hop: -1e9, blockAt: 0, down: 0, cheer: 0 };
    });
    this.crowd = CROWD_SPOTS.map((s) => {
      const yaw = volleyYaw(s.x, s.z, C.x, s.z + (C.z - s.z) * 0.5);
      return { id: hooks.post(s.x, s.z, yaw, s.look), x: s.x, z: s.z, yaw, cheer: 0 };
    });
    this.prepare(0);
  }

  slotOf(id: number): number {
    return id ? this.players.indexOf(id as never) : -1;
  }

  isPlaying(id: number): boolean {
    return this.slotOf(id) >= 0;
  }

  private halfOfSlot(slot: number): number {
    return halfOf(slotSide(slot), this.swapped);
  }

  /** Touches `side` has made in this possession. */
  private touchesOf(side: number): number {
    return this.touchSide === side ? this.touches : 0;
  }

  /** Use on the sand: join a free slot, or leave if already playing. */
  use(id: number, tick: number): void {
    this.tick = tick;
    const slot = this.slotOf(id);
    if (slot >= 0) return this.leave(slot);
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || !atVolleyCourt(p.x, p.y, p.z, JOIN_MARGIN)) return;
    const half = courtSide(p.z);
    const side = halfOf(half, this.swapped);
    const preferred = 2 * side + (p.x >= C.x ? 1 : 0);
    const free = [preferred, preferred ^ 1, preferred ^ 2, preferred ^ 3].find((s) => this.players[s] === 0);
    if (free === undefined) return;
    // The athletes' own game doesn't carry over: the first player starts a new one, serving.
    const first = this.players.every((v) => v === 0);
    this.players[free] = id;
    this.pending[free] = null;
    this.plans[free] = null;
    if (first) {
      this.scores.fill(0);
      this.played.clear();
      this.final = null;
      this.point = null;
      this.swapped = false;
      this.lastServer.fill(-1);
      this.prepare(slotSide(free));
    } else if (this.phase === VolleyPhase.Serve && slotSide(this.server) === slotSide(free) && !this.players[this.server]) {
      this.lastServer[slotSide(free)] = -1;
      this.prepare(slotSide(free));
    }
  }

  /** A player who left the game (or the server). */
  remove(id: number): void {
    const slot = this.slotOf(id);
    if (slot >= 0) this.leave(slot);
    this.played.delete(id);
    this.airborne.delete(id);
  }

  private leave(slot: number): void {
    const id = this.players[slot]!;
    this.players[slot] = 0;
    this.pending[slot] = null;
    this.cooldown.delete(id);
    this.held.delete(id);
    this.reloadHeld.delete(id);
    this.charge.delete(id);
    if (this.windup?.slot === slot) this.windup = null;
    if (this.phase === VolleyPhase.Serve && this.server === slot) this.until = this.tick + NPC_SERVE_DELAY;
  }

  /**
   * Each input a playing player sends. On their serve, Fire held charges it and letting go serves. In a rally a fresh
   * press of Fire plays the next touch, and Reload plays the ball straight over. `yaw` is where they face (it aims),
   * `view` the tick their client was drawing the ball at.
   */
  input(id: number, fire: boolean, reload: boolean, yaw: number, view: number, tick: number): void {
    this.tick = tick;
    const slot = this.slotOf(id);
    if (slot < 0) return;
    const was = this.held.get(id) ?? false;
    const wasReload = this.reloadHeld.get(id) ?? false;
    this.held.set(id, fire);
    this.reloadHeld.set(id, reload);
    const lag = view ? clamp(tick - view, 0, MAX_REWIND_TICKS) : 0;
    if (this.phase === VolleyPhase.Serve && this.server === slot) {
      const held = this.charge.get(id) ?? 0;
      if (held < 0) {
        if (!fire) this.charge.delete(id);
        return;
      }
      if (fire) {
        const next = held + 1;
        this.charge.set(id, next);
        if (next >= SERVE_MAX_TICKS) this.serve(slot, next, yaw);
      } else if (was && held > 0) this.serve(slot, held, yaw);
      return;
    }
    this.charge.delete(id);
    if (fire && !was) this.strike(slot, 'play', lag, yaw);
    else if (reload && !wasReload) this.strike(slot, 'over', lag, yaw);
  }

  /** A player's serve, Fire held for `samples` input samples. Off the service line it doesn't count (and isn't used up). */
  private serve(slot: number, samples: number, yaw: number): void {
    const id = this.players[slot]!;
    const p = this.sim.players.get(id);
    this.charge.set(id, -1);
    if (!p || !canServe(slot, p.x, p.y, p.z, this.swapped)) {
      this.charge.delete(id);
      return;
    }
    const shot = serveShot(p.x, p.y, p.z, yaw, this.halfOfSlot(slot), samples / SERVE_CHARGE_TICKS, () => this.rng.next());
    this.launch({ ...shot, tick: this.tick, slot });
  }

  private strike(slot: number, intent: Intent, lag: number, yaw: number): void {
    const id = this.players[slot]!;
    const p = this.sim.players.get(id);
    const f = this.flight;
    if (!p || !f || this.phase !== VolleyPhase.Rally || this.tick < (this.cooldown.get(id) ?? 0)) return;
    const side = slotSide(slot);
    const half = this.halfOfSlot(slot);
    const touches = this.touchesOf(side);
    // An attack with the ball up at the net: the approach jump, and the hand meets it SPIKE_WINDUP ticks on.
    if ((intent === 'over' || touches >= 2) && spikeable(half, p.x, p.y, p.z, sampleFlight(f, this.tick - lag + SPIKE_WINDUP))) {
      this.windup = { slot, tick: this.tick };
      this.pending[slot] = { shot: f, until: this.tick + SPIKE_WINDUP, intent, spike: true, lag, yaw, pressed: this.tick - lag + SPIKE_WINDUP };
      this.cooldown.set(id, this.tick + SPIKE_WINDUP + SPIKE_RECOVERY);
      return;
    }
    this.cooldown.set(id, this.tick + STRIKE_COOLDOWN);
    this.pending[slot] = { shot: f, until: this.tick + HIT_WINDOW, intent, spike: false, lag, yaw, pressed: this.tick - lag };
  }

  /** Gets a side ready to serve: the partner who didn't serve last time it had the ball, a player before an athlete at first. */
  private prepare(side: number, keep = false): void {
    // A car knocked the net over mid-game: it's back up for the next serve.
    this.sim.restoreKind(PropKind.VolleyNet);
    const last = this.lastServer[side]!;
    let server: number;
    if (keep && last >= 0) server = last;
    else if (last >= 0) server = partnerOf(last);
    else server = teamSlots(side).find((s) => this.players[s] !== 0) ?? 2 * side;
    this.server = server;
    this.lastServer[side] = server;
    this.phase = VolleyPhase.Serve;
    this.flight = null;
    this.hits = 0;
    this.touchSide = -1;
    this.touches = 0;
    this.lastSlot = -1;
    this.lastWasBlock = false;
    this.windup = null;
    this.pending.fill(null);
    this.plans.fill(null);
    for (const a of this.athletes) a.blockAt = 0;
    for (const id of this.players) if (id) this.charge.delete(id);
    this.until = this.tick + (this.players[this.server] ? HUMAN_SERVE_DELAY : NPC_SERVE_DELAY);
  }

  /** Names the moment: an untouched serve, a spike that lands, a stuff block, or a long rally. */
  private callout(winner: number, reason: PointReason): Callout {
    const last = this.flight;
    if (!last) return '';
    if (reason === 'Ball down' && slotSide(last.slot) === winner) {
      if (last.kind === 'serve') return 'Ace';
      if (last.kind === 'block') return 'Stuff block';
      if (last.kind === 'spike') return 'Kill';
    }
    return this.hits >= LONG_RALLY ? 'Long rally' : '';
  }

  private award(winner: number, reason: PointReason, ball: { x: number; y: number; z: number }): void {
    const callout = this.callout(winner, reason);
    for (const id of this.players) if (id) this.played.set(id, (this.played.get(id) ?? 0) + 1);
    this.scores[winner] = this.scores[winner]! + 1;
    const servingSide = slotSide(this.server);
    this.winner = winner;
    const f = Math.fround;
    this.point = { serial: ((this.point?.serial ?? 0) + 1) & 0xffff, winner, reason, callout, touches: this.hits, x: f(ball.x), y: f(ball.y), z: f(ball.z) };
    this.flight = null;
    this.windup = null;
    this.pending.fill(null);
    this.plans.fill(null);
    this.keepServe = servingSide === winner;
    // The crowd: a big moment brings them all up, an ordinary point the nearest few. The winners' athletes too.
    const big = callout !== '' || this.hits >= 5;
    for (const [i, c] of this.crowd.entries()) if (big || (i + this.scores[0] + this.scores[1]) % 3 === 0) c.cheer = this.tick + 50 + ((i * 7) % 20);
    for (const slot of teamSlots(winner)) this.athletes[slot]!.cheer = this.tick + 36;
    const played = this.scores[0] + this.scores[1];
    if (gameOver(this.scores)) {
      this.phase = VolleyPhase.Game;
      this.until = this.tick + GAME_PAUSE;
      let paid = 0;
      const [a, b] = [this.scores[winner], this.scores[1 - winner]];
      for (const slot of teamSlots(winner)) {
        const id = this.players[slot]!;
        if (id && (this.played.get(id) ?? 0) >= VOLLEY_PRIZE_EFFORT) {
          this.hooks.wallet.give(id, VOLLEY_PRIZE, `won ${a}-${b} at beach volleyball`);
          paid = VOLLEY_PRIZE;
        }
      }
      this.final = { serial: ((this.final?.serial ?? 0) + 1) & 0xffff, winner, scores: [this.scores[0], this.scores[1]], prize: paid };
    } else {
      this.phase = VolleyPhase.Point;
      // Every 7 points the teams change ends: they walk round the net in the pause.
      const change = played % SWITCH_EVERY === 0;
      this.swapped = swappedAt(played);
      this.until = this.tick + (change ? SWITCH_PAUSE : POINT_PAUSE);
    }
  }
  private keepServe = false;

  /** Puts the ball in the air (from tick `f.tick`, in the past for a lag-compensated hit). */
  private launch(f: Omit<VolleyFlight, 'kind'> & { kind: ShotKind }): void {
    const r = Math.fround;
    this.flight = { serial: ++this.serial & 0xffff, tick: f.tick, duration: f.duration, from: [r(f.from[0]), r(f.from[1]), r(f.from[2])], to: [r(f.to[0]), r(f.to[1]), r(f.to[2])], lift: r(f.lift), slot: f.slot, kind: f.kind, quality: f.quality, dive: f.dive };
    this.phase = VolleyPhase.Rally;
    this.hits++;
    const side = slotSide(f.slot);
    if (f.kind === 'serve') {
      this.touchSide = side;
      this.touches = 0;
    } else {
      this.touches = this.touchSide === side ? this.touches + 1 : 1;
      this.touchSide = side;
    }
    this.lastSlot = f.slot;
    this.lastWasBlock = f.kind === 'block';
    this.netChecked = false;
    this.windup = null;
    this.pending.fill(null);
    this.plans.fill(null);
  }

  /** Where an attack from (x, z) on `half` is best aimed: the deepest open spot, away from the defenders. */
  private openSpot(slot: number, half: number, deep: [number, number]): { x: number; z: number } {
    const other = 1 - slotSide(slot);
    const defenders = teamSlots(other).map((s) => this.feetOf(s)).filter((f): f is Feet => !!f);
    let best = courtPoint(1 - half, deep[1], 0);
    let score = -1;
    for (const lane of [-3.1, -1.6, 0, 1.6, 3.1])
      for (const depth of [deep[0], (deep[0] + deep[1]) / 2, deep[1]]) {
        const p = courtPoint(1 - half, depth, lane);
        const gap = Math.min(...defenders.map((d) => Math.hypot(d.x - p.x, d.z - p.z)), 9) + this.rng.next() * 1.4;
        if (gap > score) {
          score = gap;
          best = p;
        }
      }
    return best;
  }

  /** The flight a touch makes, from the ball where it was met, aimed by facing (a player) or at open court (an athlete). */
  private touch(slot: number, c: VolleyContact, at: number, ball: VolleyBall, yaw: number, npc: boolean): void {
    const side = slotSide(slot);
    // Faults: a fourth touch, or the same player twice in a row (a block doesn't count as their touch).
    if (this.touchSide === side && this.touches >= MAX_TOUCHES) return this.award(1 - side, 'Four hits', ball);
    if (this.touchSide === side && this.lastSlot === slot && !this.lastWasBlock) return this.award(1 - side, 'Double hit', ball);
    const half = this.halfOfSlot(slot);
    const r = this.rng;
    const spread = SPREAD[c.quality];
    const jitter = (): number => (r.next() * 2 - 1) * spread;
    const from: [number, number, number] = [ball.x, ball.y, ball.z];
    let to: { x: number; z: number };
    let [duration, lift] = SHOTS[c.kind];
    let spare = 0.1;
    if (c.kind === 'pass' || c.kind === 'dig') {
      const t = passTarget(slot, half);
      to = { x: t.x + jitter(), z: t.z + jitter() * 0.7 };
      // A poor one is shanked now and then: off the side, out.
      if (c.quality === Quality.Poor && r.next() < 0.3) to = { x: C.x + (r.next() < 0.5 ? -1 : 1) * (C.halfWidth + 0.6 + r.next()), z: C.z + halfSign(half) * (2 + r.next() * 5) };
      // Never over the net by accident: a pass that strays far stays on this side, just.
      if (courtSide(to.z) !== half) to.z = C.z + halfSign(half) * 0.4;
      if (c.dive) lift *= 0.85;
    } else if (c.kind === 'set') {
      const partner = this.feetOf(partnerOf(slot));
      const t = setTarget(partner?.x ?? C.x, half);
      to = { x: t.x + jitter() * 0.8, z: t.z + Math.abs(jitter()) * 0.6 * halfSign(half) };
      if (courtSide(to.z) !== half) to.z = C.z + halfSign(half) * 0.3;
    } else {
      // Over the net: a spike, a shot (a tip close in), or a free ball bumped over.
      const tip = c.kind === 'shot' && Math.abs(ball.z - C.z) < 2.2 && r.next() < 0.5;
      const deep: [number, number] = c.kind === 'spike' ? [4.2, 7.0] : tip ? [1.3, 2.6] : c.kind === 'shot' ? [3.0, 6.8] : [3.5, 6.2];
      const aim = npc ? this.openSpot(slot, half, deep) : aimAcross(ball.x, ball.z, yaw, half, deep[0] + r.next() * (deep[1] - deep[0]));
      to = { x: aim.x + jitter() * 0.7, z: aim.z - halfSign(half) * jitter() * 0.5 };
      if (c.kind === 'spike') {
        duration = c.quality === Quality.Perfect ? 19 : c.quality === Quality.Good ? 24 : 30;
        spare = spikeSpare(c.quality);
        // A poor spike off the fingers sails long now and then.
        if (c.quality === Quality.Poor && r.next() < 0.3) to.z = C.z - halfSign(half) * (C.halfLength + 0.4 + r.next() * 1.5);
      } else if (tip) {
        duration = 30;
        lift = 1.1;
      }
      if (c.quality === Quality.Poor && c.kind !== 'spike') spare = r.next() < 0.25 ? -0.08 : 0.1;
    }
    const target: [number, number, number] = [to.x, C.y + VOLLEY_BALL_RADIUS, to.z];
    // A ball sent over is bent to clear the tape (by `spare`: a poor one may not).
    if (courtSide(target[2]) !== courtSide(from[2])) lift = clearNet(from, target, lift, spare);
    this.launch({ tick: at, duration, from, to: target, lift, slot, kind: c.kind, quality: c.quality, dive: c.dive });
    if (npc) {
      const a = this.athletes[slot]!;
      if (c.kind === 'set') a.cheer = this.tick + 10;
      if (c.dive) {
        // The lunge: a metre or so towards the ball, then on the sand a moment.
        const dx = ball.x - a.x;
        const dz = ball.z - a.z;
        const d = Math.hypot(dx, dz) || 1;
        const reach = Math.min(d, Math.max(0, d - 0.6));
        a.x += (dx / d) * reach;
        a.z += (dz / d) * reach;
        a.down = this.tick + DIVE_DOWN_TICKS;
      }
    }
  }

  /** A player's touch quality is their timing: the press against the moment the ball reached the touch's ideal height. */
  private timed(c: VolleyContact, shot: VolleyShot, feetY: number, pressed: number): VolleyContact {
    const offs = [idealTick(shot, c.kind, feetY)];
    // A set can be bumped too.
    if (c.kind === 'set') offs.push(idealTick(shot, 'pass', feetY));
    const best = Math.min(...offs.filter((t): t is number => t !== null).map((t) => Math.abs(pressed - t)));
    if (!Number.isFinite(best)) return c;
    const q = qualityFromTiming(best);
    return { ...c, quality: c.dive ? (Math.max(q, Quality.Good) as Quality) : q };
  }

  /** A spike crossing the net into a block: stuffed straight back down, or off the hands up into the blockers' court. */
  private tryBlock(shot: VolleyShot, crossing: number): boolean {
    if (shot.kind !== 'spike') return false;
    const attackers = slotSide(shot.slot);
    const side = 1 - attackers;
    const half = this.halfOfSlot(teamSlots(side)[0]!);
    const ball = sampleFlight(shot, crossing);
    if (ball.y > 3.4) return false;
    let blocker = -1;
    let lane = 9;
    for (const slot of teamSlots(side)) {
      const feet = this.feetOf(slot);
      if (!feet || courtSide(feet.z) !== half || Math.abs(feet.z - C.z) > BLOCK_NET) continue;
      const dx = Math.abs(feet.x - ball.x);
      if (dx > BLOCK_LANE) continue;
      const id = this.players[slot]!;
      const up = id ? this.tick - (this.airborne.get(id) ?? -1e9) <= BLOCK_AIR_WINDOW : this.tick - this.athletes[slot]!.hop <= HOP_TICKS;
      if (up && dx < lane) {
        blocker = slot;
        lane = dx;
      }
    }
    if (blocker < 0) return false;
    const r = this.rng;
    // A player at the net blocks better than an athlete does against a player (they're there to be beaten).
    const human = this.players[blocker] !== 0;
    let stuff = (lane < 0.5 ? 0.3 : 0.16) * (human ? 1.4 : 1);
    if (shot.quality === Quality.Perfect) stuff *= 0.6;
    if (shot.quality === Quality.Poor) stuff *= 1.6;
    if (!human && this.players[shot.slot]) stuff *= 0.75;
    const touched = stuff + 0.3;
    const roll = r.next();
    // Most of the time the spike gets past the hands.
    if (roll >= touched) return false;
    const start = Math.ceil(crossing);
    const at = sampleFlight(shot, start);
    const from: [number, number, number] = [at.x, Math.max(at.y, NET_TAPE + 0.05), C.z + halfSign(half) * 0.05];
    if (roll < stuff) {
      const to: [number, number, number] = [at.x + (r.next() * 2 - 1) * 0.9, C.y + VOLLEY_BALL_RADIUS, C.z - halfSign(half) * (0.7 + r.next() * 1.9)];
      this.launch({ tick: start, duration: 13, from: [from[0], from[1], C.z - halfSign(half) * 0.05], to, lift: 0.12, slot: blocker, kind: 'block', quality: Quality.Perfect, dive: false });
    } else {
      // Off the hands: up into the blockers' court (or now and then tooled out off it).
      const out = r.next() < 0.25;
      const to: [number, number, number] = out
        ? [C.x + (r.next() < 0.5 ? -1 : 1) * (C.halfWidth + 0.5 + r.next() * 1.5), C.y + VOLLEY_BALL_RADIUS, C.z + halfSign(half) * (5 + r.next() * 4)]
        : [at.x + (r.next() * 2 - 1) * 1.6, C.y + VOLLEY_BALL_RADIUS, C.z + halfSign(half) * (3 + r.next() * 3)];
      this.launch({ tick: start, duration: 44, from, to, lift: 2.4, slot: blocker, kind: 'block', quality: Quality.Good, dive: false });
    }
    return true;
  }

  private feetOf(slot: number): Feet | null {
    const id = this.players[slot]!;
    if (id) {
      const p = this.sim.players.get(id);
      return p ? { x: p.x, y: p.y, z: p.z } : null;
    }
    const a = this.athletes[slot]!;
    return a.id ? { x: a.x, y: C.y, z: a.z } : null;
  }

  /** An athlete's touch quality: mostly good, sometimes perfect, poor more often as a rally runs long. */
  private rollQuality(incoming: ShotKind): Quality {
    const r = this.rng.next();
    const allAthletes = this.players.every((id) => id === 0);
    let poor = (allAthletes ? 0.12 : 0.1) + Math.min(0.2, Math.max(0, this.hits - 5) * 0.025);
    let perfect = 0.32;
    // A dig off a spike or a stuff block is mostly scrambled.
    if (incoming === 'spike' || incoming === 'block') {
      poor += 0.3;
      perfect = 0.1;
    }
    return r < poor ? Quality.Poor : r < poor + perfect ? Quality.Perfect : Quality.Good;
  }

  step(tick: number): void {
    this.tick = tick;
    // Players who died, got in a car or walked off the sand are out of the game. Note who's in the air, for blocks.
    for (let slot = 0; slot < 4; slot++) {
      const id = this.players[slot]!;
      if (!id) continue;
      const p = this.sim.players.get(id);
      if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0 || !atVolleyCourt(p.x, p.y, p.z, LEAVE_MARGIN)) this.leave(slot);
      else if (isJumping(p)) this.airborne.set(id, tick);
    }
    // An athlete who was hurt leaves the court; another walks on from the sideline later.
    for (const [slot, a] of this.athletes.entries()) {
      if (a.id && !this.hooks.isAlive(a.id)) {
        a.id = 0;
        a.back = tick + ATHLETE_RETURN_TICKS;
      } else if (!a.id && tick >= a.back) {
        const b = benchSpot(slot, this.swapped);
        a.x = b.x;
        a.z = b.z;
        a.id = this.hooks.post(a.x, a.z, 0, ATHLETE_LOOKS[slot]!);
        a.back = 0;
        a.down = 0;
      }
    }
    this.stepPlay();
    for (let slot = 0; slot < 4; slot++) this.moveAthlete(slot);
    this.stepCrowd();
  }

  private stepPlay(): void {
    const tick = this.tick;
    if (this.phase === VolleyPhase.Point || this.phase === VolleyPhase.Game) {
      if (tick < this.until) return;
      if (this.phase === VolleyPhase.Game) {
        this.scores.fill(0);
        this.played.clear();
        this.swapped = false;
        this.lastServer.fill(-1);
        return this.prepare(this.winner);
      }
      return this.prepare(this.winner, this.keepServe);
    }
    // A slot nobody can play stops the game until someone is back.
    const short = [0, 1, 2, 3].some((s) => !this.players[s] && !this.athletes[s]!.id);
    if (short) {
      if (this.phase !== VolleyPhase.Interrupted) {
        this.phase = VolleyPhase.Interrupted;
        this.flight = null;
        this.windup = null;
        this.pending.fill(null);
        this.plans.fill(null);
      }
      return;
    }
    if (this.phase === VolleyPhase.Interrupted) return this.prepare(slotSide(this.server), true);
    if (this.phase === VolleyPhase.Serve) return this.stepServe();
    this.stepRally();
  }

  private stepServe(): void {
    const slot = this.server;
    const id = this.players[slot]!;
    const side = slotSide(slot);
    if (!id) {
      const a = this.athletes[slot]!;
      const spot = serviceSpot(slot, this.swapped);
      if (this.tick >= this.until && Math.hypot(a.x - spot.x, a.z - spot.z) < 0.2) {
        // An athlete serves at a player's lane more often than not, so they get to play the ball.
        const half = this.halfOfSlot(slot);
        const humans = teamSlots(1 - side).map((s) => this.feetOf(s)).filter((f, i) => f && this.players[teamSlots(1 - side)[i]!]) as Feet[];
        const r = this.rng;
        const target = humans.length && r.next() < 0.7 ? humans[Math.floor(r.next() * humans.length)]! : courtPoint(1 - half, 3 + r.next() * 4.5, (r.next() * 2 - 1) * 3.2);
        const power = r.next() < 0.3 ? 0.8 : r.next() < 0.08 ? 1.02 : 0.6 + r.next() * 0.35;
        const shot = serveShot(a.x, C.y, a.z, volleyYaw(a.x, a.z, target.x, target.z), half, power, () => r.next());
        this.launch({ ...shot, tick: this.tick, slot });
      }
      return;
    }
    if (this.tick >= this.until) {
      const s = serviceSpot(slot, this.swapped);
      this.award(1 - side, 'Time violation', { x: s.x, y: C.y + VOLLEY_BALL_RADIUS, z: s.z });
    }
  }

  private stepRally(): void {
    const shot = this.flight!;
    const last = slotSide(shot.slot);
    const tick = this.tick;
    if (!this.netChecked) {
      const at = netTick(shot);
      if (at === null) this.netChecked = true;
      else if (tick >= at) {
        this.netChecked = true;
        const b = hitsNet(shot);
        if (b) return this.award(1 - last, 'Into the net', b);
        if (this.tryBlock(shot, at)) return;
      }
    }
    // Players who pressed in time.
    for (let slot = 0; slot < 4; slot++) {
      const q = this.pending[slot];
      if (!this.players[slot] || !q) continue;
      if (q.shot !== shot || (q.until < tick && !q.spike)) {
        this.pending[slot] = null;
        continue;
      }
      const feet = this.feetOf(slot);
      if (!feet) continue;
      const side = slotSide(slot);
      const half = this.halfOfSlot(slot);
      if (q.spike) {
        if (tick < q.until) continue;
        this.pending[slot] = null;
        this.windup = null;
        const at = tick - q.lag;
        const ball = sampleFlight(shot, at);
        const c = contactFor('over', MAX_TOUCHES - 1, half, feet.x, feet.y, feet.z, ball, shot.kind);
        if (c) return this.touch(slot, this.timed(c, shot, feet.y, q.pressed), at, ball, q.yaw, false);
        continue;
      }
      const at = tick - q.lag;
      const ball = sampleFlight(shot, at);
      const c = contactFor(q.intent, this.touchesOf(side), half, feet.x, feet.y, feet.z, ball, shot.kind);
      // A spike needs the approach jump: met at hand height without one, it's a shot.
      if (c) return this.touch(slot, this.timed(c.kind === 'spike' ? { ...c, kind: 'shot' } : c, shot, feet.y, q.pressed), at, ball, q.yaw, false);
    }
    // Athletes play their touches.
    for (let slot = 0; slot < 4; slot++) if (!this.players[slot] && this.athleteTouch(slot)) return;
    if (tick >= shot.tick + shot.duration) {
      const ball = sampleFlight(shot, tick);
      const inside = landsIn(shot);
      // In: the side whose half it came down in loses. Out: the side that touched it last.
      const loser = inside ? halfOf(courtSide(shot.to[2]), this.swapped) : last;
      this.award(1 - loser, inside ? 'Ball down' : 'Out', ball);
    }
  }

  /**
   * Who plays the ball next on the side whose half it's coming down in, or -1: the one nearer where it'll be met
   * for a first touch (a player keeps a ball that's theirs unless their athlete partner is much nearer), else the
   * partner of whoever touched it last.
   */
  private playerFor(shot: VolleyShot): number {
    const half = courtSide(shot.to[2]);
    const side = halfOf(half, this.swapped);
    const touches = this.touchesOf(side);
    if (touches >= MAX_TOUCHES) return -1;
    // An athlete lets a ball from the other side that's going out go.
    if (this.touchSide !== side && !landsIn(shot)) return -1;
    if (touches > 0 && !this.lastWasBlock) return partnerOf(this.lastSlot);
    const meet = tickAtHeight(shot, C.y + IDEAL.pass) ?? shot.tick + shot.duration;
    const ball = sampleFlight(shot, meet);
    const [a, b] = teamSlots(side).map((s) => {
      const f = this.feetOf(s);
      return f ? Math.hypot(f.x - ball.x, f.z - ball.z) : 99;
    }) as [number, number];
    const [sa, sb] = teamSlots(side) as [number, number];
    const human = (s: number): boolean => this.players[s] !== 0;
    if (human(sa) !== human(sb)) {
      const [h, ai, dh, dai] = human(sa) ? [sa, sb, a, b] : [sb, sa, b, a];
      return dh <= dai + 1.6 ? h : ai;
    }
    return a <= b ? sa : sb;
  }

  /** An athlete's touch, if this is the tick for it. True when they hit the ball. */
  private athleteTouch(slot: number): boolean {
    const shot = this.flight!;
    const a = this.athletes[slot]!;
    if (!a.id || a.down > this.tick) return false;
    const plan = this.planFor(slot);
    if (!plan) return false;
    const tick = this.tick;
    const side = slotSide(slot);
    const half = this.halfOfSlot(slot);
    const feet = { x: a.x, y: C.y, z: a.z };
    if (plan.spike) {
      // The approach jump, then the spike as the hand meets the ball.
      if (tick === plan.tick - SPIKE_WINDUP && Math.hypot(a.x - plan.x, a.z - plan.z) < 1.2) {
        this.windup = { slot, tick };
        a.hop = tick;
      }
      if (tick < plan.tick) return false;
      if (this.windup?.slot === slot) {
        const ball = sampleFlight(shot, tick);
        const c = contactFor('over', MAX_TOUCHES - 1, half, feet.x, feet.y, feet.z, ball, shot.kind);
        if (c) {
          this.touch(slot, { ...c, quality: plan.quality }, tick, ball, 0, true);
          return true;
        }
        this.windup = null;
      }
      // Not up in time: play it as a shot when it comes down to the hands.
      this.plans[slot] = { ...plan, spike: false, tick: tickAtHeight(shot, C.y + IDEAL.shot, tick) ?? tick };
      return false;
    }
    if (tick < plan.tick) return false;
    const ball = sampleFlight(shot, tick);
    const c = contactFor(plan.intent, this.touchesOf(side), half, feet.x, feet.y, feet.z, ball, shot.kind);
    if (!c) {
      // Missed it: they let it go.
      if (tick > plan.tick + 3) this.plans[slot] = { ...plan, tick: 1e9 };
      return false;
    }
    // A dive comes up short about half the time, and a hard spike beats a dig more often than not.
    const beaten = shot.kind === 'spike' ? [0.5, 0.36, 0.12][shot.quality]! : shot.kind === 'serve' ? [0.14, 0.03, 0][shot.quality]! : shot.kind === 'block' && shot.quality === Quality.Perfect ? 0.7 : 0;
    if ((c.dive && this.rng.next() < 0.45) || this.rng.next() < beaten) {
      this.plans[slot] = { ...plan, tick: 1e9 };
      return false;
    }
    this.touch(slot, { ...c, kind: c.kind === 'spike' ? 'shot' : c.kind, quality: c.dive ? (Math.max(plan.quality, Quality.Good) as Quality) : plan.quality }, tick, ball, 0, true);
    return true;
  }

  /** The athlete's plan for this flight, made once when it's theirs to play. */
  private planFor(slot: number): Plan | null {
    const shot = this.flight;
    if (!shot || this.phase !== VolleyPhase.Rally) return null;
    const existing = this.plans[slot];
    if (existing?.serial === shot.serial) return existing.tick >= 1e9 ? null : existing;
    if (this.playerFor(shot) !== slot) return null;
    const side = slotSide(slot);
    const touches = this.touchesOf(side);
    const intent: Intent = touches >= 2 ? 'over' : 'play';
    const from = Math.max(this.tick, shot.tick);
    // A third touch up at the net is a spike; otherwise met at the touch's ideal height.
    let spike = false;
    let at: number | null;
    if (intent === 'over') {
      const t = tickAtHeight(shot, C.y + IDEAL.spike, from);
      if (t !== null && t - SPIKE_WINDUP >= this.tick && Math.abs(sampleFlight(shot, t).z - C.z) <= 2.8 && this.rng.next() > 0.14) {
        spike = true;
        at = t;
      } else at = tickAtHeight(shot, C.y + IDEAL.shot, from);
    } else at = tickAtHeight(shot, C.y + (touches === 1 ? IDEAL.set : IDEAL.pass), from);
    at ??= tickAtHeight(shot, C.y + 0.5, from);
    if (at === null) return null;
    const b = sampleFlight(shot, at);
    const half = this.halfOfSlot(slot);
    // Stand just behind where the ball will be (towards the baseline), so it comes down in front.
    const plan: Plan = { serial: shot.serial, intent, tick: at, x: b.x, z: clamp(b.z + halfSign(half) * (spike ? 0.35 : 0.2), Math.min(C.z, C.z + halfSign(half) * 12), Math.max(C.z, C.z + halfSign(half) * 12)), spike, quality: this.rollQuality(shot.kind) };
    if (courtSide(plan.z) !== half) plan.z = C.z + halfSign(half) * 0.3;
    this.plans[slot] = plan;
    return plan;
  }

  /** Where an athlete without the ball should be: receiving, covering, at the net to block, or deep to dig. */
  private placeFor(slot: number): { x: number; z: number } {
    const side = slotSide(slot);
    const half = this.halfOfSlot(slot);
    const lane = slot % 2 ? 1.9 : -1.9;
    const partner = partnerOf(slot);
    const partnerFeet = this.feetOf(partner);
    if (this.phase === VolleyPhase.Serve) {
      if (this.server === slot) return serviceSpot(slot, this.swapped);
      // The server's partner waits at the net to block; the receivers stand back.
      if (slotSide(this.server) === side) return courtPoint(half, 1.6, lane * 0.6);
      return restSpot(slot, this.swapped);
    }
    if (this.phase !== VolleyPhase.Rally || !this.flight) return restSpot(slot, this.swapped);
    const shot = this.flight;
    const ballHalf = courtSide(shot.to[2]);
    const touches = this.touchesOf(side);
    if (ballHalf === half && touches < MAX_TOUCHES) {
      // Ours to play, and the partner has it: get ready for the next touch.
      if (touches === 0) return passTarget(partner, half);
      if (touches === 1 && this.lastSlot === slot) return courtPoint(half, 3.4, clamp((partnerFeet?.x ?? C.x) - C.x + lane * 0.8, -2.6, 2.6));
      return courtPoint(half, 3.0, lane * 0.4);
    }
    // Defence. A player near the net blocks, so their athlete digs deep; otherwise the even slot blocks.
    const human = this.players[partner] !== 0;
    const blocks = human ? !partnerFeet || Math.abs(partnerFeet.z - C.z) > 3 : slot % 2 === 0;
    const theirs = 1 - side;
    const building = this.touchSide === theirs && ballHalf !== half;
    const attackX = building && shot.kind === 'set' ? shot.to[0] : building ? sampleFlight(shot, this.tick).x : C.x;
    if (blocks) return building ? courtPoint(half, 0.55, clamp(attackX - C.x, -3.4, 3.4)) : courtPoint(half, 2.2, lane * 0.5);
    return building ? courtPoint(half, 5.6, clamp(-(attackX - C.x) * 0.5, -2.8, 2.8)) : courtPoint(half, 5.0, lane * 0.5);
  }

  private moveAthlete(slot: number): void {
    const a = this.athletes[slot]!;
    if (!a.id) return;
    const tick = this.tick;
    let target: { x: number; z: number };
    let speed = JOG;
    let watch: { x: number; z: number } = { x: C.x, z: C.z };
    if (this.players[slot]) target = benchSpot(slot, this.swapped);
    else {
      const plan = this.phase === VolleyPhase.Rally ? this.planFor(slot) : null;
      // A beat to read where the ball's going: longer off a spike.
      const reading = !!plan && !!this.flight && tick < this.flight.tick + (this.flight.kind === 'spike' ? SPIKE_READ : this.flight.kind === 'block' ? 5 : 3);
      if (plan && !reading) {
        target = { x: plan.x, z: plan.z };
        speed = this.flight?.kind === 'spike' ? RUN * 0.6 : RUN;
      } else if (plan) target = { x: a.x, z: a.z };
      else target = this.placeFor(slot);
      if (this.flight && this.phase === VolleyPhase.Rally) {
        watch = sampleFlight(this.flight, tick);
        // A spike's coming: the blocker jumps with the hitter.
        const w = this.windup;
        if (w && slotSide(w.slot) !== slotSide(slot) && !a.blockAt && Math.abs(a.z - C.z) < BLOCK_NET && tick - a.hop > HOP_TICKS) {
          // Most of the time on time; now and then late.
          a.blockAt = w.tick + SPIKE_WINDUP - 3 + (this.rng.next() < 0.4 ? 9 : 0);
        }
        if (a.blockAt && tick >= a.blockAt) {
          a.hop = tick;
          a.blockAt = 0;
        }
      }
    }
    // Between halves (changing ends, or a bench on the other side), round the net posts, not through the net.
    if (courtSide(target.z) !== courtSide(a.z) && Math.abs(a.x - C.x) < 5.2) target = { x: C.x + (a.x >= C.x ? 5.4 : -5.4), z: a.z + (C.z - a.z) * 0.6 };
    const hopping = tick - a.hop < HOP_TICKS;
    const dx = target.x - a.x;
    const dz = target.z - a.z;
    const dist = Math.hypot(dx, dz);
    // On the sand after a dive, or in the air, they go nowhere (a spike's approach carries them a little).
    const pace = a.down > tick ? 0 : hopping ? 1.5 : dist > 1.2 ? speed : Math.max(1.2, speed * 0.5);
    const travel = Math.min(dist, TICK_DT * pace);
    if (dist > 0.004) {
      a.x += (dx / dist) * travel;
      a.z += (dz / dist) * travel;
    }
    const moving = travel / TICK_DT;
    a.yaw = dist > 0.3 && moving > 0.5 ? volleyYaw(a.x - dx, a.z - dz, a.x, a.z) : volleyYaw(a.x, a.z, watch.x, watch.z);
    const t = (tick - a.hop) / HOP_TICKS;
    const y = C.y + (hopping ? 4 * HOP_HEIGHT * t * (1 - t) : 0);
    const act = hopping || a.cheer > tick ? PartyAct.Cheer : PartyAct.None;
    this.hooks.stage(a.id, a.x, a.z, a.yaw, hopping || a.down > tick ? 0 : moving, act, y);
  }

  private stepCrowd(): void {
    for (const c of this.crowd) {
      if (!c.id || !this.hooks.isAlive(c.id)) continue;
      this.hooks.stage(c.id, c.x, c.z, c.yaw, 0, c.cheer > this.tick ? PartyAct.Cheer : PartyAct.Chat, C.y);
    }
  }

  state(): VolleyStateMessage {
    return {
      type: VOLLEY_STATE_TYPE,
      tick: this.tick,
      phase: this.phase,
      scores: [this.scores[0], this.scores[1]],
      players: [...this.players],
      athletes: this.athletes.map((a, s) => (this.players[s] ? 0 : a.id)) as VolleyStateMessage['athletes'],
      server: this.server,
      swapped: this.swapped,
      until: this.until,
      hits: this.hits,
      touches: this.touches,
      flight: this.flight,
      windup: this.windup,
      point: this.point,
      final: this.final,
    };
  }

  /** Ids of the athletes posted at the court (on it or on the sideline), for tests. */
  athleteIds(): number[] {
    return this.athletes.map((a) => a.id);
  }

  /** Ids of the crowd along the sidelines, for tests. */
  crowdIds(): number[] {
    return this.crowd.map((c) => c.id);
  }

  /** Players near enough to the court to be sent its state. */
  near(ids: Iterable<number>): number[] {
    const out: number[] = [];
    for (const id of ids) {
      const p = this.sim.players.get(id);
      if (p && Math.hypot(p.x - C.x, p.z - C.z) <= VOLLEY_VIEW_RADIUS) out.push(id);
    }
    return out;
  }
}

