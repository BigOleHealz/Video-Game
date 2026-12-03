import * as THREE from 'three/webgpu';
import { dot, float, Fn, instancedDynamicBufferAttribute, mix, mx_noise_float, mx_worley_noise_float, normalGeometry, normalLocal, normalWorld, positionGeometry, sin, smoothstep, texture, uv, vec3 } from 'three/tsl';
import { createRng, goliathFits, goliathPathClear, goliaths, WATER_LEVEL, waterClarity, type Goliath, type GoliathStation, type Land } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { unitFish } from '../reef-fish';
import { SEE_THROUGH } from '../underwater';
import { causticLight, throughWater } from './water-light';

/**
 * Goliath groupers on the wrecks (shared goliaths.ts places them and their stations). Each hangs nearly still in the
 * lee of the steel with its tail barely moving, drifts to another of its stations every half minute or so, turns and
 * edges over to look a diver over, and bolts with a hard sweep of its tail when one crowds it.
 *
 * The body is the reef's grouper scan (fish/grouper, already loaded for the spearfishing schools near the wrecks),
 * scaled to two metres and more, its head broadened, and repainted in the shader: the scan is a red-spotted Hong Kong
 * grouper, so only its shading is kept and the goliath's olive-brown, its mottling, faint oblique bars and the small
 * dark spots on its head and fins are laid over it. One instanced draw for every grouper drawn.
 */

export interface GoliathQuality {
  range: number;
  /** Groupers drawn at once (the nearest). */
  max: number;
  fromAbove: boolean;
}

export function goliathQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): GoliathQuality {
  if (tier === 'low') return { range: 24, max: 1, fromAbove: false };
  if (tier === 'medium') return { range: 32, max: 2, fromAbove: refraction };
  return { range: 42, max: 4, fromAbove: refraction };
}

/** The manifest id of the body (the spearfishing grouper's). */
export const GOLIATH_MODEL = 'fish/grouper';
/** Body depth and width as shares of its length: a heavy, deep fish. */
const DEPTH = 0.36;
const WIDTH = 0.27;

export const GoliathState = { Hover: 0, Cruise: 1, Curious: 2, Bolt: 3 } as const;
export type GoliathState = (typeof GoliathState)[keyof typeof GoliathState];

export interface GoliathMind {
  state: GoliathState;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Nose up (+) or down, radians. */
  pitch: number;
  speed: number;
  /** The station it's at or heading for. */
  station: number;
  /** Seconds in this state, and how long it means to hover. */
  t: number;
  dwell: number;
  /** Seconds left before it will be curious again (after a bolt, or after looking a while). */
  wary: number;
  /** Tail beat: phase (radians) and sweep (share of its length), eased. */
  phase: number;
  sweep: number;
}

/** A diver this close (m) to its middle makes it bolt; within CURIOUS it turns and edges over; it keeps STAND_OFF. */
export const SPOOK = 2.1;
export const CURIOUS = 9;
export const STAND_OFF = 3.4;
/** Speeds (m/s): drifting between stations, edging over, bolting. */
const CRUISE = 0.42;
const EDGE = 0.3;
export const BOLT_SPEED = 1.9;
const BOLT_TIME = 2.6;
/** It edges no further than this from the station it left (m). */
const LEASH = 6;

export function newGoliathMind(g: Goliath, rand: () => number): GoliathMind {
  const s = g.stations[0]!;
  return { state: GoliathState.Hover, x: s.x, y: s.y, z: s.z, yaw: s.yaw, pitch: 0, speed: 0, station: 0, t: 0, dwell: 8 + rand() * 20, wary: 0, phase: rand() * 6, sweep: 0.02 };
}

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Yaw that faces from (x, z) to (tx, tz): 0 faces -Z. */
const yawTo = (x: number, z: number, tx: number, tz: number): number => Math.atan2(-(tx - x), -(tz - z));

/**
 * One step of a grouper's mind. `diver` is the nearest diver (or null); `fits` says whether its body fits at a point
 * (clear of steel and sand) and `clear` whether a straight swim between two points is. Returns true on the frame it bolts.
 */
