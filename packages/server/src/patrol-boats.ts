import {
  gladeInland,
  inBay,
  BOAT_SHOAL_DEPTH,
  boatSpec,
  createBoat,
  createRng,
  DESTROYER_EXPOSED_SEATS,
  destroyerCrewPoint,
  isDestroyer,
  inWater,
  poolSurfaceAt,
  isBoat,
  isDead,
  OFFICER_FIRE_RANGE,
  OFFICER_FIRST_SHOT_TICKS,
  officerShotCooldown,
  officerShotDamage,
  onLandOrWall,
  seabedY,
  PALOMA,
  POLICE_LOOK,
  starsFor,
  submerged,
  TICK_DT,
  VEHICLE_HEALTH,
  VehicleModel,
  WATER_LEVEL,
  BOAT_WRECK_TICKS,
  type Rng,
  type Simulation,
  type VehicleState,
} from '@game/shared';
import type { Police } from './police';
import { RAM_STARS } from './pursuit';

/** Patrol boat vehicle ids: just above the cruisers' range, below the officers' 0xF000. */
export const PATROL_ID_BASE = 0xe800;
export const PATROL_ID_END = 0xe810;
/** Patrol boats after one suspect in the bay, by stars, and in the whole bay at once. */
export const patrolBoatsFor = (stars: number): number => (stars >= 3 ? 2 : stars >= 1 ? 1 : 0);
export const MAX_PATROL_BOATS = 3;

/** A boat looks for its suspect this often (ticks) and this far (m): open water, so further than a cruiser in the streets. */
const SIGHT_TICKS = 9;
export const PATROL_SIGHT = 110;
/** Eye height on deck, above the water, and chest height of the suspect. */
const DECK_EYE = 2.2;
const CHEST = 1.0;
/** A swimmer or a stopped boat is held at this range (m, centre to target), gunner on them. */
export const HOLD_RANGE = 11;
/** At one star a fleeing boat is shadowed this far behind; from RAM_STARS it is rammed. */
const FOLLOW_GAP = 18;
/** The gunner fires from this far. A moving deck is a worse platform than the street: slower shots. */
export const PATROL_FIRE_RANGE = OFFICER_FIRE_RANGE + 10;
const SHOT_SLOWDOWN = 1.3;
/** Land avoidance: probe this far ahead (m, plus a couple of seconds at speed), keeping this clear of any land or seawall. */
const PROBE = 10;
const SHORE_CLEARANCE = 4;
/** Headings tried, either side of the one wanted, when it runs aground (rad). */
const SWERVES = [0.45, 0.9, 1.35, 1.8, 2.4];
/** Pushing at nothing this long (ticks), a boat backs off for REVERSE_TICKS. */
const STUCK_TICKS = 60;
const REVERSE_TICKS = 45;
/** Air a patrol boat needs under a bridge deck, from the water (m): her wheelhouse and the light bar on it. */
const DECK_CLEARANCE = 5;
/** New boats appear on open water at least this far from every player, out of their sight when possible. */
const SPAWN_MIN = 60;
const SPAWN_MAX = 150;
/** Unwanted boats leave once nobody is within this or can see them. */
const LEAVE_RANGE = 60;
/** Contact this recent (ticks) counts as knowing where the suspect is. */
const FRESH = 45;

/** A guard boat circles its post this far out (m) and takes any wanted player it sees within PATROL_SIGHT of it. */
const GUARD_ORBIT = 45;
const GUARD_SPEED = 7;

type Mode = 'chase' | 'leave' | 'guard';

interface PatrolBoat {
  id: number;
  target: number;
  mode: Mode;
  /** Police looks aboard: the helmsman, then the gunner. Lost with the boat if it's taken or burns. */
  crew: number[];
  nextSight: number;
  seen: boolean;
  nextShot: number;
  stuck: number;
  reverse: number;
  /** Where it heads when leaving. */
  away: { x: number; z: number };
  /** A guard boat's post (the smuggling run's drop zone) and when it stands down. */
  post?: { x: number; z: number; until: number };
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const forward = (yaw: number): [number, number] => [-Math.sin(yaw), -Math.cos(yaw)];

/**
 * The marine unit: police boats for suspects in the bay. While someone wanted is swimming or at a
 * boat's helm and the police have recent contact, patrol boats come out from open water out of sight.
 * They run the suspect down at full speed, keeping clear of the seawalls by probing ahead, and hold
 * station off a swimmer or a stopped boat while the gunner shoots. At one star a fleeing boat is
 * shadowed; from RAM_STARS it is rammed. A diver deep enough under can't be seen. Like cruisers,
 * they are real boats in the simulation (the same helm as a player's), so ramming, damage and theft
 * work, and their gunners count against officersFor with the officers on foot (Police.seated).
 */
export class PatrolBoats {
  readonly boats = new Map<number, PatrolBoat>();
  /** Off, no boats are dispatched. */
  enabled = true;
  private nextId = PATROL_ID_BASE;
  private rng: Rng;
  private wreckedAt = new Map<number, number>();

