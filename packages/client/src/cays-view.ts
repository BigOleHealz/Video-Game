import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bumpMap, cameraPosition, color, float, max, mix, mx_noise_float, positionGeometry, positionWorld, smoothstep, texture, time, uniform, vec2, vec3, attribute } from 'three/tsl';
import {
  BEACH_REACH, PALM_CAY, palmShallowStones, CAY_BANK_BOUNDS, NATURAL_ISLES, NORTH_POINT, NORTH_POINT_BANK_BOUNDS, TURTLE_ROCKS, caveRim, cayNaturalHeight, coverAt, nearSunbreak, cayInland, inMade, MADE_VOID, isleField, isleFieldAt, isleFieldBuild, ISLE_FIELD_STEP, WATER_LEVEL,
  type CayDef, type Cover, type CayTrail, type IsleField, type Land,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import { AERIAL_FAR, AERIAL_MAX, AERIAL_NEAR, HAZE_DAY_COLOR, HAZE_NIGHT_COLOR } from './skyline';
import { squeezePastFar } from './far-layers';
import { sandMaterial } from './underwater';
import { CayFlora, floraBuild, type FloraPlan } from './cays-flora';
import { seaOatsCover } from './sea-oats';
import { CayLandingMaterials, CayLandingView } from './cays-landing';
import { inPoolHole, poolBasin } from './cays-pools';
import { caveCrystalMaterial, caveFormationMaterial, caveRockMaterial, caveRootMaterial, SunbreakView } from './cays-cave';
import { PalmCayTextures } from './palm-cay-look';
import { palmGroundMaterial, palmTrailMaterial } from './palm-cay-ground';
import { CayStones } from './cays-stones';
import { bankY, inSpurGround, SpurGround, spurGroundKey } from './reef/spur-ground';
import { CayBattery } from './cays-battery';
import { gritTrailMaterial, turtleGroundMaterial, type IronshoreMaps } from './turtle-ground';
import { addMudShare, MangroveKeyView, mudBed } from './mangrove-key-view';
import { PROFILES } from './quality';

/**
 * Palm Cay, Mangrove Key and Turtle Rocks drawn (shared world/cays.ts): each key's ground from the very heightfield the
 * physics stands people on (isleField), so what is drawn is what is walked on, painted sand, limestone, scrub and mangrove
 * mud by where it lies (the beaches, the rocky shores, the slopes); the walking routes worn into it; the sandy bank
 * round the keys under the water; and far off, a light proxy of each key squeezed past the far plane, as the highway's.
 *
 * A key's full ground is built only when the camera first comes within reach of it, a slice per frame (it's tens of
 * thousands of triangles), and shown only within the tier's near range; the proxy stands in everywhere else.
 */

type Part = THREE.BufferGeometry;

/** Near range by tier (m from a key's bounds): its full ground draws within it, the proxy past it. */
export const CAY_NEAR = { low: 320, medium: 560, high: 800 } as const;
/** How far past the near range the full ground starts building, so it's ready by the time it's needed. */
const BUILD_LEAD = 250;
/** Every how many field points the drawn ground takes (Low draws a 4 m grid over the physics' 2 m one). */
const STRIDE = { low: 2, medium: 1, high: 1 } as const;
/**
 * A key's drawn ground stride. A key with a cave (Palm Cay) draws the physics' own 2 m grid on every tier: on Low's 4 m
 * grid the sea notch's arch and the cuts' edges fell between cells (the ground hid the arch, and holes showed round it).
 */
function groundStride(c: CayDef, tier: keyof typeof STRIDE): number {
  return c.carve ? 1 : STRIDE[tier];
}
/** The proxy's grid (field points), and the bank's grid (m). */
const PROXY_STRIDE = { low: 3, medium: 2, high: 2 } as const;
/** The Sunbreak Caves' drawn mesh cell (m): Low draws the physics' own. */
const CAVE_CELL = { low: 0.6, medium: 0.45, high: 0.4 } as const;
/**
 * Past `from` metres a coarser proxy still (the keys are low and flat, and a 6 m grid at the spawn, 1 to 2 km off, was
 * 9k triangles on Low for a few pixels of island).
 */
const COARSE = { low: { stride: 8, from: 700 }, medium: { stride: 5, from: 1300 }, high: { stride: 4, from: 1700 } } as const;
const BANK_STEP = { low: 16, medium: 10, high: 8 } as const;
/** How far from the bank's box (m) it draws: the pale water over it is seen from the bridge and the shore across the bay. */
const BANK_SEEN = { low: 400, medium: 1200, high: 1600 } as const;
/** Rows of the ground built per frame while a key is being built. */
const ROWS_PER_FRAME = 24;
/** How far ahead of the proxy's range (m past COARSE.from) its ground starts building. */
const PROXY_LEAD = 400;
/**
 * How near (m from its box) North Point's field starts being worked out, and how many of its rows a frame: from the high
 * bridge's crest it's about 3 km off, from the spawn 5.4 km (past it: the far land's squeeze shows nothing that small).
 */
const POINT_LEAD = 3600;
const POINT_ROWS_PER_FRAME = 1;
/** Slices of a key's flora plan worked through per frame (each a column or so of its scan: a few milliseconds). */
const PLANT_SLICES = 3;
/** How far under street level the isle's ground is drawn where it meets made ground, and where the far proxy fills it. */
const MADE_UNDER = 0.04;
const MADE_PROXY_Y = -0.15;
/** The far proxy's cover over made ground (sand, scrub, rock, mud): the blocks' lawns, palms and paving averaged. */
const MADE_PROXY_COVER = [0.15, 0.5, 0.35, 0];

/** The ground's cover (shared world/cay-scrub.ts, which plans the thickets from it too). */
export { caveRim, coverAt, type Cover };

interface GroundParts {
  land: Part;
  seabed: Part;
}

/**
 * A key's drawn ground, a few rows at a time (yield between slices): the field's grid at `stride`, split along each
 * cell's diagonal as the collider is, the triangles above the water in `land` (with its cover per vertex) and those under
 * it in `seabed`.
 */
export function* groundBuild(c: CayDef, f: IsleField, stride: number, rowsPerSlice = Infinity, proxy = false): Generator<void, GroundParts> {
  const [x0, z0] = [f.cx - f.sizeX / 2, f.cz - f.sizeZ / 2];
  const ni = Math.floor((f.rows - 1) / stride) + 1;
  const nj = Math.floor((f.cols - 1) / stride) + 1;
  const step = ISLE_FIELD_STEP * stride;
  const pos = new Float32Array(ni * nj * 3);
  const height = (i: number, j: number) => f.heights[i * stride * f.cols + j * stride]!;
  // Made ground on the isle (CayDef.made: the Strip's blocks) draws itself. Near, the isle's ground under it is a hole and
  // the cells straddling its edge sit a few centimetres under its paving, so the two don't fight for the depth buffer. The
  // far proxy fills it in flat a little under street level instead, so the island reads whole from far off once the
  // made ground's own drawing stops (main.ts STRIP_SHOW).
  const made = new Uint8Array(c.made ? ni * nj : 0);
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const k = (i * nj + j) * 3;
      pos[k] = x0 + i * step;
      pos[k + 1] = height(i, j);
      pos[k + 2] = z0 + j * step;
      if (c.made && inMade(c, pos[k]!, pos[k + 2]!)) {
        if (pos[k + 1]! <= MADE_VOID + 0.01) {
          made[i * nj + j] = 1;
          pos[k + 1] = MADE_PROXY_Y;
        } else pos[k + 1] = Math.min(pos[k + 1]!, 0) - MADE_UNDER;
      }
    }
  }
  // Cover: the slope from the neighbours, how far in from the coast (the slow part: a walk round the coast per point).
  const cover = new Float32Array(ni * nj * 4);
  let done = 0;
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const k = i * nj + j;
      // (Under made ground the cover is set below: the hole near, the blocks' average in the proxy.)
      if (made.length && made[k]) continue;
      const [x, y, z] = [pos[k * 3]!, pos[k * 3 + 1]!, pos[k * 3 + 2]!];
      const hx = (height(Math.min(ni - 1, i + 1), j) - height(Math.max(0, i - 1), j)) / (2 * step);
      const hz = (height(i, Math.min(nj - 1, j + 1)) - height(i, Math.max(0, j - 1))) / (2 * step);
      const slope = Math.atan(Math.hypot(hx, hz));
      const inland = y > WATER_LEVEL - 0.5 ? cayInland(c, x, z) : -BEACH_REACH;
      const cv = coverAt(c, x, z, y, inland, slope, caveRim(stride));
      // North Point's dunes: the ground under the sea oats takes a dusting of their green (sea-oats.ts), so a dune reads
      // as grown over from further off than the clumps are drawn.
      if (c === NORTH_POINT && inland > 10) {
        const stain = 0.7 * seaOatsCover(x, z, y);
        cv.scrub += cv.sand * stain;
        cv.sand -= cv.sand * stain;
      }
      cover.set([cv.sand, cv.scrub, cv.rock, cv.mud], k * 4);
    }
    if (++done % rowsPerSlice === 0) yield;
  }
  // Where a cave lies open to the sky (the Sunbreak Caves' cuts and skylight), the cave's own rock is drawn: holes here.
  const hole = new Uint8Array(ni * nj);
  // (The far proxy's fill over made ground reads as the blocks do from afar, lawns and paving, not as bare sand.)
  for (let k = 0; k < made.length; k++) if (made[k]) cover.set(MADE_PROXY_COVER, k * 4);
  // Round each tide pool on the 2 m grid, its basin's own finer mesh is drawn instead (cays-pools.ts).
  if (stride === 1 && c.pools.length) {
    for (let k = 0; k < ni * nj; k++) if (inPoolHole(c, pos[k * 3]!, pos[k * 3 + 2]!)) hole[k] = 1;
  }
  if (c.carve) {
    for (let k = 0; k < ni * nj; k++) {
      const [x, y, z] = [pos[k * 3]!, pos[k * 3 + 1]!, pos[k * 3 + 2]!];
      if (!nearSunbreak(x, z)) continue;
      // Carved below the key's own ground (out over the water the natural height is 0 and the field is the seabed's).
      const natural = cayNaturalHeight(c, x, z);
      if (natural > 0 && y < natural - 1e-4) hole[k] = 1;
    }
  }
  const land: number[] = [];
  const sea: number[] = [];
  for (let i = 0; i + 1 < ni; i++) {
    for (let j = 0; j + 1 < nj; j++) {
      const a = i * nj + j;
      const b = (i + 1) * nj + j;
      const cc = (i + 1) * nj + j + 1;
      const d = i * nj + j + 1;
      // Split along the diagonal from (i, j) to (i + 1, j + 1), as the collider's cells are; wound to face up.
      for (const [p, q, r] of [[a, d, cc], [a, cc, b]] as const) {
        if (hole[p] || hole[q] || hole[r]) continue;
        // Near, a triangle wholly under made ground isn't drawn; one straddling its edge is, sloping a few centimetres
        // under its paving (a hole there on Low's 4 m grid left a slit of water showing along the Strip's beach).
        if (!proxy && made.length && made[p] && made[q] && made[r]) continue;
        const top = Math.max(pos[p * 3 + 1]!, pos[q * 3 + 1]!, pos[r * 3 + 1]!);
        (top > WATER_LEVEL + 0.02 ? land : sea).push(p, q, r);
      }
    }
  }
  const make = (index: number[], withCover: boolean): Part => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    if (withCover) g.setAttribute('cover', new THREE.Float32BufferAttribute(cover, 4));
    g.setIndex(index);
    g.computeVertexNormals();
    return compact(g);
  };
  return { land: make(land, true), seabed: make(sea, false) };
}

