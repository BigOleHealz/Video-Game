import * as THREE from 'three/webgpu';
import {
  cameraPosition,
  Fn,
  If,
  cameraProjectionMatrix,
  log2,
  screenSize,
  clamp,
  cos,
  dot,
  exp,
  float,
  fwidth,
  abs,
  max,
  min,
  mix,
  normalize,
  positionLocal,
  positionView,
  positionWorld,
  mx_noise_float,
  pow,
  reflect,
  reflector,
  screenUV,
  select,
  sin,
  smoothstep,
  texture,
  texture3D,
  time,
  transformNormalToView,
  uniform,
  vec2,
  vec3,
  viewportSharedTexture,
} from 'three/tsl';
import { isScreenOnly } from '../screen-only';
import { SHADOW_ONLY_LAYER } from '../shadow-casters';
import { sceneViewZ } from '../scene-depth';
import type { WaterQuality } from '../quality';
import { BEACH_WATERLINE, GLADE_BOX, GLADE_STEP, gladeField, GladeZone, SHELF_BOUNDS } from '@game/shared';
import { clarity } from '../reef/water-light';
import { refractedDeepBedGeometry } from './deep-bed';
import { PocketBuoys } from './pocket-buoys';
import { bakeOutlineField, bakeShoreField, type LandRect } from './shore';
import { bakeWaveFrames } from './spectrum';
import { CALM_HEAVE, calmHeave, SWELLS, swellTerms } from './waves';
import { HULL_BOW, HULL_INSET, MAX_HULLS, nearestHulls, type HullFootprint } from './hull-mask';
import { MARSH_ABSORPTION, MARSH_BODY, MARSH_SHEEN_RISE, MARSH_SHEEN_STEEP, marshBedSeen } from './marsh-water';

type FloatNode = THREE.Node<'float'>;
type Vec2Node = THREE.Node<'vec2'>;
type Vec3Node = THREE.Node<'vec3'>;

/** The water runs this far out from the camera (to the far plane on every tier; past it the skyline's sea apron carries on to the far shore). */
const FAR_WATER = 1500;
/** Radius of the tessellated part of the surface grid (the rest is one ring out to the horizon). */
const GRID_RADIUS = 250;
/** The swell's lift fades out over this range from the camera, where the grid gets coarse. */
const SWELL_FADE: [number, number] = [90, 170];

/** Baked chop: one patch, sampled in layers at smaller scales on a faster clock (see spectrum.ts). */
const CHOP_PATCH = 24;
const CHOP_LOOP = 8;
const CHOP_LAYERS = [
  { scale: 1, angle: 0, weight: 1 },
  { scale: 3.37, angle: 1.9, weight: 0.7 },
  { scale: 10.9, angle: 4.1, weight: 0.45 },
] as const;

/** Root-mean-square slope of the baked chop, and the water's roughness where every ripple is drawn. */
const CHOP_RMS = 0.09;
const BASE_ROUGHNESS = 0.035;

/** Water body colour (diffuse albedo of the light scattered back up out of the water), near shore and out in the bay. */
const BODY_SHORE = new THREE.Color().setRGB(0.032, 0.07, 0.058);
const BODY_DEEP = new THREE.Color().setRGB(0.008, 0.036, 0.046);
/** What a creek walled in by mangroves mirrors low over its horizon, as a share of the sky there: sunlit and shaded leaves. */
const SHELTER_SKY = new THREE.Color().setRGB(0.07, 0.085, 0.05);
/** Absorption per metre: Biscayne-like murk, a metre or two of visibility; red goes first, then blue. */
const ABSORPTION = new THREE.Vector3(0.75, 0.34, 0.4);
/** Over the clear northern reefs (shared waterClarity 1): the reds still go, but the bottom shows through 8 m of water. */
const CLEAR_ABSORPTION = new THREE.Vector3(0.42, 0.075, 0.07);
/** Shore distance field: how far its gradient reaches, and texels per side. */
const SHORE_RANGE = 40;
/** Coasts whose boxes lie closer than this (m) share one baked field. */
const COAST_GROUP_GAP = 800;

type Outline = readonly (readonly [number, number])[];

/** Natural coasts gathered into clusters whose boxes lie within COAST_GROUP_GAP of each other, in the order given. */
export function coastGroups(outlines: readonly Outline[]): Outline[][] {
  const boxes = outlines.map((o) => {
    const xs = o.map((p) => p[0]);
    const zs = o.map((p) => p[1]);
    return { w: Math.min(...xs), e: Math.max(...xs), n: Math.min(...zs), s: Math.max(...zs) };
  });
  const group = outlines.map((_, i) => i);
  const root = (i: number): number => (group[i] === i ? i : (group[i] = root(group[i]!)));
  for (let a = 0; a < outlines.length; a++) {
    for (let b = a + 1; b < outlines.length; b++) {
      const [p, q] = [boxes[a]!, boxes[b]!];
      if (Math.max(p.w - q.e, q.w - p.e, p.n - q.s, q.n - p.s) < COAST_GROUP_GAP) group[root(b)] = root(a);
    }
  }
  const out = new Map<number, Outline[]>();
  outlines.forEach((o, i) => {
    const r = root(i);
    if (!out.has(r)) out.set(r, []);
    out.get(r)!.push(o);
  });
  return [...out.values()];
}
const SHORE_RES = 512;
/** Depth of the seabed shelf at the foot of the seawall, and of the bay floor beyond it. */
const SHELF_DEPTH = 2.4;
const FLOOR_DEPTH = 9;

export interface BayWaterOptions {
  /** Height of the water at rest. */
  level: number;
  /** Everything that stands in the water: land, seawalls, piers. Foam lines all their edges. */
  lands: readonly LandRect[];
  /** Land with a sloping seabed apron round it (seen through the water on tiers with refraction). */
  shelves?: readonly LandRect[] | undefined;
  /**
   * Natural coasts out in the bay (the tropical keys' outlines) with beaches running into the water: foam at their
   * waterline and the shallows' lighter water, from a field of their own (bakeOutlineField).
   */
  coasts?: readonly (readonly (readonly [number, number])[])[] | undefined;
  quality: WaterQuality;
  /** Sawgrass Island is in the world: tint the water over its marsh, creeks and flats (gladeTint). */
  glade?: boolean;
  /** Mangroves standing in the water elsewhere (Mangrove Key): tea-stain and calm the creeks between them (mangroveTint). */
  mangroves?: readonly { x: number; z: number }[];
  /** Ground cut open below the water's level, where no water is drawn (the Mudshark Tunnel's cuts, seen from inside). */
  dry?: readonly LandRect[] | undefined;
}

/** Texels per side of the glade's tint map (m per texel). */
const GLADE_TEXEL = 8;

/**
 * Sawgrass Island's water tint, a small map over its box: R how much of the bed shows (the marsh a hand's breadth deep,
 * the flats a metre or two), G how tea-stained the water is (the creeks, the mangroves and cypress), B inside the coast
 * (calm, no surf). Its edge texels are open sea (all zero), so clamping to the edge needs no bounds test.
 */