  constructor(
    private sim: Simulation,
    private police: Police,
    seed = 5,
  ) {
    this.rng = createRng(seed);
  }

  isPatrol(id: number): boolean {
    return id >= PATROL_ID_BASE && id < PATROL_ID_END;
  }

  /** Gunners aboard boats chasing `target` (for Police.seated). */
  gunners(target: number): number {
    let n = 0;
    for (const b of this.boats.values()) if (b.target === target && b.mode === 'chase' && b.crew.length >= 2) n++;
    return n;
  }

  /** A player took the boat: its crew go over the side (and swim for it, out of the game). */
  takeCrew(id: number): number[] {
    const b = this.boats.get(id);
    if (!b) return [];
    const crew = b.crew;
    b.crew = [];
    return crew;
  }

  step(tick: number): void {
    for (const b of [...this.boats.values()]) {
      const v = this.sim.vehicles.get(b.id);
      if (!v) {
        this.drop(b);
        continue;
      }
      const dead = (v.health ?? VEHICLE_HEALTH) <= 0 || !!v.wrecked;
      if (v.driver || dead) {
        v.siren = false;
        if (dead) {
          // Burning or sunk: the crew are gone, and the wreck is cleared after a while.
          const at = this.wreckedAt.get(b.id) ?? tick;
          this.wreckedAt.set(b.id, at);
          v.ai = false;
          v.occupant = 0;
          b.crew = [];
          if (tick - at >= BOAT_WRECK_TICKS) this.remove(b);
        } else this.boats.delete(b.id);
        continue;
      }
      this.think(b, v, tick);
    }
    this.dispatch(tick);
  }

  /**
   * Sends `count` boats (as many as MAX_PATROL_BOATS leaves room for) to hold off (x, z) until `until`: the smuggling
   * run's drop zone. They circle it, and go after the first wanted player they see in the water or at a boat's helm.
   */
  guard(x: number, z: number, count: number, until: number, tick: number): void {
    if (!this.enabled || !this.sim.layout.lands.length) return;
    for (let i = 0; i < count && this.boats.size < MAX_PATROL_BOATS; i++) {
      const id = this.spawn(0, x, z, tick);
      const b = id === undefined ? undefined : this.boats.get(id);
      if (!b) return;
      b.mode = 'guard';
      b.post = { x, z, until };
    }
  }

  /** A guard boat: round its post, until it sees someone wanted to chase or its watch is over. */
  private keepGuard(b: PatrolBoat, v: VehicleState, tick: number): void {
    const post = b.post!;
    if (tick >= post.until) {
      this.standDown(b, v);
      return;
    }
    v.siren = false;
    if (tick >= b.nextSight) {
      b.nextSight = tick + SIGHT_TICKS;
      for (const [id, s] of this.police.sessions) {
        const p = this.sim.players.get(id);
        if (!p || !s.enabled || isDead(p) || !starsFor(s.heat)) continue;
        const boat = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
        if (!(boat ? isBoat(boat) : inWater(p)) || (!boat && submerged(p))) continue;
        const tx = boat ? boat.x : p.x;
        const tz = boat ? boat.z : p.z;
        const ty = boat ? WATER_LEVEL + 1 : p.y;
        if (Math.hypot(tx - v.x, tz - v.z) > PATROL_SIGHT) continue;
        if (!this.clearLine(v.x, WATER_LEVEL + DECK_EYE, v.z, tx, ty + CHEST, tz, boat ? PALOMA.halfLength + 0.5 : 0.5)) continue;
        b.mode = 'chase';
        b.target = id;
        b.seen = true;
        b.nextShot = tick + OFFICER_FIRST_SHOT_TICKS;
        this.police.spot(id, tx, tz, tick);
        return;
      }
    }
    // Round the post: aim a little ahead along the circle.
    const a = Math.atan2(v.z - post.z, v.x - post.x) + 0.6;
    this.steerTo(b, v, post.x + Math.cos(a) * GUARD_ORBIT, post.z + Math.sin(a) * GUARD_ORBIT, GUARD_SPEED);
  }

