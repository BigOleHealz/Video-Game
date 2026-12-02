/**
 * One-off: builds assets/models/dog/pitbull.glb from Joseph.AD's "PitBull" (CC BY 4.0, see
 * assets/models/dog/pitbull-credits.txt), a rigged and animated dog: 12.9k triangles in five meshes on one material and
 * one 52-joint skin, with eight clips. Kept as it is apart from:
 *
 * - the five meshes joined into one (one draw per dog instead of five);
 * - the clips renamed from "Armature.008|IDdle" and the like to idle, walk, run, bark, sit and eat (die and stand-up
 *   dropped: a dog that goes down is a ragdoll), and the tangents dropped;
 * - their keyframes thinned (resampled: keys a straight line through their neighbours dropped) and the tracks that
 *   hold a bone at rest the whole clip dropped (scale, and position on nearly every bone), most of the file's size.
 *
 * The client scales it (the source stands about 2 units tall at the head) and turns it nose to -Z.
 *
 *   tsx src/make-dog.ts <source.glb>
 */
import { resolve } from 'node:path';
import { Logger, NodeIO, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, prune, resample } from '@gltf-transform/functions';

const source = process.argv[2];
if (!source) throw new Error('usage: make-dog.ts <source.glb>');
const out = resolve(import.meta.dirname, '../../../assets/models/dog/pitbull.glb');

const NAMES: Record<string, string> = { IDdle: 'idle', Walkl: 'walk', Run: 'run', Bark: 'bark', Sit: 'sit', Eat: 'eat' };
/** Not needed: a dog that goes down is a ragdoll, and gets up by blending back into its clips. */
const DROP = new Set(['Die', 'Stand up']);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
const doc = await io.read(source);
doc.setLogger(new Logger(Logger.Verbosity.WARN));
const root = doc.getRoot();
for (const a of root.listAnimations()) {
  const name = a.getName().split('|').pop()!;
  if (DROP.has(name)) {
    a.dispose();
    continue;
  }
  const to = NAMES[name];
  if (!to) throw new Error(`unexpected clip ${a.getName()}`);
  a.setName(to);
}

// Join every skinned primitive into the first: they share the material and the skin, and their nodes sit under the same
// parent with identity transforms, so the vertices can be appended as they are.
const nodes = root.listNodes().filter((n) => n.getMesh() && n.getSkin());
const skin = nodes[0]!.getSkin()!;
for (const n of nodes) {
  if (n.getSkin() !== skin) throw new Error('more than one skin');
  const m = n.getMatrix();
  if (m.some((v, i) => Math.abs(v - (i % 5 === 0 ? 1 : 0)) > 1e-6)) throw new Error(`node ${n.getName()} is transformed`);
  if (n.getParentNode() !== nodes[0]!.getParentNode()) throw new Error('meshes under different parents');
}
const prims: Primitive[] = nodes.flatMap((n) => n.getMesh()!.listPrimitives());
const material = prims[0]!.getMaterial();
if (prims.some((p) => p.getMaterial() !== material)) throw new Error('more than one material');
// Tangents dropped: the normal map works from screen-space derivatives without them (a fifth of the vertex data).
const semantics = prims[0]!.listSemantics().filter((s) => s !== 'TANGENT');
const target = prims[0]!;
const merged: Record<string, number[]> = {};
const sizes: Record<string, number> = {};
const index: number[] = [];
let base = 0;
for (const p of prims) {
  for (const s of semantics) {
    const a = p.getAttribute(s);
    if (!a) throw new Error(`primitive missing ${s}`);
    sizes[s] = a.getElementSize();
    (merged[s] ??= []).push(...Array.from(a.getArray() as ArrayLike<number>));
  }
  const ix = p.getIndices()!.getArray()!;
  for (let i = 0; i < ix.length; i++) index.push(ix[i]! + base);
  base += p.getAttribute('POSITION')!.getCount();
}
for (const s of semantics) {
  const a = target.getAttribute(s)!;
  const Ctor = (a.getArray() as unknown as { constructor: new (n: number[]) => ArrayLike<number> }).constructor;
  a.setArray(new Ctor(merged[s]!) as never);
}
target.getIndices()!.setArray(base > 65535 ? new Uint32Array(index) : new Uint16Array(index));
target.getAttribute('TANGENT')?.dispose();
for (const n of nodes.slice(1)) n.dispose();
// Tracks that hold a bone at its rest value the whole clip (scale everywhere, position on nearly every bone: they
// only turn) are dropped; the bone stays at rest without them.
for (const a of root.listAnimations()) {
  for (const c of a.listChannels()) {
    const path = c.getTargetPath();
    const node = c.getTargetNode();
    const sampler = c.getSampler();
    if (!node || !sampler || (path !== 'scale' && path !== 'translation')) continue;
    const rest = path === 'scale' ? node.getScale() : node.getTranslation();
    const out = sampler.getOutput()!.getArray()!;
    let still = true;
    for (let i = 0; i < out.length && still; i++) if (Math.abs(out[i]! - rest[i % 3]!) > 1e-4 * Math.max(1, Math.abs(rest[i % 3]!))) still = false;
    if (!still) continue;
    c.dispose();
    if (!sampler.listParents().some((p) => p.propertyType === 'AnimationChannel')) sampler.dispose();
  }
}
await doc.transform(resample({ tolerance: 1e-4 }), prune(), dedup());
await io.write(out, doc);
console.log(`wrote ${out}: ${base} vertices, ${index.length / 3} triangles, clips ${root.listAnimations().map((a) => a.getName()).join(', ')}`);