export interface WaterTint {
  data: Uint8Array;
  width: number;
  height: number;
  /** The map's north-west corner (m) and its texel size (m). */
  west: number;
  north: number;
  texel: number;
}

export function gladeTint(): WaterTint {
  const f = gladeField();
  const width = Math.floor((GLADE_BOX.east - GLADE_BOX.west) / GLADE_TEXEL);
  const height = Math.floor((GLADE_BOX.south - GLADE_BOX.north) / GLADE_TEXEL);
  const data = new Uint8Array(width * height * 4);
  const per = GLADE_TEXEL / GLADE_STEP;
  for (let ty = 0; ty < height; ty++) {
    for (let tx = 0; tx < width; tx++) {
      let shallow = 0;
      let tea = 0;
      let inside = 0;
      let n = 0;
      for (let b = 0; b < per; b++) {
        for (let a = 0; a < per; a++) {
          const k = (ty * per + b) * f.nx + tx * per + a;
          const depth = -0.9 - f.heights[k]! / 100;
          const z = f.zones[k]!;
          shallow += 1 - Math.min(1, Math.max(0, (depth - 0.1) / 2.6));
          tea += z === GladeZone.Mangrove || z === GladeZone.Cypress || z === GladeZone.Bank ? 1 : z === GladeZone.Water ? 0.8 : z === GladeZone.Sawgrass ? 0.25 : 0;
          inside += z === GladeZone.Flat ? 0 : 1;
          n++;
        }
      }
      const edge = tx === 0 || ty === 0 || tx === width - 1 || ty === height - 1;
      const o = (ty * width + tx) * 4;
      data[o] = edge ? 0 : Math.round((shallow / n) * 255);
      data[o + 1] = edge ? 0 : Math.round((tea / n) * 255);
      data[o + 2] = edge ? 0 : Math.round((inside / n) * 255);
      data[o + 3] = 255;
    }
  }
  return { data, width, height, west: GLADE_BOX.west, north: GLADE_BOX.north, texel: GLADE_TEXEL };
}

/**
 * A tint map's channel at (x, z), 0..1, filtered as the GPU samples it (bilinear between texel centres, clamped to the
 * edge, which is open sea): the CPU twin of the water shader's lookup, for what must agree with the drawn surface.
 */
export function tintAt(tint: WaterTint, x: number, z: number, channel: 0 | 1 | 2): number {
  const u = Math.min(tint.width - 1, Math.max(0, (x - tint.west) / tint.texel - 0.5));
  const v = Math.min(tint.height - 1, Math.max(0, (z - tint.north) / tint.texel - 0.5));
  const i = Math.min(tint.width - 2, Math.floor(u));
  const j = Math.min(tint.height - 2, Math.floor(v));
  const a = u - i;
  const b = v - j;
  const at = (ii: number, jj: number) => tint.data[(jj * tint.width + ii) * 4 + channel]! / 255;
  const top = at(i, j) + (at(i + 1, j) - at(i, j)) * a;
  const bottom = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * a;
  return top + (bottom - top) * b;
}

/** How much of the swell's heave the water keeps at (x, z) under these tint maps (their B channel is how calm it is). */
export function heaveShare(tints: readonly WaterTint[], x: number, z: number): number {
  let calm = 0;
  for (const t of tints) calm += tintAt(t, x, z, 2);
  return calmHeave(calm);
}

/** Texels per side of a mangrove tint map (m per texel): the keys' creeks are 10 to 20 m wide. */
const MANGROVE_TEXEL = 4;
/** How far past the last trees a mangrove tint map reaches (m). */
const MANGROVE_MARGIN = 28;

/**
 * The same kind of map as gladeTint over a stand of mangroves out in the bay (Mangrove Key): tea-stained (G) and calm
 * (B) among and close by the trees, open water further out. Nothing for the bed (R): the cay bank is sand, seen through
 * the bay's own water. Its edge texels are zero, so it clamps to open sea.
 */
export function mangroveTint(trees: readonly { x: number; z: number }[]): WaterTint | null {
  if (!trees.length) return null;
  let [west, east, north, south] = [Infinity, -Infinity, Infinity, -Infinity];
  for (const t of trees) {
    west = Math.min(west, t.x);
    east = Math.max(east, t.x);
    north = Math.min(north, t.z);
    south = Math.max(south, t.z);
  }
  west = Math.floor((west - MANGROVE_MARGIN) / MANGROVE_TEXEL) * MANGROVE_TEXEL;
  north = Math.floor((north - MANGROVE_MARGIN) / MANGROVE_TEXEL) * MANGROVE_TEXEL;
  const width = Math.ceil((east + MANGROVE_MARGIN - west) / MANGROVE_TEXEL);
  const height = Math.ceil((south + MANGROVE_MARGIN - north) / MANGROVE_TEXEL);
  // Nearest tree by a coarse grid.
  const cell = 8;
  const grid = new Map<number, { x: number; z: number }[]>();
  const key = (i: number, j: number) => i * 65536 + j;
  for (const t of trees) {
    const k = key(Math.floor((t.x - west) / cell), Math.floor((t.z - north) / cell));
    const list = grid.get(k);
    if (list) list.push(t);
    else grid.set(k, [t]);
  }
  const reach = Math.ceil(24 / cell);
  const data = new Uint8Array(width * height * 4);
  const smooth = (a: number, b: number, v: number) => {
    const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
    return t * t * (3 - 2 * t);
  };
  for (let ty = 1; ty < height - 1; ty++) {
    for (let tx = 1; tx < width - 1; tx++) {
      const x = west + (tx + 0.5) * MANGROVE_TEXEL;
      const z = north + (ty + 0.5) * MANGROVE_TEXEL;
      const [ci, cj] = [Math.floor((x - west) / cell), Math.floor((z - north) / cell)];
      let near = Infinity;
      for (let dj = -reach; dj <= reach; dj++) {
        for (let di = -reach; di <= reach; di++) {
          for (const t of grid.get(key(ci + di, cj + dj)) ?? []) near = Math.min(near, Math.hypot(t.x - x, t.z - z));
        }
      }
      const o = (ty * width + tx) * 4;
      data[o + 1] = Math.round((1 - smooth(5, 20, near)) * 255);
      data[o + 2] = Math.round((1 - smooth(8, 24, near)) * 255);
      data[o + 3] = 255;
    }
  }
  return { data, width, height, west, north, texel: MANGROVE_TEXEL };
}

/**
 * Lighting with a planar reflection standing in for the sky's image lighting in the specular
 * term. The diffuse term still takes the sky's irradiance, so the water body stays lit the same
 * way as everything else, and the reflection goes through the same Fresnel and energy terms.
 */
class PlanarEnvironmentNode extends THREE.EnvironmentNode {
  constructor(envNode: THREE.Node, private readonly planar: Vec3Node | null, private readonly trust: FloatNode, private readonly skyShade: Vec3Node | null) {
    super(envNode);
  }

  override setup(builder: THREE.NodeBuilder): THREE.Node | null | undefined {
    super.setup(builder);
    // The sky's image lighting is in radiance now: shaded where something stands between the water and the sky, then
    // the planar reflection takes over from it as far as it is trusted.
    const radiance = (builder.context as { radiance: Vec3Node & { assign(v: Vec3Node): void } }).radiance;
    if (this.skyShade) radiance.assign(radiance.mul(this.skyShade));
    if (this.planar) radiance.assign(mix(radiance, this.planar, this.trust));
    return undefined;
  }
}

