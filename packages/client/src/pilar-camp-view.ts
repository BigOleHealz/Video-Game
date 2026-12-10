import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, mx_noise_float, positionWorld, vec3 } from 'three/tsl';
import { CAMP_BOUNDS, CAMP_SHAPE, CAYO_PILAR_ROADS, CampKind, CHEETAH, PILAR_CAMP, PILAR_RAMP_ROADS, type CampItem } from '@game/shared';
import type { AssetLibrary } from './assets';
import { carBounds } from './car-fleet';
import { CHEETAH_STYLE, type CarStyle } from './car-styles';

/**
 * The camp under the highway on Cayo Pilar (shared world/pilar-camp.ts has the layout and colliders): dome tents and
 * tarp lean-tos round fires in oil drums, mattresses, dumped sofas, loaded shopping carts, pallets for firewood, trash
 * bags, stains and litter, and the cars left to rot between the piers.
 *
 * Everything but the cars is built here in code, vertex-coloured (a world-space mottle wears it down) and merged into
 * a mesh per 120 m stretch, each hidden past the draw distance: one draw a stretch, none from across the bay. The cars
 * are the traffic models already loaded for the tier, stripped of their glass, faded and sat low on flat tyres: one
 * instanced mesh per model part, only the cars within reach drawn. The drums' fires go into the flame sheets
 * (fire-sheets.ts) through `flames`.
 */

type Rgb = [number, number, number];
const lin = (c: number): Rgb => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255].map((v) => v ** 2.2) as Rgb;

