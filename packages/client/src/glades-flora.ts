import * as THREE from 'three/webgpu';
import { abs, float, Fn, hash, instanceIndex, mix, normalViewGeometry, positionLocal, positionViewDirection, smoothstep, texture, time, uv, vec3 } from 'three/tsl';
import { GLADE_DOMES, GLADE_HAMMOCK_LANDS, GLADE_MOUND_LAND, gladesBedY, gladeZoneAt, GladeZone, isleField, isleFieldAt, nearCamp, nearGladeWorks, WATER_LEVEL, type Land } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import { barkMaterial, crownMaterial, massNormal, MANGROVE_CROWN_MODEL, MANGROVE_MODEL } from './mangrove-key-view';
import { PALM_FAR_MODEL, PALM_MODEL } from './props';
import type { ShellReach } from './glades-view';
import type { MarshPress } from './marsh-press';

/**
 * Sawgrass Island's plants (shared world/glades-bank.ts zones): sawgrass over the prairie, the red mangrove belt round
 * the coast and the islets, bald cypress in the domes and swamps (tallest in a dome's middle, as real domes grow),
 * and live oaks and palms over the hammocks.
 *
 * Planted where the camera is: the island is cut into CELL-metre cells, each cell's plants placed (seeded by the cell,
 * so the same every visit) when the camera first comes within reach, and dropped again once it's well past. Each kind
 * draws as instances in rings by distance (full model, lighter model, far cards), rebuilt only when the camera moves
 * or turns enough, and only what's in view. Past the last ring the bed tiles' canopy shell (glades-view.ts) stands in.
 */

type Tier = 'low' | 'medium' | 'high';

export const SAWGRASS_MODEL = 'glades/sawgrass';
export const CYPRESS_MODEL = 'glades/bald-cypress';
export const CYPRESS_FAR_MODEL = 'glades/bald-cypress-far';
export const OAK_MODEL = 'glades/hammock-oak';
export const OAK_FAR_MODEL = 'glades/hammock-oak-far';
/** The hammock floor's ferns (Poly Haven's Fern 02: two of its ferns, `fern-b` and `fern-c`). */
export const FERN_MODEL = 'glades/hammock-fern';
/** The hammock understory's shrubs: the keys' scrub thickets (Shrub 02 sprigs on crossed cards), shared with them. */
export const UNDERSTORY_MODEL = 'cays/scrub-near';

/** Cell side (m). */
const CELL = 32;
/** Cells planted per frame. */
const PLANTS_PER_FRAME = 3;

interface Ring {
  /** Model id and LOD, and which of its meshes (by name; all when absent). */
  model: string;
  lod: number;
  mesh?: RegExp;
  /** Drawn out to this distance (m). */
  reach: number;
  shadows: boolean;
}

interface Kind {
  name: string;
  /** Planting grid (m), jittered. */
  spacing: number;
  rings: Ring[];
  /** Bounding sphere radius and centre height for a plant of scale 1 (m). */
  radius: number;
  middle: number;
  /** A plant at (x, z) or not: its foot height and scale. */
  plant: (x: number, z: number, r: () => number) => { y: number; scale: number } | null;
}

/**
 * Ring reaches per tier (m): sawgrass full and light, trees full, lighter and cards. The hammock floor's ferns and
 * understory shrubs are only ever seen from among the trees, so they stop close: past them the trunks hide the floor.
 */
export const GLADE_REACH = {
  low: { grass: [8, 30], mangrove: [0, 12, 150], cypress: [30, 220], oak: [24, 160], palm: [30, 160], shrub: 120, fern: 10, understory: 30 },
  medium: { grass: [16, 50], mangrove: [12, 30, 230], cypress: [55, 320], oak: [45, 240], palm: [55, 240], shrub: 200, fern: 18, understory: 50 },
  high: { grass: [24, 75], mangrove: [24, 60, 320], cypress: [90, 450], oak: [80, 340], palm: [90, 340], shrub: 280, fern: 26, understory: 70 },
} as const;

