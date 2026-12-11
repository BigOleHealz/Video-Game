import {
  buildCsr,
  distToRun,
  Landmarks,
  rimNodes,
  SearchHeap,
  SegmentGrid,
  type Csr,
  POLICE_CAR,
  flatCount,
  CHEETAH,
  createRng,
  createVehicle,
  inWater,
  isBoat,
  isDead,
  officersFor,
  POLICE_LOOK,
  routableLanes,
  starsFor,
  submerged,
  TICK_DT,
  turnPose,
  VEHICLE_HEALTH,
  WRECK_RESPAWN_TICKS,
  type Lane,
  type Rng,
  type Simulation,
  type VehicleState,
  isAircraft,
  airborne,
} from '@game/shared';
import type { Police } from './police';
import type { RoadRubble } from './road-rubble';

/** Police cruiser vehicle ids: above traffic's range, below the officers' 0xF000. */
export const CRUISER_ID_BASE = 0xe000;
/** Lanes from which plan() steers by landmarks (Miami's network): a few kilometres of chase then stays well under a millisecond. */
const LANDMARK_LANES = 4096;
export const CRUISER_ID_END = 0xe800;
/** Cruisers after one suspect, by stars. */
export const cruisersFor = (stars: number): number => (stars >= 3 ? 3 : stars >= 2 ? 2 : stars >= 1 ? 1 : 0);
/** Cruisers in the whole city at once (chasing or parked), roadblocks included. */
export const MAX_CRUISERS = 6;
/** Roadblocks start at this many stars. */
export const ROADBLOCK_STARS = 4;
/** Stars from which cruisers ram and PIT a fleeing car; below it they follow and box. */
export const RAM_STARS = 2;

/**
 * How fast a cruiser chases on an open road (m/s, about 130 km/h): 85% of the interceptor's own top speed, so it
 * runs down a family car (34 m/s flat out) but a supercar flat out on a long road can still get away.
 */
export const CHASE_SPEED = POLICE_CAR.maxSpeed * 0.85;
/** Share of CHASE_SPEED a cruiser with one flat tyre still chases at; each more flat takes another 0.15. */
export const FLAT_CHASE_SHARE = 0.55;
/** The fastest a cruiser on `flats` still chases (m/s). */
export const flatChaseSpeed = (flats: number): number => CHASE_SPEED * Math.max(0.25, FLAT_CHASE_SHARE - 0.15 * (flatCount(flats) - 1));
/** Cornering they allow on the route, m/s² (they drive hard, about 0.9 g). */
const CHASE_LATERAL = 9;
/** Speed through the sharpest corner, m/s. */
const CORNER_SPEED = 8;
/** A cruiser looks for its suspect this often (ticks), this far (metres). */
const SIGHT_TICKS = 9;
export const CRUISER_SIGHT = 70;
/** Within this a cruiser keeps track of the suspect even without a clear line of sight. */
const HEAR_RANGE = 14;
/** Within this, and in clear view at bumper height, a cruiser drives straight at the suspect instead of following roads. */
const DIRECT_RANGE = 35;
/** With the suspect in the bay, cruisers stop on the road this close to the point nearest them. */
const SHORE_ARRIVE = 6;
/** What turning round in the road costs in route planning, in metres of driving. */
const U_TURN_COST = 18;
/** The route is replanned this often (ticks). */
const ROUTE_TICKS = 30;
/** Following distance at one star: they shadow you with lights on rather than hit you. */
const FOLLOW_GAP = 9;
/** A suspect stopped this long (ticks) within STOP_RANGE gets officers out of the car. */
const STOPPED_TICKS = 40;
const STOP_RANGE = 16;
/** Pulled up this far from a stopped suspect. */
const PULL_UP = 7;
/** Officers get back in once the suspect is this far from the cruiser (drove off) and they're near it. */
const REBOARD_RANGE = 30;
const REBOARD_REACH = 10;
/** Stuck (pushing at nothing) this long, a cruiser backs off for REVERSE_TICKS. */
const STUCK_TICKS = 45;
/** Cruisers stop this far (m, bumper to body) short of anyone on foot in their path. */
const PEOPLE_GAP = 1.5;
/** Braking (m/s²) a cruiser plans on when slowing for someone in its path. */
const PEOPLE_BRAKE = 6;
/** Cruisers stop this far (m, bumper to bumper) behind a stopped car in their path, and count slower than STOPPED_CAR_SPEED (m/s) as stopped. */
const CAR_GAP = 1;
const STOPPED_CAR_SPEED = 1;
/** With the siren on, cruisers drive this far left of the lane centre: near the middle of the road, clear of traffic pulled over at the kerb. */
const SIREN_LANE_SHIFT = 1.7;
const REVERSE_TICKS = 36;
/** New cruisers appear on a road at least this far from every player, out of their sight when possible. */
const SPAWN_MIN = 45;
const SPAWN_MAX = 120;
/** Unwanted cruisers leave once nobody is within this distance or can see them. */
const LEAVE_RANGE = 40;
/** A roadblock sits this far ahead of a fleeing suspect, along the road they're on. */
const ROADBLOCK_AHEAD = 60;
const ROADBLOCK_MAX_AHEAD = 95;
/** A roadblock stands until the suspect is this far past it (or the heat drops). */
const ROADBLOCK_CLEAR = 80;
/** Eye and target heights for sight checks. */
const EYE = 1.2;
const CHEST = 1.0;

type Mode = 'chase' | 'parked' | 'roadblock' | 'leave';

