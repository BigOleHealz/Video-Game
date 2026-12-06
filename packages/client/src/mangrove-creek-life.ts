import * as THREE from 'three/webgpu';
import { attribute, float, Fn, instancedDynamicBufferAttribute, max, mix, mx_noise_float, positionGeometry, positionLocal, positionWorld, sin, smoothstep, texture, time, uv, vec3 } from 'three/tsl';
import { CAY_ISLES, CAYS, cayBeachWeight, cayInland, cayOutline, createRng, isleField, isleFieldAt, mangroveGroundAt, MANGROVE_KEY, WATER_LEVEL, type CayDef, type IsleField, type MangroveStand } from '@game/shared';
import type { AssetLibrary } from './assets';
import type { QualityTier } from './quality';
import { FishInstances, unitFish } from './reef-fish';
import { SWELLS, swellTerms } from './water/waves';

/**
 * The small life of Mangrove Key's creeks, all client-only and cosmetic (nothing is simulated on the server or sent):
 *
 * - **Oysters** clumped on the red mangroves' prop roots through the tide band (the mangrove oyster's place: the roots
 *   between low and high water), seated on the built roots' own surface where it crosses that band.
 * - **Floating leaves**: fallen red mangrove leaves (a few green, most yellowed or brown) and the odd propagule, drifting
 *   on the east creek and the west inlet, thickest along the root lines where they collect. They ride the swell like
 *   the water surface does.
 * - **Striped mullet**: a school in the creek and one in the inlet, cruising up and down just under the surface (posed
 *   as a pure function of the clock), scattering when someone comes close.
 * - **Fiddler crabs** in small colonies on the open mud at the water's edge, the males waving their big claw, all of them
 *   scuttling sideways into their burrows when someone comes near and creeping back out a while after.
 *
 * Models (CREDITS.md, tools/assets/src/make-creek-life.ts) load only once the camera is near the key; everything is
 * drawn within a per-tier reach of the camera, and Low draws only the leaves and the mullet.
 */

export const OYSTER_MODEL = 'cays/mangrove-oyster';
export const MULLET_MODEL = 'cays/creek-mullet';
export const CRAB_MODEL = 'cays/fiddler-crab';

/** Draw reach (m) per kind and tier; 0 leaves the kind out. */
export const CREEK_REACH = {
  low: { oysters: 0, leaves: 26, mullet: 26, crabs: 0 },
  medium: { oysters: 15, leaves: 38, mullet: 36, crabs: 11 },
  high: { oysters: 22, leaves: 52, mullet: 48, crabs: 16 },
} as const;

/** Models start loading when the camera is this close to the key's creeks (m). */
const LOAD_RANGE = 140;

/** The parts of the key the creek life lives in: the east creek and the west inlet (x0, z0, x1, z1). */
export const CREEK_BOXES: readonly (readonly [number, number, number, number])[] = [
  [1772, -408, 1862, -332],
  [1682, -398, 1760, -338],
];
const depthAt = (c: CayDef, x: number, z: number): number => WATER_LEVEL - mangroveGroundAt(c, x, z);
/** How far out from the key's drawn coast (its top's edge) the mud meets the water (m): the beach profile's waterline. */
const EDGE = 7.5;

// ---------------------------------------------------------------------------------------------------------- leaves

/** A floating leaf (kind 0 green, 1 yellow, 2 brown) or propagule (kind 3) at rest; it drifts round here. */
export interface FloatingLeaf {
  x: number;
  z: number;
  yaw: number;
  kind: 0 | 1 | 2 | 3;
  /** Length (m). */
  size: number;
  /** Its drift: radius (m), rates (rad/s) and phase. */
  drift: number;
  wx: number;
  wz: number;
  phase: number;
}

/**
 * Every floating leaf: seeded. On water at least 5 cm deep in the creek and the inlet, within about 10 m of the water's
 * edge, far thicker in the first few metres (where the roots catch them), in little rafts of one to four. (The key's
 * drawn coast is its top's edge: the mud slopes on down to the water's edge some 7.5 m further out.)
 */
