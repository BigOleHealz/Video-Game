import {
  HEAVY_ROUND,
  BODY_RADIUS,
  CHEETAH,
  FIRE_DAMAGE,
  FIRE_PERIOD,
  FIRE_VEHICLE_BURN,
  FIRE_LIFE_TICKS,
  GRENADE_POWER,
  HEAD_Y,
  MAX_FIRES,
  MAX_THROWN,
  MOLOTOV_LIFE_TICKS,
  THROW_SPECS,
  ThrownKind,
  WATER_LEVEL,
  fireRadius,
  inFire,
  isBoat,
  molotovSpill,
  seabedY,
  stepThrown,
  type FirePool,
  type Simulation,
  type Target,
  type Thrown,
  type ThrowWorld,
} from '@game/shared';
import { isDogId } from '@game/shared';
import { pastWindows, type Glass } from './glass';

/** A throwable smashes a whole window it meets on a ray flatter than this (|dy|): flown into it, not dropped onto it. */
const THROWN_SMASH_DY = 0.9;

/** How high a dog stands, for a bottle meeting it (m). */
const DOG_TOP = 0.7;

/** What the thrown weapons need from combat: the blast, setting people alight, hurting people and cars. */
export interface ThrowHost {
  blast(x: number, y: number, z: number, tick: number, source: number, attacker: number, power: number): void;
  ignite(id: number, tick: number, attacker: number): void;
  hurt(id: number, amount: number, tick: number, attacker: number): boolean;
  damageVehicle(id: number, amount: number, tick: number, attacker: number): void;
  /** Everyone on foot and alive now (players, pedestrians, officers, the infected, dogs). */
  people(): readonly Target[];
  /** Scares the street round (x, z) out to `radius`. */
  alarm(x: number, z: number, radius: number, tick: number): void;
  /** Whether `id` is still a player in the room (so their fire's kills are theirs). */
  isPlayer(id: number): boolean;
  /** The room's breakable building glass, where it has any. */
  glass?(): Glass | undefined;
}

/** People this close to a bottle's flight (body radius plus the bottle's) take it in the chest and it breaks on them. */
const BOTTLE_HIT = BODY_RADIUS + 0.08;
/** How far (m) below a splash's point the fuel can find ground to burn on (a step, a kerb): further and it's lost over an edge. */
const SPILL_DROP = 3;
/** Fire scares people this far out (m). */
const FIRE_SCARE = 9;

/**
 * Grenades and Molotovs once they leave the hand (shared throwables.ts), and the fires Molotovs start. Owned by the
 * room's Combat, which hands in what's thrown and does the damage through ThrowHost.
 */
export class Throwables {
  private thrown: Thrown[] = [];
  private fires: FirePool[] = [];
  private nextThrown = 1;
  private nextFire = 1;
  private readonly world: ThrowWorld;
  /** Bottles broken and grenades gone off since the room started (tests). */
  burst = 0;

  constructor(private readonly sim: Simulation, private readonly host: ThrowHost) {
    const physics = sim.physics;
    const lands = sim.layout.lands;
    this.world = {
      // Through a window that's gone, and through a whole one it's thrown into (it smashes; not one it rests or rolls
      // against, which the straight-down probes are), into the room behind it or out of one. A kit building's empty
      // shell, or the wall round the glass, it bounces off as before.
      raycast: (ox, oy, oz, dx, dy, dz, max, skip) => {
        const glass = host.glass?.();
        return pastWindows(glass, (x, y, z, m) => physics.raycast(x, y, z, dx, dy, dz, m, skip), ox, oy, oz, dx, dy, dz, max,
          (pane) => glass!.isBroken(pane) || (Math.abs(dy) < THROWN_SMASH_DY && glass!.hit(pane, HEAVY_ROUND)));
      },
      surfaceRay: (ox, oy, oz, dx, dy, dz, max) => {
        const glass = host.glass?.();
        return pastWindows(glass, (x, y, z, m) => physics.surfaceRay(x, y, z, dx, dy, dz, m), ox, oy, oz, dx, dy, dz, max, (pane) => glass!.isBroken(pane));
      },
      seabed: (x, z) => seabedY(lands, x, z),
    };
  }

  /** Something leaves the hand (or drops from it). A grenade's fuse is the tick it goes off. */
  add(t: Omit<Thrown, 'id'>, tick: number): Thrown {
    if (this.thrown.length >= MAX_THROWN) this.finish(this.thrown.shift()!, tick);
    const thrown: Thrown = { ...t, id: this.nextThrown };
    if (thrown.kind === ThrownKind.Molotov) thrown.fuse = tick + MOLOTOV_LIFE_TICKS;
    this.nextThrown = this.nextThrown >= 0xffff ? 1 : this.nextThrown + 1;
    this.thrown.push(thrown);
    return thrown;
  }

  step(tick: number): void {
    if (this.thrown.length) this.fly(tick);
    if (this.fires.length) this.burn(tick);
  }

  private fly(tick: number): void {
    const done: Thrown[] = [];
    for (const t of this.thrown) {
      const x0 = t.x;
      const y0 = t.y;
      const z0 = t.z;
      const hit = stepThrown(t, this.world);
      if (t.kind === ThrownKind.Molotov) {
        // A bottle breaks on the first person in its way, or anything hard enough, or in the water (and goes out).
        const person = this.bottleMeets(t, x0, y0, z0);
        if (person) {
          t.x = person.x;
          t.y = person.y;
          t.z = person.z;
          this.host.ignite(person.id, tick, t.thrower);
          done.push(t);
          continue;
        }
        if (hit && (hit.kind === 'water' || hit.speed >= THROW_SPECS[t.kind].shatter)) {
          done.push(t);
          continue;
        }
      }
      if (t.fuse !== undefined && tick >= t.fuse) done.push(t);
    }
    for (const t of done) {
      const i = this.thrown.indexOf(t);
      if (i >= 0) this.thrown.splice(i, 1);
      this.finish(t, tick);
    }
  }