interface Cruiser {
  id: number;
  target: number;
  mode: Mode;
  /** 0 pursuer (behind the suspect), 1 interceptor (cuts ahead), 2 flanker. */
  role: number;
  /** Officer bodies seated inside (looks into the police cast). */
  crew: number[];
  /** Officers out of the car, on foot. */
  out: number[];
  path: { x: number; z: number }[];
  pathAt: number;
  nextRoute: number;
  nextSight: number;
  seen: boolean;
  stopped: number;
  stuck: number;
  reverse: number;
  /** Where steering last left the car: how far it really went since (a car shoving another, or pinned against it, can show wheel speed while going nowhere). */
  lastX?: number;
  lastZ?: number;
  /** Roadblocks: the tick the suspect was last near enough to matter. */
  held: number;
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const forward = (yaw: number): [number, number] => [-Math.sin(yaw), -Math.cos(yaw)];

/**
 * Police cruisers. While a suspect is wanted and the police have recent contact, cruisers come for
 * them: they appear out of sight on the road network, route along it at chase speed (ignoring
 * signals, lights and siren on), and drive straight at the suspect once in clear view. At one star
 * they follow; from RAM_STARS they ram and PIT a fleeing car at its rear quarter, the second
 * cruiser cuts in ahead and the third flanks. When the suspect stops or is on foot, the cruiser
 * pulls up and its two officers get out (officers on foot from then on); if the suspect drives off,
 * they get back in. From ROADBLOCK_STARS a roadblock of two cruisers and their officers is set
 * across the road ahead of a fleeing suspect. Cruisers report sightings as contact, so breaking
 * line of sight (and staying out of it) is how a star drops. They are real cars in the simulation,
 * driven through the same tyre model as players' cars, so contacts, damage and theft all just work.
 */
export class Pursuit {
  readonly cruisers = new Map<number, Cruiser>();
  /** Pedestrians on foot, so cruisers don't drive through them (the room sets it). */
  people?: { targets(): readonly { x: number; z: number }[] };
  /** Off, no cruisers are dispatched (tests of the officers on foot alone). */
  enabled = true;
  /** Patrol cars driving with the traffic: they keep an eye out, and the nearest is called to a chase first. */
  patrols?: { patrolCars(): VehicleState[]; release(id: number): void };
  /** Collapse rubble across the roads (the traffic's, road-rubble.ts): routes go round lanes it closes, and cars brake for it. */
  rubble?: RoadRubble;
  private lanes: Lane[];
  private routable: boolean[];
  /** Each routable lane's turns onto routable lanes (tag: the turn's index), with the cost of taking it and driving the next lane. */
  private next: Csr;
  /** Lanes by cell, for nearestLane. */
  private grid: SegmentGrid;
  /** On a network as big as Miami's, landmark bounds that steer plan()'s A* (the city's 600 lanes don't need them). */
  private landmarks: Landmarks | null = null;
  // plan()'s search state, kept between plans: a lane's numbers count only while its stamp is this plan's.
  private readonly heap = new SearchHeap();
  private dist: Float64Array;
  private score: Float64Array;
  private prevLane: Int32Array;
  private prevTurn: Int32Array;
  private seqOf: Float64Array;
  private mark: Uint32Array;
  private open: Uint8Array;
  private stamp = 0;
  private nextId = CRUISER_ID_BASE;
  private rng: Rng;
  private wreckedAt = new Map<number, number>();

  constructor(
    private sim: Simulation,
    private police: Police,
    lanes: Lane[],
    seed = 3,
  ) {
    this.lanes = lanes;
    this.routable = routableLanes(lanes);
    const from: number[] = [];
    const to: number[] = [];
    const cost: number[] = [];
    const turn: number[] = [];
    for (const l of lanes) {
      if (!this.routable[l.id]) continue;
      l.turns.forEach((t, i) => {
        if (!this.routable[t.to]) return;
        from.push(l.id);
        to.push(t.to);
        cost.push(t.length + this.lanes[t.to]!.length);
        turn.push(i);
      });
    }
    this.next = buildCsr(lanes.length, from, to, cost, turn);
    if (lanes.length >= LANDMARK_LANES) {
      const picks = rimNodes(lanes.length, (i) => lanes[i]!.bx, (i) => lanes[i]!.bz, 8, (i) => this.routable[i]!);
      this.landmarks = new Landmarks(this.next, picks);
    }
    this.grid = new SegmentGrid(lanes.length, (i, o) => {
      const l = lanes[i]!;
      o[0] = l.ax; o[1] = l.az; o[2] = l.bx; o[3] = l.bz;
    });
    const n = lanes.length;
    this.dist = new Float64Array(n);
    this.score = new Float64Array(n);
    this.prevLane = new Int32Array(n);
    this.prevTurn = new Int32Array(n);
    this.seqOf = new Float64Array(n);
    this.mark = new Uint32Array(n);
    this.open = new Uint8Array(n);
    this.rng = createRng(seed);
  }

  isRoadblock(id: number): boolean {
    return this.cruisers.get(id)?.mode === 'roadblock';
  }

  /** A police car the pursuit is driving (a dispatched unit, or a patrol it called in). */
  isCruiser(id: number): boolean {
    return this.cruisers.has(id);
  }

  step(tick: number): void {
    for (const c of [...this.cruisers.values()]) {
      const v = this.sim.vehicles.get(c.id);
      if (!v) {
        this.drop(c);
        continue;
      }
      // Taken by a player, burning or blown up: no longer police-driven.
      if (v.driver || (v.health ?? VEHICLE_HEALTH) <= 0 || v.wrecked) {
        if ((v.health ?? VEHICLE_HEALTH) <= 0 || v.wrecked) {
          const at = this.wreckedAt.get(c.id) ?? tick;
          this.wreckedAt.set(c.id, at);
          v.siren = false;
          v.ai = false;
          if (tick - at >= WRECK_RESPAWN_TICKS) this.remove(c);
        } else {
          // Stolen: the thief has it. It stays in the world as an ordinary (police-painted) car.
          v.siren = false;
          this.cruisers.delete(c.id);
        }
        continue;
      }
      this.think(c, v, tick);
    }
    this.watch(tick);
    this.dispatch(tick);
  }

  /** Patrol cars see a wanted suspect the way cruisers do, which keeps the police in contact. */
  private watch(tick: number): void {
    if (!this.enabled || !this.patrols || tick % SIGHT_TICKS !== 0) return;
    const cars = this.patrols.patrolCars();
    if (!cars.length) return;
    for (const [id, s] of this.police.sessions) {
      const p = this.sim.players.get(id);
      if (!p || !s.enabled || !starsFor(s.heat) || isDead(p) || submerged(p)) continue;
      for (const v of cars) {
        const d = Math.hypot(p.x - v.x, p.z - v.z);
        if (d < HEAR_RANGE || (d < CRUISER_SIGHT && this.clearLine(v.x, EYE, v.z, p.x, p.y + CHEST, p.z, v.id, p.vehicle))) {
          this.police.spot(id, p.x, p.z, tick);
          break;
        }
      }
    }
  }

