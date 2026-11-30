import { Buttons, stepPlayer, type PlayerState } from './movement';
import { KNOCKBACK_DECEL } from './combat';
import type { InputCommand } from './input';
import { Destruction } from './destruction';
import { PhysicsWorld } from './physics';
import { stepFuel } from './fuel';
import { CHEETAH, createVehicle, exitPoint, stepVehicle, vehicleActive, type BumpHandler, type CrashHandler, type ImpactHandler, type VehicleHooks, type VehicleState } from './vehicle';
import type { BlockLayout } from './world/block';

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
  /** What every driving step may touch: breakable walls, crash reports and the other cars. */
  private hooks: VehicleHooks = {
    impact: (v, hit, incoming) => this.impact(v, hit, incoming),
    crash: (v, incoming) => this.onCrash?.(v, incoming),
    vehicle: (id) => this.vehicles.get(id),
    bump: (v, other, closing) => this.onBump?.(v, other, closing),
  };

  constructor(readonly layout: BlockLayout) {
    this.physics = new PhysicsWorld(layout);
    this.destruction = new Destruction(layout);
    for (const chunk of this.destruction.chunks) this.physics.addChunk(chunk);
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
    this.layout.vehicles.forEach((pose, i) => this.setVehicle(createVehicle(i + 1, pose.x, pose.z, pose.yaw)));
  }

  /** Adds or overwrites a vehicle (spawn, or a snapshot on the client). */
  setVehicle(v: VehicleState): void {
    const existing = this.vehicles.get(v.id);
    if (existing) Object.assign(existing, v);
    else {
      this.vehicles.set(v.id, { ...v });
      this.physics.addBox(v.id, CHEETAH, v.x, v.z, v.yaw);
    }
    this.physics.placeBox(v.id, v.x, v.z, v.yaw);
  }

  /** Removes a vehicle (traffic leaving the map, a cleared wreck). Its driver, if any, is put out first. */
  /** Server only: one driving step for a car an AI controls (police cruisers), with the same physics and contacts as a player's. */
  driveAI(v: VehicleState, input: { throttle: number; steer: number; handbrake?: boolean }, dt: number): void {
    stepVehicle(v, { throttle: input.throttle, steer: input.steer, handbrake: !!input.handbrake }, dt, this.physics, this.hooks);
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
    if (existing) Object.assign(existing, state);
    else {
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
    this.players.delete(id);
    this.physics.removeCharacter(id);
  }

  /** Applies one input for one player: getting in or out, then walking or driving. */
  applyInput(id: number, input: InputCommand, dt: number): void {
    const p = this.players.get(id);
    if (!p) return;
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
    if (input.buttons & Buttons.Use) this.toggleVehicle(id, p);
    const v = p.vehicle ? this.vehicles.get(p.vehicle) : undefined;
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
    const next = stepPlayer(p, input, dt);
    const resolved = this.physics.moveCharacter(id, next.x - p.x, next.z - p.z);
    // Velocity follows what actually happened, so walking into a wall doesn't build speed.
    p.vx = (resolved.x - p.x) / dt;
    p.vz = (resolved.z - p.z) / dt;
    p.x = resolved.x;
    p.y = resolved.y;
    p.z = resolved.z;
    p.yaw = next.yaw;
  }

  /** Coasts empty vehicles (a car abandoned at speed rolls to a stop). */
  stepUnoccupied(dt: number): void {
    for (const v of this.vehicles.values()) {
      if (v.driver === 0 && !v.wrecked && !v.ai && vehicleActive(v)) stepVehicle(v, IDLE, dt, this.physics, this.hooks);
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
        const out = exitPoint(v);
        p.x = out.x;
        p.z = out.z;
        p.y = 0;
        p.vx = p.vz = 0;
      }
      this.physics.setCharacterEnabled(id, true);
      this.physics.placeCharacter(id, p.x, p.y, p.z);
      return;
    }
    let best: VehicleState | null = null;
    let bestDistance: number = CHEETAH.boardRange + CHEETAH.halfLength;
    for (const v of this.vehicles.values()) {
      if (v.driver !== 0 || v.wrecked) continue;
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (d < bestDistance) {
        best = v;
        bestDistance = d;
      }
    }
    if (!best) return;
    best.driver = id;
    best.ai = false;
    p.vehicle = best.id;
    this.physics.setCharacterEnabled(id, false);
  }

  dispose(): void {
    this.physics.dispose();
  }
}
