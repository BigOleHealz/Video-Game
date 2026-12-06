import {
  BOAT_PACKAGE_REACH,
  BUYER_LEVEL,
  BUYER_REACH,
  buyerSpots,
  carryHeat,
  FOOT_PACKAGE_REACH,
  GUARD_BOATS,
  inWater,
  isBoat,
  isDead,
  landed,
  MAX_SMUGGLE_PACKAGES,
  PACKAGE_LIFE_TICKS,
  PACKAGE_PRICE,
  PACKAGE_REACH,
  packageY,
  passEnd,
  pickDropZone,
  pickGladeZone,
  atCampStash,
  CAMP_STASH,
  GLADE_DROP_EVERY,
  planDrop,
  POLICE_DELAY_TICKS,
  PURSUIT_TICKS,
  seabedY,
  SMUGGLE_FIRST_TICKS,
  SMUGGLE_PERIOD_TICKS,
  SMUGGLE_STATE_TYPE,
  SMUGGLE_WARNING_TICKS,
  SmugglePhase,
  starsFor,
  SWIM_DRAFT,
  TICK_HZ,
  WATER_LEVEL,
  type BuyerSpot,
  type PlanePass,
  type Rng,
  type Simulation,
  type SmugglePackage,
  type SmuggleStateMessage,
} from '@game/shared';
import type { Police } from './police';

export interface SmugglingHooks {
  /** Pays a player (the room's economy). */
  give(id: number, amount: number, reason: string): void;
  /** Sends `count` police boats to hold off (x, z) until `until` (the marine unit), taking any wanted player they see there. */
  guard(x: number, z: number, count: number, until: number, tick: number): void;
}

export interface SmugglingOptions {
  /** Ticks between drops, and before the first. */
  period?: number;
  first?: number;
  /** Off: no drops (zombie rooms, tests that don't want them). */
  enabled?: boolean;
  /** Every this many drops comes in over Sawgrass Island's swamp (where the layout has it; 0 never). */
  swampEvery?: number;
}

/**
 * The drug-drop smuggling run (shared smuggling.ts, docs/PLAN.md). Owns the schedule, the drop under way, the packages
 * out there and who carries how many. Packages are plain points checked against the players each tick while any are
 * out (no physics bodies), so there's nothing to dispose beyond the maps.
 *
 * Carrying holds a player at carryHeat(count) or more. Someone who had the police switched off has them switched on
 * while they carry (and back off once they sell or lose the load): otherwise the run is free money for half the room.
 * Taking a package isn't seen by anyone, so it raises the stars without contact: the police boats sent to the zone a
 * minute after splashdown (and any other crime) are what find a carrier.
 */
export class SmugglingRun {
  private readonly spots: BuyerSpot[];
  private packages = new Map<number, SmugglePackage>();
  private carrying = new Map<number, number>();
  /** Carriers whose police this run switched on (they had them off). */
  private forced = new Set<number>();
  private phase: SmugglePhase = SmugglePhase.Idle;
  private round = 0;
  /** Drops started in this room, for the swamp's turn. */
  private drops = 0;
  private zone = { x: 0, z: 0 };
  private pass: PlanePass = { x: 0, z: 0, yaw: 0, start: 0 };
  private buyer = 255;
  private warned = 0;
  private dropTick = 0;
  private guarded = false;
  /** This drop is over the swamp: the buyer waits at the smuggler's camp, and no police boats come (they can't follow into the flats). */
  private swamp = false;
  private readonly swampEvery: number;
  /** The camp's footlocker: the tick it's full again (0: full). Only where the layout has the camp. */
  private stash = 0;
  private readonly hasStash: boolean;
  private nextDrop: number;
  private nextId = 1;
  private readonly period: number;
  readonly enabled: boolean;
  private revision = 0;
  private sentRevision = 0;
  private readonly joined = new Set<number>();