  /** Calls the nearest patrol car within SPAWN_MAX of (x, z) to the chase. True when one answered. */
  private callPatrol(target: number, x: number, z: number, role: number, tick: number): boolean {
    if (!this.patrols) return false;
    let best: VehicleState | null = null;
    for (const v of this.patrols.patrolCars()) {
      const d = Math.hypot(v.x - x, v.z - z);
      if (d < SPAWN_MAX && (!best || d < Math.hypot(best.x - x, best.z - z))) best = v;
    }
    if (!best) return false;
    this.patrols.release(best.id);
    // Lights and siren on; the officer at the wheel and a partner are the crew.
    best.siren = true;
    best.ai = true;
    const look = (best.occupant ?? 0) > POLICE_LOOK ? best.occupant! - 1 - POLICE_LOOK : 0;
    this.cruisers.set(best.id, { id: best.id, target, mode: 'chase', role, crew: [look, (look + 1) % 2], out: [], path: [], pathAt: 0, nextRoute: tick, nextSight: tick, seen: false, stopped: 0, stuck: 0, reverse: 0, held: tick });
    return true;
  }

  /** Bodies (police looks) that were in a cruiser when a player took it, for pulling out. Empties the cruiser. */
  /** The officer at a cruiser's wheel is dead: the pursuit stops driving it. Returns its crew (the driver first). */
  abandon(id: number): number[] {
    const crew = this.takeCrew(id);
    const c = this.cruisers.get(id);
    if (c) this.drop(c);
    const v = this.sim.vehicles.get(id);
    if (v) {
      v.siren = false;
      v.ai = false;
    }
    return crew;
  }

  takeCrew(id: number): number[] {
    const c = this.cruisers.get(id);
    if (!c) return [];
    const crew = c.crew;
    c.crew = [];
    return crew;
  }

  private think(c: Cruiser, v: VehicleState, tick: number): void {
    const s = this.police.sessions.get(c.target);
    const p = this.sim.players.get(c.target);
    const stars = s?.enabled ? starsFor(s.heat) : 0;
    const wanted = !!p && !!s && stars > 0 && !isDead(p);
    if (!wanted && c.mode !== 'leave') this.standDown(c, v, tick);

    if (c.mode === 'roadblock') {
      v.siren = true;
      const far = !wanted || Math.hypot(p!.x - v.x, p!.z - v.z) > ROADBLOCK_CLEAR;
      if (!far) c.held = tick;
      if (wanted) this.look(c, v, p!.x, p!.y, p!.z, tick, false, p!.vehicle);
      if (far && tick - c.held > 60 && !this.seenByPlayers(v.x, v.z)) this.remove(c);
      return;
    }

    if (c.mode === 'leave') {
      v.siren = false;
      if (!this.seenByPlayers(v.x, v.z)) {
        this.remove(c);
        return;
      }
      this.cruise(c, v, tick);
      return;
    }

    const car = p!.vehicle ? this.sim.vehicles.get(p!.vehicle) : undefined;
    const sx = car ? car.x : p!.x;
    const sz = car ? car.z : p!.z;
    const dist = Math.hypot(sx - v.x, sz - v.z);
    this.look(c, v, sx, p!.y, sz, tick, submerged(p!), p!.vehicle);
    const still = !car || Math.abs(car.speed) < 1.5;
    c.stopped = still && dist < STOP_RANGE && c.seen ? c.stopped + 1 : 0;

    if (c.mode === 'parked') {
      v.siren = true;
      this.brake(v);
      // Officers who are gone without dying went back in (the dispatcher stood them down): count them as seated.
      c.out = c.out.filter((id) => this.police.officer(id) || this.police.isOfficer(id));
      const living = c.out.filter((id) => this.police.officer(id));
      const suspectGone = !still && dist > REBOARD_RANGE;
      if (suspectGone && living.every((id) => { const o = this.police.officer(id)!; return Math.hypot(o.x - v.x, o.z - v.z) < REBOARD_REACH; })) {
        for (const id of living) {
          c.crew.push(this.police.officer(id)!.look);
          this.police.remove(id);
        }
        c.out = c.out.filter((id) => !living.includes(id));
        if (c.crew.length) {
          c.mode = 'chase';
          v.occupant = 1 + POLICE_LOOK + c.crew[0]!;
          c.nextRoute = 0;
        }
      }
      return;
    }

    // Chase.
    v.siren = true;
    // In the bay (swimming, or at a boat's helm): no driving at them. Pull up on the road nearest them and
    // let the officers out, who walk to the seawall and shoot from there; the patrol boats do the chasing.
    if (inWater(p!) || (car && isBoat(car))) {
      const seen = c.seen || (s!.lastContact > 0 && tick - s!.lastContact < 45);
      this.shore(c, v, seen ? sx : s!.lastX, seen ? sz : s!.lastZ, tick);
      return;
    }
    if (c.stopped > STOPPED_TICKS) {
      this.pullUp(c, v, sx, sz, tick);
      return;
    }
    const known = c.seen || (s!.lastContact > 0 && tick - s!.lastContact < 45);
    let gx = known ? sx : s!.lastX;
    let gz = known ? sz : s!.lastZ;
    let want = CHASE_SPEED;
    const fleeing = !!car && Math.abs(car.speed) > 4;
    if (known && car && fleeing) {
      const [fx, fz] = forward(car.yaw);
      const behind = (v.x - car.x) * fx + (v.z - car.z) * fz < 0;
      if (c.role === 1 && !behind) {
        // Interceptor: aim where they'll be, to cut across their nose.
        gx += fx * car.speed * 1.2;
        gz += fz * car.speed * 1.2;
      } else if (stars >= RAM_STARS) {
        // PIT: come up beside the rear quarter on our side, then turn into it at a little over
        // their speed, so the push lands behind their rear axle and swings their tail round.
        const side = (v.x - car.x) * -fz + (v.z - car.z) * fx >= 0 ? 1 : -1;
        const along = (v.x - car.x) * fx + (v.z - car.z) * fz;
        const level = along + CHEETAH.halfLength > -CHEETAH.halfLength * 0.5;
        const reach = level ? CHEETAH.halfWidth * 0.2 : CHEETAH.halfWidth * 2 + 0.4;
        const back = level ? CHEETAH.halfLength * 0.7 : CHEETAH.halfLength * 1.1;
        gx = car.x - fx * back + -fz * side * reach;
        gz = car.z - fz * back + fx * side * reach;
        if (dist < 16) want = Math.min(CHASE_SPEED * 1.05, Math.abs(car.speed) + (level ? 3 : 5));
      } else {
        // One star: shadow them at a following distance.
        gx = car.x - fx * FOLLOW_GAP;
        gz = car.z - fz * FOLLOW_GAP;
        if (dist < FOLLOW_GAP * 2) want = Math.abs(car.speed) + (dist - FOLLOW_GAP) * 0.6;
      }
    } else if (known && dist < STOP_RANGE * 1.5) {
      // Closing on a suspect on foot or stopped: come in slow and stop short of them.
      want = Math.min(want, Math.max(0, (dist - PULL_UP) * 0.9));
    }
    // On a flat the cruiser limps on, slower with each tyre gone, so it can still steer against the pull.
    if (v.flats) want = Math.min(want, flatChaseSpeed(v.flats));
    // Close and in clear view: straight at them (at the suspect itself when the aim point is round a corner).
    const direct = known && dist < DIRECT_RANGE && this.clearLine(v.x, 0.8, v.z, sx, 0.8, sz, c.id, p!.vehicle);
    if (direct && !this.clearLine(v.x, 0.8, v.z, gx, 0.8, gz, c.id, p!.vehicle)) {
      gx = sx;
      gz = sz;
    }
    this.driveTo(c, v, gx, gz, want, tick, direct);
  }

