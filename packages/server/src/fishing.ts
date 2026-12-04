import {
  biteChance,
  BITE_CAP_SECONDS,
  CAST_CHARGE_SECONDS,
  castDistance,
  CastMode,
  createRng,
  fightStep,
  FISHING_LINES_TYPE,
  FISHING_STATE_TYPE,
  FishingActionCode,
  fishingNotice,
  FishingPhase,
  groundAt,
  inWater,
  isBoat,
  isDead,
  isDiving,
  isRecord,
  isRiding,
  isTrolling,
  LAND_LINE,
  LURE_MIN_WATER,
  lurePoint,
  rollCatch,
  runWarning,
  schoolNear,
  lureWater,
  startFight,
  STRIKE_SECONDS,
  TICK_HZ,
  type Fight,
  type FishingLine,
  type FishingLinesMessage,
  type FishingNotice,
  type FishingStateMessage,
  type FishKind,
  type Rng,
  type Simulation,
} from '@game/shared';

/** What fishing needs from the rest of the room. */
export interface FishingHooks {
  /** The player has a rod and it's out (gear.ts). */
  rodOut(id: number): boolean;
  /**
   * A fish landed: put it in the catch bag (or pay for it). Returns whether it was kept (false: the bag is full and it
   * was let go) and what it is worth.
   */
  store(id: number, fish: { kind: FishKind; lengthCm: number; record: boolean }): { kept: boolean; value: number };
}

/** The private state goes out this often while a fish is on (ticks), and the lines to everyone at most this often. */
const FIGHT_SEND_TICKS = 3;
const LINES_TICKS = 3;
/** A lure being reeled in comes back at this speed (m/s), and is out of the water this close (m). */
const RETRIEVE_SPEED = 4;
/** Holding Fire this long with a lure out starts reeling it back in (s): a tap doesn't. */
const RETRIEVE_HOLD = 0.25;

interface Angler {
  phase: FishingPhase;
  mode: CastMode;
  /** Where they last aimed. */
  yaw: number;
  lureX: number;
  lureZ: number;
  /** How much line is out to the lure while it waits (the cast's length, less what was reeled in). */
  line: number;
  /** Fire went down at this tick (charging a cast or reeling a lure); -1 while it's up, -2 while it's still held from something that ended (it must come up before it can cast). */
  fireAt: number;
  /** The lure went in at this tick; the strike ends at this tick. */
  castAt: number;
  strikeUntil: number;
  /** The fish that bit, waiting for the hook to be set. */
  bite: { kind: FishKind; lengthCm: number } | null;
  fight: Fight | null;
  notice: number;
  noticeSeq: number;
  landed: FishingStateMessage['landed'];
  landedSeq: number;
  dirty: boolean;
}

/**
 * Rod fishing on the server (rules and the fight in shared/fishing.ts). With a rod out, Fire is the rod's: hold to
 * charge a cast and let go to throw it; with a lure out, hold to reel it back; on a strike, press to set the hook; with
 * a fish on, hold to reel and let go to give line. Landed fish go to the catch bag through `store`. Each angler hears
 * about their own state when it changes (a few times a second during a fight); everyone gets the lines, so they see
 * the rod, the line and the splashing fish.
 */