export function stepGoliath(
  g: Goliath,
  m: GoliathMind,
  dt: number,
  diver: { x: number; y: number; z: number } | null,
  rand: () => number,
  fits: (x: number, y: number, z: number) => boolean,
  clear: (a: GoliathStation, b: GoliathStation) => boolean,
): boolean {
  if (dt <= 0) return false;
  m.t += dt;
  m.wary = Math.max(0, m.wary - dt);
  const d = diver ? Math.hypot(diver.x - m.x, diver.y - m.y, diver.z - m.z) : Infinity;
  const here: GoliathStation = { x: m.x, y: m.y, z: m.z, yaw: m.yaw };
  let bolted = false;
  // The station farthest from the diver it can reach from here.
  const escape = (): number => {
    let best = -1;
    let far = -Infinity;
    g.stations.forEach((s, i) => {
      const away = diver ? Math.hypot(s.x - diver.x, s.z - diver.z) : 0;
      if (away > far && clear(here, s)) {
        far = away;
        best = i;
      }
    });
    return best;
  };
  if (m.state !== GoliathState.Bolt && d < SPOOK) {
    const to = escape();
    if (to >= 0) {
      m.state = GoliathState.Bolt;
      m.station = to;
      m.t = 0;
      m.wary = 14;
      bolted = true;
    }
  }
  if ((m.state === GoliathState.Hover || m.state === GoliathState.Cruise) && d < CURIOUS && m.wary <= 0) {
    m.state = GoliathState.Curious;
    m.t = 0;
  }
  // Where it wants to be, which way it wants to face, and how fast it may go.
  const home = g.stations[m.station]!;
  let tx = home.x;
  let ty = home.y;
  let tz = home.z;
  let face = home.yaw;
  let top = CRUISE;
  let turnRate = 0.45;
  switch (m.state) {
    case GoliathState.Hover: {
      top = 0.12;
      if (m.t > m.dwell && g.stations.length > 1) {
        const next = (m.station + 1 + Math.floor(rand() * (g.stations.length - 1))) % g.stations.length;
        if (clear(here, g.stations[next]!)) {
          m.station = next;
          m.state = GoliathState.Cruise;
          m.t = 0;
        } else m.t = 0;
      }
      break;
    }
    case GoliathState.Cruise: {
      face = yawTo(m.x, m.z, tx, tz);
      if (Math.hypot(tx - m.x, ty - m.y, tz - m.z) < 0.9) {
        m.state = GoliathState.Hover;
        m.t = 0;
        m.dwell = 18 + rand() * 22;
      }
      break;
    }
    case GoliathState.Curious: {
      if (!diver || d > CURIOUS + 2 || m.t > 28) {
        // Seen enough: back to its station, and not curious again for a while.
        m.wary = m.t > 28 ? 25 : 4;
        m.state = GoliathState.Cruise;
        m.t = 0;
        break;
      }
      face = yawTo(m.x, m.z, diver.x, diver.z);
      turnRate = 0.6;
      top = EDGE;
      // A point STAND_OFF short of the diver, kept on a leash round its station.
      const k = Math.max(0, d - STAND_OFF) / Math.max(d, 1e-3);
      tx = m.x + (diver.x - m.x) * k;
      ty = m.y + Math.max(-1, Math.min(1, diver.y - m.y)) * k;
      tz = m.z + (diver.z - m.z) * k;
      const lx = tx - home.x;
      const lz = tz - home.z;
      const l = Math.hypot(lx, lz);
      if (l > LEASH) {
        tx = home.x + (lx / l) * LEASH;
        tz = home.z + (lz / l) * LEASH;
      }
      break;
    }
    case GoliathState.Bolt: {
      face = yawTo(m.x, m.z, tx, tz);
      turnRate = 2.2;
      top = BOLT_SPEED * (1 - 0.7 * Math.min(1, m.t / BOLT_TIME));
      if (m.t > BOLT_TIME && Math.hypot(tx - m.x, ty - m.y, tz - m.z) < 1.2) {
        m.state = GoliathState.Hover;
        m.t = 0;
        m.dwell = 20 + rand() * 20;
      }
      break;
    }
  }
  // Turn (slowly: a goliath is a barge), then go forward along the way it faces, slowing as it nears the point.
  const dist = Math.hypot(tx - m.x, tz - m.z);
  const want = m.state === GoliathState.Hover && dist > 0.6 ? yawTo(m.x, m.z, tx, tz) : face;
  const turn = wrap(want - m.yaw);
  m.yaw = wrap(m.yaw + Math.sign(turn) * Math.min(Math.abs(turn), turnRate * dt));
  const facing = Math.max(0, Math.cos(turn));
  const goal = Math.min(top, dist * 0.5) * (m.state === GoliathState.Bolt ? 1 : facing);
  m.speed += (goal - m.speed) * Math.min(1, dt * (m.state === GoliathState.Bolt ? 3 : 0.8));
  const vy = Math.max(-0.25, Math.min(0.25, (ty - m.y) * 0.4));
  const nx = m.x - Math.sin(m.yaw) * m.speed * dt;
  const nz = m.z - Math.cos(m.yaw) * m.speed * dt;
  const ny = m.y + vy * dt;
  if (fits(nx, ny, nz)) {
    m.x = nx;
    m.y = ny;
    m.z = nz;
  } else {
    // Blocked by the steel: stop, and head for a station it can reach in a straight line.
    m.speed = 0;
    if (m.state !== GoliathState.Hover) {
      const to = escape();
      if (to >= 0) m.station = to;
      if (m.state === GoliathState.Curious) {
        m.state = GoliathState.Cruise;
        m.wary = 8;
      }
      m.t = 0;
    }
  }
  m.pitch += (Math.atan2(vy, Math.max(0.3, m.speed)) * 0.6 - m.pitch) * Math.min(1, dt * 1.5);
  // Tail: a slow scull at rest, a long sweep cruising, a hard beat bolting.
  const sweep = m.state === GoliathState.Bolt ? 0.13 : 0.022 + m.speed * 0.09;
  m.sweep += (sweep - m.sweep) * Math.min(1, dt * 3);
  m.phase += dt * (m.state === GoliathState.Bolt ? 11 : 2.2 + m.speed * 6);
  return bolted;
}

