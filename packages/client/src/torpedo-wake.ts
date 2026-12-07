import * as THREE from 'three/webgpu';
import { attribute, mix, mx_noise_float, time, uv, vec3 } from 'three/tsl';
import { WATER_LEVEL } from '@game/shared';

/**
 * The track a running torpedo leaves on the sea (client only, rockets-view.ts feeds it): the bubbles its motor and screws
 * throw off rise from 4 m down and break the surface a little behind it, so a pale line of aerated water, flecked white
 * with bursting bubbles, points at where it is. Over it a faint boil of disturbed water rides along. The line widens as
 * the bubbles spread and fades out over WAKE_LIFE, a few hundred metres behind a 20 m/s run. When the torpedo goes off
 * (or runs out) its head stops and the rest of the line fades where it lies.
 *
 * One ribbon per torpedo, laid from world-space samples every SAMPLE_STEP metres so it stays where it was laid through a
 * turn. Nothing here reads the frame (no screenOnly needed) and it adds no lights.
 */

/** How long a stretch of wake lasts on the water (s), and how often (m along the run) a sample is laid. */
export const WAKE_LIFE = 18;
export const SAMPLE_STEP = 4;
/** Samples per wake: enough for WAKE_LIFE at the torpedo's 20 m/s, with a few spare. */
const SAMPLES = 96;
/** At most this many wakes on the water at once (the oldest goes first). */
const MAX_WAKES = 6;
/** How long the bubbles take to reach the surface behind the torpedo (s): the line comes up this far back. */
export const RISE = 0.45;
/** The line's half-width as it surfaces and how fast it spreads (m, m/s), up to SPREAD_MAX. */
const HALF_START = 0.7;
const SPREAD = 0.28;
const SPREAD_MAX = 5;
/** The boil over the torpedo: how far it reaches ahead of and behind the head (m), its half-width and strength. */
const BOIL_AHEAD = 3;
const BOIL_HALF = 1.1;
const BOIL_ALPHA = 0.35;
/** A jump this far between frames (m) starts a fresh line instead of a streak across the sea. */
const JUMP = 400;

interface Sample {
  x: number;
  z: number;
  /** When it was laid (the wake's own clock, s) and how far along the run it is (m), for the foam's pattern. */
  t: number;
  along: number;
}

/** How opaque a stretch of wake is `age` seconds after it was laid: rising in as the bubbles surface, fading out by WAKE_LIFE. */
export function wakeAlpha(age: number): number {
  if (age <= 0 || age >= WAKE_LIFE) return 0;
  const up = Math.min(1, age / RISE);
  const rise = up * up * (3 - 2 * up);
  const fade = 1 - age / WAKE_LIFE;
  return rise * fade * Math.sqrt(fade);
}

/** The wake's half-width `age` seconds after it was laid (m): narrow where it surfaces, spreading as the bubbles drift apart. */
export function wakeHalfWidth(age: number): number {
  return Math.min(SPREAD_MAX, HALF_START + SPREAD * Math.max(0, age) + 0.9 * Math.sqrt(Math.max(0, age)));
}

/** One torpedo's line: its samples (a ring), the live head while it runs, and its ribbon. */
class Wake {
  readonly mesh: THREE.Mesh;
  private samples: Sample[] = Array.from({ length: SAMPLES }, () => ({ x: 0, z: 0, t: 0, along: 0 }));
  private head = 0;
  count = 0;
  clock = 0;
  /** The torpedo's position and heading while it runs; null once it's gone. */
  live: { x: number; z: number; dx: number; dz: number } | null = null;
  private along = 0;
  private pos: THREE.BufferAttribute;
  private tint: THREE.BufferAttribute;
  private uvs: THREE.BufferAttribute;

