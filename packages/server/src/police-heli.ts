import {
  createHeli,
  createRng,
  fall,
  flyTowards,
  flyVelocity,
  heliAltitude,
  heliShotCooldown,
  heliShotDamage,
  heliSnapshot,
  HELI_FIRE_RANGE,
  HELI_FIRST_SHOT_TICKS,
  HELI_HIT_RADIUS,
  HELI_HIT_Y,
  HELI_ID_BASE,
  HELI_ID_END,
  HELI_ORBIT_RADIUS,
  HELI_ORBIT_SPEED,
  HELI_SIGHT,
  HELI_SPEED,
  HELI_STARS,
  HELI_WRECK_TICKS,
  isDead,
  MAX_HELIS,
  orbitVelocity,
  raySphere,
  sinkHeli,
  starsFor,
  submerged,
  TICK_DT,
  WATER_LEVEL,
  yawTowards,
  type HeliSnapshot,
  type HeliState,
  type Ray,
  type Rng,
  type Simulation,
} from '@game/shared';
import type { Police } from './police';

/** It looks for its suspect this often (ticks). */
const SIGHT_TICKS = 9;
/** Contact this recent (ticks) still counts as knowing where the suspect is: it flies to the last sighting. */
const FRESH = 90;
/** Searching a last-known spot, it circles wider and slower. */
const SEARCH_RADIUS = 45;
const SEARCH_SPEED = 12;
/** New helicopters come in from this far out (m), from the side furthest from every player. */
const SPAWN_RANGE = 260;
/** A leaving helicopter is cleared once this far (m) from every player. */
const GONE_RANGE = 250;
/** The marksman sits in the side door, this far below the hit sphere's centre. */
const DOOR_DROP = 0.6;
/** Chest height of the suspect on foot; a car's cabin. */
const CHEST = 1.0;
const CABIN = 1.0;
/** The sight line stops this short of a car (its own body would block it). */
const CAR_END = 2.6;
/** Rewind history kept for lag-compensated hits (ticks). */
const HISTORY = 16;

type Mode = 'chase' | 'leave' | 'down';

interface Heli {
  state: HeliState;
  target: number;
  mode: Mode;
  nextSight: number;
  seen: boolean;
  /** Tick it last caught sight of the suspect after losing them (0 while not seen). */
  seenSince: number;
  /** Tick it last had them in view. */
  lastSeen: number;
  nextShot: number;
  /** Tick it hit the ground, once down. */
  landedAt: number;
  /** Who shot it down. */
  killer: number;
  /** Came down in the sea: it splashes in and sinks instead of going up. */
  sinking?: boolean;
  away: { x: number; z: number };
  history: { tick: number; x: number; y: number; z: number }[];
}

/**
 * The police helicopter (shared/heli.ts has the numbers and the flight model). From HELI_STARS a
 * helicopter flies in from beyond sight and circles the suspect, nose and searchlight on them,
 * reporting contact to the police while it can see them, so they are much harder to shake; it
 * follows a car from above. Lost, it circles the last sighting. A marksman in the door fires on a
 * cooldown. It can be shot down: it spins and falls, explodes where it lands (or splashes into the bay and sinks), and the pilot's
 * death is a crime against an officer. Under HELI_STARS it flies off.
 */
export class PoliceHelis {
  readonly helis = new Map<number, Heli>();
  enabled = true;
  /** Fires a blast where a downed helicopter lands, credited to whoever shot it down. */
  onCrash?: (x: number, y: number, z: number, tick: number, attacker: number) => void;
  /** A crime by `player`: bringing one down. */
  onCrime?: (player: number, tick: number) => void;
  private nextId = HELI_ID_BASE;
  private rng: Rng;

  constructor(
    private sim: Simulation,
    private police: Police,
    seed = 31,
  ) {
    this.rng = createRng(seed);
  }

  snapshot(): HeliSnapshot[] {
    return [...this.helis.values()].map((h) => heliSnapshot(h.state));
  }

  /** The helicopter after `target`, if any. */
  after(target: number): HeliState | undefined {
    for (const h of this.helis.values()) if (h.target === target && h.mode === 'chase') return h.state;
    return undefined;
  }

  step(tick: number): void {
    for (const h of [...this.helis.values()]) {
      if (h.mode === 'down') this.falling(h, tick);
      else this.think(h, tick);
      h.history.push({ tick, x: h.state.x, y: h.state.y, z: h.state.z });
      if (h.history.length > HISTORY) h.history.shift();
    }
    if (this.enabled) this.dispatch(tick);
  }

