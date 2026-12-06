/**
 * Cut a tank model (prepared by import-model: world space, metres, nose on -Z, tracks on y = 0) into the parts the
 * client moves: the hull (everything that stays put, tracks included), the turret on a node at the centre of its
 * ring, and the gun on a node at its trunnions, under the turret. The model is also moved along Z so the hull's
 * middle sits on the origin (the physics box's centre).
 *
 * A connected piece lying wholly inside the gun box goes with the gun. Otherwise a triangle goes with the turret when
 * all three of its corners are at or above the ring plane and inside the turret's plan; the rest is hull. The tracks'
 * material (`--track-material`) always stays with the hull.
 *
 *   tsx src/split-tank.ts <in.glb> <out.glb> --ring-y 1.545 --ring-z 0.955 --plan x,z0,z1 --gun-box x,y0,z1
 *                         --trunnion y,z --track-material Name [--centre-z c]
 *
 * --plan x,z0,z1: the turret's plan, |x| < x and z0 < z < z1. --gun-box x,y0,z1: a piece goes with the gun when it
 * lies within |x| < x, y >= y0 and z < z1. --trunnion y,z: the gun's pivot. --centre-z: the hull's middle (moved to
 * z = 0; every other Z argument is in the input's frame). Used for the M1 Abrams (see its credits file).
 */
import { NodeIO, type Accessor, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';

const args = process.argv.slice(2);
const [input, output] = args;
if (!input || !output) throw new Error('usage: split-tank <in.glb> <out.glb> --ring-y y --ring-z z --plan x,z0,z1 --gun-box x,y0,z1 --trunnion y,z --track-material Name');
const opt = new Map<string, number[] | string>();
for (let i = 2; i < args.length; i += 2) opt.set(args[i]!.replace(/^--/, ''), args[i] === '--track-material' ? args[i + 1]! : args[i + 1]!.split(',').map(Number));
const num = (k: string): number[] => {
  const v = opt.get(k);
  if (!Array.isArray(v)) throw new Error(`--${k} is required`);
  return v;
};
const [ringY] = num('ring-y') as [number];
const [ringZ] = num('ring-z') as [number];
const [planX, planZ0, planZ1] = num('plan') as [number, number, number];
const [gunX, gunY0, gunZ1] = num('gun-box') as [number, number, number];
const [trunY, trunZ] = num('trunnion') as [number, number];
const centreZ = opt.has('centre-z') ? num('centre-z')[0]! : 0;
const trackMaterial = String(opt.get('track-material') ?? '');

type Part = 'hull' | 'turret' | 'gun';
const ORIGIN: Record<Part, [number, number, number]> = { hull: [0, 0, centreZ], turret: [0, ringY, ringZ], gun: [0, trunY, trunZ] };

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();
const scene = root.listScenes()[0]!;
const buffer = root.listBuffers()[0]!;

/** Each triangle's part, for one primitive. */
function classify(prim: Primitive): Part[] {
  const pos = prim.getAttribute('POSITION')!;
  const idx = prim.getIndices()!.getArray()!;
  const tris = idx.length / 3;
  const parts: Part[] = new Array<Part>(tris).fill('hull');
  if (prim.getMaterial()?.getName() === trackMaterial) return parts;
  // Connected pieces: corners joined by index or by an exact shared position.
  const n = pos.getCount();
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]!]!;
    return a;
  };
  const seen = new Map<string, number>();
  const v = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    pos.getElement(i, v);
    const key = v.map((x) => x.toFixed(4)).join();
    const other = seen.get(key);
    if (other === undefined) seen.set(key, i);
    else parent[find(i)] = find(other);
  }
  for (let t = 0; t < tris; t++) {
    const a = find(idx[t * 3]!);
    parent[find(idx[t * 3 + 1]!)] = a;
    parent[find(idx[t * 3 + 2]!)] = a;
  }
  const box = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    pos.getElement(i, v);
    const r = find(i);
    const b = box.get(r) ?? [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    for (let k = 0; k < 3; k++) {
      b[k * 2] = Math.min(b[k * 2]!, v[k]!);
      b[k * 2 + 1] = Math.max(b[k * 2 + 1]!, v[k]!);
    }
    box.set(r, b);
  }
  const inGun = (b: number[]): boolean => Math.max(Math.abs(b[0]!), Math.abs(b[1]!)) < gunX && b[2]! >= gunY0 && b[5]! < gunZ1;
  const inTurret = (p: number[]): boolean => p[1]! >= ringY && Math.abs(p[0]!) < planX && p[2]! > planZ0 && p[2]! < planZ1;
  const c = [0, 0, 0];
  for (let t = 0; t < tris; t++) {
    if (inGun(box.get(find(idx[t * 3]!))!)) {
      parts[t] = 'gun';
      continue;
    }
    let all = true;
    for (let k = 0; k < 3 && all; k++) {
      pos.getElement(idx[t * 3 + k]!, c);
      all = inTurret(c);
    }
    if (all) parts[t] = 'turret';
  }
  return parts;
}

