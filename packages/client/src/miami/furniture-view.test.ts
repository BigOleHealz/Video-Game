import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import * as THREE from 'three/webgpu';
import { miamiToWorld, PLACES } from '@game/shared';
import { furnitureRecordsOf, MIAMI_FURNITURE_KINDS, type MiamiFurnitureKind, type MiamiFurnitureRecords } from '@game/shared/miami-tables';
import { KIT_BUILDERS, kitTriangles, LOW_KIT_BUILDERS } from './furniture-kit';
import { binLidOn, MiamiFurnitureView } from './furniture-view';

/**
 * Miami's street furniture view (#1442) without a renderer: what it builds round a spot on Low (the ticket's limits:
 * at most 10 draws and 40,000 triangles for the small furniture and shelters in view) and that dispose frees what it
 * made. The reused models aren't loaded here (no asset library): their triangles come from MODEL_LOD1 (the built
 * manifest's LOD 1, checked against dist-assets/manifest.json when a build is there).
 */

const ROOT = join(__dirname, '../../../..');
/** Triangles of the reused models' LOD 1 (Low and Medium draw it), and the meshes each has. */
const MODEL_LOD1: Partial<Record<MiamiFurnitureKind, { id: string; triangles: number }>> = {
  bench: { id: 'props/street/bench', triangles: 630 },
  bin: { id: 'props/street/bin', triangles: 742 },
  hydrant: { id: 'props/street/hydrant', triangles: 1300 },
  'parking-meter': { id: 'props/street/parking-meter', triangles: 598 },
};

/** The committed poses as world-frame records (tests may read the data; game code reads the built table). */
function records(): MiamiFurnitureRecords {
  const src = JSON.parse(readFileSync(join(ROOT, 'assets/miami/street-furniture-poses.json'), 'utf8')) as { items: [number, number, number, number, number, number][] };
  return furnitureRecordsOf(
    src.items.map(([x, z, yaw, kind, variant, mapped]) => {
      const w = miamiToWorld(x, z);
      return { x: w.x, z: w.z, yaw, kind: MIAMI_FURNITURE_KINDS[kind]!, variant, mapped: mapped === 1 };
    }),
  );
}

const low = { tier: 'low', furnitureRange: 50, propShadows: false };

/** Low's cost at (x, z): its draws and triangles, the kit kinds as built, the model kinds from MODEL_LOD1. */
function lowCost(view: MiamiFurnitureView, x: number, z: number): { draws: number; triangles: number } {
  view.update(x, z);
  let draws = view.draws;
  let triangles = view.triangles;
  for (const kind of MIAMI_FURNITURE_KINDS) {
    const model = MODEL_LOD1[kind];
    if (!model || LOW_KIT_BUILDERS[kind] || KIT_BUILDERS[kind]) continue;
    const n = view.inRange[kind] ?? 0;
    if (n > 0) draws++;
    triangles += n * model.triangles;
  }
  return { draws, triangles };
}

