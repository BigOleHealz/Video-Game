import * as THREE from 'three/webgpu';
import { litPoolMaterial } from './lit-pool';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform, vec3, vertexColor } from 'three/tsl';
import {
  APRON,
  BARRIER_SIZE,
  BARRIERS,
  BASE_BUILDINGS,
  BASE_ROAD_Z,
  FENCE,
  FENCE_RUNS,
  FLAGPOLE,
  FLOODLIGHT_HEIGHT,
  FLOODLIGHTS,
  bundBoxes,
  FUEL_BUND,
  FUEL_TANKS,
  GATE_X,
  GUARD_BOOTH,
  archY,
  CONTROL_TOWER_SCALE,
  CONTROL_TOWER_YAW,
  HANGAR_CLERESTORY,
  HANGAR_EAVE,
  HANGAR_PANE,
  HELI_APRON,
  HELIPADS,
  MILITARY_ISLAND,
  MOTOR_CANOPY,
  MOTOR_POOL,
  RADIO_MAST,
  windowRuns,
  windowSpots,
  type WindowRun,
  ROAD_WIDTH,
  RUNWAY,
  RUNWAY_DISPLACED,
  RUNWAY_X,
  THRESHOLDS,
  AIRFIELD_NORTH,
  AIRFIELD_SOUTH,
  SPINE_X,
  WATCHTOWER_HEIGHT,
  WATCHTOWERS,
  WINDSOCK,
  QUARTERMASTER,
  CONTAINERS,
  CONTAINER_SIZE,
  HESCO_RUNS,
  HESCO_SIZE,
  type Footprint,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import type { Kit } from './kit/kit-view';
import { metreUvs } from './block-view';

/**
 * The military island's base (M5), in rooms that have the island (`?military`). Everything is authored here in code
 * from the shared layout (world/military.ts), whose footprints and statics the server collides with: the airstrip and
 * its markings and edge lights, the apron, helipads and motor pool, two portal-frame hangars in corrugated steel,
 * two three-storey barracks and HQ in stucco with lit windows at night, the radome and radio mast, the fuel farm, the
 * checkpoint (canopy, booth, barriers and raised arms), the perimeter fence with razor wire, watchtowers and
 * floodlight masts. Three CC BY models fill in what code does badly: the control tower, the watchtowers and the
 * guard booth (CREDITS.md).
 *
 * Draw cost: the static base is merged into one mesh per material (about a dozen draws, the same on every tier), the
 * models are instanced, and nothing here moves. Nothing streams: the island is one place, built once with the world
 * and freed by dispose(). Past the tier's `detailRange` (Low) the opaque parts draw as one flat-coloured mesh instead
 * (FAR_TONE), so from the mainland the base costs three draws (that mesh, the lit glass and the lamps) instead of
 * fourteen.
 */

export type Part = 'stucco' | 'concrete' | 'roof' | 'metal' | 'cladding' | 'glass' | 'asphalt' | 'grass' | 'paint' | 'lamps' | 'fence' | 'mesh' | 'dark';

/**
 * The far base's colour per part: the part's vertex tint times roughly what its texture averages out to, so the merged
 * mesh reads the same from across the bay. The kit's own far shells darken a tinted wall by the same 0.74 (kit-view.ts).
 * Glass and lamps keep their own meshes (they glow at night); the chain-link mesh is lost at that range.
 */
const FAR_TONE: Partial<Record<Part, number>> = {
  stucco: 0xbdbdbd,
  concrete: 0xb3b3b3,
  roof: 0x9a9a9a,
  metal: 0x9a9a9a,
  cladding: 0xd0d0d0,
  asphalt: 0x3c3d3f,
  grass: 0x56673a,
  paint: 0xffffff,
  fence: 0xb0b0b0,
  dark: 0xffffff,
};

/** Distance (m) from (x, z) to the base's land (the island and the airfield strips) on the ground; 0 on it. */
export function baseDistance(x: number, z: number): number {
  const west = Math.min(MILITARY_ISLAND.west, AIRFIELD_NORTH.west, AIRFIELD_SOUTH.west);
  const east = Math.max(MILITARY_ISLAND.east, AIRFIELD_NORTH.east, AIRFIELD_SOUTH.east);
  const north = Math.min(MILITARY_ISLAND.north, AIRFIELD_NORTH.north, AIRFIELD_SOUTH.north);
  const south = Math.max(MILITARY_ISLAND.south, AIRFIELD_NORTH.south, AIRFIELD_SOUTH.south);
  return Math.hypot(Math.max(west - x, 0, x - east), Math.max(north - z, 0, z - south));
}

/**
 * The opaque parts merged into one geometry of position, normal and colour (vertex tint times FAR_TONE), for the far
 * base. Runway paint is lifted 10 cm: on one material it has no polygon offset to keep it off the asphalt.
 */
/** Under this (m) across in two directions, a metal or fence piece is a post, rail or frame: from past the far range it's under a pixel wide. */
const FAR_THIN = 0.5;
const thinBox = new THREE.Box3();
const thinSize = new THREE.Vector3();

/**
 * Whether the far mesh leaves `src` out: a thin metal or fence piece (post, rail, frame, mast), which from past the base's
 * detail range is under a pixel wide on Low but was most of the far mesh's triangles. Tanks, roofs and walls stay.
 */
function thinFromAfar(name: Part, src: THREE.BufferGeometry): boolean {
  if (name !== 'metal' && name !== 'fence') return false;
  if (!src.boundingBox) src.computeBoundingBox();
  thinBox.copy(src.boundingBox!).getSize(thinSize);
  const [, mid] = [thinSize.x, thinSize.y, thinSize.z].sort((a, b) => a - b);
  return mid! < FAR_THIN;
}

export function farBaseGeometry(parts: Partial<Record<Part, readonly THREE.BufferGeometry[]>>): THREE.BufferGeometry | null {
  const out: THREE.BufferGeometry[] = [];
  const tone = new THREE.Color();
  for (const [name, list] of Object.entries(parts) as [Part, readonly THREE.BufferGeometry[]][]) {
    const hex = FAR_TONE[name];
    if (hex === undefined) continue;
    tone.set(hex);
    for (const src of list) {
      if (thinFromAfar(name, src)) continue;
      const g = src.index ? src.toNonIndexed() : src.clone();
      const keep = new THREE.BufferGeometry();
      keep.setAttribute('position', g.getAttribute('position'));
      if (g.getAttribute('normal')) keep.setAttribute('normal', g.getAttribute('normal'));
      else keep.computeVertexNormals();
      const n = keep.getAttribute('position').count;
      const c = g.getAttribute('color');
      const data = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) data.set([(c ? c.getX(i) : 1) * tone.r, (c ? c.getY(i) : 1) * tone.g, (c ? c.getZ(i) : 1) * tone.b], i * 3);
      keep.setAttribute('color', new THREE.BufferAttribute(data, 3));
      if (name === 'paint') keep.translate(0, 0.1, 0);
      out.push(keep);
      g.dispose();
    }
  }
  if (!out.length) return null;
  const merged = mergeGeometries(out);
  for (const g of out) g.dispose();
  return merged;
}

/** Colours (vertex tints on the kit's tinted materials). */
const SAND = 0xcdb994;
const HQ_STUCCO = 0xd9d2c2;
const CLAD_WALL = 0xb7bcbf;
const CLAD_ROOF = 0x8f9599;
const DOOR = 0xa7adb0;
const FRAME = 0x3c4246;
const STEEL = 0x6c7276;
const WHITE = 0xeeeeea;
const YELLOW = 0xe3b23c;
const RED = 0xb8231d;
const OLIVE = 0x5d6447;

const color = new THREE.Color();

/** Gives every vertex one colour (the kit's tinted materials multiply their textures by it). */
export function tint(g: THREE.BufferGeometry, hex: number, lit = -1): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  color.set(hex);
  // Glass reads its night glow from red: `lit` overrides the colour with that brightness (0 dark).
  const [r, gg, b] = lit >= 0 ? [lit, lit, lit] : [color.r, color.g, color.b];
  const data = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) data.set([r, gg, b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(data, 3));
  return g;
}

/** A box from its min and max corners, with metre UVs and a colour. */
export function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, hex = 0xffffff, lit = -1): THREE.BufferGeometry {
  return tint(metreUvs(new THREE.BoxGeometry(Math.max(1e-3, x1 - x0), Math.max(1e-3, y1 - y0), Math.max(1e-3, z1 - z0)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2)), hex, lit);
}

/** A flat rectangle facing up at height y, with metre UVs and a colour. */
export function flat(x0: number, x1: number, z0: number, z1: number, y: number, hex = 0xffffff): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z1, x1, y, z0, x0, y, z0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([x0, -z1, x1, -z1, x1, -z0, x0, -z1, x1, -z0, x0, -z0], 2));
  return tint(g, hex);
}

/** A vertical cylinder (or cone), with metre UVs round and up it. */
export function cylinder(x: number, z: number, r0: number, r1: number, y0: number, y1: number, hex: number, segments = 16): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r1, r0, y1 - y0, segments).translate(x, (y0 + y1) / 2, z).toNonIndexed();
  const uv = g.getAttribute('uv');
  const pos = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * 2 * Math.PI * Math.max(r0, r1), pos.getY(i));
  return tint(g, hex);
}

/** A ring on the ground (paint), from r0 to r1 round (x, z). */
function ring(x: number, z: number, r0: number, r1: number, y: number, hex: number): THREE.BufferGeometry {
  const g = new THREE.RingGeometry(r0, r1, 48).rotateX(-Math.PI / 2).translate(x, y, z).toNonIndexed();
  return tint(g, hex);
}

/** A small seeded random source (mulberry32), so the base's wear is the same on every client. */
function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A flat strip on the ground from (x0, z0) to (x1, z1), `w` wide, at height y: tyre marks, sealed cracks, joints. */
function strip(x0: number, z0: number, x1: number, z1: number, w: number, y: number, hex: number): THREE.BufferGeometry {
  const len = Math.hypot(x1 - x0, z1 - z0) || 1e-3;
  const [nx, nz] = [(-(z1 - z0) / len) * (w / 2), ((x1 - x0) / len) * (w / 2)];
  const a = [x0 + nx, y, z0 + nz];
  const b = [x1 + nx, y, z1 + nz];
  const c = [x1 - nx, y, z1 - nz];
  const d = [x0 - nx, y, z0 - nz];
  const g = new THREE.BufferGeometry();
  // Wound to face up whichever way the strip runs.
  const up = (b[0]! - a[0]!) * (d[2]! - a[2]!) - (b[2]! - a[2]!) * (d[0]! - a[0]!) < 0;
  const tris = up ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris.flat(), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(tris.flatMap(() => [0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(tris.flatMap((v) => [v[0]!, -v[2]!]), 2));
  return tint(g, hex);
}

/** A flat blot (an oil stain) round (x, z): an irregular disc. */
function blot(x: number, z: number, r: number, y: number, hex: number, rand: () => number): THREE.BufferGeometry {
  const n = 9;
  const rim = Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const k = r * (0.6 + rand() * 0.55);
    return [x + Math.cos(a) * k, z + Math.sin(a) * k] as const;
  });
  const verts: number[] = [];
  for (let i = 0; i < n; i++) {
    const [p, q] = [rim[i]!, rim[(i + 1) % n]!];
    verts.push(x, y, z, q[0], y, q[1], p[0], y, p[1]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(verts.map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: verts.length / 3 }, (_, i) => [verts[i * 3]!, -verts[i * 3 + 2]!]).flat(), 2));
  return tint(g, hex);
}