/** Drops the vertices no triangle uses (each half of the split grid shares the whole vertex array until now). */
function compact(g: Part): Part {
  const index = g.index!.array;
  const map = new Int32Array(g.getAttribute('position').count).fill(-1);
  let n = 0;
  for (let k = 0; k < index.length; k++) if (map[index[k]!]! < 0) map[index[k]!] = n++;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const src = g.getAttribute(name) as THREE.BufferAttribute;
    const size = src.itemSize;
    const arr = new Float32Array(n * size);
    for (let v = 0; v < map.length; v++) if (map[v]! >= 0) for (let s = 0; s < size; s++) arr[map[v]! * size + s] = src.array[v * size + s]!;
    out.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
  }
  out.setIndex(Array.from(index, (v) => map[v]!));
  g.dispose();
  return out;
}

/** How long each band of a long isle's near ground is (m along z). */
const BAND_LENGTH = 150;

/**
 * Splits a ground part into bands along z by each triangle's centre, each its own compact geometry (so each can be
 * hidden and freed on its own). The part itself is freed.
 */
export function bandsOf(g: Part, north: number, south: number, length = BAND_LENGTH): { geometry: Part; north: number; south: number }[] {
  const n = Math.max(1, Math.ceil((south - north) / length));
  const pos = g.getAttribute('position');
  const index = g.index!;
  const lists: number[][] = Array.from({ length: n }, () => []);
  for (let t = 0; t < index.count; t += 3) {
    const [a, b, c] = [index.getX(t), index.getX(t + 1), index.getX(t + 2)];
    const z = (pos.getZ(a) + pos.getZ(b) + pos.getZ(c)) / 3;
    lists[Math.min(n - 1, Math.max(0, Math.floor((z - north) / length)))]!.push(a, b, c);
  }
  const out: { geometry: Part; north: number; south: number }[] = [];
  lists.forEach((list, i) => {
    if (!list.length) return;
    const sub = new THREE.BufferGeometry();
    for (const name of Object.keys(g.attributes)) sub.setAttribute(name, g.getAttribute(name));
    sub.setIndex(list);
    // (compact copies what the band uses: its geometry shares nothing with the others.)
    out.push({ geometry: compactShared(sub), north: north + i * length, south: north + (i + 1) * length });
  });
  g.dispose();
  return out;
}

/** compact() for a geometry whose attributes another still holds: copies without freeing the source's buffers. */
function compactShared(g: Part): Part {
  const index = g.index!.array;
  const map = new Int32Array(g.getAttribute('position').count).fill(-1);
  let n = 0;
  for (let k = 0; k < index.length; k++) if (map[index[k]!]! < 0) map[index[k]!] = n++;
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(g.attributes)) {
    const src = g.getAttribute(name) as THREE.BufferAttribute;
    const size = src.itemSize;
    const arr = new Float32Array(n * size);
    for (let v = 0; v < map.length; v++) if (map[v]! >= 0) for (let s = 0; s < size; s++) arr[map[v]! * size + s] = src.array[v * size + s]!;
    out.setAttribute(name, new THREE.Float32BufferAttribute(arr, size));
  }
  out.setIndex(Array.from(index, (v) => map[v]!));
  return out;
}