/** Paints `g` (made non-indexed, uvs dropped) one colour, with `glow` (the embers' share of light) on every vertex. */
function part(g: THREE.BufferGeometry, color: number, glow = 0): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g;
  if (out !== g) g.dispose();
  out.deleteAttribute('uv');
  if (!out.getAttribute('normal')) out.computeVertexNormals();
  const n = out.getAttribute('position').count;
  const [r, gr, b] = lin(color);
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([r, gr, b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(n).fill(glow), 1));
  return out;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry =>
  part(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

/** A small hash of (i, k) to 0..1, so each item's details come out the same everywhere. */
const hash = (i: number, k: number): number => {
  let h = Math.imul((i * 7919) ^ (k * 104729) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};
const pick = <T,>(list: readonly T[], v: number): T => list[Math.min(list.length - 1, Math.floor(v * list.length))]!;

/** Faded fabrics and plastics: sun-bleached, rained on, a season or more outdoors. */
const TENT_COLOURS = [0x3f5b74, 0x4b6649, 0x6f6a5e, 0x8e5c37, 0x6e3c36, 0x6a6448, 0x4a4f5c];
const TARP_COLOURS = [0x2f5c86, 0x356a8f, 0x5d5a3a, 0x7b6a4c];
const BAG_COLOURS = [0x161616, 0x1e231c, 0x2a2a2c, 0xb3b1a6, 0x3a4a63];
const WOOD = [0x8a7152, 0x7a6448, 0x96805e];
const RUST = [0x6b3a22, 0x5a3422, 0x3c4a58, 0x2d2b28, 0x7a5a2a];
const SOFA = [0x5a4636, 0x55583c, 0x5a2d2c, 0x6b6253];
const LITTER = [0xd8d4c8, 0xa8a49a, 0x3d6b3a, 0x6b4a2a, 0xb0362e, 0x2d5d9a, 0xc9c3a6];

/** One item's parts in its own frame (y up, facing -Z), before it is turned and set in place. */
function itemParts(c: CampItem, i: number): THREE.BufferGeometry[] {
  const s = CAMP_SHAPE[c.kind];
  const h = (k: number) => hash(i, k);
  const out: THREE.BufferGeometry[] = [];
  switch (c.kind) {
    case CampKind.Tent: {
      const colour = pick(TENT_COLOURS, c.v);
      out.push(part(new THREE.SphereGeometry(1, 10, 4, 0, Math.PI * 2, 0, Math.PI / 2).scale(s.hx * 0.95, s.h, s.hz * 0.95), colour));
      // The zipped door on the side facing the fire, and a darker stain of mud along the hem.
      out.push(box(0.66, 0.82, 0.04, 0, 0.42, -s.hz * 0.83, 0x1c1d1f));
      // A blue tarp thrown over the top against the rain, on some.
      if (h(1) > 0.55) out.push(part(new THREE.BoxGeometry(1.7, 0.03, 1.3).rotateZ((h(2) - 0.5) * 0.5).rotateY(h(3) * 0.8).translate(0, s.h * 0.93, 0.1), pick(TARP_COLOURS, h(4))));
      // A pair of shoes or a bucket out front.
      out.push(box(0.28, 0.1, 0.12, 0.35, 0.05, -s.hz - 0.25, 0x2a2622));
      break;
    }
    case CampKind.Tarp: {
      const colour = pick(TARP_COLOURS, c.v);
      // The pallet floor and a sleeping bag on it.
      out.push(box(2.6, 0.13, 2.0, 0, 0.065, 0.05, pick(WOOD, h(1))));
      out.push(box(0.8, 0.14, 1.8, (h(2) - 0.5) * 0.8, 0.2, 0.1, pick(TENT_COLOURS, h(3))));
      // Two poles at the front (towards the fire), the tarp sloping from their tops back to the ground, a stone on its foot.
      for (const x of [-1.4, 1.4]) out.push(part(new THREE.CylinderGeometry(0.03, 0.035, s.h, 5).translate(x, s.h / 2, -1.1), 0x5a5048));
      const run = Math.hypot(2.3, s.h - 0.1);
      out.push(part(new THREE.BoxGeometry(3.0, 0.025, run).rotateX(Math.atan2(s.h - 0.1, 2.3)).translate(0, s.h / 2 + 0.05, 0.05), colour));
      out.push(box(0.45, 0.2, 0.3, 1.1, 0.1, 1.2, 0x5b5852));
      break;
    }
    case CampKind.Drum: {
      out.push(part(new THREE.CylinderGeometry(0.29, 0.29, 0.86, 12, 1, true).translate(0, 0.43, 0), pick(RUST, c.v)));
      for (const y of [0.29, 0.58]) out.push(part(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 12, 1, true).translate(0, y, 0), pick(RUST, h(1))));
      // Holes punched round the bottom for the draught are too small to see; the top is the fire's bed: charred wood
      // and embers glowing in the open drum, sticks poking up out of it. Cold drums have a lid of soot and rain.
      if (c.fire) {
        out.push(part(new THREE.CircleGeometry(0.28, 10).rotateX(-Math.PI / 2).translate(0, 0.78, 0), 0x40160a, 1));
        out.push(part(new THREE.CylinderGeometry(0.285, 0.285, 0.1, 12, 1, true).translate(0, 0.81, 0), 0x0e0c0a));
        for (let k = 0; k < 3; k++) out.push(part(new THREE.BoxGeometry(0.05, 0.5, 0.05).rotateZ((h(k + 4) - 0.5) * 0.9).translate((h(k + 7) - 0.5) * 0.3, 0.85, (h(k + 9) - 0.5) * 0.3), 0x221a14));
      } else out.push(part(new THREE.CircleGeometry(0.29, 12).rotateX(-Math.PI / 2).translate(0, 0.86, 0), 0x191715));
      break;
    }
    case CampKind.Trash: {
      const bags = 4 + Math.floor(h(1) * 4);
      for (let k = 0; k < bags; k++) {
        const r = 0.24 + h(k + 2) * 0.14;
        out.push(part(new THREE.IcosahedronGeometry(1, 0).scale(r, r * 0.8, r * 1.1).translate((h(k + 20) - 0.5) * s.hx * 1.6, r * 0.7 + (k > 3 ? 0.25 : 0), (h(k + 40) - 0.5) * s.hz * 1.6), pick(BAG_COLOURS, h(k + 60))));
      }
      out.push(box(0.4, 0.3, 0.35, s.hx * 0.6, 0.15, -s.hz * 0.4, 0x8f7350));
      break;
    }
    case CampKind.Mattress: {
      out.push(box(s.hx * 2, s.h, s.hz * 2, 0, s.h / 2, 0, pick([0xb3a88c, 0x9e9a8a, 0x8c8a7d], c.v)));
      // A stain soaked in, and a blanket thrown on most.
      out.push(box(0.5, 0.01, 0.6, (h(1) - 0.5) * 0.3, s.h + 0.004, (h(2) - 0.5) * 0.8, 0x6b5e45));
      if (h(3) > 0.3) out.push(part(new THREE.BoxGeometry(s.hx * 2.1, 0.05, s.hz * 1.1).rotateY((h(4) - 0.5) * 0.4).translate(0, s.h + 0.03, s.hz * 0.35), pick(TENT_COLOURS, h(5))));
      break;
    }
    case CampKind.Sofa: {
      const col = pick(SOFA, c.v);
      out.push(box(s.hx * 2, 0.42, s.hz * 2, 0, 0.21, 0, col));
      out.push(box(s.hx * 2, 0.45, 0.22, 0, 0.62, s.hz - 0.11, col));
      for (const x of [-1, 1]) out.push(box(0.2, 0.22, s.hz * 2, x * (s.hx - 0.1), 0.53, 0, col));
      // A torn cushion, and a blanket.
      out.push(box(0.8, 0.14, 0.6, -0.45, 0.49, -0.05, 0x3a2f27));
      if (h(1) > 0.4) out.push(box(0.9, 0.06, 0.8, 0.45, 0.46, 0.05, pick(TENT_COLOURS, h(2))));
      break;
    }
    case CampKind.Cart: {
      const metal = 0x8d9295;
      const [w, d, y0, y1] = [s.hx * 2 * 0.95, s.hz * 2 * 0.95, 0.42, 0.95];
      // The basket's edges (wire, drawn as thin rails), the handle and the wheels.
      for (const y of [y0, y1]) {
        out.push(box(w, 0.02, 0.02, 0, y, -d / 2, metal), box(w, 0.02, 0.02, 0, y, d / 2, metal));
        out.push(box(0.02, 0.02, d, -w / 2, y, 0, metal), box(0.02, 0.02, d, w / 2, y, 0, metal));
      }
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) out.push(box(0.025, y1 - 0.08, 0.025, x, (y1 + 0.08) / 2, z, metal));
      out.push(box(w + 0.08, 0.035, 0.035, 0, y1 + 0.08, d / 2 + 0.12, 0xa3362c));
      for (const x of [-w / 2, w / 2]) for (const z of [-d / 2, d / 2]) out.push(box(0.04, 0.1, 0.1, x, 0.05, z, 0x1a1a1a));
      // Loaded to the top: bags, a rolled blanket, a jug.
      for (let k = 0; k < 4; k++) out.push(part(new THREE.IcosahedronGeometry(0.2, 0).scale(1, 0.9, 1.2).translate((h(k) - 0.5) * 0.3, y1 - 0.05 + h(k + 5) * 0.15, (h(k + 10) - 0.5) * 0.5), pick(BAG_COLOURS, h(k + 15))));
      out.push(part(new THREE.CylinderGeometry(0.12, 0.12, w * 0.9, 6).rotateZ(Math.PI / 2).translate(0, y1 + 0.12, 0.15), pick(TENT_COLOURS, h(20))));
      break;
    }
    case CampKind.Pallets: {
      const n = 3 + Math.floor(h(1) * 3);
      for (let k = 0; k < n; k++) out.push(part(new THREE.BoxGeometry(s.hx * 2, 0.13, s.hz * 2).rotateY((h(k + 2) - 0.5) * 0.25).translate((h(k + 8) - 0.5) * 0.1, 0.065 + k * 0.14 - (n - 3) * 0.02, 0), pick(WOOD, h(k + 14))));
      break;
    }
    case CampKind.Boxes: {
      for (let k = 0; k < 3; k++) out.push(part(new THREE.BoxGeometry(0.9, 0.03, 0.7).rotateY(h(k) * 2).translate((h(k + 3) - 0.5) * 0.6, 0.02 + k * 0.03, (h(k + 6) - 0.5) * 0.5), pick([0x9c7b52, 0x8a6c47, 0xa88b62], h(k + 9))));
      out.push(box(0.45, 0.35, 0.4, 0.3, 0.175, 0.2, 0x977650));
      break;
    }
    case CampKind.Grime: {
      // An irregular dark patch, a few centimetres proud of the ground so it never flickers into it.
      const g = new THREE.CircleGeometry(1, 9);
      const p = g.getAttribute('position');
      for (let k = 1; k < p.count; k++) p.setXY(k, p.getX(k) * (0.6 + h(k) * 0.5), p.getY(k) * (0.6 + h(k + 20) * 0.5));
      out.push(part(g.rotateX(-Math.PI / 2).scale(s.hx, 1, s.hz).translate(0, 0.05, 0), pick([0x231e19, 0x2a2520, 0x1b1a18, 0x302a22], c.v)));
      break;
    }
    case CampKind.Litter: {
      const colour = pick(LITTER, h(1));
      const kind = Math.floor(c.v * 4);
      if (kind === 0) out.push(part(new THREE.CylinderGeometry(0.033, 0.033, 0.12, 6).rotateZ(Math.PI / 2).translate(0, 0.033, 0), colour)); // a can
      else if (kind === 1) out.push(part(new THREE.CylinderGeometry(0.035, 0.04, 0.26, 6).rotateZ(Math.PI / 2).translate(0, 0.04, 0), pick([0x3d6b3a, 0x6b4a2a, 0xb9c4c4], h(2)))); // a bottle
      else if (kind === 2) out.push(box(0.28, 0.01, 0.21, 0, 0.06, 0, pick([0xd8d4c8, 0xbdb7a6, 0xc9c3a6], h(2)))); // paper
      else out.push(part(new THREE.IcosahedronGeometry(0.12, 0).scale(1, 0.5, 1.3).translate(0, 0.05, 0), colour)); // a bag
      break;
    }
    case CampKind.Crate: {
      // A plastic milk crate upturned for a seat: its walls, its open grid as darker bands, a folded cloth on top.
      const col = pick([0x2c4f8a, 0x8a2c2c, 0x3a6a3a, 0x2a2a2a], c.v);
      out.push(box(s.hx * 2, s.h, s.hz * 2, 0, s.h / 2, 0, col));
      for (const y of [0.12, 0.26]) out.push(box(s.hx * 2 + 0.01, 0.05, s.hz * 2 + 0.01, 0, y, 0, 0x151515));
      if (h(1) > 0.5) out.push(box(s.hx * 1.8, 0.03, s.hz * 1.8, 0, s.h + 0.015, 0, pick(TENT_COLOURS, h(2))));
      break;
    }
    case CampKind.Car:
      break;
  }
  return out;
}

