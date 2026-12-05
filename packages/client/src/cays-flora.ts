import * as THREE from 'three/webgpu';
import { abs, cameraPosition, cameraViewMatrix, float, mix, mx_noise_float, normalViewGeometry, positionViewDirection, positionWorld, smoothstep, texture, uv, vec2, vec3, vec4 } from 'three/tsl';
import { bankNoise, cayInland, cayNaturalHeight, createRng, isleFieldAt, nearSunbreak, sunbreakOpen, WATER_LEVEL, type CayDef, type IsleField } from '@game/shared';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import type { AssetLibrary } from './assets';
import { palmSets, PALM_DISTANT_MODEL, PALM_FAR_MODEL, PALM_MODEL } from './props';
import { PROFILES, type QualityTier } from './quality';

/**
 * What grows on the tropical keys (shared world/cays.ts): thickets of low salt-tolerant scrub over the interiors, with
 * clearings, kept off the trails and the landings; coconut palms along the beaches and sandy back-shores, leaning out
 * over the water as real ones do; and on Mangrove Key a fringe of red mangroves standing on their arched prop roots at
 * the water's edge and out into the shallows. Purely visual: nothing here collides (walkers brush through scrub).
 *
 * The scrub is the scrub-cards model (tools/assets/src/make-cay-scrub.ts: four thickets baked onto three cards each),
 * the palms are the street palm and its two lighter versions (props.ts), the mangroves' roots are built here.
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
/** A red mangrove: its roots' crown at `y` + about 1.3 m, its feet in the mud or the shallows. */
export interface MangrovePlace {
  x: number;
  y: number;
  z: number;
  yaw: number;
  scale: number;
}
export interface FloraPlan {
  scrub: ScrubPlace[];
  palms: PalmPlace[];
  mangroves: MangrovePlace[];
}

/** The ground cover the flora reads (cays-view.ts coverAt): shares summing to 1. */
export type CoverFn = (x: number, z: number, h: number, inland: number) => { sand: number; scrub: number; rock: number; mud: number };

/** Metres kept clear each side of a trail's centre line, round a landing's root, and round a lookout or pool. */
const TRAIL_CLEAR = 2.4;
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
 * scrub further apart, each thicket a little bigger, and halves the mangroves.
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
    // Nothing grows in a cave's open cuts or on the rock rim round them (the Sunbreak Caves).
    if (c.carve && nearSunbreak(x, z, 3)) {
      for (const [dx, dz] of CAVE_CLEAR) if (sunbreakOpen(x + dx, z + dz, cayNaturalHeight(c, x + dx, z + dz))) return false;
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
  const step = thin ? 4.2 : 3.0;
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
      const chance = Math.min(1, Math.max(0, (cv.scrub - 0.35) * 1.8)) * (glade < -0.3 ? 0.08 : glade < -0.12 ? 0.5 : 0.95);
      if (rng.next() > chance) continue;
      if (!clearOf(px, pz, TRAIL_CLEAR)) continue;
      // Lower and smaller toward the windward shore and on the rock; bigger in the hollows.
      const shelter = Math.min(1, inland / 25);
      const s = (0.42 + 0.28 * shelter + rng.next() * 0.22) * (thin ? 1.2 : 1);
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

  const mangroves: MangrovePlace[] = [];
  if (c.fringe === 'mangrove') {
    const mstep = thin ? 6.5 : 4.5;
    for (let x = x0; x < x0 + f.sizeX; x += mstep) {
      for (let z = z0; z < z0 + f.sizeZ; z += mstep) {
        const [px, pz] = [x + (rng.next() - 0.5) * mstep * 0.8, z + (rng.next() - 0.5) * mstep * 0.8];
        const h = isleFieldAt(f, px, pz);
        if (h === undefined) continue;
        const inland = cayInland(c, px, pz);
        // A band from a few metres out in the shallows to a few metres behind the water's edge, in under a metre of water.
        if (inland < -5 || inland > 6 || h < WATER_LEVEL - 0.9) continue;
        const cv = inland > 0 ? cover(px, pz, h, inland) : { sand: 0, scrub: 0, rock: 0, mud: 1 };
        if (cv.mud < 0.35 || cv.sand > 0.3) continue;
        if (rng.next() > 0.75) continue;
        // Boats come in at the landing; the wading spur and the trails stay open.
        if (Math.hypot(px - c.landing.x, pz - c.landing.z) < 26 || !clearOf(px, pz, 3)) continue;
        mangroves.push({ x: px, y: Math.max(h, WATER_LEVEL - 0.9), z: pz, yaw: rng.next() * Math.PI * 2, scale: 0.8 + rng.next() * 0.45 });
      }
      yield;
    }
  }
  return { scrub, palms, mangroves };
}