class WaterMaterial extends THREE.MeshPhysicalNodeMaterial {
  planarRadiance: Vec3Node | null = null;
  /** How far the planar reflection replaces the sky's image lighting (1 = all of it). */
  planarTrust: FloatNode = float(1);
  /** What reaches the water of the sky's image lighting, per channel (null = all of it). */
  skyShade: Vec3Node | null = null;

  override setupEnvironment(builder: THREE.NodeBuilder): THREE.EnvironmentNode | null {
    const env = super.setupEnvironment(builder);
    if (!env || (!this.planarRadiance && !this.skyShade)) return env;
    return new PlanarEnvironmentNode(env.envNode!, this.planarRadiance, this.planarTrust, this.skyShade);
  }
}

/** Weights of the reflection's streak taps: the centre, then each pair further up and down the screen (sum 1). */
export const STREAK_WEIGHTS: readonly number[] = [0.28, 0.22, 0.14];
/** Longest streak, as a fraction of the screen's height either side. */
const STREAK_MAX = 0.12;
/** Share of the facets' true reflected-ray turn applied (the rest is lost to the reflection's low resolution anyway). */
const REFLECTION_WOBBLE = 0.6;
/** Distance from the camera (m) over which the water goes from mirroring nearby things to mirroring far ones. */
const FAR_REFLECTION = [60, 250] as const;
/** How much of the planar reflection gives way to the sky's image lighting where the chop is roughest. */
const PLANAR_ROUGH_FADE = 0.6;
/** The sea's roughness at full night (see BayWater.setNight). */
const NIGHT_ROUGHNESS = 0.2;

/**
 * A grid centred on the origin that is dense near the middle and coarse further out, with its
 * outermost ring pushed to the horizon. It follows the camera, so the swell only needs vertices
 * where it can be seen.
 */
function surfaceGrid(segments: number): THREE.BufferGeometry {
  const n = segments + 1;
  const coord = (i: number) => {
    if (segments === 1) return i === 0 ? -FAR_WATER : FAR_WATER;
    if (i === 0) return -FAR_WATER;
    if (i === segments) return FAR_WATER;
    const u = ((i - 1) / (segments - 2)) * 2 - 1;
    return Math.sign(u) * Math.abs(u) ** 1.8 * GRID_RADIUS;
  };
  const positions = new Float32Array(n * n * 3);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const k = (j * n + i) * 3;
      positions[k] = coord(i);
      positions[k + 2] = coord(j);
    }
  }
  const index: number[] = [];
  for (let j = 0; j < segments; j++) {
    for (let i = 0; i < segments; i++) {
      const a = j * n + i;
      index.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(n * n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3));
  g.setIndex(index);
  return g;
}

/**
 * The seabed seen through the water: round each island, a shelf sloping from the foot of the
 * seawall out to the bay floor, then the floor itself. Plain silty sand, darker with depth (less
 * light gets down there).
 */
function buildSeabed(shelves: readonly LandRect[], level: number): { mesh: THREE.Mesh; dispose(): void } {
  const top = level - SHELF_DEPTH;
  const floor = BayWater.seabedFloor(level);
  // Short enough that the aprons of the mainland and Harbor Key don't overlap across the channel.
  const reach = 40;
  const positions: number[] = [];
  const index: number[] = [];
  const ring = (r: LandRect, y: number) => positions.push(r.x0, y, r.z0, r.x1, y, r.z0, r.x1, y, r.z1, r.x0, y, r.z1);
  for (const shelf of shelves) {
    const a = positions.length / 3;
    ring(shelf, top);
    ring({ x0: shelf.x0 - reach, x1: shelf.x1 + reach, z0: shelf.z0 - reach, z1: shelf.z1 + reach }, floor);
    // A band of four quads from the shelf down to the floor, facing up.
    for (let s = 0; s < 4; s++) {
      const s1 = (s + 1) % 4;
      index.push(a + s, a + 4 + s, a + 4 + s1, a + s, a + 4 + s1, a + s1);
    }
  }
  // The open floor over the plateau, just below where the aprons meet it.
  const f = positions.length / 3;
  const shelf = SHELF_BOUNDS;
  ring({ x0: shelf.west, x1: shelf.east, z0: shelf.north, z1: shelf.south }, floor - 0.02);
  index.push(f, f + 2, f + 1, f, f + 3, f + 2);
  // Past it, the drop-off into the deep: the light gives out on the way down, so from a boat the open sea goes dark blue.
  const deep = refractedDeepBedGeometry();
  const d = positions.length / 3;
  const deepPos = deep.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < deepPos.count; i++) positions.push(deepPos.getX(i), deepPos.getY(i) - 0.02, deepPos.getZ(i));
  for (const i of deep.index!.array) index.push(d + i);
  deep.dispose();
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  const material = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0 });
  const p = positionWorld;
  // Low-frequency mottling (weed, darker silt) so the floor isn't a flat colour.
  const mottle = sin(p.x.mul(0.21).add(sin(p.z.mul(0.13)).mul(2.1))).mul(sin(p.z.mul(0.17).sub(p.x.mul(0.07)))).mul(0.5).add(0.5);
  const sand = mix(vec3(0.15, 0.14, 0.1), vec3(0.07, 0.08, 0.05), mottle);
  // The water shader absorbs light on its way down and back; this is only the floor's own murk.
  material.colorNode = sand;
  const mesh = new THREE.Mesh(g, material);
  mesh.name = 'seabed';
  return { mesh, dispose: () => { g.dispose(); material.dispose(); } };
}

/**
 * The bay: a physically lit water surface with baked, looping wind chop over a gentle swell.
 * Reflections are the sky everywhere, plus a planar reflection of the city on Medium and High.
 * On those tiers the water also shows the seawall and seabed through it, tinted by how much water
 * the light crosses. Foam lines every shore and pier on every tier, from a baked distance field.
 * Light from the sun or moon, the street lights and the sky reaches it as it does everything else.
 */
