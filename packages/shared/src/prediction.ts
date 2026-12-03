import { unset } from './shape';
import type { InputCommand } from './input';
import { TICK_DT } from './constants';
import type { SimPlayer, Simulation } from './sim';
import type { VehicleState } from './vehicle';
import type { BridgeState } from './bridge';
import { DRONE_SPECS, DroneKind, DroneState, stepDrone, type Drone } from './drones';
import { robotCharacter, stepRobot } from './robot';

/**
 * Client-side prediction for the local player (and the car they drive).
 * Inputs run through a local copy of the shared Simulation immediately and are
 * kept until the server acknowledges them. On each snapshot the local state is
 * reset to the server's and the unacknowledged inputs are replayed; any visible
 * difference is blended away over a short time instead of snapping.
 */
export class Predictor {
  private pending: InputCommand[] = [];
  private errorX = 0;
  private errorZ = 0;
  private errorYaw = 0;
  /** The drone this player is flying (drones.ts), predicted from their inputs like their body; null when not flying. */
  drone: Drone | null = null;

  constructor(private readonly sim: Simulation, readonly localId: number, private readonly correctionHalfLife = 0.06) {}

  get state(): SimPlayer | undefined {
    return this.sim.players.get(this.localId);
  }

  get vehicle(): VehicleState | undefined {
    const id = this.state?.vehicle;
    return id ? this.sim.vehicles.get(id) : undefined;
  }

  get pendingCount(): number {
    return this.pending.length;
  }

  /** Where to draw the local player (or their car): prediction plus the decaying correction. */
  get visual(): { x: number; z: number; yaw: number } {
    const s = this.state;
    if (!s) return { x: 0, z: 0, yaw: 0 };
    return { x: s.x + this.errorX, z: s.z + this.errorZ, yaw: s.yaw + this.errorYaw };
  }

  apply(input: InputCommand): void {
    if (!this.state) return;
    this.pending.push(input);
    this.step(input);
  }

  /** One predicted tick: the bridges' leaves move on with it (one input a tick, as the server applies them). */
  private step(input: InputCommand): void {
    this.sim.setBridgeTick(this.sim.bridgeTick + 1);
    this.sim.applyInput(this.localId, input, TICK_DT);
    const p = this.state;
    if (!this.drone || p?.pilot !== this.drone.id) return;
    // A robot dog walks the same collision the server's does; a quadcopter flies.
    if (this.drone.kind === DroneKind.Robot) stepRobot(this.drone, input, TICK_DT, this.sim.physics, DRONE_SPECS[DroneKind.Robot]);
    else stepDrone(this.drone, input, TICK_DT);
  }

  /** Resets to the server's state (and, given, the bridges' at the snapshot's tick), then replays what it hasn't applied. */
  reconcile(self: SimPlayer, vehicles: readonly VehicleState[], ack: number, bridges?: { states: readonly BridgeState[]; tick: number }, drones?: readonly Drone[]): void {
    // Flying a drone: the body holds still and the replay steps the drone from the server's state.
    const flying = drones?.find((d) => d.owner === this.localId && d.state === DroneState.Flying);
    // A robot we were walking and no longer are: its character leaves our copy of the world.
    if (this.drone?.kind === DroneKind.Robot && this.drone.id !== flying?.id) this.sim.physics.removeCharacter(robotCharacter(this.drone.id));
    this.drone = flying ? { ...flying } : null;
    if (flying) self.pilot = flying.id;
    const hadState = !!this.state;
    const before = this.visual;
    const wasDriving = this.state?.vehicle ?? 0;
    for (const v of vehicles) {
      this.sim.setVehicle(v);
      // The wire leaves untouched panels and whole tyres out: a repaired car must lose what it had.
      const mine = this.sim.vehicles.get(v.id)!;
      if (v.dents === undefined) unset(mine, 'dents');
      if (v.flats === undefined) unset(mine, 'flats');
      if (!v.crushed) unset(mine, 'crushed');
      if (!v.crush) unset(mine, 'crush');
    }
    this.sim.setPlayer(this.localId, self);
    // seq wraps at 2^32; compare with a signed difference.
    this.pending = this.pending.filter((cmd) => ((cmd.seq - ack) | 0) > 0);
    if (bridges) this.sim.setBridges(bridges.states, bridges.tick);
    for (const cmd of this.pending) this.step(cmd);
    const now = this.state!;
    if (!hadState) return;
    this.errorX = before.x - now.x;
    this.errorZ = before.z - now.z;
    this.errorYaw = wrapAngle(before.yaw - now.yaw);
    // A big error (teleport, getting in or out) snaps instead of sliding across the map.
    if (Math.hypot(this.errorX, this.errorZ) > 4 || now.vehicle !== wasDriving) this.errorX = this.errorZ = this.errorYaw = 0;
  }

  /** Call once per rendered frame. */
  decay(frameDt: number): void {
    const keep = Math.pow(0.5, frameDt / this.correctionHalfLife);
    this.errorX *= keep;
    this.errorZ *= keep;
    this.errorYaw *= keep;
  }
}

function wrapAngle(a: number): number {
  return Math.atan2(Math.sin(a), Math.cos(a));
}