  constructor(
    private sim: Simulation,
    private police: Police,
    private rng: Rng,
    private hooks: SmugglingHooks,
    options: SmugglingOptions = {},
  ) {
    this.spots = buyerSpots(sim.layout.lands);
    this.period = options.period ?? SMUGGLE_PERIOD_TICKS;
    this.swampEvery = this.spots.some((s) => s.swamp) ? (options.swampEvery ?? GLADE_DROP_EVERY) : 0;
    this.hasStash = this.spots.some((s) => s.swamp);
    this.nextDrop = options.first ?? SMUGGLE_FIRST_TICKS;
    this.enabled = (options.enabled ?? true) && this.spots.length > 0 && sim.layout.lands.length > 0;
  }

  /** The packages still out there (taken ones are gone). */
  list(): SmugglePackage[] {
    return [...this.packages.values()];
  }

  /** How many packages a player carries. */
  carried(id: number): number {
    return this.carrying.get(id) ?? 0;
  }

  /** Whether a player's police are held on by their load (the police switch does nothing until they sell or lose it). */
  holdsPolice(id: number): boolean {
    return this.carried(id) > 0;
  }

  get state(): SmugglePhase {
    return this.phase;
  }

  get buyerSpot(): BuyerSpot | undefined {
    return this.spots[this.buyer];
  }

  /**
   * Interact at the smuggler's camp's footlocker: a full one pays CAMP_STASH.cash at once (like the heists) and fills
   * again CAMP_STASH.refillSeconds later. True when it paid.
   */
  use(id: number, tick: number): boolean {
    if (!this.enabled || !this.hasStash) return false;
    if (this.stash && tick >= this.stash) this.stash = 0;
    if (this.stash) return false;
    const p = this.sim.players.get(id);
    if (!p || isDead(p) || p.down || p.vehicle || !atCampStash(p.x, p.y, p.z)) return false;
    this.stash = Math.max(1, tick + Math.round(CAMP_STASH.refillSeconds * TICK_HZ));
    this.hooks.give(id, CAMP_STASH.cash, 'stash');
    this.revision++;
    return true;
  }

  /** The footlocker's state: the tick it's full again, 0 while it's full. */
  get stashFull(): number {
    return this.stash;
  }

  /** Whether a drop is over Sawgrass Island's swamp. */
  get overSwamp(): boolean {
    return this.swamp;
  }

  /**
   * Starts a drop now at (x, z), or at a zone picked as usual (tests, and the SMUGGLE_AT knob). Every `swampEvery`th
   * drop (or one asked for with `swamp`) comes in over the swamp, the buyer waiting at the smuggler's camp. False when
   * none could be planned.
   */
  start(tick: number, at?: { x: number; z: number }, swamp?: boolean): boolean {
    const over = swamp ?? (this.swampEvery > 0 && (this.drops + 1) % this.swampEvery === 0);
    const zone = at ?? (over ? pickGladeZone(this.sim.layout.lands, this.rng) : pickDropZone(this.sim.layout.lands, this.rng));
    if (!zone) return false;
    this.drops++;
    this.swamp = over;
    this.round = (this.round + 1) & 0xffff;
    this.phase = SmugglePhase.Warning;
    this.zone = { x: zone.x, z: zone.z };
    this.warned = tick;
    this.dropTick = tick + SMUGGLE_WARNING_TICKS;
    this.guarded = false;
    // The camp's buyer deals only for the swamp's drops; the sea's are at the city spots.
    const choices = this.spots.map((s, k) => (!!s.swamp === over ? k : -1)).filter((k) => k >= 0);
    this.buyer = choices.length ? choices[this.rng.int(0, choices.length)]! : 255;
    const plan = planDrop(this.sim.layout.lands, this.rng, zone.x, zone.z, this.dropTick, this.nextId, over);
    this.nextId = ((this.nextId + plan.packages.length - 1) % 250) + 1;
    this.pass = plan.pass;
    // A drop on top of one still out there (only a test does that): the old packages stay where they are.
    for (const p of plan.packages) {
      if (this.packages.size >= MAX_SMUGGLE_PACKAGES) break;
      while (this.packages.has(p.id)) p.id = (p.id % 250) + 1;
      this.packages.set(p.id, p);
    }
    this.nextDrop = tick + this.period;
    this.revision++;
    return true;
  }