  /** The person (if any) a bottle's flight this tick passed through, and the point on its path where it met them. */
  private bottleMeets(t: Thrown, x0: number, y0: number, z0: number): { id: number; x: number; y: number; z: number } | null {
    const mx = t.x - x0;
    const my = t.y - y0;
    const mz = t.z - z0;
    const len2 = mx * mx + mz * mz;
    let best: { id: number; x: number; y: number; z: number; s: number } | null = null;
    for (const p of this.host.people()) {
      if (p.id === t.thrower) continue;
      if (Math.abs(p.x - x0) > 25 || Math.abs(p.z - z0) > 25) continue;
      let s = len2 > 1e-9 ? ((p.x - x0) * mx + (p.z - z0) * mz) / len2 : 0;
      s = Math.max(0, Math.min(1, s));
      const cx = x0 + mx * s - p.x;
      const cz = z0 + mz * s - p.z;
      if (cx * cx + cz * cz > BOTTLE_HIT * BOTTLE_HIT) continue;
      const y = y0 + my * s;
      // A dog only stops a bottle that comes in low (knee high).
      if (y < p.y || y > p.y + (isDogId(p.id) ? DOG_TOP : HEAD_Y + 0.15)) continue;
      if (!best || s < best.s) best = { id: p.id, x: x0 + mx * s, y, z: z0 + mz * s, s };
    }
    return best;
  }

  /** A grenade goes off, or a bottle breaks (and its fuel catches, unless it's in the water). */
  private finish(t: Thrown, tick: number): void {
    this.burst++;
    if (t.kind === ThrownKind.Grenade) {
      this.host.blast(t.x, t.y, t.z, tick, 0, this.host.isPlayer(t.thrower) ? t.thrower : 0, t.wet ? GRENADE_POWER * 0.5 : GRENADE_POWER);
      return;
    }
    if (t.wet || t.y < WATER_LEVEL) return;
    this.spill(t, tick);
  }

  /** A Molotov's fuel splashes out from where it broke and catches: a main pool and runs of fuel on ahead. */
  private spill(t: Thrown, tick: number): void {
    const physics = this.sim.physics;
    for (const s of molotovSpill(t.id, t.vx, t.vz)) {
      const x = t.x + s.dx;
      const z = t.z + s.dz;
      // The ground under each splash: from a little above the break down to SPILL_DROP below it, never through a wall.
      const top = t.y + 0.6;
      if (s.dx || s.dz) {
        const l = Math.hypot(s.dx, s.dz);
        const wall = physics.raycast(t.x, top, t.z, s.dx / l, 0, s.dz / l, l);
        if (wall) continue;
      }
      const down = physics.surfaceRay(x, top, z, 0, -1, 0, top - t.y + SPILL_DROP);
      if (!down || down.t <= 0 || down.ny < 0.6) continue;
      const y = top - down.t;
      if (y < WATER_LEVEL) continue;
      this.addFire({ id: 0, x, y, z, radius: s.radius, tick: tick + s.delay, thrower: t.thrower });
    }
    this.host.alarm(t.x, t.z, FIRE_SCARE * 2, tick);
  }

  private addFire(f: FirePool): void {
    if (this.fires.length >= MAX_FIRES) this.fires.shift();
    f.id = this.nextFire;
    this.nextFire = this.nextFire >= 0xffff ? 1 : this.nextFire + 1;
    this.fires.push(f);
  }

  /** Every FIRE_PERIOD ticks the fire hurts what's in it; pools that have burnt out go. */
  private burn(tick: number): void {
    this.fires = this.fires.filter((f) => tick - f.tick < FIRE_LIFE_TICKS);
    if (tick % FIRE_PERIOD !== 0) return;
    const people = this.host.people();
    for (const f of this.fires) {
      const r = fireRadius(f, tick);
      if (r <= 0) continue;
      const attacker = f.thrower && this.host.isPlayer(f.thrower) ? f.thrower : 0;
      for (const p of people) {
        if (!inFire(f, p.x, p.y, p.z, tick, BODY_RADIUS * 0.5)) continue;
        this.host.ignite(p.id, tick, attacker);
        this.host.hurt(p.id, FIRE_DAMAGE, tick, attacker);
      }
      for (const v of this.sim.vehicles.values()) {
        if (v.wrecked || isBoat(v) || Math.abs(v.y - f.y) > 1.5) continue;
        const dx = v.x - f.x;
        const dz = v.z - f.z;
        const reach = r + CHEETAH.halfWidth;
        if (dx * dx + dz * dz > reach * reach) continue;
        this.host.damageVehicle(v.id, FIRE_VEHICLE_BURN, tick, attacker);
      }
      if (tick % (FIRE_PERIOD * 3) === 0) this.host.alarm(f.x, f.z, FIRE_SCARE, tick);
    }
  }

  /** Thrown things in the air or lying live, for the snapshot. */
  thrownList(): readonly Thrown[] {
    return this.thrown;
  }

  /** Burning pools (and ones about to catch), for the snapshot. */
  fireList(): readonly FirePool[] {
    return this.fires;
  }

  dispose(): void {
    this.thrown = [];
    this.fires = [];
  }
}
