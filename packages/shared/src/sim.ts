import { Buttons, MoveMode, stepPlayer, type PlayerState } from './movement';
import { boatActive, boatExitPoint, boatSpec, createBoat, hullDistance, isBoat, stepBoat } from './boat';
import { breathe, inWater, isSwimming, resetSwim, startSwimming, stepClimb, stepSwim, stepVault, tryVault, type Hull, type SwimWorld } from './swim';
import { nearestShore, onLandOrWall } from './water';
import { onLand } from './world/block';
import { snapPlayerToWire } from './net/codec';
import { KNOCKBACK_DECEL } from './combat';
import type { InputCommand } from './input';
import { Destruction } from './destruction';
import { PhysicsWorld } from './physics';
import { stepFuel } from './fuel';
import { dismountRide, isRiding, mountRide, resetRide, rideInReach, stepRide, type Ride, type RideEvent } from './ride';
import { skateParkFloor } from './leisure/skate-park';
import { CHEETAH, createVehicle, exitPoint, stepVehicle, vehicleActive, type BumpHandler, type CrashHandler, type ImpactHandler, type VehicleHooks, type VehicleState } from './vehicle';
import type { BlockLayout, Pose } from './world/block';

/** Boats take ids from here (cars count up from 1, traffic from 100). */
export const BOAT_ID_BASE = 50;

/** Impact speed (m/s, into the wall) that breaks a wall panel. A parked-speed nudge doesn't. */
export const BREAK_SPEED = 6;

const IDLE = { throttle: 0, steer: 0 } as const;

export interface SimPlayer extends PlayerState {
  /** Vehicle id being driven, 0 on foot. */
  vehicle: number;
  /** 0 while dead (the server owns damage and respawn). Missing means full health. */
  health?: number;
  /** Knocked down (server-owned, in the snapshot): alive but can't move, drive or fire until they get up. */
  down?: boolean;
}

export const isDead = (p: SimPlayer): boolean => p.health !== undefined && p.health <= 0;
export const isDown = (p: SimPlayer): boolean => p.down === true && !isDead(p);

/**
 * The shared gameplay simulation: players on foot or driving, vehicles, and
 * collision. The server runs it authoritatively; the client runs a copy to
 * predict its own player (and the car it drives).
 */
export class Simulation {
  readonly physics: PhysicsWorld;
  readonly players = new Map<number, SimPlayer>();
  readonly vehicles = new Map<number, VehicleState>();
  readonly destruction: Destruction;
  /** Server only: vehicle crash impacts, for damage. The client's prediction leaves it unset. */
  onCrash?: CrashHandler;
  /** Server only: one car hitting another (traffic lets go of a car that's knocked hard). */
  onBump?: BumpHandler;
  /** Skateboards and bicycles, by id. The server owns them; the client mirrors them to predict getting on. */
  readonly rides = new Map<number, Ride>();
  /** Server only: a rider's landings, grinds and bails, for the skate park's scoring and knockdowns. */
  onRide?: (id: number, event: RideEvent) => void;
  /** What every driving step may touch: breakable walls, crash reports and the other cars. */
  private hooks: VehicleHooks = {
    impact: (v, hit, incoming) => this.impact(v, hit, incoming),
    crash: (v, incoming) => this.onCrash?.(v, incoming),
    vehicle: (id) => this.vehicles.get(id),
    bump: (v, other, closing) => this.onBump?.(v, other, closing),
  };

  /** Where each spawned vehicle belongs (wrecks go back there), and what it is. */
  readonly spawns = new Map<number, Pose & { model?: number }>();
  /** What a swimmer meets: the seawalls (through physics) and the hulls of boats afloat. */
  private water: SwimWorld = {
    physics: undefined as unknown as PhysicsWorld,
    lands: [],
    hulls: () => this.hulls(),
  };

  constructor(readonly layout: BlockLayout) {
    this.physics = new PhysicsWorld(layout);
    this.destruction = new Destruction(layout);
    for (const chunk of this.destruction.chunks) this.physics.addChunk(chunk);
    this.water = { physics: this.physics, lands: layout.lands, hulls: () => this.hulls() };
  }