export function creekLeaves(c: CayDef = MANGROVE_KEY): readonly FloatingLeaf[] {
  const rng = createRng(c.seed ^ 0x1eaf);
  const out: FloatingLeaf[] = [];
  const STEP = 1.1;
  for (const [x0, z0, x1, z1] of CREEK_BOXES) {
    for (let z = z0; z < z1; z += STEP) {
      for (let x = x0; x < x1; x += STEP) {
        const [px, pz, roll] = [x + rng.next() * STEP, z + rng.next() * STEP, rng.next()];
        const off = -cayInland(c, px, pz);
        if (off > EDGE + 10 || depthAt(c, px, pz) < 0.05 || cayBeachWeight(c, px, pz) > 0.15) continue;
        if (roll > 0.85 * Math.exp(-Math.max(0, off - EDGE) / 2.5) + 0.03) continue;
        const raft = 1 + Math.floor(rng.next() ** 2 * 4);
        for (let k = 0; k < raft; k++) {
          const lx = px + (rng.next() - 0.5) * 0.7;
          const lz = pz + (rng.next() - 0.5) * 0.7;
          const pick = rng.next();
          const kind = (pick < 0.14 ? 0 : pick < 0.47 ? 1 : pick < 0.9 ? 2 : 3) as FloatingLeaf['kind'];
          out.push({
            x: lx,
            z: lz,
            yaw: rng.next() * Math.PI * 2,
            kind,
            size: kind === 3 ? 0.2 + rng.next() * 0.08 : 0.075 + rng.next() * 0.04,
            // Out in the open water they wander further; in among the roots they barely move.
            drift: 0.08 + Math.min(1, Math.max(0, off - EDGE) / 6) * 0.35 * rng.next(),
            wx: 0.02 + rng.next() * 0.03,
            wz: 0.02 + rng.next() * 0.03,
            phase: rng.next() * Math.PI * 2,
          });
        }
      }
    }
  }
  return out;
}

/** Where a leaf is at `t` seconds: a slow wander round its rest and a slow turn. */
export function leafPose(l: FloatingLeaf, t: number): { x: number; z: number; yaw: number } {
  return {
    x: l.x + Math.sin(t * l.wx + l.phase) * l.drift,
    z: l.z + Math.cos(t * l.wz + l.phase * 1.7) * l.drift,
    yaw: l.yaw + Math.sin(t * 0.05 + l.phase) * 0.6,
  };
}

/**
 * A red mangrove leaf, 1 m long along +Z (scaled to its size), lying flat: a pointed oval with its blade cupped up a
 * little either side of the midrib. uv.x runs across the blade (0.5 the midrib), uv.y from the stalk to the tip.
 */
export function leafGeometry(): THREE.BufferGeometry {
  const ROWS = 7;
  const pos: number[] = [];
  const uvs: number[] = [];
  const idx: number[] = [];
  for (let r = 0; r <= ROWS; r++) {
    const v = r / ROWS;
    // The blade's half width along it: widest a little behind the middle, a short stalk, a blunt point.
    const w = 0.21 * Math.sin(Math.PI * Math.min(1, v * 1.05)) ** 0.8 * (1 - 0.25 * v);
    const z = v - 0.5;
    const cup = 0.035;
    pos.push(-w, cup, z, 0, 0, z, w, cup, z);
    uvs.push(0, v, 0.5, v, 1, v);
    if (r > 0) {
      const a = (r - 1) * 3;
      const b = r * 3;
      idx.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** A propagule: a pencil-like pod 1 m long along +Z (scaled to its length), fat in its lower third, a cap at the top. */
export function propaguleGeometry(): THREE.BufferGeometry {
  const pts: THREE.Vector2[] = [];
  for (let k = 0; k <= 10; k++) {
    const v = k / 10;
    // Radius (share of its length) from the root tip (0) to the cap (1).
    const r = v < 0.02 ? 0.004 : 0.022 * Math.sin(Math.PI * Math.min(1, 0.15 + v * 0.95)) ** 0.5 * (1.15 - 0.45 * v) + 0.006;
    pts.push(new THREE.Vector2(r, v - 0.5));
  }
  const g = new THREE.LatheGeometry(pts, 6);
  // Lathe stands on y; lay it along z.
  g.rotateX(Math.PI / 2);
  return g;
}

/** Leaves: the instance colour is the leaf's own; a paler midrib and veins, a darker rim, specks of rot on the brown. */
function leafMaterial(propagule: boolean, lift: boolean): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: propagule ? 0.6 : 0.78, metalness: 0, side: THREE.DoubleSide });
  // (Matte enough: glossier, a flat leaf seen low over the water mirrored the sky and read as a white paper scrap.)
  if (propagule) {
    // Green-brown pod, a reddish-brown cap at the top end (uv.y on the lathe runs base to top).
    m.colorNode = mix(vec3(0.07, 0.1, 0.03), vec3(0.16, 0.07, 0.035), smoothstep(0.84, 0.9, uv().y));
  } else {
    const across = uv().x.sub(0.5).abs().mul(2);
    const rib = smoothstep(0.06, 0.0, across).mul(0.35);
    const rim = smoothstep(0.75, 1.0, across).mul(0.25);
    const rot = smoothstep(0.35, 0.6, mx_noise_float(positionGeometry.mul(vec3(9, 9, 6)).add(positionWorld.xzx.mul(3)))).mul(0.4);
    m.colorNode = vec3(1).add(rib).sub(rim).sub(rot);
  }
  m.aoNode = float(0.85);
  if (lift) m.positionNode = swellLift();
  m.name = propagule ? 'creek-propagules' : 'creek-leaves';
  return m;
}

/**
 * Floating things ride the swell the water surface draws (water.ts: the same trains on the same clock, full height near
 * the camera, where these are drawn). Applied after the instance's own matrix, so positionLocal is in world units here.
 */