export class Fishing {
  private readonly anglers = new Map<number, Angler>();
  private readonly rng: Rng;
  private linesKey = '';

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: FishingHooks,
    seed = 1,
  ) {
    this.rng = createRng(seed);
  }

  /** Whether `id` can fish where they are: alive, rod out, on their feet (not swimming) or in a boat. */
  canFish(id: number): boolean {
    const p = this.sim.players.get(id);
    if (!p || isDead(p) || !this.hooks.rodOut(id) || inWater(p) || isDiving(p) || isRiding(p)) return false;
    if (!p.vehicle) return true;
    const v = this.sim.vehicles.get(p.vehicle);
    return !!v && isBoat(v);
  }

  /** Whether Fire is the rod's for `id` now (the gun must not also fire). */
  armed(id: number): boolean {
    return this.canFish(id);
  }

  join(id: number): void {
    this.anglers.set(id, this.fresh());
    // The newcomer hears the lines as they stand on the next send.
    this.linesKey = '';
  }

  remove(id: number): void {
    this.anglers.delete(id);
  }

  /** The angler's phase, for tests and the debug hook. */
  phase(id: number): FishingPhase {
    return this.anglers.get(id)?.phase ?? FishingPhase.Idle;
  }

  fightOf(id: number): Fight | null {
    return this.anglers.get(id)?.fight ?? null;
  }

  /** One input's Fire and aim (the camera's yaw: casts go where they look). Returns true if the rod took Fire. */
  input(id: number, fire: boolean, yaw: number, tick: number): boolean {
    const a = this.anglers.get(id);
    if (!a) return false;
    a.yaw = yaw;
    if (!this.canFish(id)) {
      if (a.phase !== FishingPhase.Idle) this.end(a, 'Lost the fish.');
      a.fireAt = -1;
      return false;
    }
    const down = fire && a.fireAt === -1;
    const up = !fire && a.fireAt >= 0;
    if (down) a.fireAt = tick;
    if (a.phase === FishingPhase.Idle && up) this.cast(id, a, Math.min(1, (tick - a.fireAt) / (CAST_CHARGE_SECONDS * TICK_HZ)), tick);
    else if (a.phase === FishingPhase.Strike && fire) {
      // Hook set: the fight starts with the line that's out, the fish where the lure was.
      const p = this.sim.players.get(id)!;
      const bite = a.bite!;
      a.fight = startFight(bite.kind, bite.lengthCm, this.rng.int(1, 0x7fffffff), Math.max(LAND_LINE + 2, Math.hypot(a.lureX - p.x, a.lureZ - p.z)), Math.atan2(a.lureX - p.x, a.lureZ - p.z));
      a.bite = null;
      a.phase = FishingPhase.Fight;
      this.say(a, 'Fish on! Hold to reel.');
    }
    if (!fire) a.fireAt = -1;
    return true;
  }

  /** A FishingAction from the client: reel an unhooked lure straight in, or pick the rig for the next cast. */
  action(id: number, code: number, mode: number): void {
    const a = this.anglers.get(id);
    if (!a) return;
    if (code === FishingActionCode.Mode && (mode === CastMode.Bottom || mode === CastMode.Mid)) {
      if (a.mode === mode) return;
      a.mode = mode;
      this.say(a, mode === CastMode.Bottom ? 'Bottom rig: for reef and wreck fish.' : 'Mid-water rig: for tuna, mackerel and marlin. Troll it behind a moving boat.');
    } else if (code === FishingActionCode.ReelIn && (a.phase === FishingPhase.Out || a.phase === FishingPhase.Strike)) {
      a.phase = FishingPhase.Idle;
      a.bite = null;
      a.dirty = true;
    }
  }

  step(tick: number): void {
    const dt = 1 / TICK_HZ;
    const lands = this.sim.layout.lands;
    for (const [id, a] of this.anglers) {
      if (a.phase === FishingPhase.Idle) continue;
      const p = this.sim.players.get(id);
      if (!p || !this.canFish(id)) {
        this.end(a, 'Lost the fish.');
        continue;
      }
      if (a.phase === FishingPhase.Fight) {
        const f = a.fight!;
        const result = fightStep(f, a.fireAt >= 0, dt);
        // The fish is out along its bearing, as far as the line reaches.
        a.lureX = p.x + Math.sin(f.bearing) * f.lineOut;
        a.lureZ = p.z + Math.cos(f.bearing) * f.lineOut;
        if (result === 'landed') this.land(id, a);
        else if (result === 'snapped') this.end(a, 'The line snapped.');
        else if (result === 'thrown') this.end(a, 'The hook pulled free: keep the line tight.');
        else if (result === 'spooled') this.end(a, 'It stripped the reel. Line gone.');
        else if (tick % FIGHT_SEND_TICKS === 0) a.dirty = true;
        continue;
      }
      // A lure in the water trails behind a moving boat (the line holds it), and comes back while Fire is held.
      const dx = a.lureX - p.x;
      const dz = a.lureZ - p.z;
      const d = Math.hypot(dx, dz);
      if (a.fireAt >= 0 && tick - a.fireAt >= RETRIEVE_HOLD * TICK_HZ && a.phase === FishingPhase.Out) a.line -= RETRIEVE_SPEED * dt;
      if (a.line <= LAND_LINE) {
        a.phase = FishingPhase.Idle;
        if (a.fireAt >= 0) a.fireAt = -2;
        a.dirty = true;
        continue;
      }
      if (d > a.line) {
        a.lureX = p.x + (dx * a.line) / d;
        a.lureZ = p.z + (dz * a.line) / d;
      }
      const water = lureWater(lands, a.lureX, a.lureZ);
      // Dragged up onto the land (or a sandbar), the lure is out of the water.
      if (water < LURE_MIN_WATER * 0.5) {
        a.phase = FishingPhase.Idle;
        a.dirty = true;
        continue;
      }
      if (a.phase === FishingPhase.Strike) {
        if (tick >= a.strikeUntil) {
          a.bite = null;
          a.phase = FishingPhase.Out;
          a.castAt = tick;
          this.say(a, 'Too slow: the fish spat the hook.');
        }
        continue;
      }
      // Once a second (spread over the anglers), the lure may get a bite.
      if ((tick + id) % TICK_HZ !== 0) continue;
      const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
      const speed = v ? Math.abs(v.speed) : 0;
      const ground = groundAt(a.lureX, a.lureZ, water);
      const chance = biteChance(ground, a.mode, speed, water, !p.vehicle);
      const waited = (tick - a.castAt) / TICK_HZ;
      if (chance <= 0 || (this.rng.next() >= chance && waited < BITE_CAP_SECONDS)) continue;
      a.bite = rollCatch(this.rng, ground, a.mode, isTrolling(a.mode, speed), schoolNear(a.lureX, a.lureZ, tick / TICK_HZ));
      a.phase = FishingPhase.Strike;
      a.strikeUntil = tick + STRIKE_SECONDS * TICK_HZ;
      a.dirty = true;
    }
  }

  /** Each angler's own state when it changed; everyone the lines when they changed. */
  flush(players: Iterable<number>, tick: number, send: (id: number, message: FishingStateMessage | FishingLinesMessage) => void): void {
    const ids = [...players];
    for (const id of ids) {
      const a = this.anglers.get(id);
      if (!a?.dirty) continue;
      a.dirty = false;
      send(id, this.stateFor(a));
    }
    if (tick % LINES_TICKS !== 0) return;
    const lines = this.lines();
    const key = lines.map((l) => `${l.id}:${l.phase}:${l.lureX.toFixed(1)}:${l.lureZ.toFixed(1)}:${l.kind}:${l.running ? 1 : 0}`).join('|');
    if (key === this.linesKey) return;
    this.linesKey = key;
    const message: FishingLinesMessage = { type: FISHING_LINES_TYPE, lines };
    for (const id of ids) send(id, message);
  }

  /** Every angler with a rod out (and alive). */
  lines(): FishingLine[] {
    const out: FishingLine[] = [];
    for (const [id, a] of this.anglers) {
      if (!this.canFish(id)) continue;
      out.push({ id, phase: a.phase, lureX: a.lureX, lureZ: a.lureZ, kind: a.fight?.kind ?? -1, running: !!a.fight && a.fight.run > 0 });
    }
    return out;
  }

  /** A newly joined player hears the lines as they stand. */
  joinedLines(): FishingLinesMessage {
    return { type: FISHING_LINES_TYPE, lines: this.lines() };
  }

  stateFor(a: Angler): FishingStateMessage {
    const f = a.fight;
    return {
      type: FISHING_STATE_TYPE,
      phase: a.phase,
      mode: a.mode,
      notice: a.notice,
      noticeSeq: a.noticeSeq,
      lureX: a.lureX,
      lureZ: a.lureZ,
      landedSeq: a.landedSeq,
      fight: f ? { kind: f.kind, lengthCm: f.lengthCm, tension: f.tension, lineOut: f.lineOut, stamina: f.stamina, running: f.run > 0, warning: runWarning(f) } : null,
      landed: a.landed,
    };
  }

  /** The message `id` would get now (tests). */
  stateOf(id: number): FishingStateMessage | null {
    const a = this.anglers.get(id);
    return a ? this.stateFor(a) : null;
  }

  dispose(): void {
    this.anglers.clear();
  }

  private cast(id: number, a: Angler, power: number, tick: number): void {
    const p = this.sim.players.get(id)!;
    const at = lurePoint(p.x, p.z, a.yaw, power);
    const water = lureWater(this.sim.layout.lands, at.x, at.z);
    if (!(water >= LURE_MIN_WATER)) return this.say(a, 'Cast into open water.');
    a.lureX = at.x;
    a.lureZ = at.z;
    a.line = castDistance(power);
    a.castAt = tick;
    a.phase = FishingPhase.Out;
    a.dirty = true;
  }

  private land(id: number, a: Angler): void {
    const f = a.fight!;
    const record = isRecord(f.kind, f.lengthCm);
    const { kept, value } = this.hooks.store(id, { kind: f.kind, lengthCm: f.lengthCm, record });
    a.landed = { kind: f.kind, lengthCm: f.lengthCm, value, record, kept };
    a.landedSeq = (a.landedSeq + 1) & 0xff;
    this.end(a, kept ? 'Landed!' : 'Bag full: you let it go. Sell your catch.');
  }

  private end(a: Angler, text: FishingNotice): void {
    a.phase = FishingPhase.Idle;
    if (a.fireAt >= 0) a.fireAt = -2;
    a.fight = null;
    a.bite = null;
    this.say(a, text);
  }

  private say(a: Angler, text: FishingNotice): void {
    a.notice = fishingNotice(text);
    a.noticeSeq = (a.noticeSeq + 1) & 0xff;
    a.dirty = true;
  }

  private fresh(): Angler {
    return { phase: FishingPhase.Idle, mode: CastMode.Bottom, yaw: 0, lureX: 0, lureZ: 0, line: 0, fireAt: -1, castAt: 0, strikeUntil: 0, bite: null, fight: null, notice: 0, noticeSeq: 0, landed: null, landedSeq: 0, dirty: true };
  }
}
