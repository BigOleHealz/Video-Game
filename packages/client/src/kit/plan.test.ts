import { describe, expect, it } from 'vitest';
import { Destruction, CITY, MAINLAND } from '@game/shared';
import { assemble, type KitPieces } from './assemble';
import { buildCaps, chunkPart, compactIndex } from './chunk-skin';
import { crownTiers, planBuilding, sides, storeys, styleFor } from './plan';
// The real kit, generated the way the asset build generates it.
import { buildKit } from '../../../../tools/assets/src/kit';

const kit: KitPieces = new Map(
  [...buildKit()].map(([id, piece]) => [id, new Map([...piece.parts].map(([m, p]) => [m, { position: new Float32Array(p.position), normal: new Float32Array(p.normal), uv: new Float32Array(p.uv), index: p.index }]))]),
);

function bounds(position: Float32Array) {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < position.length; i += 3) for (let a = 0; a < 3; a++) {
    min[a] = Math.min(min[a]!, position[i + a]!);
    max[a] = Math.max(max[a]!, position[i + a]!);
  }
  return { min, max };
}

describe('storeys', () => {
  it('fills the roof height exactly with a ground floor, floors on the grid and a parapet', () => {
    for (const h of [6, 9, 10, 12, 15, 18, 21, 24, 27, 30, 36, 42]) {
      const s = storeys(h);
      expect(s.roof + s.parapet).toBeCloseTo(h, 6);
      expect(s.parapet).toBeGreaterThanOrEqual(0.6);
      expect(s.parapet).toBeLessThan(3);
      if (s.floors) expect(s.floorHeight).toBeGreaterThanOrEqual(3.1);
    }
    expect(storeys(6)).toMatchObject({ ground: 4.5, floors: 0 });
  });

  it('never leaves a tall parapet: the ground floor soaks up the remainder', () => {
    for (let h = 6; h <= 60; h += 0.25) {
      const s = storeys(h);
      expect(s.roof + s.parapet, `h=${h}`).toBeCloseTo(h, 6);
      expect(s.parapet, `h=${h}`).toBeGreaterThan(0.9 - 1e-6);
      expect(s.parapet, `h=${h}`).toBeLessThan(1.7 + 1e-6);
      expect(s.ground, `h=${h}`).toBeGreaterThanOrEqual(4.5);
      expect(s.ground, `h=${h}`).toBeLessThanOrEqual(s.floors ? 6 : 6.8);
      if (s.floors) {
        expect(s.floorHeight, `h=${h}`).toBeGreaterThanOrEqual(3.1);
        expect(s.floorHeight, `h=${h}`).toBeLessThanOrEqual(3.9);
      }
    }
  });
});

describe('planBuilding', () => {
  it('only uses pieces the kit has, and is deterministic', () => {
    for (const b of MAINLAND.buildings) {
      const plan = planBuilding(b, MAINLAND);
      for (const p of plan) expect(kit.has(p.piece), p.piece).toBe(true);
      expect(planBuilding(b, MAINLAND)).toEqual(plan);
    }
  });

  it('builds each building inside its collision box (plus trim that sticks out) and up to its roof', () => {
    for (const b of MAINLAND.buildings) {
      const parts = assemble(kit, planBuilding(b, MAINLAND));
      const all = new Float32Array([...parts.values()].flatMap((p) => [...p.position]));
      const { min, max } = bounds(all);
      // Awnings and balconies reach 1.6 m out; nothing should stray further.
      expect(min[0]).toBeGreaterThan(b.x - b.w / 2 - 1.7);
      expect(max[0]).toBeLessThan(b.x + b.w / 2 + 1.7);
      expect(min[2]).toBeGreaterThan(b.z - b.d / 2 - 1.7);
      expect(max[2]).toBeLessThan(b.z + b.d / 2 + 1.7);
      expect(min[1]).toBeGreaterThanOrEqual(-0.3);
      // Deco parapets and fins rise a little above the roof line.
      expect(max[1]).toBeLessThan(b.h + 3.2);
      expect(max[1]).toBeGreaterThan(b.h - 0.01);
    }
  });

  it('puts storefronts on the street sides of the café and gives the tower a glass curtain wall', () => {
    const cafe = MAINLAND.buildings.find((b) => b.id === 'cafe')!;
    expect(styleFor(cafe)).toBe('cafe');
    const plan = planBuilding(cafe, MAINLAND);
    expect(plan.filter((p) => p.piece.startsWith('ground-storefront')).length).toBeGreaterThanOrEqual(8);
    expect(plan.some((p) => p.piece === 'awning')).toBe(true);
    const tower = MAINLAND.buildings.find((b) => b.id === 'hero-810')!;
    expect(planBuilding(tower, MAINLAND).some((p) => p.piece === 'wall-curtain')).toBe(true);
  });

  it('gives each landmark its own look', () => {
    const find = (id: string) => CITY.buildings.find((b) => b.id === id)!;
    const pieces = (id: string) => new Set(planBuilding(find(id), CITY).map((p) => p.piece));
    expect(styleFor(find('hero-maravela'))).toBe('hotel');
    expect(pieces('hero-maravela').has('fin-top')).toBe(true);
    expect(pieces('garage').has('ground-garage-door')).toBe(true);
    // The resort tower's porte-cochere is the forecourt's bronze canopy; the arcade keeps the kit's.
    expect(pieces('casino-arcade').has('canopy')).toBe(true);
    expect(pieces('casino').has('canopy')).toBe(false);
    expect(pieces('bank').has('pilaster')).toBe(true);
    expect(pieces('club').has('ground-storefront')).toBe(false);
    const tints = new Set(['bank', 'club', 'casino', 'garage', 'hero-maravela'].map((id) => planBuilding(find(id), CITY)[0]!.tint));
    expect(tints.size).toBe(5);
  });

  it('keeps the whole block inside the triangle budget', () => {
    const parts = assemble(kit, MAINLAND.buildings.flatMap((b) => planBuilding(b, MAINLAND)));
    let tris = 0;
    for (const p of parts.values()) tris += p.index.length / 3;
    // Low tier allows 800k triangles on screen, shadow passes included.
    expect(tris).toBeLessThan(250_000);
  });
});