  private *hulls(): Iterable<Hull> {
    for (const v of this.vehicles.values()) {
      if (!isBoat(v) || v.wrecked) continue;
      const s = boatSpec(v);
      yield { x: v.x, z: v.z, yaw: v.yaw, halfWidth: s.halfWidth, halfLength: s.halfLength, keel: s.keel };
    }
  }

  /** A car hitting a wall fast enough breaks the panels around the impact (and whatever they held up). */
  private impact: ImpactHandler = (v, hit, incoming) => {
    if (incoming < BREAK_SPEED) return false;
    const reach = CHEETAH.halfLength * 0.9;
    const radius = 0.8 + incoming * 0.06;
    const near = this.destruction.near(v.x - hit.nx * reach, 0.9, v.z - hit.nz * reach, radius);
    this.breakChunks([hit.chunk, ...near]);
    return true;
  };

  /** Breaks chunks (with collapse) and removes their collision. Returns every chunk that fell. */
  breakChunks(ids: readonly number[]): number[] {
    const fallen = this.destruction.destroy(ids);
    for (const id of fallen) this.physics.removeChunk(id);
    return fallen;
  }

  /** Applies chunk losses the server already resolved. Returns the ones that were still standing here. */
  applyDestroyed(ids: readonly number[]): number[] {
    const fallen = this.destruction.apply(ids);
    for (const id of fallen) this.physics.removeChunk(id);
    return fallen;
  }

  spawnVehicles(): void {
    this.layout.vehicles.forEach((pose, i) => {
      this.spawns.set(i + 1, pose);
      this.setVehicle(createVehicle(i + 1, pose.x, pose.z, pose.yaw));
    });
    (this.layout.boats ?? []).forEach((pose, i) => {
      const id = BOAT_ID_BASE + i;
      const boat = createBoat(id, pose.x, pose.z, pose.yaw);
      this.spawns.set(id, { ...pose, model: boat.model ?? 0 });
      this.setVehicle(boat);
    });
  }

  /** A fresh vehicle at its spawn (a wreck's replacement), or undefined for one that has none (traffic). */
  respawnVehicle(id: number): VehicleState | undefined {
    const at = this.spawns.get(id);
    if (!at) return undefined;
    return at.model ? createBoat(id, at.x, at.z, at.yaw, at.model) : createVehicle(id, at.x, at.z, at.yaw);
  }

  /** Adds or overwrites a vehicle (spawn, or a snapshot on the client). */
  setVehicle(v: VehicleState): void {
    const existing = this.vehicles.get(v.id);
    if (existing) Object.assign(existing, v);
    else {
      this.vehicles.set(v.id, { ...v });
      if (isBoat(v)) {
        const spec = boatSpec(v);
        this.physics.addBox(v.id, spec, v.x, v.z, v.yaw, spec.centre);
      } else this.physics.addBox(v.id, CHEETAH, v.x, v.z, v.yaw);
    }
    this.physics.placeBox(v.id, v.x, v.z, v.yaw);
    // A wrecked boat is sinking: nothing bumps into it.
    if (isBoat(v)) this.physics.setBoxEnabled(v.id, !v.wrecked);
  }

  /** Removes a vehicle (traffic leaving the map, a cleared wreck). Its driver, if any, is put out first. */
  /** Server only: one driving step for a car or boat an AI controls (police cruisers and patrol boats), with the same physics and contacts as a player's. */
  driveAI(v: VehicleState, input: { throttle: number; steer: number; handbrake?: boolean }, dt: number): void {
    if (isBoat(v)) stepBoat(v, { throttle: input.throttle, steer: input.steer }, dt, this.physics, this.hooks);
    else stepVehicle(v, { throttle: input.throttle, steer: input.steer, handbrake: !!input.handbrake }, dt, this.physics, this.hooks);
  }

  removeVehicle(id: number): void {
    const v = this.vehicles.get(id);
    if (!v) return;
    if (v.driver) this.exitVehicle(v.driver);
    this.vehicles.delete(id);
    this.physics.removeBox(id);
  }