  private think(b: PatrolBoat, v: VehicleState, tick: number): void {
    if (b.mode === 'guard') {
      this.keepGuard(b, v, tick);
      return;
    }
    const s = this.police.sessions.get(b.target);
    const p = this.sim.players.get(b.target);
    const stars = s?.enabled ? starsFor(s.heat) : 0;
    const wanted = !!p && !!s && stars > 0 && !isDead(p);
    if (!wanted && b.mode !== 'leave') this.standDown(b, v);
    if (b.mode === 'leave') {
      v.siren = false;
      if (!this.seenByPlayers(v.x, v.z)) {
        this.remove(b);
        return;
      }
      this.steerTo(b, v, b.away.x, b.away.z, PALOMA.ahead * 0.6);
      return;
    }

    v.siren = true;
    const boat = p!.vehicle ? this.sim.vehicles.get(p!.vehicle) : undefined;
    if (boat && isDestroyer(boat)) {
      this.chaseShip(b, v, p!.seat ?? 0, boat, stars, tick);
      return;
    }
    const tx = boat ? boat.x : p!.x;
    const tz = boat ? boat.z : p!.z;
    const ty = boat ? WATER_LEVEL + 1 : p!.y;
    const hidden = !boat && submerged(p!);
    this.look(b, v, tx, ty, tz, tick, hidden, !!boat);
    const known = b.seen || (s!.lastContact > 0 && tick - s!.lastContact < FRESH);
    const gx = known ? tx : s!.lastX;
    const gz = known ? tz : s!.lastZ;
    const dist = Math.hypot(gx - v.x, gz - v.z);

    let want = PALOMA.ahead;
    let ax = gx;
    let az = gz;
    const fleeing = !!boat && isBoat(boat) && Math.abs(boat.speed) > 2;
    if (known && fleeing) {
      if (stars < RAM_STARS) {
        // Shadow them at a following distance.
        const [fx, fz] = forward(boat.yaw);
        ax = boat.x - fx * FOLLOW_GAP;
        az = boat.z - fz * FOLLOW_GAP;
        if (dist < FOLLOW_GAP * 2) want = Math.max(0, Math.abs(boat.speed) + (dist - FOLLOW_GAP) * 0.5);
      }
      // From RAM_STARS: straight at them, flat out.
    } else if (known) {
      // A swimmer, or a boat stopped: close in and hold station off them.
      want = Math.max(0, Math.min(want, (dist - HOLD_RANGE) * 0.6));
    }
    this.steerTo(b, v, ax, az, want);

    // The gunner (a second officer aboard) fires at a suspect in clear view.
    if (b.crew.length >= 2 && b.seen && dist <= PATROL_FIRE_RANGE && tick >= b.nextShot) {
      b.nextShot = tick + Math.round(officerShotCooldown(stars) * SHOT_SLOWDOWN);
      const from: [number, number, number] = [v.x, WATER_LEVEL + DECK_EYE, v.z];
      const to: [number, number, number] = [tx, ty + CHEST, tz];
      this.police.shoot?.(v.id, b.target, { shooter: v.id, from, to, target: p!.vehicle ? 0 : b.target, head: false }, officerShotDamage(stars), tick);
    }
  }

