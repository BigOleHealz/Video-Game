import * as THREE from 'three/webgpu';
import { abs, float, hash, instanceIndex, mix, normalViewGeometry, positionLocal, positionViewDirection, smoothstep, texture, time, uv, vec3 } from 'three/tsl';
import { GLADE_DOMES, GLADE_HAMMOCK_LANDS, GLADE_MOUND_LAND, gladesBedY, gladeZoneAt, GladeZone, isleField, isleFieldAt, nearCamp, nearGladeWorks, WATER_LEVEL, type Land } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import { barkMaterial, crownMaterial, massNormal, MANGROVE_CROWN_MODEL, MANGROVE_MODEL } from './mangrove-key-view';
import { PALM_FAR_MODEL, PALM_MODEL } from './props';
import type { ShellReach } from './glades-view';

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

/** Ring reaches per tier (m): sawgrass full and light, trees full, lighter and cards. */
export const GLADE_REACH = {
  low: { grass: [8, 26], mangrove: [0, 12, 150], cypress: [30, 220], oak: [24, 160], palm: [30, 160] },
  medium: { grass: [14, 40], mangrove: [12, 30, 230], cypress: [55, 320], oak: [45, 240], palm: [55, 240] },
  high: { grass: [20, 58], mangrove: [24, 60, 320], cypress: [90, 450], oak: [80, 340], palm: [90, 340] },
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
      spacing: 7,
      rings: [
        { model: OAK_MODEL, lod: 0, reach: reach.oak[0], shadows: tier !== 'low' },
        { model: OAK_FAR_MODEL, lod: 0, reach: reach.oak[1], shadows: false },
      ],
      radius: 6,
      middle: 6,
      plant: (x, z, r) => {
        const h = hammockAt(x, z);
        if (!h || r() < 0.2) return null;
        // The mound's top is the station's mown clearing: hardwoods round its slopes, a rare one up top.
        if (h.land === GLADE_MOUND_LAND && h.h > 3.0 && r() < 0.9) return null;
        return { y: h.h - 0.15, scale: 1.25 + 0.5 * r() };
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
export function grassMaterial(map: THREE.Texture | null): THREE.MeshLambertNodeMaterial {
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
  m.positionNode = positionLocal.add(vec3(time.mul(1.3).add(phase).sin().mul(bend), 0, time.mul(1.1).add(phase.mul(1.7)).cos().mul(bend.mul(0.6))));
  m.name = 'glade-sawgrass';
  return m;
}

/** A tree's material from its model: leaves and moss cut out and lit as a mass, bark as it comes. */
export function treeMaterial(src: THREE.MeshStandardMaterial, far: boolean): THREE.Material {
  const cut = src.alphaTest > 0 || src.transparent || far;
  if (!cut) return src;
  const m = new THREE.MeshStandardNodeMaterial({ map: src.map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.85, metalness: 0 });
  if (src.map) {
    m.colorNode = texture(src.map, uv()).rgb;
    const facing = abs(normalViewGeometry.dot(positionViewDirection));
    m.opacityNode = texture(src.map, uv()).a.mul(far ? smoothstep(0.06, 0.28, facing) : float(1));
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
  ) {
    this.group.name = 'glades-flora';
    this.kinds = kinds(tier).map((kind, index) => ({ kind, index, rings: kind.rings.map((ring) => ({ ring, parts: [], list: [] })), ready: false }));
    this.maxReach = Math.max(...this.kinds.map((k) => k.kind.rings[k.kind.rings.length - 1]!.reach));
  }

  /**
   * Starts loading the plants' models (about 2 MB: sawgrass, cypress, oak, the red mangrove) once the camera comes within
   * LOAD_LEAD of the furthest ring round the island. They were loaded at start, which put them in every player's first
   * download (the 15 MB budget) though the island is over a kilometre from the city.
   */
  private loadNear(eye: THREE.Vector3): void {
    if (this.loading) return;
    const dx = Math.max(BOX.west - eye.x, 0, eye.x - BOX.east);
    const dz = Math.max(BOX.north - eye.z, 0, eye.z - BOX.south);
    if (Math.hypot(dx, dz) > this.maxReach + LOAD_LEAD) return;
    this.loading = true;
    for (const k of this.kinds) void this.load(k);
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
        if (k.kind.name === 'sawgrass') mat = grass ??= this.own(grassMaterial(srcMat.map));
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
            made = treeMaterial(srcMat, far);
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
            const d = Math.hypot(planted[p]! - eye.x, planted[p + 2]! - eye.z);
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
  return { grass: r.grass[1] * 0.9, mangrove: r.mangrove[2] * 0.92, cypress: r.cypress[1] * 0.92, hammock: Math.min(r.oak[1], r.palm[1]) * 0.92 };
}
