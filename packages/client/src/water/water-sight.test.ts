import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { SIGHT_GRID, SIGHT_HOLD, SIGHT_RAYS_PER_FRAME, WaterSight, type SightRay } from './water-sight';

const LEVEL = -0.4;
const sweep = Math.ceil((SIGHT_GRID.cols * SIGHT_GRID.rows) / SIGHT_RAYS_PER_FRAME);

function camera(y: number, lookY: number): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera(60, 16 / 9, 0.1, 1280);
  c.position.set(0, y, 0);
  c.lookAt(0, lookY, -25);
  c.updateMatrixWorld();
  return c;
}

/** A street: the ground (land) everywhere but past `shoreZ` (more negative), where the bay begins. */
const street = (shoreZ: number, wallZ = -Infinity, wallH = 0): SightRay => (ox, oy, oz, dx, dy, dz, max) => {
  // A wall across the street at wallZ, wallH tall.
  if (dz < 0 && oz > wallZ) {
    const t = (wallZ - oz) / dz;
    if (t < max && oy + dy * t < wallH) return t;
  }
  // The ray reaches the water plane at max: land there means the ground took it first.
  const z = oz + dz * max;
  return z > shoreZ ? max - 0.01 : null;
};

describe('water sight', () => {
  it('sees the bay from the waterfront', () => {
    const sight = new WaterSight(street(-10));
    const cam = camera(2.7, 1.5);
    for (let i = 0; i < sweep; i++) sight.update(cam, LEVEL);
    expect(sight.seen).toBe(true);
  });

  it('turns the reflection off a hold after the last water went out of sight, and back on as soon as some is in sight', () => {
    let blocked = true;
    const open = street(-60);
    const walled = street(-60, -40, 30);
    const sight = new WaterSight((...a) => (blocked ? walled : open)(...a));
    const cam = camera(2.7, 1.5);
    for (let i = 0; i < SIGHT_HOLD + sweep + 1; i++) sight.update(cam, LEVEL);
    expect(sight.seen).toBe(false);
    blocked = false;
    // Out of sight it casts the whole grid each frame: back in sight the first frame, not a sweep later.
    sight.update(cam, LEVEL);
    expect(sight.seen).toBe(true);
  });

  it('casts no rays at the sky, and counts the water as seen from under it', () => {
    let rays = 0;
    const sight = new WaterSight(() => {
      rays++;
      return 1;
    });
    // Looking well up: no ray goes below the horizon.
    const up = camera(2.7, 60);
    for (let i = 0; i < sweep; i++) sight.update(up, LEVEL);
    expect(rays).toBe(0);
    const under = camera(LEVEL - 2, LEVEL - 2);
    for (let i = 0; i < SIGHT_HOLD + sweep + 1; i++) sight.update(under, LEVEL);
    expect(sight.seen).toBe(true);
  });

  it('is in sight before its first sweep', () => {
    expect(new WaterSight(() => 1).seen).toBe(true);
  });
});
