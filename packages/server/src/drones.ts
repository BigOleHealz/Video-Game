import {
  Buttons,
  TICK_DT,
  DRONE_BLAST_REACH,
  DRONE_CLEARANCE,
  DRONE_SEA_SKIM,
  DRONE_IMPACT_FUSE,
  DRONE_LANDED_TICKS,
  DRONE_PICKUP_REACH,
  DRONE_SPECS,
  DRONE_WRECK_TICKS,
  DroneKind,
  DroneState,
  MAX_DRONES,
  Weapon,
  droneLaunch,
  droneRayT,
  isDead,
  snapDrone,
  droneLinkLost,
  stepDrone,
  stepLooseDrone,
  unset,
  ROBOT_AMMO,
  ROBOT_DEPLOY_AHEAD,
  ROBOT_DROWN_DEPTH,
  ROBOT_FALL_DAMAGE,
  ROBOT_FALL_SPEED,
  ROBOT_SHOT_GAPS,
  ROBOT_HIT_RADIUS,
  ROBOT_HIT_Y,
  ROBOT_RAM_DAMAGE,
  ROBOT_RAM_SPEED,
  ROBOT_SIT_TICKS,
  ROBOT_WRECK_TICKS,
  WATER_LEVEL,
  isAircraft,
  isBoat,
  boatSpec,
  landShape,
  placeRobot,
  robotCharacter,
  stepRobot,
  type Drone,
  type InputCommand,
  type Simulation,
  type Target,
} from '@game/shared';

/** What the drones need from the room's combat. */
export interface DroneHost {
  sim: Simulation;
  /** A bomb drone's charge going off. */
  blast(x: number, y: number, z: number, tick: number, attacker: number): void;
  /** Everyone on foot it can fly into (combat.peopleNow). */
  people(): readonly Target[];
  hurt(id: number, amount: number, tick: number, attacker: number): void;
  damageVehicle(id: number, amount: number, tick: number, attacker: number): void;
  /**
   * A round from a robot dog's gun (robot.ts), fired by its pilot `owner`. The host turns the gun in to meet whatever is
   * under the pilot's crosshair (the camera sits above and behind the gun), then scatters the round by `jitter`.
   */
  fire(owner: number, robot: Drone, jitter: readonly [number, number], input: InputCommand, tick: number): void;
}

/** A blast this close (m) wrecks a robot dog outright; out to DRONE_BLAST_REACH it takes less, down to nothing. */
const ROBOT_BLAST_KILL = 3;
const ROBOT_BLAST_DAMAGE = 220;
/** A vehicle within this of a robot's middle (m, across the ground, plus the vehicle's half width) runs into it. */
const ROBOT_RAM_REACH = 0.55;

/** A bomb drone flown into a person faster than this (m/s) goes off; slower, it only bumps them. */
const DRONE_PERSON_FUSE = 3;
/** A body's radius for a drone flying into it (m). */
const DRONE_PERSON_RADIUS = 0.3;
/** A drone flown into someone or a car faster than this (m/s) hurts them: this much a m/s, at most DRONE_BUMP_MAX. */
const DRONE_BUMP_SPEED = 4;
const DRONE_BUMP_PER_MS = 1.6;
const DRONE_BUMP_MAX = 35;
/** Flown into a wall faster than this (m/s), the drone itself takes this much damage per m/s. */
const DRONE_CRASH_SPEED = 8;
const DRONE_CRASH_DAMAGE = 1.2;
/** Its own pilot is never in its way while flying it, nor for this long after launch (ticks). */
const DRONE_OWNER_GRACE = 45;

/** The weapon slot (the remote) for each kind of drone. */
export const DRONE_WEAPON: Readonly<Record<DroneKind, number>> = { [DroneKind.Camera]: Weapon.CameraDrone, [DroneKind.Bomb]: Weapon.BombDrone, [DroneKind.Robot]: Weapon.RobotDog };

/** Ticks of positions kept per drone, so rounds are traced where the shooter saw it (a client draws ~100 ms behind). */
const HISTORY = 12;