describe("Miami's street furniture view (#1442)", () => {
  const r = records();

  it('keeps the model triangle counts it budgets with in step with the build', () => {
    const manifest = join(ROOT, 'dist-assets/manifest.json');
    if (!existsSync(manifest)) return;
    const models = (JSON.parse(readFileSync(manifest, 'utf8')) as { models: Record<string, { lods: { triangles: number }[] }> }).models;
    for (const m of Object.values(MODEL_LOD1)) expect(models[m.id]?.lods[1]?.triangles ?? models[m.id]?.lods[0]?.triangles, m.id).toBe(m.triangles);
  });

  it("stays within Low's 10 draws and 40,000 triangles at the ticket's places and the worst spot in Miami", () => {
    const view = new MiamiFurnitureView(r, null, null, low);
    // Low builds its hydrants and meters from the kit: small.
    expect(kitTriangles('hydrant')).toBeLessThan(150);
    expect(kitTriangles('parking-meter')).toBeLessThan(100);
    for (const id of ['washington-ave', 'ocean-drive', 'brickell-ave', 'bus-shelter', 'lincoln-road', 'biscayne-flagler']) {
      const place = PLACES.find((p) => p.id === id)!;
      const cost = lowCost(view, place.x!, place.z!);
      console.log(`Low furniture at ${id}: ${cost.draws} draws, ${cost.triangles} triangles`);
      expect(cost.draws, id).toBeLessThanOrEqual(10);
      expect(cost.triangles, id).toBeLessThanOrEqual(40_000);
    }
    // Every 32 m over the furnished city: the worst spot (in range of everything, all four ways at once).
    let worst = { draws: 0, triangles: 0, x: 0, z: 0 };
    let mostDraws = 0;
    let x0 = Infinity;
    let x1 = -Infinity;
    let z0 = Infinity;
    let z1 = -Infinity;
    for (let i = 0; i < r.count; i++) [x0, x1, z0, z1] = [Math.min(x0, r.x[i]!), Math.max(x1, r.x[i]!), Math.min(z0, r.z[i]!), Math.max(z1, r.z[i]!)];
    for (let x = x0; x <= x1; x += 32) {
      for (let z = z0; z <= z1; z += 32) {
        const c = lowCost(view, x, z);
        if (c.triangles > worst.triangles) worst = { ...c, x, z };
        mostDraws = Math.max(mostDraws, c.draws);
      }
    }
    console.log(`Low furniture, worst spot: ${worst.draws} draws, ${worst.triangles} triangles at ${worst.x.toFixed(0)},${worst.z.toFixed(0)}; most draws anywhere ${mostDraws}`);
    expect(mostDraws).toBeLessThanOrEqual(10);
    expect(worst.triangles).toBeLessThanOrEqual(40_000);
    view.dispose();
  });

  it('frees every geometry and material it made on dispose', () => {
    const view = new MiamiFurnitureView(r, null, null, low);
    const place = PLACES.find((p) => p.id === 'washington-ave')!;
    view.update(place.x!, place.z!);
    expect(view.drawn).toBeGreaterThan(0);
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    view.group.traverse((o) => {
      const m = o as THREE.InstancedMesh;
      if (!m.isInstancedMesh) return;
      geometries.add(m.geometry);
      materials.add(m.material as THREE.Material);
    });
    expect(geometries.size).toBeGreaterThan(4);
    const freed = new Set<object>();
    const meshesFreed = new Set<object>();
    for (const g of geometries) g.addEventListener('dispose', () => freed.add(g));
    for (const m of materials) m.addEventListener('dispose', () => freed.add(m));
    view.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) o.addEventListener('dispose', () => meshesFreed.add(o));
    });
    const meshes = view.group.children.length;
    view.dispose();
    expect([...geometries].filter((g) => !freed.has(g))).toEqual([]);
    expect([...materials].filter((m) => !freed.has(m))).toEqual([]);
    expect(meshesFreed.size).toBe(meshes);
    expect(view.group.parent).toBeNull();
  });

  it('builds untextured when the DOM has no 2D canvas (a stub document another test left behind)', () => {
    vi.stubGlobal('document', { createElement: () => ({ width: 0, height: 0 }) });
    try {
      const view = new MiamiFurnitureView(r, null, null, low);
      const place = PLACES.find((p) => p.id === 'washington-ave')!;
      view.update(place.x!, place.z!);
      expect(view.drawn).toBeGreaterThan(0);
      view.dispose();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("stands the bin's lid on its rim, centred, in a geometry of its own", () => {
    // A stand-in for the model: a can (a box 0.55 wide, 0.91 high, off-centre in x) and its lid leaning on its -x side.
    const can = new THREE.BoxGeometry(0.55, 0.91, 0.55).translate(0.064, 0.455, 0);
    const lid = new THREE.CylinderGeometry(0.275, 0.275, 0.12, 12).rotateZ(Math.PI / 2).translate(-0.27, 0.28, 0);
    const merged = new THREE.BufferGeometry();
    const parts = [can.toNonIndexed(), lid.toNonIndexed()];
    const pos = new Float32Array(parts.reduce((n, g) => n + g.attributes.position!.array.length, 0));
    const nor = new Float32Array(pos.length);
    let o = 0;
    for (const g of parts) {
      pos.set(g.attributes.position!.array as Float32Array, o);
      nor.set(g.attributes.normal!.array as Float32Array, o);
      o += g.attributes.position!.array.length;
    }
    merged.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    const out = binLidOn(merged, new THREE.Matrix4())!;
    expect(out).not.toBeNull();
    expect(out).not.toBe(merged);
    out.computeBoundingBox();
    const b = out.boundingBox!;
    // Centred on the item, the lid on top (0.91 + its thickness), nothing left beside the can.
    expect(Math.abs((b.min.x + b.max.x) / 2)).toBeLessThan(0.02);
    expect(b.min.x).toBeGreaterThan(-0.3);
    expect(b.max.y).toBeCloseTo(0.91 + 0.12, 2);
    for (const g of [can, lid, merged, out, ...parts]) g.dispose();
  });
});
