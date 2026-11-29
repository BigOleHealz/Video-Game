import { describe, expect, it } from 'vitest';
import { Destruction, SLICE_BLOCK } from '@game/shared';
import { assemble, type KitPieces } from './assemble';
import { buildCaps, chunkPart, compactIndex } from './chunk-skin';
import { planBuilding, storeys, styleFor } from './plan';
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
});

describe('planBuilding', () => {
  it('only uses pieces the kit has, and is deterministic', () => {
    for (const b of SLICE_BLOCK.buildings) {
      const plan = planBuilding(b, SLICE_BLOCK);
      for (const p of plan) expect(kit.has(p.piece), p.piece).toBe(true);
      expect(planBuilding(b, SLICE_BLOCK)).toEqual(plan);
    }
  });

  it('builds each building inside its collision box (plus trim that sticks out) and up to its roof', () => {
    for (const b of SLICE_BLOCK.buildings) {
      const parts = assemble(kit, planBuilding(b, SLICE_BLOCK));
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
    const cafe = SLICE_BLOCK.buildings.find((b) => b.id === 'cafe')!;
    expect(styleFor(cafe)).toBe('cafe');
    const plan = planBuilding(cafe, SLICE_BLOCK);
    expect(plan.filter((p) => p.piece.startsWith('ground-storefront')).length).toBeGreaterThanOrEqual(8);
    expect(plan.some((p) => p.piece === 'awning')).toBe(true);
    const tower = SLICE_BLOCK.buildings.find((b) => b.id === 'tower')!;
    expect(planBuilding(tower, SLICE_BLOCK).some((p) => p.piece === 'wall-curtain')).toBe(true);
  });

  it('keeps the whole block inside the triangle budget', () => {
    const parts = assemble(kit, SLICE_BLOCK.buildings.flatMap((b) => planBuilding(b, SLICE_BLOCK)));
    let tris = 0;
    for (const p of parts.values()) tris += p.index.length / 3;
    // Low tier allows 800k triangles on screen, shadow passes included.
    expect(tris).toBeLessThan(250_000);
  });
});

describe('café chunk skin', () => {
  const destruction = new Destruction(SLICE_BLOCK);
  const cafe = SLICE_BLOCK.buildings.find((b) => b.id === 'cafe')!;
  const shell = assemble(kit, planBuilding(cafe, SLICE_BLOCK).filter((p) => !p.interior));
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
});