  /** Adds or overwrites a player (join, or a snapshot on the client). */
  setPlayer(id: number, state: SimPlayer): void {
    const existing = this.players.get(id);
    if (existing) {
      // An overwrite: swim and ride fields the new state leaves out are gone (a respawn, a snapshot on dry land).
      resetSwim(existing);
      resetRide(existing);
      Object.assign(existing, state);
    } else {
      this.players.set(id, { ...state });
      this.physics.addCharacter(id, state.x, state.y, state.z);
    }
    this.physics.placeCharacter(id, state.x, state.y, state.z);
    this.physics.setCharacterEnabled(id, state.vehicle === 0);
  }

  removePlayer(id: number): void {
    const p = this.players.get(id);
    const v = p?.vehicle ? this.vehicles.get(p.vehicle) : undefined;
    if (v && v.driver === id) v.driver = 0;
    if (p && isRiding(p)) dismountRide(p, this.rides);
    this.players.delete(id);
    this.physics.removeCharacter(id);
  }

  /** Applies one input for one player: getting in or out, then walking or driving. */
  applyInput(id: number, input: InputCommand, dt: number): void {
    const p = this.players.get(id);
    if (!p) return;
    this.step(id, p, input, dt);
    snapPlayerToWire(p);
  }

  private step(id: number, p: SimPlayer, input: InputCommand, dt: number): void {
    // Knocked down or killed on a ride: it's dropped where they fell.
    if (isRiding(p) && (isDead(p) || p.down)) dismountRide(p, this.rides);
    // The dead don't move or drive; both sides know from the health in the snapshot.
    if (isDead(p)) {
      p.vx = 0;
      p.vz = 0;
      return;
    }
    // Knocked down: no control, just the knockback slide (same on the server and in prediction).
    if (p.down) {
      const speed = Math.hypot(p.vx, p.vz);
      if (speed === 0) return;
      const k = Math.max(0, speed - KNOCKBACK_DECEL * dt) / speed;
      if (k === 0) {
        p.vx = p.vz = 0;
        return;
      }
      const resolved = this.physics.moveCharacter(id, p.vx * k * dt, p.vz * k * dt);
      p.vx = (resolved.x - p.x) / dt;
      p.vz = (resolved.z - p.z) / dt;
      if (Math.hypot(p.vx, p.vz) < 0.01) p.vx = p.vz = 0;
      p.x = resolved.x;
      p.y = resolved.y;
      p.z = resolved.z;
      return;
    }
    if (input.buttons & Buttons.Use) {
      if (isRiding(p)) {
        // Off only with the wheels on the ground (not in the air, not on a rail).
        if (!p.airborne && !p.grind) dismountRide(p, this.rides);
      } else {
        const ride = !p.vehicle && !inWater(p) && !p.mode ? rideInReach(this.rides, id, p.x, p.y, p.z) : undefined;
        if (ride) {
          mountRide(id, p, ride);
          this.physics.placeCharacter(id, p.x, p.y, p.z);
        }
        else this.toggleVehicle(id, p);
      }
    }
    if (isRiding(p)) {
      const event = stepRide(id, p, input, { physics: this.physics, rides: this.rides }, dt);
      if (event?.kind === 'bail') dismountRide(p, this.rides);
      if (event) this.onRide?.(id, event);
      return;
    }
    const v = p.vehicle ? this.vehicles.get(p.vehicle) : undefined;
    if (v && v.driver === id && isBoat(v)) {
      stepBoat(v, { throttle: -input.moveZ, steer: input.moveX }, dt, this.physics, this.hooks);
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      p.vx = -Math.sin(v.yaw) * v.speed + Math.cos(v.yaw) * v.lateral;
      p.vz = -Math.cos(v.yaw) * v.speed - Math.sin(v.yaw) * v.lateral;
      p.yaw = v.yaw;
      return;
    }
    if (v && v.driver === id) {
      stepVehicle(v, { throttle: -input.moveZ, steer: input.moveX, handbrake: (input.buttons & Buttons.Handbrake) !== 0 }, dt, this.physics, this.hooks);
      stepFuel(v, -input.moveZ, dt);
      p.x = v.x;
      p.y = v.y;
      p.z = v.z;
      p.vx = -Math.sin(v.yaw) * v.speed;
      p.vz = -Math.cos(v.yaw) * v.speed;
      p.yaw = v.yaw;
      return;
    }
    if (p.mode === MoveMode.Vault) return stepVault(id, p, this.water, dt);
    if (p.mode === MoveMode.Climb) return stepClimb(id, p, this.water, dt);
    if (isSwimming(p)) return stepSwim(id, p, input, this.water, dt);
    if (tryVault(p, input, this.water)) return stepVault(id, p, this.water, dt);
    breathe(p, dt);
    const next = stepPlayer(p, input, dt);
    const resolved = this.physics.moveCharacter(id, next.x - p.x, next.z - p.z);
    // Velocity follows what actually happened, so walking into a wall doesn't build speed.
    p.vx = (resolved.x - p.x) / dt;
    p.vz = (resolved.z - p.z) / dt;
    p.x = resolved.x;
    p.y = resolved.y;
    p.z = resolved.z;
    p.yaw = next.yaw;
    // The skate park's fun boxes have no colliders: walkers stand on its surface.
    const park = skateParkFloor(p.x, p.z);
    if (park !== undefined) {
      p.y = Math.fround(park);
      this.physics.placeCharacter(id, p.x, p.y, p.z);
    }
  }