/** The goliath's skin over the scan's own shading: olive and brown, mottled, with faint bars and dark spots up front. */
function goliathMaterial(base: THREE.MeshStandardMaterial | null, rows: THREE.InstancedBufferAttribute[], state: THREE.InstancedBufferAttribute): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.62, metalness: 0 });
  m.name = 'goliath-grouper';
  if (base) {
    m.transparent = base.transparent;
    m.alphaTest = base.alphaTest;
    m.side = base.side;
  }
  const r0 = instancedDynamicBufferAttribute(rows[0]!, 'vec4' as const);
  const r1 = instancedDynamicBufferAttribute(rows[1]!, 'vec4' as const);
  const r2 = instancedDynamicBufferAttribute(rows[2]!, 'vec4' as const);
  const st = instancedDynamicBufferAttribute(state, 'vec4' as const);
  m.positionNode = Fn(() => {
    const p = positionGeometry;
    const t = p.z.add(0.5); // 0 at the nose, 1 at the tail
    // A broad flat head: wider in front, a little less deep.
    const head = float(1).sub(smoothstep(0.05, 0.5, t));
    const wide = head.mul(0.22).add(1);
    const sway = smoothstep(0.25, 1, t).pow(1.7).add(0.06);
    const bend = sway.mul(st.y).mul(sin(st.x.sub(t.mul(3.6))));
    // Size: the instance's length in st.z.
    const len = st.z;
    const local = vec3(p.x.mul(WIDTH).mul(wide).add(bend), p.y.mul(DEPTH).mul(head.mul(-0.06).add(1)), p.z).mul(len);
    const n = normalGeometry.div(vec3(WIDTH, DEPTH, 1)).normalize();
    normalLocal.assign(vec3(dot(r0.xyz, n), dot(r1.xyz, n), dot(r2.xyz, n)).normalize());
    return vec3(dot(r0.xyz, local).add(r0.w), dot(r1.xyz, local).add(r1.w), dot(r2.xyz, local).add(r2.w));
  })();
  const p = positionGeometry;
  const t = p.z.add(0.5);
  const seed = st.w;
  // The scan's own light and shade (its red spots read as a little darker), kept for the form.
  const scan = base?.map ? texture(base.map, uv()).rgb : vec3(0.5);
  const lum = dot(scan, vec3(0.3, 0.59, 0.11)).mul(1.6).clamp(0.25, 1);
  const dark = vec3(0.085, 0.066, 0.032);
  const mid = vec3(0.25, 0.2, 0.09);
  const pale = vec3(0.42, 0.35, 0.18);
  // Mottling: big soft blotches and finer marbling.
  const q = p.mul(vec3(1.4, 2.2, 1)).add(vec3(seed.mul(9), seed.mul(5), 0));
  const blotch = mx_noise_float(q.mul(4.5)).mul(0.5).add(mx_noise_float(q.mul(11)).mul(0.25));
  // Four or five irregular bars slanting back and down over the flank, faint, as on a big adult.
  const bar = smoothstep(0.35, 0.9, sin(t.mul(28).add(p.y.mul(9)).add(mx_noise_float(q.mul(3)).mul(2.2))));
  const flank = smoothstep(-0.25, 0.15, p.y).mul(smoothstep(0.08, 0.2, t)).mul(float(1).sub(smoothstep(0.78, 0.9, t)));
  // Small dark spots on the head and the fins.
  const spotZone = float(1).sub(smoothstep(0.22, 0.34, t)).max(smoothstep(0.82, 0.9, t)).max(smoothstep(0.32, 0.42, p.y.abs()));
  const spots = float(1).sub(smoothstep(0.06, 0.13, mx_worley_noise_float(p.mul(vec3(26, 34, 30)).add(seed.mul(17))))).mul(spotZone);
  const belly = smoothstep(0.0, -0.32, p.y);
  let col = mix(dark, mid, blotch.add(0.55).clamp(0, 1));
  col = mix(col, pale, belly.mul(0.55));
  col = col.mul(float(1).sub(bar.mul(flank).mul(0.45)));
  col = mix(col, dark.mul(0.6), spots.mul(0.75));
  col = col.mul(lum);
  m.colorNode = throughWater(col);
  m.emissiveNode = causticLight(0.55).mul(col).mul(normalWorld.y.max(0));
  return m;
}