/** Seeded random 0..1 for a cell and kind. */
function cellRng(i: number, j: number, k: number): () => number {
  let a = (Math.imul(i, 73856093) ^ Math.imul(j, 19349663) ^ Math.imul(k + 1, 83492791)) >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** How far into a cypress dome (0 at its rim, 1 at its middle), or -1 outside every dome. */
function domeDepth(x: number, z: number): number {
  let best = -1;
  for (const [dx, dz, r] of GLADE_DOMES) {
    const d = Math.hypot(x - dx, z - dz);
    if (d < r * 1.15) best = Math.max(best, 1 - Math.min(1, d / (r * 1.15)));
  }
  return best;
}

/** The hammocks and the shell mound: where the hardwoods and palms grow. */
const TREE_LANDS: readonly Land[] = [...GLADE_HAMMOCK_LANDS, GLADE_MOUND_LAND];

function hammockAt(x: number, z: number): { land: Land; h: number } | null {
  for (const land of TREE_LANDS) {
    if (x < land.west || x > land.east || z < land.north || z > land.south) continue;
    const h = isleFieldAt(isleField(land), x, z);
    if (h !== undefined && h > WATER_LEVEL + 0.25) return { land, h };
  }
  return null;
}

/** Whether (x, z) on a hammock lies within `band` metres of its shore. */
function hammockRim(x: number, z: number, band: number): boolean {
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * Math.PI * 2;
    if (!hammockAt(x + Math.cos(a) * band, z + Math.sin(a) * band)) return true;
  }
  return false;
}

/**
 * A hammock's floor (not the station's mound) at (x, z), a couple of metres in from its shore: where the ferns and the
 * understory grow. Its ground height, or null.
 */
function hammockFloor(x: number, z: number): number | null {
  const h = hammockAt(x, z);
  if (!h || h.land === GLADE_MOUND_LAND || h.h < WATER_LEVEL + 0.4) return null;
  return h.h;
}

/** Patches of fern tens of metres across, thick in the damp hollows and thin under the densest shade (-1 to 1). */
function fernPatch(x: number, z: number): number {
  return Math.sin(x * 0.11 + Math.sin(z * 0.07) * 2.2) * Math.cos(z * 0.09 - Math.sin(x * 0.05) * 1.8);
}

/** One of the fern scan's two ferns as its own kind (each ring draws all of a kind's meshes at every plant). */
function fernKind(mesh: 'fern-b' | 'fern-c', reach: number, salt: number): Kind {
  return {
    name: mesh,
    spacing: 2.1,
    rings: [{ model: FERN_MODEL, lod: 0, mesh: new RegExp(`^${mesh}$`), reach, shadows: false }],
    radius: 0.9,
    middle: 0.3,
    plant: (x, z, r) => {
      const h = hammockFloor(x, z);
      if (h === null) return null;
      // Sword and Boston fern carpet a hammock's floor in drifts, with bare litter between.
      if (r() > 0.32 + 0.38 * fernPatch(x + salt, z - salt)) return null;
      return { y: h - 0.04, scale: 1.7 + 0.9 * r() };
    },
  };
}

/** One of the scrub thickets as a kind: wild coffee, marlberry and myrsine, chest high under the oaks. */
function understoryKind(mesh: 'scrub-a' | 'scrub-c', reach: number): Kind {
  return {
    name: `understory-${mesh.slice(-1)}`,
    spacing: 6.5,
    rings: [{ model: UNDERSTORY_MODEL, lod: 0, mesh: new RegExp(`^${mesh}$`), reach, shadows: false }],
    radius: 1.6,
    middle: 0.8,
    plant: (x, z, r) => {
      const h = hammockFloor(x, z);
      // The rim's own shrub wall (the "shrub" kind) already stands there.
      if (h === null || r() < 0.55 || hammockRim(x, z, 6)) return null;
      return { y: h - 0.05, scale: 0.55 + 0.35 * r() };
    },
  };
}