  /** Coasts empty vehicles (a car abandoned at speed rolls to a stop). */
  stepUnoccupied(dt: number): void {
    for (const v of this.vehicles.values()) {
      if (isBoat(v)) this.physics.setBoxEnabled(v.id, !v.wrecked);
      if (v.driver !== 0 || v.wrecked || v.ai) continue;
      if (isBoat(v)) {
        if (boatActive(v)) stepBoat(v, IDLE, dt, this.physics, this.hooks);
      } else if (vehicleActive(v)) stepVehicle(v, IDLE, dt, this.physics, this.hooks);
    }
  }

  /** Puts a driver out beside their car (the dead can't drive). */
  exitVehicle(id: number): void {
    const p = this.players.get(id);
    if (p?.vehicle) this.toggleVehicle(id, p);
  }

  private toggleVehicle(id: number, p: SimPlayer): void {
    if (p.vehicle) {
      const v = this.vehicles.get(p.vehicle);
      p.vehicle = 0;
      if (v) {
        if (v.driver === id) v.driver = 0;
        if (isBoat(v)) this.leaveBoat(p, v);
        else {
          const out = exitPoint(v);
          p.x = out.x;
          p.z = out.z;
          p.y = 0;
        }
        p.vx = p.vz = 0;
      }
      this.physics.setCharacterEnabled(id, true);
      this.physics.placeCharacter(id, p.x, p.y, p.z);
      return;
    }
    // Halfway over a seawall, there's nothing to get into.
    if (inWater(p) && !isSwimming(p)) return;
    let best: VehicleState | null = null;
    let bestDistance = Infinity;
    for (const v of this.vehicles.values()) {
      if (v.driver !== 0 || v.wrecked) continue;
      // Boats board from the water or from the seawall beside them, within reach of the hull. Cars only from the street.
      const d = isBoat(v) ? hullDistance(v, p.x, p.z) : Math.hypot(v.x - p.x, v.z - p.z) - CHEETAH.halfLength;
      const reach = isBoat(v) ? boatSpec(v).boardRange : CHEETAH.boardRange;
      if (d > reach || (!isBoat(v) && inWater(p))) continue;
      if (d < bestDistance) {
        best = v;
        bestDistance = d;
      }
    }
    if (!best) return;
    best.driver = id;
    best.ai = false;
    p.vehicle = best.id;
    resetSwim(p);
    this.physics.setCharacterEnabled(id, false);
  }

  /** Off a boat: onto the promenade when she's alongside it, otherwise into the water. */
  private leaveBoat(p: SimPlayer, v: VehicleState): void {
    const out = boatExitPoint(v);
    const lands = this.layout.lands;
    if (onLand(this.layout, out.x, out.z, 0) || onLandOrWall(lands, out.x, out.z)) {
      // On (or over) the seawall: step down onto the land behind it, clear of the wall.
      const shore = nearestShore(lands, out.x, out.z, 1.2);
      const inset = shore ? Math.max(0, shore.distance + 0.45) : 0;
      p.x = out.x - (shore?.nx ?? 0) * inset;
      p.z = out.z - (shore?.nz ?? 0) * inset;
      p.y = 0;
      return;
    }
    startSwimming(p, out.x, out.z);
  }

  dispose(): void {
    this.physics.dispose();
  }
}
