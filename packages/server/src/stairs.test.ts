import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, initPhysics, STAIR_LANDING, STAIR_LANE, STAIR_GAP, stairRisers, STAIR_RISE, type PlanRect } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const room = () => new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, rebuildAfter: 1e9 });

/** The stairwell in its own terms: (t along the flights from the landing's end, c in from the back wall) to world x, z. */
function frame(landing: PlanRect, hole: PlanRect, inner: PlanRect) {
  const alongX = hole.x0 >= landing.x1 - 1e-6 || hole.x1 <= landing.x0 + 1e-6;
  const dir = alongX ? (hole.x0 >= landing.x1 - 1e-6 ? 1 : -1) : hole.z0 >= landing.z1 - 1e-6 ? 1 : -1;
  const end = alongX ? (dir > 0 ? landing.x0 : landing.x1) : dir > 0 ? landing.z0 : landing.z1;
  const [lo, hi] = alongX ? [landing.z0, landing.z1] : [landing.x0, landing.x1];
  const [ilo] = alongX ? [inner.z0, inner.z1] : [inner.x0, inner.x1];
  const out = Math.abs(lo - ilo) < 0.01 ? 1 : -1;
  const back = out > 0 ? lo : hi;
  const to = (t: number, c: number): [number, number] => {
    const a = end + dir * t;
    const b = back + out * c;
    return alongX ? [a, b] : [b, a];
  };
  return { to, length: STAIR_LANDING + (alongX ? hole.x1 - hole.x0 : hole.z1 - hole.z0) };
}

describe('stairs in the walk-in buildings', () => {
  it('every building with upper floors has a stairwell, and only those', () => {
    const r = room();
    for (const b of r.sim.destruction.buildings) expect(!!b.plan.stairwell, b.id).toBe(b.plan.storeys.floors > 0);
    expect(r.sim.destruction.buildings.filter((b) => b.plan.stairwell).length).toBeGreaterThanOrEqual(4);
  });

  it('no riser is taller than a step, and every flight has an even count', () => {
    for (const h of [3.15, 3.3, 3.9, 4.5]) {
      const n = stairRisers(h);
      expect(n % 2).toBe(0);
      expect(h / n).toBeLessThanOrEqual(STAIR_RISE + 1e-9);
    }
  });

  it('a person walks from the street floor to the top floor of every building with stairs', () => {
    const r = room();
    const phys = r.sim.physics;
    for (const b of r.sim.destruction.buildings) {
      const w = b.plan.stairwell;
      if (!w) continue;
      const { to: at, length } = frame(w.landing, w.hole, b.plan.inner);
      const id = 990_000 + b.index;
      const [sx, sz] = at(STAIR_LANDING / 2, STAIR_LANE / 2);
      // From the first walk-in floor: the street, or a tower's floor over its solid lower storeys.
      phys.addCharacter(id, sx, b.ground, sz);
      let pos = { x: sx, y: b.ground, z: sz };
      const walk = (t: number, c: number) => {
        const [tx, tz] = at(t, c);
        for (let i = 0; i < 400; i++) {
          const dx = tx - pos.x;
          const dz = tz - pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.02) return;
          const s = Math.min(d, 0.12);
          pos = phys.moveCharacter(id, (dx / d) * s, (dz / d) * s);
        }
      };
      const laneA = STAIR_LANE / 2;
      const laneB = STAIR_LANE + STAIR_GAP + STAIR_LANE / 2;
      // Each storey: up along the wall to the half landing, across, and back down the other lane to the next floor.
      const turn = length - 0.6;
      for (let f = b.plan.base; f < b.plan.storeys.floors; f++) {
        walk(STAIR_LANDING / 2, laneA);
        walk(turn, laneA);
        walk(turn, laneB);
        walk(STAIR_LANDING / 2, laneB);
        expect(pos.y, `${b.id} storey ${f + 1}`).toBeCloseTo(b.plan.levels[f + 1]!.floor, 1);
      }
      // And out into the top floor's room.
      walk(STAIR_LANDING / 2, laneB + 1.8);
      expect(pos.y, `${b.id} top floor`).toBeCloseTo(b.plan.levels.at(-1)!.floor, 1);
      phys.removeCharacter(id);
    }
  });

  it('the stairs go with the floor they start from, and the street-floor flight stays', () => {
    const r = room();
    const b = r.sim.destruction.buildings.find((x) => x.plan.storeys.floors >= 2)!;
    const stairs = b.fixtures.filter((f, i) => b.plan.furniture.filter((x) => x.solid)[i]!.kind.startsWith('stair'));
    expect(stairs.some((f) => f.owner === -1)).toBe(true);
    const upper = stairs.filter((f) => f.owner >= 0);
    // (Counting from a tower's first walk-in floor, whose flight stands on its solid lower storeys like a street floor's.)
    expect(new Set(upper.map((f) => f.owner)).size).toBe(b.plan.storeys.floors - b.plan.base - 1);
    for (const f of upper) expect(r.sim.destruction.chunks[f.owner]!.kind).toBe('slab');
  });
});