/**
 * The room's drones (shared drones.ts): launched from a remote, flown by their pilot's inputs, let down when let go,
 * picked up again by walking up to them, and shot down. Owned by Combat, like the charges, so a bomb drone's charge
 * is an ordinary blast. Per room; nothing module-level.
 */
export class Drones {
  private list: Drone[] = [];
  private nextId = 1;
  /** Recent positions per drone id, newest last, with the tick each was at. */
  private trail = new Map<number, { tick: number; x: number; y: number; z: number }[]>();
  /** Someone's drone was shot down or blown up this tick: who did it (for the kill feed and heat later). */
  readonly downed: { id: number; by: number }[] = [];
  /** When each robot dog's gun can fire again (tick), by drone id. */
  private nextShot = new Map<number, number>();

  constructor(private host: DroneHost) {}

  snapshot(): readonly Drone[] {
    return this.list.length > MAX_DRONES ? this.list.slice(-MAX_DRONES) : this.list;
  }

  /** The drone this player is flying, if any. */
  pilotOf(owner: number): Drone | undefined {
    const p = this.host.sim.players.get(owner);
    if (!p?.pilot) return undefined;
    return this.list.find((d) => d.id === p.pilot && d.state === DroneState.Flying);
  }

  /**
   * The remote's key (J or K): flies their drone of that kind, launching it from their hands if they have none out, or
   * taking control of the one they left (with a clear link: within the first 60% of its range). Returns whether they're now flying it.
   */
  launch(owner: number, kind: DroneKind, tick: number): boolean {
    const p = this.host.sim.players.get(owner);
    if (!p || isDead(p) || p.down || p.vehicle || p.pilot) return false;
    const spec = DRONE_SPECS[kind];
    let d = this.list.find((o) => o.owner === owner && o.kind === kind);
    if (d && (d.state === DroneState.Falling || d.state === DroneState.Wrecked)) return false;
    // A link has to be there to take hold of it: back inside the clean part of its range.
    if (d && Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z) > spec.fade) return false;
    if (d && d.battery >= spec.battery) return false;
    if (!d && kind === DroneKind.Robot) {
      if (this.list.length >= MAX_DRONES) return false;
      // Set down on the ground in front of them (short of a wall), facing the way they look.
      const ax = -Math.sin(p.yaw);
      const az = -Math.cos(p.yaw);
      const hit = this.host.sim.physics.raycast(p.x, p.y + 0.5, p.z, ax, 0, az, ROBOT_DEPLOY_AHEAD + 0.5);
      const ahead = hit ? Math.max(0, hit.t - 0.5) : ROBOT_DEPLOY_AHEAD;
      d = { id: this.nextId, owner, kind, state: DroneState.Landed, x: p.x + ax * ahead, y: p.y, z: p.z + az * ahead, vx: 0, vy: 0, vz: 0, yaw: p.yaw, heading: p.yaw, aim: 0, ammo: ROBOT_AMMO, battery: 0, health: spec.health, tick };
      snapDrone(d);
      this.nextId = this.nextId >= 0xffff ? 1 : this.nextId + 1;
      this.list.push(d);
      placeRobot(this.host.sim.physics, d);
    }
    if (!d) {
      if (this.list.length >= MAX_DRONES) return false;
      const at = droneLaunch(p.x, p.y, p.z, p.yaw);
      // Not out through a wall in front of them: it leaves the hands short of it.
      const hit = this.host.sim.physics.raycast(p.x, at.y, p.z, at.x - p.x, 0, at.z - p.z, 1);
      const k = hit ? Math.max(0, hit.t - DRONE_CLEARANCE) : 1;
      d = { id: this.nextId, owner, kind, state: DroneState.Flying, x: p.x + (at.x - p.x) * k, y: at.y, z: p.z + (at.z - p.z) * k, vx: 0, vy: 0, vz: 0, yaw: p.yaw, battery: 0, health: spec.health, tick };
      snapDrone(d);
      this.nextId = this.nextId >= 0xffff ? 1 : this.nextId + 1;
      this.list.push(d);
    }
    d.state = DroneState.Flying;
    d.tick = tick;
    p.pilot = d.id;
    return true;
  }

  /** Back to the body: the drone lets itself down where it is. */
  release(owner: number, tick: number): void {
    const p = this.host.sim.players.get(owner);
    const d = p?.pilot ? this.list.find((o) => o.id === p.pilot) : undefined;
    if (p) unset(p, 'pilot');
    if (d && d.state === DroneState.Flying && d.kind === DroneKind.Robot) this.sitDown(d, tick);
    else if (d && d.state === DroneState.Flying) this.setState(d, DroneState.Landing, tick);
  }

  /**
   * One of the pilot's inputs while they fly: it steers the drone. The remote's key again (select) brings them back to
   * their body; on a bomb drone a fresh press of Fire (`trigger`) sets the charge off.
   */
  pilotInput(owner: number, input: InputCommand, tick: number, trigger = !!(input.buttons & Buttons.Fire)): void {
    const d = this.pilotOf(owner);
    const p = this.host.sim.players.get(owner);
    if (!d || !p) {
      if (p) unset(p, 'pilot');
      return;
    }
    if (input.select === DRONE_WEAPON[d.kind]) return this.release(owner, tick);
    if (d.kind === DroneKind.Robot) return this.walk(d, p, input, tick);
    if (d.kind === DroneKind.Bomb && trigger) return this.explode(d, tick, owner);
    const was = { x: d.x, y: d.y, z: d.z };
    stepDrone(d, input, TICK_DT);
    const speed = Math.hypot(d.vx, d.vy, d.vz);
    this.collide(d, was, tick);
    if (!this.list.includes(d)) return;
    // A bomb drone flown into the water at speed goes off at the surface.
    if (d.kind === DroneKind.Bomb && d.y <= DRONE_SEA_SKIM + 0.01 && speed > DRONE_IMPACT_FUSE) return this.explode(d, tick, owner);
    if (droneLinkLost(d.kind, Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z))) {
      // Out past the edge of the signal: the feed has been fading into static all the way out, and now it's gone. A
      // camera drone fails safe (lets itself down where it is, to be walked to or flown again once it's closer), and a
      // racing quad with nothing on its link cuts the motors and drops.
      unset(p, 'pilot');
      this.setState(d, d.kind === DroneKind.Bomb ? DroneState.Falling : DroneState.Landing, tick);
      return;
    }
    if (d.battery >= DRONE_SPECS[d.kind].battery) {
      // Flat battery: a camera drone lets itself down, a racing quad just drops.
      unset(p, 'pilot');
      this.setState(d, d.kind === DroneKind.Bomb ? DroneState.Falling : DroneState.Landing, tick);
    }
  }

  /**
   * One of a robot dog's pilot's inputs: it walks (robot.ts stepRobot), its turret follows the aim, and Fire works its
   * gun while there are rounds in the box. Wading too deep into the sea shorts it out; a hard fall hurts it.
   */
  private walk(d: Drone, p: { x: number; y: number; z: number }, input: InputCommand, tick: number): void {
    const physics = this.host.sim.physics;
    const landing = stepRobot(d, input, TICK_DT, physics, DRONE_SPECS[DroneKind.Robot]);
    if (landing > ROBOT_FALL_SPEED) this.damage(d.id, (landing - ROBOT_FALL_SPEED) * ROBOT_FALL_DAMAGE, tick, 0);
    if (!this.list.includes(d) || d.state !== DroneState.Flying) return;
    if (d.y < WATER_LEVEL - ROBOT_DROWN_DEPTH) return this.drown(d);
    if (input.buttons & Buttons.Fire && (d.ammo ?? 0) > 0 && tick >= (this.nextShot.get(d.id) ?? 0)) {
      this.nextShot.set(d.id, tick + ROBOT_SHOT_GAPS[(ROBOT_AMMO - (d.ammo ?? 0)) % ROBOT_SHOT_GAPS.length]!);
      d.ammo = (d.ammo ?? 0) - 1;
      // A seeded scatter, the same for a given robot and tick.
      const a = Math.sin(tick * 12.9898 + d.id * 78.233) * 43758.5453;
      const b = Math.sin(tick * 39.346 + d.id * 11.135) * 24634.6345;
      this.host.fire(d.owner, d, [(a - Math.floor(a)) * 2 - 1, (b - Math.floor(b)) * 2 - 1], input, tick);
    }
    const owner = this.host.sim.players.get(d.owner);
    if (!owner) return;
    // Out of radio range or a flat battery: it sits down where it is.
    if (droneLinkLost(d.kind, Math.hypot(d.x - p.x, d.y - p.y, d.z - p.z)) || d.battery >= DRONE_SPECS[d.kind].battery) {
      unset(owner, 'pilot');
      this.sitDown(d, tick);
    }
  }

  /** A robot dog let go: it stops and folds its legs down where it stands. */
  private sitDown(d: Drone, tick: number): void {
    d.vx = d.vz = 0;
    this.setState(d, DroneState.Landing, tick);
  }

  /** A robot dog walked into the sea: lost. */
  private drown(d: Drone): void {
    const p = this.host.sim.players.get(d.owner);
    if (p?.pilot === d.id) unset(p, 'pilot');
    this.drop(d);
  }

  /** Takes a drone out of the room, and a robot's character out of the physics world. */
  private drop(d: Drone): void {
    const i = this.list.indexOf(d);
    if (i >= 0) this.list.splice(i, 1);
    this.trail.delete(d.id);
    this.nextShot.delete(d.id);
    if (d.kind === DroneKind.Robot) this.host.sim.physics.removeCharacter(robotCharacter(d.id));
  }

  /** Vehicles running into a robot dog hurt it (a tank or a car at speed wrecks it). They drive on through. */
  private rammed(d: Drone, tick: number): void {
    for (const v of this.host.sim.vehicles.values()) {
      if (isAircraft(v) || Math.abs(v.speed) < ROBOT_RAM_SPEED) continue;
      if (Math.abs(v.y - d.y) > 2) continue;
      // Into the car's own frame: within its footprint and the robot's reach.
      const dx = d.x - v.x;
      const dz = d.z - v.z;
      const s = Math.sin(v.yaw);
      const c = Math.cos(v.yaw);
      const across = c * dx - s * dz;
      const along = -(s * dx + c * dz);
      const shape = isBoat(v) ? boatSpec(v) : landShape(v);
      if (Math.abs(across) > shape.halfWidth + ROBOT_RAM_REACH || Math.abs(along) > shape.halfLength + ROBOT_RAM_REACH) continue;
      this.damage(d.id, Math.abs(v.speed) * ROBOT_RAM_DAMAGE, tick, v.driver ?? 0);
      if (!this.list.includes(d) || d.state === DroneState.Wrecked) return;
    }
  }

  /** Stops a drone short of whatever it flew into this tick. A bomb drone that hits hard goes off. */
  private collide(d: Drone, was: { x: number; y: number; z: number }, tick: number): boolean {
    const dx = d.x - was.x;
    const dy = d.y - was.y;
    const dz = d.z - was.z;
    const length = Math.hypot(dx, dy, dz);
    if (length < 1e-6) return false;
    const ux = dx / length;
    const uy = dy / length;
    const uz = dz / length;
    const hit = this.host.sim.physics.raycast(was.x, was.y, was.z, ux, uy, uz, length + DRONE_CLEARANCE, undefined, true);
    const speed = Math.hypot(d.vx, d.vy, d.vz);
    // Someone in the way (flying or falling, not just letting itself down): a person stands in for a wall.
    const person = d.state === DroneState.Flying || d.state === DroneState.Falling ? this.personAlong(d, was, ux, uy, uz, Math.min(hit ? hit.t : Infinity, length + DRONE_CLEARANCE), tick) : null;
    if (!hit && !person) return false;
    const at = person ? person.t : hit!.t;
    const armed = d.kind === DroneKind.Bomb && d.state === DroneState.Flying;
    if (armed && (speed > DRONE_IMPACT_FUSE || (person && speed > DRONE_PERSON_FUSE))) {
      const t = Math.max(0, at - 0.1);
      d.x = was.x + ux * t;
      d.y = was.y + uy * t;
      d.z = was.z + uz * t;
      this.explode(d, tick, d.owner);
      return true;
    }
    const t = Math.max(0, at - DRONE_CLEARANCE);
    d.x = was.x + ux * t;
    d.y = was.y + uy * t;
    d.z = was.z + uz * t;
    // A hard knock hurts whoever it flew into, dents a car a little, and costs the drone some of its health; it bounces off.
    const struck = speed > DRONE_BUMP_SPEED;
    if (struck && person) this.host.hurt(person.id, Math.min(DRONE_BUMP_MAX, speed * DRONE_BUMP_PER_MS), tick, d.owner);
    if (struck && !person && hit?.vehicle) this.host.damageVehicle(hit.vehicle, speed * 0.5, tick, d.owner);
    const bounce = struck && d.state === DroneState.Flying ? -0.25 : 0;
    d.vx *= bounce;
    d.vy *= bounce;
    d.vz *= bounce;
    snapDrone(d);
    if (d.state === DroneState.Flying && (person ? struck : speed > DRONE_CRASH_SPEED)) this.damage(d.id, speed * DRONE_CRASH_DAMAGE, tick, 0);
    return true;
  }

  /** The first person (player, pedestrian, officer, infected, dog) the drone's path this tick meets within `max`. */
  private personAlong(d: Drone, was: { x: number; y: number; z: number }, ux: number, uy: number, uz: number, max: number, tick: number): { id: number; t: number } | null {
    const radius = DRONE_SPECS[d.kind].radius + DRONE_PERSON_RADIUS;
    let best: { id: number; t: number } | null = null;
    for (const p of this.host.people()) {
      // Not its own pilot while they fly it (the body stands still, and the feed can't see it), nor as it leaves the hands.
      if (p.id === d.owner && (d.state === DroneState.Flying || tick - d.tick < DRONE_OWNER_GRACE)) continue;
      const top = p.y + (p.stance === 2 ? 0.4 : p.stance === 1 ? 1.2 : 1.8);
      // Already touching them (launched beside someone, or they walked into it): free to fly away, only not further in.
      const inside = was.y >= p.y - 0.1 && was.y <= top + 0.1 && Math.hypot(was.x - p.x, was.z - p.z) <= radius;
      if (inside && ux * (p.x - was.x) + uz * (p.z - was.z) <= 0) continue;
      // Step along the path in small pieces (it moves at most a metre or so a tick): the first piece inside the body.
      const steps = Math.max(1, Math.ceil(max / 0.1));
      for (let k = 0; k <= steps; k++) {
        const t = (max * k) / steps;
        if (best && t >= best.t) break;
        const x = was.x + ux * t;
        const y = was.y + uy * t;
        const z = was.z + uz * t;
        if (y < p.y - 0.1 || y > top + 0.1) continue;
        if (Math.hypot(x - p.x, z - p.z) > radius) continue;
        best = { id: p.id, t };
        break;
      }
    }
    return best;
  }

  /** The ground under a drone (a down ray), or the sea at 0. */
  private groundUnder(d: Drone): number {
    const hit = this.host.sim.physics.raycast(d.x, d.y, d.z, 0, -1, 0, Math.max(0, d.y) + 50, undefined, true);
    return hit ? d.y - hit.t : 0;
  }

  /** One tick for every drone nobody is steering, and the pilots' links. */
  step(tick: number): void {
    this.downed.length = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const d = this.list[i]!;
      const owner = this.host.sim.players.get(d.owner);
      if (d.kind === DroneKind.Robot) {
        if (this.stepRobotDog(d, owner, tick)) continue;
        this.remember(d, tick);
        continue;
      }
      if (d.state === DroneState.Flying) {
        // The link drops if the pilot is gone, killed, knocked down, or isn't flying it any more.
        if (!owner || isDead(owner) || owner.down || owner.pilot !== d.id) {
          if (owner?.pilot === d.id) unset(owner, 'pilot');
          this.setState(d, d.kind === DroneKind.Bomb ? DroneState.Falling : DroneState.Landing, tick);
        }
      } else if (d.state === DroneState.Landing || d.state === DroneState.Falling) {
        const was = { x: d.x, y: d.y, z: d.z };
        stepLooseDrone(d, TICK_DT);
        const ground = this.groundUnder(d);
        const hitWall = this.collide(d, was, tick);
        if (!this.list.includes(d)) continue;
        if (d.y <= ground + DRONE_CLEARANCE + 0.05 || (hitWall && d.vy <= 0)) {
          if (d.state === DroneState.Falling) {
            if (d.kind === DroneKind.Bomb) {
              this.explode(d, tick, 0);
              continue;
            }
            d.y = Math.max(ground + 0.1, Math.min(d.y, ground + 0.6));
            d.vx = d.vy = d.vz = 0;
            this.setState(d, DroneState.Wrecked, tick);
          } else if (ground <= 0.01 && !this.solidUnder(d)) {
            // Let down onto the bay: it's lost in the water.
            this.list.splice(i, 1);
            this.trail.delete(d.id);
            continue;
          } else {
            d.y = ground + 0.12;
            d.vx = d.vy = d.vz = 0;
            this.setState(d, DroneState.Landed, tick);
          }
        }
        snapDrone(d);
      } else if (d.state === DroneState.Landed) {
        // Its owner walks up to it on foot and picks it up (the battery is charged again for next time).
        if (owner && !isDead(owner) && !owner.vehicle && !owner.pilot && Math.hypot(owner.x - d.x, owner.z - d.z) < DRONE_PICKUP_REACH && Math.abs(owner.y - d.y) < 1.5) {
          this.list.splice(i, 1);
          this.trail.delete(d.id);
          continue;
        }
        if (!owner || tick - d.tick > DRONE_LANDED_TICKS) {
          this.list.splice(i, 1);
          this.trail.delete(d.id);
          continue;
        }
      } else if (d.state === DroneState.Wrecked && tick - d.tick > DRONE_WRECK_TICKS) {
        this.list.splice(i, 1);
        this.trail.delete(d.id);
        continue;
      }
      this.remember(d, tick);
    }
  }

  /** One tick of a robot dog nobody is walking, and its pilot's link. Returns true if it's gone. */
  private stepRobotDog(d: Drone, owner: ReturnType<Simulation['players']['get']>, tick: number): boolean {
    if (d.state === DroneState.Flying) {
      if (!owner || isDead(owner) || owner.down || owner.pilot !== d.id) {
        if (owner?.pilot === d.id) unset(owner, 'pilot');
        this.sitDown(d, tick);
      }
    } else if (d.state === DroneState.Landing) {
      if (tick - d.tick >= ROBOT_SIT_TICKS) this.setState(d, DroneState.Landed, tick);
    } else if (d.state === DroneState.Landed) {
      // Its owner walks up to it on foot and picks it up (its battery charged and its box filled again for next time).
      if (owner && !isDead(owner) && !owner.vehicle && !owner.pilot && tick - d.tick > ROBOT_SIT_TICKS && Math.hypot(owner.x - d.x, owner.z - d.z) < DRONE_PICKUP_REACH && Math.abs(owner.y - d.y) < 1.5) {
        this.drop(d);
        return true;
      }
      if (!owner || tick - d.tick > DRONE_LANDED_TICKS) {
        this.drop(d);
        return true;
      }
    } else if (d.state === DroneState.Wrecked) {
      if (tick - d.tick > ROBOT_WRECK_TICKS) {
        this.drop(d);
        return true;
      }
      return false;
    }
    this.rammed(d, tick);
    return !this.list.includes(d);
  }

  /** Whether a down ray from the drone meets something solid (a pier or a deck at sea level) rather than the water. */
  private solidUnder(d: Drone): boolean {
    return this.host.sim.physics.raycast(d.x, d.y + 0.2, d.z, 0, -1, 0, 0.6, undefined, true) !== null;
  }

  private remember(d: Drone, tick: number): void {
    let t = this.trail.get(d.id);
    if (!t) this.trail.set(d.id, (t = []));
    t.push({ tick, x: d.x, y: d.y, z: d.z });
    if (t.length > HISTORY) t.shift();
  }

  private setState(d: Drone, state: DroneState, tick: number): void {
    d.state = state;
    d.tick = tick;
  }

  /** The nearest drone a round along a unit ray meets within `max`, where the shooter saw it at `view`. */
  trace(ray: { ox: number; oy: number; oz: number; dx: number; dy: number; dz: number }, max: number, view: number, skip = 0): { id: number; t: number } | null {
    let best: { id: number; t: number } | null = null;
    for (const d of this.list) {
      if (d.state === DroneState.Wrecked || d.id === skip) continue;
      const trail = this.trail.get(d.id);
      const at = trail?.find((s) => s.tick === view) ?? (trail && trail.length && view < trail[0]!.tick ? trail[0]! : d);
      // A robot dog's ball sits round its body and turret (lower while it sits).
      const robot = d.kind === DroneKind.Robot;
      const lift = robot ? (d.state === DroneState.Flying ? ROBOT_HIT_Y : ROBOT_HIT_Y * 0.6) : 0.05;
      const t = droneRayT(at.x, at.y + lift, at.z, robot ? ROBOT_HIT_RADIUS : DRONE_SPECS[d.kind].radius, ray.ox, ray.oy, ray.oz, ray.dx, ray.dy, ray.dz, best ? best.t : max);
      if (t !== null) best = { id: d.id, t };
    }
    return best;
  }

  /** A round (or any damage) into a drone: a camera drone shot to nothing falls; a bomb drone's charge goes off. */
  damage(id: number, amount: number, tick: number, attacker: number): void {
    const d = this.list.find((o) => o.id === id);
    if (!d || d.state === DroneState.Wrecked) return;
    d.health = Math.max(0, d.health - amount);
    if (d.health > 0) return;
    this.downed.push({ id: d.id, by: attacker });
    if (d.kind === DroneKind.Bomb) return this.explode(d, tick, attacker);
    if (d.kind === DroneKind.Robot) {
      // Shot to pieces: it goes down where it stands, smoking, and its pilot's feed is gone.
      const pilot = this.host.sim.players.get(d.owner);
      if (pilot?.pilot === d.id) unset(pilot, 'pilot');
      d.vx = d.vz = 0;
      return this.setState(d, DroneState.Wrecked, tick);
    }
    if (d.state === DroneState.Landed) return this.setState(d, DroneState.Wrecked, tick);
    if (d.state === DroneState.Falling) return;
    const p = this.host.sim.players.get(d.owner);
    if (p?.pilot === d.id) unset(p, 'pilot');
    // A kick from the hit, and down it goes.
    d.vy = Math.max(d.vy, 1.5);
    this.setState(d, DroneState.Falling, tick);
  }

  /** A blast nearby: every drone in its reach is destroyed (a bomb drone's charge goes off with it). */
  caughtIn(x: number, y: number, z: number, tick: number, attacker: number): void {
    for (const d of [...this.list]) {
      if (d.state === DroneState.Wrecked) continue;
      const far = Math.hypot(d.x - x, d.y - y, d.z - z);
      if (far > DRONE_BLAST_REACH) continue;
      // A robot dog is armoured: only a close blast wrecks it outright.
      const amount = d.kind === DroneKind.Robot ? (far <= ROBOT_BLAST_KILL ? 1000 : ROBOT_BLAST_DAMAGE * (1 - (far - ROBOT_BLAST_KILL) / (DRONE_BLAST_REACH - ROBOT_BLAST_KILL))) : 1000;
      this.damage(d.id, amount, tick, attacker);
    }
  }

  /** A bomb drone's charge: the drone is gone and its blast goes off where it is. */
  private explode(d: Drone, tick: number, attacker: number): void {
    const i = this.list.indexOf(d);
    if (i < 0) return;
    this.list.splice(i, 1);
    this.trail.delete(d.id);
    const p = this.host.sim.players.get(d.owner);
    if (p?.pilot === d.id) unset(p, 'pilot');
    this.host.blast(d.x, d.y, d.z, tick, attacker || d.owner);
  }

  /** A player left the room: their drones go with them. */
  removeOwner(owner: number): void {
    for (const d of this.list.filter((o) => o.owner === owner)) this.drop(d);
  }

}