  /** The nearest helicopter a shot along `ray` hits before `reach`, as the shooter saw it at `view`. */
  trace(ray: Ray, reach: number, view: number): { id: number; t: number } | null {
    let best: { id: number; t: number } | null = null;
    for (const h of this.helis.values()) {
      if (h.mode === 'down' && h.landedAt) continue;
      const at = this.at(h, view);
      const t = raySphere(ray, at.x, at.y + HELI_HIT_Y, at.z, HELI_HIT_RADIUS);
      if (t !== null && t <= reach && (!best || t < best.t)) best = { id: h.state.id, t };
    }
    return best;
  }

  /** Damage from a player's shot or a blast. At zero it goes down. */
  damage(id: number, amount: number, tick: number, attacker = 0): void {
    const h = this.helis.get(id);
    if (!h || h.mode === 'down') return;
    h.state.health = Math.max(0, h.state.health - amount);
    if (h.state.health > 0) return;
    h.mode = 'down';
    h.state.down = true;
    h.state.light = 0;
    h.killer = attacker;
    if (attacker) this.onCrime?.(attacker, tick);
  }

  private at(h: Heli, view: number): { x: number; y: number; z: number } {
    for (let i = h.history.length - 1; i >= 0; i--) if (h.history[i]!.tick <= view) return h.history[i]!;
    return h.history[0] ?? h.state;
  }

  private dispatch(tick: number): void {
    if (this.helis.size >= MAX_HELIS) return;
    for (const [id, s] of this.police.sessions) {
      if (this.helis.size >= MAX_HELIS) return;
      if (!s.enabled || starsFor(s.heat) < HELI_STARS || tick - s.lastContact > FRESH) continue;
      const p = this.sim.players.get(id);
      if (!p || isDead(p)) continue;
      if ([...this.helis.values()].some((h) => h.target === id && h.mode !== 'down')) continue;
      this.spawn(id, s.lastX, s.lastZ, tick);
    }
  }

  private spawn(target: number, x: number, z: number, tick: number): void {
    // From the bearing furthest from every other player, so it isn't seen popping in.
    let best = 0;
    let bestScore = -1;
    const start = this.rng.next() * Math.PI * 2;
    for (let i = 0; i < 8; i++) {
      const a = start + (i / 8) * Math.PI * 2;
      const sx = x + Math.cos(a) * SPAWN_RANGE;
      const sz = z + Math.sin(a) * SPAWN_RANGE;
      let score = Infinity;
      for (const p of this.sim.players.values()) score = Math.min(score, Math.hypot(p.x - sx, p.z - sz));
      if (score > bestScore) {
        bestScore = score;
        best = a;
      }
    }
    const sx = x + Math.cos(best) * SPAWN_RANGE;
    const sz = z + Math.sin(best) * SPAWN_RANGE;
    const id = this.allocate();
    if (id === null) return;
    const state = createHeli(id, sx, heliAltitude(this.sim.layout.buildings, sx, sz), sz, yawTowards(sx, sz, x, z));
    this.helis.set(id, { state, target, mode: 'chase', nextSight: tick, seen: false, seenSince: 0, lastSeen: -1e9, nextShot: 0, landedAt: 0, killer: 0, away: { x: sx, z: sz }, history: [] });
  }

  private allocate(): number | null {
    for (let i = 0; i < HELI_ID_END - HELI_ID_BASE; i++) {
      const id = this.nextId;
      this.nextId = this.nextId + 1 >= HELI_ID_END ? HELI_ID_BASE : this.nextId + 1;
      if (!this.helis.has(id)) return id;
    }
    return null;
  }