  /** Sight check: reports contact to the police while the suspect is in clear view. */
  private look(c: Cruiser, v: VehicleState, x: number, y: number, z: number, tick: number, hidden = false, target = 0): void {
    if (tick < c.nextSight) return;
    c.nextSight = tick + SIGHT_TICKS;
    const d = Math.hypot(x - v.x, z - v.z);
    // Close by, they know where you are (round the corner, behind a van) without a clear line. A diver deep enough under is gone.
    // A driver's own car (`target`) doesn't hide them.
    c.seen = !hidden && (d < HEAR_RANGE || (d < CRUISER_SIGHT && this.clearLine(v.x, EYE, v.z, x, y + CHEST, z, c.id, target)));
    if (c.seen) this.police.spot(c.target, x, z, tick);
  }

  /** Stops near a stopped suspect and gets the officers out on the side away from them. */
  private pullUp(c: Cruiser, v: VehicleState, sx: number, sz: number, tick: number): void {
    const dist = Math.hypot(sx - v.x, sz - v.z);
    if (dist > PULL_UP && Math.abs(v.speed) > 0.5) {
      this.driveTo(c, v, sx, sz, Math.min(6, 1 + (dist - PULL_UP)), tick, true);
      return;
    }
    this.brake(v);
    if (Math.abs(v.speed) > 0.6) return;
    this.deployCrew(c, v, sx, sz, tick);
  }

  /** The suspect is in the bay at (x, z): drive to the road point nearest them, stop, and let the officers out. */
  private shore(c: Cruiser, v: VehicleState, x: number, z: number, tick: number): void {
    const goal = this.roadPoint(x, z);
    const d = goal ? Math.hypot(goal.x - v.x, goal.z - v.z) : 0;
    // Another cruiser already parked there: stop behind it rather than pushing at it.
    const taken = !!goal && [...this.cruisers.values()].some((o) => o !== c && o.mode === 'parked' && this.near(o.id, goal.x, goal.z, CHEETAH.halfLength * 2 + 2));
    if (goal && d > (taken ? SHORE_ARRIVE * 3 : SHORE_ARRIVE)) {
      this.driveTo(c, v, goal.x, goal.z, Math.min(CHASE_SPEED, 4 + (d - SHORE_ARRIVE) * 0.8), tick, false);
      return;
    }
    this.brake(v);
    if (Math.abs(v.speed) > 0.6) return;
    this.deployCrew(c, v, x, z, tick);
  }

  private near(id: number, x: number, z: number, r: number): boolean {
    const v = this.sim.vehicles.get(id);
    return !!v && Math.hypot(v.x - x, v.z - z) < r;
  }

  /**
   * The nearest point on the street network to (x, z), or null when there are no roads: a street, not a ramp's deck or
   * the Mudshark Tunnel's road down in its cut, where a cruiser can't stop by the water.
   */
  private roadPoint(x: number, z: number): { x: number; z: number } | null {
    const id = this.nearestLane(x, z, null, false, true);
    if (id < 0) return null;
    const l = this.lanes[id]!;
    const t = Math.max(0, Math.min(l.length, (x - l.ax) * l.dx + (z - l.az) * l.dz));
    return { x: l.ax + l.dx * t, z: l.az + l.dz * t };
  }

  /** Stopped: officers get out (as many as officersFor allows, at least one), facing the suspect at (sx, sz). The cruiser is parked. */
  private deployCrew(c: Cruiser, v: VehicleState, sx: number, sz: number, tick: number): void {
    const [fx, fz] = forward(v.yaw);
    const yaw = Math.atan2(-(sx - v.x), -(sz - v.z));
    // Officers on foot stay at what the stars call for (officersFor), counting those already after this suspect:
    // at least one gets out, and an officer on foot whom no player can see, and who came from a corner rather than
    // a car, is stood down to make room. Whoever doesn't fit stays in the car, lights on.
    const s = this.police.sessions.get(c.target);
    const cap = officersFor(s ? starsFor(s.heat) : 0);
    const fromCars = new Set<number>();
    for (const o of this.cruisers.values()) for (const id of o.out) fromCars.add(id);
    let room = Math.max(0, cap - this.police.crewSize(c.target));
    for (const o of [...this.police.officers.values()]) {
      if (room >= Math.min(c.crew.length, Math.max(1, cap))) break;
      if (o.target !== c.target || o.health <= 0 || o.guard || fromCars.has(o.id) || this.seenByPlayers(o.x, o.z)) continue;
      this.police.remove(o.id);
      room++;
    }
    const out = c.crew.splice(0, Math.max(1, room));
    out.forEach((look, i) => {
      const side = i === 0 ? 1 : -1;
      // Left door then right door: the car's left is (fz, -fx).
      const x = v.x + fz * side * (CHEETAH.halfWidth + 0.5) + fx * 0.2;
      const z = v.z - fx * side * (CHEETAH.halfWidth + 0.5) + fz * 0.2;
      c.out.push(this.police.deploy(c.target, x, z, yaw, tick, look));
    });
    v.occupant = c.crew.length ? 1 + POLICE_LOOK + c.crew[0]! : 0;
    c.mode = 'parked';
  }