function swellLift() {
  return Fn(() => {
    const p = positionLocal;
    let h = float(0) as unknown as ReturnType<typeof float>;
    for (const s of SWELLS) {
      const { k, omega, dx, dz } = swellTerms(s);
      h = h.add(sin(p.x.mul(k * dx).add(p.z.mul(k * dz)).sub(time.mul(omega)).add(s.phase)).mul(s.amplitude)) as typeof h;
    }
    return p.add(vec3(0, h, 0));
  })();
}

// ---------------------------------------------------------------------------------------------------------- mullet

/** A mullet school: the creek line it cruises up and down (x, z), how many, how long each is (m), its pace (m/s). */
export interface MulletSchool {
  path: readonly (readonly [number, number])[];
  count: number;
  length: number;
  speed: number;
  /** How far either side of the line the fish spread (m). */
  spread: number;
  phase: number;
}

export const MULLET_SCHOOLS: readonly MulletSchool[] = [
  // The east creek, from its mouth up to where it shoals.
  { path: [[1858, -371], [1840, -370], [1824, -369], [1810, -366], [1798, -366]], count: 14, length: 0.36, speed: 0.55, spread: 1.6, phase: 0.2 },
  // The west inlet, from the open water in to its head.
  { path: [[1689, -368], [1704, -366], [1720, -363], [1733, -362]], count: 10, length: 0.32, speed: 0.45, spread: 1.2, phase: 0.65 },
];

function pathLength(path: MulletSchool['path']): number {
  let n = 0;
  for (let i = 1; i < path.length; i++) n += Math.hypot(path[i]![0] - path[i - 1]![0], path[i]![1] - path[i - 1]![1]);
  return n;
}

function pathAt(path: MulletSchool['path'], d: number): { x: number; z: number; dx: number; dz: number } {
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1]!;
    const [bx, bz] = path[i]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (d <= len || i === path.length - 1) {
      const t = Math.max(0, Math.min(1, d / len));
      return { x: ax + (bx - ax) * t, z: az + (bz - az) * t, dx: (bx - ax) / len, dz: (bz - az) / len };
    }
    d -= len;
  }
  return { x: path[0]![0], z: path[0]![1], dx: 1, dz: 0 };
}

export interface MulletPose {
  x: number;
  y: number;
  z: number;
  /** Heading: the nose points along (-sin yaw, -cos yaw). */
  yaw: number;
}

/**
 * Fish `i` of a school at `t` seconds: the school runs up and down its line, easing to a mill at each end and turning,
 * each fish holding its own place in the school (across and along), wandering a little in it, 15 to 40 cm down (never
 * closer than 12 cm to the bed). Pure.
 */
export function mulletPose(s: MulletSchool, i: number, t: number, out: MulletPose, c: CayDef = MANGROVE_KEY): MulletPose {
  const len = pathLength(s.path);
  const period = (2 * len) / s.speed;
  const u = (((t / period + s.phase) % 1) + 1) % 1;
  // 0 → 1 → 0 along the line, slowing at either end.
  const half = u < 0.5 ? u * 2 : 2 - u * 2;
  const along = ((1 - Math.cos(Math.PI * half)) / 2) * len;
  const forward = u < 0.5 ? 1 : -1;
  const p = pathAt(s.path, along);
  // Each fish's place in the school (seeded by its index), wandering slowly.
  const h1 = Math.sin(i * 12.9898) * 43758.5453;
  const h2 = Math.sin(i * 78.233) * 12543.123;
  const a = h1 - Math.floor(h1);
  const b = h2 - Math.floor(h2);
  const across = (a * 2 - 1) * s.spread + Math.sin(t * 0.37 + i) * 0.25;
  const behind = (b * 2 - 1) * 1.8 + Math.sin(t * 0.29 + i * 2.1) * 0.3;
  const [dx, dz] = [p.dx * forward, p.dz * forward];
  out.x = p.x - dz * across - dx * behind;
  out.z = p.z + dx * across - dz * behind;
  const bed = mangroveGroundAt(c, out.x, out.z);
  out.y = Math.max(bed + 0.12, WATER_LEVEL - 0.15 - 0.25 * ((a + b) / 2));
  // At the ends the school turns: the heading follows how fast `along` is changing, eased through the turn.
  const pace = Math.sin(Math.PI * half);
  const wobble = Math.sin(t * 0.8 + i * 1.7) * 0.25;
  out.yaw = Math.atan2(-dx, -dz) + wobble + (pace < 0.25 ? (1 - pace / 0.25) * (i % 2 ? 0.9 : -0.9) : 0);
  return out;
}

// ---------------------------------------------------------------------------------------------------------- crabs

/** A fiddler crab at home on the mud, its burrow a little off (where it runs to), facing `yaw` (+Z of the model). */
export interface FiddlerCrab {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Its burrow, and the ground there. */
  bx: number;
  bz: number;
  by: number;
  phase: number;
  /** Which colony it is in (they take fright together). */
  colony: number;
}