export class BayWater {
  readonly group = new THREE.Group();
  private readonly surface: THREE.Mesh;
  private plain: THREE.MeshStandardNodeMaterial | null = null;
  private readonly offset = uniform(new THREE.Vector2());
  /** 0 by day, 1 at full night (setNight): roughens the surface's sheen so the moon's path is a soft silver spread (#916). */
  private readonly night = uniform(0);
  private readonly disposables: { dispose(): void }[] = [];
  private readonly grid: boolean;
  /** The buoy line round the pocket rooms' fenced-off water. */
  private readonly buoys = new PocketBuoys();
  /**
   * While true the reflection isn't drawn (the water shows none). The game holds it through the warm-up frame drawn
   * before joining and the first frame after, under the loading screen where the water can't be seen: on a software GPU
   * (CI's) the reflection's own pipelines cost seconds there, which only delayed the join. It is drawn from the next frame,
   * still under the loading screen, which waits for its pipelines like any other's.
   */
  holdReflection = false;
  /**
   * True while no open water is in sight (water-sight.ts): the reflection isn't drawn, and the planar reflection gives way
   * to the sky's image lighting until it has been drawn again, so a sliver of water coming into view never shows a stale one.
   */
  reflectionUnseen = false;
  /** 1 while the planar reflection is current, 0 while it's held for want of water in sight (see reflectionUnseen). */
  private readonly planarFresh = uniform(1);
  /** Per masked hull: (x, z, sin yaw, cos yaw) and (half length, half beam); a zero length masks nothing. */
  private readonly hullPose = Array.from({ length: MAX_HULLS }, () => uniform(new THREE.Vector4()));
  private readonly hullSize = Array.from({ length: MAX_HULLS }, () => uniform(new THREE.Vector2()));
  /** The tint maps over the water (Sawgrass Island's, Mangrove Key's): where it lies calm, the swell barely lifts it. */
  private readonly tints: WaterTint[] = [];

