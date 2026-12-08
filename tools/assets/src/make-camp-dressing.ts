/**
 * The smuggler's camp's set dressing (Sawgrass Island, client glades-camp-view.ts), from Sketchfab (CC BY 4.0, see
 * CREDITS.md). Each is taken to metres, re-centred on its base, given no metal (painted, rusty and plastic surfaces
 * all read as dielectric, and a metallic factor turns them sky-blue in the game's light), its unused UV sets dropped,
 * cut down where it was heavy for a prop, and its textures shrunk:
 *   pallet        MaX3Dd's "Wooden Pallet Low-poly"
 *   blue-tarp     PolytricityLtd's "Tarpaulin Box Covering" (a blue tarp roped over cargo)
 *   generator     victorberdugo1's "Generator"
 *   crab-trap     orricle's "Lobster Pot" (a slatted trap like the Gulf's stone-crab and blue-crab traps)
 *   jerrycan      billyjackman3d's "Jerry Can - Game Ready PBR"
 *   lantern       AnoFail's "Old Lantern" (its flame glows; no light is added)
 *   cooler        linovalcarcel97's "Dominican Foam Cooler (3D Scan)"
 *   bale          3D_Crackhouse's "Drug Pack" (a taped brick; the client scales it up for the bales)
 *   propane       Lyndschoko's "Old Rusty Propane Tank"
 *   chair         Nikoleta.Zhecheva's "Aged Plastic Garden Chair"
 *   tarp-crates   jeandiz's "Crates And Barrels" (crates under a tarp, drums)
 *   fishing-gear  FrodoUndead's "Fishing Supplies Set" (buckets, rod, landing net, tackle box)
 *
 *   tsx src/make-camp-dressing.ts <source dir> <out dir>
 */