/**
 * A red mangrove's roots and short trunk, one merged geometry: arched prop roots springing from the trunk about 1.2 to
 * 1.6 m up and curving down into the mud 1.2 to 2 m out, each a thin tube.
 */
export function mangroveRoots(roots = 7, sides = 4, segments = 6): THREE.BufferGeometry {
  const rng = createRng(0x3a19);
  const pos: number[] = [];
  const index: number[] = [];
  const tube = (path: THREE.Vector3[], r0: number, r1: number): void => {
    const base = pos.length / 3;
    for (let i = 0; i < path.length; i++) {
      const p = path[i]!;
      const t = path[Math.min(path.length - 1, i + 1)]!.clone().sub(path[Math.max(0, i - 1)]!).normalize();
      const n = Math.abs(t.y) < 0.9 ? new THREE.Vector3(0, 1, 0).cross(t).normalize() : new THREE.Vector3(1, 0, 0);
      const b = t.clone().cross(n);
      const r = r0 + (r1 - r0) * (i / (path.length - 1));
      for (let s = 0; s < sides; s++) {
        const a = (s / sides) * Math.PI * 2;
        pos.push(p.x + (n.x * Math.cos(a) + b.x * Math.sin(a)) * r, p.y + (n.y * Math.cos(a) + b.y * Math.sin(a)) * r, p.z + (n.z * Math.cos(a) + b.z * Math.sin(a)) * r);
      }
    }
    for (let i = 0; i + 1 < path.length; i++) {
      for (let s = 0; s < sides; s++) {
        const [a, b2] = [base + i * sides + s, base + i * sides + ((s + 1) % sides)];
        const [c2, d] = [a + sides, b2 + sides];
        index.push(a, c2, b2, b2, c2, d);
      }
    }
  };
  // The trunk, from the roots' crown up into the canopy.
  tube([new THREE.Vector3(0, 1.0, 0), new THREE.Vector3(0.05, 1.9, 0.03), new THREE.Vector3(0.02, 2.7, -0.04)], 0.09, 0.06);
  for (let k = 0; k < roots; k++) {
    const a = (k / roots) * Math.PI * 2 + (rng.next() - 0.5) * 0.6;
    const top = 1.1 + rng.next() * 0.5;
    const out = 1.2 + rng.next() * 0.8;
    const path: THREE.Vector3[] = [];
    for (let i = 0; i <= segments; i++) {
      const t = i / segments;
      // Out and down along a quarter-ellipse that arches up first, as the real roots do.
      const r = out * Math.sin((t * Math.PI) / 2) ** 0.8 + 0.05;
      const y = top * Math.cos((t * Math.PI) / 2) ** 0.7 + 0.15 * Math.sin(t * Math.PI) - 0.25 * t;
      path.push(new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r));
    }
    tube(path, 0.045, 0.03);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** Grey-brown bark, dark and slick with weed where the tide covers it. */
function rootMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
  const n = mx_noise_float(vec2(positionWorld.x.mul(3.1), positionWorld.y.mul(7).add(positionWorld.z.mul(3.1))));
  const bark = mix(vec3(0.2, 0.17, 0.13), vec3(0.3, 0.26, 0.2), n.mul(0.5).add(0.5));
  const tide = smoothstep(WATER_LEVEL + 0.5, WATER_LEVEL + 0.1, positionWorld.y);
  m.colorNode = mix(bark, vec3(0.07, 0.07, 0.05), tide.mul(0.85));
  m.roughnessNode = mix(float(0.88), float(0.45), tide);
  m.name = 'cay-mangrove-roots';
  return m;
}