  /** The suspect is no longer wanted: cruisers drive off and leave once out of sight; roadblocks clear. */
  private standDown(c: Cruiser, v: VehicleState, tick: number): void {
    if (c.mode === 'roadblock') return;
    for (const id of c.out) {
      const o = this.police.officer(id);
      if (o) {
        c.crew.push(o.look);
        this.police.remove(id);
      }
    }
    c.out = [];
    if (c.crew.length) v.occupant = 1 + POLICE_LOOK + c.crew[0]!;
    c.mode = 'leave';
    c.nextRoute = tick;
  }

  /** Wanders the network (leaving, or searching without contact). */
  private cruise(c: Cruiser, v: VehicleState, tick: number): void {
    if (!c.path.length || c.pathAt >= c.path.length - 2 || tick >= c.nextRoute + ROUTE_TICKS * 10) {
      const lane = this.lanes.filter((l) => this.routable[l.id])[this.rng.int(0, this.routable.filter(Boolean).length)]!;
      this.plan(c, v, lane.bx, lane.bz, tick);
    }
    this.follow(c, v, 12, tick);
  }

  /** Drives towards (x, z): straight at it when `direct`, else along a route on the road network. */
  private driveTo(c: Cruiser, v: VehicleState, x: number, z: number, want: number, tick: number, direct: boolean): void {
    if (direct) {
      c.path = [];
      this.steerAt(v, x, z, want);
      return;
    }
    if (tick >= c.nextRoute || !c.path.length) this.plan(c, v, x, z, tick);
    this.follow(c, v, want, tick);
  }

  /** Plans a route over the lane graph (Dijkstra; about 60 lanes) from the lane under the car to the one nearest (x, z). */
  private plan(c: Cruiser, v: VehicleState, x: number, z: number, tick: number): void {
    c.nextRoute = tick + ROUTE_TICKS;
    const ahead = this.nearestLane(v.x, v.z, v.yaw);
    // Police turn round in the road: the lane the other way is a start too, at the cost of a U-turn.
    const back = this.nearestLane(v.x, v.z, v.yaw + Math.PI);
    // Not into a lane rubble closes: the nearest open one, then straight at the suspect from there.
    const to = this.nearestLane(x, z, null, true);
    if (ahead < 0 || to < 0) {
      c.path = [{ x, z }];
      c.pathAt = 0;
      return;
    }
    // Already on a lane rubble closes ahead: turning round beats driving into it.
    const blocked = this.rubble?.any && this.rubble.closed(ahead) ? 1e6 : 0;
    // A* over the lane graph: a lane's cost is to its end, and nothing gets from there to the end of `to` in less than
    // the straight line between them (every turn and lane is a path between its ends), so the first route found is a
    // shortest one. Ties pop in the order lanes joined the open set.
    if (++this.stamp === 0xffffffff) {
      this.mark.fill(0);
      this.stamp = 1;
    }
    const { heap, dist, score, prevLane, prevTurn, seqOf, mark, open, next } = this;
    const goal = this.lanes[to]!;
    const stamp = this.stamp;
    heap.clear();
    let seq = 0;
    const reach = (lane: number, d: number, pl: number, pt: number): void => {
      if (mark[lane] !== stamp) {
        mark[lane] = stamp;
        prevLane[lane] = -1;
        open[lane] = 0;
      } else if (d >= dist[lane]!) return;
      dist[lane] = d;
      const l = this.lanes[lane]!;
      const line = Math.hypot(l.bx - goal.bx, l.bz - goal.bz);
      score[lane] = d + (this.landmarks ? Math.max(line, this.landmarks.bound(lane, to)) : line);
      if (pl >= 0) {
        prevLane[lane] = pl;
        prevTurn[lane] = pt;
      }
      if (!open[lane]) {
        open[lane] = 1;
        seqOf[lane] = seq++;
      }
      heap.push(lane, score[lane]!, seqOf[lane]!);
    };
    reach(ahead, blocked, -1, 0);
    if (back >= 0 && back !== ahead) reach(back, U_TURN_COST + Math.abs(v.speed) * 2, -1, 0);
    while (heap.length) {
      const best = heap.pop();
      if (!open[best] || heap.key !== score[best]) continue;
      open[best] = 0;
      if (best === to) break;
      const bd = dist[best]!;
      for (let k = next.start[best]!, e = next.start[best + 1]!; k < e; k++) {
        const lane = next.to[k]!;
        // Rubble closing the lane, or lying across the turn into it: no way through.
        if (this.rubble?.any && (this.rubble.closed(lane) || this.rubble.turnBlocked[best]![next.tag[k]!])) continue;
        reach(lane, bd + next.weight[k]!, best, next.tag[k]!);
      }
    }
    const chain: { lane: number; turn: number }[] = [];
    let from = to;
    // The whole way back, however long the chase (a lane can't come twice on a shortest route).
    for (let guard = 0; guard < this.lanes.length && mark[from] === stamp && prevLane[from]! >= 0; guard++) {
      chain.push({ lane: prevLane[from]!, turn: prevTurn[from]! });
      from = prevLane[from]!;
    }
    chain.reverse();
    const path: { x: number; z: number }[] = [];
    // With the siren on, run down the middle of the road: traffic pulls over to the kerb to make room.
    const shift = v.siren ? SIREN_LANE_SHIFT : 0;
    const onLane = (l: Lane, s: number) => ({ x: l.ax + l.dx * s + l.dz * shift, z: l.az + l.dz * s - l.dx * shift });
    const startLane = this.lanes[from]!;
    // Join the first lane where the car is along it.
    const along = Math.max(0, Math.min(startLane.length, (v.x - startLane.ax) * startLane.dx + (v.z - startLane.az) * startLane.dz));
    for (let s = along + 4; s < startLane.length; s += 5) path.push(onLane(startLane, s));
    for (const step of chain) {
      const lane = this.lanes[step.lane]!;
      const turn = lane.turns[step.turn]!;
      for (let s = 2; s < turn.length; s += 3) {
        const pose = turnPose(turn, s);
        // Left of a heading is (-cos, sin).
        path.push({ x: pose.x - Math.cos(pose.yaw) * shift, z: pose.z + Math.sin(pose.yaw) * shift });
      }
      const out = this.lanes[turn.to]!;
      for (let s = 0; s <= out.length; s += 5) path.push(onLane(out, s));
    }
    path.push({ x, z });
    c.path = path;
    c.pathAt = 0;
  }

