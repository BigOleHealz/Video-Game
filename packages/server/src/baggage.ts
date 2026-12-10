import { AIRPORT_BAGGAGE_TRUCKS, BAGGAGE_LOAD, shakeLoad, TICK_DT, type BaggageLoad, type Simulation } from '@game/shared';

/** Parked back at its stand (within this of it, stopped and empty of a driver), a truck is loaded up after this long. */
export const RELOAD_RANGE = 3;
export const RELOAD_TICKS = Math.round(5 / TICK_DT);

/**
 * The airport baggage trucks' loads (shared baggage-truck.ts): each tick a truck's motion shakes its suitcases, and the
 * ones that come loose leave its `bags` count (the snapshot carries it; the client throws them off as debris). A truck
 * left at its stand is loaded again; a respawned one comes loaded. Two trucks a room: a few multiplies a tick.
 */
export class BaggageLoads {
  private readonly loads = new Map<number, BaggageLoad & { parked: number }>();

  constructor(private readonly sim: Simulation, private readonly ids: readonly number[] = AIRPORT_BAGGAGE_TRUCKS.map((t) => t.id)) {}

  step(): void {
    for (const id of this.ids) {
      const v = this.sim.vehicles.get(id);
      if (!v) continue;
      let load = this.loads.get(id);
      if (!load) {
        load = { shake: 0, speed: v.speed, lateral: v.lateral, parked: 0 };
        this.loads.set(id, load);
      }
      const lost = shakeLoad(load, v, TICK_DT);
      if (lost) v.bags = Math.max(0, (v.bags ?? 0) - lost);
      const home = this.sim.spawns.get(id);
      const parked = !!home && !v.driver && !v.wrecked && Math.abs(v.speed) < 0.3 && Math.hypot(v.x - home.x, v.z - home.z) < RELOAD_RANGE;
      load.parked = parked && (v.bags ?? 0) < BAGGAGE_LOAD ? load.parked + 1 : 0;
      if (load.parked >= RELOAD_TICKS) {
        v.bags = BAGGAGE_LOAD;
        load.parked = 0;
        load.shake = 0;
      }
    }
  }

  dispose(): void {
    this.loads.clear();
  }
}