function kinds(tier: Tier): Kind[] {
  const reach = GLADE_REACH[tier];
  const grassSpacing = tier === 'low' ? 1.25 : tier === 'medium' ? 0.95 : 0.85;
  return [
    {
      name: 'sawgrass',
      spacing: grassSpacing,
      rings: [
        { model: SAWGRASS_MODEL, lod: 0, mesh: /tuft/, reach: reach.grass[0], shadows: false },
        { model: SAWGRASS_MODEL, lod: 0, mesh: /lite/, reach: reach.grass[1], shadows: false },
      ],
      radius: 1.1,
      middle: 0.9,
      plant: (x, z, r) => {
        if (gladeZoneAt(x, z) !== GladeZone.Sawgrass) return null;
        const bed = gladesBedY(x, z);
        // Sawgrass stands in water up to about half a metre; it thins out toward that.
        const depth = WATER_LEVEL - bed;
        if (depth > 0.6 || r() < Math.max(0, depth - 0.3) * 2.5) return null;
        // Stands of taller, denser grass and thinner openings, a few tens of metres across.
        const stand = Math.sin(x * 0.043 + Math.sin(z * 0.031) * 2) * Math.cos(z * 0.037 - Math.sin(x * 0.027) * 2);
        if (r() < 0.25 - 0.3 * stand) return null;
        return { y: bed, scale: (0.7 + 0.45 * r()) * (1 + 0.18 * stand) };
      },
    },
    {
      name: 'mangrove',
      spacing: 5.2,
      rings: [
        { model: MANGROVE_MODEL, lod: 0, reach: reach.mangrove[0], shadows: tier !== 'low' },
        { model: MANGROVE_MODEL, lod: 1, reach: reach.mangrove[1], shadows: tier === 'high' },
        { model: MANGROVE_CROWN_MODEL, lod: 0, mesh: /far/, reach: reach.mangrove[2], shadows: false },
      ],
      radius: 4.6,
      middle: 3.5,
      plant: (x, z, r) => {
        if (gladeZoneAt(x, z) !== GladeZone.Mangrove) return null;
        const bed = gladesBedY(x, z);
        if (bed < WATER_LEVEL - 1.35) return null;
        // Not up out of dry ground (the shell mound stands over the belt's zone): set on the bed under it, a tree stood
        // buried to its crown in the lawn.
        if (hammockAt(x, z)) return null;
        return { y: bed, scale: 0.6 + 0.5 * r() };
      },
    },
    {
      name: 'cypress',
      spacing: 7.5,
      rings: [
        { model: CYPRESS_MODEL, lod: 0, reach: reach.cypress[0], shadows: tier !== 'low' },
        { model: CYPRESS_FAR_MODEL, lod: 0, reach: reach.cypress[1], shadows: false },
      ],
      radius: 11,
      middle: 11,
      plant: (x, z, r) => {
        if (gladeZoneAt(x, z) !== GladeZone.Cypress) return null;
        const bed = gladesBedY(x, z);
        // Not in the dome's pond, or out in deep water.
        if (bed < WATER_LEVEL - 1.0) return null;
        const dome = domeDepth(x, z);
        // A dome rises to its middle; the swamps' cypress are shorter and scattered.
        if (dome < 0 && r() < 0.35) return null;
        const scale = dome >= 0 ? 0.45 + 0.6 * dome + 0.12 * r() : 0.42 + 0.35 * r();
        return { y: bed, scale };
      },
    },
    {
      name: 'oak',
      spacing: 5.6,
      rings: [
        { model: OAK_MODEL, lod: 0, reach: reach.oak[0], shadows: tier !== 'low' },
        { model: OAK_FAR_MODEL, lod: 0, reach: reach.oak[1], shadows: false },
      ],
      radius: 6,
      middle: 6,
      plant: (x, z, r) => {
        const h = hammockAt(x, z);
        if (!h || r() < 0.08) return null;
        // The mound's top is the station's mown clearing: hardwoods round its slopes, a rare one up top.
        if (h.land === GLADE_MOUND_LAND && h.h > 3.0 && r() < 0.9) return null;
        return { y: h.h - 0.15, scale: 1.25 + 0.55 * r() };
      },
    },
    {
      // A hammock's edge is a wall of shrubs and saplings (cocoplum, wax myrtle, willow) round the hardwoods: without it
      // the bare ground under the oaks showed from outside as a dark raised slab. The red mangrove's leaf-cluster crown
      // stands in, set down on the ground.
      name: 'shrub',
      spacing: 3.2,
      rings: [{ model: MANGROVE_CROWN_MODEL, lod: 0, mesh: /^crown$/, reach: reach.shrub, shadows: false }],
      radius: 2.2,
      middle: 1.5,
      plant: (x, z, r) => {
        const h = hammockAt(x, z);
        if (!h || h.land === GLADE_MOUND_LAND || !hammockRim(x, z, 7) || r() < 0.15) return null;
        const scale = 0.45 + 0.3 * r();
        // The crown's underside is 2.96 m up its model: bring it down to the ground.
        return { y: h.h - 2.96 * scale + 0.1, scale };
      },
    },
    {
      name: 'palm',
      spacing: 9,
      rings: [
        { model: PALM_MODEL, lod: 0, reach: reach.palm[0], shadows: tier !== 'low' },
        { model: PALM_FAR_MODEL, lod: 0, reach: reach.palm[1], shadows: false },
      ],
      radius: 5,
      middle: 6,
      plant: (x, z, r) => {
        const h = hammockAt(x, z);
        if (!h || r() < 0.55) return null;
        if (h.land === GLADE_MOUND_LAND && h.h > 3.0 && r() < 0.7) return null;
        return { y: h.h - 0.2, scale: 0.8 + 0.3 * r() };
      },
    },
    fernKind('fern-b', reach.fern, 0),
    fernKind('fern-c', reach.fern, 37),
    understoryKind('scrub-a', reach.understory),
    understoryKind('scrub-c', reach.understory),
  ];
}

/** Plants of one kind in a cell: x, y, z, yaw, scale per plant. */
type Planted = Float32Array;