  /** Pure pursuit along the planned route, slowing for its corners. */
  private follow(c: Cruiser, v: VehicleState, want: number, tick: number): void {
    const path = c.path;
    while (c.pathAt < path.length - 1 && Math.hypot(path[c.pathAt]!.x - v.x, path[c.pathAt]!.z - v.z) < 4) c.pathAt++;
    // Look further ahead at speed.
    const reach = 5 + Math.abs(v.speed) * 0.45;
    let i = c.pathAt;
    while (i < path.length - 1 && Math.hypot(path[i]!.x - v.x, path[i]!.z - v.z) < reach) i++;
    const aim = path[i] ?? { x: v.x, z: v.z };
    // Corner speed: the turn between our heading and the route a couple of seconds ahead.
    let j = i;
    while (j < path.length - 1 && Math.hypot(path[j]!.x - v.x, path[j]!.z - v.z) < reach + 8 + Math.abs(v.speed) * 0.8) j++;
    const far = path[j] ?? aim;
    const turn = Math.abs(wrap(Math.atan2(-(far.x - v.x), -(far.z - v.z)) - v.yaw));
    const corner = turn < 0.15 ? Infinity : Math.max(CORNER_SPEED, Math.sqrt(CHASE_LATERAL * Math.max(4, (Math.hypot(far.x - v.x, far.z - v.z) / 2) / Math.sin(Math.min(turn, 1.5)))));
    this.steerAt(v, aim.x, aim.z, Math.min(want, corner));
    void tick;
  }

  /** Steering and pedals towards a point at a target speed, backing out when stuck against something. */
  private steerAt(v: VehicleState, x: number, z: number, want: number): void {
    const c = this.cruisers.get(v.id)!;
    const desired = Math.atan2(-(x - v.x), -(z - v.z));
    const err = wrap(desired - v.yaw);
    if (c.reverse > 0) {
      c.reverse--;
      // Back out, wheels turned the other way.
      this.sim.driveAI(v, { throttle: -1, steer: err > 0 ? 1 : -1 }, TICK_DT);
      return;
    }
    // Facing away: turn hard at low speed rather than charging off the wrong way.
    const facingAway = Math.abs(err) > 1.6;
    const target = facingAway ? Math.min(want, 6) : want * (1 - Math.min(0.6, Math.abs(err) * 0.5));
    // A positive yaw error is a turn to the left; positive steer turns right.
    const steer = Math.max(-1, Math.min(1, -err * 2.4 - v.spin * 0.12));
    // Slow so as to stop short of anyone on foot in the way (players, pedestrians and officers), and of a parked or
    // stopped car: pushing at one (a player's car left in the lane) shoved it down the road instead of going round.
    const gap = this.peopleAhead(v);
    const safe = gap < Infinity ? Math.sqrt(2 * PEOPLE_BRAKE * Math.max(0, gap - PEOPLE_GAP)) : Infinity;
    // Collapse rubble in the road counts as a stopped car: brake for it, then back off and come round (the route is
    // planned round lanes it closes).
    const carGap = Math.min(this.stoppedCarAhead(v), this.rubbleAhead(v));
    const clear = carGap < Infinity ? Math.sqrt(2 * PEOPLE_BRAKE * Math.max(0, carGap - CAR_GAP)) : Infinity;
    const throttle = Math.max(-1, Math.min(1, (Math.min(target, safe, clear) - v.speed) * 0.35));
    // Held up behind a car that isn't moving (but never by a person, who will step aside): back off and come round it.
    const heldByCar = clear < target && clear < safe && target > 1;
    // Stuck by how far it really went: pressed against a car it can still show some wheel speed while going nowhere.
    const went = c.lastX === undefined ? Infinity : Math.hypot(v.x - c.lastX, v.z - c.lastZ!) / TICK_DT;
    c.lastX = v.x;
    c.lastZ = v.z;
    if (((throttle > 0.3 || heldByCar) && Math.min(Math.abs(v.speed), went) < 0.4) || (Math.min(target, safe) > 0.3 && went < 0.2)) c.stuck++;
    else c.stuck = Math.max(0, c.stuck - 2);
    if (c.stuck > STUCK_TICKS) {
      c.stuck = 0;
      c.reverse = REVERSE_TICKS;
    }
    this.sim.driveAI(v, { throttle, steer }, TICK_DT);
  }

  /** Gap (m, from the front bumper) to the nearest person on foot in a car-wide corridor ahead, or Infinity. */
  private peopleAhead(v: VehicleState): number {
    const [fx, fz] = forward(v.yaw);
    const range = CHEETAH.halfLength + 4 + Math.max(0, v.speed) ** 2 / (2 * PEOPLE_BRAKE) + Math.max(0, v.speed) * 0.4;
    let best = Infinity;
    const consider = (x: number, z: number): void => {
      const dx = x - v.x;
      const dz = z - v.z;
      const along = dx * fx + dz * fz;
      if (along <= 0 || along > range) return;
      if (Math.abs(dx * -fz + dz * fx) > CHEETAH.halfWidth + 0.8) return;
      best = Math.min(best, along - CHEETAH.halfLength - 0.4);
    };
    for (const p of this.sim.players.values()) if (!p.vehicle && !isDead(p)) consider(p.x, p.z);
    for (const p of this.people?.targets() ?? []) consider(p.x, p.z);
    for (const o of this.police.targets()) consider(o.x, o.z);
    return best;
  }

