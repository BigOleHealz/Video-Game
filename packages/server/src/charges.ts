import {
  aimHeight,
  aircraftSpec,
  airborne,
  BLAST_VEHICLE_DAMAGE,
  BODY_PIVOT,
  CAR_BODY_TOP,
  C4_FLIGHT_TICKS,
  C4_PERSON_RADIUS,
  DOG_BODY_RADIUS,
  DOG_BODY_Y,
  DOG_RUMP,
  DOG_SHOULDER,
  C4_THICKNESS,
  CHARGE_CHAIN_RADIUS,
  CHARGE_CHAIN_TICKS,
  CHEETAH,
  ChargeHold,
  ChargeKind,
  HUMVEE,
  MAX_C4,
  MAX_CHARGES,
  MAX_MINES,
  MINE_ARM_TICKS,
  MINE_BLAST_HEIGHT,
  MINE_CAR_LIFT,
  MINE_REACH,
  TANK,
  WATER_LEVEL,
  c4Throw,
  chargeFlight,
  isAircraft,
  isLandModel,
  isBoat,
  isHumvee,
  isTank,
  onMine,
  personToWorld,
  throwVehicle,
  tumbleBody,
  underVehicle,
  vehicleToWorld,
  worldToPerson,
  worldToVehicle,
  type Charge,
  type InputCommand,
  type SimPlayer,
  type Simulation,
  type Target,
  type VehicleState,
} from '@game/shared';
import { pastWindows, type Glass } from './glass';

/**
 * Someone a charge can stick to or a mine can go off under: where their feet are, and which way they face. A dog is
 * low and long: a charge meets it lower and sticks on its flank instead of a chest.
 */
export type ChargePerson = Target & { yaw?: number | undefined; dog?: boolean };

/** What the charges need from the room's combat: its blasts, its damage and its people. */
export interface ChargeHost {
  sim: Simulation;
  /** An explosion (server combat.ts blast). */
  blast(x: number, y: number, z: number, tick: number, attacker: number): void;
  /** (x, y, z): where the charge goes off. */
  damageVehicle(id: number, amount: number, tick: number, attacker: number, x: number, y: number, z: number): void;
  /** Everyone alive on foot this tick: players, pedestrians, officers, the infected. */
  people(): Iterable<ChargePerson>;
  /** The room's breakable building glass, where it has any: a charge flies on through a window that's gone. */
  glass?(): Glass | undefined;
}

/** Ticks a charge's thrower is left out of its flight, so it doesn't stick to the hand that threw it. */
const OWN_GRACE_TICKS = 6;
/** Where a charge sits on a person: on the chest, this far out from the body's axis. */
const CHEST_Y_MIN = 1.0;
const CHEST_Y_MAX = 1.42;
const CHEST_OUT = 0.2;
/** A mine can't be laid on ground more than this far above or below the feet (a step, not a ledge). */
const MINE_STEP = 0.6;
/** A dog for a thrown charge: a short round column about it (it is about 0.75 m long and knee high). */
const DOG_C4_RADIUS = 0.38;
const DOG_C4_TOP = 0.7;
/** A charge's world position after its blast: just off the face it's stuck to. */
const BLAST_OFF_FACE = 0.08;

/** A vehicle's footprint for a mine: its own box where it has one, the shared car box otherwise. */
function footprint(v: VehicleState): { halfWidth: number; halfLength: number } | null {
  if (isBoat(v)) return null;
  if (isAircraft(v)) return airborne(v) ? null : aircraftSpec(v);
  if (isTank(v)) return TANK;
  if (isHumvee(v)) return HUMVEE;
  return CHEETAH;
}

/**
 * The room's C4 and landmines (shared charges.ts): thrown or laid by players, flown, carried on what they stick to,
 * armed, stepped on and set off. Owned by the room's combat, which feeds it inputs and steps it each tick.
 */
export class Charges {
  private list: Charge[] = [];
  private nextId = 1;
  /** Charges set off by another's blast: the tick each goes. */
  private pending = new Map<number, number>();
  private scratch = { x: 0, y: 0, z: 0 };
  private scratch2 = { x: 0, y: 0, z: 0 };

  constructor(private host: ChargeHost) {}

  /** Every charge, for the snapshot. */
  snapshot(): readonly Charge[] {
    return this.list;
  }

