import {
  boatSpec,
  CHANNEL_WRECK_TICKS,
  CRUISE_CHANNEL_X,
  destroyerFloor,
  sinkPose,
  SHIP_SINK_TICKS,
  VEHICLE_HEALTH,
  WRECK_REST_TICKS,
  type Simulation,
  type VehicleState,
} from '@game/shared';

/** A ship going down or lying on the bottom: when her health ran out, and the seabed under her then. */
interface Sinking {
  at: number;
  floor: number;
}

/**
 * The destroyer's sinking and wreck (docs/PLAN.md, "Damage and sinking"; the poses in shared/warship-damage.ts). Her
 * health gone, she's wrecked: everyone aboard goes into the water, she settles, rolls and slides under over 75 s, lies
 * on the seabed for 10 minutes (2 in the cruise channel), and then a fresh ship comes back to her anchorage. Owned by
 * the room's Combat, which tells it when a ship's health runs out; it holds nothing a room doesn't dispose with it.
 */
export class WarshipWrecks {
  private readonly sinking = new Map<number, Sinking>();

  constructor(private readonly sim: Simulation) {}

  /** Whether ship `id` is going down or lying on the bottom. */
  has(id: number): boolean {
    return this.sinking.has(id);
  }

  /** Ticks since ship `id`'s health ran out, or undefined if she's afloat. */
  age(id: number, tick: number): number | undefined {
    const s = this.sinking.get(id);
    return s ? tick - s.at : undefined;
  }

  /** Her health is gone: she stops, everyone aboard goes over the side, and she starts down. */
  sink(v: VehicleState, tick: number): void {
    if (this.sinking.has(v.id)) return;
    const spec = boatSpec(v);
    this.sinking.set(v.id, { at: tick, floor: destroyerFloor(this.sim.physics.lands, v.x, v.z, v.yaw, spec.halfWidth, spec.halfLength) });
    const aboard = [...(v.driver ? [v.driver] : []), ...this.sim.passengers(v.id)];
    for (const id of aboard) this.sim.exitVehicle(id);
    v.wrecked = true;
    v.health = 0;
    v.driver = 0;
    v.speed = v.lateral = v.spin = v.steer = v.pitchRate = v.rollRate = 0;
  }

  /** Each tick: ships going down move to their pose; a wreck that has lain long enough gives way to a fresh ship. */
  step(tick: number): void {
    for (const [id, s] of this.sinking) {
      const v = this.sim.vehicles.get(id);
      if (!v) {
        this.sinking.delete(id);
        continue;
      }
      const age = tick - s.at;
      const channel = v.x > CRUISE_CHANNEL_X[0] && v.x < CRUISE_CHANNEL_X[1];
      if (age >= (channel ? Math.max(CHANNEL_WRECK_TICKS, SHIP_SINK_TICKS) : WRECK_REST_TICKS)) {
        this.sinking.delete(id);
        const fresh = this.sim.respawnVehicle(id);
        if (fresh) this.sim.replaceVehicle({ ...fresh, health: VEHICLE_HEALTH, wrecked: false });
        continue;
      }
      if (age > SHIP_SINK_TICKS + 1) continue;
      const pose = sinkPose(age, v.dents, s.floor);
      v.y = pose.y;
      v.pitch = pose.pitch;
      v.roll = pose.roll;
      // Her hull and deck go down with her and stay solid on the bottom (the sub, divers and shots meet the wreck).
      this.sim.poseWreck(v);
    }
  }
}