const SCRUB_MODEL = 'cays/scrub-cards';
/** Tints over the baked thickets: fresh green, dry olive and straw, and the mangroves' darker, glossier leaves. */
const GREEN = new THREE.Color(1.12, 1.16, 0.86);
const DRY = new THREE.Color(1.3, 1.12, 0.76);
const MANGROVE = new THREE.Color(0.7, 0.9, 0.62);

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
}

/**
 * The keys' flora drawn: per key, one instanced draw per thicket kind (and the mangroves' canopies), the roots, and the
 * palms split by distance into the full, lighter and lightest palm as the street palms are. Built when a key's ground
 * is (CaysView), its models fetched then.
 */
export class CayFlora {
  private readonly keys: KeyFlora[] = [];
  private readonly mine: { dispose(): void }[] = [];
  private models: Promise<{ scrub: GLTF | null; palm: GLTF | null; far: GLTF | null; distant: GLTF | null }> | null = null;
  private disposed = false;
  private readonly roots: THREE.BufferGeometry;
  private readonly rootMat: THREE.MeshStandardNodeMaterial;
  private scrubMat: THREE.MeshStandardNodeMaterial | null = null;
  private blobMat: THREE.MeshBasicNodeMaterial | null = null;
  private blobGeo: THREE.BufferGeometry | null = null;
  private readonly profile;
  private readonly sets = { near: [] as number[], far: [] as number[], distant: [] as number[] };
  private readonly scratch = new THREE.Matrix4();
  /** Instances made (tests and the debug readout). */
  readonly counts = { scrub: 0, palms: 0, mangroves: 0 };

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: QualityTier,
  ) {
    this.profile = PROFILES[tier];
    this.roots = tier === 'low' ? mangroveRoots(6, 3, 5) : mangroveRoots();
    this.rootMat = rootMaterial();
    this.mine.push(this.roots, this.rootMat);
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
    const flora: KeyFlora = { group, palmAt: [], palmBase: [], near: [], far: [], distant: [], lastEye: new THREE.Vector3(Infinity, 0, 0) };
    this.keys.push(flora);
    this.counts.scrub += plan.scrub.length;
    this.counts.palms += plan.palms.length;
    this.counts.mangroves += plan.mangroves.length;
    // The roots need no download.
    if (plan.mangroves.length) {
      const roots = new THREE.InstancedMesh(this.roots, this.rootMat, plan.mangroves.length);
      plan.mangroves.forEach((m, i) => roots.setMatrixAt(i, this.scratch.compose(new THREE.Vector3(m.x, m.y, m.z), new THREE.Quaternion().setFromAxisAngle(UP, m.yaw), new THREE.Vector3(m.scale, m.scale, m.scale))));
      roots.computeBoundingSphere();
      roots.name = `cay-${c.id}-mangrove-roots`;
      roots.castShadow = this.profile.cardShadows;
      roots.receiveShadow = true;
      group.add(roots);
      this.mine.push(roots);
    }
    void this.load().then((m) => {
      if (this.disposed) return;
      if (m.scrub) this.plantScrub(c, plan, m.scrub, group);
      if (m.palm) this.plantPalms(flora, plan.palms, m);
    });
  }

  private plantScrub(c: CayDef, plan: FloraPlan, gltf: GLTF, group: THREE.Group): void {
    const kinds: THREE.Mesh[] = [];
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) kinds.push(o as THREE.Mesh);
    });
    kinds.sort((a, b) => a.name.localeCompare(b.name));
    if (!kinds.length) return;
    // Our own alpha-tested material over the atlas (the loader's MASK material didn't cut the cards' clear parts).
    if (!this.scrubMat) {
      const map = (kinds[0]!.material as THREE.MeshStandardMaterial).map;
      this.scrubMat = new THREE.MeshStandardNodeMaterial({ map, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 1, metalness: 0 });
      this.scrubMat.name = 'cay-scrub';
      if (map) {
        // A card fades out (its leaves thinning under the alpha test) as it turns edge-on to the camera: the uprights
        // from above, the flat top card from the side, so no card's straight edge shows.
        const facing = abs(normalViewGeometry.dot(positionViewDirection));
        this.scrubMat.opacityNode = texture(map, uv()).a.mul(smoothstep(0.12, 0.45, facing));
        // The shadow pass cuts the leaves by the atlas's own alpha (not the view fade, which follows the light's camera),
        // so each card casts its leaves' shadow and never its whole square.
        this.scrubMat.maskShadowNode = texture(map, uv()).a.greaterThan(0.5);
      }
      // Lit as one mass from above and toward the viewer (the bake has the shade inside and under the bush): a card's
      // own normal swung its leaves from sunlit to sky-blue shadow as it turned, and straight up they caught the sky's
      // glancing reflection and went grey.
      this.scrubMat.normalNode = cameraViewMatrix.mul(vec4(0, 1, 0, 0)).xyz.mul(0.65).add(positionViewDirection.mul(0.75)).normalize();
      this.mine.push(this.scrubMat);
    }
    const colour = new THREE.Color();
    const q = new THREE.Quaternion();
    const canopies = plan.mangroves.map((m, i) => ({ x: m.x, y: m.y + 1.0 * m.scale, z: m.z, yaw: m.yaw + 1, scale: m.scale * 0.75, kind: i % kinds.length, tint: -1 }));
    const all = [...plan.scrub, ...canopies];
    kinds.forEach((src, k) => {
      const mine = all.filter((p) => p.kind === k);
      if (!mine.length) return;
      const inst = new THREE.InstancedMesh(src.geometry, this.scrubMat!, mine.length);
      mine.forEach((p, i) => {
        // On a bare, wind-scoured key the thickets are pruned low and wide by the salt wind.
        const squat = c.barren && p.tint >= 0 ? 0.76 : 1;
        inst.setMatrixAt(i, this.scratch.compose(new THREE.Vector3(p.x, p.y, p.z), q.setFromAxisAngle(UP, p.yaw), new THREE.Vector3(p.scale * (2 - squat), p.scale * squat, p.scale * (2 - squat))).multiply(src.matrixWorld));
        inst.setColorAt(i, p.tint < 0 ? MANGROVE : colour.copy(GREEN).lerp(DRY, p.tint));
      });
      inst.instanceMatrix.needsUpdate = true;
      if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.name = `cay-${c.id}-scrub-${k}`;
      // Shadows on the tiers that draw card shadows, cut to the leaves by maskShadowNode (without it the shadow pass drew
      // each card whole and the flat top card darkened its bush as a square).
      inst.castShadow = this.profile.cardShadows;
      inst.receiveShadow = true;
      group.add(inst);
      this.mine.push(inst);
    });
    this.plantBlobs(c, plan.scrub, kinds, group);
  }

  /**
   * A soft dark disc on the ground under each bush. The sun's shadow map covers only about 40 m round the player, so
   * past it the scrub stood on bright ground with no shadow and a hard line showed where real shadows stopped. The discs
   * fade in from 28 to 40 m (inside, the real shadow does the job) and stay at full strength on tiers without card shadows.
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
      const far = this.profile.cardShadows ? smoothstep(28, 40, positionWorld.sub(cameraPosition).length()) : float(1);
      m.colorNode = vec3(0.02, 0.025, 0.01);
      m.opacityNode = soft.mul(soft).mul(far).mul(0.42);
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

  dispose(): void {
    this.disposed = true;
    for (const d of this.mine) d.dispose();
  }
}

const UP = new THREE.Vector3(0, 1, 0);
