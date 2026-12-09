import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform, vec3 } from 'three/tsl';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import {
  ISLA_BENCH,
  ISLA_DRIVES,
  ISLA_LARGA,
  ISLA_LAMPS,
  ISLA_LOTS,
  ISLA_PAVING,
  ISLA_PICNIC,
  ISLA_SHELTERS,
  ISLA_WALKS,
  ISLA_WALLS,
  islaDressing,
  LIFEGUARD_TOWER,
  LOUNGER,
  LOUNGER_OFFSETS,
  PARK_LAMP_HEIGHT,
  PLAYGROUND,
  SHELTER_HEIGHT,
  STALL,
  stalls,
  WALL_THICK,
  type IslaDressing,
  type IslaRect,
  type IslaWalk,
  type PlantKind,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import { BACK_TILT, canopy } from './beach-view';
import { scrubCardMaterial, SCRUB_DRY, SCRUB_GREEN, SCRUB_MODEL } from './cays-flora';
import { grassMaterial, treeMaterial, OAK_FAR_MODEL, OAK_MODEL } from './glades-flora';
import { disposeInstances, metreBox, metreCylinder } from './interior-kit';
import { palmSets, PALM_DISTANT_MODEL, PALM_FAR_MODEL, PALM_MODEL } from './props';
import { PROFILES, type QualityTier } from './quality';

/**
 * Isla Larga's dressing drawn (shared world/isla-dressing.ts places it, and the physics gives its solids colliders):
 * the beach's umbrella sets and lifeguard towers, the lots, walks, boardwalks and courtyards, garden walls and fences,
 * the park's shelters, playground and seats, and the planting: palms, live oaks, sea grape, dune grass, hedges and beds.
 *
 * Nothing is built or downloaded until the camera comes within BUILD_RANGE of the island (4.6 km from the spawn), and
 * it is hidden past SHOW_RANGE; the small things (seats, beds, loungers, stall lines) past DETAIL_RANGE. The trees
 * draw in rings by distance as the city's and the keys' do: the full palm or oak near, lighter models and cards out.
 */

/**
 * Where a dressing view stands: its plan, the box it covers (for the build and show distances), whether it is the
 * town (Isla Larga's lots, walks, garden walls, park shelters, playground and lamps come with it) and its group name.
 * The Strip's beach (shared world/strip-dressing.ts) is drawn by a second view with its own site.
 */
export interface DressingSite {
  name: string;
  plan: () => IslaDressing;
  box: { west: number; east: number; north: number; south: number };
  town: boolean;
}

export const ISLA_SITE: DressingSite = { name: 'isla-dressing', plan: islaDressing, box: ISLA_LARGA, town: true };
/** Start building and downloading this far from the island's edge, show it within SHOW_RANGE, small things DETAIL_RANGE. */
const BUILD_RANGE = 1300;
const SHOW_RANGE = 1000;
const DETAIL_RANGE = 260;
/** The beach's loungers are built in tiles this size (m), each drawn on Low only within LOW_BEACH_REACH of the camera. */
const BEACH_TILE = 120;
/** On Low, how near (m) a tile of loungers draws: the frames, and the canopies and cushions. */
const LOW_BEACH_REACH = { frames: 90, fabric: 220 };

/**
 * Ring reaches per tier (m): oaks full then cards; dune grass full then light; small things (plants, seats);
 * the palms' full model (nearer than the street palms': the island has two hundred of them) and their lightest.
 */
const REACH = {
  low: { oak: [24, 420], grass: [12, 34], small: 50, palmNear: 32, palmDistant: 60 },
  medium: { oak: [45, 700], grass: [20, 55], small: 80, palmNear: 42, palmDistant: 150 },
  high: { oak: [80, 900], grass: [28, 80], small: 130, palmNear: 70, palmDistant: 260 },
} as const;

/** The surfaces the island borrows from the building kit (never disposed here). */
export interface IslaSurfaces {
  asphalt: THREE.Material;
  sidewalk: THREE.Material;
  concrete: THREE.Material;
  sand: THREE.Material;
  stucco: THREE.Material;
  deck: THREE.Material;
}

/** Lifeguard towers' paint (Miami Beach's pastel huts) and their trim. */
const TOWER_PAINT = [0xf2a7b5, 0x7fd0c8, 0xf6d36b] as const;
/** Canopy colours: teal, coral, navy and sun yellow (as the Harbor Key beach's). */
const CANOPIES = [0x2a9d9a, 0xe8705a, 0x22406e, 0xf2c14e] as const;
const PLANT_MODEL: Record<PlantKind, [id: string, height: number]> = {
  ixora: ['props/park/ixora', 0.95],
  hibiscus: ['props/park/hibiscus', 1.7],
  sago: ['props/park/sago', 1.5],
  bromeliad: ['props/park/bromeliad', 0.55],
  'elephant-ear': ['props/park/elephant-ear', 1.5],
};

const Y = new THREE.Vector3(0, 1, 0);

/** Geometry gathered per material, every piece painted (a colour attribute) so tinted kit surfaces and plain paint merge alike. */
class Buckets {
  private readonly lists = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly c = new THREE.Color();

  add(mat: THREE.Material, g: THREE.BufferGeometry, colour: number | THREE.Color = 0xffffff, x = 0, y = 0, z = 0, yaw = 0): void {
    const h = g.index ? g.toNonIndexed() : g;
    if (h !== g) g.dispose();
    if (x || y || z || yaw) h.applyMatrix4(this.m.compose(new THREE.Vector3(x, y, z), this.q.setFromAxisAngle(Y, yaw), new THREE.Vector3(1, 1, 1)));
    const n = h.getAttribute('position').count;
    if (!h.getAttribute('uv')) h.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
    if (!h.getAttribute('normal')) h.computeVertexNormals();
    if (!h.getAttribute('color')) {
      const col = typeof colour === 'number' ? this.c.set(colour) : colour;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([col.r, col.g, col.b], i * 3);
      h.setAttribute('color', new THREE.BufferAttribute(a, 3));
    }
    for (const name of Object.keys(h.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) h.deleteAttribute(name);
    const list = this.lists.get(mat) ?? [];
    list.push(h);
    this.lists.set(mat, list);
  }

  /** A box centred at (x, y, z) turned `yaw`, UVs in metres. */
  box(mat: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0, colour: number | THREE.Color = 0xffffff): void {
    this.add(mat, metreBox(w, h, d), colour, x, y, z, yaw);
  }

  build(into: THREE.Group, name: string, shadows: boolean, owned: THREE.BufferGeometry[]): void {
    for (const [mat, list] of this.lists) {
      const merged = mergeGeometries(list, false);
      for (const g of list) g.dispose();
      if (!merged) continue;
      owned.push(merged);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${name}:${mat.name || 'paint'}`;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      into.add(mesh);
    }
    this.lists.clear();
  }
}

/** A flat rectangle at height `y`, UVs in world metres. */
function flatRect(r: IslaRect, y: number): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(r.e - r.w, r.s - r.n).rotateX(-Math.PI / 2).translate((r.w + r.e) / 2, y, (r.n + r.s) / 2).setAttribute(
    'uv',
    new THREE.Float32BufferAttribute([r.w, -r.n, r.e, -r.n, r.w, -r.s, r.e, -r.s], 2),
  );
}

/** A walk's ribbon at height `y` (round joins as discs), UVs in world metres; a deck's boards run across it. */
function walkRibbon(w: IslaWalk, y: number): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (let i = 1; i < w.points.length; i++) {
    const [a, b] = [w.points[i - 1]!, w.points[i]!];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const yaw = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
    const g = new THREE.PlaneGeometry(len, w.width).rotateX(-Math.PI / 2);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    // Deck boards run across the walk (the texture's grain along u): u across, v along. Paving in world metres.
    for (let k = 0; k < uv.count; k++) uv.setXY(k, w.deck ? uv.getY(k) * w.width : uv.getX(k) * len, w.deck ? uv.getX(k) * len : uv.getY(k) * w.width);
    g.rotateY(yaw).translate((a[0] + b[0]) / 2, y, (a[1] + b[1]) / 2);
    out.push(g);
    if (!w.deck && i < w.points.length - 1) out.push(new THREE.CircleGeometry(w.width / 2, 12).rotateX(-Math.PI / 2).translate(b[0], y - 0.001, b[1]));
  }
  return out;
}

interface RingPart {
  mesh: THREE.InstancedMesh;
  src: THREE.Matrix4;
}
interface Ring {
  parts: RingPart[];
  reach: number;
}
/** One kind of tree drawn in distance rings: each place's matrix and bounds, and per ring the instanced parts. */
interface RingedKind {
  base: THREE.Matrix4[];
  at: THREE.Sphere[];
  rings: Ring[];
  /** Palms pick their rings as the street palms do (palmSets); others by reach. */
  palms: boolean;
}

export class IslaDressingView {
  readonly group = new THREE.Group();
  /** The small things, hidden past DETAIL_RANGE. */
  private readonly detail = new THREE.Group();
  /** Low: the beach's lounger tiles, each shown only near the camera. */
  private readonly tileEye = new THREE.Vector3();
  private readonly beachTiles: { mesh: THREE.Mesh; box: THREE.Box3; reach: number }[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly instances: THREE.Object3D[] = [];
  private readonly ringed: RingedKind[] = [];
  private readonly profile;
  private readonly reach;
  private built = false;
  private disposed = false;
  private plan: IslaDressing | null = null;
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private readonly lastView = new THREE.Matrix4();
  private readonly viewProj = new THREE.Matrix4();
  private readonly frustum = new THREE.Frustum();
  private readonly scratch = new THREE.Matrix4();
  private readonly sets = { near: [] as number[], far: [] as number[], distant: [] as number[] };
  private ringsDirty = true;
  /** 0 by day, 1 at full dark: the park lamps' glow. */
  private readonly night = uniform(0);
  /** Hidden whatever the distance (A/B measurements). */
  hidden = false;

  constructor(
    private readonly surfaces: IslaSurfaces,
    private readonly assets: AssetLibrary | null,
    private readonly tier: QualityTier,
    private readonly wakeDeck: () => Promise<void>,
    private readonly site: DressingSite = ISLA_SITE,
  ) {
    this.group.name = site.name;
    this.detail.name = `${site.name}:detail`;
    this.group.add(this.detail);
    this.group.visible = false;
    this.profile = PROFILES[tier];
    this.reach = REACH[tier];
  }

  /** Distance from the camera to the site (0 inside it): the town round its middle as before, other sites to their box. */
  private distance(eye: THREE.Vector3): number {
    const b = this.site.box;
    if (this.site.town) return Math.max(0, Math.hypot(eye.x - (b.west + b.east) / 2, eye.z - (b.north + b.south) / 2) - Math.max(b.east - b.west, b.south - b.north) / 2);
    return Math.hypot(Math.max(0, b.west - eye.x, eye.x - b.east), Math.max(0, b.north - eye.z, eye.z - b.south));
  }

  /** Builds everything now, wherever the camera is (tests and screenshots). */
  buildNow(): void {
    this.build();
  }

  private build(): void {
    if (this.built) return;
    this.built = true;
    const plan = (this.plan = this.site.plan());
    void this.wakeDeck();
    if (this.site.town) this.buildGround();
    this.buildSolids(plan);
    this.buildBeach(plan);
    void this.loadModels(plan).catch((e: unknown) => console.warn('isla dressing models failed to load', e));
  }

  // -------------------------------------------------------------------------------------------------------------
  // Ground: lots, paving, drives, walks and boardwalks

  private buildGround(): void {
    const S = this.surfaces;
    const b = new Buckets();
    const lines = new Buckets();
    const paint = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, metalness: 0, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    paint.name = 'isla-lines';
    for (const lot of ISLA_LOTS) {
      b.add(S.asphalt, flatRect(lot, 0.03));
      b.add(S.asphalt, flatRect(lot.apron, 0.031));
      for (const island of lot.islands) {
        // A raised planted island: a concrete kerb round soil.
        b.box(S.concrete, island.e - island.w, 0.15, island.s - island.n, (island.w + island.e) / 2, 0.075, (island.n + island.s) / 2);
        b.add(S.sand, flatRect({ w: island.w + 0.15, e: island.e - 0.15, n: island.n + 0.15, s: island.s - 0.15 }, 0.152), 0x6b5a45);
      }
      for (const row of lot.rows) {
        const list = stalls(row);
        // The stall dividers: a white line on each side of every stall, out from the row's line.
        for (let i = 0; i <= list.length; i++) {
          const t = (row.from + row.to) / 2 - (list.length * STALL.width) / 2 + i * STALL.width;
          const mid = row.at + (row.dir * (STALL.depth - 0.2)) / 2;
          const g = new THREE.PlaneGeometry(0.12, STALL.depth - 0.2).rotateX(-Math.PI / 2);
          if (row.axis === 'x') lines.add(paint, g.translate(t, 0.036, mid), 0xe8e6df);
          else lines.add(paint, g.rotateY(Math.PI / 2).translate(mid, 0.036, t), 0xe8e6df);
        }
        // Wheel stops at the head of each stall.
        for (const s of list) {
          const head = STALL.depth / 2 - 0.6;
          const [x, z] = row.axis === 'x' ? [s.x, s.z + row.dir * head] : [s.x + row.dir * head, s.z];
          b.box(S.concrete, row.axis === 'x' ? 1.7 : 0.18, 0.12, row.axis === 'x' ? 0.18 : 1.7, x, 0.09, z);
        }
      }
    }
    for (const r of ISLA_PAVING) b.add(S.sidewalk, flatRect(r, 0.026));
    for (const r of ISLA_DRIVES) b.add(S.concrete, flatRect(r, 0.027));
    for (const w of ISLA_WALKS) {
      if (w.deck) {
        // A boardwalk: boards on a low frame, its edge boards proud of the sand.
        for (const g of walkRibbon(w, 0.09)) b.add(S.deck, g, 0xb9a58c);
        for (let i = 1; i < w.points.length; i++) {
          const [p0, p1] = [w.points[i - 1]!, w.points[i]!];
          const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
          const yaw = Math.atan2(-(p1[1] - p0[1]), p1[0] - p0[0]);
          for (const side of [-1, 1]) {
            const [ox, oz] = [Math.sin(yaw) * side * (w.width / 2 - 0.05), Math.cos(yaw) * side * (w.width / 2 - 0.05)];
            b.box(S.deck, len, 0.14, 0.12, (p0[0] + p1[0]) / 2 + ox, 0.04, (p0[1] + p1[1]) / 2 + oz, yaw, 0x8f7c66);
          }
        }
      } else for (const g of walkRibbon(w, 0.029)) b.add(S.sidewalk, g);
    }
    // The playground's sand pad and its timber edging.
    const P = PLAYGROUND;
    b.add(S.sand, flatRect({ w: P.x - P.w / 2, e: P.x + P.w / 2, n: P.z - P.d / 2, s: P.z + P.d / 2 }, 0.035), 0xf3e7cf);
    for (const [w, d, x, z] of [[P.w + 0.3, 0.15, P.x, P.z - P.d / 2], [P.w + 0.3, 0.15, P.x, P.z + P.d / 2], [0.15, P.d, P.x - P.w / 2, P.z], [0.15, P.d, P.x + P.w / 2, P.z]] as const) {
      b.box(S.deck, w, 0.2, d, x, 0.08, z, 0, 0x8c7458);
    }
    b.build(this.group, 'isla-ground', false, this.geometries);
    lines.build(this.detail, 'isla-lines', false, this.geometries);
  }

  // -------------------------------------------------------------------------------------------------------------
  // Walls, towers, shelters, the playground, picnic tables

  private buildSolids(plan: IslaDressing): void {
    const S = this.surfaces;
    const shadows = this.profile.propShadows;
    const big = new Buckets();
    const small = new Buckets();
    const painted = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.55, metalness: 0 }));
    painted.name = 'isla-paint';
    const steel = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.4, metalness: 0.35 }));
    steel.name = 'isla-steel';
    const glass = this.own(new THREE.MeshStandardNodeMaterial({ color: 0x24343c, roughness: 0.15, metalness: 0.4 }));
    glass.name = 'isla-glass';

    // Garden walls (stucco, a concrete coping) and timber fences (boards on posts).
    for (const w of this.site.town ? ISLA_WALLS : []) {
      const len = Math.hypot(w.x1 - w.x0, w.z1 - w.z0);
      const yaw = -Math.atan2(w.z1 - w.z0, w.x1 - w.x0);
      const [cx, cz] = [(w.x0 + w.x1) / 2, (w.z0 + w.z1) / 2];
      if (w.fence) {
        big.box(S.deck, len, w.height - 0.1, 0.05, cx, (w.height - 0.1) / 2 + 0.05, cz, yaw, 0xc9b79d);
        for (let t = 0; t <= len + 0.01; t += 2.4) {
          const f = t / len;
          big.box(S.deck, 0.1, w.height, 0.1, w.x0 + (w.x1 - w.x0) * f, w.height / 2, w.z0 + (w.z1 - w.z0) * f, yaw, 0x9a8670);
        }
      } else {
        big.box(S.stucco, len + WALL_THICK, w.height - 0.06, WALL_THICK, cx, (w.height - 0.06) / 2, cz, yaw, 0xf1e6cf);
        big.box(S.concrete, len + WALL_THICK + 0.08, 0.06, WALL_THICK + 0.08, cx, w.height - 0.03, cz, yaw);
      }
    }

    // Lifeguard towers: a painted hut on stilts, a deck round it, a ramp down the back, a flag mast.
    for (const t of plan.towers) {
      const T = LIFEGUARD_TOWER;
      const at = (lx: number, ly: number, lz: number): [number, number, number] => [t.x + lx * Math.cos(t.yaw) + lz * Math.sin(t.yaw), ly, t.z - lx * Math.sin(t.yaw) + lz * Math.cos(t.yaw)];
      const box = (bk: Buckets, mat: THREE.Material, w: number, h: number, d: number, lx: number, ly: number, lz: number, colour: number, extraYaw = 0) => {
        const [x, y, z] = at(lx, ly, lz);
        bk.box(mat, w, h, d, x, y, z, t.yaw + extraYaw, colour);
      };
      const paint = TOWER_PAINT[t.colour % TOWER_PAINT.length]!;
      const p = T.posts / 2;
      for (const [lx, lz] of [[-p, -p], [p, -p], [-p, p], [p, p]] as const) box(big, painted, 0.18, T.floor, 0.18, lx, T.floor / 2, lz, 0xf4f1ea);
      // Cross braces under the deck.
      for (const lz of [-p, p]) box(big, painted, T.posts * 1.2, 0.08, 0.06, 0, T.floor * 0.5, lz, 0xf4f1ea);
      box(big, S.deck, T.hut + 1.2, 0.12, T.hut + 1.0, 0, T.floor, 0.2, 0xd9c7ab);
      // The hut: walls in its colour, a window band round the front and sides, a white roof.
      const h = T.hutHeight;
      box(big, painted, T.hut, h * 0.45, T.hut, 0, T.floor + h * 0.225 + 0.06, 0, paint);
      box(big, glass, T.hut - 0.1, h * 0.32, T.hut - 0.1, 0, T.floor + h * 0.61 + 0.06, 0, 0xffffff);
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) box(big, painted, 0.12, h * 0.32, 0.12, lx * (T.hut / 2 - 0.06), T.floor + h * 0.61 + 0.06, lz * (T.hut / 2 - 0.06), paint);
      box(big, painted, T.hut, h * 0.18, T.hut, 0, T.floor + h * 0.86 + 0.06, 0, paint);
      const roof = new THREE.ConeGeometry((T.hut / 2 + 0.45) * Math.SQRT2, 0.9, 4, 1).rotateY(Math.PI / 4);
      const [rx, ry, rz] = at(0, T.floor + h + 0.5, 0);
      big.add(painted, roof, 0xf7f4ee, rx, ry, rz, t.yaw);
      // The rail round the deck's front and sides.
      for (const [w, d, lx, lz] of [[T.hut + 1.2, 0.05, 0, 0.2 + (T.hut + 1.0) / 2], [0.05, T.hut + 1.0, -(T.hut + 1.2) / 2, 0.2], [0.05, T.hut + 1.0, (T.hut + 1.2) / 2, 0.2]] as const) {
        box(big, painted, w, 0.05, d, lx, T.floor + 1.0, lz, 0xf4f1ea);
      }
      // The ramp down the back to the sand.
      const ramp = 4.2;
      const pitch = Math.atan2(T.floor, ramp);
      const rampGeo = metreBox(1.0, 0.08, Math.hypot(ramp, T.floor)).rotateX(-pitch);
      const [qx, qy, qz] = at(0, T.floor / 2, -(T.hut + 1.0) / 2 + 0.2 - ramp / 2);
      big.add(S.deck, rampGeo, 0xcdb999, qx, qy, qz, t.yaw);
      // A mast with a flag.
      const [mx, , mz] = at(T.hut / 2 + 0.45, 0, 0.7);
      big.add(steel, metreCylinder(0.04, 0.04, 3.2, 8), 0xdcdcdc, mx, T.floor + 1.6, mz);
      const [fx, , fz] = at(T.hut / 2 + 0.45 + 0.45, 0, 0.7);
      big.box(painted, 0.9, 0.55, 0.02, fx, T.floor + 2.9, fz, t.yaw, 0xd93a2b);
    }

    // Park shelters: four timber posts, beams, a hipped metal roof.
    for (const s of this.site.town ? ISLA_SHELTERS : []) {
      const local = (lx: number, lz: number): [number, number] => [s.x + lx * Math.cos(s.yaw) + lz * Math.sin(s.yaw), s.z - lx * Math.sin(s.yaw) + lz * Math.cos(s.yaw)];
      for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const [x, z] = local(lx * (s.w / 2 - 0.4), lz * (s.d / 2 - 0.4));
        big.box(S.deck, 0.2, SHELTER_HEIGHT, 0.2, x, SHELTER_HEIGHT / 2, z, s.yaw, 0x8d6e52);
      }
      for (const lz of [-1, 1]) {
        const [x, z] = local(0, lz * (s.d / 2 - 0.4));
        big.box(S.deck, s.w - 0.4, 0.25, 0.15, x, SHELTER_HEIGHT - 0.12, z, s.yaw, 0x8d6e52);
      }
      const roof = new THREE.ConeGeometry(1, 1.3, 4, 1).rotateY(Math.PI / 4).scale(((s.w + 0.8) / 2) * Math.SQRT2, 1, ((s.d + 0.8) / 2) * Math.SQRT2);
      big.add(painted, roof, 0x3f6f62, s.x, SHELTER_HEIGHT + 0.65, s.z, s.yaw);
      big.add(painted, new THREE.ConeGeometry(1, 1.3, 4, 1, true).rotateY(Math.PI / 4).scale(((s.w + 0.6) / 2) * Math.SQRT2, 1, ((s.d + 0.6) / 2) * Math.SQRT2).rotateX(Math.PI).translate(0, -0.0, 0), 0xe8dfcf, s.x, SHELTER_HEIGHT + 0.6, s.z, s.yaw);
    }

    // Picnic tables: a top and two benches on A-frames, timber.
    for (const t of plan.tables) {
      const L = ISLA_PICNIC.length;
      const at = (lx: number, lz: number): [number, number] => [t.x + lx * Math.cos(t.yaw) + lz * Math.sin(t.yaw), t.z - lx * Math.sin(t.yaw) + lz * Math.cos(t.yaw)];
      const put = (w: number, h: number, d: number, lx: number, y: number, lz: number, c: number) => {
        const [x, z] = at(lx, lz);
        small.box(S.deck, w, h, d, x, y, z, t.yaw, c);
      };
      put(L, 0.05, 0.75, 0, ISLA_PICNIC.height, 0, 0xb59572);
      for (const lz of [-0.62, 0.62]) put(L, 0.045, 0.28, 0, 0.45, lz, 0xa88866);
      for (const lx of [-L / 2 + 0.25, L / 2 - 0.25]) {
        put(0.07, ISLA_PICNIC.height, 0.07, lx, ISLA_PICNIC.height / 2, 0, 0x8a6c4f);
        put(0.07, 0.07, 1.5, lx, 0.42, 0, 0x8a6c4f);
      }
    }

    // The playground: a slide tower (deck on posts, a roof, the slide), a swing frame, a climbing dome's frame.
    if (this.site.town) {
      const P = PLAYGROUND;
      const [tx, tz] = [P.x - 4, P.z - 1.5];
      for (const [dx, dz] of [[-0.9, -0.9], [0.9, -0.9], [-0.9, 0.9], [0.9, 0.9]] as const) big.add(steel, metreCylinder(0.06, 0.06, 2.8, 10), 0x2f7ab8, tx + dx, 1.4, tz + dz);
      big.box(S.deck, 2, 0.1, 2, tx, 1.5, tz, 0, 0xc2ab8a);
      big.add(painted, new THREE.ConeGeometry(1.6, 0.7, 4, 1).rotateY(Math.PI / 4), 0xe0452f, tx, 3.15, tz);
      // The slide: down toward +z from the deck's edge.
      const run = 3.2;
      const slope = Math.atan2(1.45, run);
      big.add(painted, metreBox(0.6, 0.05, Math.hypot(run, 1.45)).rotateX(slope), 0xf2c230, tx, 0.78, tz + 1 + run / 2);
      for (const side of [-1, 1]) big.add(painted, metreBox(0.05, 0.25, Math.hypot(run, 1.45)).rotateX(slope), 0xf2c230, tx + side * 0.32, 0.9, tz + 1 + run / 2);
      // A ladder up the back.
      for (const side of [-1, 1]) big.add(steel, metreCylinder(0.03, 0.03, 1.6, 8), 0x2f7ab8, tx + side * 0.3, 0.8, tz - 1.25);
      for (let r = 0.3; r < 1.5; r += 0.3) big.box(steel, 0.6, 0.04, 0.04, tx, r, tz - 1.25, 0, 0x2f7ab8);
      // The swing frame: two A-frames and the beam, two swings.
      const [sx, sz] = [P.x + 2.5, P.z - 2.5];
      for (const lx of [-2.2, 2.2]) for (const lz of [-0.9, 0.9]) {
        const leg = metreCylinder(0.05, 0.05, 2.55, 8).rotateX(-lz * 0.36);
        big.add(steel, leg, 0x2f7ab8, sx + lx, 1.2, sz + lz / 2);
      }
      big.add(steel, metreCylinder(0.06, 0.06, 4.5, 10).rotateZ(Math.PI / 2), 0x2f7ab8, sx, 2.4, sz);
      for (const lx of [-1, 1]) {
        for (const lz of [-0.22, 0.22]) big.add(steel, metreCylinder(0.01, 0.01, 1.85, 4), 0x999999, sx + lx, 1.45, sz + lz);
        big.box(painted, 0.45, 0.04, 0.2, sx + lx, 0.5, sz, Math.PI / 2, 0x222222);
      }
      // The climbing frame: a cube of bars.
      const [cx, cz] = [P.x + 3, P.z + 3];
      for (const dx of [-1.1, 0, 1.1]) for (const dz of [-1.1, 0, 1.1]) big.add(steel, metreCylinder(0.035, 0.035, 1.8, 6), 0x4caf50, cx + dx, 0.9, cz + dz);
      for (const y of [0.6, 1.2, 1.8]) for (const d of [-1.1, 0, 1.1]) {
        big.box(steel, 2.2, 0.05, 0.05, cx, y, cz + d, 0, 0x4caf50);
        big.box(steel, 0.05, 0.05, 2.2, cx + d, y, cz, 0, 0x4caf50);
      }
    }
    // The park's lamp posts: dark green posts, a lantern on top that glows after dark (no light of its own).
    const glow = this.own(new THREE.MeshStandardNodeMaterial({ color: 0xf3ead2, roughness: 0.3, metalness: 0 }));
    glow.name = 'isla-lamp-glass';
    glow.emissiveNode = vec3(1.0, 0.78, 0.48).mul(this.night.mul(2.2));
    for (const [x, z] of this.site.town ? ISLA_LAMPS : []) {
      big.add(steel, metreCylinder(0.07, 0.09, PARK_LAMP_HEIGHT - 0.5, 8), 0x2d3b33, x, (PARK_LAMP_HEIGHT - 0.5) / 2, z);
      big.add(steel, metreCylinder(0.16, 0.16, 0.25, 8), 0x2d3b33, x, 0.12, z);
      big.add(glow, metreCylinder(0.17, 0.12, 0.42, 8), 0xffffff, x, PARK_LAMP_HEIGHT - 0.3, z);
      big.add(steel, new THREE.ConeGeometry(0.26, 0.22, 8), 0x2d3b33, x, PARK_LAMP_HEIGHT + 0.0, z);
    }
    big.build(this.group, 'isla-solids', shadows, this.geometries);
    small.build(this.detail, 'isla-tables', shadows, this.geometries);
  }

  // -------------------------------------------------------------------------------------------------------------
  // The beach's umbrella sets

  private buildBeach(plan: IslaDressing): void {
    if (!plan.sunbeds.length) return;
    // In tiles along the beach, each drawn on Low only near the camera (LOW_BEACH_REACH): a beach a kilometre long of
    // loungers was some 240k triangles drawn from anywhere on the Strip.
    const tiles = new Map<string, IslaDressing['sunbeds'][number][]>();
    for (const b of plan.sunbeds) {
      // (One tile on the other tiers, which draw them all: no more draws there.)
      const key = this.tier === 'low' ? `${Math.floor(b.x / BEACH_TILE)},${Math.floor(b.z / BEACH_TILE)}` : 'all';
      let list = tiles.get(key);
      if (!list) tiles.set(key, (list = []));
      list.push(b);
    }
    const frameMat = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 }));
    frameMat.name = 'isla-sunbed-frames';
    const fabricMat = this.own(new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }));
    fabricMat.name = 'isla-sunbed-fabric';
    const unit = simpleLounger();
    const pole = new THREE.CylinderGeometry(0.025, 0.025, 2.4, 6, 1, true).translate(0, 1.2, 0);
    for (const beds of tiles.values()) this.buildBeachTile(beds, unit, pole, frameMat, fabricMat);
    pole.dispose();
    for (const g of [...unit.frame, ...unit.cushion, ...unit.piping]) g.dispose();
  }

  private buildBeachTile(
    beds: IslaDressing['sunbeds'], unit: ReturnType<typeof simpleLounger>, pole: THREE.BufferGeometry,
    frameMat: THREE.Material, fabricMat: THREE.Material,
  ): void {
    const frames: THREE.BufferGeometry[] = [];
    const fabric: THREE.BufferGeometry[] = [];
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    const colour = (g: THREE.BufferGeometry, c: THREE.Color) => {
      const h = g.index ? g.toNonIndexed() : g.clone();
      const n = h.getAttribute('position').count;
      const a = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) a.set([c.r, c.g, c.b], i * 3);
      h.setAttribute('color', new THREE.BufferAttribute(a, 3));
      h.deleteAttribute('uv');
      return h;
    };
    const frameColour = new THREE.Color(0xe6e2d8);
    const box = new THREE.Box3();
    for (const b of beds) {
      box.expandByPoint(new THREE.Vector3(b.x, 0, b.z));
      const tint = new THREE.Color(CANOPIES[b.colour % CANOPIES.length]!);
      const shade = canopy(tint);
      shade.applyMatrix4(m.makeRotationY(b.yaw).setPosition(b.x, 0, b.z));
      fabric.push(shade);
      frames.push(colour(pole, new THREE.Color(0xd9d4c7)).applyMatrix4(m.makeTranslation(b.x, 0, b.z)));
      for (const [dx, dz] of LOUNGER_OFFSETS) {
        const [c, s] = [Math.cos(b.yaw), Math.sin(b.yaw)];
        m.compose(new THREE.Vector3(b.x + dx * c + dz * s, 0, b.z - dx * s + dz * c), q.setFromAxisAngle(Y, b.yaw), one);
        for (const f of unit.frame) frames.push(colour(f, frameColour).applyMatrix4(m));
        for (const f of unit.cushion) fabric.push(colour(f, tint).applyMatrix4(m));
        for (const f of unit.piping) fabric.push(colour(f, new THREE.Color(0xefebe2)).applyMatrix4(m));
      }
    }
    for (const [parts, mat, name] of [[frames, frameMat, 'isla-sunbed-frames'], [fabric, fabricMat, 'isla-sunbed-fabric']] as const) {
      for (const g of parts) for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(k)) g.deleteAttribute(k);
      const merged = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)), false);
      for (const g of parts) g.dispose();
      if (!merged) continue;
      this.geometries.push(merged);
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = name;
      // The canopies' shade on the sand; the thin frames cast none worth their triangles.
      mesh.castShadow = this.profile.propShadows && name === 'isla-sunbed-fabric';
      mesh.receiveShadow = true;
      // The canopies show from across the water; the loungers' frames are small.
      (name === 'isla-sunbed-fabric' ? this.group : this.detail).add(mesh);
      if (this.tier === 'low') this.beachTiles.push({ mesh, box: box.clone(), reach: LOW_BEACH_REACH[name === 'isla-sunbed-fabric' ? 'fabric' : 'frames'] });
    }
  }

  // -------------------------------------------------------------------------------------------------------------
  // Models: palms, oaks, sea grape, dune grass, plants, benches and bins

  private async loadModels(plan: IslaDressing): Promise<void> {
    const a = this.assets;
    if (!a) return;
    const get = (id: string, lod = 0): Promise<GLTF | null> => (a.has(id) ? a.gltf(id, Math.min(lod, Math.max(0, a.lods(id) - 1))).catch(() => null) : Promise.resolve(null));
    const lodOf = this.tier === 'high' ? 0 : 1;
    const shadows = this.profile.propShadows;
    // Small things (plants, benches, bins): each drawn within the tier's reach of the camera.
    const smallKinds: [string, { x: number; z: number; yaw: number; scale?: number }[], { height?: number; length?: number }, boolean][] = [];
    const byKind = new Map<PlantKind, { x: number; z: number; yaw: number; scale: number }[]>();
    for (const p of plan.plants) {
      const list = byKind.get(p.kind) ?? [];
      list.push(p);
      byKind.set(p.kind, list);
    }
    for (const [kind, places] of byKind) smallKinds.push([PLANT_MODEL[kind][0], places, { height: PLANT_MODEL[kind][1] }, false]);
    smallKinds.push(['props/street/bench', plan.benches, { length: ISLA_BENCH.length }, shadows]);
    smallKinds.push(['props/street/bin', plan.bins, { height: 0.95 }, shadows]);
    const small = smallKinds.map(async ([id, places, fit, castShadow]) => {
      const model = await get(id, lodOf);
      if (!model || this.disposed || !places.length) return;
      const box = new THREE.Box3().setFromObject(model.scene);
      const size = box.getSize(new THREE.Vector3());
      const k = fit.height ? fit.height / size.y : fit.length! / Math.max(size.x, size.z);
      const centre = box.getCenter(new THREE.Vector3());
      const foot = new THREE.Matrix4().makeTranslation(-centre.x, -box.min.y, -centre.z);
      const base = places.map((p) => {
        const sc = k * (p.scale ?? 1);
        return new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), new THREE.Quaternion().setFromAxisAngle(Y, p.yaw), new THREE.Vector3(sc, sc, sc)).multiply(foot);
      });
      const r = Math.max(size.x, size.y, size.z) * k;
      const at = places.map((p) => new THREE.Sphere(new THREE.Vector3(p.x, (size.y * k * (p.scale ?? 1)) / 2, p.z), r * (p.scale ?? 1)));
      this.ringed.push({ base, at, rings: [{ parts: this.parts(model, places.length, castShadow, (m) => m), reach: this.reach.small }], palms: false });
    });

    // Trees in rings.
    const [palm, palmFar, palmDistant, oak, oakFar, scrub, grass] = await Promise.all([
      get(PALM_MODEL),
      get(PALM_FAR_MODEL),
      get(PALM_DISTANT_MODEL),
      get(OAK_MODEL),
      get(OAK_FAR_MODEL),
      get(SCRUB_MODEL),
      get('glades/sawgrass'),
    ]);
    await Promise.all(small);
    if (this.disposed) return;
    const q = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    if (palm) {
      const bounds = new THREE.Box3().setFromObject(palm.scene).getBoundingSphere(new THREE.Sphere());
      const base = plan.palms.map((p) => {
        axis.set(Math.cos(p.leanYaw), 0, -Math.sin(p.leanYaw));
        const turn = new THREE.Quaternion().setFromAxisAngle(axis, p.lean).multiply(q.setFromAxisAngle(Y, p.yaw));
        return new THREE.Matrix4().compose(new THREE.Vector3(p.x, 0, p.z), turn, new THREE.Vector3(p.scale, p.scale, p.scale));
      });
      const at = plan.palms.map((p) => new THREE.Sphere(new THREE.Vector3(p.x, bounds.center.y * p.scale, p.z), (bounds.radius + 2) * p.scale));
      const rings: Ring[] = [{ parts: this.parts(palm, plan.palms.length, shadows, (m) => m), reach: 0 }];
      if (palmFar) rings.push({ parts: this.parts(palmFar, plan.palms.length, false, (m) => m), reach: 0 });
      if (palmFar && palmDistant) rings.push({ parts: this.parts(palmDistant, plan.palms.length, false, (m) => m), reach: 0 });
      this.ringed.push({ base, at, rings, palms: true });
    }
    if (oak) {
      const mats = new Map<THREE.Material, THREE.Material>();
      const material = (far: boolean) => (src: THREE.Material) => {
        let m = mats.get(src);
        if (!m) {
          m = treeMaterial(src as THREE.MeshStandardMaterial, far);
          if (m !== src) this.materials.push(m);
          mats.set(src, m);
        }
        return m;
      };
      const base = plan.trees.map((t) => new THREE.Matrix4().compose(new THREE.Vector3(t.x, -0.1, t.z), new THREE.Quaternion().setFromAxisAngle(Y, t.yaw), new THREE.Vector3(t.scale, t.scale, t.scale)));
      const at = plan.trees.map((t) => new THREE.Sphere(new THREE.Vector3(t.x, 3.4 * t.scale, t.z), 5 * t.scale));
      const rings: Ring[] = [{ parts: this.parts(oak, plan.trees.length, this.tier !== 'low', material(false)), reach: this.reach.oak[0] }];
      if (oakFar) rings.push({ parts: this.parts(oakFar, plan.trees.length, false, material(true)), reach: this.reach.oak[1] });
      this.ringed.push({ base, at, rings, palms: false });
    }
    if (scrub) this.plantScrub(scrub, plan);
    if (grass) {
      const mat = this.own(grassMaterial(firstMap(grass)));
      const base = plan.grass.map((g) => new THREE.Matrix4().compose(new THREE.Vector3(g.x, 0, g.z), new THREE.Quaternion().setFromAxisAngle(Y, g.yaw), new THREE.Vector3(g.scale, g.scale * 0.8, g.scale)));
      const at = plan.grass.map((g) => new THREE.Sphere(new THREE.Vector3(g.x, 0.8 * g.scale, g.z), 1.4 * g.scale));
      this.ringed.push({
        base,
        at,
        rings: [
          { parts: this.parts(grass, plan.grass.length, false, () => mat, /tuft/), reach: this.reach.grass[0] },
          { parts: this.parts(grass, plan.grass.length, false, () => mat, /lite/), reach: this.reach.grass[1] },
        ],
        palms: false,
      });
    }
    this.ringsDirty = true;
  }

  /** The sea grape: one instanced draw per thicket card, tinted green to dry olive; all within the scrub's reach. */
  private plantScrub(gltf: GLTF, plan: IslaDressing): void {
    const kinds: THREE.Mesh[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) kinds.push(o as THREE.Mesh);
    });
    kinds.sort((p, q) => p.name.localeCompare(q.name));
    if (!kinds.length) return;
    const mat = this.own(scrubCardMaterial((kinds[0]!.material as THREE.MeshStandardMaterial).map, 'isla-sea-grape'));
    const colour = new THREE.Color();
    // Sea grape is a darker, glossier green than the keys' scrub.
    const green = SCRUB_GREEN.clone().multiply(new THREE.Color(0.92, 1.02, 0.9));
    const q = new THREE.Quaternion();
    kinds.forEach((src, k) => {
      const mine = plan.scrub.filter((p) => p.kind % kinds.length === k);
      if (!mine.length) return;
      const inst = new THREE.InstancedMesh(src.geometry, mat, mine.length);
      mine.forEach((p, i) => {
        inst.setMatrixAt(i, this.scratch.compose(new THREE.Vector3(p.x, -0.05, p.z), q.setFromAxisAngle(Y, p.yaw), new THREE.Vector3(p.scale, p.scale * 0.9, p.scale)).multiply(src.matrixWorld));
        inst.setColorAt(i, colour.copy(green).lerp(SCRUB_DRY, p.tint));
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.name = `isla-sea-grape-${k}`;
      inst.castShadow = this.profile.cardShadows;
      inst.receiveShadow = true;
      this.group.add(inst);
      this.instances.push(inst);
    });
  }

  /** A model's meshes as empty instanced meshes for a ring (count set each rebuild). */
  private parts(model: GLTF, capacity: number, shadows: boolean, material: (m: THREE.Material) => THREE.Material, only?: RegExp): RingPart[] {
    const out: RingPart[] = [];
    model.scene.updateMatrixWorld(true);
    model.scene.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh || (only && !only.test(src.name))) return;
      const inst = new THREE.InstancedMesh(src.geometry, material(src.material as THREE.Material), Math.max(1, capacity));
      inst.name = `isla-${src.name}`;
      inst.count = 0;
      inst.frustumCulled = false;
      inst.castShadow = shadows;
      inst.receiveShadow = true;
      this.group.add(inst);
      this.instances.push(inst);
      out.push({ mesh: inst, src: src.matrixWorld.clone() });
    });
    return out;
  }

  private own<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  /** 0 by day, 1 at full dark. */
  setNight(night: number): void {
    this.night.value = night;
  }

  /** Once a frame. */
  update(camera: THREE.Camera): void {
    const eye = camera.getWorldPosition(new THREE.Vector3());
    const d = this.distance(eye);
    if (!this.built && d < BUILD_RANGE) this.build();
    this.group.visible = this.built && d < SHOW_RANGE && !this.hidden;
    this.detail.visible = d < DETAIL_RANGE;
    for (const t of this.beachTiles) t.mesh.visible = t.box.distanceToPoint(this.tileEye.set(eye.x, 0, eye.z)) < t.reach;
    if (!this.group.visible || !this.ringed.length) return;
    camera.updateMatrixWorld();
    const view = this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    if (!this.ringsDirty && this.lastEye.distanceToSquared(eye) < 4 && this.lastView.equals(view)) return;
    this.ringsDirty = false;
    this.lastEye.copy(eye);
    this.lastView.copy(view);
    this.frustum.setFromProjectionMatrix(view, camera.coordinateSystem);
    for (const k of this.ringed) {
      const lists: number[][] = k.rings.map(() => []);
      if (k.palms) {
        // (Low: 350 m. Looking down the Strip's avenue at 500 m both sides' palms came to some 300k triangles.)
        const range = this.tier === 'low' ? 350 : Infinity;
        const sets = palmSets(k.at, eye, range, Math.min(this.profile.palmNear, this.reach.palmNear), k.rings.length > 1, (s) => this.frustum.intersectsSphere(s), this.sets, k.rings.length > 2 ? Math.min(this.profile.palmDistant, this.reach.palmDistant) : Infinity);
        lists[0] = sets.near.slice();
        if (lists[1]) lists[1] = sets.far.slice();
        if (lists[2]) lists[2] = sets.distant.slice();
      } else {
        const last = k.rings[k.rings.length - 1]!.reach;
        for (let i = 0; i < k.at.length; i++) {
          const s = k.at[i]!;
          const dist = Math.hypot(s.center.x - eye.x, s.center.z - eye.z);
          if (dist > last || !this.frustum.intersectsSphere(s)) continue;
          let r = 0;
          while (r < k.rings.length - 1 && dist > k.rings[r]!.reach) r++;
          lists[r]!.push(i);
        }
      }
      k.rings.forEach((ring, r) => {
        const list = lists[r]!;
        for (const part of ring.parts) {
          list.forEach((i, n) => part.mesh.setMatrixAt(n, this.scratch.copy(k.base[i]!).multiply(part.src)));
          part.mesh.count = list.length;
          part.mesh.instanceMatrix.needsUpdate = true;
        }
      });
    }
  }

  /** Triangles each visible mesh draws (instanced: times its count), and how many meshes draw (tests, perf). */
  stats(): { triangles: Record<string, number>; total: number; meshes: number } {
    const triangles: Record<string, number> = {};
    let total = 0;
    let meshes = 0;
    this.group.traverseVisible((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const g = m.geometry;
      const per = (g.index ? g.index.count : g.getAttribute('position').count) / 3;
      const n = (m as THREE.InstancedMesh).isInstancedMesh ? (m as THREE.InstancedMesh).count : 1;
      if (!n) return;
      meshes++;
      triangles[m.name] = (triangles[m.name] ?? 0) + per * n;
      total += per * n;
    });
    return { triangles, total, meshes };
  }

  dispose(): void {
    this.disposed = true;
    for (const o of this.instances) {
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      else disposeInstances(o);
    }
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}

/**
 * A light lounger (head at -x), about a sixth of the Harbor Key beach's triangles: there are a hundred and seventy of
 * these round the island. Two rails and four legs, a seat cushion and a raised back.
 */
function simpleLounger(): { frame: THREE.BufferGeometry[]; cushion: THREE.BufferGeometry[]; piping: THREE.BufferGeometry[] } {
  const L = LOUNGER.length;
  const W = LOUNGER.width;
  const seat = LOUNGER.height - 0.09;
  const box = (w: number, h: number, d: number, x: number, y: number, z: number) => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
  const back = 0.7;
  const tilt = (g: THREE.BufferGeometry) => g.translate(-back / 2, 0, 0).rotateZ(BACK_TILT).translate(-L / 2 + back, seat + 0.05, 0);
  const frame = [
    box(L - back, 0.07, 0.035, back / 2, seat - 0.01, -W / 2 + 0.03),
    box(L - back, 0.07, 0.035, back / 2, seat - 0.01, W / 2 - 0.03),
    ...[-1, 1].flatMap((sz) => [box(0.035, seat, 0.035, L / 2 - 0.1, seat / 2, sz * (W / 2 - 0.03)), box(0.035, seat, 0.035, -L / 2 + back, seat / 2, sz * (W / 2 - 0.03))]),
    ...[-1, 1].map((sz) => tilt(box(back, 0.05, 0.035, 0, -0.03, sz * (W / 2 - 0.03)))),
  ];
  const cushion = [box(L - back - 0.05, 0.09, W - 0.04, back / 2 + 0.02, seat + 0.07, 0), tilt(box(back, 0.09, W - 0.04, 0, 0.02, 0))];
  return { frame, cushion, piping: [] };
}

/** A model's first colour map. */
function firstMap(gltf: GLTF): THREE.Texture | null {
  let map: THREE.Texture | null = null;
  gltf.scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
    if (!map && m?.map) map = m.map;
  });
  return map;
}