const matrix = new THREE.Matrix4();
const position = new THREE.Vector3();
const quaternion = new THREE.Quaternion();
const euler = new THREE.Euler(0, 0, 0, 'YXZ');
const ONE = new THREE.Vector3(1, 1, 1);

export class GoliathView {
  readonly group = new THREE.Group();
  readonly all: readonly Goliath[];
  readonly minds: GoliathMind[];
  private mesh?: THREE.Mesh;
  private geometry?: THREE.InstancedBufferGeometry;
  private material?: THREE.MeshStandardNodeMaterial;
  private rows: THREE.InstancedBufferAttribute[] = [];
  private state?: THREE.InstancedBufferAttribute;
  private loading = false;
  private disposed = false;
  private rng = createRng(0x60a2);
  private readonly fits: ((x: number, y: number, z: number) => boolean)[];
  private readonly clear: ((a: GoliathStation, b: GoliathStation) => boolean)[];
  /** Holds every grouper still (screenshots). */
  frozen = false;
  drawn = 0;
  /** Called when a grouper bolts: where (for a boom, a puff of silt). */
  onBolt: ((x: number, y: number, z: number) => void) | null = null;

  constructor(
    lands: readonly Land[],
    private readonly assets: AssetLibrary | null,
    private readonly quality: GoliathQuality,
  ) {
    this.group.name = 'goliath-groupers';
    this.group.visible = false;
    this.all = goliaths(lands);
    this.minds = this.all.map((g) => newGoliathMind(g, () => this.rng.next()));
    this.fits = this.all.map((g) => (x, y, z) => goliathFits(lands, x, y, z, g.length, g.site === 'wreck'));
    this.clear = this.all.map((g) => (a, b) => goliathPathClear(lands, a, b, g.length, g.site === 'wreck'));
  }

  /** Where grouper `i` is and what it's doing (tests, debug, aiming a screenshot). */
  stateOf(i: number): { x: number; y: number; z: number; yaw: number; state: GoliathState; length: number } | null {
    const m = this.minds[i];
    const g = this.all[i];
    return m && g ? { x: m.x, y: m.y, z: m.z, yaw: m.yaw, state: m.state, length: g.length } : null;
  }

  /** Puts grouper `i` at (x, y, z) facing `yaw` (debug, screenshots). */
  place(i: number, x: number, y: number, z: number, yaw: number): void {
    const m = this.minds[i];
    if (!m) return;
    Object.assign(m, { x, y, z, yaw, speed: 0, state: GoliathState.Hover, t: 0 });
  }

