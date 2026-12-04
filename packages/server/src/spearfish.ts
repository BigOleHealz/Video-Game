import {
  bountyKind,
  canSpearfish,
  catchPoints,
  FISH,
  fishContact,
  fishValue,
  fishKey,
  fishPose,
  liveStartle,
  MAX_REWIND_TICKS,
  MAX_SPEAR_SHOTS,
  MAX_STUCK,
  MAX_STUCK_PER_ANIMAL,
  toBodyFrame,
  type SpearStuck,
  RESTOCK_TICKS,
  SCHOOLS,
  seabedY,
  SPEAR_ANIMAL_DAMAGE,
  spearRay,
  SPEAR_RANGE,
  SPEAR_RELOAD_TICKS,
  SPEAR_STATE_TYPE,
  SpearHit,
  STARTLE_RADIUS,
  TICK_HZ,
  TROPHY_SCALE,
  WATER_LEVEL,
  type BagFish,
  type Catch,
  type FishKind,
  type FishPose,
  type InputCommand,
  type Ray,
  type Simulation,
  type SpearShot,
  type SpearStateMessage,
  type SpearTally,
  type Startle,
} from '@game/shared';

/** What spearfishing needs from the rest of the room. */
export interface SpearHooks {
  /** Whether the diver's catch bag takes a fish of this size now (and tells them why when it doesn't). */
  canStore(id: number, kind: FishKind, lengthCm: number): boolean;
  /** Puts a landed fish in the diver's bag. */
  store(id: number, fish: BagFish): void;
  /** The nearest sea animal along a ray within `max` (Marine.trace). */
  traceAnimal(ray: Ray, max: number): { id: number; t: number } | null;
  /** Hurts an animal; returns whether the hit killed it. */
  hurtAnimal(id: number, amount: number, tick: number): boolean;
  /** A charging shark struck in time flinches; returns whether it did. */
  parryAnimal(id: number, tick: number): boolean;
  /** Whether a spear can still stay in this animal (it's drawn, not blown apart). */
  animalCarries(id: number): boolean;
  /** Where the animal is and which way it faces now. */
  animalPose(id: number): { x: number; y: number; z: number; yaw: number; pitch: number } | null;
}
/** How far past the spot a spear lands its tip is buried in the animal (m). */
const EMBED = 0.2;

type Send = (id: number, message: SpearStateMessage) => void;

/** How far apart the seabed is sampled along a spear's flight. */
const SEABED_STEP = 0.5;
/** A school's loop reaches at most this far past its half-widths (the per-fish wobble plus a bolt). */
const SCHOOL_REACH = 0.25 + 0.4 + 1.6;

/**
 * Spearfishing on the server (rules and fish in shared/spearfish.ts). Fire while `canSpearfish` casts a spear
 * instead of a gun: it stops at the surface, the seabed, a wall or a hull, and lands on the first fish (as the diver's
 * client drew them, up to MAX_REWIND_TICKS back) or sea animal in its path. A speared fish goes into the diver's catch bag (server/fish-market.ts; a full bag leaves it in the water) and
 * its place stays empty for RESTOCK_TICKS; the spear startles any school it passes. Everyone gets the reef's state
 * when it changes: at most a message a shot.
 */