/**
 * Colonies of five to twelve fiddler crabs on the open mud just up from the water along the key's mangrove shores (not
 * its beaches): out on the slope between the key's top and the water's edge, 3 to 45 cm over the water, each with its
 * burrow 0.2 to 0.7 m away.
 * Seeded. The ground is the physics' own field (what the client draws), so a 6 cm crab neither floats nor sinks.
 */
export function fiddlerCrabs(c: CayDef = MANGROVE_KEY): readonly FiddlerCrab[] {
  const rng = createRng(c.seed ^ 0xc4ab);
  const field = keyField(c);
  const ground = (x: number, z: number) => (field ? isleFieldAt(field, x, z) : undefined) ?? mangroveGroundAt(c, x, z);
  const coast = cayOutline(c);
  const out: FiddlerCrab[] = [];
  let colony = 0;
  for (let k = 0; k < coast.length; k += 2) {
    const [ax, az] = coast[k]!;
    const [bx, bz] = coast[(k + 1) % coast.length]!;
    if (rng.next() > 0.3 || cayBeachWeight(c, ax, az) > 0.1) continue;
    const len = Math.hypot(bx - ax, bz - az) || 1;
    // Out: right of the counter-clockwise coast, onto the mud slope.
    const [ox, oz] = [(bz - az) / len, -(bx - ax) / len];
    const off = 4.6 + rng.next() * 2.4;
    const [cx, cz] = [ax + ox * off, az + oz * off];
    const gy = ground(cx, cz);
    if (gy < WATER_LEVEL + 0.03 || gy > WATER_LEVEL + 0.45) continue;
    const n = 5 + Math.floor(rng.next() * 8);
    for (let j = 0; j < n; j++) {
      const r = Math.sqrt(rng.next()) * 1.6;
      const a = rng.next() * Math.PI * 2;
      const [x, z] = [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
      const y = ground(x, z);
      if (y < WATER_LEVEL + 0.02 || y > WATER_LEVEL + 0.5) continue;
      const ba = rng.next() * Math.PI * 2;
      const br = 0.2 + rng.next() * 0.5;
      const [px, pz] = [x + Math.cos(ba) * br, z + Math.sin(ba) * br];
      out.push({ x, y, z, yaw: rng.next() * Math.PI * 2, bx: px, bz: pz, by: ground(px, pz), phase: rng.next() * 100, colony });
    }
    colony++;
  }
  return out;
}

function keyField(c: CayDef): IsleField | null {
  const k = CAYS.indexOf(c);
  const land = k >= 0 ? CAY_ISLES[k] : undefined;
  return land ? isleField(land) : null;
}

/** A crab's idle shuffle: short sideways steps now and then (m along its side axis), and whether it's mid-step. */
export function crabShuffle(phase: number, t: number): { side: number; moving: boolean } {
  const cycle = (t + phase) / 7;
  const n = Math.floor(cycle);
  const f = cycle - n;
  // A step in the first 12% of each 7 s, to a new spot drawn from the cycle number.
  const target = (k: number) => (Math.sin(k * 91.7 + phase) * 0.5) * 0.12;
  const s = Math.min(1, f / 0.12);
  return { side: target(n - 1) + (target(n) - target(n - 1)) * (s * s * (3 - 2 * s)), moving: f < 0.12 };
}

/**
 * The crab's material: its own maps, matte, and in the vertex stage its big claw waving (raised and dropped in bursts,
 * each crab on its own clock) and its legs stepping while it moves. The model's vertex colour marks the parts (red the
 * claw, green the legs: make-creek-life.ts); the per-instance `crabState` is (clock phase, moving 0..1).
 */
function crabMaterial(src: THREE.MeshStandardMaterial | null, state: THREE.InstancedBufferAttribute): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map: src?.map ?? null, normalMap: src?.normalMap ?? null, roughness: 0.6, metalness: 0 });
  if (!src?.map) m.color.setHex(0x8a7a6a);
  const st = instancedDynamicBufferAttribute(state, 'vec2' as const);
  const col = attribute<'vec3'>('color', 'vec3');
  m.positionNode = Fn(() => {
    const t = time.add(st.x);
    // Waves come in bursts: a slow envelope, and within it a quick raise and drop.
    const burst = smoothstep(0.55, 0.8, sin(t.mul(0.45)));
    const wave = max(float(0), sin(t.mul(5.5))).pow(2).mul(burst).mul(float(1).sub(st.y));
    const step = sin(t.mul(40).add(positionGeometry.x.mul(300))).mul(0.003).mul(st.y);
    return positionLocal.add(vec3(0, col.x.mul(wave).mul(0.016).add(col.y.mul(step)), 0));
  })();
  m.name = 'creek-crab';
  return m;
}

// ---------------------------------------------------------------------------------------------------------- oysters

/** The tide band oysters cling to on the roots (world y). */
export const OYSTER_BAND = { low: WATER_LEVEL - 0.22, high: WATER_LEVEL + 0.26 } as const;

/** A root vertex the oysters can sit on: its position and outward normal in the tree's model space. */
interface RootSample {
  p: THREE.Vector3;
  n: THREE.Vector3;
}

