import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../physics';
import type { BlockLayout } from '../index';
import type { StaticBox } from '../casino/geometry';
import { CAYO_PILAR as FORT_ISLAND } from './cayo-pilar';
import { CASEMATE, CASEMATE_SIDES, FORT_CENTRE, FORT_WALKWAY, fortPoint, fortStatics } from './fort-boomer';
import { FORT_GUNS, fortGunStand } from './fort-guns';
import { BARRACKS_SIDES, CASEMATE_GUN_BAYS, fortProps } from './fort-furniture';

beforeAll(() => initPhysics());

const C = FORT_CENTRE;
const island = (): BlockLayout => ({
  bounds: { west: FORT_ISLAND.west, east: FORT_ISLAND.east, north: FORT_ISLAND.north, south: FORT_ISLAND.south },
  lands: [FORT_ISLAND],
  roads: [],
  sidewalk: 3,
  buildings: [],
  spawn: { x: C.x, z: C.z, yaw: 0 },
  vehicles: [],
  lamps: [],
});

/** A point in a box's own frame (x along its hx, z along its hz), as Rapier turns it by ry about +y. */
const local = (b: StaticBox, x: number, z: number): [number, number] => {
  const [dx, dz] = [x - b.x, z - b.z];
  const [c, s] = [Math.cos(b.ry ?? 0), Math.sin(b.ry ?? 0)];
  return [dx * c - dz * s, dx * s + dz * c];
};
/** Points over a box's footprint (a 7 by 7 grid, just inside its edges), in the world. */
const footprint = (b: StaticBox): { x: number; z: number }[] => {
  const out: { x: number; z: number }[] = [];
  const [c, s] = [Math.cos(b.ry ?? 0), Math.sin(b.ry ?? 0)];
  for (let i = 0; i <= 6; i++) {
    for (let j = 0; j <= 6; j++) {
      const [u, v] = [(i / 3 - 1) * (b.hx - 0.01), (j / 3 - 1) * (b.hz - 0.01)];
      // The inverse of `local`.
      out.push({ x: b.x + u * c + v * s, z: b.z - u * s + v * c });
    }
  }
  return out;
};

describe('Fort Boomer furniture', () => {
  it('furnishes every casemate curtain: two guns, their shot and the second floor; and shot by every gun on the walkway', () => {
    const props = fortProps();
    expect(props.filter((p) => p.kind === 'gun')).toHaveLength(CASEMATE_SIDES.length * CASEMATE_GUN_BAYS.length);
    expect(props.filter((p) => p.kind === 'bunk')).toHaveLength(BARRACKS_SIDES.length * 2);
    expect(props.filter((p) => p.kind === 'kegs')).toHaveLength(CASEMATE_SIDES.length - BARRACKS_SIDES.length);
    expect(props.filter((p) => p.kind === 'crates')).toHaveLength(CASEMATE_SIDES.length - BARRACKS_SIDES.length);
    expect(props.filter((p) => p.kind === 'shot')).toHaveLength(CASEMATE_SIDES.length + FORT_GUNS.length);
    expect(BARRACKS_SIDES.length).toBeGreaterThan(0);
    expect(BARRACKS_SIDES.length).toBeLessThan(CASEMATE_SIDES.length);
  });

  it('stands every piece on a floor, overlapping no wall, stair or rail', () => {
    const physics = new PhysicsWorld(island());
    const walls = fortStatics();
    for (const [i, { kind, box: b }] of fortProps().entries()) {
      const bottom = b.y - b.hy;
      expect([0, CASEMATE.floor, FORT_WALKWAY].some((y) => Math.abs(bottom - y) < 1e-6), `${kind} ${i} at ${bottom}`).toBe(true);
      // Upstairs, resting on something: just under its middle, the floor's slab, the roof or a bastion's body.
      if (bottom > 0) expect(physics.raycast(b.x, bottom - 0.01, b.z, 0, -1, 0, 0.2), `${kind} ${i} rests on a floor`).not.toBeNull();
      for (const w of walls) {
        if (w.y + w.hy <= bottom + 1e-6 || w.y - w.hy >= b.y + b.hy - 1e-6) continue;
        for (const p of footprint(b)) {
          const [u, v] = local(w, p.x, p.z);
          expect(Math.abs(u) < w.hx && Math.abs(v) < w.hz, `${kind} ${i} inside a wall at ${p.x.toFixed(2)},${p.z.toFixed(2)}`).toBe(false);
        }
      }
    }
  });

  it("keeps clear of every gunner's spot", () => {
    for (const { kind, box: b } of fortProps()) {
      if (b.y - b.hy !== FORT_WALKWAY) continue;
      for (const g of FORT_GUNS) {
        const s = fortGunStand(g);
        expect(Math.hypot(s.x - b.x, s.z - b.z), kind).toBeGreaterThan(1.5);
      }
    }
  });

  it("is solid: a walker along the back of a ground-floor room stops at the furniture (the guns' shot and the guns)", () => {
    const physics = new PhysicsWorld(island());
    const lane = CASEMATE.back - 0.6;
    for (const k of CASEMATE_SIDES) {
      // From under the landing, toward the +along corner along the guns' line.
      const from = fortPoint(k, (CASEMATE_GUN_BAYS[0]! + CASEMATE_GUN_BAYS[1]!) / 2 - 1, lane);
      const to = fortPoint(k, CASEMATE.half - 0.4, lane);
      physics.addCharacter(900 + k, from.x, 0, from.z);
      let end = { x: from.x, z: from.z };
      for (let i = 0; i < 100; i++) end = physics.moveCharacter(900 + k, (to.x - from.x) / 50, (to.z - from.z) / 50);
      physics.removeCharacter(900 + k);
      expect(Math.hypot(end.x - to.x, end.z - to.z), `side ${k}`).toBeGreaterThan(1);
    }
  });
});