/** A worn footpath along a trail: a ribbon on the ground, `width` across, its edges ragged in the shader. */
export function trailRibbon(t: CayTrail, f: IsleField, width = 1.5): Part {
  const pos: number[] = [];
  const edge: number[] = [];
  const index: number[] = [];
  const pts = t.points;
  // Points every metre along the polyline.
  const samples: [number, number, number, number][] = [];
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1]!;
    const [bx, bz] = pts[i]!;
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len));
    for (let s = i === 1 ? 0 : 1; s <= n; s++) samples.push([ax + ((bx - ax) * s) / n, az + ((bz - az) * s) / n, (bx - ax) / len, (bz - az) / len]);
  }
  samples.forEach(([x, z, dx, dz], k) => {
    // Across: the left-hand normal, averaged with the next segment's at corners by sampling densely.
    const [nx, nz] = [-dz, dx];
    for (const side of [-1, 1]) {
      const [px, pz] = [x + nx * side * (width / 2), z + nz * side * (width / 2)];
      const y = isleFieldAt(f, px, pz) ?? 0;
      pos.push(px, Math.max(y, WATER_LEVEL + 0.05) + 0.03, pz);
      edge.push(side);
    }
    if (k > 0) {
      const a = (k - 1) * 2;
      index.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('edge', new THREE.Float32BufferAttribute(edge, 1));
  g.setIndex(index);
  g.computeVertexNormals();
  // Face up, whichever way the strip happened to wind.
  const nrm = g.getAttribute('normal');
  if (nrm.count && nrm.getY(0) < 0) {
    const ix = g.index!;
    for (let k = 0; k < ix.count; k += 3) {
      const t0 = ix.getX(k + 1);
      ix.setX(k + 1, ix.getX(k + 2));
      ix.setX(k + 2, t0);
    }
    g.computeVertexNormals();
  }
  return g;
}

/**
 * The sandy bank under the water round the keys, on a coarse grid: `open` leaves out what each key's own ground covers,
 * and `under[k]` is that part for key k, drawn while its own ground isn't (it's far, and only its proxy draws).
 */
export function bankGeometry(
  lands: readonly Land[], fields: readonly IsleField[], step: number, b: { west: number; east: number; north: number; south: number } = CAY_BANK_BOUNDS, reef = true,
): { open: Part; under: Part[] } {
  const ni = Math.ceil((b.east - b.west) / step) + 1;
  const nj = Math.ceil((b.south - b.north) / step) + 1;
  const pos = new Float32Array(ni * nj * 3);
  // Under a key's own ground (its seabed skirt reaches BEACH_REACH out), the bank is let down a little, out of its way.
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const [x, z] = [b.west + i * step, b.north + j * step];
      const k = (i * nj + j) * 3;
      pos[k] = x;
      pos[k + 1] = bankY(lands, fields, x, z);
      pos[k + 2] = z;
    }
  }
  const open: number[] = [];
  const under: number[][] = fields.map(() => []);
  const spurKey = reef ? spurGroundKey(fields) : -1;
  // Which key's skirt a grid point is well inside (its ground, or its skirt's sand, is there instead), or -1.
  const inside = (i: number, j: number) => {
    const k = (i * nj + j) * 3;
    return fields.findIndex((f) => {
      const h = isleFieldAt(f, pos[k]!, pos[k + 2]!);
      return h !== undefined && h > WATER_LEVEL - 6;
    });
  };
  for (let i = 0; i + 1 < ni; i++) {
    for (let j = 0; j + 1 < nj; j++) {
      const a = i * nj + j;
      const bb = (i + 1) * nj + j;
      const c = (i + 1) * nj + j + 1;
      const d = i * nj + j + 1;
      const key = inside(i, j);
      const covered = key >= 0 && inside(i + 1, j) === key && inside(i, j + 1) === key && inside(i + 1, j + 1) === key;
      // Turtle Rocks' reef draws its own fine ground (reef/spur-ground.ts) with the key's near ground.
      const reef = spurKey >= 0 && inSpurGround(step, pos[a * 3]!, pos[a * 3 + 2]!);
      (reef ? under[spurKey]! : covered ? under[key]! : open).push(a, d, c, a, c, bb);
    }
  }
  const part = (index: number[]) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos.slice(), 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return compact(g);
  };
  return { open: part(open), under: under.map(part) };
}

/** A geometry with a 32-bit index (a plain running one if it had none), for packing into a batch. */
function withIndex(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = g.clone();
  const n = withIndexCount(g);
  const index = new Uint32Array(n);
  if (g.index) for (let i = 0; i < n; i++) index[i] = g.index.getX(i);
  else for (let i = 0; i < n; i++) index[i] = i;
  out.setIndex(new THREE.BufferAttribute(index, 1));
  return out;
}

function withIndexCount(g: THREE.BufferGeometry): number {
  return g.index ? g.index.count : g.getAttribute('position').count;
}

/** The far proxy of one key: its ground above the water on a coarse grid, coloured by its cover. */
export function proxyGeometry(c: CayDef, f: IsleField, stride: number = PROXY_STRIDE.medium): Part {
  const parts = groundBuild(c, f, stride, Infinity, true);
  let r = parts.next();
  while (!r.done) r = parts.next();
  r.value.seabed.dispose();
  return r.value.land;
}

export interface CayMaterials {
  sand: THREE.Material;
  grass: THREE.Material;
  /** The docks' deck boards and pilings (Mangrove Key's overlook is built of them). */
  deck?: THREE.Material;
  timber?: THREE.Material;
  /** Turtle Rocks battery's walls. */
  concrete?: THREE.Material;
}

/** Flat 1x1 placeholder texture (dev builds without the asset sets). */
function flatTexture(r: number, g: number, b: number): THREE.DataTexture {
  const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.needsUpdate = true;
  return t;
}

/**
 * The keys' ground material: the kit's sand and grass sets and the reef-rock set (as dry limestone), blended by the
 * per-vertex cover, broken up by noise so the joins wander, damp and darker down at the waterline.
 */
