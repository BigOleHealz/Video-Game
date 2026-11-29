import { Buttons, stepPlayer, type PlayerState } from './movement';
import type { InputCommand } from './input';
import { PhysicsWorld } from './physics';
import { CHEETAH, createVehicle, exitPoint, stepVehicle, type VehicleState } from './vehicle';
import type { BlockLayout } from './world/block';

export interface SimPlayer extends PlayerState {
  /** Vehicle id being driven, 0 on foot. */
  vehicle: number;
}

/**
 * The shared gameplay simulation: players on foot or driving, vehicles, and
 * collision. The server runs it authoritatively; the client runs a copy to
 * predict its own player (and the car it drives).
 */
export class Simulation {
  readonly physics: PhysicsWorld;
  readonly players = new Map<number, SimPlayer>();
  readonly vehicles = new Map<number, VehicleState>();

  constructor(readonly layout: BlockLayout) {
    this.physics = new PhysicsWorld(layout);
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
    if (input.buttons & Buttons.Use) this.toggleVehicle(id, p);
    const v = p.vehicle ? this.vehicles.get(p.vehicle) : undefined;
    if (v && v.driver === id) {
      stepVehicle(v, -input.moveZ, input.moveX, dt, this.physics);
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
      if (v.driver === 0 && (v.speed !== 0 || v.lateral !== 0)) stepVehicle(v, 0, 0, dt, this.physics);
    }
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
      if (v.driver !== 0) continue;
      const d = Math.hypot(v.x - p.x, v.z - p.z);
      if (d < bestDistance) {
        best = v;
        bestDistance = d;
      }
    }
    if (!best) return;
    best.driver = id;
    p.vehicle = best.id;
    this.physics.setCharacterEnabled(id, false);
  }

  dispose(): void {
    this.physics.dispose();
  }
}