/** 3 x 5 block digits for the runway designators and the hangar numbers: rows top to bottom, '1' a filled cell. */
const DIGITS: Record<string, string[]> = {
  '0': ['111', '101', '101', '101', '111'],
  '1': ['010', '110', '010', '010', '111'],
  '2': ['111', '001', '111', '100', '111'],
  '3': ['111', '001', '111', '001', '111'],
  '6': ['111', '100', '111', '101', '111'],
  '7': ['111', '001', '010', '010', '010'],
  '8': ['111', '101', '111', '101', '111'],
  '9': ['111', '101', '111', '001', '111'],
};

/**
 * Block digits painted flat on the ground, reading upright for someone looking along `dir` (+1: reading toward -z, as
 * seen from the south; -1: toward +z). `cell` is one block's size (m).
 */
export function groundDigits(text: string, cx: number, cz: number, cell: number, dir: 1 | -1, y: number, hex: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const width = text.length * 4 - 1;
  [...text].forEach((ch, k) => {
    const rows = DIGITS[ch]!;
    rows.forEach((row, r) => {
      [...row].forEach((on, c) => {
        if (on !== '1') return;
        // Columns run left to right across the reader's view, rows from the far end (top) toward them.
        const u = (k * 4 + c - width / 2 + 0.5) * cell;
        const v = (r - 2) * cell * 2.2;
        const [x, z] = [cx + dir * u, cz + dir * v];
        out.push(flat(x - cell / 2, x + cell / 2, z - cell * 1.1, z + cell * 1.1, y, hex));
      });
    });
  });
  return out;
}

/** Block digits standing on a wall facing -x (the hangar doors face west): `cell` m blocks, centred on (z, y). */
function wallDigits(text: string, x: number, cz: number, cy: number, cell: number, hex: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const width = text.length * 4 - 1;
  [...text].forEach((ch, k) => {
    DIGITS[ch]!.forEach((row, r) => {
      [...row].forEach((on, c) => {
        if (on !== '1') return;
        // A viewer west of the wall faces east, so their right is +z: the text reads toward +z.
        const z = cz + (k * 4 + c - width / 2 + 0.5) * cell;
        const y = cy + (2 - r) * cell;
        out.push(box(x - 0.03, x, y - cell / 2, y + cell / 2, z - cell / 2, z + cell / 2, hex));
      });
    });
  });
  return out;
}

/** A normal map of corrugated sheeting: sine ridges along u, `pitch` metres apart once the UVs are in metres. */
export function corrugation(): THREE.DataTexture {
  const w = 64;
  const data = new Uint8Array(w * 4 * 4);
  for (let i = 0; i < w; i++) {
    const slope = 1.6 * Math.cos((i / w) * Math.PI * 2);
    const n = new THREE.Vector3(-slope, 0, 1).normalize();
    for (let j = 0; j < 4; j++) data.set([(n.x * 0.5 + 0.5) * 255, (n.y * 0.5 + 0.5) * 255, (n.z * 0.5 + 0.5) * 255, 255], (j * w + i) * 4);
  }
  const t = new THREE.DataTexture(data, w, 4, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 8;
  t.repeat.set(1 / 0.5, 1);
  t.needsUpdate = true;
  return t;
}

/** Chain-link fencing: a diamond lattice of wire on a clear ground, one 5 cm diamond per 16 px, tiled in metres. */
export function chainLink(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.2;
  for (let k = -64; k <= 128; k += 16) {
    ctx.beginPath();
    ctx.moveTo(k, 0);
    ctx.lineTo(k + 64, 64);
    ctx.moveTo(k, 64);
    ctx.lineTo(k + 64, 0);
    ctx.stroke();
  }
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / 0.2, 1 / 0.2);
  t.anisotropy = 4;
  return t;
}

/** The checkpoint's fascia sign, the HQ plate and the quartermaster's, drawn on one canvas (three rows, top down). */
function signTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1d2f4a';
  ctx.fillRect(0, 0, 1024, 128);
  ctx.fillStyle = '#f2f2ee';
  ctx.textAlign = 'center';
  ctx.font = 'bold 52px Helvetica, Arial, sans-serif';
  ctx.fillText('WEST HARBOR NAVAL AIR STATION', 512, 62);
  ctx.font = 'bold 34px Helvetica, Arial, sans-serif';
  ctx.fillStyle = '#ffd25e';
  ctx.fillText('AUTHORIZED PERSONNEL ONLY · STOP FOR ID CHECK', 512, 108);
  ctx.fillStyle = '#4a4535';
  ctx.fillRect(0, 128, 1024, 128);
  ctx.fillStyle = '#efe6c8';
  ctx.font = 'bold 64px Helvetica, Arial, sans-serif';
  ctx.fillText('HEADQUARTERS', 512, 212);
  // The quartermaster's hatch (shared gear.ts QUARTERMASTER), where the jetpack is sold.
  ctx.fillStyle = '#2e3a26';
  ctx.fillRect(0, 256, 1024, 128);
  ctx.strokeStyle = '#d9cf9a';
  ctx.lineWidth = 6;
  ctx.strokeRect(10, 266, 1004, 108);
  ctx.fillStyle = '#efe6c8';
  ctx.font = 'bold 62px Helvetica, Arial, sans-serif';
  ctx.fillText('QUARTERMASTER', 512, 326);
  ctx.font = 'bold 26px Helvetica, Arial, sans-serif';
  ctx.fillStyle = '#ffd25e';
  ctx.fillText('GEAR ISSUE · JETPACKS', 512, 362);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A small flag: stars and stripes. */
function flagTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 190;
  canvas.height = 100;
  const ctx = canvas.getContext('2d')!;
  for (let i = 0; i < 13; i++) {
    ctx.fillStyle = i % 2 ? '#f4f4f4' : '#b22234';
    ctx.fillRect(0, (i * 100) / 13, 190, 100 / 13 + 0.5);
  }
  ctx.fillStyle = '#3c3b6e';
  ctx.fillRect(0, 0, 76, 54);
  ctx.fillStyle = '#ffffff';
  for (let r = 0; r < 9; r++) for (let c = 0; c < (r % 2 ? 5 : 6); c++) ctx.fillRect(4 + c * 12.4 + (r % 2 ? 6 : 0), 3 + r * 5.6, 2.2, 2.2);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** A soft round pool of light on the ground, for floodlit concrete at night (additive). */
export function poolTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  g.addColorStop(0, 'rgba(255,236,200,1)');
  g.addColorStop(0.45, 'rgba(255,226,180,0.45)');
  g.addColorStop(1, 'rgba(255,220,170,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Window glow for a building: about this share lit at night, each at its own seeded brightness. */
export function litLevel(seed: number, share: number): number {
  const h = Math.abs(Math.sin(seed * 127.1 + 311.7) * 43758.5453) % 1;
  return h < share ? 0.55 + ((h / share) * 0.45) : 0;
}

/** A shape drawn in (z, y) extruded `depth` along -x from `x`: a gable wall. */
function gable(shape: THREE.Shape, x: number, depth: number, hex: number): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 1 });
  g.clearGroups();
  return tint(g.rotateY(-Math.PI / 2).translate(x, 0, 0), hex);
}

/** The hangar's barrel roof profile across its span: height at `t` (-1..1 across). */

/**
 * A portal-frame hangar on footprint `b`, its doors in the west gable: a concrete plinth, corrugated steel walls with
 * expressed frames and a clerestory band, a barrel roof spanning north to south, six sliding door leaves on their
 * track with a big painted number, wall-pack lights over the doors.
 */