  /**
   * Gap (m, bumper to bumper) to the nearest stopped car in a car-wide corridor ahead, or Infinity. The suspect's own car
   * is left out (following, boxing and PIT steer round or into it on purpose), and so is anything moving, which the
   * siren clears.
   */
  private stoppedCarAhead(v: VehicleState): number {
    const [fx, fz] = forward(v.yaw);
    const range = CHEETAH.halfLength * 2 + 4 + Math.max(0, v.speed) ** 2 / (2 * PEOPLE_BRAKE) + Math.max(0, v.speed) * 0.4;
    const target = this.cruisers.get(v.id)?.target;
    const own = target !== undefined ? this.sim.players.get(target)?.vehicle : undefined;
    let best = Infinity;
    for (const o of this.sim.vehicles.values()) {
      if (o.id === v.id || o.id === own || Math.abs(o.speed) > STOPPED_CAR_SPEED || isBoat(o) || (isAircraft(o) && airborne(o))) continue;
      const dx = o.x - v.x;
      const dz = o.z - v.z;
      const along = dx * fx + dz * fz;
      if (along <= 0 || along > range) continue;
      if (Math.abs(dx * -fz + dz * fx) > CHEETAH.halfWidth * 2 + 0.3) continue;
      best = Math.min(best, along - CHEETAH.halfLength * 2);
    }
    return best;
  }

  /** Gap (m, from the front bumper) to collapse rubble in a car-wide corridor ahead, or Infinity. */
  private rubbleAhead(v: VehicleState): number {
    if (!this.rubble?.any) return Infinity;
    const range = CHEETAH.halfLength + 4 + Math.max(0, v.speed) ** 2 / (2 * PEOPLE_BRAKE) + Math.max(0, v.speed) * 0.4;
    // From the car's centre to the rubble's foot, less the front half of the car: bumper to rubble.
    return this.rubble.gapAhead(v.x, v.z, v.yaw, CHEETAH.halfWidth + 0.3, range + CHEETAH.halfLength) - CHEETAH.halfLength;
  }

  private brake(v: VehicleState): void {
    this.sim.driveAI(v, { throttle: v.speed > 0.2 ? -1 : v.speed < -0.2 ? 1 : 0, steer: 0 }, TICK_DT);
  }

  /** Brings cruisers to each wanted suspect with recent contact, and roadblocks from ROADBLOCK_STARS. */
  private dispatch(tick: number): void {
    if (!this.enabled || tick % 15 !== 0) return;
    for (const [id, s] of this.police.sessions) {
      const p = this.sim.players.get(id);
      if (!p || !s.enabled || isDead(p)) continue;
      const stars = starsFor(s.heat);
      if (!stars || tick - s.lastContact > 45) continue;
      const mine = [...this.cruisers.values()].filter((c) => c.target === id && c.mode !== 'leave' && c.mode !== 'roadblock');
      if (mine.length < cruisersFor(stars) && this.cruisers.size < MAX_CRUISERS) {
        const used = new Set(mine.map((c) => c.role));
        let role = 0;
        while (used.has(role)) role++;
        // Aim new units where the suspect is heading, so they come in from ahead and the side.
        const car = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
        const lead = car ? Math.min(4, 40 / Math.max(4, Math.abs(car.speed))) : 0;
        const [fx, fz] = car ? forward(car.yaw) : [0, 0];
        const ax = p.x + fx * (car?.speed ?? 0) * lead;
        const az = p.z + fz * (car?.speed ?? 0) * lead;
        // A patrol nearby answers first; otherwise a unit comes in from out of sight.
        if (!this.callPatrol(id, ax, az, role, tick)) this.spawnCruiser(id, ax, az, role, tick);
      }
      const car = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
      const blocks = [...this.cruisers.values()].filter((c) => c.target === id && c.mode === 'roadblock');
      if (stars >= ROADBLOCK_STARS && car && Math.abs(car.speed) > 8 && !blocks.length && this.cruisers.size + 2 <= MAX_CRUISERS) this.roadblock(id, car, tick);
    }
  }

  /** A lane point far from every player (out of their sight when one exists), nearest the suspect within SPAWN_MAX. */
  private spawnCruiser(target: number, x: number, z: number, role: number, tick: number): void {
    // Every free spot on the roads near the suspect, scored by distance and heading first (cheap). Whether players
    // can see a spot takes a ray from each of them, so those are cast only for spots that could still win: from the
    // best base score up, stopping once a spot is worse than the best found (a seen spot costs 200 more).
    const spots: { lane: Lane; s: number; base: number; order: number }[] = [];
    for (const lane of this.lanes) {
      if (!this.routable[lane.id] || lane.entry || lane.length < 10) continue;
      for (let s = 4; s < lane.length - 4; s += 6) {
        const px = lane.ax + lane.dx * s;
        const pz = lane.az + lane.dz * s;
        const d = Math.hypot(px - x, pz - z);
        if (d > SPAWN_MAX || !this.clearOfPlayers(px, pz, SPAWN_MIN) || !this.spotFree(px, pz)) continue;
        // Prefer hidden spots, then close ones; heading towards the suspect breaks ties.
        const toward = (x - px) * lane.dx + (z - pz) * lane.dz > 0 ? 0 : 15;
        spots.push({ lane, s, base: d + toward, order: spots.length });
      }
    }
    spots.sort((a, b) => a.base - b.base || a.order - b.order);
    let best: { lane: Lane; s: number; score: number; order: number } | null = null;
    for (const spot of spots) {
      if (best && spot.base > best.score) break;
      const score = spot.base + (this.seenByPlayers(spot.lane.ax + spot.lane.dx * spot.s, spot.lane.az + spot.lane.dz * spot.s) ? 200 : 0);
      // Ties go to the spot met first on the roads, as when every spot was scored in road order.
      if (!best || score < best.score || (score === best.score && spot.order < best.order)) best = { lane: spot.lane, s: spot.s, score, order: spot.order };
    }
    if (!best) return;
    const { lane, s } = best;
    const id = this.newId();
    const crew = [this.rng.int(0, 2), this.rng.int(0, 2)];
    const px = lane.ax + lane.dx * s;
    const pz = lane.az + lane.dz * s;
    this.sim.setVehicle({ ...createVehicle(id, px, pz, lane.yaw), speed: 10, health: VEHICLE_HEALTH, ai: true, police: true, siren: true, occupant: 1 + POLICE_LOOK + crew[0]! });
    this.cruisers.set(id, { id, target, mode: 'chase', role, crew, out: [], path: [], pathAt: 0, nextRoute: tick, nextSight: tick, seen: false, stopped: 0, stuck: 0, reverse: 0, held: tick });
  }

