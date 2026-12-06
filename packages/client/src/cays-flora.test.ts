import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CAY_ISLES, CAYS, isleField, isleFieldAt, WATER_LEVEL } from '@game/shared';
import { coverAt } from './cays-view';
import { CayFlora, floraPlan } from './cays-flora';

const segDist = (pts: readonly (readonly [number, number])[], x: number, z: number) => {
  let best = Infinity;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1]!;
    const [bx, bz] = pts[i]!;
    const [ex, ez] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez || 1)));
    best = Math.min(best, Math.hypot(x - ax - ex * t, z - az - ez * t));
  }
  return best;
};

describe("the keys' flora", () => {
  const plans = CAYS.map((c, k) => {
    const field = isleField(CAY_ISLES[k]!);
    return { c, field, plan: floraPlan(c, field, (x, z, h, inland) => coverAt(c, x, z, h, inland, 0)) };
  });

  it('is the same every time, so every player sees the same thickets and palms', () => {
    const { c, field, plan } = plans[0]!;
    expect(floraPlan(c, field, (x, z, h, inland) => coverAt(c, x, z, h, inland, 0))).toEqual(plan);
  });

  it('stands on the ground, keeps the trails, the landing and the tide pools clear', () => {
    for (const { c, field, plan } of plans) {
      // (A bare rock key like Turtle Rocks has thickets only in its hollows and patches.)
      expect(plan.scrub.length).toBeGreaterThan(c.barren ? 80 : 300);
      for (const s of plan.scrub) {
        // Set a little into the ground so no thicket floats on a slope.
        const g = isleFieldAt(field, s.x, s.z)!;
        expect(s.y).toBeLessThanOrEqual(g + 1e-6);
        expect(s.y).toBeGreaterThan(g - 0.15);
        expect(s.y).toBeGreaterThan(WATER_LEVEL);
        for (const t of c.trails) expect(segDist(t.points, s.x, s.z), `${c.id} ${t.id}`).toBeGreaterThan(2);
        expect(Math.hypot(s.x - c.landing.x, s.z - c.landing.z)).toBeGreaterThan(10);
        for (const p of c.pools) expect(Math.hypot(s.x - p.x, s.z - p.z)).toBeGreaterThan(p.r);
      }
      for (const p of plan.palms) {
        expect(p.y).toBeGreaterThan(WATER_LEVEL);
        for (const t of c.trails) expect(segDist(t.points, p.x, p.z)).toBeGreaterThan(1.5);
      }
    }
  });

  it('gives Palm Cay the most palms (Mangrove Key\'s red mangroves are mangrove-key-view.ts)', () => {
    const [palm, mangrove, turtle] = plans;
    expect(palm!.plan.palms.length).toBeGreaterThan(mangrove!.plan.palms.length);
    expect(palm!.plan.palms.length).toBeGreaterThan(40);
    // Turtle Rocks' few palms are its hand-placed ones (where the physics has their trunks).
    expect(turtle!.plan.palms.map((p) => [p.x, p.z])).toEqual(turtle!.c.palms!.map((p) => [p.x, p.z]));
  });

  it('casts no sun shadow from the scrub cards, only their soft contact shade (#911: whole cards stamped dark squares)', () => {
    const { c, plan } = plans[0]!;
    const flora = new CayFlora(null, 'medium');
    const scene = new THREE.Group();
    for (const name of ['scrub-a', 'scrub-b', 'scrub-c', 'scrub-d']) {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshStandardMaterial({ map: new THREE.Texture() }));
      mesh.name = name;
      scene.add(mesh);
    }
    const group = new THREE.Group();
    (flora as unknown as { plantScrub(c: unknown, p: unknown, g: unknown, into: THREE.Group): void }).plantScrub(c, plan, { scene }, group);
    const cards = group.children.filter((o) => /scrub-\d$/.test(o.name)) as THREE.Mesh[];
    expect(cards.length).toBe(4);
    for (const m of cards) expect(m.castShadow).toBe(false);
    expect(group.children.some((o) => /scrub-blobs$/.test(o.name))).toBe(true);
    flora.dispose();
  });
});
