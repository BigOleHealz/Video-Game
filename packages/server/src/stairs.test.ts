import { beforeAll, describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, furnitureOwners, initPhysics, ownDrawn, STAIR_LANDING, STAIR_LANE, STAIR_GAP, stairRisers, STAIR_RISE, type PlanRect } from '@game/shared';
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
    // (A mansion's stairs are its own: estates/*.ts.)
    for (const b of r.sim.destruction.buildings.filter((x) => !ownDrawn(x))) expect(!!b.plan.stairwell, b.id).toBe(b.plan.storeys.floors > 0);
    expect(r.sim.destruction.buildings.filter((b) => b.plan.stairwell).length).toBeGreaterThanOrEqual(4);
  });

  it('no riser is taller than a step, and every flight has an even count', () => {
    for (const h of [3.15, 3.3, 3.9, 4.5]) {
      const n = stairRisers(h);
      expect(n % 2).toBe(0);
      expect(h / n).toBeLessThanOrEqual(STAIR_RISE + 1e-9);
    }
  });

  it('a person walks from the street floor to the roof of every building with stairs', () => {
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
      // Each flight: up along the wall to the half landing, across, and back down the other lane to the next landing;
      // the last one comes out on the roof.
      const turn = length - 0.6;
      const floors = b.plan.storeys.floors;
      expect(w.roof, `${b.id} stair to the roof`).toBe(true);
      const last = floors;
      for (let f = b.plan.base; f <= last; f++) {
        walk(STAIR_LANDING / 2, laneA);
        walk(turn, laneA);
        walk(turn, laneB);
        walk(STAIR_LANDING / 2, laneB);
        const top = f < floors ? b.plan.levels[f + 1]!.floor : b.plan.storeys.roof;
        expect(pos.y, `${b.id} ${f < floors ? `storey ${f + 1}` : 'roof'}`).toBeCloseTo(top, 1);
      }
      // And out through the bulkhead's door onto the roof.
      if (!w.roof) {
        phys.removeCharacter(id);
        continue;
      }
      walk(STAIR_LANDING / 2, laneB + 1.8);
      expect(pos.y, `${b.id} roof`).toBeCloseTo(b.plan.storeys.roof, 1);
      phys.removeCharacter(id);
    }
  });

  it('the stairs go with the floor they start from, and the street-floor flight stays', () => {
    const r = room();
    const b = r.sim.destruction.buildings.find((x) => x.plan.storeys.floors >= 2)!;
    const stairs = b.fixtures.filter((f, i) => b.plan.furniture.filter((x) => x.solid)[i]!.kind.startsWith('stair'));
    expect(stairs.some((f) => f.owner === -1)).toBe(true);
    const upper = stairs.filter((f) => f.owner >= 0);
    // (Up to the roof, counting from a tower's first walk-in floor, whose flight stands on its solid lower storeys like a street floor's.)
    expect(new Set(upper.map((f) => f.owner)).size).toBe(b.plan.storeys.floors - b.plan.base - (b.plan.stairwell!.roof ? 0 : 1));
    for (const f of upper) expect(r.sim.destruction.chunks[f.owner]!.kind).toBe('slab');
  });

  it('the roof deck is open over the stair, with a bulkhead and a cap, and the top flight has a knee wall', () => {
    const r = room();
    for (const b of r.sim.destruction.buildings) {
      const w = b.plan.stairwell;
      if (!w?.roof) continue;
      const roof = b.plan.storeys.roof;
      const mine = r.sim.destruction.chunks.slice(b.first, b.first + b.count);
      // No roof tile over the opening.
      const over = mine.filter((c) => c.kind === 'roof' && c.x + c.hx > w.hole.x0 + 0.01 && c.x - c.hx < w.hole.x1 - 0.01 && c.z + c.hz > w.hole.z0 + 0.01 && c.z - c.hz < w.hole.z1 - 0.01);
      expect(over, `${b.id} roof over the stair`).toEqual([]);
      const bulk = mine.filter((c) => c.kind === 'partition' && c.y - c.hy >= roof - 1e-6);
      expect(bulk.length, `${b.id} bulkhead pieces`).toBeGreaterThanOrEqual(6);
      expect(bulk.some((c) => Math.abs(c.y - c.hy - w.bulkheadTop) < 1e-6), `${b.id} cap`).toBe(true);
      // The bulkhead doesn't poke through its neighbours: nothing else stands on the roof where it is.
      expect(bulk.every((c) => c.y + c.hy <= w.bulkheadTop + 0.21)).toBe(true);
    }
  });

  it('on the roof landing you cannot step off into the stair opening', () => {
    const r = room();
    const phys = r.sim.physics;
    for (const b of r.sim.destruction.buildings) {
      const w = b.plan.stairwell;
      if (!w?.roof) continue;
      const { to: at, length } = frame(w.landing, w.hole, b.plan.inner);
      const id = 991_000 + b.index;
      const roof = b.plan.storeys.roof;
      const [sx, sz] = at(STAIR_LANDING / 2, STAIR_LANE / 2);
      phys.addCharacter(id, sx, roof, sz);
      let pos = { x: sx, y: roof, z: sz };
      // Walk along lane A, over the top flight's far lane's opening.
      const [tx, tz] = at(length - 0.6, STAIR_LANE / 2);
      for (let i = 0; i < 200; i++) {
        const dx = tx - pos.x;
        const dz = tz - pos.z;
        const d = Math.hypot(dx, dz);
        if (d < 0.02) break;
        const s = Math.min(d, 0.12);
        pos = phys.moveCharacter(id, (dx / d) * s, (dz / d) * s);
      }
      expect(pos.y, `${b.id} still on the roof`).toBeGreaterThan(roof - 0.1);
      const [ux, uz] = at(STAIR_LANDING / 2, STAIR_LANE / 2);
      expect(Math.hypot(pos.x - ux, pos.z - uz), `${b.id} held at the knee wall`).toBeLessThan(STAIR_LANDING);
      phys.removeCharacter(id);
    }
  });

  it('the stair is never hidden behind a partition: on the street floor every partition in front of it opens along it', () => {
    const r = room();
    for (const b of r.sim.destruction.buildings) {
      const w = b.plan.stairwell;
      if (!w) continue;
      for (const p of b.plan.partitions) {
        if (p.storey !== 0 || p.y0 !== undefined) continue;
        const crossing = p.axis === 'x' ? p.at > w.shaft.z1 && p.at < w.shaft.z1 + 1.6 && p.to > w.shaft.x0 && p.from < w.shaft.x1 : p.at > w.shaft.x1 && p.at < w.shaft.x1 + 1.6 && p.to > w.shaft.z0 && p.from < w.shaft.z1;
        const crossingLow = p.axis === 'x' ? p.at < w.shaft.z0 && p.at > w.shaft.z0 - 1.6 && p.to > w.shaft.x0 && p.from < w.shaft.x1 : p.at < w.shaft.x0 && p.at > w.shaft.x0 - 1.6 && p.to > w.shaft.z0 && p.from < w.shaft.z1;
        if (!crossing && !crossingLow) continue;
        const [r0, r1] = p.axis === 'x' ? [w.shaft.x0, w.shaft.x1] : [w.shaft.z0, w.shaft.z1];
        expect(p.door, `${b.id} partition by the stair`).not.toBeNull();
        expect(p.door![0], `${b.id}`).toBeLessThanOrEqual(Math.max(p.from, r0) + 0.05);
        expect(p.door![1], `${b.id}`).toBeGreaterThanOrEqual(Math.min(p.to, r1) - 0.05);
      }
    }
  });

  it('the bulkhead falls with the roof it stands on, and a rebuild puts it back', () => {
    const r = room();
    const d = r.sim.destruction;
    const b = d.buildings.find((x) => x.plan.stairwell?.roof && x.plan.storeys.floors >= 2)!;
    const w = b.plan.stairwell!;
    const mine = d.chunks.slice(b.first, b.first + b.count);
    const bulk = mine.filter((c) => c.kind === 'partition' && c.y - c.hy >= b.plan.storeys.roof - 1e-6);
    // The roof deck alone isn't enough (the parapet braces the walls); take the deck and the top storey's walls.
    const top = mine.filter((c) => c.kind === 'roof' || (c.kind === 'wall' && c.storey === b.plan.storeys.floors)).map((c) => c.id);
    // Its door and frame go with its walls.
    const owners = furnitureOwners(b.plan, mine);
    const door = b.plan.furniture.map((f, i) => [f, owners[i]!] as const).filter(([f]) => f.kind === 'door-frame' || f.kind === 'door-leaf');
    expect(door.length).toBe(2);
    for (const [, owner] of door) expect(bulk.map((c) => c.id)).toContain(owner);
    d.destroy(top);
    expect(bulk.every((c) => !d.isAlive(c.id))).toBe(true);
    d.restore(b.index);
    expect(bulk.every((c) => d.isAlive(c.id))).toBe(true);
    expect(w.bulkheadTop).toBeGreaterThan(b.plan.storeys.roof);
  });
});