/** A copy of `prim` holding only the triangles of `part`, its positions moved to that part's origin. */
function extract(prim: Primitive, parts: Part[], part: Part): Primitive | null {
  const idx = prim.getIndices()!.getArray()!;
  const keep: number[] = [];
  for (let t = 0; t < parts.length; t++) if (parts[t] === part) keep.push(idx[t * 3]!, idx[t * 3 + 1]!, idx[t * 3 + 2]!);
  if (!keep.length) return null;
  const remap = new Map<number, number>();
  const order: number[] = [];
  const indices = keep.map((i) => {
    let j = remap.get(i);
    if (j === undefined) {
      j = order.length;
      remap.set(i, j);
      order.push(i);
    }
    return j;
  });
  const out = doc.createPrimitive().setMaterial(prim.getMaterial());
  for (const semantic of prim.listSemantics()) {
    const src = prim.getAttribute(semantic)!;
    const size = src.getElementSize();
    const array = new Float32Array(order.length * size);
    const el: number[] = [];
    order.forEach((i, j) => {
      src.getElement(i, el);
      if (semantic === 'POSITION') for (let k = 0; k < 3; k++) el[k]! -= ORIGIN[part][k]!;
      array.set(el.slice(0, size), j * size);
    });
    out.setAttribute(semantic, doc.createAccessor().setType(src.getType()).setArray(array).setBuffer(buffer) as Accessor);
  }
  out.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(indices)).setBuffer(buffer));
  return out;
}

const meshes: Record<Part, ReturnType<typeof doc.createMesh>> = { hull: doc.createMesh('Hull'), turret: doc.createMesh('Turret'), gun: doc.createMesh('Gun') };
const counts: Record<Part, number> = { hull: 0, turret: 0, gun: 0 };
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  for (const prim of mesh.listPrimitives()) {
    const parts = classify(prim);
    for (const part of ['hull', 'turret', 'gun'] as const) {
      const p = extract(prim, parts, part);
      if (!p) continue;
      meshes[part].addPrimitive(p);
      counts[part] += p.getIndices()!.getCount() / 3;
    }
  }
  node.setMesh(null);
  node.detach();
  node.dispose();
}
const hull = doc.createNode('Hull').setMesh(meshes.hull);
// The turret's node at its ring (relative to the hull's middle), the gun's at its trunnions (relative to the ring).
const turret = doc.createNode('Turret').setMesh(meshes.turret).setTranslation([0, ringY, ringZ - centreZ]);
const gun = doc.createNode('Gun').setMesh(meshes.gun).setTranslation([0, trunY - ringY, trunZ - ringZ]);
turret.addChild(gun);
scene.addChild(hull).addChild(turret);
await doc.transform(prune());
await io.write(output, doc);
console.log(`hull ${counts.hull}, turret ${counts.turret}, gun ${counts.gun} triangles -> ${output}`);
