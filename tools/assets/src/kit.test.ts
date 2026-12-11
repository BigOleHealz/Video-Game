import { describe, expect, it } from 'vitest';
import { buildKit, KIT_MATERIALS, MODULE, WALL } from './kit';
import { kitDocument } from './kit-gltf';

const kit = buildKit();

describe('building kit', () => {
  it('has the planned range of pieces', () => {
    expect(kit.size).toBeGreaterThanOrEqual(20);
    expect(kit.size).toBeLessThanOrEqual(36);
    for (const id of ['wall-window', 'wall-balcony', 'wall-porthole', 'ground-storefront', 'corner', 'parapet-deco', 'fin-top', 'awning', 'roof', 'roof-hvac']) expect(kit.has(id)).toBe(true);
  });

  it('gives every piece real textured geometry: matching attribute counts, unit normals, UVs and valid indices', () => {
    for (const [id, piece] of kit) {
      expect(piece.parts.size, id).toBeGreaterThan(0);
      for (const [m, p] of piece.parts) {
        expect(KIT_MATERIALS, `${id}/${m}`).toContain(m);
        const n = p.position.length / 3;
        expect(p.normal.length, `${id}/${m}`).toBe(n * 3);
        expect(p.uv.length, `${id}/${m}`).toBe(n * 2);
        expect(p.index.length % 3).toBe(0);
        expect(Math.max(...p.index)).toBeLessThan(n);
        for (let i = 0; i < n; i++) expect(Math.hypot(p.normal[i * 3]!, p.normal[i * 3 + 1]!, p.normal[i * 3 + 2]!)).toBeCloseTo(1, 4);
        expect(p.position.every(Number.isFinite) && p.uv.every(Number.isFinite)).toBe(true);
      }
    }
  });

  it('keeps triangles front-facing: every triangle winds the same way as its stored normal', () => {
    for (const [id, piece] of kit) {
      for (const p of piece.parts.values()) {
        for (let t = 0; t < p.index.length; t += 3) {
          const [a, b, c] = [p.index[t]!, p.index[t + 1]!, p.index[t + 2]!].map((i) => [p.position[i * 3]!, p.position[i * 3 + 1]!, p.position[i * 3 + 2]!]) as [number[], number[], number[]];
          const u = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
          const v = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
          const face = [u[1]! * v[2]! - u[2]! * v[1]!, u[2]! * v[0]! - u[0]! * v[2]!, u[0]! * v[1]! - u[1]! * v[0]!];
          const i = p.index[t]!;
          const dot = face[0]! * p.normal[i * 3]! + face[1]! * p.normal[i * 3 + 1]! + face[2]! * p.normal[i * 3 + 2]!;
          expect(dot, id).toBeGreaterThan(0);
        }
      }
    }
  });

  it('keeps wall pieces on the grid: one module wide, flush with the wall plane', () => {
    for (const [id, piece] of kit) {
      if (piece.info.kind !== 'wall' && piece.info.kind !== 'ground') continue;
      const xs: number[] = [];
      const zs: number[] = [];
      for (const p of piece.parts.values()) for (let i = 0; i < p.position.length; i += 3) { xs.push(p.position[i]!); zs.push(p.position[i + 2]!); }
      expect(Math.min(...xs), id).toBeCloseTo(0, 5);
      expect(Math.max(...xs), id).toBeCloseTo(MODULE, 5);
      expect(Math.min(...zs), id).toBeGreaterThanOrEqual(-WALL - 1e-6);
    }
  });

  it('stays cheap enough to tile a city: no piece over 400 triangles', () => {
    for (const [id, piece] of kit) {
      let tris = 0;
      for (const p of piece.parts.values()) tris += p.index.length / 3;
      expect(tris, id).toBeLessThanOrEqual(400);
    }
  });

  it('writes one named node per piece with its grid info', () => {
    const nodes = kitDocument().getRoot().listNodes();
    expect(nodes.map((n) => n.getName()).sort()).toEqual([...kit.keys()].sort());
    expect(nodes.find((n) => n.getName() === 'wall-window')!.getExtras()).toMatchObject({ kind: 'wall', w: MODULE });
  });
  it('gives each traffic-signal head a backplate and a rear housing, not a flat slab from behind', () => {
    const metal = kit.get('traffic-signal')!.parts.get('metal')!;
    const pts = Array.from({ length: metal.position.length / 3 }, (_, i) => [metal.position[i * 3]!, metal.position[i * 3 + 1]!, metal.position[i * 3 + 2]!] as const);
    for (const [x, top] of [[3.0, 5.6], [4.9, 5.6], [0.34, 3.9]] as const) {
      // The backplate reaches past the housing's sides (0.18 m).
      expect(pts.some(([px, py, pz]) => Math.abs(px - x) > 0.28 && Math.abs(px - x) < 0.35 && py < top && py > top - 1.2 && Math.abs(pz) < 0.02), `plate at ${x}`).toBe(true);
      // The rear door stands out behind the housing's back (z +0.15; the heads face -z).
      expect(pts.some(([px, py, pz]) => Math.abs(px - x) < 0.15 && py < top && py > top - 1 && pz > 0.2), `rear at ${x}`).toBe(true);
    }
    // The yellow border rides on the plate's face toward traffic, round all four sides of every head.
    const border = kit.get('traffic-signal')!.parts.get('signal-border')!;
    expect(border.position.length / 3).toBe(3 * 4 * 4);
    for (let i = 2; i < border.position.length; i += 3) expect(border.position[i]).toBeLessThan(-0.01);
  });

  it('hangs the traffic signal heads facing -z, over the lanes oncoming traffic uses (right-hand traffic, not mirrored)', () => {
    const parts = kit.get('traffic-signal')!.parts;
    for (const m of ['signal-red', 'signal-amber', 'signal-green'] as const) {
      const p = parts.get(m)!;
      // The domed lens points out of the housing: its apex normals face -z, and it sits on the -z side of the arm.
      let nz = 0;
      for (let i = 0; i < p.normal.length / 3; i++) nz += p.normal[i * 3 + 2]!;
      expect(nz, m).toBeLessThan(0);
      for (let i = 0; i < p.position.length / 3; i++) expect(p.position[i * 3 + 2]!, m).toBeLessThan(0);
    }
  });
});