  step(tick: number): void {
    // The footlocker fills again: everyone is told, so the prompt comes back.
    if (this.stash && tick >= this.stash) {
      this.stash = 0;
      this.revision++;
    }
    if (this.enabled && this.phase === SmugglePhase.Idle && tick >= this.nextDrop && !this.start(tick)) this.nextDrop = tick + this.period;
    if (this.phase === SmugglePhase.Warning && tick >= this.dropTick) {
      this.phase = SmugglePhase.Live;
      this.revision++;
    }
    if (this.packages.size) this.grab(tick);
    if (this.carrying.size) {
      this.holdHeat();
      this.sell(tick);
    }
    // Packages nobody took sink out of reach, or wash away.
    for (const [id, p] of this.packages) {
      if (tick < p.land + PACKAGE_LIFE_TICKS) continue;
      this.packages.delete(id);
      this.revision++;
    }
    if (this.phase === SmugglePhase.Live) {
      // The marine unit reaches the zone a minute after splashdown, while there's anything left to fight over.
      const firstLand = this.dropTick + (this.packages.size ? Math.min(...[...this.packages.values()].map((p) => p.land - p.release)) : 0);
      if (!this.guarded && tick >= firstLand + POLICE_DELAY_TICKS) {
        this.guarded = true;
        const until = Math.max(tick, ...[...this.packages.values()].map((p) => p.land + PACKAGE_LIFE_TICKS));
        if ((this.packages.size || this.carrying.size) && !this.swamp) this.hooks.guard(this.zone.x, this.zone.z, GUARD_BOATS, until, tick);
      }
      if (!this.packages.size && tick >= passEnd(this.pass)) {
        this.phase = SmugglePhase.Idle;
        this.revision++;
      }
    }
  }

  /** Whoever reaches a landed package first takes it: the nearest on the same tick, the lower id on a tie. */
  private grab(tick: number): void {
    const players = [...this.sim.players].sort((a, b) => a[0] - b[0]);
    for (const [pid, p] of this.packages) {
      if (!landed(p, tick)) continue;
      const py = packageY(p, tick);
      const afloat = !p.sinker && py <= WATER_LEVEL + 0.5;
      let best = 0;
      let bestD = Infinity;
      for (const [id, pl] of players) {
        if (isDead(pl) || pl.down) continue;
        let d = Infinity;
        const v = pl.vehicle ? this.sim.vehicles.get(pl.vehicle) : undefined;
        if (v) {
          // At a boat's helm (not riding along): a floater alongside the hull.
          if (afloat && isBoat(v) && v.driver === id && !pl.seat) d = Math.hypot(v.x - p.x, v.z - p.z) <= BOAT_PACKAGE_REACH ? Math.hypot(v.x - p.x, v.z - p.z) : Infinity;
        } else if (inWater(pl)) {
          // Swimmers lie flat: the body is SWIM_DRAFT above the feet.
          const r = Math.hypot(pl.x - p.x, pl.y + SWIM_DRAFT - py, pl.z - p.z);
          if (r <= PACKAGE_REACH) d = r;
        } else {
          const r = Math.hypot(pl.x - p.x, pl.z - p.z);
          if (r <= FOOT_PACKAGE_REACH && Math.abs(pl.y - py) < 1.5) d = r;
        }
        if (d < bestD) {
          bestD = d;
          best = id;
        }
      }
      if (!best) continue;
      this.packages.delete(pid);
      this.carrying.set(best, this.carried(best) + 1);
      this.revision++;
    }
  }

  /** Every carrier at carryHeat(count) or more, with the police switched on for them if they had them off. */
  private holdHeat(): void {
    for (const [id, count] of this.carrying) {
      const s = this.police.sessions.get(id);
      if (!s) continue;
      if (!s.enabled) {
        this.police.setEnabled(id, true);
        this.forced.add(id);
      }
      const floor = carryHeat(count);
      if (s.heat < floor) s.heat = floor;
    }
  }