interface RingDraw {
  ring: Ring;
  parts: { mesh: THREE.InstancedMesh; src: THREE.Matrix4 }[];
  list: number[];
}

interface KindState {
  kind: Kind;
  index: number;
  rings: RingDraw[];
  ready: boolean;
}

/**
 * How far past the furthest ring the models start loading (m): about 10 s of a fast boat, so they are in by the time the
 * island's edge is in reach.
 */
const LOAD_LEAD = 400;

/** The island's box (plants only grow inside it). */
const BOX = { west: 780, east: 2250, north: -3010, south: -960 } as const;

/** Sawgrass: the blades' scan, toned toward sawgrass's olive and straw, swaying a little in the breeze. */
export function grassMaterial(map: THREE.Texture | null, press?: MarshPress): THREE.MeshLambertNodeMaterial {
  // Lambert: thin blades seen edge-on in a PBR material pick up a sky-white sheen across the whole prairie.
  const m = new THREE.MeshLambertNodeMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide });
  if (map) {
    const tex = texture(map, uv());
    // The green set (left half) is a lawn green: sawgrass is a yellower olive. The dry set is bleached straw.
    const green = uv().x.lessThan(0.5);
    m.colorNode = tex.rgb.mul(mix(vec3(0.95, 0.85, 0.62), vec3(0.92, 0.95, 0.5), green.select(float(1), float(0))));
    const facing = abs(normalViewGeometry.dot(positionViewDirection));
    m.opacityNode = tex.a.mul(smoothstep(0.02, 0.15, facing).mul(0.4).add(0.6));
  }
  m.normalNode = massNormal();
  // A slow sway, more toward the tips, each clump out of step with its neighbours.
  const phase = hash(instanceIndex).mul(6.28);
  const bend = positionLocal.y.mul(positionLocal.y).mul(0.018);
  const sway = vec3(time.mul(1.3).add(phase).sin().mul(bend), 0, time.mul(1.1).add(phase.mul(1.7)).cos().mul(bend.mul(0.6)));
  // Under an airboat and along her track (marsh-press.ts) the blades lie down: pushed out from under her hull and back
  // along her way, the higher up a blade the further over it lies, laid on the water. (The plants are instanced in world
  // space, so positionLocal here is the blade's world position.)
  const laid = press
    ? Fn(() => {
        const p = positionLocal.toVar();
        const k = press.pressAt(p.xz);
        const h = p.y.sub(WATER_LEVEL + 0.03).max(0).mul(k.x);
        p.assign(vec3(p.x.add(k.y.mul(h).mul(0.9)), p.y.sub(h.mul(0.85)), p.z.add(k.z.mul(h).mul(0.9))));
        return p;
      })()
    : positionLocal;
  m.positionNode = laid.add(sway);
  m.name = 'glade-sawgrass';
  return m;
}

/**
 * The hammock understory's shrubs (the keys' scrub-near sprigs): alpha-tested with the near cards' low cutoff, each card
 * fading as it turns edge-on, toned to the duller, darker green of shrubs grown in shade and lit Lambert as one mass
 * (a PBR card caught the sky and greyed, as the rim's shrubs did).
 */
export function understoryMaterial(map: THREE.Texture | null): THREE.MeshLambertNodeMaterial {
  const m = new THREE.MeshLambertNodeMaterial({ map, alphaTest: 0.32, side: THREE.DoubleSide });
  if (map) {
    m.colorNode = texture(map, uv()).rgb.mul(vec3(0.62, 0.66, 0.38));
    m.opacityNode = texture(map, uv()).a.mul(smoothstep(0.05, 0.3, abs(normalViewGeometry.dot(positionViewDirection))));
  }
  m.normalNode = massNormal();
  m.name = 'glade-understory';
  return m;
}

/**
 * How Sawgrass Island tones each tree material (linear multipliers, by the source material's name), and how much of an
 * alpha-cut texel it takes to draw (moss strands thinner than the scan's).
 */
export interface TreeTone {
  tint: [number, number, number];
  cut?: number;
}

/**
 * The island's trees, toned toward what grows there in the afternoon sun. The scans read cool and grey-green: under the
 * blue sky light the cypress needles and oak leaves went cyan (#802). Bald cypress is a soft yellow-green in summer; live
 * oak a deep olive. Spanish moss is a grey-green silver, carried in thin strands, not white masses.
 */