  /**
   * After someone aboard the destroyer: she's 154 m of steel, so no ramming and no holding station at her middle (inside
   * her hull). The boat stands off her side abreast of the suspect's station, or shadows her from astern while she
   * steams, and the gunner fires only at crew out in the open (the 25 mm mounts, the bridge wings) in clear view; a
   * pistol round does nothing to her hull, and the bridge, the gunhouse, the hangar and the combat centre are armoured.
   */
  private chaseShip(b: PatrolBoat, v: VehicleState, seat: number, ship: VehicleState, stars: number, tick: number): void {
    const spec = boatSpec(ship);
    const crew = destroyerCrewPoint(ship, seat);
    const exposed = DESTROYER_EXPOSED_SEATS.includes(seat);
    // She's always in sight (the police know where a destroyer is); the crew only out in the open and unblocked.
    if (tick >= b.nextSight) {
      b.nextSight = tick + SIGHT_TICKS;
      const d = Math.hypot(crew.x - v.x, crew.z - v.z);
      b.seen = exposed && d < PATROL_SIGHT && this.clearLine(v.x, WATER_LEVEL + DECK_EYE, v.z, crew.x, crew.y, crew.z, 0.5);
      this.police.spot(b.target, ship.x, ship.z, tick);
    }
    const [fx, fz] = forward(ship.yaw);
    // Her starboard (cos yaw, -sin yaw); the boat keeps to whichever side it's on.
    const sx = Math.cos(ship.yaw);
    const sz = -Math.sin(ship.yaw);
    const side = (v.x - ship.x) * sx + (v.z - ship.z) * sz >= 0 ? 1 : -1;
    let ax: number;
    let az: number;
    let want = PALOMA.ahead;
    if (Math.abs(ship.speed) > 2) {
      // Steaming: shadow her off the quarter, clear of her wake and screws.
      const back = spec.halfLength + FOLLOW_GAP;
      ax = ship.x - fx * back + sx * side * (spec.halfWidth + HOLD_RANGE);
      az = ship.z - fz * back + sz * side * (spec.halfWidth + HOLD_RANGE);
      const d = Math.hypot(ax - v.x, az - v.z);
      if (d < FOLLOW_GAP * 2) want = Math.max(0, Math.abs(ship.speed) + d * 0.5);
    } else {
      // Lying stopped: abreast of the suspect's station, off her side.
      const along = (crew.x - ship.x) * fx + (crew.z - ship.z) * fz;
      const off = spec.halfWidth + HOLD_RANGE;
      ax = ship.x + fx * along + sx * side * off;
      az = ship.z + fz * along + sz * side * off;
      want = Math.max(0, Math.min(want, Math.hypot(ax - v.x, az - v.z) * 0.6));
    }
    this.steerTo(b, v, ax, az, want);
    if (b.crew.length >= 2 && b.seen && Math.hypot(crew.x - v.x, crew.z - v.z) <= PATROL_FIRE_RANGE && tick >= b.nextShot) {
      b.nextShot = tick + Math.round(officerShotCooldown(stars) * SHOT_SLOWDOWN);
      const from: [number, number, number] = [v.x, WATER_LEVEL + DECK_EYE, v.z];
      this.police.shoot?.(v.id, b.target, { shooter: v.id, from, to: [crew.x, crew.y, crew.z], target: b.target, head: false }, officerShotDamage(stars), tick);
    }
  }

  /** Sight check from the deck: reports contact to the police while the suspect is in clear view. */
  private look(b: PatrolBoat, v: VehicleState, x: number, y: number, z: number, tick: number, hidden: boolean, onBoat: boolean): void {
    if (tick < b.nextSight) return;
    b.nextSight = tick + SIGHT_TICKS;
    const d = Math.hypot(x - v.x, z - v.z);
    b.seen = !hidden && d < PATROL_SIGHT && this.clearLine(v.x, WATER_LEVEL + DECK_EYE, v.z, x, y + CHEST, z, onBoat ? PALOMA.halfLength + 0.5 : 0.5);
    if (b.seen) this.police.spot(b.target, x, z, tick);
  }