export function hangar(b: Footprint, number: string, parts: Record<Part, THREE.BufferGeometry[]>): void {
  const [x0, x1, z0, z1] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
  const eave = HANGAR_EAVE;
  const crown = b.h;
  const half = b.d / 2;
  parts.concrete.push(box(x0 - 0.15, x1 + 0.15, 0, 0.5, z0 - 0.15, z1 + 0.15));
  // Long walls (north and south), with a clerestory glazing band and the frame's columns proud of the cladding.
  for (const [za, zb, out] of [[z0, z0 + 0.25, -1], [z1 - 0.25, z1, 1]] as const) {
    parts.cladding.push(box(x0, x1, 0.5, 6.2, za, zb, CLAD_WALL));
    // The clerestory glass in panes (shared/world/base-glass.ts), so a shot breaks one bay of it.
    {
      const c = HANGAR_CLERESTORY;
      const [a, e] = [x0 + c.inset, x1 - c.inset];
      const n = Math.max(1, Math.round((e - a) / HANGAR_PANE));
      for (let k = 0; k < n; k++) parts.glass.push(box(a + ((e - a) * k) / n, a + ((e - a) * (k + 1)) / n, c.bottom, c.top, za + c.inner, zb - c.inner, 0x000000, 0));
    }
    parts.cladding.push(box(x0, x1, 7.3, eave, za, zb, CLAD_WALL));
    for (let x = x0; x <= x1 + 1e-6; x += b.w / 3) parts.metal.push(box(x - 0.18, x + 0.18, 0.5, eave + 0.1, out < 0 ? za - 0.25 : zb, out < 0 ? za : zb + 0.25, FRAME));
    // Gutter along the eave.
    parts.metal.push(box(x0 - 0.2, x1 + 0.2, eave - 0.05, eave + 0.2, out < 0 ? za - 0.35 : zb, out < 0 ? za : zb + 0.35, STEEL));
  }
  // The barrel roof: strips across the span, swept along x, with a skylight strip either side of the crown.
  const steps = 18;
  for (let i = 0; i < steps; i++) {
    const [ta, tb] = [-1 + (2 * i) / steps, -1 + (2 * (i + 1)) / steps];
    const [ya, yb] = [archY(eave, crown, ta), archY(eave, crown, tb)];
    const [za, zb] = [b.z + ta * half, b.z + tb * half];
    const g = new THREE.BufferGeometry();
    // Wound so the normal faces up and out, away from the hangar's centre line, on both sides of the crown.
    const verts = [[x0 - 0.3, ya, za], [x1 + 0.3, yb, zb], [x1 + 0.3, ya, za], [x0 - 0.3, ya, za], [x0 - 0.3, yb, zb], [x1 + 0.3, yb, zb]];
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts.flat(), 3));
    // UVs: u along x (the corrugations run up and over the arch), v along the arch.
    g.setAttribute('uv', new THREE.Float32BufferAttribute(verts.flatMap((v) => [v[0]!, v[2]!]), 2));
    g.computeVertexNormals();
    const skylight = i === 6 || i === 11;
    if (skylight) parts.glass.push(tint(g, 0x000000, 0));
    else parts.cladding.push(tint(g, CLAD_ROOF));
  }
  // Gables. East: closed, with a personnel door. West: the door opening, its header following the arch.
  const door = { z0: z0 + 2, z1: z1 - 2, top: eave - 0.4 };
  for (const [xa, xb, west] of [[x0, x0 + 0.25, true], [x1 - 0.25, x1, false]] as const) {
    // The gable as one slab whose top follows the arch (the west one with the door opening cut from its foot).
    const arch = Array.from({ length: 25 }, (_, i) => -1 + (2 * i) / 24);
    const outline = west
      ? [[z0, 0.5], [door.z0, 0.5], [door.z0, door.top], [door.z1, door.top], [door.z1, 0.5], [z1, 0.5]]
      : [[z0, 0.5], [z1, 0.5]];
    const wall = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
    for (const t of [...arch].reverse()) wall.lineTo(b.z + t * half, archY(eave, crown, t));
    parts.cladding.push(gable(wall, xb, xb - xa, CLAD_WALL));
    // Flashing along the gable's arch: a band just proud of the wall on both faces.
    const band = new THREE.Shape(arch.map((t) => new THREE.Vector2(b.z + t * half, archY(eave, crown, t) + 0.08)));
    for (const t of [...arch].reverse()) band.lineTo(b.z + t * half, archY(eave, crown, t) - 0.12);
    parts.metal.push(gable(band, xb + 0.12, xb - xa + 0.24, STEEL));
    if (!west) {
      parts.metal.push(box(xb, xb + 0.06, 0.5, 2.7, b.z - 0.55, b.z + 0.55, FRAME));
      parts.lamps.push(box(xb, xb + 0.2, 2.9, 3.05, b.z - 0.2, b.z + 0.2));
    }
  }
  // Six sliding leaves on two tracks, staggered, with the hangar's number across the middle two and a wicket door.
  const leaves = 6;
  const leaf = (door.z1 - door.z0) / leaves;
  for (let k = 0; k < leaves; k++) {
    const off = k % 2 ? 0.35 : 0.1;
    const [za, zb] = [door.z0 + k * leaf, door.z0 + (k + 1) * leaf];
    parts.cladding.push(box(x0 - off - 0.12, x0 - off, 0.5, door.top, za + 0.02, zb - 0.02, DOOR));
    // Each leaf's frame: a band top and bottom and a stile each side.
    for (const [ya, yb] of [[0.5, 0.75], [door.top - 0.25, door.top]] as const) parts.metal.push(box(x0 - off - 0.16, x0 - off - 0.1, ya, yb, za, zb, STEEL));
    parts.metal.push(box(x0 - off - 0.16, x0 - off - 0.1, 0.5, door.top, za, za + 0.12, STEEL));
    parts.metal.push(box(x0 - off - 0.16, x0 - off - 0.1, 0.5, door.top, zb - 0.12, zb, STEEL));
  }
  // The door track's header beam.
  parts.metal.push(box(x0 - 0.6, x0, door.top, door.top + 0.45, z0 + 0.5, z1 - 0.5, FRAME));
  parts.paint.push(...wallDigits(number, x0 - 0.52, b.z, door.top * 0.55, 0.62, YELLOW));
  parts.metal.push(box(x0 - 0.5, x0 - 0.45, 0.5, 2.6, door.z0 + 0.6, door.z0 + 1.6, FRAME));
  // Wall packs over the doors.
  for (const z of [door.z0 + 1, b.z - 4, b.z + 4, door.z1 - 1]) parts.lamps.push(box(x0 - 1.0, x0 - 0.6, door.top + 0.55, door.top + 0.75, z - 0.25, z + 0.25));
}

/** Punched windows in a facade facing `normal` (±x or ±z): `cols` per storey along it, each `w` by `h`, sill at `sill`. */
export function windows(parts: Record<Part, THREE.BufferGeometry[]>, b: Footprint, run: WindowRun, seed: number): void {
  // Where the panes are comes from the shared run (shared/world/base-glass.ts), so the glass the server breaks is this glass.
  for (const s of windowSpots(b, run)) {
    const { a0, a1, y0, c, alongX, out, face } = s;
    const h = run.h;
    const lit = litLevel(seed + s.f * 31 + s.i * 7, 0.45);
    // Glass set just proud of the wall (the wall stays a solid box for the collider's sake), framed, with a sill.
    const glass = (d0: number, d1: number) => (alongX ? box(a0, a1, y0, y0 + h, d0, d1, 0, lit) : box(d0, d1, y0, y0 + h, a0, a1, 0, lit));
    const frame = (e0: number, e1: number, y0b: number, y1b: number, d0: number, d1: number, hex: number) => (alongX ? box(e0, e1, y0b, y1b, d0, d1, hex) : box(d0, d1, y0b, y1b, e0, e1, hex));
    parts.glass.push(glass(s.d0, s.d1));
    const [f0, f1] = out < 0 ? [face - 0.09, face - 0.01] : [face + 0.01, face + 0.09];
    parts.metal.push(frame(a0 - 0.06, a0, y0, y0 + h, f0, f1, FRAME), frame(a1, a1 + 0.06, y0, y0 + h, f0, f1, FRAME), frame(a0 - 0.06, a1 + 0.06, y0 + h, y0 + h + 0.06, f0, f1, FRAME));
    // A mullion down the middle.
    parts.metal.push(frame(c - 0.03, c + 0.03, y0, y0 + h, f0, f1, FRAME));
    const [s0, s1] = out < 0 ? [face - 0.16, face] : [face, face + 0.16];
    parts.concrete.push(frame(a0 - 0.12, a1 + 0.12, y0 - 0.1, y0, s0, s1, 0xffffff));
  }
}

/** A flat-roofed block: plinth, stucco walls, floor bands, parapet with coping, and rooftop plant. */
export function block(b: Footprint, parts: Record<Part, THREE.BufferGeometry[]>, wall: number, storeys: number, storey: number): void {
  const [x0, x1, z0, z1] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
  const roofY = 0.45 + storeys * storey;
  parts.concrete.push(box(x0 - 0.12, x1 + 0.12, 0, 0.45, z0 - 0.12, z1 + 0.12));
  parts.stucco.push(box(x0, x1, 0.45, b.h, z0, z1, wall));
  for (let f = 1; f < storeys; f++) {
    const y = 0.45 + f * storey;
    parts.concrete.push(box(x0 - 0.06, x1 + 0.06, y - 0.12, y + 0.12, z0 - 0.06, z1 + 0.06));
  }
  // The parapet's coping and the roof inside it.
  parts.concrete.push(box(x0 - 0.1, x1 + 0.1, b.h, b.h + 0.12, z0 - 0.1, z0 + 0.3), box(x0 - 0.1, x1 + 0.1, b.h, b.h + 0.12, z1 - 0.3, z1 + 0.1));
  parts.concrete.push(box(x0 - 0.1, x0 + 0.3, b.h, b.h + 0.12, z0, z1), box(x1 - 0.3, x1 + 0.1, b.h, b.h + 0.12, z0, z1));
  parts.roof.push(flat(x0 + 0.3, x1 - 0.3, z0 + 0.3, z1 - 0.3, roofY + 0.25));
  // Rooftop plant: condenser units and a stair hatch.
  const units = Math.max(2, Math.floor(b.d / 9));
  for (let i = 0; i < units; i++) {
    const z = z0 + ((i + 0.5) * b.d) / units;
    const x = b.x + (i % 2 ? 2.2 : -2.4);
    parts.metal.push(box(x - 1, x + 1, roofY + 0.25, roofY + 1.35, z - 0.7, z + 0.7, 0xc4c7c4));
    parts.dark.push(cylinder(x, z, 0.45, 0.45, roofY + 1.35, roofY + 1.38, 0x202224, 14));
  }
  parts.stucco.push(box(b.x + 3, b.x + 5.4, roofY + 0.25, roofY + 2.6, z1 - 4, z1 - 1.6, wall));
}

/** The barracks' front entrance on the west face: a recessed glazed bay, a concrete canopy on two posts, a step. */
function entrance(b: Footprint, parts: Record<Part, THREE.BufferGeometry[]>, width: number, canopyY: number, depth: number): void {
  const x0 = b.x - b.w / 2;
  parts.glass.push(box(x0 - 0.05, x0 - 0.01, 0.45, canopyY - 0.25, b.z - width / 2, b.z + width / 2, 0, 0.9));
  parts.metal.push(box(x0 - 0.1, x0 - 0.01, canopyY - 0.35, canopyY - 0.25, b.z - width / 2, b.z + width / 2, FRAME));
  for (const z of [b.z - width / 2, b.z, b.z + width / 2]) parts.metal.push(box(x0 - 0.1, x0 - 0.01, 0.45, canopyY - 0.25, z - 0.05, z + 0.05, FRAME));
  parts.concrete.push(box(x0 - depth, x0, canopyY, canopyY + 0.3, b.z - width / 2 - 1, b.z + width / 2 + 1));
  for (const z of [b.z - width / 2 - 0.6, b.z + width / 2 + 0.6]) parts.metal.push(box(x0 - depth + 0.25, x0 - depth + 0.45, 0, canopyY, z - 0.1, z + 0.1, FRAME));
  parts.concrete.push(box(x0 - depth, x0, 0, 0.2, b.z - width / 2 - 1, b.z + width / 2 + 1));
  parts.lamps.push(box(x0 - depth * 0.6, x0 - depth * 0.4, canopyY - 0.06, canopyY, b.z - 0.4, b.z + 0.4));
}

/**
 * Every room has the base, but most players never go near it: its models (control tower, watchtowers, guard booth,
 * and the aircraft and motor pool vehicles) download only once the camera comes within this of them (m). From the
 * mainland spawn the base is ~300 m off, past the range, so a fresh player's first download doesn't carry it (the
 * Medium first-download budget, perf/slice.spec.ts); from Harbor Key it is in range.
 */
export const BASE_MODEL_RANGE = 250;
/** Where the base's own models count their range from: the middle of the island, a little east of the helipads. */
const BASE_MIDDLE = { x: -195, z: -205 } as const;
/** Whether the camera at (x, z) is near enough to the base to load its models. */
export const nearBase = (x: number, z: number): boolean => Math.hypot(x - BASE_MIDDLE.x, z - BASE_MIDDLE.z) < BASE_MODEL_RANGE;

/**
 * Whether a base vehicle or aircraft at (x, z) is near enough to the camera at (cx, cz) to load its model. Never before
 * the camera follows a player (`placed`): until the first snapshot places one it waits at the world origin, 247 m from
 * the motor pool's first Humvee, and fetched its model (0.48 MB) with the first download at the spawn.
 */
