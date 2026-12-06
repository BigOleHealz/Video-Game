import * as THREE from 'three/webgpu';
import { abs, cameraViewMatrix, float, normalViewGeometry, positionViewDirection, smoothstep, texture, uv, vec3, vec4 } from 'three/tsl';
import { bankNoise, batteryStand, cayInland, cayNaturalHeight, createRng, hammockTrees, isleFieldAt, nearSunbreak, sunbreakOpenAt, WATER_LEVEL, type CayDef, type IsleField } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import { OAK_FAR_MODEL, OAK_MODEL, treeMaterial } from './glades-flora';
import { palmSets, PALM_DISTANT_MODEL, PALM_FAR_MODEL, PALM_MODEL } from './props';
import { PROFILES, type QualityTier } from './quality';

/**
 * What grows on the tropical keys (shared world/cays.ts): thickets of low salt-tolerant scrub over the interiors, with
 * clearings, kept off the trails and the landings; coconut palms along the beaches and sandy back-shores, leaning out
 * over the water as real ones do. Purely visual: nothing here collides (walkers brush through scrub). Mangrove Key's red
 * mangroves are its own (mangrove-key-view.ts, placed by shared world/mangrove-key.ts, with trunk colliders).
 *
 * The scrub is the scrub-cards model (tools/assets/src/make-cay-scrub.ts: four thickets baked onto three cards each),
 * the palms are the street palm and its two lighter versions (props.ts).
 */

/** Where one thicket stands: `kind` picks one of the four, `tint` 0 green to 1 dry and straw-coloured. */
export interface ScrubPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
  kind: number;
  tint: number;
}
/** A coconut palm: leaning `lean` radians toward `leanYaw` (out to sea). */
export interface PalmPlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  lean: number;
  leanYaw: number;
  scale: number;
}
export interface FloraPlan {
  scrub: ScrubPlace[];
  palms: PalmPlace[];
}

/** The ground cover the flora reads (cays-view.ts coverAt): shares summing to 1. */
export type CoverFn = (x: number, z: number, h: number, inland: number) => { sand: number; scrub: number; rock: number; mud: number };

/** Metres kept clear each side of a trail's centre line, round a landing's root, and round a lookout or pool. */
const TRAIL_CLEAR = 3;
const LANDING_CLEAR = 14;
const SIGHT_CLEAR = 7;
/** Offsets checked round a plant for a cave's opening: kept this far off its edge. */
const CAVE_CLEAR: readonly [number, number][] = [[0, 0], [2.6, 0], [-2.6, 0], [0, 2.6], [0, -2.6], [1.9, 1.9], [-1.9, 1.9], [1.9, -1.9], [-1.9, -1.9]];

function polylineDistance(points: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!;
    const [bx, bz] = points[i]!;
    const [ex, ez] = [bx - ax, bz - az];
    const len2 = ex * ex + ez * ez;
    const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + ex * t), z - (az + ez * t)));
  }
  return best;
}

/** How many palms each key carries, roughly: Palm Cay its name's worth, the others a few. */
const PALM_SHARE: Record<string, { beach: number; inland: number; maxLean: number }> = {
  'palm-cay': { beach: 0.5, inland: 0.035, maxLean: 0.38 },
  'mangrove-key': { beach: 0.22, inland: 0.01, maxLean: 0.3 },
  'turtle-rocks': { beach: 0.7, inland: 0.03, maxLean: 0.5 },
};

/**
 * Plans a key's flora: deterministic (seeded by the key), from its heightfield and ground cover. `thin` (Low) spaces the
 * scrub further apart, each thicket a little bigger.
 */
export function floraPlan(c: CayDef, f: IsleField, cover: CoverFn, thin = false): FloraPlan {
  const steps = floraBuild(c, f, cover, thin);
  let r = steps.next();
  while (!r.done) r = steps.next();
  return r.value;
}