export class Spearfishing {
  private readonly reloadUntil = new Map<number, number>();
  private readonly tallies = new Map<number, SpearTally>();
  /** Speared fish key → the tick it's back. */
  private readonly speared = new Map<number, number>();
  private readonly startles: (Startle | null)[] = SCHOOLS.map(() => null);
  private shots: SpearShot[] = [];
  /** Spears lodged in animals, oldest first. */
  private stuck: SpearStuck[] = [];
  private serial = 0;
  private revision = 0;
  private sentRevision = -1;
  private readonly dirty = new Set<number>();
  private readonly pose: FishPose = { x: 0, z: 0, depth: 0, yaw: 0, roll: 0, scale: 1 };

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: SpearHooks,
  ) {}

  /** Whether `id` holds the speargun now (Fire is theirs, not the gun's). */
  armed(id: number): boolean {
    const p = this.sim.players.get(id);
    return !!p && p.vehicle === 0 && canSpearfish(p);
  }

  /** One input's Fire button. Returns true if the speargun took the press (the gun must not also fire). */
  input(id: number, input: InputCommand, fire: boolean, tick: number): boolean {
    if (!this.armed(id)) return false;
    if (!fire || tick < (this.reloadUntil.get(id) ?? 0)) return true;
    this.reloadUntil.set(id, tick + SPEAR_RELOAD_TICKS);
    this.cast(id, input, tick);
    return true;
  }

  step(tick: number): void {
    // A spear stays in its animal until the body is gone (blown apart, or floated off and hidden).
    if (this.stuck.length) {
      const kept = this.stuck.filter((k) => this.hooks.animalCarries(k.animal));
      if (kept.length !== this.stuck.length) {
        this.stuck = kept;
        this.revision++;
      }
    }
    for (const [key, until] of this.speared) {
      if (tick < until) continue;
      this.speared.delete(key);
      this.revision++;
    }
    for (let i = 0; i < this.startles.length; i++) {
      if (this.startles[i] && !liveStartle(this.startles[i], tick)) {
        // Back on its loop: forget it quietly (clients drop it by the same rule).
        this.startles[i] = null;
      }
    }
  }

  join(id: number): void {
    this.dirty.add(id);
  }

  remove(id: number): void {
    this.reloadUntil.delete(id);
    this.tallies.delete(id);
    this.dirty.delete(id);
  }

  tally(id: number): SpearTally {
    let t = this.tallies.get(id);
    if (!t) {
      t = { seq: 0, last: null, points: 0, catches: 0, streak: 0, best: FISH.map(() => 0) };
      this.tallies.set(id, t);
    }
    return t;
  }

  stateFor(id: number): SpearStateMessage {
    return {
      type: SPEAR_STATE_TYPE,
      revision: this.revision,
      startles: this.startles.slice(),
      speared: [...this.speared].map(([key, until]) => ({ key, until })),
      shots: this.shots,
      stuck: this.stuck.slice(),
      you: this.tallies.get(id) ?? { seq: 0, last: null, points: 0, catches: 0, streak: 0, best: FISH.map(() => 0) },
    };
  }

  /** Sends everyone the reef if it changed (with the shots since last time), and anyone whose tally changed their copy. */
  flush(players: Iterable<number>, send: Send): void {
    const all = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    if (all) for (const id of players) send(id, this.stateFor(id));
    else for (const id of this.dirty) if (this.sim.players.has(id)) send(id, this.stateFor(id));
    this.dirty.clear();
    this.shots = [];
  }

  /** Whether a fish is speared now. */
  isSpeared(key: number): boolean {
    return this.speared.has(key);
  }

  private cast(id: number, input: InputCommand, tick: number): void {
    const p = this.sim.players.get(id)!;
    const ray: Ray = spearRay(p.x, p.y, p.z, input.yaw, input.pitch ?? 0);
    let reach = this.clearRun(ray);
    // The fish as this diver's client drew them (it draws the world about 100 ms behind).
    const view = input.view ? Math.max(tick - MAX_REWIND_TICKS, Math.min(tick, input.view)) : tick;
    const seconds = view / TICK_HZ;
    let fish: { school: number; index: number; t: number; scale: number } | null = null;
    for (let s = 0; s < SCHOOLS.length; s++) {
      const school = SCHOOLS[s]!;
      // Cheap reject: the ray's closest approach to the loop's centre, flat.
      const ex = school.x - ray.ox;
      const ez = school.z - ray.oz;
      const flat = Math.hypot(ray.dx, ray.dz);
      const loop = Math.max(school.rx, school.rz) * 1.22 + SCHOOL_REACH;
      if (Math.hypot(ex, ez) > reach + loop) continue;
      if (flat > 1e-6 && Math.abs(ex * ray.dz - ez * ray.dx) / flat > loop + 0.5) continue;
      const startle = this.startles[s];
      const live = startle && startle.tick <= view ? liveStartle(startle, view) : null;
      for (let i = 0; i < school.count; i++) {
        if (this.speared.has(fishKey(s, i))) continue;
        const pose = fishPose(school, i, seconds, live, this.pose);
        const t = fishContact(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, pose, school.kind);
        if (t < reach && (!fish || t < fish.t)) fish = { school: s, index: i, t, scale: pose.scale };
      }
    }
    if (fish) reach = fish.t;
    const animal = this.hooks.traceAnimal(ray, reach);
    if (animal) {
      fish = null;
      reach = animal.t;
    }
    // A fish the bag can't take is left in the water: the spear stops at it and counts as neither a hit nor a miss.
    let refused = false;
    if (fish) {
      const lengthCm = Math.round(FISH[SCHOOLS[fish.school]!.kind]!.length * fish.scale * 100);
      if (!this.hooks.canStore(id, SCHOOLS[fish.school]!.kind, lengthCm)) {
        refused = true;
        fish = null;
      }
    }
    const to: [number, number, number] = [ray.ox + ray.dx * reach, ray.oy + ray.dy * reach, ray.oz + ray.dz * reach];
    // A hit on an animal: it takes the spear, and a shark charging at the right moment flinches instead of biting.
    let parry = false;
    if (animal) {
      const killed = this.hooks.hurtAnimal(animal.id, SPEAR_ANIMAL_DAMAGE, tick);
      if (!killed) parry = this.hooks.parryAnimal(animal.id, tick);
      this.lodge(animal.id, to, ray);
    }
    if (this.shots.length < MAX_SPEAR_SHOTS) {
      this.shots.push({ shooter: id, tick, from: [ray.ox, ray.oy, ray.oz], to, hit: fish ? SpearHit.Fish : animal ? SpearHit.Animal : SpearHit.Miss, target: fish ? fishKey(fish.school, fish.index) : animal ? animal.id : 0, parry });
    }
    this.revision++;
    this.startleNear(ray, reach, tick);
    const tally = this.tally(id);
    if (!fish) {
      if (tally.streak && !refused) {
        tally.streak = 0;
        this.dirty.add(id);
      }
      return;
    }
    const school = SCHOOLS[fish.school]!;
    this.speared.set(fishKey(fish.school, fish.index), tick + RESTOCK_TICKS);
    const lengthCm = Math.round(FISH[school.kind]!.length * fish.scale * 100);
    const trophy = fish.scale >= TROPHY_SCALE;
    const bounty = bountyKind(tick) === school.kind;
    const streak = tally.streak + 1;
    const points = catchPoints(school.kind, lengthCm, trophy, streak, bounty);
    const best = lengthCm > tally.best[school.kind]!;
    if (best) tally.best[school.kind] = lengthCm;
    const bagged: BagFish = { kind: school.kind, lengthCm, trophy, bounty };
    // `cash` is what the fish will fetch at the stall (before the stall's own demand), not paid now.
    const landed: Catch = { kind: school.kind, lengthCm, points, cash: fishValue(bagged), trophy, bounty, best, streak };
    Object.assign(tally, { seq: (tally.seq + 1) & 0xff, last: landed, points: tally.points + points, catches: tally.catches + 1, streak });
    this.dirty.add(id);
    this.hooks.store(id, bagged);
  }

  /** Leaves the spear in animal `id`, tip a little inside where it struck, remembered in the animal's own frame. */
  private lodge(id: number, to: readonly [number, number, number], ray: Ray): void {
    const pose = this.hooks.animalPose(id);
    if (!pose || !this.hooks.animalCarries(id)) return;
    const at = toBodyFrame(pose.yaw, pose.pitch, to[0] + ray.dx * EMBED - pose.x, to[1] + ray.dy * EMBED - pose.y, to[2] + ray.dz * EMBED - pose.z);
    const dir = toBodyFrame(pose.yaw, pose.pitch, ray.dx, ray.dy, ray.dz);
    this.stuck.push({ serial: this.serial++ & 0xffff, animal: id, at, dir });
    // At most a few to an animal and a couple of dozen in the room: the oldest drop out.
    let mine = 0;
    for (let i = this.stuck.length - 1; i >= 0; i--) {
      if (this.stuck[i]!.animal !== id || ++mine <= MAX_STUCK_PER_ANIMAL) continue;
      this.stuck.splice(i, 1);
    }
    if (this.stuck.length > MAX_STUCK) this.stuck.splice(0, this.stuck.length - MAX_STUCK);
  }

  /** How far a spear flies before the surface, the seabed, the shore, a wall or a hull stops it. */
  private clearRun(ray: Ray): number {
    let reach = SPEAR_RANGE;
    // The surface: a spear doesn't leave the water.
    if (ray.dy > 1e-6) reach = Math.min(reach, (WATER_LEVEL - ray.oy) / ray.dy);
    const lands = this.sim.layout.lands;
    for (let t = SEABED_STEP; t < reach; t += SEABED_STEP) {
      const y = ray.oy + ray.dy * t;
      if (y <= seabedY(lands, ray.ox + ray.dx * t, ray.oz + ray.dz * t)) {
        reach = t - SEABED_STEP / 2;
        break;
      }
    }
    const wall = this.sim.physics.raycast(ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, reach);
    return Math.max(0, wall ? Math.min(reach, wall.t) : reach);
  }

  /** Every school whose loop the spear's path passed close to bolts from the nearest point of that path. */
  private startleNear(ray: Ray, reach: number, tick: number): void {
    for (let s = 0; s < SCHOOLS.length; s++) {
      if (liveStartle(this.startles[s], tick)) continue;
      const school = SCHOOLS[s]!;
      const flat = ray.dx * ray.dx + ray.dz * ray.dz;
      const along = flat > 1e-9 ? Math.max(0, Math.min(reach, ((school.x - ray.ox) * ray.dx + (school.z - ray.oz) * ray.dz) / flat)) : 0;
      const x = ray.ox + ray.dx * along;
      const z = ray.oz + ray.dz * along;
      if (Math.hypot(x - school.x, z - school.z) > Math.max(school.rx, school.rz) + STARTLE_RADIUS) continue;
      this.startles[s] = { tick, x, z };
    }
  }
}