describe('café chunk skin', () => {
  const destruction = new Destruction(MAINLAND);
  const cafe = MAINLAND.buildings.find((b) => b.id === 'cafe')!;
  const shell = assemble(kit, planBuilding(cafe, MAINLAND).filter((p) => !p.interior));
  const stucco = chunkPart(shell.get('stucco')!, destruction.chunks);

  it('gives the kit triangles to the server chunks without losing area', () => {
    const area = (pos: ArrayLike<number>, stride: number, tris: number, first = 0) => {
      let total = 0;
      for (let t = first; t < first + tris; t++) {
        const v = (k: number) => [0, 1, 2].map((a) => pos[(t * 3 + k) * stride + a]!);
        const [a, b, c] = [v(0), v(1), v(2)] as [number[], number[], number[]];
        const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
        const w = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
        total += Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) / 2;
      }
      return total;
    };
    const src = shell.get('stucco')!;
    let before = 0;
    for (let t = 0; t < src.index.length; t += 3) {
      const v = (k: number) => [0, 1, 2].map((a) => src.position[src.index[t + k]! * 3 + a]!);
      const [a, b, c] = [v(0), v(1), v(2)] as [number[], number[], number[]];
      const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const w = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      before += Math.hypot(u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!) / 2;
    }
    const tris = stucco.count.reduce((a, b) => a + b, 0);
    expect(area(stucco.vertices, 11, tris)).toBeCloseTo(before, 3);
    // Every key is a real chunk of the café, and most wall chunks own some geometry.
    const cafeIds = new Set(destruction.chunks.filter((c) => c.building === 'cafe').map((c) => c.id));
    for (const k of stucco.keys) expect(cafeIds.has(k)).toBe(true);
    expect(stucco.keys.length).toBeGreaterThan(cafeIds.size * 0.5);
  });

  it('drops a destroyed chunk’s triangles from the draw and shows cores on the cut faces next to it', () => {
    const index = new Uint32Array(stucco.vertices.length / 11);
    const all = compactIndex(stucco, () => true, index);
    const victim = stucco.keys[Math.floor(stucco.keys.length / 2)]!;
    const fewer = compactIndex(stucco, (k) => k !== victim, index);
    expect(fewer).toBeLessThan(all);
    expect(fewer).toBe(all - stucco.count[stucco.keys.indexOf(victim)]! * 3);

    const caps = buildCaps(destruction.chunks);
    const alive = (id: number) => id !== victim;
    const visible = (key: number) => alive(Math.floor(key / 6)) && (caps.across.get(key) ?? []).every((o) => !alive(o));
    const internal = caps.part.keys.filter((k) => (caps.across.get(k)?.length ?? 0) > 0);
    const shown = internal.filter(visible);
    expect(shown.length).toBeGreaterThan(0);
    // Every shown cap faces the destroyed chunk.
    for (const k of shown) expect(caps.across.get(k)).toContain(victim);
    // With nothing destroyed, no internal cap is drawn.
    expect(internal.filter((k) => (caps.across.get(k) ?? []).every((o) => o < 0)).length).toBe(0);
  });

  it('puts the resort tower\'s front on its east face and crowns it with two setback tiers', () => {
    const tower = CITY.buildings.find((b) => b.id === 'casino')!;
    expect(sides(tower, CITY).map((x) => x.street)).toEqual([false, true, false, false]);
    const tiers = crownTiers(tower);
    expect(tiers).toHaveLength(2);
    expect(tiers[0]!.base).toBe(tower.h);
    expect(tiers[1]!.base).toBe(tower.h + tiers[0]!.h);
    expect(tiers[1]!.w).toBeLessThan(tiers[0]!.w);
    const placed = planBuilding(tower, CITY);
    const top = Math.max(...placed.map((p) => p.y));
    expect(top).toBeGreaterThan(tower.h + tiers[0]!.h);
    // Small casino buildings get no crown.
    expect(crownTiers(CITY.buildings.find((b) => b.id === 'casino-fan-hall')!)).toEqual([]);
  });
});