/** Packed dirt and ash, where nothing grows in the deck's shade and everyone walks. */
const DIRT = 0x806e55;
/** Its height over the island's ground (m): under the stains and litter, over the grass. */
const DIRT_Y = 0.025;

/** The sidewalk kept bare beside each street that crosses the strip (m). */
const SIDEWALK = 3;

/**
 * The camp's ground: the strip under the deck from end street to end street, less every street that crosses or
 * meets it (the middle avenue, the ramp streets) and its sidewalks, as rectangles [x0, x1, z0, z1].
 */
export function campGround(): [number, number, number, number][] {
  const { north, south, west, east } = CAMP_BOUNDS;
  let out: [number, number, number, number][] = [[west, east, north, south]];
  for (const r of [...CAYO_PILAR_ROADS, ...PILAR_RAMP_ROADS]) {
    const half = r.width / 2 + SIDEWALK;
    const [x0, x1, z0, z1] = r.axis === 'ns' ? [r.at - half, r.at + half, r.from - SIDEWALK, r.to + SIDEWALK] : [r.from - SIDEWALK, r.to + SIDEWALK, r.at - half, r.at + half];
    out = out.flatMap(([w, e, n, s]): [number, number, number, number][] => {
      if (x1 <= w || x0 >= e || z1 <= n || z0 >= s) return [[w, e, n, s]];
      const [pw, pe, pn, ps] = [Math.max(w, x0), Math.min(e, x1), Math.max(n, z0), Math.min(s, z1)];
      const cut: [number, number, number, number][] = [[w, pw, n, s], [pe, e, n, s], [pw, pe, n, pn], [pw, pe, ps, s]];
      return cut.filter(([a, b, c, d]) => b - a > 0.5 && d - c > 0.5);
    });
  }
  return out;
}