export const nearCameraModel = (placed: boolean, cx: number, cz: number, x: number, z: number): boolean => placed && Math.hypot(x - cx, z - cz) < BASE_MODEL_RANGE;

/** The longest stretch of razor wire drawn as one mesh (m): short enough that only the fence near the camera draws. */
export const RAZOR_STRETCH = 40;

/** Splits a fence run of `len` metres into stretches of at most RAZOR_STRETCH, as fractions of the run. */
export function razorChunks(len: number): { from: number; to: number }[] {
  const n = Math.max(1, Math.ceil(len / RAZOR_STRETCH));
  return Array.from({ length: n }, (_, i) => ({ from: i / n, to: (i + 1) / n }));
}

/** Distance from (x, z) to the segment a-b on the ground. */
export function segmentDistance(x: number, z: number, ax: number, az: number, bx: number, bz: number): number {
  const [vx, vz] = [bx - ax, bz - az];
  const l2 = vx * vx + vz * vz;
  const t = l2 > 0 ? Math.min(1, Math.max(0, ((x - ax) * vx + (z - az) * vz) / l2)) : 0;
  return Math.hypot(x - (ax + vx * t), z - (az + vz * t));
}

type RazorStretch = { loops: THREE.BufferGeometry[]; ax: number; az: number; bx: number; bz: number };

