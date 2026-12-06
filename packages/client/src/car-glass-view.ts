import * as THREE from 'three/webgpu';
import { createRng, paneLevel, PANES, Pane, SHATTERED, toCarFrame, traceCar, type CarCabin, type Ray, type ShotEvent } from '@game/shared';
import type { CarPose } from './car-fleet';
import type { QualityTier } from './quality';

/**
 * Car windows, drawn broken: where a round holed a pane a bullet hole with a star of cracks sits on the glass, a second
 * round spreads a spider web, and a pane the server says is gone stops drawing (car-fleet.ts hides it) and drops a
 * shower of tempered-glass pebbles. Blood from someone shot at the wheel spatters the glass behind them. The server
 * sends only how broken each pane is (shared car-glass.ts) and which car a round went into; where the holes sit is
 * this client's (traced from the round where it can be, seeded from the car and pane where it can't).
 */

export interface CarGlassFx {
  /** Crack and blood marks alive at once (oldest go first). */
  marks: number;
  /** Pebbles a pane throws when it goes, pebbles alive at once, and seconds they lie in the road. */
  shards: number;
  maxShards: number;
  life: number;
}

export const CAR_GLASS_FX: Record<QualityTier, CarGlassFx> = {
  low: { marks: 48, shards: 14, maxShards: 84, life: 8 },
  medium: { marks: 96, shards: 24, maxShards: 192, life: 12 },
  high: { marks: 160, shards: 30, maxShards: 300, life: 16 },
};

/** A bullet hole's star, and a spider web's span (m across). */
const HOLE_SIZE = 0.2;
const WEB_SIZE = 0.62;
const BLOOD_SIZE = 0.5;
/** Marks sit this far off the glass (out for cracks, in for blood), so they don't fight it for depth. */
const LIFT = 0.012;
const GRAVITY = 9.8;
const UP = new THREE.Vector3(0, 1, 0);
/** Height of the road's surface over a car's ground point (asphalt is laid 2 cm proud of the ground). */
const ROAD_TOP = 0.022;
/** Tempered glass in the road reads as a pale green-grey fleck: lit by the sun or a street light, never by itself. */
export const PEBBLE_COLOR = 0x8ea5a1;

/**
 * One tempered-glass nugget, 1 across: a flat, irregular six-sided chip about 0.4 thick with faceted (unsmoothed) faces,
 * lying on its face at rest. Seeded, so every client draws the same chip.
 */
