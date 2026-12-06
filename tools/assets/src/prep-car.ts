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
 *   decals: [{ material, ellipse: [x0, y0, x1, y1], fill, text, textColor, rotate? }]  Draw a label of our own (a word
 *       in an ellipse, in texels) over a real company's name in a colour map.
 *   cut: [{ material, box: [x0, x1, y0, y1, z0, z1] }]  Delete a maker's badge modelled as geometry: the material's
 *       triangles whose middle is inside the box (source frame).
 *   fill: [{ material, quad: [x0, x1, y, z0, z1] }]  Close a hole the original leaves: a flat, upward-facing panel of that
 *       material at height y (source frame), as a new Body part (a cowl panel under the windscreen's foot).
 *   paint: [{ material, box: [x0, x1, y0, y1, z0, z1], color }]  Paint a maker's badge out of a colour map: every
 *       texel under a triangle of that (source) material whose middle is inside the box, in the source's own frame.
 *   split: { Name: { from, uv: [[u0, v0, u1, v1], ...] | dark: n, keep? } }  Before folding, move the triangles of `from` whose middle
 *       lies in one of those texture rectangles to a copy of it named Name (lamp lenses that share the windows' map),
 *       except those whose middle is in the `keep` box (source frame: window glass that shares a lamp's texels).
 *   bake: { Target: { ao?: true, white?: '#rrggbb' } }  Burn the material's occlusion map into its colour map (ambient
 *       occlusion in the panel gaps, which colour-only cars otherwise lose), and divide by `white` (the source's
 *       flat paint colour) so painted areas come out white and take the car's instance colour as it is.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO, type Document, type Material, type Node, type Texture } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { prune, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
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

/** Texels to paint over: those under every triangle of `material` whose middle lies in `box` (the source's own frame, after its node transforms). */
interface PaintRule {
  material: string;
  box: [number, number, number, number, number, number];
  color: string;
}

/** Triangles of a source material moved to a material of their own by where they sit in its texture (u0, v0, u1, v1 rectangles). */
interface SplitRule {
  from: string;
  uv?: [number, number, number, number][];
  /**
   * Or by colour: triangles whose corners and middle all fall on texels darker than this (brightest channel, 0..1)
   * in the colour map, so a deep red paint stays put. Black vents and grilles painted into a body's map move off the paint, which a clearcoat would gloss.
   */
  dark?: number;
  /** Triangles whose middle (source world frame) is in this box stay put: window glass sharing a lamp's texture region. */
  keep?: [number, number, number, number, number, number];
}

/** A label drawn into a colour map over someone else's (a real company's name): an ellipse with text, in texels. */
interface DecalRule {
  material: string;
  /** The ellipse's bounding box, x0, y0, x1, y1 in texels. */
  ellipse: [number, number, number, number];
  fill: string;
  /** The word; leave it out to just cover the mark with `fill`. */
  text?: string;
  textColor?: string;
  /** Degrees the label is turned in the map (it reads upright on the car). */
  rotate?: number;
  /** Mirror the label in the map, for UV islands laid out mirrored ('y' flips it top to bottom). */
  flip?: 'x' | 'y';
  /** Cover a rounded rectangle instead of an ellipse (a square sticker). */
  rect?: boolean;
}

export interface PrepConfig {
  rename: [string, string][];
  /** Labels drawn over a real company's name before anything else. */
  decals?: DecalRule[];
  /** New source materials split off by texture region before folding (lamp lenses sharing the window glass's map). */
  split?: Record<string, SplitRule>;
  /** Badges and makers' marks painted out of a colour map before anything else (a maker's oval on the boot and grille). */
  paint?: PaintRule[];
  /** Makers' badges modelled as geometry: triangles of a material whose middle is in the box (source frame) are deleted. */
  cut?: { material: string; box: [number, number, number, number, number, number] }[];
  /**
   * Materials thinned by vertex clustering to this share of their triangles before anything else: tyre treads modelled
   * as thousands of separate blocks, which the pipeline's edge-collapse simplifier can't merge.
   */
  sloppy?: Record<string, number | [number, number]>;
  /**
   * Materials simplified here, to this share of their triangles, keeping their normals (meshopt's attribute-aware
   * simplifier): run import-model with --tris above the result so it doesn't simplify again. Its own pass weighs only
   * positions, which left a crew cab's panels lumpy.
   */
  simplify?: Record<string, number | [number, number]>;
  /** Flat panels closing holes in the original (source frame): see fill in the header. */
  fill?: { material: string; quad: [number, number, number, number, number] }[];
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

/** Draw a label (an ellipse with a word in it) over a material's colour map: see DecalRule. */
async function drawDecal(doc: Document, rule: DecalRule): Promise<void> {
  const texture = doc.getRoot().listMaterials().find((m) => m.getName() === rule.material)?.getBaseColorTexture();
  if (!texture) throw new Error(`decal: no colour map on ${rule.material}`);
  const image = sharp(Buffer.from(texture.getImage()!));
  const { width, height } = await image.metadata();
  const [x0, y0, x1, y1] = rule.ellipse;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const rx = (x1 - x0) / 2;
  const ry = (y1 - y0) / 2;
  const size = Math.round(ry * 0.62);
  const mirror =
    rule.flip === 'y'
      ? ` translate(0 ${2 * cy}) scale(1 -1)`
      : rule.flip === 'x'
        ? ` translate(${2 * cx} 0) scale(-1 1)`
        : '';
  const shape = rule.rect
    ? `<rect x="${x0}" y="${y0}" width="${x1 - x0}" height="${y1 - y0}" rx="${Math.min(rx, ry) * 0.2}" fill="${rule.fill}"/>`
    : `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="${rule.fill}"/>`;
  const text = rule.text
    ? `<text x="${cx}" y="${cy + size * 0.36}" font-family="DejaVu Serif" font-weight="bold" font-size="${size}" fill="${rule.textColor ?? '#ffffff'}" text-anchor="middle" textLength="${rx * 1.5}" lengthAdjust="spacingAndGlyphs">${rule.text}</text>`
    : '';
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <g transform="rotate(${rule.rotate ?? 0} ${cx} ${cy})${mirror}">${shape}${text}</g></svg>`;
  const png = await image.composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer();
  texture.setImage(new Uint8Array(png)).setMimeType('image/png');
}

/** Move the triangles of `rule.from` whose middle (in texture space) is in one of the rectangles to a copy of it named `name`. */
async function splitByUv(doc: Document, name: string, rule: SplitRule): Promise<void> {
  const source = doc.getRoot().listMaterials().find((m) => m.getName() === rule.from);
  if (!source) throw new Error(`split: no material ${rule.from}`);
  let texel: ((u: number, v: number) => number) | null = null;
  if (rule.dark !== undefined) {
    // The colour map's brightest channel, times the occlusion map where the source has one (a vent can be black there).
    const decode = async (image: Uint8Array | null | undefined) => (image ? await sharp(Buffer.from(image)).removeAlpha().raw().toBuffer({ resolveWithObject: true }) : null);
    const colour = await decode(source.getBaseColorTexture()?.getImage());
    if (!colour) throw new Error(`split: no colour map on ${rule.from}`);
    const occlusion = await decode(source.getOcclusionTexture()?.getImage());
    const at = (img: { data: Buffer; info: { width: number; height: number; channels: number } }, u: number, v: number) => {
      const x = Math.min(img.info.width - 1, Math.floor((((u % 1) + 1) % 1) * img.info.width));
      const y = Math.min(img.info.height - 1, Math.floor((((v % 1) + 1) % 1) * img.info.height));
      return (y * img.info.width + x) * img.info.channels;
    };
    texel = (u, v) => {
      const o = at(colour, u, v);
      const c = Math.max(colour.data[o]!, colour.data[o + 1]!, colour.data[o + 2]!) / 255;
      return occlusion ? (c * occlusion.data[at(occlusion, u, v)]!) / 255 : c;
    };
  }
  const target = source.clone().setName(name);
  let moved = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial() !== source) continue;
      const uv = prim.getAttribute('TEXCOORD_0');
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      if (!uv || !pos || !idx) continue;
      const keep: number[] = [];
      const take: number[] = [];
      const t = [0, 0];
      const p = [0, 0, 0];
      for (let i = 0; i + 2 < idx.getCount(); i += 3) {
        let u = 0;
        let v = 0;
        let darkCorners = true;
        let mx = 0;
        let my = 0;
        let mz = 0;
        for (let k = 0; k < 3; k++) {
          uv.getElement(idx.getScalar(i + k), t);
          u += t[0]! / 3;
          v += t[1]! / 3;
          if (texel && texel(t[0]!, t[1]!) >= rule.dark!) darkCorners = false;
          pos.getElement(idx.getScalar(i + k), p);
          mx += (m[0]! * p[0]! + m[4]! * p[1]! + m[8]! * p[2]! + m[12]!) / 3;
          my += (m[1]! * p[0]! + m[5]! * p[1]! + m[9]! * p[2]! + m[13]!) / 3;
          mz += (m[2]! * p[0]! + m[6]! * p[1]! + m[10]! * p[2]! + m[14]!) / 3;
        }
        const k = rule.keep;
        const kept = !!k && mx >= k[0] && mx <= k[1] && my >= k[2] && my <= k[3] && mz >= k[4] && mz <= k[5];
        const inside =
          !kept &&
          (texel ? darkCorners && texel(u, v) < rule.dark! : (rule.uv ?? []).some(([u0, v0, u1, v1]) => u >= u0 && u <= u1 && v >= v0 && v <= v1));
        (inside ? take : keep).push(idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2));
      }
      if (!take.length) continue;
      moved += take.length / 3;
      const part = prim.clone().setMaterial(target);
      part.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(take)));
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)));
      mesh.addPrimitive(part);
    }
  }
  console.error(`split ${name}: ${moved} triangles from ${rule.from}`);
}

/** Thin each listed material's triangles to its share by meshoptimizer's vertex clustering (see PrepConfig.sloppy). */
async function thin(doc: Document, shares: Record<string, number | [number, number]>, keepNormals = false): Promise<void> {
  await MeshoptSimplifier.ready;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const name = prim.getMaterial()?.getName() ?? '';
      const rule = shares[name];
      // A share, or [share, most error]: the error is relative to the part's size.
      const [share, error] = rule === undefined ? [undefined, 0] : typeof rule === 'number' ? [rule, 0.02] : rule;
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      if (share === undefined || !pos || !idx) continue;
      const positions = new Float32Array(pos.getCount() * 3);
      const p = [0, 0, 0];
      for (let i = 0; i < pos.getCount(); i++) positions.set(pos.getElement(i, p), i * 3);
      const indices = new Uint32Array(idx.getCount());
      for (let i = 0; i < indices.length; i++) indices[i] = idx.getScalar(i);
      const target = Math.max(3, Math.floor((indices.length * share) / 3) * 3);
      const normal = prim.getAttribute('NORMAL');
      let out: Uint32Array;
      if (keepNormals && normal) {
        const normals = new Float32Array(normal.getCount() * 3);
        for (let i = 0; i < normal.getCount(); i++) normals.set(normal.getElement(i, p), i * 3);
        [out] = MeshoptSimplifier.simplifyWithAttributes(indices, positions, 3, normals, 3, [0.6, 0.6, 0.6], null, target, error, error > 0.05 ? ['Prune'] : []);
      } else [out] = MeshoptSimplifier.simplifySloppy(indices, positions, 3, null, target, error);
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(out));
      console.error(`thin ${name}: ${indices.length / 3} -> ${out.length / 3} triangles`);
    }
  }
}

/** Add an upward-facing quad of `material` at height y over x0..x1, z0..z1 (source world frame) as a new Body part. */
function fillQuad(doc: Document, material: string, quad: [number, number, number, number, number]): void {
  const mat = doc.getRoot().listMaterials().find((m) => m.getName() === material);
  if (!mat) throw new Error(`fill: no material ${material}`);
  const [x0, x1, y, z0, z1] = quad;
  const buffer = doc.getRoot().listBuffers()[0];
  const accessor = (type: 'VEC3' | 'VEC2' | 'SCALAR', array: Float32Array | Uint32Array) => doc.createAccessor().setType(type).setArray(array).setBuffer(buffer ?? null);
  const prim = doc
    .createPrimitive()
    .setMaterial(mat)
    .setAttribute('POSITION', accessor('VEC3', new Float32Array([x0, y, z0, x1, y, z0, x1, y, z1, x0, y, z1])))
    .setAttribute('NORMAL', accessor('VEC3', new Float32Array([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0])))
    .setAttribute('TEXCOORD_0', accessor('VEC2', new Float32Array(8)))
    // Wound counter-clockwise seen from above (+Y), so the face points up.
    .setIndices(accessor('SCALAR', new Uint32Array([0, 2, 1, 0, 3, 2])));
  const node = doc.createNode(`Body_fill_${doc.getRoot().listNodes().length}`).setMesh(doc.createMesh('fill').addPrimitive(prim));
  doc.getRoot().listScenes()[0]!.addChild(node);
}

/** Delete the triangles of `material` whose middle (source world frame) is inside `box`: a badge modelled in chrome. */
function cutBox(doc: Document, material: string, box: [number, number, number, number, number, number]): void {
  const [x0, x1, y0, y1, z0, z1] = box;
  let cut = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial()?.getName() !== material) continue;
      const pos = prim.getAttribute('POSITION');
      const idx = prim.getIndices();
      if (!pos || !idx) continue;
      const keep: number[] = [];
      const p = [0, 0, 0];
      for (let i = 0; i + 2 < idx.getCount(); i += 3) {
        let mx = 0;
        let my = 0;
        let mz = 0;
        for (let k = 0; k < 3; k++) {
          pos.getElement(idx.getScalar(i + k), p);
          mx += (m[0]! * p[0]! + m[4]! * p[1]! + m[8]! * p[2]! + m[12]!) / 3;
          my += (m[1]! * p[0]! + m[5]! * p[1]! + m[9]! * p[2]! + m[13]!) / 3;
          mz += (m[2]! * p[0]! + m[6]! * p[1]! + m[10]! * p[2]! + m[14]!) / 3;
        }
        if (mx >= x0 && mx <= x1 && my >= y0 && my <= y1 && mz >= z0 && mz <= z1) cut++;
        else keep.push(idx.getScalar(i), idx.getScalar(i + 1), idx.getScalar(i + 2));
      }
      prim.setIndices(doc.createAccessor().setType('SCALAR').setArray(new Uint32Array(keep)));
    }
  }
  console.error(`cut ${material}: ${cut} triangles`);
}

/** Fill the colour-map texels under the rule's triangles with its colour (see PaintRule). */
async function paintOver(doc: Document, rule: PaintRule): Promise<void> {
  const material = doc.getRoot().listMaterials().find((m) => m.getName() === rule.material);
  const texture = material?.getBaseColorTexture();
  if (!material || !texture) throw new Error(`paint: no colour map on ${rule.material}`);
  const image = sharp(Buffer.from(texture.getImage()!));
  const { width, height } = await image.metadata();
  const w = width!;
  const h = height!;
  const px = await image.ensureAlpha().raw().toBuffer();
  const rgb = hexRgb(rule.color).map((c) => Math.round(c * 255));
  const [x0, x1, y0, y1, z0, z1] = rule.box;
  let painted = 0;
  for (const node of doc.getRoot().listNodes()) {
    const mesh = node.getMesh();
    if (!mesh) continue;
    const m = node.getWorldMatrix();
    for (const prim of mesh.listPrimitives()) {
      if (prim.getMaterial() !== material) continue;
      const pos = prim.getAttribute('POSITION')!;
      const uv = prim.getAttribute('TEXCOORD_0')!;
      const idx = prim.getIndices()!;
      const p = [0, 0, 0];
      const t = [0, 0];
      for (let i = 0; i + 2 < idx.getCount(); i += 3) {
        const corners = [0, 1, 2].map((k) => idx.getScalar(i + k));
        let mx = 0;
        let my = 0;
        let mz = 0;
        for (const c of corners) {
          pos.getElement(c, p);
          mx += (m[0]! * p[0]! + m[4]! * p[1]! + m[8]! * p[2]! + m[12]!) / 3;
          my += (m[1]! * p[0]! + m[5]! * p[1]! + m[9]! * p[2]! + m[13]!) / 3;
          mz += (m[2]! * p[0]! + m[6]! * p[1]! + m[10]! * p[2]! + m[14]!) / 3;
        }
        if (mx < x0 || mx > x1 || my < y0 || my > y1 || mz < z0 || mz > z1) continue;
        // Rasterise the triangle in texel space (wrapped into 0..1), a texel's middle inside it, one texel of margin.
        const q = corners.map((c) => {
          uv.getElement(c, t);
          return [(((t[0]! % 1) + 1) % 1) * w, (((t[1]! % 1) + 1) % 1) * h];
        });
        const minX = Math.max(0, Math.floor(Math.min(...q.map((v) => v[0]!))) - 1);
        const maxX = Math.min(w - 1, Math.ceil(Math.max(...q.map((v) => v[0]!))) + 1);
        const minY = Math.max(0, Math.floor(Math.min(...q.map((v) => v[1]!))) - 1);
        const maxY = Math.min(h - 1, Math.ceil(Math.max(...q.map((v) => v[1]!))) + 1);
        const area = (a: number[], b: number[], c: number[]): number => (b[0]! - a[0]!) * (c[1]! - a[1]!) - (b[1]! - a[1]!) * (c[0]! - a[0]!);
        const total = area(q[0]!, q[1]!, q[2]!);
        if (Math.abs(total) < 1e-9) continue;
        for (let y = minY; y <= maxY; y++) for (let x = minX; x <= maxX; x++) {
          const s = [x + 0.5, y + 0.5];
          const a = area(q[1]!, q[2]!, s) / total;
          const b = area(q[2]!, q[0]!, s) / total;
          const c = 1 - a - b;
          const margin = -1.5 / Math.sqrt(Math.abs(total));
          if (a < margin || b < margin || c < margin) continue;
          const o = (y * w + x) * 4;
          px[o] = rgb[0]!;
          px[o + 1] = rgb[1]!;
          px[o + 2] = rgb[2]!;
          painted++;
        }
      }
    }
  }
  const png = await sharp(px, { raw: { width: w, height: h, channels: 4 } }).png().toBuffer();
  texture.setImage(new Uint8Array(png)).setMimeType('image/png');
  console.error(`paint ${rule.material}: ${painted} texels`);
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
  for (const rule of config.decals ?? []) await drawDecal(doc, rule);
  for (const rule of config.paint ?? []) await paintOver(doc, rule);
  for (const rule of config.cut ?? []) cutBox(doc, rule.material, rule.box);
  if (config.sloppy) await thin(doc, config.sloppy);
  if (config.simplify) {
    await doc.transform(weld());
    await thin(doc, config.simplify, true);
  }
  for (const rule of config.fill ?? []) fillQuad(doc, rule.material, rule.quad);
  for (const [name, rule] of Object.entries(config.split ?? {})) await splitByUv(doc, name, rule);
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