export class BaseView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly lampMaterial: THREE.MeshStandardNodeMaterial;
  private readonly lampGlow = uniform(0);
  private readonly poolMaterial: THREE.MeshBasicNodeMaterial;
  private readonly signMaterial: THREE.MeshStandardNodeMaterial;
  private disposed = false;

  private readonly razor: { mesh: THREE.Mesh; ax: number; az: number; bx: number; bz: number }[] = [];
  /** The detailed meshes the far mesh stands in for (hidden past detailRange), and the far mesh. */
  private readonly near: THREE.Object3D[] = [];
  private far: THREE.Mesh | null = null;

  /**
   * @param razorRange How near the camera (m) the fence's razor wire is drawn (the quality profile's fenceDetailRange).
   * @param detailRange How near the base's land (m) the camera must be for the detailed base; beyond it, the far mesh.
   */
  constructor(kit: Kit, private readonly assets: AssetLibrary, shadows: boolean, private readonly razorRange = Infinity, private readonly detailRange = Infinity) {
    this.group.name = 'military-base';
    const parts = Object.fromEntries((['stucco', 'concrete', 'roof', 'metal', 'cladding', 'glass', 'asphalt', 'grass', 'paint', 'lamps', 'fence', 'mesh', 'dark'] as Part[]).map((k) => [k, [] as THREE.BufferGeometry[]])) as Record<Part, THREE.BufferGeometry[]>;
    this.ground(parts);
    this.buildings(parts);
    const razor: RazorStretch[] = [];
    this.fixtures(parts, razor);
    this.stores(parts);

    const corr = corrugation();
    const cladding = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42, normalMap: corr, normalScale: new THREE.Vector2(0.55, 0.55) });
    const paint = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    const dark = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8 });
    // Lamps glow in their vertex colour (warm white, or a runway light's green, red or amber) once it gets dark.
    this.lampMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x2a2a2a, roughness: 0.4 });
    this.lampMaterial.emissiveNode = vertexColor().mul(vec3(1, 0.945, 0.84)).mul(this.lampGlow);
    const fence = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.5 });
    const links = chainLink();
    const linkMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.5, map: links, alphaTest: 0.5, side: THREE.DoubleSide });
    const asphalt = kit.material('asphalt');
    this.owned.push(corr, cladding, paint, dark, this.lampMaterial, fence, links, linkMat);
    const materials: Record<Part, THREE.Material> = {
      stucco: kit.material('stucco'),
      concrete: kit.material('concrete'),
      roof: kit.material('roof'),
      metal: kit.material('metal'),
      cladding,
      glass: kit.material('glass'),
      asphalt,
      grass: kit.material('grass'),
      paint,
      lamps: this.lampMaterial,
      fence,
      mesh: linkMat,
      dark,
    };
    if (detailRange < Infinity) {
      const farGeom = farBaseGeometry(parts);
      if (farGeom) {
        const farMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 });
        this.far = new THREE.Mesh(farGeom, farMat);
        this.far.name = 'base-far';
        this.far.receiveShadow = true;
        this.far.castShadow = shadows;
        this.far.visible = false;
        this.group.add(this.far);
        this.geometries.push(farGeom);
        this.owned.push(farMat);
      }
    }
    for (const [name, list] of Object.entries(parts) as [Part, THREE.BufferGeometry[]][]) {
      if (!list.length) continue;
      const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
      for (const g of list) g.dispose();
      this.geometries.push(merged);
      const mesh = new THREE.Mesh(merged, materials[name]);
      mesh.name = `base-${name}`;
      mesh.receiveShadow = name !== 'lamps';
      mesh.castShadow = shadows && !['grass', 'asphalt', 'paint', 'lamps', 'glass', 'mesh'].includes(name);
      this.group.add(mesh);
      if (this.far && (FAR_TONE[name] !== undefined || name === 'mesh')) this.near.push(mesh);
    }

    // The razor wire, a mesh per stretch of fence (same material as the fence, so no new shader), shown near the camera.
    for (const r of razor) {
      const merged = mergeGeometries(r.loops);
      for (const g of r.loops) g.dispose();
      this.geometries.push(merged);
      const mesh = new THREE.Mesh(merged, materials.fence);
      mesh.name = 'base-razor-wire';
      mesh.receiveShadow = true;
      mesh.castShadow = shadows;
      mesh.visible = false;
      this.group.add(mesh);
      this.razor.push({ mesh, ax: r.ax, az: r.az, bx: r.bx, bz: r.bz });
    }

    // The checkpoint's fascia and HQ's name plate.
    const signs = signTexture();
    this.signMaterial = new THREE.MeshStandardNodeMaterial({ map: signs, roughness: 0.6, emissive: 0xffffff, emissiveMap: signs, emissiveIntensity: 0 });
    const fascia = new THREE.PlaneGeometry(ROAD_WIDTH + 4.6, 1.45);
    const uv = fascia.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setY(i, 2 / 3 + uv.getY(i) / 3);
    // On the canopy's east face, read by everyone arriving over the bridge.
    fascia.rotateY(Math.PI / 2).translate(GATE_X + 0.02, 6.4, BASE_ROAD_Z);
    const hq = BASE_BUILDINGS.find((b) => b.id === 'base-hq')!;
    const plate = new THREE.PlaneGeometry(7.5, 0.95);
    const puv = plate.getAttribute('uv');
    for (let i = 0; i < puv.count; i++) puv.setY(i, 1 / 3 + puv.getY(i) / 3);
    plate.rotateY(-Math.PI / 2).translate(hq.x - hq.w / 2 - 2.51, 4.2, hq.z);
    // Over the quartermaster's hatch (the ground-floor window it serves from), on the wall between the storeys. In the
    // same merged mesh and texture as the other two, so it costs no draw call.
    const quartermaster = new THREE.PlaneGeometry(2.4, 0.3);
    const quv = quartermaster.getAttribute('uv');
    for (let i = 0; i < quv.count; i++) quv.setY(i, quv.getY(i) / 3);
    quartermaster.rotateY(-Math.PI / 2).translate(hq.x - hq.w / 2 - 0.03, 3.3, QUARTERMASTER.z);
    const signGeom = mergeGeometries([fascia, plate, quartermaster]);
    fascia.dispose();
    plate.dispose();
    quartermaster.dispose();
    const signMesh = new THREE.Mesh(signGeom, this.signMaterial);
    signMesh.name = 'base-signs';
    this.group.add(signMesh);
    if (this.far) this.near.push(signMesh);
    this.geometries.push(signGeom);
    this.owned.push(signs, this.signMaterial);

    // The flag on HQ's pole, in a fixed ripple.
    const flagTex = flagTexture();
    const flagMat = new THREE.MeshStandardNodeMaterial({ map: flagTex, roughness: 0.85, side: THREE.DoubleSide });
    const flag = new THREE.PlaneGeometry(2.85, 1.5, 12, 1);
    const fp = flag.getAttribute('position');
    for (let i = 0; i < fp.count; i++) {
      const x = fp.getX(i) + 1.425;
      fp.setXYZ(i, x, fp.getY(i), Math.sin(x * 2.2) * 0.12 * (x / 2.85));
    }
    flag.computeVertexNormals();
    flag.rotateY(Math.PI / 2 + 0.6).translate(FLAGPOLE.x, FLAGPOLE.h - 0.95, FLAGPOLE.z);
    const flagMesh = new THREE.Mesh(flag, flagMat);
    flagMesh.name = 'base-flag';
    flagMesh.castShadow = shadows;
    this.group.add(flagMesh);
    if (this.far) this.near.push(flagMesh);
    this.geometries.push(flag);
    this.owned.push(flagTex, flagMat);

    // Floodlit pools on the concrete at night, one instanced quad each: light that multiplies the ground (lit-pool.ts),
    // not the flat additive discs that sat on grass and roofs alike. Floodlights run whiter than street lamps.
    this.poolMaterial = litPoolMaterial({ name: 'base-light-pools', warmth: new THREE.Color(1, 0.9, 0.78) });
    const poolGeom = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const poolMesh = new THREE.InstancedMesh(poolGeom, this.poolMaterial, FLOODLIGHTS.length + 1);
    const m = new THREE.Matrix4();
    FLOODLIGHTS.forEach((f, i) => {
      const reach = 9;
      const [dx, dz] = [-Math.sin(f.yaw), -Math.cos(f.yaw)];
      m.makeScale(26, 1, 26).setPosition(f.x + dx * reach, 0.09, f.z + dz * reach);
      poolMesh.setMatrixAt(i, m);
    });
    // And under the checkpoint canopy.
    m.makeScale(18, 1, 18).setPosition(GATE_X - 6, 0.09, BASE_ROAD_Z);
    poolMesh.setMatrixAt(FLOODLIGHTS.length, m);
    poolMesh.name = 'base-light-pools';
    poolMesh.frustumCulled = false;
    poolMesh.visible = false;
    this.group.add(poolMesh);
    this.geometries.push(poolGeom);
    this.owned.push(this.poolMaterial);
  }

  private modelsAsked = false;

  /** Starts the base's models downloading the first time the camera at (x, z) comes near the base (nearBase). */
  approach(x: number, z: number): void {
    if (this.far) {
      const far = baseDistance(x, z) > this.detailRange;
      this.far.visible = far;
      for (const o of this.near) o.visible = !far;
    }
    for (const r of this.razor) r.mesh.visible = segmentDistance(x, z, r.ax, r.az, r.bx, r.bz) < this.razorRange;
    if (this.modelsAsked || !nearBase(x, z)) return;
    this.modelsAsked = true;
    void this.addModels().catch((e: unknown) => console.warn('base models failed to load', e));
  }

  /** Loads the control tower, watchtowers and guard booth (CC BY models), instanced where they stand. */
  async addModels(): Promise<void> {
    const place = async (id: string, poses: { x: number; z: number; yaw: number; scale: number; y?: number }[], shadows: boolean) => {
      if (!this.assets.has(id) || this.disposed) return;
      const gltf = await this.assets.gltf(id);
      if (this.disposed) return;
      gltf.scene.updateMatrixWorld(true);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      gltf.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const inst = new THREE.InstancedMesh(src.geometry, src.material, poses.length);
        inst.name = `base-${id.split('/').pop()}`;
        poses.forEach((p, i) => {
          m.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale));
          inst.setMatrixAt(i, m.multiply(src.matrixWorld));
        });
        inst.castShadow = shadows;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        this.group.add(inst);
        this.owned.push({ dispose: () => inst.dispose() });
      });
    };
    const tower = BASE_BUILDINGS.find((b) => b.id === 'base-tower')!;
    await Promise.all([
      // The control tower model stands 90 units tall: scaled to 26 m, its cab looking west over the runway.
      place('military/control-tower', [{ x: tower.x, z: tower.z, yaw: CONTROL_TOWER_YAW, scale: CONTROL_TOWER_SCALE }], true),
      // The watchtower's legs start at 55.6 units: scaled to WATCHTOWER_HEIGHT, set down onto the ground.
      place('military/watchtower', WATCHTOWERS.map((t, i) => ({ x: t.x, z: t.z, yaw: (i * Math.PI) / 2, scale: WATCHTOWER_HEIGHT / (1316.9 - 55.6), y: (-55.6 * WATCHTOWER_HEIGHT) / (1316.9 - 55.6) })), true),
      place('military/guard-booth', [{ x: GUARD_BOOTH.x, z: GUARD_BOOTH.z, yaw: -Math.PI / 2, scale: 1 }], true),
    ]);
  }

  /** Turf, the airstrip, aprons, pads, the motor pool lot and their paint. */
  private ground(parts: Record<Part, THREE.BufferGeometry[]>): void {
    const isl = MILITARY_ISLAND;
    const corridor = { west: SPINE_X - ROAD_WIDTH / 2 - 3, east: SPINE_X + ROAD_WIDTH / 2 + 3 };
    const gate = { north: BASE_ROAD_Z - ROAD_WIDTH / 2 - 3, south: BASE_ROAD_Z + ROAD_WIDTH / 2 + 3 };
    const g = 0.035;
    // Turf west of the spine road's corridor and either side of the base road east of it.
    parts.grass.push(flat(isl.west, corridor.west, isl.north, isl.south, g));
    parts.grass.push(flat(corridor.east, isl.east, isl.north, gate.north, g), flat(corridor.east, isl.east, gate.south, isl.south, g));
    // The airfield's strips of made land, north and south of the island: turf either side of the runway.
    for (const l of [AIRFIELD_NORTH, AIRFIELD_SOUTH]) parts.grass.push(flat(l.west, l.east, l.north, l.south, g));
    // The runway (ICAO-style for 30 m): asphalt, white edge lines and centreline dashes; at each end a displaced
    // threshold (arrows down the centre, a transverse bar), threshold stripes, the designator, touchdown-zone bars and
    // the aiming-point blocks.
    const r = RUNWAY;
    const y = 0.07;
    const paintY = 0.08;
    parts.asphalt.push(flat(r.west, r.east, r.north, r.south, y));
    const cx = RUNWAY_X;
    for (const x of [r.west + 0.8, r.east - 0.8]) parts.paint.push(flat(x - 0.45, x + 0.45, r.north + 1, r.south - 1, paintY, WHITE));
    for (let z = THRESHOLDS.north + 110; z < THRESHOLDS.south - 110; z += 30) parts.paint.push(flat(cx - 0.45, cx + 0.45, z, z + 18, paintY, WHITE));
    for (const [end, dir] of [[r.north, 1], [r.south, -1]] as const) {
      const at = (d: number) => end + dir * d;
      const span = (d0: number, d1: number) => [Math.min(at(d0), at(d1)), Math.max(at(d0), at(d1))] as const;
      // Displaced area: arrows pointing at the threshold down the centre line, and a white bar across at it.
      for (let d = 4; d < RUNWAY_DISPLACED - 4; d += 9) {
        const [z0, z1] = span(d, d + 6);
        parts.paint.push(flat(cx - 0.45, cx + 0.45, z0, z1, paintY, WHITE));
        for (const side of [-1, 1]) for (let k = 0; k < 4; k++) {
          const [h0, h1] = span(d + 6 - k * 0.7, d + 6 - k * 0.7 - 0.7);
          parts.paint.push(flat(cx + side * (0.45 + k * 0.6) - 0.3, cx + side * (0.45 + k * 0.6) + 0.3, h0, h1, paintY, WHITE));
        }
      }
      const [b0, b1] = span(RUNWAY_DISPLACED - 1.8, RUNWAY_DISPLACED);
      parts.paint.push(flat(r.west + 1.5, r.east - 1.5, b0, b1, paintY, WHITE));
      // Threshold stripes: four each side of the centre line, 1.8 m wide, 30 m long.
      const [s0, s1] = span(RUNWAY_DISPLACED + 6, RUNWAY_DISPLACED + 28);
      for (let k = 0; k < 4; k++) for (const side of [-1, 1]) {
        const xin = cx + side * (1.8 + k * 3.4);
        parts.paint.push(flat(Math.min(xin, xin + side * 1.8), Math.max(xin, xin + side * 1.8), s0, s1, paintY, WHITE));
      }
      // Read by a pilot landing over this end: on the north end heading south (18), on the south heading north (36).
      parts.paint.push(...groundDigits(dir > 0 ? '18' : '36', cx, at(RUNWAY_DISPLACED + 40), 1.5, dir > 0 ? -1 : 1, paintY, WHITE));
      // Touchdown zone, scaled to this short runway: a pair of bars each side at 55 m, the aiming point (two long
      // blocks) from 75 to 105 m past the threshold.
      for (const d of [55]) {
        const [t0, t1] = span(RUNWAY_DISPLACED + d, RUNWAY_DISPLACED + d + 18);
        for (const side of [-1, 1]) for (let k = 0; k < 2; k++) {
          const x0 = cx + side * (4 + k * 2.2);
          parts.paint.push(flat(Math.min(x0, x0 + side * 1.4), Math.max(x0, x0 + side * 1.4), t0, t1, paintY, WHITE));
        }
      }
      const [a0, a1] = span(RUNWAY_DISPLACED + 75, RUNWAY_DISPLACED + 105);
      for (const side of [-1, 1]) parts.paint.push(flat(Math.min(cx + side * 4, cx + side * 9), Math.max(cx + side * 4, cx + side * 9), a0, a1, paintY, WHITE));
    }
    // Shoulders: a stripe of paler asphalt-grey concrete along each edge.
    for (const [x0, x1] of [[r.west - 2, r.west], [r.east, r.east + 2]] as const) parts.concrete.push(flat(x0, x1, r.north, r.south, 0.06, 0xb9b6ae));
    // The apron and the helicopter apron, a shade lighter than the runway, with yellow taxi lines.
    parts.concrete.push(flat(APRON.west, APRON.east, APRON.north, APRON.south, 0.06, 0xd0cec8));
    parts.concrete.push(flat(HELI_APRON.west, HELI_APRON.east, HELI_APRON.north, HELI_APRON.south, 0.06, 0xd0cec8));
    const tx = (APRON.west + APRON.east) / 2;
    parts.paint.push(flat(tx - 0.12, tx + 0.12, APRON.north + 2, APRON.south - 2, paintY, YELLOW));
    for (const z of [-298, -258]) {
      parts.paint.push(flat(tx, APRON.east, z - 0.12, z + 0.12, paintY, YELLOW));
      // A lead-in stop bar in front of each hangar's doors.
      parts.paint.push(flat(APRON.east - 1.4, APRON.east - 1.0, z - 8, z + 8, paintY, YELLOW));
    }
    // Hold-short bars where the apron meets the runway: two solid, two dashed.
    for (const z of [APRON.north + 4, APRON.south - 4]) {
      for (const off of [0, 0.5]) parts.paint.push(flat(APRON.west + 0.4 + off, APRON.west + 0.6 + off, z - 6, z + 6, paintY, YELLOW));
      for (const off of [1.2, 1.7]) for (let k = -6; k < 6; k += 1.6) parts.paint.push(flat(APRON.west + 0.4 + off, APRON.west + 0.6 + off, z + k, z + k + 0.9, paintY, YELLOW));
    }
    // Helipads: a white square border, the yellow touchdown circle and the white H.
    for (const p of HELIPADS) {
      parts.concrete.push(flat(p.x - 8, p.x + 8, p.z - 8, p.z + 8, 0.075, 0xe0ddd5));
      for (const [a, b2, c, d] of [[-8, 8, -8, -7.6], [-8, 8, 7.6, 8], [-8, -7.6, -8, 8], [7.6, 8, -8, 8]] as const) parts.paint.push(flat(p.x + a, p.x + b2, p.z + c, p.z + d, 0.085, WHITE));
      parts.paint.push(ring(p.x, p.z, 5.6, 6.1, 0.085, YELLOW));
      parts.paint.push(flat(p.x - 1.9, p.x - 1.2, p.z - 2.6, p.z + 2.6, 0.085, WHITE), flat(p.x + 1.2, p.x + 1.9, p.z - 2.6, p.z + 2.6, 0.085, WHITE), flat(p.x - 1.2, p.x + 1.2, p.z - 0.35, p.z + 0.35, 0.085, WHITE));
    }
    // The motor pool: asphalt with parking bays for the vehicles to come.
    parts.asphalt.push(flat(MOTOR_POOL.west, MOTOR_POOL.east, MOTOR_POOL.north, MOTOR_POOL.south, 0.065));
    for (let z = MOTOR_CANOPY.north + 1; z <= MOTOR_CANOPY.south - 1 + 1e-6; z += 4) parts.paint.push(flat(MOTOR_CANOPY.west + 1, MOTOR_CANOPY.west + 6.5, z - 0.06, z + 0.06, 0.075, WHITE), flat(MOTOR_CANOPY.east - 6.5, MOTOR_CANOPY.east - 1, z - 0.06, z + 0.06, 0.075, WHITE));
    // Concrete pads: HQ's forecourt and path, the barracks' paths to the sidewalk, the radome and fuel farm, the tower.
    for (const b of BASE_BUILDINGS) {
      if (b.id.startsWith('base-hangar')) continue;
      if (b.id === 'base-tower') {
        parts.concrete.push(flat(b.x - 6, b.x + 6, b.z - 6, b.z + 6, 0.065, 0xd6d3cc));
        continue;
      }
      if (b.id === 'base-radome') {
        parts.concrete.push(flat(b.x - 6, b.x + 8, b.z - 6, b.z + 10, 0.05, 0xd6d3cc));
        continue;
      }
      // Front path from the sidewalk to the entrance.
      parts.concrete.push(flat(corridor.east, b.x - b.w / 2, b.z - 2.5, b.z + 2.5, 0.05, 0xd6d3cc));
      // A strip of gravel-grey round the building's foot.
      parts.concrete.push(flat(b.x - b.w / 2 - 1, b.x + b.w / 2 + 1, b.z - b.d / 2 - 1, b.z + b.d / 2 + 1, 0.045, 0xbcb8ae));
    }
    parts.concrete.push(flat(FUEL_BUND.west - 1, FUEL_BUND.east + 1, FUEL_BUND.north - 1, FUEL_BUND.south + 1, 0.05, 0xcfcbc2));
    // HQ's forecourt round the flagpole.
    parts.concrete.push(flat(FLAGPOLE.x - 2.5, FLAGPOLE.x + 2.5, FLAGPOLE.z - 2.5, FLAGPOLE.z + 2.5, 0.055, 0xd6d3cc));
    // Speed humps and a STOP line on the inbound lane before the gate.
    parts.paint.push(flat(GATE_X + 1, GATE_X + 1.5, BASE_ROAD_Z - ROAD_WIDTH / 2 + 0.3, BASE_ROAD_Z - 0.3, 0.035, WHITE));
    for (let z = BASE_ROAD_Z - ROAD_WIDTH / 2 + 0.4; z < BASE_ROAD_Z + ROAD_WIDTH / 2 - 0.4; z += 1.2) parts.paint.push(flat(GATE_X + 3, GATE_X + 3.6, z, z + 0.6, 0.035, YELLOW));
    this.wear(parts);
  }

  /**
   * A working airfield's wear, so the ground isn't showroom-clean: black tyre rubber laid down in each touchdown zone
   * (over the paint, as on a real runway), tar-sealed cracks across the asphalt, a few darker patch repairs, the
   * apron's and pads' concrete laid in slabs with sealed joints, and oil drips where aircraft and trucks stand.
   */
  private wear(parts: Record<Part, THREE.BufferGeometry[]>): void {
    const rand = seeded(4111);
    const r = RUNWAY;
    const cx = RUNWAY_X;
    const gauss = () => (rand() + rand() + rand() - 1.5) / 1.5;
    // Rubber: streaks just off the centre line (main wheels 2-3 m either side), thickest at the touchdown point and
    // thinning out down the runway. Landings on 36 touch down past the south threshold, on 18 past the north one.
    for (const [threshold, dir] of [[THRESHOLDS.south, -1], [THRESHOLDS.north, 1]] as const) {
      for (let i = 0; i < 150; i++) {
        const d = 22 + -Math.log(1 - rand() * 0.97) * 38;
        const z = threshold + dir * d;
        const x = cx + gauss() * 3.4;
        const len = 3 + rand() * 16;
        const drift = gauss() * 0.25;
        const shade = 0x2a + Math.floor(rand() * 16);
        parts.paint.push(strip(x, z, x + drift, z + dir * len, 0.22 + rand() * 0.3, 0.083 + rand() * 0.002, (shade << 16) | (shade << 8) | (shade + 2)));
      }
      // The haze of rubber the streaks sit in, down the wheel tracks where most wheels land.
      for (const side of [-1, 1]) {
        const x = cx + side * 2.6;
        parts.paint.push(strip(x, threshold + dir * 28, x, threshold + dir * 95, 3, 0.0812, 0x343536));
      }
    }
    // Sealed cracks: thin black lines wandering across the asphalt.
    for (let i = 0; i < 46; i++) {
      let z = r.north + 6 + rand() * (r.south - r.north - 12);
      let x = r.west + 0.5;
      const steps = 4 + Math.floor(rand() * 4);
      const across = (r.east - r.west - 1) / steps;
      for (let k = 0; k < steps; k++) {
        const nz = z + gauss() * 1.4;
        parts.paint.push(strip(x, z, x + across, nz, 0.05, 0.0825, 0x1b1c1d));
        x += across;
        z = nz;
      }
    }
    // Patch repairs: rectangles of newer, darker asphalt.
    for (let i = 0; i < 9; i++) {
      const z = r.north + 20 + rand() * (r.south - r.north - 40);
      const x = r.west + 2 + rand() * (r.east - r.west - 8);
      parts.paint.push(flat(x, x + 2 + rand() * 4, z, z + 1.5 + rand() * 5, 0.0805, 0x303132));
    }
    // The apron and the helicopter apron in 5 m slabs: sealed joints, and drips and stains where things park.
    const JOINT = 0x8a877f;
    for (const a of [APRON, HELI_APRON]) {
      for (let x = a.west + 5; x < a.east - 0.5; x += 5) parts.paint.push(flat(x - 0.025, x + 0.025, a.north, a.south, 0.0625, JOINT));
      for (let z = a.north + 5; z < a.south - 0.5; z += 5) parts.paint.push(flat(a.west, a.east, z - 0.025, z + 0.025, 0.0625, JOINT));
      for (let i = 0; i < 18; i++) {
        const x = a.west + 1 + rand() * (a.east - a.west - 2);
        const z = a.north + 1 + rand() * (a.south - a.north - 2);
        parts.paint.push(blot(x, z, 0.12 + rand() * 0.32, 0.0635 + i * 0.00002, rand() < 0.5 ? 0x8e8b84 : 0x9c988f, rand));
      }
    }
    // Under each parked aircraft and in the motor pool's bays: darker drips.
    for (const p of HELIPADS) for (let i = 0; i < 4; i++) parts.paint.push(blot(p.x + gauss() * 1.6, p.z + gauss() * 1.6, 0.12 + rand() * 0.25, 0.0865, 0x8c8981, rand));
    for (let i = 0; i < 18; i++) {
      const x = MOTOR_CANOPY.west + 1 + rand() * (MOTOR_CANOPY.east - MOTOR_CANOPY.west - 2);
      const z = MOTOR_CANOPY.north + 1 + rand() * (MOTOR_CANOPY.south - MOTOR_CANOPY.north - 2);
      parts.paint.push(blot(x, z, 0.12 + rand() * 0.3, 0.0765, 0x2a2b2c, rand));
    }
  }

  /**
   * Shipping containers north of Hangar 1 and the sand-filled blast walls round the fuel farm (shared CONTAINERS,
   * HESCO_RUNS, collided by the server as boxes), merged into the parts already drawn, so they cost no draw call.
   */
  private stores(parts: Record<Part, THREE.BufferGeometry[]>): void {
    const { length: L, width: W, height: H } = CONTAINER_SIZE;
    for (const c of CONTAINERS) {
      const [x0, x1, z0, z1, y0] = [c.x - L / 2, c.x + L / 2, c.z - W / 2, c.z + W / 2, c.tier * H];
      // The corrugated box (the cladding's ribbed normal map), its corner posts and rails, and the doors' locking bars.
      parts.cladding.push(box(x0 + 0.08, x1 - 0.08, y0 + 0.1, y0 + H - 0.08, z0 + 0.02, z1 - 0.02, c.colour));
      for (const x of [x0, x1 - 0.16]) for (const z of [z0, z1 - 0.16]) parts.metal.push(box(x, x + 0.16, y0, y0 + H, z, z + 0.16, c.colour));
      for (const [ya, yb] of [[y0, y0 + 0.14], [y0 + H - 0.12, y0 + H]] as const) {
        parts.metal.push(box(x0, x1, ya, yb, z0, z0 + 0.12, c.colour), box(x0, x1, ya, yb, z1 - 0.12, z1, c.colour));
      }
      parts.metal.push(box(x1 - 0.06, x1, y0 + 0.1, y0 + H - 0.1, z0 + 0.1, z1 - 0.1, c.colour));
      for (const z of [z0 + 0.45, z0 + 0.95, z1 - 0.95, z1 - 0.45]) parts.dark.push(box(x1, x1 + 0.05, y0 + 0.15, y0 + H - 0.15, z - 0.025, z + 0.025, 0x3a3c3d));
      // Rust and grime running down from the roof's edge.
      parts.paint.push(box(x0 + 0.1, x1 - 0.1, y0 + H - 0.5, y0 + H - 0.1, z0 + 0.005, z0 + 0.015, 0x4a3a2c), box(x0 + 0.1, x1 - 0.1, y0 + H - 0.5, y0 + H - 0.1, z1 - 0.015, z1 - 0.005, 0x4a3a2c));
    }
    const { width: S, height: HH } = HESCO_SIZE;
    for (const [ax, az, bx, bz] of HESCO_RUNS) {
      const len = Math.hypot(bx - ax, bz - az);
      const n = Math.max(1, Math.round(len / S));
      for (let k = 0; k <= n; k++) {
        const t = k / n;
        const [x, z] = [ax + (bx - ax) * t, az + (bz - az) * t];
        const h = HH - (k % 3 === 1 ? 0.06 : 0);
        // The geotextile sack (sand-coloured, its weave from the stucco's grain), sand slumped on top, and the cage's
        // galvanised mesh edges.
        parts.stucco.push(box(x - S / 2 + 0.02, x + S / 2 - 0.02, 0, h - 0.04, z - S / 2 + 0.02, z + S / 2 - 0.02, 0xb8a37c));
        parts.dark.push(box(x - S / 2 + 0.06, x + S / 2 - 0.06, h - 0.04, h, z - S / 2 + 0.06, z + S / 2 - 0.06, 0xa08c66));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.fence.push(box(x + sx * (S / 2) - 0.02, x + sx * (S / 2) + 0.02, 0, h, z + sz * (S / 2) - 0.02, z + sz * (S / 2) + 0.02, 0xa9adaf));
        for (const y of [0.45, 0.92, h - 0.02]) {
          parts.fence.push(box(x - S / 2, x + S / 2, y - 0.012, y + 0.012, z - S / 2 - 0.01, z - S / 2 + 0.01, 0xa9adaf));
          parts.fence.push(box(x - S / 2, x + S / 2, y - 0.012, y + 0.012, z + S / 2 - 0.01, z + S / 2 + 0.01, 0xa9adaf));
          parts.fence.push(box(x - S / 2 - 0.01, x - S / 2 + 0.01, y - 0.012, y + 0.012, z - S / 2, z + S / 2, 0xa9adaf));
          parts.fence.push(box(x + S / 2 - 0.01, x + S / 2 + 0.01, y - 0.012, y + 0.012, z - S / 2, z + S / 2, 0xa9adaf));
        }
      }
    }
  }

  private buildings(parts: Record<Part, THREE.BufferGeometry[]>): void {
    for (const b of BASE_BUILDINGS) {
      if (b.id === 'base-hangar-1') hangar(b, '1', parts);
      else if (b.id === 'base-hangar-2') hangar(b, '2', parts);
      else if (b.id.startsWith('base-barracks')) {
        block(b, parts, SAND, 3, 3.3);
        const seed = b.id.endsWith('a') ? 11 : 53;
        windowRuns(b).forEach((run, k) => windows(parts, b, run, seed + k * 100));
        entrance(b, parts, 3.2, 3.0, 2.4);
      } else if (b.id === 'base-hq') {
        block(b, parts, HQ_STUCCO, 2, 3.4);
        // Ribbon windows on every face, and a full-height glazed entrance under a portico.
        windowRuns(b).forEach((run, k) => windows(parts, b, run, 77 + k * 100));
        const x0 = b.x - b.w / 2;
        parts.glass.push(box(x0 - 0.05, x0 - 0.01, 0.45, 6.6, b.z - 3.2, b.z + 3.2, 0, 0.95));
        for (let z = b.z - 3.2; z <= b.z + 3.2 + 1e-6; z += 1.6) parts.metal.push(box(x0 - 0.12, x0 - 0.01, 0.45, 6.6, z - 0.05, z + 0.05, FRAME));
        parts.concrete.push(box(x0 - 2.6, x0, 6.6, 7.1, b.z - 4.6, b.z + 4.6));
        for (const z of [b.z - 4.1, b.z - 1.4, b.z + 1.4, b.z + 4.1]) parts.concrete.push(cylinder(x0 - 2.1, z, 0.3, 0.3, 0.2, 6.6, 0xffffff, 16));
        parts.concrete.push(box(x0 - 2.6, x0, 0, 0.2, b.z - 4.6, b.z + 4.6));
        for (const z of [b.z - 2.2, b.z, b.z + 2.2]) parts.lamps.push(box(x0 - 1.7, x0 - 1.1, 6.52, 6.6, z - 0.25, z + 0.25));
      } else if (b.id === 'base-tower') {
        // The operations block at the tower's foot: a single storey with a band of glass; the model's shaft rises out of it.
        parts.concrete.push(box(b.x - 4.5, b.x + 4.5, 0, 0.35, b.z - 4.5, b.z + 4.5));
        parts.stucco.push(box(b.x - 4.2, b.x + 4.2, 0.35, 3.8, b.z - 4.2, b.z + 4.2, 0xd8d4ca));
        // The band is a pane on each face (shared baseGlass), so a shot takes out one side of it.
        const h = 4.25;
        for (const [x0g, x1g, z0g, z1g] of [[-h, h, -h - 0.03, -h + 0.03], [-h, h, h - 0.03, h + 0.03], [-h - 0.03, -h + 0.03, -h, h], [h - 0.03, h + 0.03, -h, h]] as const) {
          parts.glass.push(box(b.x + x0g, b.x + x1g, 1.3, 2.6, b.z + z0g, b.z + z1g, 0, 0.7));
        }
        parts.concrete.push(box(b.x - 4.4, b.x + 4.4, 3.8, 4.1, b.z - 4.4, b.z + 4.4));
      } else if (b.id === 'base-radome') {
        // A white geodesic ball on a concrete drum, with its equipment shelter.
        parts.concrete.push(cylinder(b.x, b.z, 3.6, 3.6, 0, 3.2, 0xdedbd3, 20));
        const ball = new THREE.IcosahedronGeometry(4.1, 2).translate(b.x, 3.2 + 3.6, b.z);
        ball.computeVertexNormals();
        const buv = new Float32Array(ball.getAttribute('position').count * 2);
        ball.setAttribute('uv', new THREE.BufferAttribute(buv, 2));
        parts.dark.push(tint(ball, 0xf0f0ec));
      }
    }
  }

  private fixtures(parts: Record<Part, THREE.BufferGeometry[]>, razor: RazorStretch[]): void {
    // The fence: galvanised posts every 3 m, mesh panels (a fine dark lattice in the vertex colour), top rails and
    // three strands of barbed wire on outriggers, and a coil of razor wire along the top.
    for (const [x0, z0, x1, z1] of FENCE_RUNS) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const [dx, dz] = [(x1 - x0) / len, (z1 - z0) / len];
      const n = Math.max(1, Math.round(len / 3));
      // Outriggers lean out over the water: the runs go clockwise, so outward is (dz, -dx).
      const [ox, oz] = [Math.round(dz), Math.round(-dx)];
      for (let i = 0; i <= n; i++) {
        const [x, z] = [x0 + (dx * len * i) / n, z0 + (dz * len * i) / n];
        parts.fence.push(cylinder(x, z, 0.04, 0.04, 0, FENCE.height, 0x9aa0a2, 6));
        parts.fence.push(box(Math.min(x, x + ox * 0.45) - 0.02, Math.max(x, x + ox * 0.45) + 0.02, FENCE.height - 0.02, FENCE.height + 0.42, Math.min(z, z + oz * 0.45) - 0.02, Math.max(z, z + oz * 0.45) + 0.02, 0x9aa0a2));
      }
      const along = (y0: number, y1: number, out: number, hex: number, t = 0.02) => {
        const [ax, az] = [x0 + ox * out, z0 + oz * out];
        const [bx, bz] = [x1 + ox * out, z1 + oz * out];
        return box(Math.min(ax, bx) - t, Math.max(ax, bx) + t, y0, y1, Math.min(az, bz) - t, Math.max(az, bz) + t, hex);
      };
      parts.fence.push(along(FENCE.height - 0.05, FENCE.height, 0, 0x9aa0a2, 0.025));
      for (const [h, out] of [[0.12, 0.15], [0.26, 0.3], [0.4, 0.44]] as const) parts.fence.push(along(FENCE.height + h, FENCE.height + h + 0.012, out, 0x7c8285, 0.008));
      // The chain-link mesh: one alpha-tested panel per run (UVs in metres), cheap however long the fence.
      const panel = new THREE.BufferGeometry();
      const [yl, yh] = [0.05, FENCE.height - 0.05];
      panel.setAttribute('position', new THREE.Float32BufferAttribute([x0, yl, z0, x1, yl, z1, x1, yh, z1, x0, yl, z0, x1, yh, z1, x0, yh, z0], 3));
      panel.setAttribute('uv', new THREE.Float32BufferAttribute([0, yl, len, yl, len, yh, 0, yl, len, yh, 0, yh], 2));
      panel.computeVertexNormals();
      parts.mesh.push(tint(panel, 0x9aa0a3));
      // Razor wire: a coil of loops along the top, every 0.5 m. It is most of the base's triangles (about 75k round
      // the whole fence), and its 1 cm wire is under a pixel past a few dozen metres, so it goes in short stretches
      // that are drawn only near the camera (razorRange, see showRazor).
      const coils = Math.round(len / 0.5);
      for (const chunk of razorChunks(len)) {
        const loops: THREE.BufferGeometry[] = [];
        for (let k = Math.round(chunk.from * coils); k < Math.round(chunk.to * coils); k++) {
          const t = (k + 0.5) / coils;
          const [x, z] = [x0 + dx * len * t + ox * 0.2, z0 + dz * len * t + oz * 0.2];
          const loop = new THREE.TorusGeometry(0.28, 0.01, 3, 7).rotateY(Math.atan2(dx, dz)).translate(x, FENCE.height + 0.62, z);
          // metreUvs hands back a non-indexed copy already (another toNonIndexed only logs a warning: 1,700 a load).
          loops.push(tint(metreUvs(loop), 0xb2b6b8));
        }
        if (!loops.length) continue;
        const ends = [chunk.from, chunk.to].map((f) => [x0 + ox * 0.2 + (x1 - x0) * f, z0 + oz * 0.2 + (z1 - z0) * f] as const);
        razor.push({ loops, ax: ends[0]![0], az: ends[0]![1], bx: ends[1]![0], bz: ends[1]![1] });
      }
    }

    // The checkpoint: a steel canopy over both lanes with lights under it and the fascia sign, raised barrier arms, the
    // booth (a model), jersey barriers and a STOP sign.
    const [c0, c1] = [GATE_X - 12, GATE_X];
    const [s0, s1] = [BASE_ROAD_Z - ROAD_WIDTH / 2 - 2.5, BASE_ROAD_Z + ROAD_WIDTH / 2 + 2.5];
    for (const x of [c0 + 0.5, c1 - 0.5]) for (const z of [s0 + 0.4, s1 - 0.4]) parts.metal.push(box(x - 0.18, x + 0.18, 0, 5.6, z - 0.18, z + 0.18, 0xd8d8d2));
    parts.metal.push(box(c0, c1, 5.6, 7.2, s0, s1, 0xe4e4de));
    parts.roof.push(box(c0 + 0.15, c1 - 0.15, 7.2, 7.24, s0 + 0.15, s1 - 0.15));
    parts.dark.push(box(c0 + 0.2, c1 - 0.2, 5.55, 5.6, s0 + 0.2, s1 - 0.2, 0x3a3d40));
    for (let x = c0 + 2; x < c1 - 1; x += 3) for (const z of [BASE_ROAD_Z - 2.5, BASE_ROAD_Z + 2.5]) parts.lamps.push(box(x - 0.5, x + 0.5, 5.5, 5.56, z - 0.25, z + 0.25));
    // Barrier arms, up: a post with its counterweight at the kerb of each lane and the striped arm standing near upright.
    for (const [z, side] of [[BASE_ROAD_Z - ROAD_WIDTH / 2 + 0.4, 1], [BASE_ROAD_Z + ROAD_WIDTH / 2 - 0.4, -1]] as const) {
      const x = GATE_X - (side > 0 ? 9 : 3);
      parts.metal.push(box(x - 0.25, x + 0.25, 0, 1.1, z - 0.25, z + 0.25, 0xd6c13a));
      for (let k = 0; k < 9; k++) {
        const y0 = 1.1 + k * 0.5;
        const lean = side * (k * 0.5 + 0.25) * 0.08;
        parts.paint.push(box(x - 0.05, x + 0.05, y0, y0 + 0.5, z + lean - 0.05, z + lean + 0.05, k % 2 ? WHITE : RED));
      }
    }
    for (const b of BARRIERS) {
      // A jersey profile: wide foot, sloped faces, narrow top.
      const [h, w] = [BARRIER_SIZE.height, BARRIER_SIZE.width];
      const shape = new THREE.Shape([new THREE.Vector2(-w / 2, 0), new THREE.Vector2(w / 2, 0), new THREE.Vector2(w / 2 - 0.05, 0.08), new THREE.Vector2(0.16, 0.33), new THREE.Vector2(0.09, h), new THREE.Vector2(-0.09, h), new THREE.Vector2(-0.16, 0.33), new THREE.Vector2(-w / 2 + 0.05, 0.08)]);
      const g = new THREE.ExtrudeGeometry(shape, { depth: BARRIER_SIZE.length - 0.05, bevelEnabled: false }).translate(0, 0, -BARRIER_SIZE.length / 2).rotateY(Math.PI / 2 + b.yaw).translate(b.x, 0, b.z);
      parts.concrete.push(tint(metreUvs(g), 0xe2ded5));
    }
    // STOP sign on the inbound side.
    const sx = GATE_X + 2;
    const sz = BASE_ROAD_Z - ROAD_WIDTH / 2 - 1;
    parts.metal.push(box(sx - 0.04, sx + 0.04, 0, 2.4, sz - 0.04, sz + 0.04, 0x9aa0a2));
    parts.paint.push(tint(metreUvs(new THREE.CylinderGeometry(0.38, 0.38, 0.03, 8).rotateZ(Math.PI / 2).rotateX(Math.PI / 8).translate(sx + 0.04, 2.35, sz)), RED));

    // Fuel farm: two tanks with roof railings and a ladder, inside the bund, and pipework to the apron side.
    for (const t of FUEL_TANKS) {
      parts.metal.push(cylinder(t.x, t.z, t.r, t.r, 0.1, t.h, 0xe6e7e2, 24));
      parts.metal.push(cylinder(t.x, t.z, t.r, t.r * 0.25, t.h, t.h + 0.6, 0xd7d8d3, 24));
      parts.metal.push(box(t.x + t.r - 0.05, t.x + t.r + 0.35, 0.1, t.h + 0.2, t.z - 0.25, t.z + 0.25, STEEL));
    }
    // The bund walls and their step-overs: the same boxes the server collides with.
    for (const q of bundBoxes()) parts.concrete.push(box(q.x - q.hx, q.x + q.hx, q.y - q.hy, q.y + q.hy, q.z - q.hz, q.z + q.hz, 0xd2cec4));
    // The fill point: a short yellow pipe out through the west wall to a hose coupling on the pad.
    parts.metal.push(box(FUEL_BUND.west - 0.8, FUEL_BUND.west + 0.3, 0.45, 0.6, -313.2, -313.05, 0xc9b23a), box(FUEL_BUND.west - 0.95, FUEL_BUND.west - 0.75, 0, 0.75, -313.3, -312.95, STEEL));

    // Radio mast: a three-legged lattice tapering to the top, with a red light (lit at night).
    const mh = RADIO_MAST.h;
    for (let k = 0; k < 3; k++) {
      const a = (k * Math.PI * 2) / 3;
      for (let s = 0; s < 10; s++) {
        const [ya, yb] = [(s * mh) / 10, ((s + 1) * mh) / 10];
        const [ra, rb] = [0.7 * (1 - (0.6 * s) / 10), 0.7 * (1 - (0.6 * (s + 1)) / 10)];
        const [xa, za, xb, zb] = [RADIO_MAST.x + Math.cos(a) * ra, RADIO_MAST.z + Math.sin(a) * ra, RADIO_MAST.x + Math.cos(a) * rb, RADIO_MAST.z + Math.sin(a) * rb];
        parts.metal.push(box(Math.min(xa, xb) - 0.04, Math.max(xa, xb) + 0.04, ya, yb, Math.min(za, zb) - 0.04, Math.max(za, zb) + 0.04, s % 2 ? RED : WHITE));
        if (s % 2 === 0) {
          const a2 = a + (Math.PI * 2) / 3;
          const [xc, zc] = [RADIO_MAST.x + Math.cos(a2) * ra, RADIO_MAST.z + Math.sin(a2) * ra];
          parts.metal.push(box(Math.min(xa, xc) - 0.025, Math.max(xa, xc) + 0.025, ya, ya + 0.05, Math.min(za, zc) - 0.025, Math.max(za, zc) + 0.025, STEEL));
        }
      }
    }
    parts.lamps.push(box(RADIO_MAST.x - 0.15, RADIO_MAST.x + 0.15, mh, mh + 0.3, RADIO_MAST.z - 0.15, RADIO_MAST.z + 0.15));
    for (const [a, b] of [[0, 1.2], [2.1, 0.9]] as const) parts.dark.push(cylinder(RADIO_MAST.x + Math.cos(a) * 0.3, RADIO_MAST.z + Math.sin(a) * 0.3, 0.5, 0.5, mh * 0.75 + b, mh * 0.75 + b + 0.15, 0xe8e8e2, 16));

    // HQ's flagpole, and the windsock by the runway.
    parts.metal.push(cylinder(FLAGPOLE.x, FLAGPOLE.z, 0.09, 0.05, 0, FLAGPOLE.h, 0xe8e8e4, 10));
    parts.metal.push(cylinder(FLAGPOLE.x, FLAGPOLE.z, 0.12, 0.12, FLAGPOLE.h, FLAGPOLE.h + 0.18, 0xd8b23a, 10));
    parts.metal.push(cylinder(WINDSOCK.x, WINDSOCK.z, 0.07, 0.05, 0, WINDSOCK.h, 0xe8e8e4, 8));
    for (let k = 0; k < 5; k++) {
      const sock = new THREE.CylinderGeometry(0.42 - k * 0.06, 0.48 - k * 0.06, 0.7, 12, 1, true).rotateZ(Math.PI / 2 - 0.25).translate(WINDSOCK.x - 0.45 - k * 0.68, WINDSOCK.h - 0.35 - k * 0.17, WINDSOCK.z);
      parts.paint.push(tint(metreUvs(sock), k % 2 ? WHITE : 0xe8671c));
    }

    // The motor pool's canopy: columns, a deep fascia and a roof.
    const mc = MOTOR_CANOPY;
    for (const x of [mc.west + 0.3, mc.east - 0.3]) {
      for (let i = 0; i < mc.columns; i++) {
        const z = mc.north + 0.3 + (i * (mc.south - mc.north - 0.6)) / (mc.columns - 1);
        parts.metal.push(box(x - 0.15, x + 0.15, 0, mc.h, z - 0.15, z + 0.15, FRAME));
      }
    }
    parts.cladding.push(box(mc.west - 0.4, mc.east + 0.4, mc.h, mc.h + 0.5, mc.north - 0.4, mc.south + 0.4, OLIVE));
    for (let z = mc.north + 3; z < mc.south - 2; z += 6) parts.lamps.push(box((mc.west + mc.east) / 2 - 0.6, (mc.west + mc.east) / 2 + 0.6, mc.h - 0.06, mc.h, z - 0.2, z + 0.2));

    // Floodlight masts: a tapered pole with a bar of four lamps aimed out over what they light.
    for (const f of FLOODLIGHTS) {
      parts.metal.push(cylinder(f.x, f.z, 0.2, 0.11, 0, FLOODLIGHT_HEIGHT, 0xb9bdbf, 10));
      const [dx, dz] = [-Math.sin(f.yaw), -Math.cos(f.yaw)];
      const [rx, rz] = [Math.cos(f.yaw), -Math.sin(f.yaw)];
      parts.metal.push(box(f.x - Math.abs(rx) * 1.3 - 0.06, f.x + Math.abs(rx) * 1.3 + 0.06, FLOODLIGHT_HEIGHT - 0.1, FLOODLIGHT_HEIGHT + 0.05, f.z - Math.abs(rz) * 1.3 - 0.06, f.z + Math.abs(rz) * 1.3 + 0.06, STEEL));
      for (const k of [-1.1, -0.37, 0.37, 1.1]) {
        const [x, z] = [f.x + rx * k + dx * 0.25, f.z + rz * k + dz * 0.25];
        parts.metal.push(box(x - 0.24, x + 0.24, FLOODLIGHT_HEIGHT - 0.45, FLOODLIGHT_HEIGHT - 0.05, z - 0.24, z + 0.24, 0x55595c));
        parts.lamps.push(box(x - 0.2 + dx * 0.05, x + 0.2 + dx * 0.05, FLOODLIGHT_HEIGHT - 0.5, FLOODLIGHT_HEIGHT - 0.44, z - 0.2 + dz * 0.05, z + 0.2 + dz * 0.05));
      }
    }

    // Runway lights: white edge lights every 30 m; at each threshold a row of green lights across, with red end lights
    // at the runway's ends; approach lights (white bars of five on the centre line, a crossbar) in each displaced area;
    // and PAPI boxes beside each touchdown zone.
    const edge = (x: number, z: number, hex: number, h = 0.32) => parts.lamps.push(cylinder(x, z, 0.1, 0.07, 0, h, hex, 6));
    for (let z = RUNWAY.north + 3; z <= RUNWAY.south - 3; z += 30) for (const x of [RUNWAY.west - 0.7, RUNWAY.east + 0.7]) edge(x, z, 0xffffff);
    for (const [end, dir] of [[RUNWAY.north, 1], [RUNWAY.south, -1]] as const) {
      const th = end + dir * RUNWAY_DISPLACED;
      for (let x = RUNWAY.west - 1; x <= RUNWAY.east + 1 + 1e-6; x += 2) edge(x, th, 0x38ff6a, 0.25);
      for (let x = RUNWAY.west + 1; x <= RUNWAY.east - 1 + 1e-6; x += 2) edge(x, end + dir * 0.4, 0xff2a1a, 0.25);
      for (let d = 3; d < RUNWAY_DISPLACED - 2; d += 4.5) for (let k = -2; k <= 2; k++) edge(RUNWAY_X + k * 0.9, end + dir * d, 0xffffff, 0.3);
      for (let k = -7; k <= 7; k++) if (Math.abs(k) > 2) edge(RUNWAY_X + k * 0.9, end + dir * 9, 0xffffff, 0.3);
      // PAPI beside the touchdown zone, east of the runway at both ends (the strip's west side is too narrow).
      const pz = th + dir * 90;
      for (let k = 0; k < 4; k++) {
        const px = RUNWAY.east + 3 + k * 1.4;
        parts.metal.push(box(px - 0.5, px + 0.5, 0, 0.35, pz - 0.35, pz + 0.35, 0x9a9c98));
        // Their lamps face the approach: two white, two red, as a pilot on the glide path sees them.
        parts.lamps.push(box(px - 0.35, px + 0.35, 0.35, 0.65, pz - 0.36 * dir - 0.01, pz - 0.36 * dir + 0.01, k < 2 ? 0xffffff : 0xff2a1a));
      }
    }
    for (const p of HELIPADS) for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4;
      parts.lamps.push(cylinder(p.x + Math.cos(a) * 7.3, p.z + Math.sin(a) * 7.3, 0.08, 0.06, 0.07, 0.3, 0xffffff, 6));
    }
  }

  /** 0 by day, 1 at full dark: lamps, signs and the floodlit pools come on. */
  setNight(night: number): void {
    this.lampGlow.value = night * 7;
    this.signMaterial.emissiveIntensity = night * 0.9;
    this.poolMaterial.opacity = night * 0.6;
    const pools = this.group.getObjectByName('base-light-pools');
    if (pools) pools.visible = night > 0.05;
  }

  dispose(): void {
    this.disposed = true;
    for (const g of this.geometries) g.dispose();
    for (const o of this.owned) o.dispose();
    this.group.clear();
  }
}
