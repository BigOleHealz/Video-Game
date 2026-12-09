import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY, FENCE_RUNS, MILITARY_ISLAND } from '@game/shared';
import { baseDistance, farBaseGeometry, nearCameraModel, RAZOR_STRETCH, razorChunks, segmentDistance } from './base-view';
import { MOTOR_POOL_VEHICLES } from '@game/shared';
import { PROFILES } from './quality';

describe('base razor wire', () => {
  it('splits every fence run into stretches no longer than RAZOR_STRETCH that cover it end to end', () => {
    for (const [x0, z0, x1, z1] of FENCE_RUNS) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const chunks = razorChunks(len);
      expect(chunks[0]!.from).toBe(0);
      expect(chunks.at(-1)!.to).toBe(1);
      for (let i = 1; i < chunks.length; i++) expect(chunks[i]!.from).toBe(chunks[i - 1]!.to);
      for (const c of chunks) expect((c.to - c.from) * len).toBeLessThanOrEqual(RAZOR_STRETCH + 1e-9);
    }
  });

  it('measures distance to the nearest point of a stretch', () => {
    expect(segmentDistance(5, 3, 0, 0, 10, 0)).toBeCloseTo(3);
    expect(segmentDistance(-4, 3, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(segmentDistance(13, 4, 0, 0, 10, 0)).toBeCloseTo(5);
    expect(segmentDistance(1, 1, 2, 2, 2, 2)).toBeCloseTo(Math.SQRT2);
  });

  // The razor wire is ~75k triangles round the whole fence: drawn from the mainland it put Low over its 800k budget
  // at the perf spawn (#434). Low must draw it only near the fence.
  it('Low draws the razor wire only near the camera, and nowhere near as far as the mainland spawn', () => {
    expect(PROFILES.low.fenceDetailRange).toBeLessThan(100);
    for (const tier of ['low', 'medium', 'high'] as const) expect(PROFILES[tier].fenceDetailRange).toBeGreaterThan(0);
  });
});

describe('far military base', () => {
  it('measures distance to the base\'s land, 0 on it', () => {
    expect(baseDistance((MILITARY_ISLAND.west + MILITARY_ISLAND.east) / 2, (MILITARY_ISLAND.north + MILITARY_ISLAND.south) / 2)).toBe(0);
    expect(baseDistance(MILITARY_ISLAND.east + 30, (MILITARY_ISLAND.north + MILITARY_ISLAND.south) / 2)).toBeCloseTo(30);
  });

  // Fourteen draws from the mainland spawn, every frame, for an island 160 m off: Low draws it as one mesh from there.
  it('Low draws the far base from the mainland spawn, and every tier draws it in full on the island', () => {
    expect(baseDistance(CITY.spawn.x, CITY.spawn.z)).toBeGreaterThan(PROFILES.low.baseDetailRange);
    for (const tier of ['low', 'medium', 'high'] as const) expect(PROFILES[tier].baseDetailRange).toBeGreaterThanOrEqual(PROFILES.low.baseDetailRange);
    expect(PROFILES.low.baseDetailRange).toBeGreaterThan(PROFILES.low.fenceDetailRange);
  });

  it('merges the opaque parts into one coloured geometry, tinting by part and lifting the paint off the asphalt', () => {
    const tinted = (hex: number, y = 0) => {
      const g = new THREE.BoxGeometry(1, 1, 1).translate(0, y, 0);
      const c = new THREE.Color(hex);
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).map((_, i) => [c.r, c.g, c.b][i % 3]!), 3));
      return g;
    };
    const asphalt = tinted(0xffffff);
    const paint = tinted(0xff0000);
    const glass = tinted(0x00ff00);
    const g = farBaseGeometry({ asphalt: [asphalt], paint: [paint], glass: [glass] })!;
    // Glass keeps its own mesh (it glows at night): 36 vertices each for the asphalt and paint boxes only.
    expect(g.getAttribute('position').count).toBe(72);
    expect(Object.keys(g.attributes).sort()).toEqual(['color', 'normal', 'position']);
    const col = g.getAttribute('color');
    const pos = g.getAttribute('position');
    // Asphalt is white-tinted: its colour is the asphalt tone; paint keeps its red, raised 10 cm.
    expect(col.getX(0)).toBeCloseTo(col.getZ(0), 1);
    expect(col.getX(0)).toBeLessThan(0.1);
    expect(col.getX(36)).toBeCloseTo(1, 3);
    expect(col.getY(36)).toBe(0);
    const ys = (from: number) => Array.from({ length: 36 }, (_, i) => pos.getY(from + i));
    expect(Math.min(...ys(36)) - Math.min(...ys(0))).toBeCloseTo(0.1, 5);
    // The sources are left for the detailed meshes.
    expect(asphalt.getAttribute('position')).toBeDefined();
  });

  it('leaves thin metal and fence pieces (posts, rails, frames) out of the far mesh, but keeps a tank or a thin wall', () => {
    const tinted = (g: THREE.BufferGeometry) => {
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(g.getAttribute('position').count * 3).fill(1), 3));
      return g;
    };
    const post = tinted(new THREE.BoxGeometry(0.2, 3, 0.2));
    const rail = tinted(new THREE.BoxGeometry(6, 0.1, 0.1));
    const tank = tinted(new THREE.CylinderGeometry(4, 4, 6, 24));
    const wall = tinted(new THREE.BoxGeometry(0.2, 3, 8));
    const g = farBaseGeometry({ metal: [post, tank], fence: [rail], stucco: [wall] })!;
    const n = (x: THREE.BufferGeometry) => (x.index ? x.index.count : x.getAttribute('position').count);
    expect(g.getAttribute('position').count).toBe(n(tank) + n(wall));
  });
});

describe('base vehicle models', () => {
  it('wait for the camera to follow a player: from the world origin, where it starts, the first Humvee is in range', () => {
    const humvee = [...MOTOR_POOL_VEHICLES].sort((a, b) => Math.hypot(a.x, a.z) - Math.hypot(b.x, b.z))[0]!;
    expect(nearCameraModel(true, 0, 0, humvee.x, humvee.z)).toBe(true);
    expect(nearCameraModel(false, 0, 0, humvee.x, humvee.z)).toBe(false);
    // From the mainland spawn's camera the motor pool is out of range either way.
    expect(nearCameraModel(true, 7, 40.8, humvee.x, humvee.z)).toBe(false);
  });
});