  constructor(options: BayWaterOptions) {
    const { quality, level } = options;
    this.group.name = 'bay';
    this.grid = quality.grid > 0;

    // Chop: a looping 3D texture whose third axis is time.
    const frames = bakeWaveFrames({ size: quality.chopSize, frames: quality.chopSize === 128 ? 32 : 24, loop: CHOP_LOOP, patch: CHOP_PATCH, wind: 5, windAngle: 2.3, rmsSlope: CHOP_RMS, seed: 7 });
    const chopTex = new THREE.Data3DTexture(frames.data, frames.size, frames.size, frames.frames);
    chopTex.format = THREE.RGBAFormat;
    chopTex.type = THREE.UnsignedByteType;
    chopTex.wrapS = chopTex.wrapT = chopTex.wrapR = THREE.RepeatWrapping;
    chopTex.minFilter = chopTex.magFilter = THREE.LinearFilter;
    chopTex.needsUpdate = true;
    this.disposables.push(chopTex);

    const shore = bakeShoreField(options.lands, SHORE_RES, SHORE_RANGE);
    const shoreTex = new THREE.DataTexture(shore.data, shore.res, shore.res, THREE.RedFormat, THREE.UnsignedByteType);
    shoreTex.minFilter = shoreTex.magFilter = THREE.LinearFilter;
    shoreTex.wrapS = shoreTex.wrapT = THREE.ClampToEdgeWrapping;
    shoreTex.needsUpdate = true;
    this.disposables.push(shoreTex);

    // Physical only for the index of refraction: water reflects 2 % head on, not the 4 % of the standard default.
    const material = new WaterMaterial({ metalness: 0, ior: 1.333 });
    this.disposables.push(material);
    const p = positionWorld;
    const toCamera = cameraPosition.sub(p);
    const distance = toCamera.length();
    const view = normalize(toCamera);

    // Swell: lifts the grid (fading with distance) and tilts the normal everywhere it can be drawn. Each swell's tilt
    // fades once a pixel spans more than about a third of its wavelength: past that, its sine aliases against the pixel
    // grid into moiré arcs across the bay from an aircraft (#931 air tour). What fades widens the glitter instead.
    let swellLost: FloatNode = float(0);
    const swellAt = (xz: Vec2Node, withSlope: boolean): { h: FloatNode; slope: Vec2Node } => {
      let h: FloatNode = float(0);
      let slope: Vec2Node = vec2(0, 0);
      for (const s of SWELLS) {
        const { k, omega, dx, dz } = swellTerms(s);
        const phase = xz.x.mul(k * dx).add(xz.y.mul(k * dz)).sub(time.mul(omega)).add(s.phase);
        h = h.add(sin(phase).mul(s.amplitude));
        if (withSlope) {
          const cycles = fwidth(phase).div(Math.PI * 2);
          const shown = smoothstep(0.35, 0.15, cycles);
          slope = slope.add(vec2(dx, dz).mul(cos(phase).mul(s.amplitude * k).mul(shown)));
          swellLost = swellLost.add(float(1).sub(shown).mul(s.amplitude * k * Math.SQRT1_2).pow(2));
        }
      }
      return { h, slope };
    };

    // Chop layers: rotated, scaled copies of the baked patch on clocks matched to their scale.
    // Real swell comes in groups, not endless ruled lines: four clean sines read as corduroy across the whole bay from an
    // aircraft. A slow, broad envelope (wave groups ~100 m across, drifting) lets them build and fade by patch.
    const groups = smoothstep(-0.45, 0.55, mx_noise_float(vec3(p.x.div(95), p.z.div(95), time.mul(0.025))));
    let slope: Vec2Node = swellAt(p.xz, true).slope.mul(groups.mul(0.8).add(0.2));
    let crest: FloatNode = float(0);
    // Slope variance of the chop too fine to draw: it widens the glitter instead (rougher, blurrier).
    let lost: FloatNode = swellLost;
    const layers = CHOP_LAYERS.slice(0, quality.chopLayers);
    layers.forEach((layer, i) => {
      const [c, s] = [Math.cos(layer.angle), Math.sin(layer.angle)];
      const q = vec2(p.x.mul(c).sub(p.z.mul(s)), p.x.mul(s).add(p.z.mul(c))).mul(layer.scale / CHOP_PATCH);
      const sample = texture3D(chopTex, vec3(q, time.mul(Math.sqrt(layer.scale) / CHOP_LOOP)));
      const local = sample.xy.mul(2).sub(1).mul(frames.slopeRange);
      // Back from the layer's rotated frame to world x and z.
      const worldSlope = vec2(local.x.mul(c).add(local.y.mul(s)), local.y.mul(c).sub(local.x.mul(s)));
      // Fade a layer out once a pixel covers more than about a texel of it: there is no mip chain
      // for a 3D texture here, and sub-pixel chop only adds glitter noise (roughness takes over).
      const texels = fwidth(q).length().mul(frames.size);
      const shown = smoothstep(3, 1, texels);
      slope = slope.add(worldSlope.mul(shown.mul(layer.weight)));
      lost = lost.add(float(1).sub(shown).mul(layer.weight * CHOP_RMS).pow(2));
      if (i < 2) crest = crest.add(sample.z.mul(i === 0 ? 0.6 : 0.4));
    });
    // Sawgrass Island: the bed showing through its shallows, tea-stained creeks and swamps, no surf behind the mangroves.
    // Mangrove Key's creeks too: the same tint, from a map round its trees. The maps don't overlap and clamp to zero.
    let glade: THREE.Node<'vec4'> | null = null;
    /** Sawgrass Island's own map (not Mangrove Key's), for what floats only on the island's still water. */
    let gladeOnly: THREE.Node<'vec4'> | null = null;
    const tints = [options.glade ? gladeTint() : null, options.mangroves?.length ? mangroveTint(options.mangroves) : null];
    // The grid's point in the world, for the swell's lift in the vertex stage.
    const gridWorld = positionLocal.xz.add(this.offset);
    let calm: FloatNode | null = null;
    for (const tint of tints) {
      if (!tint) continue;
      this.tints.push(tint);
      const tintTex = new THREE.DataTexture(tint.data, tint.width, tint.height, THREE.RGBAFormat, THREE.UnsignedByteType);
      tintTex.minFilter = tintTex.magFilter = THREE.LinearFilter;
      tintTex.wrapS = tintTex.wrapT = THREE.ClampToEdgeWrapping;
      tintTex.needsUpdate = true;
      this.disposables.push(tintTex);
      const size = vec2(tint.width * tint.texel, tint.height * tint.texel);
      const sample = texture(tintTex, p.xz.sub(vec2(tint.west, tint.north)).div(size));
      glade = glade ? glade.add(sample) : sample;
      if (tint === tints[0]) gladeOnly = sample;
      // The vertex stage has no derivatives to pick a mip by: the map's own level, as the CPU's heaveShare reads it.
      if (this.grid) {
        const still = texture(tintTex, gridWorld.sub(vec2(tint.west, tint.north)).div(size)).level(float(0)).z;
        calm = calm ? calm.add(still) : still;
      }
    }
    if (this.grid) {
      // The swell lifts the grid, fading with distance, and barely at all on calm water (calmHeave).
      let lift: FloatNode = swellAt(gridWorld, false).h.mul(smoothstep(SWELL_FADE[1], SWELL_FADE[0], positionLocal.xz.length()));
      if (calm) lift = lift.mul(float(1).sub(calm.min(1).mul(1 - CALM_HEAVE)));
      material.positionNode = positionLocal.add(vec3(0, lift, 0));
    }
    // Sheltered by the mangroves and sawgrass, the marsh's water lies nearly still.
    if (glade) slope = slope.mul(float(1).sub(glade.z.mul(0.8)));
    // The surface is a square FAR_WATER each way round the camera; past it the skyline's sea apron (flat, tuned to how
    // the calm water reads on screen) carries on. Seen from an aircraft, waves running right up to the square's edge drew
    // it as a straight seam across the sea: still the water over its last stretch so the two meet alike.
    const toEdge = max(abs(p.x.sub(cameraPosition.x)), abs(p.z.sub(cameraPosition.z)));
    slope = slope.mul(smoothstep(FAR_WATER * 0.98, FAR_WATER * 0.62, toEdge));
    const normal = normalize(vec3(slope.x.negate(), 1, slope.y.negate()));
    material.normalNode = transformNormalToView(normal);

    // Shore: distance to the nearest edge, foam along it, a lapping wash just off it, silty water close in.
    const shoreUv = p.xz.sub(vec2(shore.x0, shore.z0)).div(shore.size);
    let toShore: FloatNode = texture(shoreTex, shoreUv).r.mul(SHORE_RANGE);
    // One field per cluster of coasts (the keys together, North Point on its own 3 km east): one square over all of them
    // would spread its texels over kilometres of open sea between.
    for (const group of coastGroups(options.coasts ?? [])) {
      const coast = bakeOutlineField(group, SHORE_RES, SHORE_RANGE, BEACH_WATERLINE);
      const coastTex = new THREE.DataTexture(coast.data, coast.res, coast.res, THREE.RedFormat, THREE.UnsignedByteType);
      coastTex.minFilter = coastTex.magFilter = THREE.LinearFilter;
      coastTex.wrapS = coastTex.wrapT = THREE.ClampToEdgeWrapping;
      coastTex.needsUpdate = true;
      this.disposables.push(coastTex);
      // Clamped at its edge, which is open water (the field's margin), so no bounds test is needed.
      const coastUv = p.xz.sub(vec2(coast.x0, coast.z0)).div(coast.size);
      toShore = min(toShore, texture(coastTex, coastUv).r.mul(SHORE_RANGE));
    }
    if (glade) toShore = max(toShore, glade.z.mul(SHORE_RANGE));
    const breakup = smoothstep(0.38, 0.72, crest);
    const edge = smoothstep(0.9, 0.1, toShore);
    const wash = pow(sin(toShore.mul(1.7).sub(time.mul(1.25))).mul(0.5).add(0.5), 6).mul(smoothstep(5, 0.6, toShore));
    let foam: FloatNode = clamp(edge.mul(breakup.mul(0.5).add(0.5)).add(wash.mul(breakup).mul(0.65)), 0, 1);
    let body: Vec3Node = mix(vec3(BODY_SHORE.r, BODY_SHORE.g, BODY_SHORE.b), vec3(BODY_DEEP.r, BODY_DEEP.g, BODY_DEEP.b), smoothstep(0, 28, toShore));
    if (glade) {
      // Little water to scatter light back in the shallows; what there is, milky green over the flats and tea-brown in
      // the creeks and under the trees.
      body = mix(body, vec3(0.05, 0.075, 0.055), glade.x.mul(0.6));
      body = mix(body, vec3(0.018, 0.013, 0.006), glade.y);
    }
    /**
     * Inside Sawgrass Island's coast (its own map's B: not the flats, not Mangrove Key): the marsh's tannin-stained water
     * (marsh-water.ts). Without it the prairie's pools and creeks read milky olive, or as the pale lit bed seen through
     * barely any absorption under a full sky sheen: a grey-blue sheet like spilled paint from a boat or the air.
     */
    const marsh = gladeOnly ? gladeOnly.z.min(1) : null;
    if (marsh) body = mix(body, vec3(...MARSH_BODY), marsh);

    // Periphyton: the Everglades' golden-brown algal mats, floating in drifts on the island's still sloughs, ponds and
    // creek margins, thickest in the shallows. Matte and opaque: no sky in them, nothing seen through them (#802).
    let peri: FloatNode | null = null;
    /** How light or dark the mat is here (about 0.6 to 1.4): mats are lumpy, sun-bleached on top, dark where waterlogged. */
    let periShade: FloatNode = float(1);
    if (gladeOnly) {
      const g = gladeOnly;
      // Its noise runs only over the island's shallows (a branch most of the screen skips): the rest of the sea pays one
      // compare for it.
      const mat = Fn(() => {
        const out = vec2(0, 1).toVar();
        // Shallow, still water only: the sloughs, pond margins and the prairie's pools, not a deep creek's channel or
        // the open lagoon (the map's R is how much of the bed shows, about 1 at a hand's depth and 0 past 2.5 m).
        const shallow = smoothstep(0.35, 0.8, g.x).mul(g.z.min(1)).toVar();
        If(shallow.greaterThan(0.001), () => {
          const drift = mx_noise_float(p.xz.mul(0.045)).add(mx_noise_float(p.xz.mul(0.21)).mul(0.45)).add(mx_noise_float(p.xz.mul(0.9)).mul(0.18));
          // Real mats float in rafts and clumps with open leads of dark water between them, never one sheet: a finer
          // noise opens holes through every drift, and no stretch is more than about three quarters covered.
          const holes = smoothstep(-0.2, 0.2, mx_noise_float(p.xz.mul(0.55).add(17.3)).add(mx_noise_float(p.xz.mul(2.3)).mul(0.35)));
          const cover = smoothstep(0.24, 0.56, drift.add(shallow.mul(0.4)).sub(0.32)).mul(holes).mul(shallow).mul(0.85);
          const lumps = mx_noise_float(p.xz.mul(1.7).add(5.1)).mul(0.28).add(mx_noise_float(p.xz.mul(6.5)).mul(0.14)).add(1);
          out.assign(vec2(cover, lumps));
        });
        return out;
      })();
      peri = mat.x;
      periShade = mat.y;
    }
    const PERI = vec3(0.075, 0.062, 0.02).mul(periShade);
    const fresnel = pow(float(1).sub(max(dot(normal, view), 0)), 5).mul(0.98).add(0.02);
    if (glade) {
      // A creek between mangroves (or a swamp under cypress) mirrors the trees walling it in, not the sky: a ray off the
      // water low over the horizon meets leaves. Only the open sky overhead reaches it. Without this, calm creek water
      // at a low angle turned the sky's near-white.
      const up = reflect(view.negate(), normal).y;
      const walled = float(1).sub(smoothstep(0.05, 0.5, up)).mul(glade.y.min(1));
      material.skyShade = mix(vec3(1), vec3(SHELTER_SKY.r, SHELTER_SKY.g, SHELTER_SKY.b), walled);
    }
    if (quality.refraction) {
      // Look through the surface: offset the screen lookup by the normal (less with distance), but
      // never onto something in front of the water. Then absorb along the path through the water.
      const waterZ = positionView.z;
      const offsetUv = screenUV.add(normal.xz.mul(float(0.9).div(max(distance, 2))));
      const zAt = (uv: Vec2Node) => sceneViewZ(uv);
      const behind = zAt(offsetUv).lessThan(waterZ);
      const uv = select(behind, offsetUv, screenUV);
      const thickness = max(waterZ.sub(zAt(uv)), 0).mul(distance.div(max(waterZ.negate(), 0.01)));
      // The edge foam from the water's real depth here rather than the coarse shore field (a texel is metres wide, so its
      // band came out as a flat, milky strip with ruled edges off every beach): a thin broken line where the water
      // thins out to the sand, and a collar where it meets a wall, a pile or a hull. The sand's own swash
      // (beach-shore.ts) carries the foam up the beach from there.
      const depthHere = max(waterZ.sub(zAt(screenUV)), 0).mul(distance.div(max(waterZ.negate(), 0.01))).mul(view.y.abs());
      const bubbles = smoothstep(-0.1, 0.45, mx_noise_float(p.xz.mul(2.6).add(vec2(time.mul(0.2), 0))).add(mx_noise_float(p.xz.mul(9)).mul(0.35)));
      const contact = smoothstep(0.05, 0.005, depthHere).mul(bubbles).mul(breakup.mul(0.5).add(0.5));
      foam = clamp(contact.add(wash.mul(breakup).mul(0.65)), 0, 1);
      // The marsh lies still behind its mangroves: no surf breaks on its banks. Its contact foam ran a speckled white
      // seam along every creek and pond edge, which from the air read as saw teeth (#802).
      if (glade) foam = foam.mul(float(1).sub(glade.z.min(1)));
      if (peri) foam = foam.mul(float(1).sub(peri));
      // Light crosses the water twice: down from the surface to what we see (its depth, about the
      // path's vertical drop), then back up along the view. Submerged walls go dark and green too.
      let absorb: Vec3Node = mix(vec3(ABSORPTION.x, ABSORPTION.y, ABSORPTION.z), vec3(CLEAR_ABSORPTION.x, CLEAR_ABSORPTION.y, CLEAR_ABSORPTION.z), clarity());
      // The marsh's water is clear but tannin-stained: blue goes first, then green, so the bed shows golden-brown.
      if (glade) absorb = mix(mix(absorb, vec3(0.35, 0.5, 0.9), glade.x), vec3(0.9, 1.5, 2.6), glade.y);
      if (marsh) absorb = mix(absorb, vec3(...MARSH_ABSORPTION), marsh);
      const transmit = exp(absorb.mul(thickness.add(thickness.mul(view.y))).negate());
      const seen = viewportSharedTexture(uv).rgb;
      const clear = peri ? float(1).sub(foam).mul(float(1).sub(peri)) : float(1).sub(foam);
      material.emissiveNode = seen.mul(transmit).mul(float(1).sub(fresnel)).mul(clear);
      const surface = mix(body.mul(vec3(1).sub(transmit)), vec3(0.75, 0.76, 0.74), foam);
      material.colorNode = peri ? mix(surface, PERI, peri) : surface;
      material.transparent = true;
      material.depthWrite = true;
    } else {
      // Without refraction the bed can't be seen through the surface: on Sawgrass Island's shallows the water takes its
      // colour (the golden marl and periphyton of the prairie, the flats' pale marl, peat under the trees) instead.
      let seen = glade ? mix(body, mix(vec3(0.2, 0.18, 0.1), vec3(0.03, 0.022, 0.012), glade.y), glade.x.mul(0.85)) : body;
      // In the marsh, that bed seen through its tea as the refracting tiers show it.
      if (marsh) seen = mix(seen, mix(body, mix(vec3(...marshBedSeen([0.2, 0.18, 0.1])), vec3(0.03, 0.022, 0.012), glade!.y), glade!.x.mul(0.85)), marsh);
      const surface = mix(seen, vec3(0.75, 0.76, 0.74), foam);
      material.colorNode = peri ? mix(surface, PERI, peri) : surface;
    }
    // Sub-pixel waves far off widen the sun's glitter path; foam is matte.
    // Beckmann-style: alpha grows with the square root of the unresolved slope variance (half of it,
    // as most of it is lost along the view at grazing angles); roughness is the square root of alpha.
    const alpha = float(BASE_ROUGHNESS ** 4).add(lost).sqrt();
    // Over the marsh's shallows, periphyton, floating litter and stems break the surface up: a duller, blurred sheen.
    const smooth = glade ? max(alpha.sqrt(), glade.x.mul(0.16)) : alpha.sqrt();
    // The moon isn't the sun: its path on the sea is a soft silvery spread, not a blown-out white strip as bright as
    // midday's. A rougher sheen at night spreads its one directional light (a peak about 1/alpha^2 as bright).
    const rough = max(smooth, this.night.mul(NIGHT_ROUGHNESS));
    material.roughnessNode = mix(peri ? mix(rough, float(0.95), peri) : rough, float(0.75), foam);
    // The marsh's dark water mirrors the sky fully only at grazing angles; seen from above, its litter, stems and film
    // dull the sheen and the tea-brown water shows (marshSheen is the CPU twin).
    const sheen = marsh ? mix(float(1), mix(float(MARSH_SHEEN_STEEP), float(1), smoothstep(MARSH_SHEEN_RISE[0], MARSH_SHEEN_RISE[1], view.y)), marsh) : null;
    // A mat of algae is no mirror: neither the sky nor the planar reflection shows in it.
    const matte = peri ? float(1).sub(peri.mul(0.95)) : null;
    if (matte || sheen) material.specularIntensityNode = matte && sheen ? matte.mul(sheen) : (matte ?? sheen)!;

    // Flat water needs no vertices but the corners.
    // No water inside a hull (see hull-mask.ts): the same test as hullCovers, for each slot.
    let dry: THREE.Node<'bool'> | null = null;
    for (let i = 0; i < MAX_HULLS; i++) {
      const pose = this.hullPose[i]!;
      const size = this.hullSize[i]!;
      const dx = p.x.sub(pose.x);
      const dz = p.z.sub(pose.y);
      const ahead = dx.mul(pose.z).add(dz.mul(pose.w)).negate();
      const right = dx.mul(pose.w).sub(dz.mul(pose.z));
      const hl = size.x.mul(HULL_INSET);
      const beam = size.y.mul(HULL_INSET).mul(hl.sub(ahead).div(max(hl.mul(HULL_BOW), 1e-3)).min(1));
      const inside = ahead.abs().lessThan(hl).and(right.abs().lessThan(beam));
      dry = dry ? dry.or(inside) : inside;
    }
    for (const r of options.dry ?? []) dry = dry!.or(p.x.greaterThan(r.x0).and(p.x.lessThan(r.x1)).and(p.z.greaterThan(r.z0)).and(p.z.lessThan(r.z1)));
    material.maskNode = dry!.not();

    const geometry = surfaceGrid(this.grid ? Math.max(4, quality.grid) : 1);
    this.disposables.push(geometry);
    this.surface = new THREE.Mesh(geometry, material);
    this.surface.name = 'bay-surface';
    this.surface.position.y = level;
    // Building shadows on the water cost a shadow-map lookup on every water pixel; Low goes without.
    this.surface.receiveShadow = quality.grid > 0;
    this.surface.frustumCulled = false;
    // Transparent (refraction): first among transparent things, so smoke and tracers over the water
    // blend on top of it. Opaque: after the other opaque things, so the depth test rejects water
    // hidden behind land and buildings before it is shaded.
    this.surface.renderOrder = material.transparent ? -1 : 1;
    this.group.add(this.surface);

    if (quality.reflection > 0) {
      const mirror = reflector({ resolutionScale: quality.reflection, bounces: false, generateMipmaps: true });
      // Blur the reflection where the chop is too fine to draw, matching the rougher glitter.
      // The marsh's and creeks' still water would mirror the low-resolution reflection texel for texel, as blocks: a
      // touch of blur there.
      const blur = (glade ? lost.sqrt().mul(14).add(glade.x.mul(2.2)).add(glade.z.min(1).mul(2.4)) : lost.sqrt().mul(14)).clamp(0, 3);
      // The mirror plane faces up at the water level.
      mirror.target.rotation.x = -Math.PI / 2;
      mirror.target.position.y = level;
      this.group.add(mirror.target);
      // A tilted facet turns the reflected ray by twice its slope, so what it shows moves by that angle times how far
      // the reflected thing stands beyond the surface: barely for a hull or pier standing in the water, by the full angle
      // for the far skyline, a good fraction of the screen. That is what breaks a real bay's reflection of a distant
      // city into wavering streaks instead of a clean mirror copy. Water near the camera mostly mirrors what stands in
      // or by it (keep the gentle near-field offset); water far off mostly mirrors what stands far beyond it.
      // (The reflection's depth can't tell them apart: the skyline is squeezed in front of the far plane.)
      const mirrorUv = mirror.uvNode!;
      const farness = smoothstep(FAR_REFLECTION[0], FAR_REFLECTION[1], distance);
      const turn = farness.mul(2 * REFLECTION_WOBBLE);
      // Angle to screen fraction: half the projection's focal scale per radian (screen height spans 2/f in tangent).
      const projection = cameraProjectionMatrix as unknown as { element(i: number): { element(i: number): FloatNode } };
      const toScreen = projection.element(1).element(1).mul(0.5);
      mirror.uvNode = mirrorUv.add(normal.xz.mul(turn.mul(toScreen).add(float(1.6).div(max(distance, 2)))));
      // The chop too fine to draw turns rays the same way, by its unresolved slope, so far things smear into vertical
      // streaks: taps up and down the screen over that spread, with the mip blur just wide enough to join them. A round
      // mip blur alone left the far skyline as a soft dark copy of itself across the bay from the air.
      const spread = lost.sqrt().mul(farness).mul(toScreen).mul(2 * REFLECTION_WOBBLE).min(STREAK_MAX);
      const baseUv = mirror.uvNode!;
      const tapPixels = spread.mul(screenSize.y.mul(quality.reflection / (STREAK_WEIGHTS.length - 1)));
      mirror.levelNode = max(blur.mul(0.5), log2(max(tapPixels, 1))).min(5);
      let streak: Vec3Node = mirror.rgb.mul(STREAK_WEIGHTS[0]!);
      for (let i = 1; i < STREAK_WEIGHTS.length; i++) {
        for (const side of [-1, 1]) {
          const tap = mirror.clone();
          tap.uvNode = baseUv.add(vec2(0, spread.mul(side * i / (STREAK_WEIGHTS.length - 1))));
          tap.levelNode = mirror.levelNode;
          streak = streak.add(tap.rgb.mul(STREAK_WEIGHTS[i]!));
        }
      }
      // Smeared that far, most facets catch the sky rather than the low skyline: lean on the sky's own image lighting,
      // so far towers show as faint streaks instead of a dark copy of themselves.
      material.planarRadiance = streak;
      material.planarTrust = float(1).sub(smoothstep(0.01, 0.06, spread).mul(PLANAR_ROUGH_FADE)).mul(this.planarFresh);
      trimReflection(mirror.reflector, quality.reflectionInterval, () => this.holdReflection, () => this.reflectionUnseen, this.planarFresh);
      this.disposables.push(mirror.reflector);
    }

    this.group.add(this.buoys.mesh);
    this.disposables.push(this.buoys);

    if (quality.refraction && options.shelves?.length) {
      const seabed = buildSeabed(options.shelves, level);
      this.group.add(seabed.mesh);
      this.disposables.push(seabed);
    }
  }