  /** How many charges of a kind a player has out. */
  count(owner: number, kind: number): number {
    let n = 0;
    for (const c of this.list) if (c.owner === owner && c.kind === kind) n++;
    return n;
  }

  /** Throws a C4 brick from a player's hand along their aim. False if they have MAX_C4 out already. */
  throwC4(owner: number, p: SimPlayer, input: InputCommand, tick: number): boolean {
    if (this.count(owner, ChargeKind.C4) >= MAX_C4) return false;
    const t = c4Throw(p.x, p.y, p.z, input.yaw, input.pitch ?? 0, aimHeight(p));
    this.add({ id: 0, owner, kind: ChargeKind.C4, hold: ChargeHold.Flying, x: t.x, y: t.y, z: t.z, lx: 0, ly: 0, lz: 0, nx: 0, ny: 1, nz: 0, vx: t.vx, vy: t.vy, vz: t.vz, tick, target: 0, armed: false });
    return true;
  }

  /**
   * Lays a mine on the ground just in front of a player's feet. With MAX_MINES out already, their oldest is taken up
   * (it fizzles). False if there's no ground there to lay it on (a ledge, the water).
   */
  layMine(owner: number, p: SimPlayer, input: InputCommand, tick: number): boolean {
    const physics = this.host.sim.physics;
    const x = p.x - Math.sin(input.yaw) * MINE_REACH;
    const z = p.z - Math.cos(input.yaw) * MINE_REACH;
    const down = physics.surfaceRay(x, p.y + 1, z, 0, -1, 0, 1 + MINE_STEP);
    if (!down || down.t === 0) return false;
    const y = p.y + 1 - down.t;
    if (y < WATER_LEVEL || Math.abs(y - p.y) > MINE_STEP || down.ny < 0.7) return false;
    if (this.count(owner, ChargeKind.Mine) >= MAX_MINES) {
      const oldest = this.list.findIndex((c) => c.owner === owner && c.kind === ChargeKind.Mine);
      if (oldest >= 0) this.list.splice(oldest, 1);
    }
    this.add({ id: 0, owner, kind: ChargeKind.Mine, hold: ChargeHold.World, x, y, z, lx: x, ly: y, lz: z, nx: down.nx, ny: down.ny, nz: down.nz, vx: 0, vy: 0, vz: 0, tick, target: 0, armed: false });
    return true;
  }

