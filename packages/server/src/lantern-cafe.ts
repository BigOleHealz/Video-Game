import { CAFE, CAFE_STAFF, KEEPER_RETURN_SECONDS, TICK_DT, type Simulation } from '@game/shared';

const SECOND = Math.round(1 / TICK_DT);

/** What the café needs from the rest of the room. */
export interface CafeHooks {
  /** Puts someone at a fixed post; returns their id. */
  post(x: number, z: number, yaw: number, look: number): number;
  isAlive(id: number): boolean;
}

/**
 * Caffè Lanterna's people (shared/world/lantern-cafe.ts): the barista, the scooper and a customer at the counter. They're
 * posted pedestrians like the market's keepers: they can be shot or run over, and the others take fright; when one is
 * killed, a replacement arrives at the same post after KEEPER_RETURN_SECONDS. None without the café in the layout.
 */
export class LanternCafe {
  private readonly people: { id: number; returnAt: number }[];

  constructor(
    sim: Simulation,
    private hooks: CafeHooks,
  ) {
    const here = sim.layout.buildings.some((b) => b.id === CAFE.id);
    this.people = here ? CAFE_STAFF.map((s) => ({ id: hooks.post(s.x, s.z, s.yaw, s.look), returnAt: 0 })) : [];
  }

  step(tick: number): void {
    this.people.forEach((p, i) => {
      if (p.returnAt === 0) {
        if (!this.hooks.isAlive(p.id)) p.returnAt = tick + KEEPER_RETURN_SECONDS * SECOND;
      } else if (tick >= p.returnAt) {
        const s = CAFE_STAFF[i]!;
        p.id = this.hooks.post(s.x, s.z, s.yaw, s.look);
        p.returnAt = 0;
      }
    });
  }
}