  /** Height of the bay floor, where piers and columns stand. */
  static seabedFloor(level: number): number {
    return level - FLOOR_DEPTH;
  }

  /**
   * Keeps the surface centred under the camera, in whole steps so vertices don't swim: the tessellated grid, and Low's
   * single quad too, so its edge stays FAR_WATER off wherever the sea takes you.
   */
  /** How dark it is (world.night, 0..1), for the moonlit sheen. */
  setNight(night: number): void {
    this.night.value = night;
  }

  update(camera: THREE.Camera): void {
    this.buoys.update(camera.position.x, camera.position.z);
    const step = 2;
    const x = Math.round(camera.position.x / step) * step;
    const z = Math.round(camera.position.z / step) * step;
    this.surface.position.x = x;
    this.surface.position.z = z;
    this.offset.value.set(x, z);
  }

  /** How much of the swell's heave the drawn surface keeps at (x, z): what floats on it rides the same (calmHeave). */
  heaveShare(x: number, z: number): number {
    return heaveShare(this.tints, x, z);
  }

  /** The hulls afloat this frame; the water stays out of the nearest few. */
  setHulls(hulls: readonly HullFootprint[], viewer: { x: number; z: number }): void {
    const near = nearestHulls(hulls, viewer);
    for (let i = 0; i < MAX_HULLS; i++) {
      const h = near[i];
      if (h) {
        this.hullPose[i]!.value.set(h.x, h.z, Math.sin(h.yaw), Math.cos(h.yaw));
        this.hullSize[i]!.value.set(h.halfLength, h.halfWidth);
      } else this.hullSize[i]!.value.set(0, 0);
    }
  }