export function pebbleGeometry(): THREE.BufferGeometry {
  const rng = createRng(4127);
  const rim: [number, number][] = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2 + (rng.next() - 0.5) * 0.6;
    const r = 0.38 + rng.next() * 0.14;
    rim.push([Math.cos(a) * r, Math.sin(a) * r * 0.85]);
  }
  const h = 0.2;
  const pos: number[] = [];
  const tri = (a: number[], b: number[], c: number[]) => pos.push(...a, ...b, ...c);
  for (let i = 0; i < 6; i++) {
    const [ax, az] = rim[i]!;
    const [bx, bz] = rim[(i + 1) % 6]!;
    // Top (slightly domed so it catches light at more angles), bottom, and the edge.
    tri([0, h * 1.25, 0], [bx, h, bz], [ax, h, az]);
    tri([0, -h, 0], [ax, -h, az], [bx, -h, bz]);
    tri([ax, h, az], [bx, h, bz], [bx, -h, bz]);
    tri([ax, h, az], [bx, -h, bz], [ax, -h, az]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/** A point on a pane in the car's frame (`u` across it, `v` up it, both 0..1), and the pane's outward normal. */
export function panePoint(c: CarCabin, pane: number, u: number, v: number): { p: [number, number, number]; n: [number, number, number] } {
  const y = c.belt + (0.12 + v * 0.76) * (c.roof - c.belt);
  const k = (y - c.belt) / (c.roof - c.belt);
  const frontZ = c.frontLow + (c.frontHigh - c.frontLow) * k;
  const rearZ = c.rearLow + (c.rearHigh - c.rearLow) * k;
  const dy = c.roof - c.belt;
  if (pane === Pane.Windscreen || pane === Pane.Rear) {
    const front = pane === Pane.Windscreen;
    const dz = front ? c.frontHigh - c.frontLow : c.rearHigh - c.rearLow;
    const l = Math.hypot(dy, dz);
    const x = (u * 2 - 1) * c.halfWidth * (0.82 - 0.22 * k);
    return front ? { p: [x, y, frontZ], n: [0, dz / l, -dy / l] } : { p: [x, y, rearZ], n: [0, -dz / l, dy / l] };
  }
  const left = pane === Pane.FrontLeft || pane === Pane.RearLeft;
  const front = pane === Pane.FrontLeft || pane === Pane.FrontRight;
  const z0 = front ? frontZ + 0.08 : c.split + 0.06;
  const z1 = front ? c.split - 0.06 : rearZ - 0.08;
  return { p: [left ? -c.halfWidth : c.halfWidth, y, z0 + (z1 - z0) * (0.12 + u * 0.76)], n: [left ? -1 : 1, 0, 0] };
}

/**
 * How a splat on a pane facing `n` is smeared by a round flying along `d` (both unit, in the car's frame): the longer
 * the slant, the longer the smear, in the direction the round was travelling over the glass (`spin` is the angle the
 * mark's long axis is turned by, as the mark's own frame has it: its x axis is `setFromUnitVectors(z, n)` of x).
 */
export function splatShape(n: readonly [number, number, number], d: readonly [number, number, number]): { stretch: number; spin: number } {
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(n[0], n[1], n[2]));
  const ex = new THREE.Vector3(1, 0, 0).applyQuaternion(q);
  const ey = new THREE.Vector3(0, 1, 0).applyQuaternion(q);
  const dn = d[0] * n[0] + d[1] * n[1] + d[2] * n[2];
  const t = new THREE.Vector3(d[0] - dn * n[0], d[1] - dn * n[1], d[2] - dn * n[2]);
  return { stretch: Math.min(2.8, 1 / Math.max(Math.abs(dn), 0.36)), spin: t.lengthSq() < 1e-8 ? 0 : Math.atan2(t.dot(ey), t.dot(ex)) };
}

/** How each pane's level moved between two glass words: the panes that went up, and by how much. */
export function glassChanges(before: number, after: number): { pane: number; from: number; to: number }[] {
  const out: { pane: number; from: number; to: number }[] = [];
  for (let pane = 0; pane < PANES; pane++) {
    const from = paneLevel(before, pane);
    const to = paneLevel(after, pane);
    if (from !== to) out.push({ pane, from, to });
  }
  return out;
}

interface Mark {
  car: number;
  pane: number;
  blood: boolean;
  /** In the car's frame: where, facing which way, how big, turned how far about the normal. */
  p: [number, number, number];
  n: [number, number, number];
  size: number;
  spin: number;
  /** Stretched along its spin by this much (a round coming in at a slant smears its spatter). */
  stretch?: number;
}

interface Pebble {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  floor: number;
  spin: number;
  angle: number;
  s: number;
  /** Which way it lies once it's down. */
  yaw: number;
  age: number;
  resting: boolean;
}

/** A car as the snapshot has it: enough to trace a round against and to read its glass. */
export interface GlassCar {
  id: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
  police?: boolean;
  glass?: number;
}

/** A bullet hole's star of cracks (or a spider web), white on clear. `weight` thickens the lines and the crushed ring, for glass seen from further off. */
export function crackTexture(seed: number, web: boolean, weight = 1): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  // A test's stand-in document can hand back a canvas with no 2D context.
  const g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!g) return null;
  const rng = createRng(seed);
  const r = () => rng.next();
  const c = size / 2;
  g.lineCap = 'round';
  const rays = web ? 16 + Math.floor(r() * 6) : 7 + Math.floor(r() * 4);
  const reach = web ? c - 4 : c - 10;
  const spokes: { a: number; pts: [number, number][] }[] = [];
  for (let i = 0; i < rays; i++) {
    const a = (i / rays) * Math.PI * 2 + (r() - 0.5) * 0.35;
    const len = reach * (web ? 0.65 + r() * 0.35 : 0.4 + r() * 0.6);
    const pts: [number, number][] = [];
    let ang = a;
    for (let d = 5; d <= len; d += 7 + r() * 6) {
      ang += (r() - 0.5) * 0.18;
      pts.push([c + Math.cos(ang) * d, c + Math.sin(ang) * d]);
    }
    spokes.push({ a, pts });
    const width = (1.6 - Math.min(0.9, len / reach)) * weight;
    const alpha = 0.75 + r() * 0.2;
    const line = () => {
      g.beginPath();
      g.moveTo(c, c);
      for (const [x, y] of pts) g.lineTo(x, y);
      g.stroke();
    };
    // Heavier marks (window glass, seen from further off) get a dark edge under the white so they read on pale glass too.
    if (weight > 1) {
      g.strokeStyle = `rgba(28,36,40,${alpha * 0.6})`;
      g.lineWidth = width * 1.9;
      line();
    }
    g.strokeStyle = `rgba(236,244,248,${alpha})`;
    g.lineWidth = width;
    line();
  }
  if (web) {
    // Rings: each a run of short chords between neighbouring spokes, bowed in a little, some missing.
    for (const ringR of [0.16, 0.3, 0.47, 0.66, 0.84]) {
      g.lineWidth = 0.9 * weight;
      g.strokeStyle = 'rgba(232,240,246,0.7)';
      for (let i = 0; i < spokes.length; i++) {
        if (r() < 0.22) continue;
        const a0 = spokes[i]!.a;
        const a1 = spokes[(i + 1) % spokes.length]!.a + (i + 1 === spokes.length ? Math.PI * 2 : 0);
        const rr = reach * ringR * (0.92 + r() * 0.16);
        const mid = (a0 + a1) / 2;
        g.beginPath();
        g.moveTo(c + Math.cos(a0) * rr, c + Math.sin(a0) * rr);
        g.quadraticCurveTo(c + Math.cos(mid) * rr * 0.9, c + Math.sin(mid) * rr * 0.9, c + Math.cos(a1) * rr, c + Math.sin(a1) * rr);
        g.stroke();
      }
    }
  }
  // The hole: crushed white glass round a dark core.
  const ring = (web ? 16 : 13) * Math.sqrt(weight);
  const crush = g.createRadialGradient(c, c, 2, c, c, ring);
  crush.addColorStop(0, 'rgba(250,252,255,0.95)');
  crush.addColorStop(0.6, 'rgba(235,242,248,0.6)');
  crush.addColorStop(1, 'rgba(235,242,248,0)');
  g.fillStyle = crush;
  g.beginPath();
  g.arc(c, c, ring, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(18,18,20,0.95)';
  g.beginPath();
  g.arc(c, c, 3.6 * Math.sqrt(weight), 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function bloodTexture(seed: number): THREE.Texture | null {
  if (typeof document === 'undefined') return null;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  // A test's stand-in document can hand back a canvas with no 2D context.
  const g = typeof canvas.getContext === 'function' ? canvas.getContext('2d') : null;
  if (!g) return null;
  const rng = createRng(seed);
  const r = () => rng.next();
  const c = size / 2;
  g.fillStyle = 'rgba(96,6,6,0.92)';
  g.beginPath();
  g.arc(c, c, 14, 0, Math.PI * 2);
  g.fill();
  // Droplets thrown out from the middle, bigger near it; a few runs down the glass.
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2;
    const d = 8 + Math.pow(r(), 0.7) * (c - 10);
    const rad = Math.max(0.8, 6 * (1 - d / c) * r() + 0.6);
    g.fillStyle = `rgba(${80 + Math.floor(r() * 40)},${4 + Math.floor(r() * 8)},6,${0.75 + r() * 0.2})`;
    g.beginPath();
    g.ellipse(c + Math.cos(a) * d, c + Math.sin(a) * d, rad * (1 + r()), rad, a, 0, Math.PI * 2);
    g.fill();
  }
  for (let i = 0; i < 4; i++) {
    const x = c + (r() - 0.5) * 30;
    g.fillStyle = 'rgba(88,5,5,0.85)';
    g.fillRect(x, c, 2 + r() * 2, 20 + r() * 34);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class CarGlassView {
  readonly group = new THREE.Group();
  private fx: CarGlassFx;
  private marks: Mark[] = [];
  private nextMark = 0;
  /** The glass word each car had at the last snapshot. */
  private known = new Map<number, number>();
  private holes: THREE.InstancedMesh;
  private webs: THREE.InstancedMesh;
  private bloodMesh: THREE.InstancedMesh;
  private pebbleMesh: THREE.InstancedMesh;
  private pebbles: Pebble[] = [];
  private nextPebble = 0;
  private owned: { dispose(): void }[] = [];
  private m = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private v = new THREE.Vector3();
  private n = new THREE.Vector3();
  private s = new THREE.Vector3();
  private z = new THREE.Vector3(0, 0, 1);
  private dummy = new THREE.Object3D();
  private axis = new THREE.Vector3(0.6, 0.8, 0.2).normalize();

  constructor(
    tier: QualityTier,
    /** The fleet's body matrix, so marks ride on the car exactly as it's drawn. */
    private bodyMatrix: (car: CarPose, out: THREE.Matrix4) => THREE.Matrix4,
    /** The glasshouse a car is drawn with (its style's). */
    private cabinOf: (car: { id: number; police?: boolean }) => CarCabin,
  ) {
    this.group.name = 'car-glass';
    this.fx = CAR_GLASS_FX[tier];
    const plane = new THREE.PlaneGeometry(1, 1);
    this.owned.push(plane);
    const decal = (map: THREE.Texture | null, name: string, lit: boolean): THREE.InstancedMesh => {
      const material = lit
        ? new THREE.MeshStandardNodeMaterial({ map, color: 0xffffff, roughness: 0.25, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 })
        : new THREE.MeshStandardNodeMaterial({ map, color: 0xffffff, roughness: 0.4, metalness: 0, transparent: true, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 });
      material.name = name;
      if (map) this.owned.push(map);
      this.owned.push(material);
      const mesh = new THREE.InstancedMesh(plane, material, this.fx.marks);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.name = name;
      this.group.add(mesh);
      return mesh;
    };
    this.holes = decal(crackTexture(11, false), 'car-glass:holes', true);
    this.webs = decal(crackTexture(23, true), 'car-glass:webs', true);
    this.bloodMesh = decal(bloodTexture(5), 'car-glass:blood', false);
    // Tempered glass breaks into small, flat, irregular nuggets. Nothing on them is self-lit: the glints come from the
    // sun and the street lights on a smooth, glassy surface, so at night they're dark specks with the odd sparkle.
    const pebble = pebbleGeometry();
    const pebbleMaterial = new THREE.MeshStandardNodeMaterial({ color: PEBBLE_COLOR, roughness: 0.12, metalness: 0.15 });
    pebbleMaterial.name = 'car-glass-pebble';
    this.owned.push(pebble, pebbleMaterial);
    this.pebbleMesh = new THREE.InstancedMesh(pebble, pebbleMaterial, this.fx.maxShards);
    this.pebbleMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.pebbleMesh.count = 0;
    this.pebbleMesh.frustumCulled = false;
    this.pebbleMesh.castShadow = false;
    this.pebbleMesh.name = 'car-glass:pebbles';
    this.group.add(this.pebbleMesh);
  }

  /** Marks on the glass now (for tests and screenshots). */
  get markCount(): number {
    return this.marks.length;
  }

  get livePebbles(): number {
    return this.pebbles.filter((p) => p.age >= 0).length;
  }

  private addMark(mark: Mark): void {
    if (this.marks.length < this.fx.marks) this.marks.push(mark);
    else {
      this.marks[this.nextMark] = mark;
      this.nextMark = (this.nextMark + 1) % this.fx.marks;
    }
  }

  private dropMarks(car: number, pane?: number): void {
    const keep = this.marks.filter((m) => m.car !== car || (pane !== undefined && m.pane !== pane));
    if (keep.length === this.marks.length) return;
    this.marks = keep;
    this.nextMark = 0;
  }

  /** A crack mark on a pane: at a point the round was traced to, or a seeded spot on it. */
  private crack(car: GlassCar, pane: number, level: number, at?: [number, number, number]): void {
    const c = this.cabinOf(car);
    const rng = createRng(car.id * 977 + pane * 131 + level * 17 + 1);
    const spot = panePoint(c, pane, rng.next(), rng.next());
    const p = at ?? spot.p;
    this.addMark({ car: car.id, pane, blood: false, p: [p[0] + spot.n[0] * LIFT, p[1] + spot.n[1] * LIFT, p[2] + spot.n[2] * LIFT], n: spot.n, size: (level >= 2 ? WEB_SIZE : HOLE_SIZE) * (0.85 + rng.next() * 0.3), spin: rng.next() * Math.PI * 2 });
  }

  /**
   * A snapshot: the rounds that went through glass, and every car's glass word. `fresh` is false for the snapshots a
   * joiner catches up on (no shards or sound for those). Returns where glass broke this snapshot, for the sound.
   */
  sync(cars: readonly GlassCar[], shots: readonly ShotEvent[], fresh: boolean): { x: number; y: number; z: number; shattered: boolean }[] {
    const sounds: { x: number; y: number; z: number; shattered: boolean }[] = [];
    // Where this snapshot's rounds went in (and, for one that hit someone at the wheel, where their blood went).
    const traced = new Map<string, [number, number, number][]>();
    const byId = new Map<number, GlassCar>();
    for (const car of cars) byId.set(car.id, car);
    for (const shot of shots) {
      if (shot.car === undefined) continue;
      const car = byId.get(shot.car);
      if (!car) continue;
      const c = this.cabinOf(car);
      const d = [shot.to[0] - shot.from[0], shot.to[1] - shot.from[1], shot.to[2] - shot.from[2]];
      const len = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
      const ray: Ray = { ox: shot.from[0], oy: shot.from[1], oz: shot.from[2], dx: d[0]! / len, dy: d[1]! / len, dz: d[2]! / len };
      const hit = traceCar(ray, car, c, len + 6, false);
      if (!hit || hit.part !== 'glass') continue;
      const at = (t: number) => toCarFrame(car, ray.ox + ray.dx * t, ray.oy + ray.dy * t, ray.oz + ray.dz * t);
      const key = `${car.id}:${hit.pane}`;
      traced.set(key, [...(traced.get(key) ?? []), at(hit.t)]);
      if (hit.outPane !== undefined && hit.out !== undefined && !shot.seated) {
        const out = `${car.id}:${hit.outPane}`;
        traced.set(out, [...(traced.get(out) ?? []), at(hit.out)]);
      }
      // Blood over the glass behind someone shot at the wheel: the big smear on the pane the round leaves by, smeared
      // the way it was flying, a few drops beside it, and a fine back-spray on the glass it came in through.
      if (shot.seated && hit.out !== undefined && hit.outPane !== undefined && paneLevel(car.glass, hit.outPane) !== SHATTERED) {
        const spot = panePoint(c, hit.outPane, 0.5, 0.5);
        const p = at(hit.out);
        const a0 = at(0);
        const a1 = at(1);
        const dc: [number, number, number] = [a1[0] - a0[0], a1[1] - a0[1], a1[2] - a0[2]];
        const shape = splatShape(spot.n, dc);
        const rng = createRng(shot.shooter * 7 + Math.floor(shot.to[0] * 100));
        const lift = (q: [number, number, number]): [number, number, number] => [q[0] - spot.n[0] * LIFT, q[1] - spot.n[1] * LIFT, q[2] - spot.n[2] * LIFT];
        this.addMark({ car: car.id, pane: hit.outPane, blood: true, p: lift(p), n: spot.n, size: BLOOD_SIZE * (0.8 + rng.next() * 0.5), spin: shape.spin, stretch: shape.stretch });
        // Drops thrown on past the main splash, along the smear.
        const tx = Math.cos(shape.spin);
        const ty = Math.sin(shape.spin);
        const q0 = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(spot.n[0], spot.n[1], spot.n[2]));
        const ex = new THREE.Vector3(1, 0, 0).applyQuaternion(q0);
        const ey = new THREE.Vector3(0, 1, 0).applyQuaternion(q0);
        for (const [along, across, size] of [[0.3, 0.06, 0.16], [-0.22, -0.1, 0.12]] as const) {
          const off = ex.clone().multiplyScalar(tx * along - ty * across).addScaledVector(ey, ty * along + tx * across);
          this.addMark({ car: car.id, pane: hit.outPane, blood: true, p: lift([p[0] + off.x, p[1] + off.y, p[2] + off.z]), n: spot.n, size: size * (0.8 + rng.next() * 0.5), spin: rng.next() * Math.PI * 2 });
        }
        // The back-spray on the glass it came in through, if that is intact: fine, and small.
        if (hit.pane !== undefined && hit.pane !== hit.outPane && paneLevel(car.glass, hit.pane) !== SHATTERED) {
          const inSpot = panePoint(c, hit.pane, 0.5, 0.5);
          const e = at(hit.t);
          this.addMark({ car: car.id, pane: hit.pane, blood: true, p: [e[0] - inSpot.n[0] * LIFT, e[1] - inSpot.n[1] * LIFT, e[2] - inSpot.n[2] * LIFT], n: inSpot.n, size: 0.2 * (0.8 + rng.next() * 0.5), spin: rng.next() * Math.PI * 2 });
        }
      }
    }
    for (const car of cars) {
      const now = car.glass ?? 0;
      const before = this.known.get(car.id);
      this.known.set(car.id, now);
      if (before === undefined) {
        // First sight: the holes it already has, seeded, with no sound.
        for (let pane = 0; pane < PANES; pane++) {
          const level = paneLevel(now, pane);
          if (level !== SHATTERED) for (let l = 1; l <= level; l++) this.crack(car, pane, l);
        }
        continue;
      }
      if (before === now) continue;
      const c = this.cabinOf(car);
      for (const { pane, from, to } of glassChanges(before, now)) {
        if (to < from) {
          // A fresh car (respawned): whole again.
          this.dropMarks(car.id, pane);
          continue;
        }
        const spot = panePoint(c, pane, 0.5, 0.5);
        const [wx, wy, wz] = this.toWorld(car, spot.p);
        if (to === SHATTERED) {
          this.dropMarks(car.id, pane);
          if (fresh) {
            // A windscreen is laminated: it goes as a sheet (pushed out, or torn by a body), not a shower of tempered pebbles.
            if (pane !== Pane.Windscreen) this.spill(car, c, pane);
            sounds.push({ x: wx, y: wy, z: wz, shattered: true });
          }
          continue;
        }
        const points = traced.get(`${car.id}:${pane}`) ?? [];
        for (let l = from + 1; l <= to; l++) this.crack(car, pane, l, points[l - from - 1]);
        if (fresh) sounds.push({ x: wx, y: wy, z: wz, shattered: false });
      }
    }
    // Cars gone from the world take their marks with them.
    if (this.known.size > byId.size) {
      for (const id of [...this.known.keys()]) {
        if (byId.has(id)) continue;
        this.known.delete(id);
        this.dropMarks(id);
      }
    }
    return sounds;
  }

  /** A point in a car's frame, in the world (yaw only: good enough for where a sound plays and pebbles start). */
  private toWorld(car: GlassCar, p: readonly number[]): [number, number, number] {
    const c = Math.cos(car.yaw);
    const s = Math.sin(car.yaw);
    return [car.x + p[0]! * c + p[2]! * s, car.y + p[1]!, car.z - p[0]! * s + p[2]! * c];
  }

  /** A pane going: pebbles of tempered glass pour out of the frame, most into the road, some into the car. */
  private spill(car: GlassCar, c: CarCabin, pane: number): void {
    const rng = createRng(car.id * 31 + pane + 7);
    const r = () => rng.next();
    const spot = panePoint(c, pane, 0.5, 0.5);
    const cs = Math.cos(car.yaw);
    const sn = Math.sin(car.yaw);
    const nx = spot.n[0] * cs + spot.n[2] * sn;
    const nz = -spot.n[0] * sn + spot.n[2] * cs;
    for (let i = 0; i < this.fx.shards; i++) {
      const at = panePoint(c, pane, r(), r() * 0.9);
      const [x, y, z] = this.toWorld(car, at.p);
      const out = r() < 0.7 ? 0.4 + r() * 1.6 : -(0.2 + r() * 0.6);
      const pebble: Pebble = {
        x, y, z,
        vx: nx * out + (r() - 0.5) * 0.8,
        vy: r() * 1.2,
        vz: nz * out + (r() - 0.5) * 0.8,
        // Road asphalt sits 2 cm over the ground (block-view.ts): the chip lies on it, not in it.
        floor: car.y + (out < 0 ? Math.min(c.belt - 0.35, at.p[1] - 0.2) : ROAD_TOP),
        spin: (r() - 0.5) * 30,
        angle: r() * Math.PI * 2,
        // Most a centimetre or two, a few clumps that hold together.
        s: r() < 0.1 ? 0.03 + r() * 0.015 : 0.014 + r() * 0.01,
        yaw: r() * Math.PI * 2,
        age: 0,
        resting: false,
      };
      if (this.pebbles.length < this.fx.maxShards) this.pebbles.push(pebble);
      else this.pebbles[this.nextPebble] = pebble;
      this.nextPebble = (this.nextPebble + 1) % this.fx.maxShards;
    }
  }

  /** Each frame: marks carried with their cars as drawn, pebbles falling. */
  update(cars: readonly CarPose[], dt: number): void {
    const byId = new Map<number, CarPose>();
    for (const car of cars) byId.set(car.id, car);
    let holes = 0;
    let webs = 0;
    let blood = 0;
    for (const mark of this.marks) {
      const car = byId.get(mark.car);
      if (!car || car.wrecked) continue;
      const mesh = mark.blood ? this.bloodMesh : mark.size > (HOLE_SIZE + WEB_SIZE) / 2 ? this.webs : this.holes;
      this.bodyMatrix(car, this.m);
      this.n.set(mark.n[0], mark.n[1], mark.n[2]);
      this.q.setFromUnitVectors(this.z, this.n).multiply(this.q2.setFromAxisAngle(this.z, mark.spin));
      this.local.compose(this.v.set(mark.p[0], mark.p[1], mark.p[2]), this.q, this.s.set(mark.size * (mark.stretch ?? 1), mark.size, mark.size));
      this.m.multiply(this.local);
      const i = mesh === this.bloodMesh ? blood++ : mesh === this.webs ? webs++ : holes++;
      mesh.setMatrixAt(i, this.m);
    }
    for (const [mesh, count] of [[this.holes, holes], [this.webs, webs], [this.bloodMesh, blood]] as const) {
      mesh.count = count;
      mesh.instanceMatrix.needsUpdate = true;
    }
    this.stepPebbles(dt);
  }

  private stepPebbles(dt: number): void {
    if (!this.pebbles.length) return;
    const d = this.dummy;
    let n = 0;
    let changed = false;
    for (const s of this.pebbles) {
      if (s.age < 0) continue;
      s.age += dt;
      if (s.age > this.fx.life) {
        s.age = -1;
        changed = true;
        continue;
      }
      // A pebble lying still and not yet fading needs no new matrix (unless the list shifted under it).
      if (s.resting && s.age < this.fx.life - 1 && !changed) {
        n++;
        continue;
      }
      changed = true;
      if (!s.resting) {
        s.vy -= GRAVITY * dt;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.z += s.vz * dt;
        s.angle += s.spin * dt;
        // The chip's underside on the floor (it's 0.4 of its width thick).
        const rest = s.floor + s.s * 0.2;
        if (s.y <= rest) {
          s.y = rest;
          if (Math.abs(s.vy) > 1.5) {
            s.vy *= -0.25;
            s.vx *= 0.35;
            s.vz *= 0.35;
            s.spin *= 0.4;
          } else s.resting = true;
        }
      }
      d.position.set(s.x, s.y, s.z);
      // Tumbling in the air; flat on its face once it's down.
      if (s.resting) d.quaternion.setFromAxisAngle(UP, s.yaw);
      else d.quaternion.setFromAxisAngle(this.axis, s.angle);
      d.scale.setScalar(s.s * Math.min(1, this.fx.life - s.age));
      d.updateMatrix();
      this.pebbleMesh.setMatrixAt(n++, d.matrix);
    }
    this.pebbleMesh.count = n;
    if (changed) this.pebbleMesh.instanceMatrix.needsUpdate = true;
    if (n === 0) {
      this.pebbles.length = 0;
      this.nextPebble = 0;
    }
  }

  dispose(): void {
    for (const mesh of [this.holes, this.webs, this.bloodMesh, this.pebbleMesh]) mesh.dispose();
    for (const o of this.owned) o.dispose();
    this.marks.length = 0;
    this.pebbles.length = 0;
    this.known.clear();
  }
}
