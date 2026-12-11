import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from './physics';
import { createRng } from './rng';
import { CITY } from './world/city';

beforeAll(() => initPhysics());

/** A bare stretch of the mainland's ground slab near the spawn: nothing else stands within a few metres. */
const AT = { x: 13, z: 27 };
const ID = 1;

/** What the walking sweep's shortcuts read (physics.ts walk/mayStep), to turn them off for a reference. */
interface Shortcuts {
  mayStep(at: { x: number; y: number; z: number }, reach: number): boolean;
  stepFloorOnly: boolean;
}

/** The yard's boxes (x, z, hx, hz, top), standing on the floor round AT. */
const BOXES = [
  [AT.x, AT.z - 3, 1.5, 0.15, 4],
  [AT.x + 3, AT.z - 3, 1.5, 0.15, 4],
  [AT.x + 1, AT.z - 2.2, 0.6, 0.3, 0.4],
  [AT.x + 1, AT.z - 1.4, 1.05, 0.2, 0.8],
  [AT.x - 2.5, AT.z, 0.6, 0.6, 0.2],
  [AT.x + 4, AT.z + 1.5, 0.8, 0.8, 0.25],
] as const;

/** A world with a wall, a picnic table, a bench, a kerb-high step and a 0.25 m ledge round AT. */
function yard(full = false): PhysicsWorld {
  const physics = new PhysicsWorld(CITY);
  // A wall along x in two panels flush end to end (a seam), a picnic table and a bench by it, a kerb-high block, a ledge.
  for (const [x, z, hx, hz, top] of BOXES) physics.addStatic({ x, y: top / 2, z, hx, hy: top / 2, hz });
  if (full) {
    const p = physics as unknown as Shortcuts;
    const mayStep = p.mayStep.bind(physics);
    p.mayStep = (at, reach) => {
      mayStep(at, reach);
      p.stepFloorOnly = false;
      return true;
    };
  }
  return physics;
}

/** Walks from (x, z) along (dx, dz) a tick at a time; returns every resolved position. */
function walk(physics: PhysicsWorld, x: number, z: number, dx: number, dz: number, ticks: number): { x: number; y: number; z: number }[] {
  physics.addCharacter(ID, x, 0, z);
  const out: { x: number; y: number; z: number }[] = [];
  for (let i = 0; i < ticks; i++) out.push(physics.moveCharacter(ID, dx, dz));
  return out;
}

describe('the walking sweep shortcuts (no step up, snap or floor where they cannot matter)', () => {
  it('still step up onto a kerb-high block and down off a ledge', () => {
    const physics = yard();
    // West onto the 0.2 m block.
    const up = walk(physics, AT.x - 0.8, AT.z, -0.15, 0, 12);
    expect(up.at(-1)!.y).toBeCloseTo(0.2, 2);
    // East off the 0.25 m ledge: snapped down to the floor, not left hanging.
    physics.placeCharacter(ID, AT.x + 4, 0.25, AT.z + 1.5);
    let last = { x: 0, y: 0.25, z: 0 };
    for (let i = 0; i < 12; i++) last = physics.moveCharacter(ID, 0.15, 0);
    expect(last.x).toBeGreaterThan(AT.x + 5);
    expect(last.y).toBeCloseTo(0, 3);
    physics.dispose();
  });

  it('never climb a picnic table, however they press into it', () => {
    const physics = yard();
    for (let a = 0; a < 16; a++) {
      const yaw = (a / 16) * Math.PI;
      const path = walk(physics, AT.x + 1 + Math.cos(yaw) * 1.2, AT.z - 2.2 - Math.abs(Math.sin(yaw)) * 0.9 + 0.9, -Math.cos(yaw) * 0.12, -Math.abs(Math.sin(yaw)) * 0.12, 20);
      for (const p of path) expect(p.y).toBeLessThan(0.05);
    }
    physics.dispose();
  });

  // The full sweep rides the floor's contacts: a sprinting walker on open floor is sometimes bumped 1 to 4 cm up (and
  // snapped back down the next tick), or stalls a tick at a wall's foot. Without the floor they glide on. Nothing else
  // differs: never a climb, never further than a centimetre apart but for those stalls.
  it('walk where the full controller does', () => {
    const quick = yard();
    const full = yard(true);
    const rng = createRng(11);
    let worstY = 0;
    let ticks = 0;
    let apart = 0;
    for (let n = 0; n < 60; n++) {
      // From a random spot in the yard, a random heading at a walk or a sprint, often into the wall, table or bench.
      const x = AT.x - 1 + rng.next() * 6;
      const z = AT.z - 2.6 + rng.next() * 3;
      // Not starting inside a box (where the two can't agree on anything).
      if (BOXES.some(([bx, bz, hx, hz]) => Math.abs(x - bx) < hx + 0.35 && Math.abs(z - bz) < hz + 0.35)) continue;
      const yaw = rng.next() * Math.PI * 2;
      const pace = rng.next() < 0.5 ? 0.06 : 0.24;
      quick.addCharacter(ID, x, 0, z);
      full.addCharacter(ID, x, 0, z);
      for (let i = 0; i < 15; i++) {
        // Both from the same place each tick (the full one's), so a difference can't grow into a different path.
        const from = full.moveCharacter(ID, Math.sin(yaw) * pace, Math.cos(yaw) * pace);
        const q = quick.moveCharacter(ID, Math.sin(yaw) * pace, Math.cos(yaw) * pace);
        worstY = Math.max(worstY, Math.abs(q.y - from.y));
        ticks++;
        if (Math.hypot(q.x - from.x, q.z - from.z) > 0.01) apart++;
        quick.placeCharacter(ID, from.x, from.y, from.z);
      }
    }
    expect(worstY).toBeLessThan(0.05);
    // Where the full one stalls at a wall's foot the quick one slides on: a tick or two in a hundred.
    expect(apart / ticks).toBeLessThan(0.03);
    quick.dispose();
    full.dispose();
  });
});
