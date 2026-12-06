/**
 * Get a downloaded car ready for `import-model --car`: name its parts the way the car layout expects and fold its many
 * materials into the few the fleet draws (every material is another draw per car style, and per axle for a wheel's).
 * This renames, regroups and re-tints someone else's model; nothing is modelled here. The steps for each car are in a
 * JSON file under tools/assets/cars/, so a conversion can be run again from the downloaded original:
 *
 *   tsx src/prep-car.ts <in.glb> <out.glb> <cars/name.json>
 *
 * The config:
 *   rename: [[pattern, name], ...]  Each mesh node takes the name of the first rule whose pattern (a case-insensitive
 *       regex) matches the node or any of its ancestors (rules in order), numbered `${name}_${n}`. The name DROP removes
 *       the mesh (engine, suspension, door cards). Names follow import-model's car layout: Wheel_FL..Wheel_RR for each
 *       wheel's tyre and rim, Seat and Steering_wheel for the parts the driver's fit is measured from.
 *   materials: { Target: { from: [names], color?: '#rrggbb', alpha?: n, metal?: n, rough?: n, texture?: bool,
 *       blend?: bool } }  Every primitive drawn with one of `from` is drawn with Target instead: the first source's
 *       material renamed, its colour texture kept only when `texture` is true, and the given factors set.
 *       Materials no rule names are left alone, and listed at the end so a forgotten one shows.
 *   bake: { Target: { ao?: true, white?: '#rrggbb' } }  Burn the material's occlusion map into its colour map (ambient
 *       occlusion in the panel gaps, which colour-only cars otherwise lose), and divide by `white` (the source's
 *       flat paint colour) so painted areas come out white and take the car's instance colour as it is.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO, type Material, type Node, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune } from '@gltf-transform/functions';
import sharp from 'sharp';

interface MaterialRule {
  from: string[];
  color?: string;
  alpha?: number;
  metal?: number;
  rough?: number;
  texture?: boolean;
  blend?: boolean;
}

export interface PrepConfig {
  rename: [string, string][];
  materials: Record<string, MaterialRule>;
  bake?: Record<string, { ao?: boolean; white?: string }>;
}

const toLinear = (c: number): number => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const hexRgb = (hex: string): number[] => [0, 2, 4].map((i) => parseInt(hex.replace('#', '').slice(i, i + 2), 16) / 255);

async function bakeAo(base: Texture | null, occlusion: Texture | null, white: number[]): Promise<Buffer | null> {
  if (!occlusion) return null;
  const ao = sharp(Buffer.from(occlusion.getImage()!));
  const { width, height } = await ao.metadata();
  const w = width!;
  const h = height!;
  const aoPx = await ao.removeAlpha().raw().toBuffer();
  const aoChannels = aoPx.length / (w * h);
  const basePx = base ? await sharp(Buffer.from(base.getImage()!)).resize(w, h).removeAlpha().raw().toBuffer() : null;
  const out = Buffer.alloc(w * h * 3);
  for (let i = 0; i < w * h; i++) {
    const occ = aoPx[i * aoChannels]! / 255;
    for (let c = 0; c < 3; c++) {
      const b = basePx ? basePx[i * 3 + c]! / 255 / white[c]! : 1;
      out[i * 3 + c] = Math.round(Math.min(1, b * occ) * 255);
    }
  }
  return sharp(out, { raw: { width: w, height: h, channels: 3 } }).png().toBuffer();
}

export async function prepCar(input: Uint8Array, config: PrepConfig): Promise<Uint8Array> {
  const io = new NodeIO().registerExtensions(ALL_EXTENSIONS);
  const doc = await io.readBinary(input);
  const root = doc.getRoot();
  const rules = config.rename.map(([p, name]) => [new RegExp(p, 'i'), name] as const);
  const counts = new Map<string, number>();
  const dropped = new Set<string>();
  for (const node of root.listNodes()) {
    if (!node.getMesh()) continue;
    const path: string[] = [];
    for (let n: Node | null = node; n; n = n.getParentNode()) path.push(n.getName());
    const name = rules.find(([re]) => path.some((p) => re.test(p)))?.[1] ?? null;
    if (!name) continue;
    if (name === 'DROP') {
      dropped.add(node.getName());
      node.setMesh(null);
      continue;
    }
    const k = counts.get(name) ?? 0;
    counts.set(name, k + 1);
    node.setName(`${name}_${k}`);
  }
  // A material's maps are baked before its sources are folded together.
  const byName = new Map(root.listMaterials().map((m) => [m.getName(), m] as const));
  const made = new Map<string, Material>();
  for (const [target, rule] of Object.entries(config.materials)) {
    const first = rule.from.map((n) => byName.get(n)).find((m) => m);
    if (!first) {
      console.error(`materials: none of ${rule.from.join(', ')} for ${target}`);
      continue;
    }
    const m = first.clone().setName(target);
    for (const ext of m.listExtensions()) m.setExtension(ext.extensionName, null);
    const bake = config.bake?.[target];
    if (bake?.ao) {
      const white = bake.white ? hexRgb(bake.white) : [1, 1, 1];
      const png = await bakeAo(first.getBaseColorTexture(), first.getOcclusionTexture() ?? first.getMetallicRoughnessTexture(), white);
      if (png) m.setBaseColorTexture(doc.createTexture(`${target}_ao`).setImage(new Uint8Array(png)).setMimeType('image/png'));
    }
    if (!rule.texture && !bake?.ao) m.setBaseColorTexture(null);
    m.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
    const rgb = rule.color ? hexRgb(rule.color).map(toLinear) : m.getBaseColorFactor().slice(0, 3);
    m.setBaseColorFactor([rgb[0]!, rgb[1]!, rgb[2]!, rule.alpha ?? m.getBaseColorFactor()[3]!]);
    if (rule.metal !== undefined) m.setMetallicFactor(rule.metal);
    if (rule.rough !== undefined) m.setRoughnessFactor(rule.rough);
    if (rule.blend !== undefined) m.setAlphaMode(rule.blend ? 'BLEND' : 'OPAQUE');
    made.set(target, m);
  }
  const unmapped = new Set<string>();
  for (const mesh of root.listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const name = prim.getMaterial()?.getName() ?? '';
      const target = Object.entries(config.materials).find(([, r]) => r.from.includes(name))?.[0];
      if (target && made.has(target)) prim.setMaterial(made.get(target)!);
      else if (mesh.listParents().some((p) => (p as Node).getMesh?.() === mesh)) unmapped.add(name);
    }
  }
  await doc.transform(prune({ keepLeaves: true }));
  if (unmapped.size) console.error(`left as they were: ${[...unmapped].join(', ')}`);
  console.error(`dropped ${dropped.size} meshes; parts: ${[...counts].map(([n, k]) => `${n} ${k}`).join(', ')}`);
  return io.writeBinary(doc);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [input, output, configPath] = process.argv.slice(2);
  if (!input || !output || !configPath) throw new Error('usage: prep-car <in.glb> <out.glb> <cars/name.json>');
  const config = JSON.parse(readFileSync(configPath, 'utf8')) as PrepConfig;
  writeFileSync(output, await prepCar(readFileSync(input), config));
}