  constructor(material: THREE.Material) {
    // The boil's two rows (ahead of the head, at it) then one row per sample.
    const rows = SAMPLES + 2;
    const verts = rows * 2;
    const g = new THREE.BufferGeometry();
    this.pos = new THREE.BufferAttribute(new Float32Array(verts * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.tint = new THREE.BufferAttribute(new Float32Array(verts * 2), 2).setUsage(THREE.DynamicDrawUsage);
    this.uvs = new THREE.BufferAttribute(new Float32Array(verts * 2), 2).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', this.pos);
    g.setAttribute('wakeTint', this.tint);
    g.setAttribute('uv', this.uvs);
    // Flat on the water, facing up: without normals the AO pass reads garbage under it and shades it black.
    const normals = new Float32Array(verts * 3);
    for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
    g.setAttribute('normal', new THREE.BufferAttribute(normals, 3));
    const index: number[] = [];
    for (let i = 0; i < rows - 1; i++) {
      const n = i * 2;
      index.push(n, n + 2, n + 1, n + 1, n + 2, n + 3);
    }
    g.setIndex(index);
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'torpedo wake';
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 1;
  }

  /** The i-th newest sample (0 = the one laid last). */
  at(i: number): Sample {
    return this.samples[(this.head - 1 - i + SAMPLES * 2) % SAMPLES]!;
  }

  /**
   * The torpedo is at (x, z) heading (dx, dz): lay a sample each SAMPLE_STEP metres it has run since the last, filling a
   * long frame's gap with samples spaced along it (their times spread across the frame) so a slow frame leaves no hole.
   */
  run(x: number, z: number, dx: number, dz: number, dt: number): void {
    const l = Math.hypot(dx, dz) || 1;
    this.live = { x, z, dx: dx / l, dz: dz / l };
    if (!this.count) {
      this.lay(x, z, this.clock);
      return;
    }
    const last = this.at(0);
    const d = Math.hypot(x - last.x, z - last.z);
    if (d > JUMP) {
      this.count = 0;
      this.lay(x, z, this.clock);
      return;
    }
    // Only lay forward of the last sample: a drawn position easing back after the torpedo steers would fold the ribbon
    // over itself, leaving a gap in the line.
    if ((x - last.x) * this.live.dx + (z - last.z) * this.live.dz < d * 0.5) return;
    const steps = Math.min(SAMPLES, Math.floor(d / SAMPLE_STEP));
    const [x0, z0, t0] = [last.x, last.z, Math.max(last.t, this.clock - dt)];
    for (let i = 1; i <= steps; i++) {
      const k = (i * SAMPLE_STEP) / d;
      this.along += SAMPLE_STEP;
      this.lay(x0 + (x - x0) * k, z0 + (z - z0) * k, t0 + (this.clock - t0) * k);
    }
  }

  private lay(x: number, z: number, t: number): void {
    const s = this.samples[this.head]!;
    s.x = x;
    s.z = z;
    s.t = t;
    s.along = this.along;
    this.head = (this.head + 1) % SAMPLES;
    this.count = Math.min(SAMPLES, this.count + 1);
  }

  /** Ages the line by `dt`; false once nothing of it is left to draw. */
  age(dt: number): boolean {
    this.clock += dt;
    while (this.count && this.clock - this.at(this.count - 1).t >= WAKE_LIFE) this.count--;
    return this.count > 0 || this.live !== null;
  }

  /** Rebuilds the ribbon from the head back, riding the swell. */
  build(surface: ((x: number, z: number) => number) | null): void {
    // A little over the swell: between the ribbon's vertices, 4 m apart along it, the crests would otherwise cut gaps in it.
    const y = WATER_LEVEL + 0.12;
    const h = (x: number, z: number) => y + (surface ? surface(x, z) : 0);
    let row = 0;
    const put = (x: number, z: number, ax: number, az: number, half: number, wake: number, boil: number, along: number) => {
      // Across the run: (ax, az) is the heading, so the right is (-az, ax).
      for (let side = 0; side < 2; side++) {
        const k = side ? half : -half;
        const px = x - az * k;
        const pz = z + ax * k;
        const n = row * 2 + side;
        this.pos.setXYZ(n, px, h(px, pz), pz);
        this.uvs.setXY(n, side, along);
        this.tint.setXY(n, wake, boil);
      }
      row++;
    };
    const live = this.live;
    // The heading at the newest sample: the torpedo's own while it runs, else from the last two samples.
    const newest = this.count ? this.at(0) : null;
    if (live) {
      put(live.x + live.dx * BOIL_AHEAD, live.z + live.dz * BOIL_AHEAD, live.dx, live.dz, BOIL_HALF * 0.6, 0, 0, this.along + BOIL_AHEAD + (newest ? Math.hypot(live.x - newest.x, live.z - newest.z) : 0));
      put(live.x, live.z, live.dx, live.dz, BOIL_HALF, 0, BOIL_ALPHA, this.along + (newest ? Math.hypot(live.x - newest.x, live.z - newest.z) : 0));
    } else {
      // Gone: the two head rows collapse onto the newest sample, drawing nothing.
      const s = newest ?? { x: 0, z: 0, along: 0 };
      put(s.x, s.z, 1, 0, 0, 0, 0, s.along);
      put(s.x, s.z, 1, 0, 0, 0, 0, s.along);
    }
    for (let i = 0; i < SAMPLES; i++) {
      const s = this.at(Math.min(i, Math.max(0, this.count - 1)));
      // Heading along the line here: toward the next newer point (the torpedo itself for the newest).
      const ahead = i === 0 ? (live ?? null) : this.at(i - 1);
      let ax = live?.dx ?? 1;
      let az = live?.dz ?? 0;
      if (ahead && i < this.count) {
        const dx = ahead.x - s.x;
        const dz = ahead.z - s.z;
        const l = Math.hypot(dx, dz);
        if (l > 0.01) {
          ax = dx / l;
          az = dz / l;
        }
      }
      const age = this.clock - s.t;
      const on = i < this.count;
      // Behind the head the boil carries on into the newest stretch while the bubbles are still coming up.
      const boil = on ? BOIL_ALPHA * Math.max(0, 1 - age / (RISE * 2.5)) : 0;
      put(s.x, s.z, ax, az, on ? Math.max(wakeHalfWidth(age), BOIL_HALF * (1 - Math.min(1, age / RISE))) : 0, on ? wakeAlpha(age) : 0, boil, s.along);
    }
    this.pos.needsUpdate = this.tint.needsUpdate = this.uvs.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
  }
}

/**
 * The look: aerated water is paler and greener than the sea round it, a soft band strongest down the middle and broken
 * into streaks along the run; through it, small white flecks of bubbles bursting at the surface, which fizz over time.
 * The boil is a fainter, smoother sheen. `wakeTint` carries the wake's and the boil's strength per vertex.
 */
function wakeMaterial(): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true });
  const tint = attribute<'vec2'>('wakeTint', 'vec2');
  const strip = uv();
  const across = strip.x.sub(0.5).mul(2);
  // Streaks along the run (low frequency across, stretched along), and the fizz (fine, changing with time).
  const streak = mx_noise_float(vec3(across.mul(1.6), strip.y.mul(0.09), 0.0)).mul(0.5).add(0.5);
  const wander = streak.sub(0.5).mul(0.35);
  const band = across.add(wander).abs().smoothstep(0.15, 1).oneMinus();
  const fizz = mx_noise_float(vec3(across.mul(9), strip.y.mul(1.7), time.mul(0.7)))
    .mul(0.35)
    .add(mx_noise_float(vec3(across.mul(23), strip.y.mul(4.3), time.mul(1.3))).mul(0.15))
    .add(0.5);
  const flecks = fizz.mul(streak.add(0.35)).smoothstep(0.52, 0.8);
  const core = across.abs().smoothstep(0.1, 0.75).oneMinus();
  const sheen = band.mul(streak.mul(0.6).add(0.4));
  const wake = tint.x;
  const boil = tint.y.mul(across.abs().smoothstep(0.2, 1).oneMinus());
  // Pale green-white aerated water, the flecks near white.
  const water = vec3(0.7, 0.87, 0.83);
  const foam = vec3(0.93, 0.97, 0.97);
  const fleck = flecks.mul(core.mul(0.7).add(0.3));
  m.colorNode = mix(water, foam, fleck.mul(0.9).add(boil.mul(0.4)).min(1));
  m.opacityNode = sheen.mul(0.42).add(fleck.mul(band).mul(0.62)).mul(wake).add(boil.mul(0.55).mul(streak.mul(0.5).add(0.5))).min(0.95);
  // Blend the colour only, as the boats' foam does: normal blending thins the target's alpha and the post pass then shows
  // the ribbon as a dark band.
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
  return m;
}