  private think(h: Heli, tick: number): void {
    const v = h.state;
    const s = this.police.sessions.get(h.target);
    const p = this.sim.players.get(h.target);
    const wanted = !!s && !!p && s.enabled && !isDead(p) && starsFor(s.heat) >= HELI_STARS;
    if (!wanted && h.mode === 'chase') {
      h.mode = 'leave';
      h.seen = false;
      v.light = 0;
    }
    const buildings = this.sim.layout.buildings;
    if (h.mode === 'leave') {
      const dx = v.x - h.away.x;
      const dz = v.z - h.away.z;
      if (Math.hypot(dx, dz) < 20 || this.farFromPlayers(v.x, v.z)) {
        this.helis.delete(v.id);
        return;
      }
      flyTowards(v, h.away.x, heliAltitude(buildings, v.x, v.z), h.away.z, HELI_SPEED, TICK_DT);
      return;
    }

    const stars = starsFor(s!.heat);
    const car = p!.vehicle ? this.sim.vehicles.get(p!.vehicle) : undefined;
    const tx = car ? car.x : p!.x;
    const ty = car ? car.y + CABIN : p!.y + CHEST;
    const tz = car ? car.z : p!.z;
    this.look(h, tx, ty, tz, tick, !!car, !car && submerged(p!));

    const cx = h.seen ? tx : s!.lastX;
    const cz = h.seen ? tz : s!.lastZ;
    // Out of view a moment (a roof edge in the way), it keeps its circle; lost for a while, it searches wider.
    const recent = tick - h.lastSeen < FRESH;
    const radius = recent ? HELI_ORBIT_RADIUS : SEARCH_RADIUS;
    // Following a car, the circle moves with it.
    const cvx = h.seen && car ? car.speed * -Math.sin(car.yaw) : 0;
    const cvz = h.seen && car ? car.speed * -Math.cos(car.yaw) : 0;
    const speed = recent ? HELI_ORBIT_SPEED : SEARCH_SPEED;
    const want = orbitVelocity(v.x, v.z, cx, cz, radius, speed, cvx, cvz);
    const far = Math.hypot(v.x - cx, v.z - cz) > radius * 2;
    const alt = Math.max(heliAltitude(buildings, v.x, v.z), heliAltitude(buildings, v.x + want.vx * 3, v.z + want.vz * 3));
    flyVelocity(v, want.vx, want.vz, alt, TICK_DT, h.seen && !far ? yawTowards(v.x, v.z, tx, tz) : undefined);
    // The searchlight stays on them through a moment out of view.
    v.light = recent ? h.target : 0;

    // The marksman, once they've had the suspect in view for a while.
    const range = Math.hypot(tx - v.x, ty - v.y, tz - v.z);
    if (h.seen && tick - h.seenSince >= HELI_FIRST_SHOT_TICKS && range <= HELI_FIRE_RANGE && tick >= h.nextShot) {
      h.nextShot = tick + heliShotCooldown(stars);
      const from: [number, number, number] = [v.x, v.y + HELI_HIT_Y - DOOR_DROP, v.z];
      this.police.shoot?.(v.id, h.target, { shooter: v.id, from, to: [tx, ty, tz], target: car ? 0 : h.target, head: false }, heliShotDamage(stars), tick);
    }
  }

  private look(h: Heli, x: number, y: number, z: number, tick: number, inCar: boolean, under: boolean): void {
    if (tick < h.nextSight) return;
    h.nextSight = tick + SIGHT_TICKS;
    const v = h.state;
    // Indoors (a pocket room) the police place them at the door: from the air, that's out of sight.
    const inside = !!this.police.locate?.(h.target);
    const d = Math.hypot(x - v.x, y - v.y, z - v.z);
    const was = h.seen;
    h.seen = !inside && !under && d < HELI_SIGHT && this.clearLine(v.x, v.y + HELI_HIT_Y - HELI_HIT_RADIUS - 0.3, v.z, x, y, z, inCar ? CAR_END : 0.4);
    if (h.seen && !was) h.seenSince = tick;
    if (h.seen) {
      h.lastSeen = tick;
      this.police.spot(h.target, x, z, tick);
    }
  }

  private falling(h: Heli, tick: number): void {
    const v = h.state;
    if (!h.landedAt) {
      // Over the bay it comes down onto the water, not the seabed.
      const ground = this.sim.physics.carGround(v.x, v.z).y;
      const water = ground < WATER_LEVEL;
      if (fall(v, TICK_DT, water ? WATER_LEVEL : 0)) {
        h.landedAt = tick;
        v.vx = v.vy = v.vz = 0;
        // Into the sea it splashes in and sinks (the client draws the splash); on land it goes up.
        if (water) h.sinking = true;
        else this.onCrash?.(v.x, 1, v.z, tick, h.killer);
      }
      return;
    }
    if (h.sinking) sinkHeli(v, TICK_DT, WATER_LEVEL, this.sim.physics.carGround(v.x, v.z).y);
    if (tick - h.landedAt >= HELI_WRECK_TICKS) this.helis.delete(v.id);
  }

  private clearLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number, end: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len <= end) return true;
    return !this.sim.physics.raycast(ax, ay, az, dx / len, dy / len, dz / len, len - end);
  }

  private farFromPlayers(x: number, z: number): boolean {
    for (const p of this.sim.players.values()) if (Math.hypot(p.x - x, p.z - z) < GONE_RANGE) return false;
    return true;
  }
}