  /**
   * Runs `draw` with the surface opaque and plain (a still, sky-catching sea), for one-off renders into a target such
   * as a tower's window views: the refracting surface reads the main view's frame, which a capture doesn't have, and
   * drew the sea white. The stand-in material is built on first use and kept.
   */
  withPlainSurface<T>(draw: () => T): T {
    const material = this.surface.material;
    if (!(material as THREE.MeshStandardNodeMaterial).transparent) return draw();
    if (!this.plain) {
      this.plain = new THREE.MeshStandardNodeMaterial({ color: 0x1f4f5e, roughness: 0.12, metalness: 0 });
      this.disposables.push(this.plain);
    }
    this.surface.material = this.plain;
    try {
      return draw();
    } finally {
      this.surface.material = material;
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.group.clear();
  }
}

interface ReflectorInternals {
  updateBefore(frame: { scene: THREE.Scene; camera: THREE.Camera; renderer: THREE.WebGPURenderer }): unknown;
  getVirtualCamera(camera: THREE.Camera): THREE.Camera;
  getRenderTarget(camera: THREE.Camera): THREE.RenderTarget;
}

/** The parts of three's MRT node this reads: one node per named output (three r187). */
type MrtInternals = THREE.Node & { outputNodes?: Record<string, unknown> };

/**
 * Gives the reflection's target the same named outputs as the scene pass's MRT ("output", plus the normal for GTAO), so
 * the reflection can draw with that MRT instead of none. A material's shader is built from the target's outputs, so with
 * no MRT every reflected material compiled a second program of its own: about 50 of them at Medium, several seconds of
 * the first frame on a software GPU (CI's) and a second pipeline each everywhere. With the same outputs, the reflection
 * reuses the main pass's programs. The extra outputs are written but never read; they are 8-bit to keep them cheap.
 * Returns false (and changes nothing) when the target can't match, in which case the reflection draws without an MRT.
 */
export function matchMrtOutputs(target: THREE.RenderTarget, mrt: MrtInternals | null): boolean {
  const names = mrt?.outputNodes ? Object.keys(mrt.outputNodes) : [];
  if (!names.includes('output')) return false;
  const textures = target.textures;
  if (textures[0]!.name !== 'output' && textures[0]!.name !== '') return false;
  textures[0]!.name = 'output';
  for (const name of names) {
    if (textures.some((t) => t.name === name)) continue;
    const extra = textures[0]!.clone();
    extra.name = name;
    extra.type = THREE.UnsignedByteType;
    extra.generateMipmaps = false;
    extra.minFilter = THREE.LinearFilter;
    textures.push(extra);
  }
  return true;
}

/** The layer the reflection camera draws: lights and everything tall enough to show in the water. */
export const REFLECTED_LAYER = 5;
/** Objects whose top stands lower than this (streets, paint, cars, people, debris) stay out of the reflection. */
const REFLECTED_MIN_TOP = 3.5;
const box = new THREE.Box3();

/** Whether an object belongs in the reflection: every light, and meshes that rise above street clutter. */
export function reflects(object: THREE.Object3D): boolean {
  // Lights on layer 0 light the city; a light kept off it would join the reflection camera's light set and rebuild
  // every reflected shader.
  if ((object as THREE.Light).isLight) return object.layers.isEnabled(0);
  // A mesh that reads the frame (heat shimmer) mustn't draw in the reflection pass: see screen-only.ts.
  if (isScreenOnly(object)) return false;
  // A shadow-only proxy (shadow-casters.ts: a position-only merged copy for the sun's shadow pass, plain white) is never
  // seen by the view camera; drawn in the reflection it put a white sheet of the destroyer's hull on the night water.
  if (object.layers.isEnabled(SHADOW_ONLY_LAYER) && !object.layers.isEnabled(0)) return false;
  const mesh = object as THREE.Mesh & { isSkinnedMesh?: boolean; isInstancedMesh?: boolean; boundingBox?: THREE.Box3 | null; computeBoundingBox?: () => void };
  if (!mesh.isMesh || mesh.isSkinnedMesh) return false;
  if (mesh.isInstancedMesh) {
    mesh.computeBoundingBox!();
    box.copy(mesh.boundingBox!);
  } else {
    if (!mesh.geometry.boundingBox) mesh.geometry.computeBoundingBox();
    box.copy(mesh.geometry.boundingBox!);
  }
  return !box.isEmpty() && box.applyMatrix4(mesh.matrixWorld).max.y > REFLECTED_MIN_TOP;
}

/**
 * The reflection renders the scene a second time from below, so it is kept to what shows in the
 * water from street level: the sky, the skyline, buildings, lamps, palms and the causeway, not
 * the streets, cars, people and debris that the seawall hides anyway. It reuses the shadow maps
 * the main view draws instead of drawing them again for its own camera (three.js keys shadow
 * updates per camera), and on tiers that ask for it redraws every other frame.
 */
function trimReflection(node: unknown, interval: number, held: () => boolean, unseen: () => boolean, fresh: { value: number }): void {
  const reflector = node as ReflectorInternals;
  const draw = reflector.updateBefore.bind(reflector);
  let shadows: THREE.LightShadow[] = [];
  let frame = 0;
  reflector.updateBefore = (state) => {
    if (held()) return undefined;
    // No water in sight: nothing would show it. Drawn again as soon as some is, that frame, before the water uses it.
    if (unseen()) {
      fresh.value = 0;
      return undefined;
    }
    if (fresh.value === 0) frame = 0;
    // Re-sort every half second or so: cells stream in and out, and lights come and go.
    if (frame % 30 === 0) {
      shadows = [];
      state.scene.traverse((o) => {
        if (reflects(o)) o.layers.enable(REFLECTED_LAYER);
        else o.layers.disable(REFLECTED_LAYER);
        const light = o as THREE.DirectionalLight;
        if (light.isLight && light.castShadow && light.shadow) shadows.push(light.shadow);
      });
    }
    if (frame++ % interval !== 0) return undefined;
    const virtualCamera = reflector.getVirtualCamera(state.camera);
    virtualCamera.layers.set(REFLECTED_LAYER);
    const auto = shadows.map((s) => s.autoUpdate);
    for (const s of shadows) s.autoUpdate = false;
    // Draw with the scene pass's MRT (three's reflector clears it) so the reflected materials share its programs.
    const renderer = state.renderer;
    const setMRT = renderer.setMRT;
    if (matchMrtOutputs(reflector.getRenderTarget(virtualCamera), renderer.getMRT() as MrtInternals | null)) {
      renderer.setMRT = function (this: THREE.WebGPURenderer, mrt) { return mrt === null ? this : setMRT.call(this, mrt); };
    }
    try {
      const out = draw(state);
      fresh.value = 1;
      return out;
    } finally {
      renderer.setMRT = setMRT;
      shadows.forEach((s, i) => { s.autoUpdate = auto[i]!; });
    }
  };
}