/** The parts of the items in a stretch, set in place, merged, over the stretch's ground (x0..x1). Null with none. */
function stretchGeometry(items: readonly [CampItem, number][], x0: number, x1: number): THREE.BufferGeometry | null {
  const parts: THREE.BufferGeometry[] = [];
  for (const [a, b, n, s] of campGround()) {
    const [w, e] = [Math.max(a, x0), Math.min(b, x1)];
    if (e - w < 0.5) continue;
    parts.push(part(new THREE.PlaneGeometry(e - w, s - n).rotateX(-Math.PI / 2).translate((w + e) / 2, DIRT_Y, (n + s) / 2), DIRT));
  }
  const m = new THREE.Matrix4();
  for (const [c, i] of items) {
    m.makeRotationY(c.yaw).setPosition(c.x, 0, c.z);
    for (const g of itemParts(c, i)) parts.push(g.applyMatrix4(m));
  }
  if (!parts.length) return null;
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  return merged;
}

/** Metres of camp per merged mesh (one draw each). */
const STRETCH = 120;
/** How far the abandoned cars sit down on their flat tyres (m). */
const FLAT = 0.07;
/** Id base for the drums' flame sheets (fire-sheets.ts hashes ids for each fire's look). */
const FIRE_ID = 0x7c000;