/** floraPlan a slice at a time: it yields every few columns of the scan, so a key can be planted over several frames. */
export function* floraBuild(c: CayDef, f: IsleField, cover: CoverFn, thin = false): Generator<void, FloraPlan> {
  const rng = createRng(c.seed ^ 0x5eed);
  const [x0, z0] = [f.cx - f.sizeX / 2, f.cz - f.sizeZ / 2];
  const clearOf = (x: number, z: number, trail: number): boolean => {
    if (Math.hypot(x - c.landing.x, z - c.landing.z) < LANDING_CLEAR) return false;
    for (const t of c.trails) if (polylineDistance(t.points, x, z) < trail) return false;
    for (const s of c.sights) if (!s.sea && Math.hypot(x - s.x, z - s.z) < SIGHT_CLEAR) return false;
    for (const p of c.pools) if (Math.hypot(x - p.x, z - p.z) < p.r * 2.6) return false;
    // Nothing grows on Turtle Rocks' battery or the earth bank round it (turtle-battery.ts): it would stand buried in it.
    if (c.id === 'turtle-rocks' && batteryStand(x, z) !== undefined) return false;
    // Nothing grows in a cave's open cuts or on the rock rim round them (the Sunbreak Caves).
    if (c.carve && nearSunbreak(x, z, 3)) {
      for (const [dx, dz] of CAVE_CLEAR) if (sunbreakOpenAt(x + dx, z + dz, (px, pz) => cayNaturalHeight(c, px, pz))) return false;
    }
    return true;
  };
  // The direction out to sea from a point: down the coast distance.
  const seaward = (x: number, z: number): number => {
    const gx = cayInland(c, x + 2, z) - cayInland(c, x - 2, z);
    const gz = cayInland(c, x, z + 2) - cayInland(c, x, z - 2);
    return Math.atan2(-gx, -gz);
  };

  const scrub: ScrubPlace[] = [];
  const step = thin ? 3.6 : 2.5;
  for (let x = x0; x < x0 + f.sizeX; x += step) {
    for (let z = z0; z < z0 + f.sizeZ; z += step) {
      const [px, pz] = [x + (rng.next() - 0.5) * step * 0.9, z + (rng.next() - 0.5) * step * 0.9];
      const h = isleFieldAt(f, px, pz);
      if (h === undefined || h < WATER_LEVEL + 0.6) continue;
      const inland = cayInland(c, px, pz);
      if (inland < 2.5) continue;
      const cv = cover(px, pz, h, inland);
      // Thickets where the cover is scrub, thinning out into the sand and the rock, with open glades among them.
      const glade = bankNoise(px / 38, pz / 38, c.seed + 5) * 0.7 + bankNoise(px / 13, pz / 13, c.seed + 6) * 0.3;
      const chance = Math.min(1, Math.max(0, (cv.scrub - 0.3) * 2)) * (glade < -0.35 ? 0.1 : glade < -0.15 ? 0.5 : 0.97);
      if (rng.next() > chance) continue;
      if (!clearOf(px, pz, TRAIL_CLEAR)) continue;
      // Lower and smaller toward the windward shore and on the rock; bigger in the hollows.
      const shelter = Math.min(1, inland / 25);
      const s = (0.42 + 0.28 * shelter + rng.next() * 0.24) * (thin ? 1.15 : 1);
      scrub.push({
        x: px, y: h - 0.05, z: pz, yaw: rng.next() * Math.PI * 2, scale: s, kind: rng.int(0, 4),
        tint: Math.min(1, Math.max(0, 0.45 + bankNoise(px / 60, pz / 60, c.seed + 7) * 0.6 + (1 - shelter) * 0.25 + (rng.next() - 0.5) * 0.3)),
      });
    }
    yield;
  }

  const palms: PalmPlace[] = [];
  // A key whose palms are placed by hand (CayDef `palms`, where the physics stands their trunks) gets just those.
  for (const p of c.palms ?? []) palms.push({ ...p, y: (isleFieldAt(f, p.x, p.z) ?? 0) - 0.1 });
  const share = PALM_SHARE[c.id] ?? { beach: 0.2, inland: 0.01, maxLean: 0.3 };
  for (let x = x0; !c.palms && x < x0 + f.sizeX; x += 6.5) {
    for (let z = z0; z < z0 + f.sizeZ; z += 6.5) {
      const [px, pz] = [x + (rng.next() - 0.5) * 6, z + (rng.next() - 0.5) * 6];
      const h = isleFieldAt(f, px, pz);
      if (h === undefined || h < WATER_LEVEL + 0.9) continue;
      const inland = cayInland(c, px, pz);
      if (inland < 3) continue;
      const cv = cover(px, pz, h, inland);
      // Coconuts crowd the back of the beaches (they seeded from the sea), and stand singly further in.
      const beachy = cv.sand > 0.25 && inland < 30;
      const groves = bankNoise(px / 45, pz / 45, c.seed + 9);
      const chance = beachy ? share.beach * (groves > -0.2 ? 1 : 0.3) : share.inland * (groves > 0.25 ? 3 : 1);
      if (rng.next() > chance) continue;
      if (!clearOf(px, pz, 3.2)) continue;
      if (palms.some((p) => Math.hypot(p.x - px, p.z - pz) < 4.5)) continue;
      const near = 1 - Math.min(1, inland / 30);
      palms.push({
        x: px, y: h - 0.1, z: pz, yaw: rng.next() * Math.PI * 2, scale: 0.8 + rng.next() * 0.45,
        lean: (0.04 + near * share.maxLean) * (0.6 + rng.next() * 0.5), leanYaw: seaward(px, pz) + (rng.next() - 0.5) * 0.7,
      });
    }
    if (x % 26 < 6.5) yield;
  }

  return { scrub, palms };
}