export function gladeTreeTone(name: string): TreeTone | null {
  if (/mousse|moss/i.test(name)) return { tint: [1.45, 1.5, 1.3], cut: 0.62 };
  // Grey-brown bark, not the near-white the scan's buttresses drew in the sun. The live oak's trunk material is
  // "GraffitiTree3LOW": left PBR, the sky's sheen frosted every hammock trunk a pale blue-white.
  if (/bark/i.test(name)) return { tint: [0.72, 0.64, 0.56] };
  if (/graffititree/i.test(name)) return { tint: [0.8, 0.75, 0.68] };
  if (/needle/i.test(name)) return { tint: [0.98, 0.95, 0.52] };
  if (/oak|leaves/i.test(name)) return { tint: [1.05, 0.98, 0.62] };
  if (/-far$/.test(name)) return { tint: [1.08, 1.0, 0.6] };
  // The fern scan's fronds: a shade-grown yellower green than its lush scan.
  if (/fern/i.test(name)) return { tint: [0.9, 0.88, 0.55] };
  // The palms (marina-palm: Tree_0Mat its trunk, Tree_1Mat the fronds, Tree_2Mat the boots, Tree_3Mat the stems). Left
  // PBR, the sky's sheen frosted their tan trunks the same pale blue-white as the oaks' and turned the fronds cyan (#912).
  if (/^Tree_1Mat$/.test(name)) return { tint: [0.95, 0.92, 0.6] };
  if (/^Tree_[023]Mat$/.test(name)) return { tint: [0.74, 0.68, 0.6] };
  return null;
}

/**
 * A tree's material from its model: leaves and moss cut out and lit as a mass, bark as it comes. The source's colour
 * factor is kept (the cypress's moss carries 0.39: without it the moss drew near-white). With a `tone` the leaves are
 * toned by it and lit Lambert: a PBR leaf mass picks up the blue sky as a sheen across the crown.
 */