  /** The detonator: every C4 charge `owner` has out goes off now. Mines aren't on it. */
  detonate(owner: number, tick: number): number {
    let n = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i]!;
      if (c.owner !== owner || c.kind !== ChargeKind.C4) continue;
      this.explode(i, tick);
      n++;
    }
    return n;
  }

  /** A player left the room: their charges go with them. */
  removeOwner(owner: number): void {
    this.list = this.list.filter((c) => c.owner !== owner);
    for (const id of [...this.pending.keys()]) if (!this.list.some((c) => c.id === id)) this.pending.delete(id);
  }

  /** One tick: thrown charges fly, stuck ones ride along, mines arm and go off under whoever is on them. */
  step(tick: number): void {
    if (!this.list.length) return;
    const people = new Map<number, ChargePerson>();
    for (const t of this.host.people()) people.set(t.id, t);
    for (const c of this.list) {
      if (c.hold === ChargeHold.Flying) this.fly(c, tick, people);
      else if (c.hold === ChargeHold.Vehicle) this.ride(c);
      else if (c.hold === ChargeHold.Person) this.cling(c, people);
      if (c.kind === ChargeKind.Mine && !c.armed && tick - c.tick >= MINE_ARM_TICKS) c.armed = true;
    }
    for (const [id, at] of this.pending) {
      if (tick < at) continue;
      this.pending.delete(id);
      const i = this.list.findIndex((c) => c.id === id);
      if (i >= 0) this.explode(i, tick);
    }
    for (let i = this.list.length - 1; i >= 0; i--) {
      const c = this.list[i];
      if (!c || c.kind !== ChargeKind.Mine || !c.armed) continue;
      const v = this.vehicleOn(c);
      if (v || this.personOn(c, people)) this.explode(i, tick, v);
    }
  }

  private add(c: Charge): void {
    c.id = this.nextId;
    this.nextId = this.nextId >= 0xffff ? 1 : this.nextId + 1;
    if (this.list.length >= MAX_CHARGES) this.list.shift();
    this.list.push(c);
  }

  /** A thrown charge's flight this tick: the first thing it meets (wall, car, person, ground, sea) it sticks to. */
  private fly(c: Charge, tick: number, people: Map<number, ChargePerson>): void {
    const physics = this.host.sim.physics;
    const from = chargeFlight(c, tick - 1, this.scratch);
    const to = chargeFlight(c, tick, this.scratch2);
    let dx = to.x - from.x;
    let dy = to.y - from.y;
    let dz = to.z - from.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return;
    dx /= length;
    dy /= length;
    dz /= length;
    let reach = length;
    let what: 'wall' | 'ground' | 'person' | 'sea' | null = null;
    const glass = this.host.glass?.();
    const wall = pastWindows(glass, (x, y, z, m) => physics.raycast(x, y, z, dx, dy, dz, m), from.x, from.y, from.z, dx, dy, dz, reach, (pane) => glass!.isBroken(pane));
    if (wall) {
      reach = wall.t;
      what = 'wall';
    }
    const ground = physics.carGround(from.x + dx * reach, from.z + dz * reach).y;
    if (dy < 0 && from.y + dy * reach < ground && from.y >= ground) {
      reach = Math.max(0, (ground - from.y) / dy);
      what = 'ground';
    }
    if (dy < 0 && from.y + dy * reach < WATER_LEVEL && from.y >= WATER_LEVEL && ground < WATER_LEVEL) {
      reach = Math.max(0, (WATER_LEVEL - from.y) / dy);
      what = 'sea';
    }
    const skip = tick - c.tick < OWN_GRACE_TICKS ? c.owner : -1;
    let person: ChargePerson | null = null;
    for (const p of people.values()) {
      if (p.id === skip) continue;
      const t = segmentMeetsBody(from, dx, dy, dz, reach, p);
      if (t !== null && t <= reach) {
        reach = t;
        person = p;
        what = 'person';
      }
    }
    const x = from.x + dx * reach;
    const y = from.y + dy * reach;
    const z = from.z + dz * reach;
    if (what === null) {
      if (tick - c.tick >= C4_FLIGHT_TICKS) this.stickWorld(c, x, y, z, 0, 1, 0, tick);
      return;
    }
    if (what === 'person') return this.stickPerson(c, person!, x, y, z, tick);
    if (what === 'wall' && wall?.vehicle !== undefined) {
      const v = this.host.sim.vehicles.get(wall.vehicle);
      if (v) return this.stickVehicle(c, v, x, y, z, dx, dy, dz, tick);
    }
    if (what === 'sea') {
      // It sinks to the bottom, where the seabed is near enough; otherwise it rests just under the surface.
      const bed = physics.surfaceRay(x, WATER_LEVEL, z, 0, -1, 0, 30);
      const floor = bed && bed.t > 0 ? WATER_LEVEL - bed.t : WATER_LEVEL - 0.3;
      return this.stickWorld(c, x, floor + C4_THICKNESS, z, 0, 1, 0, tick);
    }
    if (what === 'ground') return this.stickWorld(c, x, y + C4_THICKNESS, z, 0, 1, 0, tick);
    // A wall, a building, a prop: on its face, flat against it.
    const face = physics.surfaceRay(from.x, from.y, from.z, dx, dy, dz, reach + 0.2);
    const n = face && face.t > 0 ? face : { nx: -dx, ny: -dy, nz: -dz };
    this.stickWorld(c, x + n.nx * C4_THICKNESS, y + n.ny * C4_THICKNESS, z + n.nz * C4_THICKNESS, n.nx, n.ny, n.nz, tick);
  }

  private stickWorld(c: Charge, x: number, y: number, z: number, nx: number, ny: number, nz: number, tick: number): void {
    Object.assign(c, { hold: ChargeHold.World, x, y, z, lx: x, ly: y, lz: z, nx, ny, nz, vx: 0, vy: 0, vz: 0, tick, target: 0 });
  }

  /** On a car's body: kept in its frame, on the face of its box nearest where it struck (or facing the throw, on an aircraft). */
  private stickVehicle(c: Charge, v: VehicleState, x: number, y: number, z: number, dx: number, dy: number, dz: number, tick: number): void {
    const l = worldToVehicle(v, x, y, z, { x: 0, y: 0, z: 0 });
    let n = worldToVehicle(v, -dx, -dy, -dz, { x: 0, y: 0, z: 0 }, true);
    if (!isAircraft(v) && !isBoat(v)) {
      const box = footprint(v) ?? CHEETAH;
      const halfHeight = CAR_BODY_TOP * 0.5;
      const mid = halfHeight - BODY_PIVOT;
      const ax = l.x / box.halfWidth;
      const ay = (l.y - mid) / halfHeight;
      const az = l.z / box.halfLength;
      const m = Math.max(Math.abs(ax), Math.abs(ay), Math.abs(az));
      n = m === Math.abs(ay) ? { x: 0, y: Math.sign(ay) || 1, z: 0 } : m === Math.abs(ax) ? { x: Math.sign(ax) || 1, y: 0, z: 0 } : { x: 0, y: 0, z: Math.sign(az) || 1 };
    }
    Object.assign(c, { hold: ChargeHold.Vehicle, x, y, z, lx: l.x + n.x * C4_THICKNESS, ly: l.y + n.y * C4_THICKNESS, lz: l.z + n.z * C4_THICKNESS, nx: n.x, ny: n.y, nz: n.z, vx: 0, vy: 0, vz: 0, tick, target: v.id });
    this.ride(c);
  }

  /** On a person's chest, on the side it came from. */
  private stickPerson(c: Charge, p: ChargePerson, x: number, y: number, z: number, tick: number): void {
    const yaw = p.yaw ?? 0;
    const l = worldToPerson(p.x, p.y, p.z, yaw, x, y, z, { x: 0, y: 0, z: 0 });
    const h = Math.hypot(l.x, l.z) || 1;
    const nx = h > 1e-3 ? l.x / h : 0;
    const nz = h > 1e-3 ? l.z / h : -1;
    if (p.dog) {
      // On its flank, along its body where it struck: it runs off with it.
      const side = Math.sign(l.x) || 1;
      const lz = Math.max(DOG_RUMP, Math.min(DOG_SHOULDER, l.z));
      Object.assign(c, { hold: ChargeHold.Person, x, y, z, lx: side * (DOG_BODY_RADIUS + C4_THICKNESS), ly: DOG_BODY_Y, lz, nx: side, ny: 0, nz: 0, vx: 0, vy: 0, vz: 0, tick, target: p.id });
      personToWorld(p.x, p.y, p.z, yaw, c.lx, c.ly, c.lz, c);
      return;
    }
    const ly = Math.max(CHEST_Y_MIN, Math.min(CHEST_Y_MAX, l.y));
    Object.assign(c, { hold: ChargeHold.Person, x, y, z, lx: nx * CHEST_OUT, ly, lz: nz * CHEST_OUT, nx, ny: 0, nz, vx: 0, vy: 0, vz: 0, tick, target: p.id });
    personToWorld(p.x, p.y, p.z, yaw, c.lx, c.ly, c.lz, c);
  }

  /** Rides on its car. A car that's gone (respawned away) leaves it on the ground where it was. */
  private ride(c: Charge): void {
    const v = this.host.sim.vehicles.get(c.target);
    if (!v) return this.drop(c);
    const w = vehicleToWorld(v, c.lx, c.ly, c.lz, this.scratch);
    c.x = w.x;
    c.y = w.y;
    c.z = w.z;
  }

  /** Stays on its person. Once they're gone (dead, in a car, left) it falls where they were. */
  private cling(c: Charge, people: Map<number, ChargePerson>): void {
    const p = people.get(c.target);
    if (!p) return this.drop(c);
    personToWorld(p.x, p.y, p.z, p.yaw ?? 0, c.lx, c.ly, c.lz, c);
  }

  private drop(c: Charge): void {
    const ground = this.host.sim.physics.carGround(c.x, c.z).y;
    this.stickWorld(c, c.x, Math.max(ground, WATER_LEVEL - 0.3) + C4_THICKNESS, c.z, 0, 1, 0, c.tick);
  }

  /** A vehicle whose footprint is over a mine. */
  private vehicleOn(c: Charge): VehicleState | null {
    for (const v of this.host.sim.vehicles.values()) {
      const box = footprint(v);
      if (box && underVehicle(c.x, c.y, c.z, v, box.halfWidth, box.halfLength)) return v;
    }
    return null;
  }

  private personOn(c: Charge, people: Map<number, ChargePerson>): boolean {
    for (const p of people.values()) if (onMine(c.x, c.y, c.z, p.x, p.y, p.z)) return true;
    return false;
  }

  /**
   * Sets off charge `i`: an explosion where it is, credited to its owner. A mine under a car throws it up as well, and
   * does its full damage to it. (The blast sets off charges near it: caughtIn.)
   */
  private explode(i: number, tick: number, under?: VehicleState | null): void {
    const c = this.list[i]!;
    this.list.splice(i, 1);
    this.pending.delete(c.id);
    const attacker = this.host.sim.players.has(c.owner) ? c.owner : 0;
    const mine = c.kind === ChargeKind.Mine;
    const x = c.x + (mine ? 0 : c.nx * BLAST_OFF_FACE);
    const y = c.y + (mine ? MINE_BLAST_HEIGHT : c.ny * BLAST_OFF_FACE);
    const z = c.z + (mine ? 0 : c.nz * BLAST_OFF_FACE);
    // Under a car, or stuck to one: the car takes the whole charge (as a rocket straight into one does), so it goes up
    // with the blast and is thrown by it.
    const on = mine ? under : c.hold === ChargeHold.Vehicle ? this.host.sim.vehicles.get(c.target) : undefined;
    if (on && !on.wrecked) this.host.damageVehicle(on.id, BLAST_VEHICLE_DAMAGE, tick, attacker, x, y, z);
    this.host.blast(x, y, z, tick, attacker);
    if (mine && under && !isLandModel(under) && !isAircraft(under)) launch(under, c.x, c.z);
  }

  /** An explosion at (x, y, z), from anything: the charges near enough go off a moment later. */
  caughtIn(x: number, y: number, z: number, tick: number): void {
    for (const o of this.list) {
      if (this.pending.has(o.id)) continue;
      if (Math.hypot(o.x - x, o.y - y, o.z - z) < CHARGE_CHAIN_RADIUS) this.pending.set(o.id, tick + CHARGE_CHAIN_TICKS);
    }
  }
}