  /** Helm and throttle towards (x, z) at `want` m/s, swerving round land ahead and backing off when stuck. */
  private steerTo(b: PatrolBoat, v: VehicleState, x: number, z: number, want: number): void {
    if (b.reverse > 0) {
      b.reverse--;
      this.sim.driveAI(v, { throttle: -1, steer: 0 }, TICK_DT);
      return;
    }
    let heading = Math.atan2(-(x - v.x), -(z - v.z));
    const reach = PROBE + Math.max(0, v.speed) * 2;
    const goal = Math.hypot(x - v.x, z - v.z);
    if (!this.openWater(v, heading, Math.min(reach, goal + 2))) {
      // Aground ahead: the nearest heading either side that's clear, slowing for it; none at all, stop and back off.
      let found: number | null = null;
      for (const off of SWERVES) {
        for (const side of [1, -1]) {
          const h = heading + off * side;
          if (found === null && this.openWater(v, h, reach)) found = h;
        }
      }
      if (found === null) {
        want = 0;
        b.stuck += 2;
      } else {
        heading = found;
        want = Math.min(want, PALOMA.ahead * 0.5);
      }
    }
    const err = wrap(heading - v.yaw);
    // A positive yaw error is a turn to the left; positive helm turns right (as for cars).
    const steer = Math.max(-1, Math.min(1, -err * 2.2 + v.spin * 0.3));
    const facingAway = Math.abs(err) > 1.6;
    const target = facingAway ? Math.min(want, 4) : want * (1 - Math.min(0.5, Math.abs(err) * 0.4));
    const throttle = Math.max(-1, Math.min(1, (target - v.speed) * 0.5));
    if (throttle > 0.3 && Math.abs(v.speed) < 0.3) b.stuck++;
    else b.stuck = Math.max(0, b.stuck - 2);
    if (b.stuck > STUCK_TICKS) {
      b.stuck = 0;
      b.reverse = REVERSE_TICKS;
    }
    this.sim.driveAI(v, { throttle, steer }, TICK_DT);
  }

  /** Water all the way from (ax, az) to within a few metres of (bx, bz): no land or low deck between. */
  private waterBetween(ax: number, az: number, bx: number, bz: number): boolean {
    const len = Math.hypot(bx - ax, bz - az);
    for (let d = 0; d < len - 8; d += 6) {
      const t = d / len;
      if (!this.wet(ax + (bx - ax) * t, az + (bz - az) * t, 2)) return false;
    }
    return true;
  }

  /** No land, seawall or edge of the bay along `heading` for `reach` metres (a little wider than the hull). */
  private openWater(v: VehicleState, heading: number, reach: number): boolean {
    const [fx, fz] = forward(heading);
    const spec = boatSpec(v);
    for (let d = spec.halfLength; d <= reach + spec.halfLength; d += 3) {
      if (!this.wet(v.x + fx * d, v.z + fz * d, SHORE_CLEARANCE)) return false;
    }
    return true;
  }

  /** Open water at (x, z), at least `clear` from any land, inside the bay, and not a beach's shallows (where hulls ground). */
  private wet(x: number, z: number, clear: number): boolean {
    if (!inBay(x, z, clear)) return false;
    // Sawgrass Island's flats and creeks are a refuge: a patrol boat stops at its coast (only the helicopter follows in).
    if (gladeInland(x, z) > -clear) return false;
    const lands = this.sim.layout.lands;
    return !onLandOrWall(lands, x, z, clear) && seabedY(lands, x, z) < WATER_LEVEL - BOAT_SHOAL_DEPTH - 0.5 && !this.underLowDeck(x, z, clear);
  }

  /**
   * A road on structure too low to pass under within `clear` of (x, z): the Isla Larga highway's approach off the
   * mainland, a wall in the water for its first couple of hundred metres. Boats treat it as shore.
   */
  private underLowDeck(x: number, z: number, clear: number): boolean {
    const physics = this.sim.physics;
    if (physics.viaducts.empty) return false;
    for (const [ox, oz] of [[0, 0], [clear, 0], [-clear, 0], [0, clear], [0, -clear]] as const) {
      const v = physics.viaducts.surfaceAt(x + ox, z + oz);
      // (A tunnel's bore runs under the seabed or on it, under their keels.)
      if (v && !physics.viaducts.viaducts[v.viaduct]!.tunnel && v.h - physics.viaducts.viaducts[v.viaduct]!.depth < WATER_LEVEL + DECK_CLEARANCE) return true;
    }
    return false;
  }

  private standDown(b: PatrolBoat, v: VehicleState): void {
    b.mode = 'leave';
    // Out into the bay, away from whoever is nearest.
    let near: { x: number; z: number } | null = null;
    let nd = Infinity;
    for (const p of this.sim.players.values()) {
      const d = Math.hypot(p.x - v.x, p.z - v.z);
      if (d < nd) {
        nd = d;
        near = p;
      }
    }
    const dx = near ? v.x - near.x : 0;
    const dz = near ? v.z - near.z : -1;
    const len = Math.hypot(dx, dz) || 1;
    b.away = { x: v.x + (dx / len) * 200, z: v.z + (dz / len) * 200 };
  }