/** A run reported each frame: the torpedo's id, where it was drawn and its heading. */
export interface TorpedoRun {
  id: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
}

/** Every torpedo's wake on the water, each fading out where it lies once its torpedo has gone. */
export class TorpedoWakes {
  readonly group = new THREE.Group();
  private material = wakeMaterial();
  private wakes = new Map<number, Wake>();
  /** Keys for lines whose torpedo has gone (negative, so a reused torpedo id starts a line of its own). */
  private orphan = -1;
  private seen = new Set<number>();
  /** The sea's height off WATER_LEVEL at (x, z) now (the swell), or null on flat water. */
  surface: ((x: number, z: number) => number) | null = null;

  constructor() {
    this.group.name = 'torpedo wakes';
  }

  /** Wakes on the water now (tests). */
  get count(): number {
    return this.wakes.size;
  }

  /** This frame's running torpedoes (under the surface), and the time gone (s) for the wakes' fading. */
  update(runs: readonly TorpedoRun[], dt: number): void {
    this.seen.clear();
    for (const r of runs) this.seen.add(r.id);
    // Gone since last frame: the line stays where it lies, under a key of its own, and fades.
    for (const [id, w] of [...this.wakes]) {
      if (id < 0 || this.seen.has(id)) continue;
      w.live = null;
      this.wakes.delete(id);
      this.wakes.set(this.orphan--, w);
    }
    for (const [id, w] of this.wakes) if (!w.age(dt)) this.drop(id);
    for (const r of runs) {
      let w = this.wakes.get(r.id);
      if (!w) {
        if (this.wakes.size >= MAX_WAKES) this.drop(this.wakes.keys().next().value!);
        w = new Wake(this.material);
        this.wakes.set(r.id, w);
        this.group.add(w.mesh);
      }
      w.run(r.x, r.z, r.dx, r.dz, dt);
    }
    for (const w of this.wakes.values()) w.build(this.surface);
  }

  private drop(id: number): void {
    const w = this.wakes.get(id);
    if (!w) return;
    w.mesh.removeFromParent();
    w.dispose();
    this.wakes.delete(id);
  }

  dispose(): void {
    for (const id of [...this.wakes.keys()]) this.drop(id);
    this.material.dispose();
    this.group.removeFromParent();
  }
}