/**
 * Where a tree's oysters sit (world matrices): on root vertices whose world height is in the tide band, a deterministic
 * few of them (seeded by the tree and the vertex), at least 0.22 m apart, each clump turned so its foot is on the root and
 * its body stands out along the root's normal, sunk a little into the bark. At most `max` per tree.
 */
export function oysterMatrices(samples: readonly RootSample[], base: THREE.Matrix4, seed: number, max = 12): THREE.Matrix4[] {
  const out: THREE.Matrix4[] = [];
  const placed: THREE.Vector3[] = [];
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  const nm = new THREE.Matrix3().getNormalMatrix(base);
  const up = new THREE.Vector3(0, 1, 0);
  const q = new THREE.Quaternion();
  const twist = new THREE.Quaternion();
  const rng = createRng(seed);
  const start = Math.floor(rng.next() * samples.length);
  for (let k = 0; k < samples.length && out.length < max; k++) {
    const s = samples[(start + k * 7919) % samples.length]!;
    p.copy(s.p).applyMatrix4(base);
    if (p.y < OYSTER_BAND.low || p.y > OYSTER_BAND.high) continue;
    if (rng.next() > 0.5) continue;
    if (placed.some((o) => o.distanceTo(p) < 0.22)) continue;
    n.copy(s.n).applyMatrix3(nm).normalize();
    // Mostly out to the side; a clump never hangs upside down.
    if (n.y < -0.5) n.y = -0.5;
    n.normalize();
    q.setFromUnitVectors(up, n);
    twist.setFromAxisAngle(up, rng.next() * Math.PI * 2);
    q.multiply(twist);
    // Lower in the band, bigger clumps (more time under water to grow).
    const lowness = 1 - (p.y - OYSTER_BAND.low) / (OYSTER_BAND.high - OYSTER_BAND.low);
    const size = (0.38 + rng.next() * 0.34) * (0.75 + 0.5 * lowness);
    const at = p.clone().addScaledVector(n, -0.03);
    out.push(new THREE.Matrix4().compose(at, q.clone(), new THREE.Vector3(size, size, size)));
    placed.push(p.clone());
  }
  return out;
}

/** Oyster shells: the scan's own colour, wet and darker (a green-brown film) under the water line, crusted dull above. */
function oysterMaterial(src: THREE.MeshStandardMaterial | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ map: src?.map ?? null, roughness: 0.8, metalness: 0 });
  if (!src?.map) m.color.setHex(0x9a9080);
  const wet = smoothstep(WATER_LEVEL + 0.12, WATER_LEVEL - 0.04, positionWorld.y);
  const shell = src?.map ? texture(src.map, uv()).rgb : vec3(0.6, 0.56, 0.5);
  m.colorNode = shell.mul(mix(vec3(0.5, 0.46, 0.4), vec3(0.28, 0.3, 0.22), wet));
  m.roughnessNode = mix(float(0.85), float(0.45), wet);
  m.aoNode = float(0.7);
  m.name = 'creek-oysters';
  return m;
}


// ---------------------------------------------------------------------------------------------------------- the view