import { NodeIO, type Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { center, dedup, flatten, getBounds, join, prune, simplify, textureCompress, transformMesh, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { join as path } from 'node:path';

const [src, out] = process.argv.slice(2);
if (!src || !out) throw new Error('usage: make-camp-dressing.ts <source dir> <out dir>');
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
await MeshoptSimplifier.ready;

interface Prop {
  /** Source file (in the source dir) and the built model's name. */
  file: string;
  name: string;
  /** The size it should be along its longest side (m). */
  longest: number;
  /** Keep about this many triangles (left alone when it has fewer). */
  tris?: number;
  /** Texture size cap (px). */
  texture?: number;
  /** Multiplies its colour: sun-bleached pine, white plastic and fresh tape read as new against the camp's mud. */
  tint?: readonly [number, number, number];
  /** Per-material tweaks by material name. */
  edit?: (doc: Document) => void | Promise<void>;
}

const PROPS: Prop[] = [
  { file: 'pallet', name: 'pallet', tint: [0.55, 0.52, 0.46], longest: 1.2 },
  {
    file: 'tarp-boxes',
    name: 'blue-tarp',
    longest: 1.25,
    tris: 3000,
    texture: 1024,
    // A flat screen blue: a poly tarp left out in the Florida sun goes paler and greyer.
    edit: (doc) => {
      for (const m of doc.getRoot().listMaterials()) m.setBaseColorFactor([0.045, 0.1, 0.22, 1]);
    },
  },
  { file: 'gen-victor', name: 'generator', longest: 0.7 },
  { file: 'lobster-pot', name: 'crab-trap', tint: [0.5, 0.47, 0.4], longest: 0.75 },
  { file: 'jerrycan', name: 'jerrycan', longest: 0.47 },
  {
    file: 'lantern-old',
    name: 'lantern',
    longest: 0.32,
    tris: 2200,
    edit: (doc) => {
      for (const m of doc.getRoot().listMaterials()) {
        // The flame: a warm glow that needs no light (the scene's light pool is fixed).
        if (/flame/i.test(m.getName())) m.setEmissiveFactor([1, 0.55, 0.18]).setBaseColorFactor([1, 0.6, 0.2, 1]);
      }
    },
  },
  { file: 'cooler-scan', name: 'cooler', tint: [0.78, 0.76, 0.7], longest: 0.6 },
  { file: 'drug-pack', name: 'bale', tint: [0.62, 0.55, 0.44], longest: 0.26 },
  { file: 'propane-rusty', name: 'propane', longest: 0.46, tris: 1800 },
  { file: 'chair-aged', name: 'chair', tint: [0.8, 0.78, 0.72], longest: 0.83 },
  { file: 'crates-barrels', name: 'tarp-crates', longest: 3.2 },
  { file: 'fishing-set', name: 'fishing-gear', tint: [0.78, 0.77, 0.74], longest: 1.6 },
];

for (const p of PROPS) {
  const doc = await io.read(path(src, `${p.file}.glb`));
  for (const m of doc.getRoot().listMeshes()) for (const prim of m.listPrimitives()) for (const k of ['TEXCOORD_1', 'TEXCOORD_2', 'TEXCOORD_3']) prim.setAttribute(k, null);
  for (const m of doc.getRoot().listMaterials()) {
    m.setMetallicFactor(0);
    m.setMetallicRoughnessTexture(null);
    m.setRoughnessFactor(Math.max(0.6, m.getRoughnessFactor()));
  }
  if (p.tint) for (const m of doc.getRoot().listMaterials()) {
    const c = m.getBaseColorFactor();
    m.setBaseColorFactor([c[0] * p.tint[0], c[1] * p.tint[1], c[2] * p.tint[2], c[3]]);
  }
  await p.edit?.(doc);
  await doc.transform(dedup(), flatten());
  const scene = doc.getRoot().listScenes()[0]!;
  const b0 = getBounds(scene);
  const size0 = Math.max(b0.max[0] - b0.min[0], b0.max[1] - b0.min[1], b0.max[2] - b0.min[2]);
  const k = p.longest / size0;
  const scale = [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, 0, 0, 0, 1] as const;
  // Bake the scale into the meshes (they are flattened, so each node's own transform is the world one).
  const seen = new Set<unknown>();
  for (const node of doc.getRoot().listNodes()) {
    let mesh = node.getMesh();
    if (!mesh) continue;
    if (seen.has(mesh)) node.setMesh((mesh = mesh.clone()));
    seen.add(mesh);
    node.setMatrix(multiply(scale, node.getMatrix() as unknown as number[]) as unknown as Parameters<typeof node.setMatrix>[0]);
    transformMesh(mesh, node.getMatrix());
    node.setMatrix([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  }
  await doc.transform(join(), weld());
  let tris = 0;
  for (const m of doc.getRoot().listMeshes()) for (const prim of m.listPrimitives()) tris += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION')!.getCount()) / 3;
  if (p.tris && tris > p.tris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: p.tris / tris, error: 0.01 }));
  await doc.transform(center({ pivot: 'below' }), textureCompress({ encoder: sharp, targetFormat: 'webp', quality: 88, resize: [p.texture ?? 512, p.texture ?? 512] }), prune());
  let after = 0;
  for (const m of doc.getRoot().listMeshes()) for (const prim of m.listPrimitives()) after += (prim.getIndices()?.getCount() ?? prim.getAttribute('POSITION')!.getCount()) / 3;
  const b = getBounds(doc.getRoot().listScenes()[0]!);
  console.log(p.name, `${tris} -> ${after} tris`, b.min.map((v) => v.toFixed(2)).join(','), b.max.map((v) => v.toFixed(2)).join(','));
  await io.write(path(out, `${p.name}.glb`), doc);
}

/** Column-major 4x4 product a * b. */
function multiply(a: readonly number[], b: readonly number[]): number[] {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let i = 0; i < 4; i++) o[c * 4 + r]! += a[i * 4 + r]! * b[c * 4 + i]!;
  return o;
}