export class PilarCampView {
  readonly group = new THREE.Group();
  private readonly stretches: { mesh: THREE.Mesh; x0: number; x1: number }[] = [];
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly fires: { id: number; x: number; z: number }[] = [];
  private readonly cars: { item: CampItem; index: number }[] = [];
  /** The cars' instanced parts: each with its matrix in the fitted car frame and which cars wear that model. */
  private carParts: { mesh: THREE.InstancedMesh; local: THREE.Matrix4; cars: number[] }[] = [];
  private readonly carMaterials: THREE.Material[] = [];
  private readonly eye = new THREE.Vector3(1e9, 0, 1e9);
  private disposed = false;
  /** Called once, the first time the camp comes within reach: the place to start the cars' download (addCars). */
  onNear: (() => void) | null = null;

  /** Hidden past `reach` (m, the tier's draw distance) from the camera. */
  constructor(private readonly reach: number) {
    this.group.name = 'pilar-camp';
    const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 });
    // Weathering: a world-space mottle darkens and lightens everything a little, so no two tents are a flat colour.
    const mottle = mx_noise_float(positionWorld.mul(1.7)).mul(0.14).add(mx_noise_float(positionWorld.mul(0.35)).mul(0.1)).add(0.92);
    m.colorNode = attribute<'vec3'>('color', 'vec3').mul(mottle);
    // The embers in a burning drum glow orange.
    m.emissiveNode = vec3(1.0, 0.36, 0.07).mul(attribute<'float'>('glow', 'float')).mul(2.5);
    this.material = m;
    const byStretch = new Map<number, [CampItem, number][]>();
    PILAR_CAMP.forEach((c, i) => {
      if (c.kind === CampKind.Car) this.cars.push({ item: c, index: i });
      if (c.kind === CampKind.Drum && c.fire) this.fires.push({ id: FIRE_ID + i, x: c.x, z: c.z });
      const k = Math.floor(c.x / STRETCH);
      const list = byStretch.get(k) ?? [];
      list.push([c, i]);
      byStretch.set(k, list);
    });
    for (const [k, items] of [...byStretch].sort((a, b) => a[0] - b[0])) {
      const g = stretchGeometry(items, k * STRETCH, (k + 1) * STRETCH);
      if (!g) continue;
      const mesh = new THREE.Mesh(g, m);
      mesh.name = 'pilar-camp';
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.stretches.push({ mesh, x0: k * STRETCH, x1: (k + 1) * STRETCH });
    }
  }

  /**
   * The abandoned cars, from the tier's traffic `styles` (the models it has loaded anyway; never the Cheetah): stripped
   * of glass, paint faded, a little down on their flat tyres and off level.
   */
  async addCars(assets: AssetLibrary, styles: readonly CarStyle[], lod: number): Promise<void> {
    const usable = styles.filter((s) => s !== CHEETAH_STYLE && s.repaint && assets.has(s.model));
    if (!usable.length || !this.cars.length) return;
    const wear = this.cars.map((c) => usable[Math.floor(c.item.v * usable.length) % usable.length]!);
    for (const style of new Set(wear)) {
      const model = await assets.instantiate(style.model, lod).catch(() => null);
      if (!model || this.disposed) return;
      // Fitted as traffic fits it (car-fleet.ts setModel): the Cheetah's length, nose to -Z, wheels on the ground.
      const root = new THREE.Group();
      root.add(model);
      const size = carBounds(model, style.shadow).getSize(new THREE.Vector3());
      model.scale.setScalar((style.length ?? CHEETAH.halfLength * 2) / Math.max(size.x, size.z));
      if (size.x > size.z) model.rotation.y = Math.PI / 2;
      root.updateMatrixWorld(true);
      model.position.y -= carBounds(model, style.shadow).min.y;
      root.updateMatrixWorld(true);
      const cars = wear.flatMap((w, k) => (w === style ? [k] : []));
      model.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh || Array.isArray(src.material)) return;
        const name = src.material.name;
        // The glass is broken out, and the fake contact shadow is no use to a car sat in the shade.
        if (style.glass.includes(name) || name === style.shadow || name === CHEETAH_STYLE.shadow) return;
        const mat = (src.material as THREE.MeshStandardMaterial).clone();
        if (style.body.includes(name)) mat.color.setHex(pick([0x8a6a52, 0x6f6e66, 0x5e6b78, 0x7a4a3a, 0xa39a84], hash(cars[0]!, 3)));
        else mat.color.multiplyScalar(0.7);
        mat.roughness = 0.95;
        mat.metalness = Math.min(mat.metalness, 0.2);
        this.carMaterials.push(mat);
        const mesh = new THREE.InstancedMesh(src.geometry, mat, cars.length);
        mesh.name = 'pilar-camp-cars';
        mesh.receiveShadow = true;
        mesh.count = 0;
        mesh.frustumCulled = false;
        this.group.add(mesh);
        this.carParts.push({ mesh, local: src.matrixWorld.clone(), cars });
      });
    }
    this.eye.set(1e9, 0, 1e9);
  }

  /** Shows the stretches and cars within reach of the camera. Call once a frame. */
  update(camera: THREE.Vector3): void {
    let near = false;
    for (const s of this.stretches) near = (s.mesh.visible = Math.max(s.x0 - camera.x, 0, camera.x - s.x1) < this.reach && Math.max(CAMP_BOUNDS.north - camera.z, 0, camera.z - CAMP_BOUNDS.south) < this.reach) || near;
    if (near && this.onNear) {
      const go = this.onNear;
      this.onNear = null;
      go();
    }
    if (Math.hypot(camera.x - this.eye.x, camera.z - this.eye.z) < 10) return;
    this.eye.copy(camera);
    const place = new THREE.Matrix4();
    const tilt = new THREE.Matrix4();
    const m = new THREE.Matrix4();
    for (const p of this.carParts) {
      let n = 0;
      for (const k of p.cars) {
        const { item, index } = this.cars[k]!;
        if (Math.hypot(item.x - camera.x, item.z - camera.z) > this.reach) continue;
        // Down on its flat tyres and off level: a few degrees of roll and pitch.
        tilt.makeRotationFromEuler(new THREE.Euler((hash(index, 1) - 0.5) * 0.06, 0, (hash(index, 2) - 0.5) * 0.08));
        place.makeRotationY(item.yaw).setPosition(item.x, -FLAT, item.z);
        p.mesh.setMatrixAt(n++, m.copy(place).multiply(tilt).multiply(p.local));
      }
      p.mesh.count = n;
      p.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** The drums' fires within reach of the last camera, for the flame sheets. */
  flames(add: (id: number, x: number, y: number, z: number, radius: number, heat: number) => void): void {
    for (const f of this.fires) {
      if (Math.hypot(f.x - this.eye.x, f.z - this.eye.z) > this.reach) continue;
      add(f.id, f.x, 0.8, f.z, 0.24, 0.75);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.stretches) s.mesh.geometry.dispose();
    this.material.dispose();
    for (const p of this.carParts) p.mesh.dispose();
    for (const m of this.carMaterials) m.dispose();
    this.group.removeFromParent();
  }
}