export class MangroveCreekLife {
  readonly group = new THREE.Group();
  private readonly reach;
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;
  private loading = false;
  private readonly leaves = creekLeaves();
  private readonly crabs: readonly FiddlerCrab[];
  /** Trees and their oysters, worked out once the roots have loaded. */
  private stands: readonly MangroveStand[] = [];
  private bases: readonly THREE.Matrix4[] = [];
  private samples: RootSample[] = [];
  private readonly oysterCache = new Map<number, THREE.Matrix4[]>();
  private leafMesh: THREE.InstancedMesh | null = null;
  private podMesh: THREE.InstancedMesh | null = null;
  private oysterMesh: THREE.InstancedMesh | null = null;
  private crabMesh: THREE.InstancedMesh | null = null;
  private crabState: THREE.InstancedBufferAttribute | null = null;
  private fish: FishInstances | null = null;
  private readonly fright = MULLET_SCHOOLS.map(() => ({ level: 0, x: 0, z: 0 }));
  private readonly colonyFear: number[] = [];
  /** Leaves and crabs in reach, refreshed when the camera has moved a metre. */
  private nearLeaves: number[] = [];
  private nearCrabs: number[] = [];
  private readonly lastEye = new THREE.Vector3(Infinity, 0, 0);
  private lastTime = -1;
  /** Drawn last frame (tests, the debug hook). */
  readonly drawn = { leaves: 0, oysters: 0, mullet: 0, crabs: 0 };
  /** A fixed clock (s) for screenshots, or null for the real one. While it is fixed nothing takes fright (a camera can come close). */
  frozen: number | null = null;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: QualityTier,
    private readonly lift: boolean,
  ) {
    this.group.name = 'mangrove-creek-life';
    this.reach = CREEK_REACH[tier];
    this.crabs = this.reach.crabs ? fiddlerCrabs() : [];
    for (const c of this.crabs) this.colonyFear[c.colony] = 0;
  }

  /**
   * The trees' roots: the built root mesh (model space, before its node's `src` matrix) and each tree's own matrix, so
   * oysters can be seated on the roots. Called by MangroveKeyView once the tree has loaded.
   */
  setRoots(geometry: THREE.BufferGeometry, src: THREE.Matrix4, stands: readonly MangroveStand[], bases: readonly THREE.Matrix4[]): void {
    if (!this.reach.oysters) return;
    const pos = geometry.getAttribute('position');
    const nor = geometry.getAttribute('normal');
    if (!pos || !nor) return;
    const nm = new THREE.Matrix3().getNormalMatrix(src);
    this.samples = [];
    for (let i = 0; i < pos.count; i++) {
      const p = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).applyMatrix4(src);
      // Only the skirt: the band never reaches past the first 2.2 m up a tree (its foot is at most 0.75 m under water).
      if (p.y > 2.2) continue;
      this.samples.push({ p, n: new THREE.Vector3(nor.getX(i), nor.getY(i), nor.getZ(i)).applyMatrix3(nm).normalize() });
    }
    this.stands = stands;
    this.bases = bases;
    this.oysterCache.clear();
  }

  private oystersOf(i: number): THREE.Matrix4[] {
    let m = this.oysterCache.get(i);
    if (!m) this.oysterCache.set(i, (m = oysterMatrices(this.samples, this.bases[i]!, 0x0457 + i * 131)));
    return m;
  }

  private load(): void {
    if (this.loading) return;
    this.loading = true;
    const leafGeom = this.own(leafGeometry());
    const podGeom = this.own(propaguleGeometry());
    const cap = Math.max(1, this.leaves.length);
    this.leafMesh = this.instanced(leafGeom, this.own(leafMaterial(false, this.lift)), cap, 'creek-leaves');
    this.podMesh = this.instanced(podGeom, this.own(leafMaterial(true, this.lift)), cap, 'creek-propagules');
    const a = this.assets;
    if (!a) return;
    const first = (id: string) => (a.has(id) ? a.gltf(id).then((g) => {
      let mesh: THREE.Mesh | null = null;
      g.scene.updateMatrixWorld(true);
      g.scene.traverse((o) => {
        if (!mesh && (o as THREE.Mesh).isMesh) mesh = o as THREE.Mesh;
      });
      return mesh as THREE.Mesh | null;
    }).catch(() => null) : Promise.resolve(null));
    void first(MULLET_MODEL).then((mesh) => {
      if (this.disposed || !mesh) return;
      const geom = unitFish(mesh);
      this.owned.push(geom);
      const total = MULLET_SCHOOLS.reduce((n, s) => n + s.count, 0);
      const len = 0.35;
      this.fish = new FishInstances(total, geom, mesh.material as THREE.MeshStandardMaterial, 0x8a8f90, { id: 'creek-mullet', length: len, height: len * 0.356, width: len * 0.374 });
      this.fish.mesh.name = 'creek-mullet';
      // The scan was lit and shot out of the water: a mullet's back seen from above is a dull olive-grey.
      (this.fish.mesh.material as THREE.MeshStandardNodeMaterial).color.multiplyScalar(0.72);
      this.group.add(this.fish.mesh);
    });
    if (this.reach.oysters) {
      void first(OYSTER_MODEL).then((mesh) => {
        if (this.disposed || !mesh) return;
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        this.owned.push(g);
        this.oysterMesh = this.instanced(g, this.own(oysterMaterial(mesh.material as THREE.MeshStandardMaterial)), 900, 'creek-oysters');
        this.oysterMesh.castShadow = false;
      });
    }
    if (this.reach.crabs) {
      void first(CRAB_MODEL).then((mesh) => {
        if (this.disposed || !mesh) return;
        const g = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
        if (!g.getAttribute('color')) g.setAttribute('color', new THREE.Float32BufferAttribute(new Float32Array(g.getAttribute('position').count * 3), 3));
        const n = Math.max(1, this.crabs.length);
        this.crabState = new THREE.InstancedBufferAttribute(new Float32Array(n * 2), 2).setUsage(THREE.DynamicDrawUsage);
        this.owned.push(g);
        this.crabMesh = this.instanced(g, this.own(crabMaterial(mesh.material as THREE.MeshStandardMaterial, this.crabState)), n, 'creek-crabs');
      });
    }
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.owned.push(d);
    return d;
  }

  private instanced(g: THREE.BufferGeometry, m: THREE.Material, cap: number, name: string): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(g, m, cap);
    mesh.name = name;
    mesh.count = 0;
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.owned.push(mesh);
    return mesh;
  }

  /** Once a frame while the key is shown. */
  update(camera: THREE.Camera): void {
    const eye = camera.position;
    if (!this.loading) {
      const near = CREEK_BOXES.some(([x0, z0, x1, z1]) => Math.max(x0 - eye.x, 0, eye.x - x1) ** 2 + Math.max(z0 - eye.z, 0, eye.z - z1) ** 2 < LOAD_RANGE ** 2);
      if (!near) return;
      this.load();
    }
    const now = this.frozen ?? performance.now() / 1000;
    const dt = this.lastTime < 0 ? 0 : Math.min(0.1, Math.max(0, now - this.lastTime));
    this.lastTime = now;
    camera.updateMatrixWorld();
    const frustum = this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    if (this.lastEye.distanceToSquared(eye) > 1) {
      this.lastEye.copy(eye);
      this.nearLeaves = [];
      this.leaves.forEach((l, i) => {
        if (Math.hypot(l.x - eye.x, l.z - eye.z) < this.reach.leaves) this.nearLeaves.push(i);
      });
      this.nearCrabs = [];
      this.crabs.forEach((c, i) => {
        if (Math.hypot(c.x - eye.x, c.z - eye.z) < this.reach.crabs) this.nearCrabs.push(i);
      });
    }
    this.updateLeaves(now, frustum);
    this.updateOysters(eye, frustum);
    this.updateMullet(eye, now, dt);
    this.updateCrabs(eye, now, dt, frustum);
  }

  private readonly frustum = new THREE.Frustum();
  private readonly viewProj = new THREE.Matrix4();
  private readonly m4 = new THREE.Matrix4();
  private readonly v3 = new THREE.Vector3();
  private readonly q4 = new THREE.Quaternion();
  private readonly s3 = new THREE.Vector3();
  private readonly e3 = new THREE.Euler(0, 0, 0, 'YXZ');
  private readonly c3 = new THREE.Color();
  private readonly sphere = new THREE.Sphere();

  private updateLeaves(t: number, frustum: THREE.Frustum): void {
    const leaves = this.leafMesh;
    const pods = this.podMesh;
    if (!leaves || !pods) return;
    let [nl, np] = [0, 0];
    this.sphere.radius = 0.3;
    for (const i of this.nearLeaves) {
      const l = this.leaves[i]!;
      const p = leafPose(l, t);
      this.sphere.center.set(p.x, WATER_LEVEL, p.z);
      if (!frustum.intersectsSphere(this.sphere)) continue;
      this.v3.set(p.x, WATER_LEVEL + 0.008, p.z);
      // A leaf lies flat with a slight tilt; a propagule floats on its side.
      this.e3.set(l.kind === 3 ? 0 : Math.sin(l.phase) * 0.08, p.yaw, Math.cos(l.phase) * 0.06);
      this.q4.setFromEuler(this.e3);
      this.s3.setScalar(l.size);
      this.m4.compose(this.v3, this.q4, this.s3);
      if (l.kind === 3) pods.setMatrixAt(np++, this.m4);
      else {
        leaves.setMatrixAt(nl, this.m4);
        leaves.setColorAt(nl++, leafColour(l, this.c3));
      }
    }
    leaves.count = nl;
    pods.count = np;
    leaves.instanceMatrix.needsUpdate = true;
    pods.instanceMatrix.needsUpdate = true;
    if (leaves.instanceColor) leaves.instanceColor.needsUpdate = true;
    this.drawn.leaves = nl + np;
  }

  private updateOysters(eye: THREE.Vector3, frustum: THREE.Frustum): void {
    const mesh = this.oysterMesh;
    if (!mesh || !this.samples.length) return;
    let n = 0;
    for (let i = 0; i < this.stands.length; i++) {
      const s = this.stands[i]!;
      if (s.y > OYSTER_BAND.high || Math.hypot(s.x - eye.x, s.z - eye.z) > this.reach.oysters) continue;
      this.sphere.center.set(s.x, WATER_LEVEL, s.z);
      this.sphere.radius = 2.5 * s.scale;
      if (!frustum.intersectsSphere(this.sphere)) continue;
      for (const m of this.oystersOf(i)) if (n < mesh.instanceMatrix.count) mesh.setMatrixAt(n++, m);
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    this.drawn.oysters = n;
  }

  private readonly pose: MulletPose = { x: 0, y: 0, z: 0, yaw: 0 };

  private updateMullet(eye: THREE.Vector3, t: number, dt: number): void {
    const fish = this.fish;
    if (!fish) return;
    fish.begin();
    MULLET_SCHOOLS.forEach((s, k) => {
      const f = this.fright[k]!;
      const centre = pathAt(s.path, pathLength(s.path) / 2);
      if (Math.hypot(centre.x - eye.x, centre.z - eye.z) > this.reach.mullet + pathLength(s.path) / 2) {
        f.level = 0;
        return;
      }
      // Fright: anyone within 5 m of a fish (the camera stands in for them) sends the school off, away from them.
      let close = false;
      for (let i = 0; i < s.count && !close; i++) {
        mulletPose(s, i, t, this.pose);
        if (Math.hypot(this.pose.x - eye.x, this.pose.z - eye.z) < 5 && eye.y < WATER_LEVEL + 4 && this.frozen === null) close = true;
      }
      if (close && f.level < 0.05) {
        f.x = centre.x - eye.x;
        f.z = centre.z - eye.z;
        const l = Math.hypot(f.x, f.z) || 1;
        f.x /= l;
        f.z /= l;
      }
      f.level = close ? Math.min(1, f.level + dt * 3) : Math.max(0, f.level - dt * 0.25);
      // (Low draws every other fish: a 2,000-triangle body each, and Low keeps the key under its budget.)
      for (let i = 0; i < s.count; i += this.tier === 'low' ? 2 : 1) {
        mulletPose(s, i, t, this.pose);
        let [x, z, yaw] = [this.pose.x, this.pose.z, this.pose.yaw];
        if (f.level > 0) {
          const push = f.level * (2.5 + (i % 3));
          const [fx, fz] = [x + f.x * push, z + f.z * push];
          // Only where the water is deep enough to bolt into.
          if (depthAt(MANGROVE_KEY, fx, fz) > 0.3) {
            x = fx;
            z = fz;
            yaw = yaw + (Math.atan2(-f.x, -f.z) - yaw) * f.level;
          }
        }
        this.v3.set(x, this.pose.y - f.level * 0.12, z);
        this.e3.set(0, yaw, 0);
        this.q4.setFromEuler(this.e3);
        const size = 0.85 + ((i * 37) % 10) / 40;
        this.s3.setScalar(size * (s.length / 0.35));
        this.m4.compose(this.v3, this.q4, this.s3);
        fish.add(this.m4, t * (f.level > 0.1 ? 20 : 7) + i * 1.3, f.level > 0.1 ? 0.09 : 0.045);
      }
    });
    fish.end();
    this.drawn.mullet = fish.drawn;
  }

  private updateCrabs(eye: THREE.Vector3, t: number, dt: number, frustum: THREE.Frustum): void {
    const mesh = this.crabMesh;
    const state = this.crabState;
    if (!mesh || !state) return;
    // Each colony's fear: up fast when someone comes within 4 m of it, back down slowly once they've gone.
    const seen = new Set<number>();
    for (const i of this.nearCrabs) {
      const c = this.crabs[i]!;
      if (Math.hypot(c.x - eye.x, c.z - eye.z) < 4 && eye.y < c.y + 3 && this.frozen === null) seen.add(c.colony);
    }
    const touched = new Set(this.nearCrabs.map((i) => this.crabs[i]!.colony));
    for (const k of touched) this.colonyFear[k] = seen.has(k) ? Math.min(1, this.colonyFear[k]! + dt * 2.5) : Math.max(0, this.colonyFear[k]! - dt * 0.12);
    let n = 0;
    this.sphere.radius = 0.4;
    for (const i of this.nearCrabs) {
      const c = this.crabs[i]!;
      const fear = this.colonyFear[c.colony]!;
      this.sphere.center.set(c.x, c.y, c.z);
      if (!frustum.intersectsSphere(this.sphere)) continue;
      // Gone right down the burrow: not drawn.
      if (fear > 0.97) continue;
      const shuffle = crabShuffle(c.phase, t);
      const [sx, sz] = [Math.cos(c.yaw), -Math.sin(c.yaw)];
      // Its run to the burrow: quick and sideways (it turns side-on to the burrow as it goes).
      const run = Math.min(1, fear * 1.6);
      const ease = run * run * (3 - 2 * run);
      const x = c.x + sx * shuffle.side * (1 - ease) + (c.bx - c.x) * ease;
      const z = c.z + sz * shuffle.side * (1 - ease) + (c.bz - c.z) * ease;
      const sink = Math.max(0, (fear - 0.6) / 0.37) * 0.075;
      const y = c.y + (c.by - c.y) * ease - sink;
      const toBurrow = Math.atan2(c.bx - c.x, c.bz - c.z) + Math.PI / 2;
      this.e3.set(0, c.yaw + (toBurrow - c.yaw) * ease, 0);
      this.q4.setFromEuler(this.e3);
      this.v3.set(x, y, z);
      this.s3.setScalar(0.8 + ((i * 53) % 10) / 25);
      this.m4.compose(this.v3, this.q4, this.s3);
      mesh.setMatrixAt(n, this.m4);
      state.setXY(n, c.phase, shuffle.moving || (fear > 0.02 && fear < 0.6) ? 1 : 0);
      n++;
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    state.needsUpdate = true;
    this.drawn.crabs = n;
  }

  dispose(): void {
    this.disposed = true;
    this.fish?.dispose();
    this.fish = null;
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}

/** A leaf's colour: fresh green, yellowed, or brown going to black, a little different each leaf. */
export function leafColour(l: FloatingLeaf, out: THREE.Color): THREE.Color {
  const v = (Math.sin(l.phase * 7.3) + 1) / 2;
  if (l.kind === 0) return out.setRGB(0.06 + v * 0.03, 0.13 + v * 0.04, 0.03);
  if (l.kind === 1) return out.setRGB(0.42 + v * 0.12, 0.3 + v * 0.1, 0.04);
  return out.setRGB(0.13 + v * 0.1, 0.07 + v * 0.05, 0.03);
}