  /** Sends boats after each wanted suspect in the bay with recent contact. */
  private dispatch(tick: number): void {
    if (!this.enabled || tick % 15 !== 0 || !this.sim.layout.lands.length) return;
    for (const [id, s] of this.police.sessions) {
      const p = this.sim.players.get(id);
      if (!p || !s.enabled || isDead(p)) continue;
      const stars = starsFor(s.heat);
      if (!stars || tick - s.lastContact > FRESH) continue;
      const boat = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
      // A swimmer in the Beach Club's pool is out of a boat's reach.
      if (!(boat ? isBoat(boat) : inWater(p) && poolSurfaceAt(p.x, p.z) === undefined)) continue;
      let mine = 0;
      for (const b of this.boats.values()) if (b.target === id && b.mode === 'chase') mine++;
      if (mine < patrolBoatsFor(stars) && this.boats.size < MAX_PATROL_BOATS) this.spawn(id, p.x, p.z, tick);
    }
  }

  /** On open water between SPAWN_MIN and SPAWN_MAX from the suspect, clear of every player and boat, out of sight when possible. */
  private spawn(target: number, x: number, z: number, tick: number): number | undefined {
    let best: { x: number; z: number; score: number } | null = null;
    for (let r = SPAWN_MIN; r <= SPAWN_MAX; r += 15) {
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (!this.wet(px, pz, PALOMA.halfLength + 6) || !this.clearOfPlayers(px, pz, SPAWN_MIN) || !this.spotFree(px, pz)) continue;
        // Only where she can run straight in: not across the highway's low approach from its far side.
        if (!this.waterBetween(px, pz, x, z)) continue;
        const score = r + (this.seenByPlayers(px, pz) ? 300 : 0);
        if (!best || score < best.score) best = { x: px, z: pz, score };
      }
    }
    if (!best) return undefined;
    const id = this.newId();
    if (id < 0) return undefined;
    const crew = [this.rng.int(0, 2), this.rng.int(0, 2)];
    const yaw = Math.atan2(-(x - best.x), -(z - best.z));
    this.sim.setVehicle({ ...createBoat(id, best.x, best.z, yaw, VehicleModel.Paloma), speed: 6, health: VEHICLE_HEALTH, ai: true, police: true, siren: true, occupant: 1 + POLICE_LOOK + crew[0]! });
    this.boats.set(id, { id, target, mode: 'chase', crew, nextSight: tick, seen: false, nextShot: tick + OFFICER_FIRST_SHOT_TICKS, stuck: 0, reverse: 0, away: { x: best.x, z: best.z } });
    return id;
  }

  private newId(): number {
    for (let tries = 0; tries < PATROL_ID_END - PATROL_ID_BASE; tries++) {
      const id = this.nextId++;
      if (this.nextId >= PATROL_ID_END) this.nextId = PATROL_ID_BASE;
      if (!this.sim.vehicles.has(id)) return id;
    }
    return -1;
  }

  /** Nothing in the way between two points, leaving out the boat itself and the last `end` metres (the target's own hull). */
  private clearLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number, end: number): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    const skip = PALOMA.halfLength + 0.5;
    if (len <= skip + end) return true;
    return !this.sim.physics.raycast(ax + (dx / len) * skip, ay + (dy / len) * skip, az + (dz / len) * skip, dx / len, dy / len, dz / len, len - skip - end);
  }

  private clearOfPlayers(x: number, z: number, r: number): boolean {
    for (const p of this.sim.players.values()) if (Math.hypot(p.x - x, p.z - z) < r) return false;
    return true;
  }

  private seenByPlayers(x: number, z: number): boolean {
    for (const p of this.sim.players.values()) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < LEAVE_RANGE) return true;
      if (d < 250 && this.clearLine(p.x, Math.max(p.y, WATER_LEVEL) + 1.6, p.z, x, WATER_LEVEL + 1.5, z, 0.5)) return true;
    }
    return false;
  }

  private spotFree(x: number, z: number): boolean {
    for (const v of this.sim.vehicles.values()) if (Math.hypot(v.x - x, v.z - z) < PALOMA.halfLength * 2 + 4) return false;
    return true;
  }

  private drop(b: PatrolBoat): void {
    this.boats.delete(b.id);
    this.wreckedAt.delete(b.id);
  }

  private remove(b: PatrolBoat): void {
    this.drop(b);
    this.sim.removeVehicle(b.id);
  }
}
