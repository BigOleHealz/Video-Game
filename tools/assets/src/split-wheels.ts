/**
 * Cut a downloaded vehicle's wheels out into their own nodes, for a model whose wheels are merged into its material
 * meshes. Every triangle whose centre lies inside a wheel's cylinder (an axle along X through the given hub, the
 * given radius, and outboard of `inner` metres from the middle) moves to a node named `Wheel_XX`, so import-model's
 * `--car` layout puts it under a hub pivot. Positions are in the source's world space (after its node transforms).
 *
 *   tsx src/split-wheels.ts <in.glb> <out.glb> --hub FL:x,y,z --hub FR:x,y,z --hub RL:x,y,z --hub RR:x,y,z --radius r [--inner x] [--half-width w]
 *
 * Used for the Humvee (assets/models/military/humvee-m998-credits.txt has the exact command).
 */
import { NodeIO, type Node } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';

const args = process.argv.slice(2);
const [input, output] = args;
if (!input || !output) throw new Error('usage: split-wheels <in.glb> <out.glb> --hub FL:x,y,z ... --radius r');
const hubs: { corner: string; at: number[] }[] = [];
let radius = 0;
let inner = 0;
let halfWidth = Infinity;
for (let i = 2; i < args.length; i++) {
  if (args[i] === '--hub') {
    const [corner, at] = args[++i]!.split(':');
    hubs.push({ corner: corner!, at: at!.split(',').map(Number) });
  } else if (args[i] === '--radius') radius = Number(args[++i]);
  else if (args[i] === '--inner') inner = Number(args[++i]);
  else if (args[i] === '--half-width') halfWidth = Number(args[++i]);
}

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(input);
const root = doc.getRoot();
const scene = root.listScenes()[0]!;
const buffer = root.listBuffers()[0]!;

function worldPos(m: number[], v: number[]): number[] {
  return [0, 1, 2].map((r) => m[r]! * v[0]! + m[4 + r]! * v[1]! + m[8 + r]! * v[2]! + m[12 + r]!);
}

const moved = new Map<string, number>();
for (const node of root.listNodes()) {
  const mesh = node.getMesh();
  if (!mesh) continue;
  const world = node.getWorldMatrix() as unknown as number[];
  for (const prim of mesh.listPrimitives()) {
    const pos = prim.getAttribute('POSITION')!;
    const indices = prim.getIndices();
    if (!indices) continue;
    const idx = Array.from(indices.getArray()!, Number);
    const keep: number[] = [];
    const cut = new Map<string, number[]>();
    const v = [0, 0, 0];
    for (let t = 0; t < idx.length; t += 3) {
      const c = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
        pos.getElement(idx[t + k]!, v);
        const w = worldPos(world, v);
        for (let a = 0; a < 3; a++) c[a]! += w[a]! / 3;
      }
      const hub = Math.abs(c[0]!) > inner && Math.abs(c[0]!) < halfWidth ? hubs.find((h) => Math.sign(h.at[0]!) === Math.sign(c[0]!) && Math.hypot(c[1]! - h.at[1]!, c[2]! - h.at[2]!) < radius) : undefined;
      if (hub) cut.set(hub.corner, [...(cut.get(hub.corner) ?? []), idx[t]!, idx[t + 1]!, idx[t + 2]!]);
      else keep.push(idx[t]!, idx[t + 1]!, idx[t + 2]!);
    }
    if (!cut.size) continue;
    prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)).setBuffer(buffer));
    for (const [corner, tris] of cut) {
      // Its own vertices (only those it uses), so baking and re-centring it leave the body's alone.
      const remap = new Map<number, number>();
      for (const i of tris) if (!remap.has(i)) remap.set(i, remap.size);
      const part = doc.createPrimitive().setMaterial(prim.getMaterial()).setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(tris.map((i) => remap.get(i)!))).setBuffer(buffer));
      for (const semantic of prim.listSemantics()) {
        const src = prim.getAttribute(semantic)!;
        const size = src.getElementSize();
        const out = new Float32Array(remap.size * size);
        const el: number[] = [];
        for (const [from, to] of remap) {
          src.getElement(from, el);
          for (let k = 0; k < size; k++) out[to * size + k] = el[k]!;
        }
        part.setAttribute(semantic, doc.createAccessor().setType(src.getType()).setArray(out).setBuffer(buffer));
      }
      const wheel: Node = doc.createNode(`Wheel_${corner}_${moved.get(corner) ?? 0}`).setMesh(doc.createMesh(`Wheel_${corner}`).addPrimitive(part));
      wheel.setMatrix(world as unknown as Parameters<Node['setMatrix']>[0]);
      scene.addChild(wheel);
      moved.set(corner, (moved.get(corner) ?? 0) + 1);
    }
  }
}
for (const h of hubs) if (!moved.get(h.corner)) throw new Error(`no triangles found for wheel ${h.corner}`);
await io.write(output, doc);
console.log('wheel parts', Object.fromEntries(moved));