  /** A carrier at the buyer's boat sells everything they carry, unless the police are in pursuit. */
  private sell(tick: number): void {
    const spot = this.spots[this.buyer];
    if (!spot) return;
    for (const [id, count] of [...this.carrying]) {
      const p = this.sim.players.get(id);
      if (!p || isDead(p)) continue;
      const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
      const at = v ?? p;
      if (Math.hypot(at.x - spot.x, at.z - spot.z) > BUYER_REACH || Math.abs((v ? WATER_LEVEL : p.y) - WATER_LEVEL) > BUYER_LEVEL) continue;
      if (this.inPursuit(id, tick)) continue;
      this.carrying.delete(id);
      this.hooks.give(id, count * PACKAGE_PRICE, 'smuggling');
      this.release(id);
      this.revision++;
    }
  }

  /** Whether the police have seen `id` in the last PURSUIT_TICKS (the buyer won't deal with a chase on his tail). */
  inPursuit(id: number, tick: number): boolean {
    const s = this.police.sessions.get(id);
    return !!s?.enabled && starsFor(s.heat) > 0 && s.lastContact > 0 && tick - s.lastContact < PURSUIT_TICKS;
  }

  /** A carrier died at (x, y, z): their packages drop there, floating or sinking in the water, lying on land. */
  playerDied(id: number, x: number, y: number, z: number, tick: number, swimming: boolean): void {
    const count = this.carried(id);
    if (!count) return;
    this.carrying.delete(id);
    const lands = this.sim.layout.lands;
    const bottom = seabedY(lands, x, z);
    const wet = swimming || y < WATER_LEVEL + 0.3;
    for (let i = 0; i < count && this.packages.size < MAX_SMUGGLE_PACKAGES; i++) {
      let pid = this.nextId;
      while (this.packages.has(pid)) pid = (pid % 250) + 1;
      this.nextId = (pid % 250) + 1;
      const a = (i / count) * Math.PI * 2;
      const r = count > 1 ? 0.8 : 0;
      const px = x + Math.cos(a) * r;
      const pz = z + Math.sin(a) * r;
      // Deep under, they go down with them; otherwise they bob up (or lie where they fell on land).
      const sinker = wet && y < WATER_LEVEL - 2;
      const py = !wet ? y : sinker ? Math.max(bottom + 0.2, Math.min(y, WATER_LEVEL - 0.5)) : WATER_LEVEL;
      this.packages.set(pid, { id: pid, x: px, z: pz, y: py, release: tick, land: tick, sinker });
    }
    if (this.phase === SmugglePhase.Idle) this.phase = SmugglePhase.Live;
    // Police dropping their heat at the death is theirs; the switch goes back to how it was.
    this.release(id);
    this.revision++;
  }

  /** The player left: what they carried is gone with them. */
  remove(id: number): void {
    this.joined.delete(id);
    this.forced.delete(id);
    if (this.carrying.delete(id)) this.revision++;
  }

  join(id: number): void {
    this.joined.add(id);
  }

  /** Puts a carrier's police switch back off if the run switched it on. */
  private release(id: number): void {
    if (this.forced.delete(id)) this.police.setEnabled(id, false);
  }

  stateMessage(): SmuggleStateMessage {
    return {
      type: SMUGGLE_STATE_TYPE,
      round: this.round,
      phase: this.phase,
      zone: this.zone,
      buyer: this.buyer,
      warned: this.warned,
      stash: this.stash,
      pass: this.pass,
      packages: this.list(),
      carriers: [...this.carrying].map(([id, count]) => ({ id, count })),
    };
  }

  /** Sends everyone the state when it changed, and a newcomer their first copy. */
  flush(players: Iterable<number>, send: (id: number, message: SmuggleStateMessage) => void): void {
    const all = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    if (!all && !this.joined.size) return;
    const message = this.stateMessage();
    if (all) for (const id of players) send(id, message);
    else for (const id of this.joined) send(id, message);
    this.joined.clear();
  }

  dispose(): void {
    this.packages.clear();
    this.carrying.clear();
    this.forced.clear();
    this.joined.clear();
  }
}