  /** Two cruisers across the road ahead of a fleeing suspect, officers standing behind them. */
  private roadblock(target: number, car: VehicleState, tick: number): void {
    const [fx, fz] = forward(car.yaw);
    // Which way they're going on the grid: snap to the nearest axis.
    const ax = Math.abs(fx) > Math.abs(fz) ? Math.sign(fx) : 0;
    const az = ax === 0 ? Math.sign(fz) : 0;
    const road = this.sim.layout.roads.find((r) => (ax !== 0 ? r.axis === 'ew' && Math.abs(car.z - r.at) < r.width / 2 + 1 : r.axis === 'ns' && Math.abs(car.x - r.at) < r.width / 2 + 1));
    if (!road) return;
    for (let ahead = ROADBLOCK_AHEAD; ahead <= ROADBLOCK_MAX_AHEAD; ahead += 7) {
      const along = (ax !== 0 ? car.x : car.z) + (ax || az) * ahead;
      if (along < road.from + 6 || along > road.to - 6) return;
      const cx = ax !== 0 ? along : road.at;
      const cz = ax !== 0 ? road.at : along;
      // Not inside a junction, clear of other cars, and not right under anyone's nose.
      const inJunction = this.sim.layout.roads.some((o) => o.axis !== road.axis && Math.abs(along - o.at) < o.width / 2 + 4);
      if (inJunction || !this.clearOfPlayers(cx, cz, 45)) continue;
      const spots = [-1, 1].map((k) => ({ x: cx + (ax !== 0 ? 0 : k * 2.6), z: cz + (ax !== 0 ? k * 2.6 : 0) }));
      if (!spots.every((sp) => this.spotFree(sp.x, sp.z))) continue;
      // Parked nose to nose across both lanes, facing across the road.
      const yaw = ax !== 0 ? 0 : Math.PI / 2;
      spots.forEach((sp, k) => {
        const id = this.newId();
        this.sim.setVehicle({ ...createVehicle(id, sp.x, sp.z, yaw + (k ? Math.PI : 0)), health: VEHICLE_HEALTH, ai: true, police: true, siren: true, occupant: 0 });
        this.sim.physics.placeBox(id, sp.x, sp.z, yaw + (k ? Math.PI : 0));
        // An officer stands behind each car, on the far side from the suspect.
        const bx = sp.x + (ax || 0) * 3;
        const bz = sp.z + (az || 0) * 3;
        const officer = this.police.deploy(target, bx, bz, Math.atan2(ax, az), tick);
        this.cruisers.set(id, { id, target, mode: 'roadblock', role: 9, crew: [], out: [officer], path: [], pathAt: 0, nextRoute: tick, nextSight: tick, seen: false, stopped: 0, stuck: 0, reverse: 0, held: tick });
      });
      return;
    }
  }

  private newId(): number {
    for (let tries = 0; tries < CRUISER_ID_END - CRUISER_ID_BASE; tries++) {
      const id = this.nextId++;
      if (this.nextId >= CRUISER_ID_END) this.nextId = CRUISER_ID_BASE;
      if (!this.sim.vehicles.has(id)) return id;
    }
    return CRUISER_ID_BASE;
  }

  private nearestLane(x: number, z: number, yaw: number | null, open = false, ground = false): number {
    const [fx, fz] = yaw === null ? [0, 0] : forward(yaw);
    return this.grid.nearest(x, z, (i) => {
      const l = this.lanes[i]!;
      if (!this.routable[l.id] || (open && this.rubble?.any && this.rubble.closed(l.id)) || (ground && l.ya !== undefined)) return Infinity;
      let d = distToRun(x, z, l.ax, l.az, l.dx, l.dz, l.length);
      if (yaw !== null && fx * l.dx + fz * l.dz < 0) d += 8;
      return d;
    });
  }

  /** Nothing in the way between two points, leaving out the cruiser itself and the suspect's car (`target`). */
  private clearLine(ax: number, ay: number, az: number, bx: number, by: number, bz: number, ignore = 0, target = 0): boolean {
    const dx = bx - ax;
    const dy = by - ay;
    const dz = bz - az;
    const len = Math.hypot(dx, dy, dz);
    if (len < 0.5) return true;
    // Start clear of our own body.
    const skip = ignore ? CHEETAH.halfLength + 0.3 : 0;
    if (len <= skip) return true;
    // Stop short of the far end so the suspect's own car body doesn't count as an obstacle.
    const end = target ? CHEETAH.halfLength + 0.5 : 0.3;
    if (len - skip - end <= 0) return true;
    const hit = this.sim.physics.raycast(ax + (dx / len) * skip, ay + (dy / len) * skip, az + (dz / len) * skip, dx / len, dy / len, dz / len, len - skip - end);
    return !hit;
  }

  private clearOfPlayers(x: number, z: number, r: number): boolean {
    for (const p of this.sim.players.values()) if (Math.hypot(p.x - x, p.z - z) < r) return false;
    return true;
  }

  private seenByPlayers(x: number, z: number): boolean {
    for (const p of this.sim.players.values()) {
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < LEAVE_RANGE) return true;
      if (d < 150 && this.clearLine(p.x, 1.6, p.z, x, 1.0, z)) return true;
    }
    return false;
  }

  private spotFree(x: number, z: number): boolean {
    for (const v of this.sim.vehicles.values()) if (Math.hypot(v.x - x, v.z - z) < CHEETAH.halfLength * 2 + 1) return false;
    return true;
  }

  private drop(c: Cruiser): void {
    this.cruisers.delete(c.id);
    this.wreckedAt.delete(c.id);
  }

  private remove(c: Cruiser): void {
    for (const id of c.out) this.police.remove(id);
    this.drop(c);
    this.sim.removeVehicle(c.id);
  }
}