function groundMaterial(
  materials: CayMaterials, rockMap: THREE.Texture, placeholders: THREE.Texture[], litterAt?: (uv: Parameters<typeof texture>[1]) => THREE.TextureNode,
): { material: THREE.MeshStandardNodeMaterial; rockNode: THREE.TextureNode } {
  const sandMap = (materials.sand as THREE.MeshStandardNodeMaterial).map ?? placeholders[0]!;
  const grassMap = (materials.grass as THREE.MeshStandardNodeMaterial).map ?? placeholders[1]!;
  const p = positionWorld.xz;
  const cover = attribute<'vec4'>('cover', 'vec4');
  // Two scales of noise: the joins between covers wander, and each cover is mottled.
  const n1 = mx_noise_float(vec2(p.x.mul(0.21), p.y.mul(0.21)));
  const n2 = mx_noise_float(vec2(p.x.mul(0.9).add(7), p.y.mul(0.9)));
  const sandTex = texture(sandMap, p.div(3.5)).rgb;
  // Sand: pale coral sand, a little warmer back from the water.
  const sand = sandTex.mul(vec3(1.02, 0.97, 0.88)).mul(n2.mul(0.06).add(1));
  // Scrub: the lawn set darkened and dried to the olive and straw of salt-blown coastal scrub, with bare sandy soil
  // showing between the clumps.
  const grassTex = texture(grassMap, p.div(1.7)).rgb;
  const dry = smoothstep(-0.2, 0.6, mx_noise_float(vec2(p.x.mul(0.06).add(3), p.y.mul(0.06))));
  // Desaturated toward the grey-green of sea grape, buttonwood and salt-burnt grass rather than a lawn's green.
  const grassLum = grassTex.dot(vec3(0.3, 0.55, 0.15));
  const dull = mix(vec3(grassLum), grassTex, 0.55);
  const greens = mix(dull.mul(vec3(0.86, 0.88, 0.5)), dull.mul(vec3(1.15, 0.98, 0.58)), dry.mul(0.75));
  // Coral soil: pale grey-tan grit and shell between the plants.
  // Bare earth between the clumps: grey-brown grit and leaf litter, textured by the lawn's own light and shade.
  const soil = mix(vec3(0.16, 0.125, 0.085), vec3(0.24, 0.19, 0.13), smoothstep(-0.4, 0.5, n2)).mul(grassLum.mul(0.9).add(0.65));
  let scrub = mix(greens, soil, smoothstep(0.15, 0.7, n2.add(n1.mul(0.5))).mul(0.5));
  // Limestone: the reef-rock set's detail over pale grey-cream, pitted and darker in its hollows.
  const rockNode = texture(rockMap, p.div(2.6));
  const rockLum = rockNode.rgb.dot(vec3(0.3, 0.55, 0.15));
  // Weathered ironshore is dark: grey-brown with black algal crust in the pits, paler only on fresh edges.
  const rock = mix(vec3(0.12, 0.115, 0.1), vec3(0.4, 0.37, 0.31), rockLum.mul(1.5).clamp(0, 1)).mul(n1.mul(0.12).add(1));
  // Mangrove mud: peaty brown under a litter of fallen leaves (olive and tan), not the grey of wet silt, which under
  // the sky's fill read as a blue-grey plain.
  const litter = smoothstep(0.1, 0.55, mx_noise_float(vec2(p.x.mul(1.7).add(3), p.y.mul(1.7))));
  // (Linear values: wet peat is near black, the litter a dull olive-tan.)
  const peat = mix(vec3(0.034, 0.027, 0.018), vec3(0.06, 0.045, 0.028), smoothstep(-0.3, 0.5, n2));
  let mud = mix(peat, mix(vec3(0.085, 0.07, 0.035), vec3(0.12, 0.08, 0.04), n1.mul(0.5).add(0.5)), litter.mul(0.6));
  if (litterAt) {
    // Mangrove Key: real fallen leaves (the leaf-litter set) pressed into the peat, browned and wet-dark, thicker in
    // drifts and thinning to bare black-brown mud in the hollows, with a scatter of yellow fresh-fallen leaves.
    const leaves = litterAt(p.div(1.3)).rgb;
    const leafLum = leaves.dot(vec3(0.3, 0.55, 0.15));
    const brown = mix(vec3(leafLum), leaves, 0.5).mul(vec3(0.44, 0.39, 0.26));
    const drift = smoothstep(-0.45, 0.4, n2.add(mx_noise_float(vec2(p.x.mul(0.33).add(5), p.y.mul(0.33))).mul(0.6)));
    // (Bare peat a warm dark brown, not near black: under the sky's blue fill black mud reads as slate.)
    const bare = mix(vec3(0.062, 0.046, 0.03), vec3(0.085, 0.064, 0.04), smoothstep(-0.3, 0.5, n2));
    mud = mix(bare, brown, drift.mul(0.75).add(0.2));
    // Up on the dry ridge, a hardwood hammock's floor: drier fallen leaves (tan and grey-brown) over sandy marl, with
    // only scattered tufts of salt grass where the canopy opens, not the other keys' lawn of coastal scrub.
    const dryLeaves = mix(vec3(leafLum), leaves, 0.6).mul(vec3(0.62, 0.53, 0.38));
    const tufts = smoothstep(0.25, 0.65, n1.add(n2.mul(0.35)));
    scrub = mix(mix(dryLeaves, soil, smoothstep(0.2, 0.75, n2).mul(0.35)), greens, tufts.mul(0.55));
  }
  // Sharpen the shares by the noise so the joins are patchy rather than smeared.
  // Only where two covers meet: a pure cover stays pure (else pale sand blotches the scrub everywhere).
  const jitter = n1.mul(0.22).mul(cover.x.mul(cover.y).mul(4).clamp(0, 1));
  const rockJitter = n2.mul(0.12).mul(cover.z.mul(float(1).sub(cover.z)).mul(4).clamp(0, 1));
  const w = vec3(cover.x.add(jitter), cover.y.sub(jitter), cover.z.add(rockJitter)).max(0);
  let wm = cover.w.max(0);
  // Mangrove Key: the low ground's peat follows the contour per pixel (coverAt gives it per vertex, which on the 4 m
  // ground grid left straight-edged triangles of hammock floor in the mud), its edge broken up by the noise.
  if (litterAt) wm = max(wm, float(1).sub(smoothstep(1.1, 1.75, positionWorld.y.add(n1.mul(0.3)).add(n2.mul(0.12)))));
  const total = w.x.add(w.y).add(w.z).add(wm).max(0.001);
  let col = sand.mul(w.x).add(scrub.mul(w.y)).add(rock.mul(w.z)).add(mud.mul(wm)).div(total);
  // Damp and darker in the last few tens of centimetres above the water (and the swash).
  const wet = smoothstep(WATER_LEVEL + 0.55, WATER_LEVEL + 0.05, positionWorld.y);
  col = col.mul(mix(float(1), mix(float(0.62), float(0.5), wm.div(total)), wet));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  m.colorNode = col;
  // Wet mud is matte with litter and dark (glossy, it mirrored the sky as a pale lavender apron round Mangrove Key).
  const mudShare = wm.div(total);
  m.roughnessNode = mix(mix(float(0.97), float(0.93), w.z.div(total)), mix(float(0.45), float(0.8), mudShare), wet);
  // Relief on the rock from its own light and dark.
  m.normalNode = bumpMap(rockLum.mul(w.z.div(total)), float(0.35));
  // Mangrove mud lies under a closed canopy and among the roots, where the open sky's blue fill barely reaches: left
  // at full sky light, the dark peat read as a cold slate plain.
  if (litterAt) m.aoNode = mix(float(1), float(0.5), mudShare);
  m.name = 'cay-ground';
  return { material: m, rockNode };
}

/** The worn footpath: trodden sand and grit, its edges ragged. */
function trailMaterial(materials: CayMaterials, placeholders: THREE.Texture[]): THREE.MeshStandardNodeMaterial {
  const sandMap = (materials.sand as THREE.MeshStandardNodeMaterial).map ?? placeholders[0]!;
  const p = positionWorld.xz;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.97, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -6 });
  const tex = texture(sandMap, p.div(2.2)).rgb;
  const n = mx_noise_float(vec2(p.x.mul(1.3), p.y.mul(1.3)));
  m.colorNode = tex.mul(vec3(0.86, 0.8, 0.7)).mul(n.mul(0.08).add(0.92));
  // Ragged edges: the strip thins out toward its sides by the noise, cut by the alpha test.
  const edge = attribute<'float'>('edge', 'float').abs();
  m.opacityNode = smoothstep(float(1), float(0.55), edge.add(n.mul(0.35)));
  m.alphaTest = 0.5;
  m.name = 'cay-trail';
  return m;
}

interface KeyView {
  def: CayDef;
  land: Land;
  field: IsleField;
  bounds: { west: number; east: number; north: number; south: number };
  near: THREE.Group;
  proxy: THREE.Mesh;
  /** The proxy seen from far off. */
  coarse: THREE.Mesh;
  /** The proxy's ground being built, a slice a frame, once the camera nears its range; the coarse proxy stands in till then. */
  proxyBuild: Generator<void, GroundParts> | null;
  proxyBuilt: boolean;
  build: Generator<void, GroundParts> | null;
  built: boolean;
  under?: THREE.Mesh;
  /**
   * A long isle's near ground and seabed in bands along it (North Point with the Strip runs 3 km): each band draws only
   * within the near range of the camera, the proxy behind standing in for the rest.
   */
  bands?: { mesh: THREE.Mesh; north: number; south: number }[];
  /** Its coarse proxy in the same bands: each drawn while its near band isn't (and the whole coarse proxy isn't). */
  coarseBands?: { mesh: THREE.Mesh; north: number; south: number }[];
  /** The key's flora being planned, a few slices a frame once its ground is in. */
  planting?: Generator<void, FloraPlan> | null;
}