/**
 * The scrub cards' material: alpha-tested over the atlas (the loader's MASK material didn't cut the cards' clear parts),
 * each card fading as it turns edge-on and lit as one mass. Shared with Isla Larga's sea grape (isla-dressing-view.ts).
 */
export function scrubCardMaterial(map: THREE.Texture | null, name: string, near = false): THREE.MeshStandardNodeMaterial {
  // The near cards (scrub-near) are single sprigs whose thin leaves sit at the cutoff's edge: a lower cutoff and a
  // narrower edge-on fade (each stem is a star of four cards, so one always faces the camera) keep the bush full.
  const m = new THREE.MeshStandardNodeMaterial({ map, alphaTest: near ? 0.32 : 0.5, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
  m.name = name;
  if (map) {
    // A card fades out (its leaves thinning under the alpha test) as it turns edge-on to the camera: the uprights
    // from above, the flat top card from the side, so no card's straight edge shows.
    const facing = abs(normalViewGeometry.dot(positionViewDirection));
    m.opacityNode = texture(map, uv()).a.mul(near ? smoothstep(0.05, 0.3, facing) : smoothstep(0.12, 0.45, facing));
    // The shadow pass cuts the leaves by the atlas's own alpha (not the view fade, which follows the light's camera),
    // so each card casts its leaves' shadow and never its whole square.
    m.maskShadowNode = texture(map, uv()).a.greaterThan(0.5);
  }
  // Lit as one mass from above and toward the viewer (the bake has the shade inside and under the bush): a card's
  // own normal swung its leaves from sunlit to sky-blue shadow as it turned, and straight up they caught the sky's
  // glancing reflection and went grey.
  m.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.mul(0.65).add(positionViewDirection.mul(0.75)).normalize();
  return m;
}

export const SCRUB_MODEL = 'cays/scrub-cards';
/** The same thickets for close up: a pair of crossed cards per stem (tools/assets/src/make-cay-scrub.ts). */
const SCRUB_NEAR_MODEL = 'cays/scrub-near';
/** Within this many metres of the camera a thicket draws as its near model, past it as its three cards (by tier). */
const SCRUB_NEAR: Record<QualityTier, number> = { low: 12, medium: 24, high: 34 };

/** One thicket kind of one key: each bush's pose (before the model's own transform), drawn as cards or near model. */
interface ScrubKind {
  base: THREE.Matrix4[];
  /** Each bush's x, z. */
  at: Float32Array;
  colour: THREE.Color[];
  far: PalmPart;
  near: PalmPart | null;
}
/** Tints over the baked thickets: fresh green, and dry olive and straw. */
export const SCRUB_GREEN = new THREE.Color(1.12, 1.16, 0.86);
export const SCRUB_DRY = new THREE.Color(1.3, 1.12, 0.76);

interface PalmPart {
  mesh: THREE.InstancedMesh;
  src: THREE.Matrix4;
}
interface KeyFlora {
  group: THREE.Group;
  palmAt: THREE.Sphere[];
  palmBase: THREE.Matrix4[];
  near: PalmPart[];
  far: PalmPart[];
  distant: PalmPart[];
  lastEye: THREE.Vector3;
  /** The hammock's trees (Palm Cay): the full tree near, its crossed cards further off. */
  trees: { at: THREE.Sphere[]; base: THREE.Matrix4[]; near: PalmPart[]; far: PalmPart[]; lastEye: THREE.Vector3 };
  /** The thickets, by kind, and where the camera was when they were last split into near and far. */
  scrub: { kinds: ScrubKind[]; lastEye: THREE.Vector3 };
}

/** The hammock trees' full tree out to the first distance (m), their cards out to the second, by tier. */
const TREE_REACH: Record<QualityTier, [number, number]> = { low: [22, 160], medium: [50, 260], high: [85, 340] };

/**
 * The keys' flora drawn: per key, one instanced draw per thicket kind, and the
 * palms split by distance into the full, lighter and lightest palm as the street palms are. Built when a key's ground
 * is (CaysView), its models fetched then.
 */
export class CayFlora {
  private readonly keys: KeyFlora[] = [];
  private readonly mine: { dispose(): void }[] = [];
  private models: Promise<{ scrub: GLTF | null; palm: GLTF | null; far: GLTF | null; distant: GLTF | null }> | null = null;
  private disposed = false;
  private scrubMat: THREE.MeshStandardNodeMaterial | null = null;
  private blobMat: THREE.MeshBasicNodeMaterial | null = null;
  private blobGeo: THREE.BufferGeometry | null = null;
  private readonly profile;
  private readonly sets = { near: [] as number[], far: [] as number[], distant: [] as number[] };
  private readonly scratch = new THREE.Matrix4();
  /** Instances made (tests and the debug readout). */
  readonly counts = { scrub: 0, palms: 0 };

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: QualityTier,
  ) {
    this.profile = PROFILES[tier];
  }

  private load() {
    const a = this.assets;
    const get = (id: string) => (a && a.has(id) ? a.gltf(id).catch(() => null) : Promise.resolve(null));
    this.models ??= Promise.all([get(SCRUB_MODEL), get(PALM_MODEL), get(PALM_FAR_MODEL), Number.isFinite(this.profile.palmDistant) ? get(PALM_DISTANT_MODEL) : Promise.resolve(null)]).then(
      ([scrub, palm, far, distant]) => ({ scrub, palm, far, distant }),
    );
    return this.models;
  }

  /** Plants a key into `group` (its near group, shown and hidden with its ground). */
  add(c: CayDef, plan: FloraPlan, group: THREE.Group): void {
    const flora: KeyFlora = { group, palmAt: [], palmBase: [], near: [], far: [], distant: [], lastEye: new THREE.Vector3(Infinity, 0, 0), trees: { at: [], base: [], near: [], far: [], lastEye: new THREE.Vector3(Infinity, 0, 0) }, scrub: { kinds: [], lastEye: new THREE.Vector3(Infinity, 0, 0) } };
    this.keys.push(flora);
    this.counts.scrub += plan.scrub.length;
    this.counts.palms += plan.palms.length;
    void this.load().then((m) => {
      if (this.disposed) return;
      if (m.scrub) {
        this.plantScrub(c, plan, m.scrub, group, flora);
        void this.loadScrubNear().then((near) => {
          if (!this.disposed && near) this.plantScrubNear(c, near, flora);
        });
      }
      if (m.palm) this.plantPalms(flora, plan.palms, m);
    });
    const trees = hammockTrees(c);
    if (trees.length) {
      void this.loadTrees().then((m) => {
        if (!this.disposed && m.near) this.plantTrees(flora, trees, m.near, m.far);
      });
    }
  }

  private scrubNear: Promise<GLTF | null> | null = null;
  private scrubNearMat: THREE.MeshStandardNodeMaterial | null = null;
  private loadScrubNear() {
    const a = this.assets;
    this.scrubNear ??= a && a.has(SCRUB_NEAR_MODEL) ? a.gltf(SCRUB_NEAR_MODEL).catch(() => null) : Promise.resolve(null);
    return this.scrubNear;
  }

  /** The near thickets: an instanced mesh per kind beside the cards', filled by update() with the bushes in reach. */
  private plantScrubNear(c: CayDef, gltf: GLTF, flora: KeyFlora): void {
    const kinds: THREE.Mesh[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) kinds.push(o as THREE.Mesh);
    });
    kinds.sort((a, b) => a.name.localeCompare(b.name));
    if (!kinds.length) return;
    this.scrubNearMat ??= this.own(scrubCardMaterial((kinds[0]!.material as THREE.MeshStandardMaterial).map, 'cay-scrub-near', true));
    flora.scrub.kinds.forEach((kind, k) => {
      const src = kinds[k];
      if (!src) return;
      const inst = new THREE.InstancedMesh(src.geometry, this.scrubNearMat!, kind.base.length);
      inst.count = 0;
      inst.name = `cay-${c.id}-scrub-near-${k}`;
      inst.castShadow = false;
      inst.receiveShadow = true;
      inst.frustumCulled = false;
      kind.far.mesh.parent?.add(inst);
      this.mine.push(inst);
      kind.near = { mesh: inst, src: src.matrixWorld.clone() };
    });
    flora.scrub.lastEye.set(Infinity, 0, 0);
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.mine.push(d);
    return d;
  }

  /** Splits a key's thickets into the near model's (within SCRUB_NEAR of the camera) and the cards' (the rest). */
  private splitScrub(k: KeyFlora, eye: THREE.Vector3): void {
    const reach2 = SCRUB_NEAR[this.tier] ** 2;
    for (const kind of k.scrub.kinds) {
      if (!kind.near) continue;
      let [nf, nn] = [0, 0];
      for (let i = 0; i < kind.base.length; i++) {
        const dx = kind.at[i * 2]! - eye.x;
        const dz = kind.at[i * 2 + 1]! - eye.z;
        const part: PalmPart = dx * dx + dz * dz < reach2 ? kind.near : kind.far;
        const n = part === kind.near ? nn++ : nf++;
        part.mesh.setMatrixAt(n, this.scratch.copy(kind.base[i]!).multiply(part.src));
        part.mesh.setColorAt(n, kind.colour[i]!);
      }
      for (const [part, n] of [[kind.far, nf], [kind.near, nn]] as const) {
        part.mesh.count = n;
        part.mesh.instanceMatrix.needsUpdate = true;
        if (part.mesh.instanceColor) part.mesh.instanceColor.needsUpdate = true;
      }
    }
  }

  private treeModels: Promise<{ near: GLTF | null; far: GLTF | null }> | null = null;
  private loadTrees() {
    const a = this.assets;
    const get = (id: string) => (a && a.has(id) ? a.gltf(id, Math.min(this.tier === 'high' ? 0 : 1, Math.max(0, a.lods(id) - 1))).catch(() => null) : Promise.resolve(null));
    this.treeModels ??= Promise.all([get(OAK_MODEL), get(OAK_FAR_MODEL)]).then(([near, far]) => ({ near, far }));
    return this.treeModels;
  }

  /**
   * The hammock (shared world/palm-cay-hammock.ts): Sawgrass Island's hammock oak, scaled to each tree's height and
   * turned about its trunk, its leaves cut out and lit as one mass as on Sawgrass; the full tree near, its baked cards
   * past TREE_REACH[0].
   */
  private plantTrees(flora: KeyFlora, trees: readonly { x: number; y: number; z: number; yaw: number; height: number }[], near: GLTF, far: GLTF | null): void {
    const box = new THREE.Box3().setFromObject(near.scene);
    const native = Math.max(0.1, box.max.y - box.min.y);
    const radius = Math.max(box.max.x - box.min.x, box.max.z - box.min.z) / 2;
    const t = flora.trees;
    const q = new THREE.Quaternion();
    t.base = trees.map((p) => {
      const s = p.height / native;
      return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y - 0.15, p.z), q.setFromAxisAngle(UP, p.yaw), new THREE.Vector3(s, s, s));
    });
    t.at = trees.map((p) => new THREE.Sphere(new THREE.Vector3(p.x, p.y + p.height / 2, p.z), Math.max(p.height / 2, (radius * p.height) / native)));
    const mats = new Map<THREE.Material, THREE.Material>();
    const parts = (model: GLTF | null, into: PalmPart[], isFar: boolean, shadows: boolean): void => {
      if (!model) return;
      model.scene.updateMatrixWorld(true);
      model.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const srcMat = src.material as THREE.MeshStandardMaterial;
        let mat = mats.get(srcMat);
        if (!mat) {
          mat = treeMaterial(srcMat, isFar);
          if (mat !== srcMat) {
            this.mine.push(mat);
            // The live oak's leaves are a cool, dark green that the open sky over a key turned teal: warmed and
            // yellowed toward a coppice's olive (buttonwood, gumbo limbo), and kept off the sky's fill inside the crown.
            const leaf = mat as THREE.MeshStandardNodeMaterial;
            if (leaf.colorNode) leaf.colorNode = (leaf.colorNode as THREE.Node<"vec3">).mul(vec3(1.08, 1.02, 0.62));
            leaf.aoNode = float(0.7);
          }
          mats.set(srcMat, mat);
        }
        const inst = new THREE.InstancedMesh(src.geometry, mat, trees.length);
        inst.name = isFar ? 'cay-hammock-far' : 'cay-hammock';
        inst.count = 0;
        inst.castShadow = shadows;
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        into.push({ mesh: inst, src: src.matrixWorld.clone() });
        flora.group.add(inst);
        this.mine.push(inst);
      });
    };
    parts(near, t.near, false, this.profile.propShadows);
    parts(far, t.far, true, false);
    t.lastEye.set(Infinity, 0, 0);
  }

  private plantScrub(c: CayDef, plan: FloraPlan, gltf: GLTF, group: THREE.Group, flora?: KeyFlora): void {
    const kinds: THREE.Mesh[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) kinds.push(o as THREE.Mesh);
    });
    kinds.sort((a, b) => a.name.localeCompare(b.name));
    if (!kinds.length) return;
    // Our own alpha-tested material over the atlas (the loader's MASK material didn't cut the cards' clear parts).
    this.scrubMat ??= this.own(scrubCardMaterial((kinds[0]!.material as THREE.MeshStandardMaterial).map, 'cay-scrub'));
    const colour = new THREE.Color();
    const q = new THREE.Quaternion();
    const all = plan.scrub;
    kinds.forEach((src, k) => {
      const mine = all.filter((p) => p.kind === k);
      if (!mine.length) return;
      const inst = new THREE.InstancedMesh(src.geometry, this.scrubMat!, mine.length);
      const kind: ScrubKind = { base: [], at: new Float32Array(mine.length * 2), colour: [], far: { mesh: inst, src: src.matrixWorld.clone() }, near: null };
      mine.forEach((p, i) => {
        // On a bare, wind-scoured key the thickets are pruned low and wide by the salt wind.
        const squat = c.barren ? 0.76 : 1;
        const base = new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(UP, p.yaw), new THREE.Vector3(p.scale * (2 - squat), p.scale * squat, p.scale * (2 - squat)));
        kind.base.push(base);
        kind.at.set([p.x, p.z], i * 2);
        kind.colour.push(colour.copy(SCRUB_GREEN).lerp(SCRUB_DRY, p.tint).clone());
        inst.setMatrixAt(i, this.scratch.copy(base).multiply(src.matrixWorld));
        inst.setColorAt(i, kind.colour[i]!);
      });
      flora?.scrub.kinds.push(kind);
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.name = `cay-${c.id}-scrub-${k}`;
      // No sun shadow: the shadow pass drew each card whole (its leaf cut-out didn't reach the shadow pass), stamping
      // hard-edged dark squares and wedges on the ground inside the shadow map's box and none past it (#911). The soft
      // contact shade under each bush (plantBlobs) grounds them instead, on every tier and at every distance.
      inst.castShadow = false;
      inst.receiveShadow = true;
      group.add(inst);
      this.mine.push(inst);
    });
    this.plantBlobs(c, plan.scrub, kinds, group);
  }

  /**
   * A soft dark disc on the ground under each bush: its contact shade, the scrub's only shadow (it casts none, see
   * plantScrub), the same near and far so no line shows where the sun's shadow map ends.
   */
  private plantBlobs(c: CayDef, scrub: FloraPlan['scrub'], kinds: THREE.Mesh[], group: THREE.Group): void {
    if (!scrub.length) return;
    const radius = kinds.map((k) => {
      k.geometry.computeBoundingBox();
      const b = k.geometry.boundingBox!;
      const s = new THREE.Vector3().setFromMatrixScale(k.matrixWorld);
      return Math.max((b.max.x - b.min.x) * s.x, (b.max.z - b.min.z) * s.z) * 0.62;
    });
    if (!this.blobGeo) {
      this.blobGeo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
      this.mine.push(this.blobGeo);
    }
    if (!this.blobMat) {
      const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
      m.name = 'cay-scrub-blob';
      const d = uv().sub(0.5).length().mul(2);
      const soft = float(1).sub(smoothstep(0.25, 1, d));
      m.colorNode = vec3(0.02, 0.025, 0.01);
      m.opacityNode = soft.mul(soft).mul(0.5);
      this.blobMat = m;
      this.mine.push(m);
    }
    const inst = new THREE.InstancedMesh(this.blobGeo, this.blobMat, scrub.length);
    const q = new THREE.Quaternion();
    scrub.forEach((p, i) => {
      const r = (radius[p.kind] ?? 1.5) * p.scale;
      inst.setMatrixAt(i, this.scratch.compose(new THREE.Vector3(p.x, p.y + 0.06, p.z), q.setFromAxisAngle(UP, p.yaw), new THREE.Vector3(r * 2, 1, r * 1.7)));
    });
    inst.instanceMatrix.needsUpdate = true;
    inst.computeBoundingSphere();
    inst.name = `cay-${c.id}-scrub-blobs`;
    inst.castShadow = false;
    inst.receiveShadow = false;
    inst.renderOrder = -1;
    group.add(inst);
    this.mine.push(inst);
  }

  private plantPalms(flora: KeyFlora, palms: readonly PalmPlace[], m: { palm: GLTF | null; far: GLTF | null; distant: GLTF | null }): void {
    if (!palms.length || !m.palm) return;
    const lean = new THREE.Quaternion();
    const axis = new THREE.Vector3();
    flora.palmBase = palms.map((p) => {
      // Lean about the horizontal axis square to the lean's direction, after turning the palm about its trunk.
      axis.set(Math.cos(p.leanYaw), 0, -Math.sin(p.leanYaw));
      lean.setFromAxisAngle(axis, p.lean).multiply(new THREE.Quaternion().setFromAxisAngle(UP, p.yaw));
      return new THREE.Matrix4().compose(new THREE.Vector3(p.x, p.y, p.z), lean.clone(), new THREE.Vector3(p.scale, p.scale, p.scale));
    });
    const bounds = new THREE.Box3().setFromObject(m.palm.scene).getBoundingSphere(new THREE.Sphere());
    flora.palmAt = palms.map((p) => new THREE.Sphere(new THREE.Vector3(p.x, p.y + bounds.center.y * p.scale, p.z), (bounds.radius + Math.hypot(bounds.center.x, bounds.center.z) + 2) * p.scale));
    const parts = (model: GLTF | null, into: PalmPart[], shadows: boolean): void => {
      if (!model) return;
      model.scene.updateMatrixWorld(true);
      model.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const inst = new THREE.InstancedMesh(src.geometry, src.material, palms.length);
        inst.name = 'cay-palms';
        inst.count = 0;
        inst.castShadow = shadows;
        inst.receiveShadow = true;
        inst.frustumCulled = false;
        into.push({ mesh: inst, src: src.matrixWorld.clone() });
        flora.group.add(inst);
        this.mine.push(inst);
      });
    };
    parts(m.palm, flora.near, this.profile.propShadows);
    parts(m.far, flora.far, false);
    parts(m.distant, flora.distant, false);
    flora.lastEye.set(Infinity, 0, 0);
  }

  /** Once a frame: each shown key's palms as the full, lighter or lightest palm by distance from the camera. */
  update(eye: THREE.Vector3): void {
    for (const k of this.keys) {
      if (k.group.visible && k.trees.near.length && k.trees.lastEye.distanceToSquared(eye) >= 9) {
        const t = k.trees;
        t.lastEye.copy(eye);
        const [near, far] = TREE_REACH[this.tier];
        const sets = palmSets(t.at, eye, far, near, t.far.length > 0, () => true, this.treeSets);
        this.writeParts(sets.near, t.near, t.base);
        this.writeParts(sets.far, t.far, t.base);
      }
      if (k.group.visible && k.scrub.kinds.some((kd) => kd.near) && k.scrub.lastEye.distanceToSquared(eye) >= 4) {
        k.scrub.lastEye.copy(eye);
        this.splitScrub(k, eye);
      }
      if (!k.group.visible || !k.near.length) continue;
      if (k.lastEye.distanceToSquared(eye) < 16) continue;
      k.lastEye.copy(eye);
      const lighter = k.far.length > 0;
      const sets = palmSets(k.palmAt, eye, Infinity, this.profile.palmNear, lighter, () => true, this.sets, k.distant.length ? this.profile.palmDistant : Infinity);
      const write = (list: number[], parts: PalmPart[]) => {
        list.forEach((i, n) => {
          for (const part of parts) part.mesh.setMatrixAt(n, this.scratch.copy(k.palmBase[i]!).multiply(part.src));
        });
        for (const part of parts) {
          part.mesh.count = list.length;
          part.mesh.instanceMatrix.needsUpdate = true;
        }
      };
      write(sets.near, k.near);
      write(sets.far, k.far);
      write(sets.distant, k.distant);
    }
  }

  private readonly treeSets = { near: [] as number[], far: [] as number[] };
  private writeParts(list: readonly number[], parts: readonly PalmPart[], base: readonly THREE.Matrix4[]): void {
    list.forEach((i, n) => {
      for (const part of parts) part.mesh.setMatrixAt(n, this.scratch.copy(base[i]!).multiply(part.src));
    });
    for (const part of parts) {
      part.mesh.count = list.length;
      part.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const d of this.mine) d.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);