  update(dt: number, camera: THREE.Camera, divers: readonly { x: number; y: number; z: number }[]): void {
    const c = camera.position;
    const range = this.quality.range;
    const step = this.frozen ? 0 : Math.min(0.1, Math.max(0, dt));
    const near = this.all.some((g) => g.stations.some((s) => (s.x - c.x) ** 2 + (s.z - c.z) ** 2 < (range + 15) ** 2));
    const under = c.y < WATER_LEVEL;
    const visible = near && (under || (this.quality.fromAbove && c.y < WATER_LEVEL + 30 && waterClarity(c.x, c.z) > SEE_THROUGH));
    this.group.visible = visible;
    this.drawn = 0;
    if (!near) return;
    const ranked: { i: number; d: number }[] = [];
    this.all.forEach((g, i) => {
      const m = this.minds[i]!;
      const d = Math.hypot(m.x - c.x, m.y - c.y, m.z - c.z);
      if (d > range + 15) return;
      let diver: { x: number; y: number; z: number } | null = null;
      let best = Infinity;
      for (const p of divers) {
        const e = Math.hypot(p.x - m.x, p.y - m.y, p.z - m.z);
        if (e < best && p.y < WATER_LEVEL + 0.5) {
          best = e;
          diver = p;
        }
      }
      if (stepGoliath(g, m, step, diver, () => this.rng.next(), this.fits[i]!, this.clear[i]!)) this.onBolt?.(m.x, m.y, m.z);
      if (d < range) ranked.push({ i, d });
    });
    if (!visible || !ranked.length) return;
    if (!this.mesh) {
      this.load();
      return;
    }
    ranked.sort((a, b) => a.d - b.d);
    const show = ranked.slice(0, this.quality.max);
    show.forEach(({ i }, k) => {
      const m = this.minds[i]!;
      const g = this.all[i]!;
      position.set(m.x, m.y, m.z);
      // A slight roll into a turn would need the last yaw; a slow fish barely banks, so pitch only.
      quaternion.setFromEuler(euler.set(m.pitch, m.yaw, 0));
      const e = matrix.compose(position, quaternion, ONE).elements;
      for (let r = 0; r < 3; r++) this.rows[r]!.setXYZW(k, e[r]!, e[r + 4]!, e[r + 8]!, e[r + 12]!);
      this.state!.setXYZW(k, m.phase, m.sweep, g.length, g.seed);
    });
    this.drawn = show.length;
    this.geometry!.instanceCount = show.length;
    for (const a of [...this.rows, this.state!]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, show.length * 4);
      a.needsUpdate = true;
    }
  }

  private load(): void {
    if (this.loading || this.disposed) return;
    this.loading = true;
    const build = (source: THREE.BufferGeometry, base: THREE.MeshStandardMaterial | null): void => {
      if (this.disposed) return;
      const cap = Math.max(1, Math.min(this.all.length, this.quality.max));
      this.rows = [0, 1, 2].map(() => new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage));
      this.state = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(THREE.DynamicDrawUsage);
      const g = new THREE.InstancedBufferGeometry();
      g.setAttribute('position', source.getAttribute('position'));
      if (!source.getAttribute('normal')) source.computeVertexNormals();
      g.setAttribute('normal', source.getAttribute('normal'));
      if (source.getAttribute('uv')) g.setAttribute('uv', source.getAttribute('uv'));
      g.setIndex(source.getIndex());
      g.setAttribute('gRow0', this.rows[0]!);
      g.setAttribute('gRow1', this.rows[1]!);
      g.setAttribute('gRow2', this.rows[2]!);
      g.setAttribute('gState', this.state);
      g.instanceCount = 0;
      g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1e6);
      this.geometry = g;
      this.material = goliathMaterial(source.getAttribute('uv') ? base : null, this.rows, this.state);
      const mesh = new THREE.Mesh(g, this.material);
      mesh.name = 'goliath-grouper';
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.mesh = mesh;
      this.group.add(mesh);
    };
    const assets = this.assets;
    if (!assets?.has(GOLIATH_MODEL)) {
      build(new THREE.SphereGeometry(0.5, 16, 10), null);
      return;
    }
    void assets
      .gltf(GOLIATH_MODEL)
      .then((gltf) => {
        let source: THREE.Mesh | null = null;
        gltf.scene.traverse((o) => {
          if (!source && (o as THREE.Mesh).isMesh) source = o as THREE.Mesh;
        });
        if (!source) throw new Error('grouper model has no mesh');
        const mesh = source as THREE.Mesh;
        build(unitFish(mesh), mesh.material as THREE.MeshStandardMaterial);
      })
      .catch((e: unknown) => {
        console.warn('goliath grouper failed to load', e);
        build(new THREE.SphereGeometry(0.5, 16, 10), null);
      });
  }

  dispose(): void {
    this.disposed = true;
    this.geometry?.dispose();
    this.material?.dispose();
    this.group.clear();
  }
}