export class CaysView {
  readonly group = new THREE.Group();
  /** Every key's far proxies, squeezed past the far plane: register with FarLayers, which hides them under water. */
  readonly farGroup = new THREE.Group();
  private readonly keys: KeyView[] = [];
  /**
   * Every key's coarse proxy in one mesh (they share a material): from the mainland all of them stand far off at once,
   * a draw each. Whatever coarse proxies a frame shows draw here instead, their runs of the index packed together.
   */
  private coarseBatch: { mesh: THREE.Mesh; full: Uint32Array; spans: { key: KeyView; start: number; count: number }[]; shown: string } | null = null;
  /** What grows on the keys (cays-flora.ts), planted as each key's ground is built. */
  readonly flora: CayFlora;
  /** Each key's landing marks and tide pools (cays-landing.ts). */
  private readonly landingMats = new CayLandingMaterials();
  private readonly landings: CayLandingView[] = [];
  /** The Sunbreak Caves under Palm Cay (cays-cave.ts), drawn with the key's near ground. */
  readonly sunbreak: SunbreakView | null = null;
  /** Mangrove Key's fringe, overlook and wade (mangrove-key-view.ts), built with the key's near ground. */
  mangrove: MangroveKeyView | null = null;
  private readonly timbers: { deck: THREE.Material | null; timber: THREE.Material | null };
  /** Palm Cay's and the caves' own texture sets (palm-cay-look.ts). */
  private readonly palmTex: PalmCayTextures;
  /** 1 by day, 0 at night: the caves' bounced sunlight. */
  private readonly daylight = uniform(1);
  /** Palm Cay's own ground (palm-cay-ground.ts): leaf litter and coral rock rather than the other keys' look. */
  private readonly palmGround: THREE.MeshStandardNodeMaterial;
  /** Palm Cay's trail: trodden coral grit through the coppice (palm-cay-ground.ts). */
  private readonly palmTrail: THREE.MeshStandardNodeMaterial;
  private readonly eye = new THREE.Vector3();
  private readonly geometries: Part[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly ground: THREE.MeshStandardNodeMaterial;
  /** Turtle Rocks' ground: the same blend with its bare rock in weathered ironshore (the `ironshore` set). */
  private readonly ironGround: THREE.MeshStandardNodeMaterial;
  private readonly ironMaps: IronshoreMaps;
  private readonly ironHeld: THREE.Texture[] = [];
  /** Turtle Rocks' shore outcrops and boulders (cays-stones.ts). */
  private readonly stones: CayStones;
  /** Turtle Rocks' spur-and-groove reef ground (reef/spur-ground.ts), built with the key's near ground. */
  private spurGround: SpurGround | null = null;
  private readonly lands: readonly Land[];
  private readonly fields: IsleField[] = [];
  /** Turtle Rocks' coastal battery and its guns (cays-battery.ts). */
  readonly battery: CayBattery;
  private readonly trail: THREE.MeshStandardNodeMaterial;
  private readonly gritTrail: THREE.MeshStandardNodeMaterial;
  private readonly seabed: THREE.MeshStandardNodeMaterial;
  private readonly far: THREE.MeshStandardNodeMaterial;
  private readonly bank: THREE.Mesh;
  /** North Point's bank (its flats and Atlantic shelf), seen the same way as the keys'. */
  private pointBank: THREE.Mesh | null = null;
  /** North Point, until its field is worked out (a few rows a frame within POINT_LEAD). */
  private pointPending: { def: CayDef; land: Land; build: Generator<void, IsleField> | null } | null = null;
  private readonly rockNode: THREE.TextureNode;
  private readonly mangroveGround: THREE.MeshStandardNodeMaterial;
  private readonly mangroveRock: THREE.TextureNode;
  private readonly haze = uniform(HAZE_DAY_COLOR.clone());
  private rockRequested = false;
  private disposed = false;

  constructor(
    lands: readonly Land[],
    materials: CayMaterials,
    private readonly tier: 'low' | 'medium' | 'high',
    private readonly assets: AssetLibrary | null = null,
  ) {
    this.lands = lands;
    this.group.name = 'cays';
    this.farGroup.name = 'cays-far';
    this.group.add(this.farGroup);
    this.timbers = { deck: materials.deck ?? null, timber: materials.timber ?? null };
    this.flora = new CayFlora(assets ?? null, tier);
    const placeholders0 = [flatTexture(200, 188, 160), flatTexture(96, 108, 64), flatTexture(150, 146, 138)];
    this.textures.push(...placeholders0);
    this.palmTex = new PalmCayTextures(assets, tier);
    this.palmGround = palmGroundMaterial((materials.sand as THREE.MeshStandardNodeMaterial).map ?? placeholders0[0]!, (materials.grass as THREE.MeshStandardNodeMaterial).map ?? placeholders0[1]!, this.palmTex, PALM_CAY.pools);
    this.palmTrail = palmTrailMaterial(this.palmTex);
    const placeholders = placeholders0;
    const g = groundMaterial(materials, placeholders[2]!, placeholders);
    this.ground = g.material;
    this.rockNode = g.rockNode;
    // Mangrove Key's own: its mud littered with real fallen leaves (the set Palm Cay's scrub floor uses).
    const mg = groundMaterial(materials, placeholders[2]!, placeholders, (uv) => this.palmTex.node('leaf-litter', uv));
    this.mangroveGround = mg.material;
    this.mangroveRock = mg.rockNode;
    const flatNormal = flatTexture(128, 128, 255);
    flatNormal.colorSpace = THREE.NoColorSpace;
    this.textures.push(flatNormal);
    const ig = turtleGroundMaterial(materials, { sand: placeholders[0]!, grass: placeholders[1]!, rock: placeholders[2]!, normal: flatNormal }, TURTLE_ROCKS.pools);
    this.ironGround = ig.material;
    this.ironMaps = ig.maps;
    this.materials.push(this.ironGround);
    this.stones = new CayStones(assets, tier);
    this.battery = new CayBattery(assets, tier, { concrete: materials.concrete, grass: materials.grass });
    this.trail = trailMaterial(materials, placeholders);
    this.gritTrail = gritTrailMaterial((uv) => this.palmTex.node('coral-grit', uv));
    // Turtle grass on the bank round the keys: dark meadows broken by sandy blowouts, from a metre down to the bank's
    // floor, thinning out in the last of the shallows by the beaches (the dark blotches over pale sand that read as the
    // Bahamas from the air).
    const sp = positionWorld.xz;
    const depth = float(WATER_LEVEL).sub(positionWorld.y);
    const meadowNoise = mx_noise_float(vec2(sp.x.mul(0.035).add(41), sp.y.mul(0.035))).mul(0.7).add(mx_noise_float(vec2(sp.x.mul(0.12).sub(7), sp.y.mul(0.12))).mul(0.3));
    const meadow = smoothstep(-0.05, 0.25, meadowNoise).mul(smoothstep(0.9, 2.2, depth)).mul(smoothstep(12, 7, depth));
    this.seabed = sandMaterial(null, meadow);
    this.seabed.name = 'cay-seabed';
    // The proxy: the cover's colours averaged, hazed into the distance as the far shore and the highway are.
    this.far = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
    squeezePastFar(this.far);
    const cover = attribute<'vec4'>('cover', 'vec4');
    const base = color(0xcdc2a4).mul(cover.x).add(color(0x58603d).mul(cover.y)).add(color(0x4c483f).mul(cover.z)).add(color(0x2f2b20).mul(cover.w));
    const trueDist = positionGeometry.sub(cameraPosition).length();
    const amount = float(0.04).add(smoothstep(float(AERIAL_NEAR), float(AERIAL_FAR), trueDist).mul(AERIAL_MAX));
    // Its coastal cells reach under the water too (groundBuild's staircase): there its sand goes to the seabed's, or the
    // join shows as pale saw teeth round the keys from the air.
    const under = smoothstep(float(WATER_LEVEL - 0.02), float(WATER_LEVEL - 0.45), positionGeometry.y).mul(cover.x);
    this.far.colorNode = mix(mix(base, vec3(0.43, 0.4, 0.31), under), this.haze, amount);
    this.far.emissiveNode = this.haze.mul(amount).mul(0.35);
    this.far.name = 'cay-far';
    this.materials.push(this.ground, this.mangroveGround, this.palmGround, this.palmTrail, this.trail, this.gritTrail, this.seabed, this.far);

    for (const def of NATURAL_ISLES) {
      const land = lands.find((l) => l.name === def.name && l.relief);
      if (!land) continue;
      // North Point's field is a big one (about 0.4 s of work): worked out a few rows a frame once the camera is within
      // POINT_LEAD of it (update), not at the start. The keys' come at once, as they always have.
      if (def === NORTH_POINT) this.pointPending = { def, land, build: null };
      else this.addKey(def, land, isleField(land));
    }
    const palm = this.keys.find((k) => k.def.carve);
    if (palm) {
      const cave = caveRockMaterial(this.palmTex, this.daylight);
      this.materials.push(cave);
      // The caves' pools: still sea water, opaque (a little over the sea's level, over the bay's own surface and its
      // waves, which runs under the key and would mirror the open sky). Rough, and lit like the floor round it by the
      // sky it can see (its 'sky' per vertex, as the rock's): a glossy surface mirrors the open sky's environment, which
      // in a cave reads as a bright blue disc, and a plain diffuse one goes black (the cave has no lights of its own).
      const pool = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
      const facing = cameraPosition.sub(positionWorld).normalize().y.clamp(0, 1);
      const poolSky = attribute<'vec2'>('sky', 'vec2').x;
      const poolDepth = attribute<'vec2'>('sky', 'vec2').y;
      // Still, clear sea water (#907): shallow at the rim the pale floor shows through, deepening to dark teal; a slow
      // ripple wobbles the view angle; at a glance it mirrors the pale cave and, where the skylight sees it, a soft sheen
      // of the sky. All colour and emissive, no environment map (which reads as a bright blue disc in a cave).
      const ripple = mx_noise_float(vec3(positionWorld.x.mul(1.4), positionWorld.z.mul(1.4), time.mul(0.25)))
        .add(mx_noise_float(vec3(positionWorld.x.mul(4.2), positionWorld.z.mul(3.6), time.mul(0.6))).mul(0.4));
      const look = facing.add(ripple.mul(0.06)).clamp(0, 1);
      const shallow = float(1).sub(smoothstep(float(0.04), float(0.55), poolDepth));
      const through = mix(vec3(0.012, 0.045, 0.05), vec3(0.28, 0.26, 0.19), shallow.pow(1.5));
      const glance = float(1).sub(look).pow(4);
      const poolColor = mix(through.mul(look.pow(0.6).mul(0.8).add(0.2)), vec3(0.11, 0.115, 0.105), glance.mul(0.5));
      const sheen = smoothstep(float(0.2), float(0.75), ripple.mul(0.5).add(0.5)).mul(glance.mul(0.7).add(0.15));
      pool.colorNode = poolColor;
      pool.aoNode = poolSky.mul(0.6).add(0.06);
      pool.emissiveNode = poolColor.mul(vec3(1.0, 0.86, 0.66)).mul(poolSky.mul(this.daylight).mul(0.4))
        .add(vec3(0.55, 0.62, 0.66).mul(sheen).mul(poolSky.mul(poolSky)).mul(this.daylight).mul(0.12));
      this.materials.push(pool);
      const detail = { rock: caveRockMaterial(this.palmTex, this.daylight, true), formation: caveFormationMaterial(this.palmTex, this.daylight), crystal: caveCrystalMaterial(this.daylight), root: caveRootMaterial(this.daylight) };
      this.materials.push(detail.rock, detail.formation, detail.crystal, detail.root);
      this.sunbreak = new SunbreakView(cave, pool, CAVE_CELL[tier], caveRim(groundStride(palm.def, tier)), assets, tier === 'low', { materials: detail, daylight: this.daylight });
      palm.near.add(this.sunbreak.group);
    }
    // The keys' bank, and North Point's own (shared world/north-point-bank.ts), each under its own islands.
    const keys = this.keys.filter((k) => k.def !== NORTH_POINT);
    const bankGeom = bankGeometry(lands, keys.map((k) => k.field), BANK_STEP[tier]);
    this.geometries.push(bankGeom.open, ...bankGeom.under);
    this.bank = new THREE.Mesh(bankGeom.open, this.seabed);
    this.bank.name = 'cay-bank';
    this.bank.receiveShadow = false;
    this.bank.visible = false;
    this.group.add(this.bank);
    // Under each key's skirt, the bank stands in for it while only the proxy draws.
    keys.forEach((k, i) => {
      k.under = new THREE.Mesh(bankGeom.under[i]!, this.seabed);
      k.under.name = `cay-${k.def.id}-bank`;
      k.under.visible = false;
      this.bank.add(k.under);
    });
  }

  /** Adds a key's view: its near group (empty till built) and its proxies. */
  private addKey(def: CayDef, land: Land, field: IsleField): KeyView {
    this.fields.push(field);
    const near = new THREE.Group();
    near.name = `cay-${def.id}`;
    near.visible = false;
    // The proxy is built a slice a frame once the camera nears the coarse proxy's range (update): from the spawn,
    // 1 to 2 km off, most keys are past it, and building every key's at the start cost the first join ~0.4 s.
    const proxy = new THREE.Mesh(new THREE.BufferGeometry(), this.far);
    proxy.name = `cay-${def.id}-far`;
    proxy.frustumCulled = false;
    proxy.visible = false;
    const coarseGeom = proxyGeometry(def, field, COARSE[this.tier].stride);
    this.geometries.push(coarseGeom);
    const coarse = new THREE.Mesh(coarseGeom, this.far);
    coarse.name = `cay-${def.id}-far-coarse`;
    coarse.frustumCulled = false;
    coarse.visible = false;
    this.group.add(near);
    this.farGroup.add(proxy, coarse);
    const key: KeyView = { def, land, field, bounds: { west: land.west, east: land.east, north: land.north, south: land.south }, near, proxy, coarse, proxyBuild: null, proxyBuilt: false, build: null, built: false };
    if (def.made) {
      // A long isle's coarse proxy in the near ground's bands too, to stand in for just the bands not drawn: near the
      // camera the squeeze leaves it where it is, and drawn over a band it fights the band's ground.
      key.coarseBands = bandsOf(coarseGeom.clone(), land.north, land.south).map((b) => {
        this.geometries.push(b.geometry);
        const mesh = new THREE.Mesh(b.geometry, this.far);
        mesh.name = `cay-${def.id}-far-coarse-band`;
        mesh.frustumCulled = false;
        mesh.visible = false;
        this.farGroup.add(mesh);
        return { mesh, north: b.north, south: b.south };
      });
    }
    this.keys.push(key);
    return key;
  }

  /** North Point's view, once its field is in: the key itself and its own bank under the water. */
  private addPoint(def: CayDef, land: Land, field: IsleField): void {
    const point = this.addKey(def, land, field);
    const g = bankGeometry(this.lands, [field], BANK_STEP[this.tier], NORTH_POINT_BANK_BOUNDS, false);
    this.geometries.push(g.open, ...g.under);
    this.pointBank = new THREE.Mesh(g.open, this.seabed);
    this.pointBank.name = 'north-point-bank';
    this.pointBank.receiveShadow = false;
    this.pointBank.visible = false;
    this.group.add(this.pointBank);
    point.under = new THREE.Mesh(g.under[0]!, this.seabed);
    point.under.name = 'cay-north-point-bank';
    point.under.visible = false;
    this.pointBank.add(point.under);
  }

  /** The reef-rock set for the limestone (once, when a key first comes near). */
  private loadRock(): void {
    if (this.rockRequested) return;
    this.rockRequested = true;
    this.palmTex.load();
    const set = this.assets?.material('reef-rock');
    if (!this.assets || !set) return;
    const assets = this.assets;
    const file = assets.setMaps(set, this.tier === 'low' ? 512 : 1024).color;
    void assets.setTexture(file, { srgb: true, tile: 1, anisotropy: this.tier === 'low' ? 2 : 8 }).then((t) => {
      if (this.disposed) {
        assets.releaseTexture(t);
        return;
      }
      this.rockHeld = t;
      this.rockNode.value = t;
      this.mangroveRock.value = t;

    });
    const iron = assets.material('ironshore');
    if (!iron) return;
    const maps = assets.setMaps(iron, this.tier === 'low' ? 512 : 1024);
    const aniso = this.tier === 'low' ? 2 : 8;
    void assets.setTexture(maps.color, { srgb: true, tile: 1, anisotropy: aniso }).then((t) => {
      if (this.disposed) return void assets.releaseTexture(t);
      this.ironHeld.push(t);
      for (const n of this.ironMaps.color) n.value = t;
    });
    if (maps.normal) {
      void assets.setTexture(maps.normal, { srgb: false, tile: 1, anisotropy: aniso }).then((t) => {
        if (this.disposed) return void assets.releaseTexture(t);
        this.ironHeld.push(t);
        this.ironMaps.normal.value = t;
      });
    }
  }
  private rockHeld: THREE.Texture | null = null;

  /** Puts a key's built ground into its near group. */
  private finish(k: KeyView, parts: GroundParts): void {
    const iron = k.def.barren !== undefined;
    const land = new THREE.Mesh(parts.land, k.def.id === PALM_CAY.id ? this.palmGround : iron ? this.ironGround : k.def.fringe === 'mangrove' ? this.mangroveGround : this.ground);
    land.name = `cay-${k.def.id}-ground`;
    land.receiveShadow = true;
    // A mangrove key's shallows are mud, not sand, along its fringe (the creeks' beds dark through the water).
    let bed: THREE.Material = this.seabed;
    if (k.def.fringe === 'mangrove') {
      addMudShare(parts.seabed, k.def);
      bed = mudBed(this.seabed);
      this.materials.push(bed);
    }
    // The tide pools' basins, where the ground left holes for them (groundBuild).
    if (groundStride(k.def, this.tier) === 1 && k.def.pools.length) {
      const each = k.def.pools.map((p, i) => poolBasin(k.def, k.field, p, k.def.seed + i, this.tier === 'low'));
      const g = mergeGeometries(each, false)!;
      for (const e of each) e.dispose();
      this.geometries.push(g);
      const basins = new THREE.Mesh(g, land.material);
      basins.name = `cay-${k.def.id}-pool-basins`;
      basins.receiveShadow = true;
      k.near.add(basins);
    }
    if (k.def.made) {
      // A long isle: its ground and seabed in bands, each drawn only near the camera (update).
      k.bands = [];
      for (const [part, material, name] of [[parts.land, land.material, 'ground'], [parts.seabed, bed, 'seabed']] as const) {
        for (const b of bandsOf(part, k.bounds.north, k.bounds.south)) {
          const mesh = new THREE.Mesh(b.geometry, material);
          mesh.name = `cay-${k.def.id}-${name}`;
          mesh.receiveShadow = true;
          this.geometries.push(b.geometry);
          k.near.add(mesh);
          k.bands.push({ mesh, north: b.north, south: b.south });
        }
      }
    } else {
      const sea = new THREE.Mesh(parts.seabed, bed);
      sea.name = `cay-${k.def.id}-seabed`;
      this.geometries.push(parts.land, parts.seabed);
      k.near.add(land, sea);
    }
    for (const t of k.def.trails) {
      const ribbon = trailRibbon(t, k.field);
      this.geometries.push(ribbon);
      const mesh = new THREE.Mesh(ribbon, k.def.id === PALM_CAY.id ? this.palmTrail : iron ? this.gritTrail : this.trail);
      mesh.name = `cay-trail-${t.id}`;
      mesh.receiveShadow = true;
      k.near.add(mesh);
    }
    // Palm Cay's reef spurs and the rubble at its ironshore's foot, under the water (shared world/palm-cay-shallows.ts).
    if (k.def.id === PALM_CAY.id) this.stones.build(k.near, palmShallowStones());
    if (k.def.id === TURTLE_ROCKS.id) {
      this.stones.build(k.near);
      this.battery.build(k.near);
      this.spurGround = new SpurGround(this.lands, this.fields, BANK_STEP[this.tier], this.tier, this.seabed, this.assets);
      k.near.add(this.spurGround.mesh);
    }
    const marks = new CayLandingView(k.def, k.field, this.landingMats, groundStride(k.def, this.tier) === 1);
    marks.build(k.near, this.assets);
    this.landings.push(marks);
    if (k.def.fringe === 'mangrove' && !this.mangrove) {
      this.mangrove = new MangroveKeyView(this.assets, this.tier, this.timbers, PROFILES[this.tier].cardShadows);
      this.mangrove.build();
      k.near.add(this.mangrove.group);
    }
    k.planting = floraBuild(k.def, k.field, (x, z, h, inland) => coverAt(k.def, x, z, h, inland, 0, caveRim(groundStride(k.def, this.tier))), this.tier === 'low');
    k.built = true;
  }

  /** Carries on planning a key's flora by up to `slices` slices, and plants it once the plan is done. */
  private plant(k: KeyView, slices: number): void {
    for (let i = 0; i < slices && k.planting; i++) {
      const r = k.planting.next();
      if (!r.done) continue;
      k.planting = null;
      this.flora.add(k.def, r.value, k.near);
    }
  }

  /** Builds every key's full ground now (tests and screenshots). */
  buildAll(): void {
    if (this.pointPending) {
      const p = this.pointPending;
      this.pointPending = null;
      this.addPoint(p.def, p.land, isleField(p.land));
    }
    for (const k of this.keys) {
      if (k.built) continue;
      const gen = k.build ?? groundBuild(k.def, k.field, groundStride(k.def, this.tier));
      let r = gen.next();
      while (!r.done) r = gen.next();
      k.build = null;
      this.finish(k, r.value);
    }
    for (const k of this.keys) if (k.planting) this.plant(k, Infinity);
    this.sunbreak?.finish();
  }

  /**
   * Once a frame: each key's full ground within the near range (built a slice a frame as the camera approaches), its
   * proxy past it; the bank under the water within sight.
   */
  update(cameraX: number, cameraZ: number, submerged = false, camera?: THREE.Camera): void {
    const cameraY = camera?.position.y ?? 0;
    const pending = this.pointPending;
    if (pending) {
      const b = pending.land;
      const d = Math.hypot(Math.max(b.west - cameraX, 0, cameraX - b.east), Math.max(b.north - cameraZ, 0, cameraZ - b.south));
      if (d < POINT_LEAD) {
        pending.build ??= isleFieldBuild(pending.land, POINT_ROWS_PER_FRAME);
        const r = pending.build.next();
        if (r.done) {
          this.pointPending = null;
          this.addPoint(pending.def, pending.land, r.value);
        }
      }
    }
    const near = CAY_NEAR[this.tier];
    const bb = CAY_BANK_BOUNDS;
    const bdx = cameraX < bb.west ? bb.west - cameraX : cameraX > bb.east ? cameraX - bb.east : 0;
    const bdz = cameraZ < bb.north ? bb.north - cameraZ : cameraZ > bb.south ? cameraZ - bb.south : 0;
    const bank = Math.hypot(bdx, bdz) < BANK_SEEN[this.tier];
    for (const k of this.keys) {
      const b = k.bounds;
      const dx = cameraX < b.west ? b.west - cameraX : cameraX > b.east ? cameraX - b.east : 0;
      const dz = cameraZ < b.north ? b.north - cameraZ : cameraZ > b.south ? cameraZ - b.south : 0;
      const d = Math.hypot(dx, dz);
      if (!k.built && d < near + BUILD_LEAD) {
        this.loadRock();
        k.build ??= groundBuild(k.def, k.field, groundStride(k.def, this.tier), ROWS_PER_FRAME);
        const r = k.build.next();
        if (r.done) {
          k.build = null;
          this.finish(k, r.value);
        }
      }
      if (k.planting) this.plant(k, PLANT_SLICES);
      if (k.def.carve && this.sunbreak && d < near + BUILD_LEAD) this.sunbreak.update(cameraX, cameraZ, cameraY);
      const show = k.built && d < near;
      k.near.visible = show;
      // A long isle's bands: each within the near range of the camera, the coarse proxy's same band standing in for each
      // one not drawn (not the finer proxy: a hundred thousand triangles over 3 km).
      if (k.bands && k.coarseBands) {
        // (The two are cut on the same lines from the key's north edge, so a band's reach is the same in both.)
        const drawn = (b: { north: number; south: number }) => Math.hypot(dx, cameraZ < b.north ? b.north - cameraZ : cameraZ > b.south ? cameraZ - b.south : 0) < near;
        for (const b of k.bands) b.mesh.visible = drawn(b);
        for (const c of k.coarseBands) c.mesh.visible = show && !drawn(c);
      }
      const far = d >= COARSE[this.tier].from;
      if (!k.proxyBuilt && d < COARSE[this.tier].from + PROXY_LEAD) this.buildProxy(k);
      k.proxy.visible = !show && !far && k.proxyBuilt;
      k.coarse.visible = !show && (far || !k.proxyBuilt);
      if (k.under) k.under.visible = !show;
    }
    this.batchCoarse();
    // The bank is only ever seen through the water: from below, or through it on the tiers that look through.
    this.bank.visible = bank && (submerged || this.tier !== 'low');
    if (this.pointBank) {
      const nb = NORTH_POINT_BANK_BOUNDS;
      const ndx = cameraX < nb.west ? nb.west - cameraX : cameraX > nb.east ? cameraX - nb.east : 0;
      const ndz = cameraZ < nb.north ? nb.north - cameraZ : cameraZ > nb.south ? cameraZ - nb.south : 0;
      this.pointBank.visible = Math.hypot(ndx, ndz) < BANK_SEEN[this.tier] && (submerged || this.tier !== 'low');
    }
    if (this.spurGround) this.spurGround.mesh.visible = this.bank.visible;
    this.flora.update(this.eye.set(cameraX, 0, cameraZ));
    if (camera) this.mangrove?.update(camera);
    if (camera && this.battery.group.parent?.visible) this.battery.update(camera);
  }

  /** A slice of key `k`'s proxy; the last one swaps it in for the empty geometry it started with. */
  private buildProxy(k: KeyView): void {
    k.proxyBuild ??= groundBuild(k.def, k.field, PROXY_STRIDE[this.tier], ROWS_PER_FRAME, true);
    const r = k.proxyBuild.next();
    if (!r.done) return;
    k.proxyBuild = null;
    k.proxyBuilt = true;
    r.value.seabed.dispose();
    k.proxy.geometry.dispose();
    k.proxy.geometry = r.value.land;
    this.geometries.push(r.value.land);
  }

  /** The haze follows the skyline's from day to night. */
  setNight(night: number): void {
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
    this.daylight.value = 1 - night;
    this.landingMats.night.value = night;
  }

  /** Keys whose full ground is drawn now (tests and the perf report). */
  /** The group shown only near key `id` (its full ground, flora and landing): for things built elsewhere, like its jetty. */
  nearGroup(id: string): THREE.Group | null {
    return this.keys.find((k) => k.def.id === id)?.near ?? null;
  }

  /** Key `id`'s heightfield once the key is in the view (North Point's waits until the camera nears it), else null. */
  fieldOf(id: string): IsleField | null {
    return this.keys.find((k) => k.def.id === id)?.field ?? null;
  }

  nearKeys(): string[] {
    return this.keys.filter((k) => k.near.visible).map((k) => k.def.id);
  }

  /** Whether key `id`'s coarse proxy is drawn (on its own, or in the batch). */
  coarseShown(id: string): boolean {
    const key = this.keys.find((k) => k.def.id === id);
    if (!key) return false;
    if (key.coarse.visible) return true;
    const b = this.coarseBatch;
    return !!b?.mesh.visible && b.shown.split(',').includes(String(this.keys.indexOf(key)));
  }

  /** Draws the coarse proxies shown this frame in one draw (see coarseBatch). Call after their visibility is set. */
  private batchCoarse(): void {
    if (this.coarseBatch?.spans.length !== this.keys.length) this.buildCoarseBatch();
    const b = this.coarseBatch;
    if (!b) return;
    const showing = b.spans.filter((s) => s.key.coarse.visible);
    if (showing.length < 2) {
      b.mesh.visible = false;
      return;
    }
    for (const s of showing) s.key.coarse.visible = false;
    b.mesh.visible = true;
    const shown = showing.map((s) => this.keys.indexOf(s.key)).join(',');
    if (shown === b.shown) return;
    b.shown = shown;
    const index = b.mesh.geometry.getIndex()!;
    const out = index.array as Uint32Array;
    let n = 0;
    for (const s of showing) {
      out.set(b.full.subarray(s.start, s.start + s.count), n);
      n += s.count;
    }
    index.needsUpdate = true;
    b.mesh.geometry.setDrawRange(0, n);
  }

  private buildCoarseBatch(): void {
    if (this.coarseBatch) {
      this.coarseBatch.mesh.geometry.dispose();
      this.coarseBatch.mesh.removeFromParent();
      this.coarseBatch = null;
    }
    if (this.keys.length < 2) return;
    const parts = this.keys.map((k) => withIndex(k.coarse.geometry));
    const merged = mergeGeometries(parts, false);
    for (const g of parts) g.dispose();
    if (!merged) return;
    const spans: { key: KeyView; start: number; count: number }[] = [];
    let start = 0;
    this.keys.forEach((key, i) => {
      const count = withIndexCount(parts[i]!);
      spans.push({ key, start, count });
      start += count;
    });
    const full = (merged.getIndex()!.array as Uint32Array).slice();
    merged.setIndex(new THREE.BufferAttribute(new Uint32Array(full.length), 1));
    merged.setDrawRange(0, 0);
    merged.computeBoundingSphere();
    const mesh = new THREE.Mesh(merged, this.far);
    mesh.name = 'cays-far-coarse';
    mesh.frustumCulled = false;
    mesh.visible = false;
    this.farGroup.add(mesh);
    this.coarseBatch = { mesh, full, spans, shown: '' };
  }

  dispose(): void {
    this.disposed = true;
    this.coarseBatch?.mesh.geometry.dispose();
    this.flora.dispose();
    this.stones.dispose();
    this.spurGround?.dispose();
    this.battery.dispose();
    for (const t of this.ironHeld) this.assets?.releaseTexture(t);
    this.mangrove?.dispose();
    for (const l of this.landings) l.dispose();
    this.sunbreak?.dispose();
    this.palmTex.dispose();
    this.landingMats.dispose();
    for (const g of this.geometries) g.dispose();
    // A proxy never built still holds its empty stand-in.
    for (const k of this.keys) if (!k.proxyBuilt) k.proxy.geometry.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    if (this.rockHeld) this.assets?.releaseTexture(this.rockHeld);
    this.group.removeFromParent();
  }
}