export function treeMaterial(src: THREE.MeshStandardMaterial, far: boolean, tone?: (name: string) => TreeTone | null): THREE.Material {
  const cut = src.alphaTest > 0 || src.transparent || far;
  const t = tone?.(src.name || '') ?? null;
  if (!cut) {
    if (!t || !src.map) return src;
    const bark = new THREE.MeshLambertNodeMaterial({ map: src.map });
    bark.colorNode = texture(src.map, uv()).rgb.mul(vec3(src.color.r, src.color.g, src.color.b).mul(vec3(...t.tint)));
    bark.name = `glade-${src.name || 'bark'}`;
    return bark;
  }
  const m: THREE.MeshStandardNodeMaterial | THREE.MeshLambertNodeMaterial = t
    ? new THREE.MeshLambertNodeMaterial({ map: src.map, alphaTest: t.cut ?? 0.5, side: THREE.DoubleSide })
    : new THREE.MeshStandardNodeMaterial({ map: src.map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  if (src.map) {
    const factor = vec3(src.color?.r ?? 1, src.color?.g ?? 1, src.color?.b ?? 1);
    m.colorNode = texture(src.map, uv()).rgb.mul(t ? factor.mul(vec3(...t.tint)) : factor);
    const facing = abs(normalViewGeometry.dot(positionViewDirection));
    const a = texture(src.map, uv()).a;
    // A higher cut keeps only a strand's core: the alpha test runs on this, so stretch it to keep the cut-off at 0.5.
    const alpha = t?.cut ? a.sub(t.cut).div(1 - t.cut).mul(0.5).add(0.5) : a;
    m.opacityNode = alpha.mul(far ? smoothstep(0.06, 0.28, facing) : float(1));
    if (t?.cut) m.alphaTest = 0.5;
  }
  m.normalNode = far ? massNormal() : normalViewGeometry.mul(0.6).add(massNormal().mul(0.6)).normalize();
  m.name = `glade-${src.name || 'leaves'}`;
  return m;
}

export class GladesFlora {
  readonly group = new THREE.Group();
  private readonly kinds: KindState[];
  private readonly cells = new Map<number, (Planted | null)[]>();
  private readonly owned: { dispose(): void }[] = [];
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastLook = new THREE.Vector3();
  private readonly look = new THREE.Vector3();
  private readonly frustum = new THREE.Frustum();
  private readonly viewProj = new THREE.Matrix4();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly sphere = new THREE.Sphere();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly maxReach: number;
  private disposed = false;
  private loading = false;
  private dirty = true;
  /** Plants drawn last rebuild, by kind and ring (tests, the perf report). */
  readonly drawn: Record<string, number[]> = {};

  constructor(
    private readonly assets: AssetLibrary | null,
    tier: Tier,
    private readonly press?: MarshPress,
  ) {
    this.group.name = 'glades-flora';
    this.kinds = kinds(tier).map((kind, index) => ({ kind, index, rings: kind.rings.map((ring) => ({ ring, parts: [], list: [] })), ready: false }));
    this.maxReach = Math.max(...this.kinds.map((k) => k.kind.rings[k.kind.rings.length - 1]!.reach));
  }

  /**
   * Starts loading the plants' models (about 2.4 MB: sawgrass, cypress, oak, the red mangrove, the hammock floor's ferns and scrub) once the camera comes within
   * LOAD_LEAD of the furthest ring round the island. They were loaded at start, which put them in every player's first
   * download (the 15 MB budget) though the island is over a kilometre from the city.
   */
  private loadNear(eye: THREE.Vector3): void {
    if (this.loading) return;
    const dx = Math.max(BOX.west - eye.x, 0, eye.x - BOX.east);
    const dz = Math.max(BOX.north - eye.z, 0, eye.z - BOX.south);
    if (Math.hypot(dx, dz) > this.maxReach + LOAD_LEAD) return;
    this.loading = true;
    for (const k of this.kinds) void this.load(k).catch((e) => console.error("glade flora", k.kind.name, e));
  }

  private async load(k: KindState): Promise<void> {
    const a = this.assets;
    if (!a) return;
    const models = new Map<string, GLTF | null>();
    for (const r of k.kind.rings) {
      const key = `${r.model}@${r.lod}`;
      if (models.has(key)) continue;
      models.set(key, a.has(r.model) ? await a.gltf(r.model, Math.min(r.lod, Math.max(0, a.lods(r.model) - 1))).catch(() => null) : null);
    }
    if (this.disposed) return;
    let grass: THREE.MeshLambertNodeMaterial | null = null;
    const barks = new Map<string, THREE.Material>();
    let farLeaves: THREE.Material | null = null;
    const mats = new Map<THREE.Material, THREE.Material>();
    for (const rd of k.rings) {
      const model = models.get(`${rd.ring.model}@${rd.ring.lod}`);
      if (!model) continue;
      model.scene.updateMatrixWorld(true);
      model.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh || (rd.ring.mesh && !rd.ring.mesh.test(src.name))) return;
        let mat: THREE.Material;
        const srcMat = src.material as THREE.MeshStandardMaterial;
        if (k.kind.name === 'sawgrass') mat = grass ??= this.own(grassMaterial(srcMat.map, this.press));
        else if (k.kind.name.startsWith('understory')) mat = farLeaves ??= this.own(understoryMaterial(srcMat.map));
        else if (k.kind.name === 'shrub') {
          if (!farLeaves) {
            // The mangrove's leaf clusters toned toward the hammock shrubs' warmer, duller olive, and lit Lambert: as PBR
            // the low shrubs caught the sky at a glance and ringed every hammock in pale blue-white.
            const shrub = new THREE.MeshLambertNodeMaterial({ map: srcMat.map, alphaTest: 0.5, side: THREE.DoubleSide });
            if (srcMat.map) {
              shrub.colorNode = texture(srcMat.map, uv()).rgb.mul(vec3(0.36, 0.42, 0.16));
              shrub.opacityNode = texture(srcMat.map, uv()).a.mul(smoothstep(0.06, 0.28, abs(normalViewGeometry.dot(positionViewDirection))));
            }
            shrub.normalNode = normalViewGeometry.mul(0.75).add(massNormal().mul(0.5)).normalize();
            shrub.name = 'glade-shrub';
            farLeaves = this.own(shrub);
          }
          mat = farLeaves;
        }
        else if (k.kind.name === 'mangrove') {
          // The mangrove's crown model holds the near crown and the far cards; its bark model the trunk and roots.
          if (rd.ring.model === MANGROVE_CROWN_MODEL) mat = farLeaves ??= this.own(crownMaterial(srcMat.map, 'glade-mangrove-far', false));
          else {
            // The kept bark and the roots each have their own material.
            let bark = barks.get(srcMat.name);
            if (!bark) barks.set(srcMat.name, (bark = this.own(barkMaterial(srcMat))));
            mat = bark;
          }
        } else {
          const far = /-far$/.test(rd.ring.model);
          let made = mats.get(srcMat);
          if (!made) {
            made = treeMaterial(srcMat, far, gladeTreeTone);
            if (made !== srcMat) this.owned.push(made);
            mats.set(srcMat, made);
          }
          mat = made;
        }
        rd.parts.push({ mesh: this.instanced(src.geometry, mat, `${k.kind.name}-${rd.ring.lod}-${src.name}`, rd.ring.shadows), src: src.matrixWorld.clone() });
      });
    }
    // The mangrove's near rings also wear its leaf-cluster crown.
    if (k.kind.name === 'mangrove' && a.has(MANGROVE_CROWN_MODEL)) {
      const crowns = await a.gltf(MANGROVE_CROWN_MODEL, 0).catch(() => null);
      if (crowns && !this.disposed) {
        crowns.scene.updateMatrixWorld(true);
        let crown: THREE.Mesh | null = null;
        crowns.scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && /crown/.test(o.name) && !/far/.test(o.name)) crown ??= o as THREE.Mesh;
        });
        const c = crown as THREE.Mesh | null;
        if (c) {
          const leaves = this.own(crownMaterial((c.material as THREE.MeshStandardMaterial).map, 'glade-mangrove-crown', true));
          for (const rd of k.rings.slice(0, 2)) rd.parts.push({ mesh: this.instanced(c.geometry, leaves, `mangrove-${rd.ring.lod}-crown`, rd.ring.shadows), src: c.matrixWorld.clone() });
        }
      }
    }
    k.ready = true;
    this.dirty = true;
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.owned.push(d);
    return d;
  }

  private instanced(g: THREE.BufferGeometry, mat: THREE.Material, name: string, shadows: boolean): THREE.InstancedMesh {
    const inst = new THREE.InstancedMesh(g, mat, 64);
    inst.name = `glade-${name}`;
    inst.count = 0;
    inst.frustumCulled = false;
    inst.castShadow = shadows;
    inst.receiveShadow = true;
    this.group.add(inst);
    return inst;
  }

  /** The plants of a cell (planting it now). */
  private plant(i: number, j: number): (Planted | null)[] {
    const out: (Planted | null)[] = [];
    for (const k of this.kinds) {
      const r = cellRng(i, j, k.index);
      const sp = k.kind.spacing;
      const x0 = BOX.west + i * CELL;
      const z0 = BOX.north + j * CELL;
      const n = Math.floor(CELL / sp);
      const list: number[] = [];
      for (let b = 0; b < n; b++) {
        for (let a = 0; a < n; a++) {
          const x = x0 + (a + 0.15 + 0.7 * r()) * sp;
          const z = z0 + (b + 0.15 + 0.7 * r()) * sp;
          const p = k.kind.plant(x, z, r);
          // Nothing grows through the boardwalk, the tower, the station or the dock.
          if (p && !nearGladeWorks(x, z, k.kind.radius * 0.5 + 0.6) && !nearCamp(x, z, k.kind.radius * 0.5 + 0.6)) list.push(x, p.y, z, r() * Math.PI * 2, p.scale);
        }
      }
      out.push(list.length ? new Float32Array(list) : null);
    }
    return out;
  }

  /** Plants held in planted cells, by kind (tests). */
  planted(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const k of this.kinds) out[k.kind.name] = 0;
    for (const cell of this.cells.values()) for (const k of this.kinds) out[k.kind.name]! += (cell[k.index]?.length ?? 0) / 5;
    return out;
  }

  /** Plants every cell within reach of (x, z) now (tests and screenshots). */
  plantNow(x: number, z: number): void {
    const nx = Math.ceil((BOX.east - BOX.west) / CELL);
    const nz = Math.ceil((BOX.south - BOX.north) / CELL);
    const span = Math.ceil(this.maxReach / CELL);
    const ci = Math.floor((x - BOX.west) / CELL);
    const cj = Math.floor((z - BOX.north) / CELL);
    for (let j = Math.max(0, cj - span); j <= Math.min(nz - 1, cj + span); j++) {
      for (let i = Math.max(0, ci - span); i <= Math.min(nx - 1, ci + span); i++) if (!this.cells.has(j * nx + i)) this.cells.set(j * nx + i, this.plant(i, j));
    }
    this.dirty = true;
  }

  /** Once a frame. */
  update(camera: THREE.Camera): void {
    const eye = camera.position;
    this.loadNear(eye);
    const near = eye.x > BOX.west - this.maxReach && eye.x < BOX.east + this.maxReach && eye.z > BOX.north - this.maxReach && eye.z < BOX.south + this.maxReach;
    this.group.visible = near;
    if (!near) return;
    camera.getWorldDirection(this.look);
    const moved = this.lastEye.distanceToSquared(eye) > 2.25 || this.look.dot(this.lastLook) < 0.995;
    // Plant cells within reach, a few a frame, nearest first.
    const ci = Math.floor((eye.x - BOX.west) / CELL);
    const cj = Math.floor((eye.z - BOX.north) / CELL);
    const span = Math.ceil(this.maxReach / CELL);
    const nx = Math.ceil((BOX.east - BOX.west) / CELL);
    const nz = Math.ceil((BOX.south - BOX.north) / CELL);
    let budget = PLANTS_PER_FRAME;
    for (let ring = 0; ring <= span && budget > 0; ring++) {
      for (let j = cj - ring; j <= cj + ring && budget > 0; j++) {
        for (let i = ci - ring; i <= ci + ring && budget > 0; i++) {
          if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== ring || i < 0 || j < 0 || i >= nx || j >= nz) continue;
          const key = j * nx + i;
          if (this.cells.has(key)) continue;
          this.cells.set(key, this.plant(i, j));
          budget--;
          this.dirty = true;
        }
      }
    }
    if (!moved && !this.dirty) return;
    this.dirty = false;
    this.lastEye.copy(eye);
    this.lastLook.copy(this.look);
    // Drop cells well out of reach.
    const drop = span + 2;
    for (const key of this.cells.keys()) {
      const i = key % nx;
      const j = Math.floor(key / nx);
      if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) > drop) this.cells.delete(key);
    }
    camera.updateMatrixWorld();
    this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.viewProj);
    for (const k of this.kinds) {
      if (!k.ready) continue;
      const last = k.kind.rings[k.kind.rings.length - 1]!.reach;
      const cellSpan = Math.ceil(last / CELL) + 1;
      for (const rd of k.rings) rd.list.length = 0;
      for (let j = cj - cellSpan; j <= cj + cellSpan; j++) {
        for (let i = ci - cellSpan; i <= ci + cellSpan; i++) {
          const planted = this.cells.get(j * nx + i)?.[k.index];
          if (!planted) continue;
          for (let p = 0; p < planted.length; p += 5) {
            // From the camera itself, not along the ground: seen from the air a tree's crossed far cards are edge-on blobs,
            // and the canopy shell under them (glades-view.ts) draws them better.
            const d = Math.hypot(planted[p]! - eye.x, planted[p + 1]! + k.kind.middle * planted[p + 4]! - eye.y, planted[p + 2]! - eye.z);
            if (d > last) continue;
            const sc = planted[p + 4]!;
            this.sphere.center.set(planted[p]!, planted[p + 1]! + k.kind.middle * sc, planted[p + 2]!);
            this.sphere.radius = k.kind.radius * sc;
            if (!this.frustum.intersectsSphere(this.sphere)) continue;
            let r = 0;
            while (r < k.rings.length - 1 && d > k.rings[r]!.ring.reach) r++;
            const rd = k.rings[r]!;
            rd.list.push(p, j * nx + i);
          }
        }
      }
      const counts: number[] = [];
      for (const rd of k.rings) {
        const n = rd.list.length / 2;
        counts.push(n);
        for (const part of rd.parts) {
          this.ensure(part, n);
          for (let e = 0; e < n; e++) {
            const p = rd.list[e * 2]!;
            const planted = this.cells.get(rd.list[e * 2 + 1]!)![k.index]!;
            const sc = planted[p + 4]!;
            this.m.compose(this.v.set(planted[p]!, planted[p + 1]!, planted[p + 2]!), this.q.setFromAxisAngle(this.up, planted[p + 3]!), this.s.set(sc, sc, sc));
            part.mesh.setMatrixAt(e, this.m.multiply(part.src));
          }
          part.mesh.count = n;
          part.mesh.instanceMatrix.needsUpdate = true;
        }
      }
      this.drawn[k.kind.name] = counts;
    }
  }

  /** Grows an instanced mesh to hold `n` (doubling, so it rarely happens). */
  private ensure(part: { mesh: THREE.InstancedMesh }, n: number): void {
    const cap = part.mesh.instanceMatrix.count;
    if (n <= cap) return;
    let size = cap;
    while (size < n) size *= 2;
    const old = part.mesh;
    const grown = new THREE.InstancedMesh(old.geometry, old.material, size);
    grown.name = old.name;
    grown.count = 0;
    grown.frustumCulled = false;
    grown.castShadow = old.castShadow;
    grown.receiveShadow = true;
    old.removeFromParent();
    old.dispose();
    this.group.add(grown);
    part.mesh = grown;
  }

  dispose(): void {
    this.disposed = true;
    for (const k of this.kinds) for (const rd of k.rings) for (const p of rd.parts) p.mesh.dispose();
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
    this.cells.clear();
    this.group.removeFromParent();
  }
}

/** Where each kind's plants stop being drawn on a tier (m), a little inside their last ring, for the canopy shell. */
export function shellReach(tier: Tier): ShellReach {
  const r = GLADE_REACH[tier];
  return {
    grass: r.grass[1] * 0.9,
    mangrove: r.mangrove[2] * 0.92,
    cypress: r.cypress[1] * 0.92,
    hammock: Math.min(r.oak[1], r.palm[1]) * 0.92,
    mangroveCards: r.mangrove[1],
    cypressCards: r.cypress[0],
    hammockCards: r.oak[0],
  };
}