/**
 * The extra kick a mine gives the car on top of it: straight up from under its floor where the mine was, so the car
 * goes up nose or tail first, or rolls, depending on which wheel found it.
 */
export function launch(v: VehicleState, mx: number, mz: number): void {
  const body = tumbleBody(v);
  const s = Math.sin(v.yaw);
  const c = Math.cos(v.yaw);
  const dx = mx - v.x;
  const dz = mz - v.z;
  const px = Math.max(-body.halfWidth, Math.min(body.halfWidth, c * dx - s * dz));
  const pz = Math.max(-body.halfLength, Math.min(body.halfLength, s * dx + c * dz));
  throwVehicle(v, body, 0, body.mass * MINE_CAR_LIFT, 0, c * px + s * pz, -BODY_PIVOT, -s * px + c * pz, 0.45);
}

/**
 * Where (distance along it) a segment from `from` along the unit (dx, dy, dz) first comes within C4_PERSON_RADIUS of
 * a person's upright body (feet to head), or null. Tested on the ground plane, then against the body's height.
 */
function segmentMeetsBody(from: { x: number; y: number; z: number }, dx: number, dy: number, dz: number, length: number, p: ChargePerson): number | null {
  const radius = p.dog ? DOG_C4_RADIUS : C4_PERSON_RADIUS;
  const h2 = dx * dx + dz * dz;
  const ox = p.x - from.x;
  const oz = p.z - from.z;
  let t = h2 > 1e-9 ? (ox * dx + oz * dz) / h2 : 0;
  t = Math.max(0, Math.min(length, t));
  const cx = from.x + dx * t - p.x;
  const cz = from.z + dz * t - p.z;
  if (cx * cx + cz * cz > radius * radius) return null;
  const y = from.y + dy * t;
  if (y < p.y - 0.1 || y > p.y + (p.dog ? DOG_C4_TOP : 1.85)) return null;
  return t;
}
