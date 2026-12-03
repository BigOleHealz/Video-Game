import * as THREE from 'three/webgpu';
import type { Node } from 'three/webgpu';
import {
  abs, atan, clamp, color, dot, exp, float, floor, fract, max, min, mix, modelViewMatrix, normalize, normalView, positionView, pow,
  screenUV, sin, smoothstep, sqrt, step, texture, time, uniform, uv, vec2, vec3, vec4, viewportSharedTexture,
} from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { JetThrust } from '@game/shared';
import { exhaustNoise } from './jet-exhaust';
import { screenOnly } from './screen-only';

/**
 * The jetpack on whoever wears one (the snapshot's jetpack bit): a twin-tank rocket belt on a moulded backplate and a
 * padded harness, with a ribbed bell nozzle under each tank, and while it burns a flame from each bell. Authored in code
 * at real sizes (we have no model), about 5.6k triangles in three meshes, one per material:
 * - paint: the two tanks, olive drab with grooves, a hazard band and a stencilled data plate (drawn from the uv);
 * - metal: frame, bands, valve block, valve wheels, crossover pipe, gauge, bells (chrome outside, a sooty throat that
 *   glows with the burn), and the status light, emissive (no light object). Parts are told apart by a region number
 *   carried in uv.x (`tag`), so one material draws them all;
 * - soft: backplate, padded shoulder straps, chest strap, waist belt and the hoses from the valve block to the bells.
 * The exhaust is one mesh for both flames (a hot core inside an orange plume, shock diamonds at boost, noise flicker)
 * and, on tiers that already copy the frame, one for the heat shimmer under the bells (screen-only).
 *
 * Built only when someone first puts one on, so a room where nobody flies pays nothing. Geometry and materials are
 * shared by every wearer and freed by dispose(). Placed each frame from the body's own line like the scuba tank
 * (scuba-view.ts), so it follows the hover pose's lean. No lights.
 */

/** Where each nozzle's exit sits in the pack's frame (+Y up the spine, +Z out of the back, +X to the right). */
const TANK_X = 0.088;
const TANK_Z = 0.12;
const NOZZLE_Y = -0.378;
/** Flame length (m) for each JetThrust: none, a short hover burn, climbing or moving, and the long boost. */
export const FLAME_LENGTH = [0, 0.4, 0.68, 1.2] as const;
/** The flame mesh runs this much past the flame's nominal length, so the flicker can lengthen it. */
const FLAME_SPARE = 1.25;
/** The bell's exit radius (m). */
const BELL = 0.057;

/** uv.x carries a part's region as 10 × region + u, so a merged mesh can tell its parts apart in the shader. */
const tag = (g: THREE.BufferGeometry, region: number): THREE.BufferGeometry => {
  const uvs = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uvs.count; i++) uvs.setX(i, uvs.getX(i) + region * 10);
  return g;
};
/** Metal regions. */
const STEEL = 0, CHROME = 1, THROAT = 2, GAUGE = 3, LAMP = 4, RED = 5, BELL_STEEL = 6;
/** Soft regions. */
const WEBBING = 0, PAD = 1, PLASTIC = 2, RUBBER = 3;

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const clean = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') n.deleteAttribute(name);
    n.clearGroups();
    return n;
  });
  const out = mergeGeometries(clean)!;
  for (const g of [...parts, ...clean]) if (g !== out) g.dispose();
  return out;
};

const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);

const tube = (points: [number, number, number][], radius: number, segments = 20, sides = 6): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((q) => V(...q))), segments, radius, sides, false);

/** A box, its edges rounded off when `r` is given (about 100 triangles instead of 12, so only where it shows). */
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0): THREE.BufferGeometry =>
  (r > 0 ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d)).translate(x, y, z);

/**
 * A strap: an elliptical section (`width` across, `thick` through) swept along a curve, lying flat across +X, so it
 * sits on the shoulder and down the chest like webbing. uv: u round the section, v along the strap.
 */
export function strap(points: [number, number, number][], width: (t: number) => number, thick: (t: number) => number, segments = 20, sides = 8): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((q) => V(...q)));
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const across = V(0, 0, 0);
  const through = V(0, 0, 0);
  const tan = V(0, 0, 0);
  const p = V(0, 0, 0);
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    curve.getPointAt(t, p);
    curve.getTangentAt(t, tan);
    across.set(1, 0, 0).addScaledVector(tan, -tan.x).normalize();
    through.crossVectors(tan, across).normalize();
    const w = width(t) / 2;
    const h = thick(t) / 2;
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      pos.push(p.x + across.x * c * w + through.x * s * h, p.y + across.y * c * w + through.y * s * h, p.z + across.z * c * w + through.z * s * h);
      const n = V(0, 0, 0).addScaledVector(across, c / w).addScaledVector(through, s / h).normalize();
      nor.push(n.x, n.y, n.z);
      uvs.push(j / sides, t);
    }
  }
  for (let i = 0; i < segments; i++) {
    for (let j = 0; j < sides; j++) {
      const a = i * (sides + 1) + j;
      const b = a + sides + 1;
      index.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  return g;
}

/** A lathe from (radius, height) pairs, its uv.v set to height across `y0..y1` instead of the profile's index. */
const lathe = (profile: [number, number][], segments: number, y0: number, y1: number): THREE.BufferGeometry => {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const p = g.getAttribute('position');
  const uvs = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) uvs.setY(i, (p.getY(i) - y0) / (y1 - y0));
  return g;
};

/** The pack, one merged geometry per material. */
export function packGeometry(): { paint: THREE.BufferGeometry; metal: THREE.BufferGeometry; soft: THREE.BufferGeometry } {
  // Each tank: 15 cm across, 52 cm long, rounded domes both ends and two shallow grooves where the bands clamp.
  const r = 0.075;
  const groove = (y: number): [number, number][] => [[r, y - 0.014], [r - 0.003, y - 0.009], [r - 0.003, y + 0.009], [r, y + 0.014]];
  const dome = (sign: number): [number, number][] =>
    [0, 0.3, 0.55, 0.75, 0.9, 1].map((k) => {
      const a = (k * Math.PI) / 2;
      return [r * Math.sin(a), sign * (0.195 + 0.065 * Math.cos(a))] as [number, number];
    });
  const tankProfile: [number, number][] = [...dome(-1), ...groove(-0.14), ...groove(0.1), ...dome(1).reverse()];
  const tank = (x: number): THREE.BufferGeometry => lathe(tankProfile, 18, -0.26, 0.26).translate(x, 0, TANK_Z);
  const paint = merge([tank(TANK_X), tank(-TANK_X)]);

  // The bell under each tank: a collar out of the lower manifold, then the bell flaring to its exit with two cooling
  // ribs, chrome; inside it a sooty throat (its own region, which glows with the burn) closed at the top.
  const bellAt = (t: number): number => 0.03 + (BELL - 0.03) * Math.pow(t, 1.6);
  const top = -0.292;
  const outer: [number, number][] = [];
  for (let i = 0; i <= 9; i++) {
    const t = i / 9;
    const rib = i === 3 || i === 6 ? 0.0035 : 0;
    outer.push([bellAt(t) + 0.0025 + rib, top + (NOZZLE_Y - top) * t]);
  }
  const inner: [number, number][] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    inner.push([bellAt(t), top + (NOZZLE_Y - top) * t]);
  }
  const nozzle = (x: number): THREE.BufferGeometry[] => [
    tag(new THREE.CylinderGeometry(0.033, 0.033, 0.03, 16, 1, true).translate(x, -0.277, TANK_Z), CHROME),
    tag(lathe(outer.slice().reverse(), 16, NOZZLE_Y, top).translate(x, 0, TANK_Z), BELL_STEEL),
    // Inward-facing: the same profile walked the other way. v runs 0 at the exit to 1 at the throat.
    tag(lathe(inner, 12, NOZZLE_Y, top).translate(x, 0, TANK_Z), THROAT),
    tag(new THREE.CircleGeometry(0.031, 12).rotateX(Math.PI / 2).translate(x, top + 0.001, TANK_Z), THROAT),
    tag(new THREE.TorusGeometry(BELL + 0.003, 0.0035, 3, 16).rotateX(Math.PI / 2).translate(x, NOZZLE_Y, TANK_Z), CHROME),
  ];
  // A throat's cap is all throat, the deepest and hottest: v = 1.
  const setV = (g: THREE.BufferGeometry, v: number): THREE.BufferGeometry => {
    const uvs = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uvs.count; i++) uvs.setY(i, v);
    return g;
  };
  const left = nozzle(-TANK_X);
  const right = nozzle(TANK_X);
  setV(left[3]!, 1);
  setV(right[3]!, 1);

  const band = (y: number): THREE.BufferGeometry[] => [TANK_X, -TANK_X].flatMap((x) => [
    tag(new THREE.CylinderGeometry(r + 0.0035, r + 0.0035, 0.02, 24, 1, true).translate(x, y, TANK_Z), STEEL),
    // The band's clasp on the outside of the tank.
    tag(box(0.018, 0.03, 0.022, x + Math.sign(x) * (r + 0.006), y, TANK_Z + 0.02), CHROME),
  ]);
  // Neck, valve stem and red handwheel atop each tank.
  const valve = (x: number): THREE.BufferGeometry[] => [
    tag(new THREE.CylinderGeometry(0.024, 0.027, 0.024, 16).translate(x, 0.268, TANK_Z), CHROME),
    tag(new THREE.CylinderGeometry(0.008, 0.008, 0.03, 8, 1, true).translate(x, 0.293, TANK_Z), CHROME),
    tag(new THREE.TorusGeometry(0.02, 0.0045, 5, 14).rotateX(Math.PI / 2).translate(x, 0.31, TANK_Z), RED),
    tag(new THREE.CylinderGeometry(0.009, 0.009, 0.01, 10).translate(x, 0.31, TANK_Z), RED),
    tag(new THREE.BoxGeometry(0.04, 0.004, 0.005).translate(x, 0.31, TANK_Z), RED),
    tag(new THREE.BoxGeometry(0.005, 0.004, 0.04).translate(x, 0.31, TANK_Z), RED),
  ];
  // The pressure gauge on the valve block's back, tilted up 30° so the flyer's mates can read it.
  const tilt = Math.PI / 6;
  const gaugeAt = V(0, 0.236, TANK_Z + 0.046);
  const axis = V(0, Math.sin(tilt), Math.cos(tilt));
  const gauge = [
    tag(new THREE.CylinderGeometry(0.024, 0.024, 0.014, 18, 1, true).rotateX(Math.PI / 2 - tilt).translate(gaugeAt.x, gaugeAt.y, gaugeAt.z), CHROME),
    tag(new THREE.CircleGeometry(0.022, 18).rotateX(-tilt).translate(gaugeAt.x + axis.x * 0.006, gaugeAt.y + axis.y * 0.006, gaugeAt.z + axis.z * 0.006), GAUGE),
    tag(new THREE.TorusGeometry(0.0235, 0.0028, 4, 18).rotateX(-tilt).translate(gaugeAt.x + axis.x * 0.007, gaugeAt.y + axis.y * 0.007, gaugeAt.z + axis.z * 0.007), CHROME),
  ];
  const metal = merge([
    // Frame: rails up each side, cross braces through the tank bands.
    tag(box(0.022, 0.5, 0.03, 0.165, -0.01, 0.07), STEEL),
    tag(box(0.022, 0.5, 0.03, -0.165, -0.01, 0.07), STEEL),
    tag(box(0.31, 0.028, 0.03, 0, 0.1, 0.072), STEEL),
    tag(box(0.31, 0.028, 0.03, 0, -0.14, 0.072), STEEL),
    ...band(0.1),
    ...band(-0.14),
    // Valve block between the tanks' heads, crossover pipe, the steering grips' bar, and the lower manifold.
    tag(box(0.07, 0.08, 0.085, 0, 0.222, TANK_Z, 0.012), STEEL),
    tag(new THREE.CylinderGeometry(0.009, 0.009, 0.176, 8, 1, true).rotateZ(Math.PI / 2).translate(0, 0.265, TANK_Z), CHROME),
    tag(new THREE.CylinderGeometry(0.011, 0.011, 0.36, 8, 1, true).rotateZ(Math.PI / 2).translate(0, 0.205, TANK_Z - 0.055), STEEL),
    tag(box(0.08, 0.055, 0.075, 0, -0.248, TANK_Z, 0.012), STEEL),
    ...valve(TANK_X),
    ...valve(-TANK_X),
    ...gauge,
    // The status light under the gauge, in a chrome bezel.
    tag(new THREE.SphereGeometry(0.0075, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).translate(0.022, 0.198, TANK_Z + 0.043), LAMP),
    tag(new THREE.TorusGeometry(0.008, 0.0022, 4, 10).translate(0.022, 0.198, TANK_Z + 0.043), CHROME),
    // Hose fittings where the hoses leave the block and enter the bells' collars.
    ...[1, -1].flatMap((s) => [
      tag(new THREE.CylinderGeometry(0.011, 0.011, 0.016, 8).rotateZ(Math.PI / 2).translate(s * 0.04, 0.215, TANK_Z + 0.025), CHROME),
      tag(new THREE.CylinderGeometry(0.011, 0.011, 0.016, 8).rotateZ(Math.PI / 2).translate(s * 0.123, -0.277, TANK_Z), CHROME),
    ]),
    // Chest and belt buckles, and the strap adjusters on the chest.
    tag(box(0.036, 0.03, 0.012, 0, 0.06, -0.205), STEEL),
    tag(box(0.062, 0.046, 0.014, 0, -0.25, -0.197), CHROME),
    tag(box(0.048, 0.016, 0.01, 0.115, -0.03, -0.207), STEEL),
    tag(box(0.048, 0.016, 0.01, -0.115, -0.03, -0.207), STEEL),
    ...left,
    ...right,
  ]);

  // Padded over the shoulder, narrowing to webbing down the chest.
  const padded = (t: number): number => 0.044 + 0.022 * (1 - smoothNum(0.45, 0.65, t));
  const padThick = (t: number): number => 0.009 + 0.013 * (1 - smoothNum(0.45, 0.65, t));
  const shoulder = (s: number): [number, number, number][] => [[s * 0.1, 0.17, 0.035], [s * 0.11, 0.243, -0.03], [s * 0.118, 0.228, -0.12], [s * 0.116, 0.08, -0.188], [s * 0.11, -0.14, -0.198]];
  const soft = merge([
    // The moulded backplate, a lumbar pad on its foot and the shoulder yoke across its top.
    tag(box(0.29, 0.47, 0.028, 0, -0.01, 0.028, 0.012), PLASTIC),
    tag(box(0.25, 0.08, 0.03, 0, -0.205, 0.006, 0.012), PAD),
    tag(box(0.24, 0.05, 0.03, 0, 0.18, 0.02, 0.012), PAD),
    tag(strap(shoulder(1), padded, padThick), PAD),
    tag(strap(shoulder(-1), padded, padThick), PAD),
    // Chest strap and waist belt.
    tag(box(0.24, 0.02, 0.008, 0, 0.06, -0.199), WEBBING),
    tag(new THREE.CylinderGeometry(1, 1, 0.05, 24, 1, true).scale(0.172, 1, 0.122).translate(0, -0.25, -0.07), WEBBING),
    // Hoses from the valve block, over each tank's shoulder, down its outside and into the bell's collar.
    ...[1, -1].map((s) => tag(tube([[s * 0.048, 0.215, TANK_Z + 0.025], [s * 0.12, 0.22, 0.17], [s * 0.176, 0.13, 0.14], [s * 0.177, -0.14, 0.13], [s * 0.16, -0.262, 0.123], [s * 0.131, -0.277, TANK_Z]], 0.0075, 16, 6), RUBBER)),
    // Rubber grips on the bar's ends.
    tag(new THREE.CylinderGeometry(0.015, 0.015, 0.06, 10).rotateZ(Math.PI / 2).translate(0.175, 0.205, TANK_Z - 0.055), RUBBER),
    tag(new THREE.CylinderGeometry(0.015, 0.015, 0.06, 10).rotateZ(Math.PI / 2).translate(-0.175, 0.205, TANK_Z - 0.055), RUBBER),
  ]);
  return { paint, metal, soft };
}

function smoothNum(a: number, b: number, x: number): number {
  const k = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return k * k * (3 - 2 * k);
}

/** Both flames (one tube a nozzle, its top at the exit and its end 1 m down, the right one tagged 1), or the shimmer's wider cones. */
export function exhaustGeometry(top: number, bottom: number, sides: number): THREE.BufferGeometry {
  return merge([-TANK_X, TANK_X].map((x, i) => tag(new THREE.CylinderGeometry(top, bottom, 1, sides, 1, true).translate(x, -0.5, TANK_Z), i)));
}

interface Rig {
  avatar: THREE.Object3D;
  pack: THREE.Group;
  flame: THREE.Mesh;
  haze: THREE.Mesh | null;
  /** The flame's drawn length (m), easing toward the thrust's. */
  length: number;
  /** How far into the boost (0..1), for the shock diamonds. */
  boost: number;
  /** Per wearer, read by the shaders: flame length (m), brightness, boost, seed. */
  jet: THREE.Vector4;
  bones: { pelvis: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; right: THREE.Bone; left: THREE.Bone } | null;
}

const v = {
  pelvis: new THREE.Vector3(),
  chest: new THREE.Vector3(),
  neck: new THREE.Vector3(),
  r: new THREE.Vector3(),
  l: new THREE.Vector3(),
  up: new THREE.Vector3(),
  right: new THREE.Vector3(),
  back: new THREE.Vector3(),
  at: new THREE.Vector3(),
  m: new THREE.Matrix4(),
  inv: new THREE.Matrix4(),
};

/** The flame's length a frame, eased toward the thrust's (fast to light, a little slower to die). Pure, for tests. */
export function flameLength(current: number, thrust: number, dt: number): number {
  const target = FLAME_LENGTH[thrust] ?? 0;
  const rate = target > current ? 18 : 10;
  return target + (current - target) * Math.exp(-rate * Math.min(dt, 0.1));
}

interface Parts {
  paint: THREE.BufferGeometry;
  metal: THREE.BufferGeometry;
  soft: THREE.BufferGeometry;
  flame: THREE.BufferGeometry;
  haze: THREE.BufferGeometry | null;
  noise: THREE.DataTexture;
  paintMat: THREE.Material;
  metalMat: THREE.Material;
  softMat: THREE.Material;
  flameMat: THREE.Material;
  hazeMat: THREE.Material | null;
}

export class JetpackView {
  private readonly rigs = new Map<number, Rig>();
  /** Built when the first wearer shows up. */
  private parts: Parts | null = null;
  private clock = 0;

  constructor(
    /** Heat shimmer under the bells (tiers that already copy the frame for the water's refraction). */
    private readonly shimmer = false,
  ) {}

  /** Who is wearing one now, for tests. */
  get wearers(): number {
    return this.rigs.size;
  }

  /** Each frame after the clips (and the hover pose) run: draw the pack on `avatar` if `on`, with its flames at `thrust`. */
  update(id: number, avatar: THREE.Object3D | undefined, on: boolean, thrust: number, dt: number): void {
    let rig = this.rigs.get(id);
    if (rig && (!on || rig.avatar !== avatar)) {
      this.remove(id);
      rig = undefined;
    }
    if (!on || !avatar) return;
    rig ??= this.build(id, avatar);
    if (!rig.bones || !avatar.visible) return;
    const b = rig.bones;
    avatar.updateMatrixWorld(true);
    b.pelvis.getWorldPosition(v.pelvis);
    b.chest.getWorldPosition(v.chest);
    b.neck.getWorldPosition(v.neck);
    b.right.getWorldPosition(v.r);
    b.left.getWorldPosition(v.l);
    v.inv.copy(avatar.matrixWorld).invert();
    // Up the spine, out of the back, the tanks' middle a little below the shoulder blades.
    v.up.subVectors(v.neck, v.pelvis).normalize();
    v.right.subVectors(v.r, v.l).normalize();
    v.back.crossVectors(v.right, v.up).normalize();
    v.right.crossVectors(v.up, v.back);
    v.at.copy(v.chest).addScaledVector(v.back, 0.07).addScaledVector(v.up, -0.08);
    v.m.makeBasis(v.right, v.up, v.back).setPosition(v.at);
    rig.pack.matrix.multiplyMatrices(v.inv, v.m);
    rig.pack.matrixWorldNeedsUpdate = true;
    this.burn(rig, thrust, dt);
  }

  /** Call once a frame before the updates: the flicker's clock. */
  tick(dt: number): void {
    this.clock += dt;
  }

  /** The flames: off with no thrust, otherwise lengthened by it and flickering (the shader adds the turbulence). */
  private burn(rig: Rig, thrust: number, dt: number): void {
    rig.length = flameLength(rig.length, thrust, dt);
    rig.boost += ((thrust === JetThrust.Boost ? 1 : 0) - rig.boost) * (1 - Math.exp(-6 * Math.min(dt, 0.1)));
    const lit = rig.length > 0.02;
    const t = this.clock * 31 + rig.jet.w;
    // A fast pulse in the brightness on top of the shader's slower noise.
    const flick = 0.5 + 0.25 * Math.sin(t) + 0.25 * Math.sin(t * 2.37 + 1.3);
    rig.jet.set(rig.length, lit ? 0.85 + 0.3 * flick : 0, rig.boost, rig.jet.w);
    rig.flame.visible = lit;
    rig.flame.scale.set(1, rig.length * FLAME_SPARE, 1);
    if (rig.haze) {
      rig.haze.visible = lit;
      rig.haze.scale.set(1, 0.25 + rig.length * 1.3, 1);
    }
  }

  remove(id: number): void {
    const rig = this.rigs.get(id);
    if (!rig) return;
    rig.pack.removeFromParent();
    this.rigs.delete(id);
  }

  dispose(): void {
    for (const id of [...this.rigs.keys()]) this.remove(id);
    if (!this.parts) return;
    const p = this.parts;
    for (const g of [p.paint, p.metal, p.soft, p.flame, p.haze]) g?.dispose();
    for (const m of [p.paintMat, p.metalMat, p.softMat, p.flameMat, p.hazeMat]) m?.dispose();
    p.noise.dispose();
    this.parts = null;
  }

  private shared(): Parts {
    if (this.parts) return this.parts;
    const { paint, metal, soft } = packGeometry();
    const noise = exhaustNoise();
    const jet = uniform(new THREE.Vector4()).onObjectUpdate(({ object }) => (object?.userData.jet as THREE.Vector4 | undefined) ?? new THREE.Vector4());
    this.parts = {
      paint,
      metal,
      soft,
      flame: exhaustGeometry(0.064, 0.1, 14),
      haze: this.shimmer ? exhaustGeometry(0.075, 0.16, 12) : null,
      noise,
      paintMat: paintMaterial(),
      metalMat: metalMaterial(jet),
      softMat: softMaterial(),
      flameMat: flameMaterial(jet, noise),
      hazeMat: this.shimmer ? hazeMaterial(jet, noise) : null,
    };
    return this.parts;
  }

  private build(id: number, avatar: THREE.Object3D): Rig {
    const p = this.shared();
    const pack = new THREE.Group();
    pack.name = 'jetpack';
    pack.matrixAutoUpdate = false;
    const jet = new THREE.Vector4(0, 0, 0, (id * 2.718) % 50);
    for (const [geo, mat] of [[p.paint, p.paintMat], [p.metal, p.metalMat], [p.soft, p.softMat]] as const) {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      m.userData.jet = jet;
      pack.add(m);
    }
    const flame = new THREE.Mesh(p.flame, p.flameMat);
    flame.name = 'jetpack-flame';
    flame.position.y = NOZZLE_Y;
    flame.renderOrder = 6;
    let haze: THREE.Mesh | null = null;
    if (p.haze && p.hazeMat) {
      haze = new THREE.Mesh(p.haze, p.hazeMat);
      haze.name = 'jetpack-haze';
      haze.position.y = NOZZLE_Y - 0.02;
      haze.renderOrder = 5;
      screenOnly(haze);
    }
    for (const m of [flame, haze]) {
      if (!m) continue;
      m.castShadow = m.receiveShadow = false;
      m.frustumCulled = false;
      m.visible = false;
      m.userData.jet = jet;
      pack.add(m);
    }
    avatar.add(pack);
    const get = (n: string) => avatar.getObjectByName(n) as THREE.Bone | undefined;
    const pelvis = get('Bip01_Pelvis');
    const chest = get('Bip01_Spine2') ?? get('Bip01_Spine1');
    const neck = get('Bip01_Neck');
    const right = get('Bip01_R_UpperArm');
    const left = get('Bip01_L_UpperArm');
    // A dev capsule has no rig: nothing to wear it on.
    const bones = pelvis && chest && neck && right && left ? { pelvis, chest, neck, right, left } : null;
    pack.visible = !!bones;
    const rig: Rig = { avatar, pack, flame, haze, length: 0, boost: 0, jet, bones };
    this.rigs.set(id, rig);
    return rig;
  }
}

type F = Node<'float'>;
type JetUniform = Node<'vec4'>;

/** The part's region (uv.x = 10 × region + u) and its own u. */
const regionOf = (): { region: F; u: F } => {
  const region = floor(uv().x.mul(0.1).add(0.05));
  return { region, u: uv().x.sub(region.mul(10)) };
};
/** 1 in region k, else 0. */
const isRegion = (region: F, k: number): F => step(k - 0.5, region).mul(step(region, float(k + 0.5)));

/**
 * The tanks' paint: matte olive drab, darker in the grooves, a yellow-and-black hazard band near the top, and a
 * stencilled data plate facing aft (u = 0 is +Z), worn a little lighter round the domes.
 */
function paintMaterial(): THREE.MeshStandardNodeMaterial {
  const u = uv().x;
  const h = uv().y;
  const olive = color(0x535a3a);
  const groove = (y: number): F => float(1).sub(smoothstep(0.004, 0.012, abs(h.sub(y))));
  const grooves = groove((0.1 + 0.26) / 0.52).add(groove((-0.14 + 0.26) / 0.52));
  // Hazard band: diagonal stripes round the tank between two thin black rules.
  const inBand = step(0.79, h).mul(step(h, 0.855));
  const rules = step(0.78, h).mul(step(h, 0.865)).sub(inBand);
  const stripes = step(0.5, fract(u.mul(36).add(h.mul(18))));
  const hazard = mix(vec3(0.03, 0.03, 0.03), color(0xd9a514), stripes);
  // The data plate: an off-white panel with three dark lines of "text" and a red rule on top.
  const du = min(u, float(1).sub(u));
  const plate = step(du, 0.075).mul(step(0.36, h)).mul(step(h, 0.6));
  const text = step(0.4, fract(h.sub(0.36).mul(1 / 0.06))).mul(step(h, 0.53)).mul(step(du, 0.058)).mul(step(0.38, h));
  const redRule = step(0.56, h).mul(step(du, 0.075));
  const plateColour = mix(mix(color(0xbdb9aa), vec3(0.04, 0.04, 0.04), text.mul(0.85)), color(0x9a1d14), redRule);
  const wear = smoothstep(0.88, 0.99, abs(h.sub(0.5)).mul(2));
  let c = mix(olive, olive.mul(1.25), wear.mul(0.6));
  c = mix(c, hazard, inBand);
  c = mix(c, vec3(0.02, 0.02, 0.02), rules);
  c = mix(c, plateColour, plate);
  c = c.mul(float(1).sub(grooves.mul(0.65)));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.62, metalness: 0.1 });
  m.colorNode = c;
  m.roughnessNode = mix(mix(float(0.62), float(0.42), inBand), float(0.4), plate);
  m.name = 'jetpack-paint';
  return m;
}

/**
 * Every metal part, by region: gunmetal, chrome, the bells' sooty throats (glowing orange with the burn, hottest at
 * the top), the gauge's dial, the status light (green on the ground, amber burning, blinking; emissive only) and the
 * red valve wheels.
 */
function metalMaterial(jet: JetUniform): THREE.MeshStandardNodeMaterial {
  const { region, u } = regionOf();
  const h = uv().y;
  const steel = isRegion(region, STEEL);
  const chrome = isRegion(region, CHROME);
  const throat = isRegion(region, THROAT);
  const gauge = isRegion(region, GAUGE);
  const lamp = isRegion(region, LAMP);
  const red = isRegion(region, RED);
  const bell = isRegion(region, BELL_STEEL);
  // The bells' outside: dark steel, heat-tinted bronze to blue toward the throat (v = 1 at the top).
  const bellColour = mix(mix(color(0x3e3d3c), color(0x353846), smoothstep(0.35, 0.7, h)), color(0x6a4a2c), smoothstep(0.75, 1, h));
  // The dial: cream face, black ticks round its rim, a red arc at the top of the scale and a black needle.
  const p = vec2(u, h).sub(0.5);
  const rad = p.length().mul(2);
  const ang = atan(p.y, p.x);
  const ring = step(0.62, rad).mul(step(rad, 0.86));
  const ticks = ring.mul(step(fract(ang.mul(16 / (Math.PI * 2))), 0.16)).mul(step(-0.6, p.y));
  const redArc = ring.mul(step(0.18, p.x)).mul(step(p.y, 0.05)).mul(step(-0.3, p.y));
  const dir = vec2(0.55, 0.835);
  const along = dot(p, dir);
  const across = abs(p.x.mul(dir.y).sub(p.y.mul(dir.x)));
  const needle = step(across, 0.025).mul(step(-0.06, along)).mul(step(along, 0.38)).add(step(rad, 0.1));
  const dial = mix(mix(mix(color(0xeae4d0), color(0xb3261e), redArc), vec3(0.02, 0.02, 0.02), ticks), vec3(0.02, 0.02, 0.02), clamp(needle, 0, 1));
  const glow = jet.y;
  const burning = step(0.01, glow);
  const blink = step(0.45, fract(time.mul(mix(1.2, 3.5, burning))));
  const lampColour = mix(vec3(0.1, 1.0, 0.25), vec3(1.0, 0.55, 0.05), burning);
  const base = color(0x34332f).mul(steel)
    .add(color(0x7a7f86).mul(chrome))
    .add(color(0x17120e).mul(throat))
    .add(dial.mul(gauge))
    .add(lampColour.mul(0.25).mul(lamp))
    .add(color(0x8c1c12).mul(red))
    .add(bellColour.mul(bell));
  const m = new THREE.MeshStandardNodeMaterial();
  m.colorNode = base;
  m.roughnessNode = float(0.42).mul(steel).add(float(0.3).mul(chrome)).add(float(0.85).mul(throat)).add(float(0.35).mul(gauge)).add(float(0.2).mul(lamp)).add(float(0.45).mul(red)).add(float(0.38).mul(bell));
  m.metalnessNode = float(0.55).mul(steel).add(chrome).add(float(0.3).mul(throat)).add(float(0.15).mul(red)).add(float(0.85).mul(bell));
  // The throat glows with the burn, white-orange deep in it fading to dull red at the lip; the lamp blinks.
  const heat = pow(h, 1.5).mul(glow);
  const throatGlow = mix(vec3(0.9, 0.12, 0.02), vec3(1.0, 0.65, 0.25), h).mul(heat).mul(3);
  m.emissiveNode = throatGlow.mul(throat).add(lampColour.mul(mix(0.6, 4, blink)).mul(lamp));
  m.name = 'jetpack-metal';
  return m;
}

/** The soft parts, by region: nylon webbing with a weave and stitched edges, quilted padding, moulded plastic, braided rubber hose. */
function softMaterial(): THREE.MeshStandardNodeMaterial {
  const { region, u } = regionOf();
  const h = uv().y;
  const webbing = isRegion(region, WEBBING);
  const pad = isRegion(region, PAD);
  const plastic = isRegion(region, PLASTIC);
  const rubber = isRegion(region, RUBBER);
  const weave = sin(h.mul(900)).mul(0.5).add(0.5).mul(0.15).add(0.85);
  // Quilting across the pads, and stitching dashed along their edges (u ≈ 0.25 and 0.75 are the strap's sides).
  const quilt = float(1).sub(float(1).sub(smoothstep(0.0, 0.08, abs(fract(h.mul(9)).sub(0.5)).mul(2).oneMinus())).mul(0.4));
  const edge = float(1).sub(smoothstep(0.02, 0.05, min(abs(u.sub(0.25)), abs(u.sub(0.75)))));
  const stitch = edge.mul(step(0.5, fract(h.mul(120))));
  const braid = sin(u.mul(Math.PI * 12).add(h.mul(500))).mul(0.5).add(0.5).mul(0.35).add(0.65);
  const c = color(0x23271d).mul(weave).mul(webbing)
    .add(mix(color(0x2c3024).mul(quilt), color(0x8a8668), stitch.mul(0.7)).mul(pad))
    .add(color(0x2a2c2f).mul(plastic))
    .add(color(0x121212).mul(braid).mul(rubber));
  const m = new THREE.MeshStandardNodeMaterial({ metalness: 0 });
  m.colorNode = c;
  m.roughnessNode = float(0.9).mul(webbing).add(float(0.92).mul(pad)).add(float(0.5).mul(plastic)).add(float(0.55).mul(rubber));
  m.name = 'jetpack-soft';
  return m;
}

/**
 * Line of sight through a tube along the mesh's Y axis: how far from the axis it passes, as a share of the tube's
 * radius there (0 on the axis, 1 at the rim), the F-35 plume's measure (jet-exhaust.ts).
 */
function axisDistance(): F {
  const eye = normalize(positionView.negate());
  const axis = normalize(modelViewMatrix.mul(vec4(0, 1, 0, 0)).xyz);
  const slant = sqrt(clamp(float(1).sub(dot(axis, eye).pow(2)), 0.09, 1));
  const facing = clamp(abs(dot(normalize(normalView), eye)).div(slant), 0, 1);
  return sqrt(clamp(float(1).sub(facing.mul(facing)), 0, 1));
}

/**
 * The flame: a white-blue core narrowing to a point inside an orange plume that reddens and frays toward its end, with
 * shock diamonds along the core at boost; noise streaming down it for turbulence, and each nozzle's length flickering
 * on its own. Premultiplied: it adds light and covers a little of what's behind, so it keeps its colour against a
 * bright sky instead of washing out to a pale streak.
 */
function flameMaterial(jet: JetUniform, noise: THREE.Texture): THREE.MeshBasicNodeMaterial {
  const { region: nozzle } = regionOf();
  const length = jet.x;
  const glow = jet.y;
  const boost = jet.z;
  const seed = jet.w;
  // CylinderGeometry's v runs 1 at the top (the nozzle) to 0 at the end.
  const s = float(1).sub(uv().y);
  const flick = texture(noise, vec2(time.mul(0.9).add(seed.mul(0.13)).add(nozzle.mul(0.37)), nozzle.mul(0.5).add(0.25))).r;
  const reach = mix(0.82, 1.15, flick);
  const rel = clamp(s.mul(FLAME_SPARE).div(reach), 0, 1);
  const metres = s.mul(length).mul(FLAME_SPARE);
  const d = axisDistance();
  const flow = texture(noise, vec2(metres.mul(2.4).sub(time.mul(mix(7, 15, boost))).mul(1 / 8), d.mul(0.3).add(seed.mul(0.37)).add(nozzle.mul(0.5)))).r;
  const start = smoothstep(0, 0.04, s);
  const coreWidth = mix(0.42, 0.06, pow(rel, 0.7));
  const core = exp(d.div(coreWidth).pow(2).mul(-2)).mul(float(1).sub(smoothstep(0.3, 0.85, rel))).mul(start);
  const envWidth = mix(1.0, 0.6, rel);
  const envelope = exp(d.div(envWidth).pow(2).mul(-1.3)).mul(pow(float(1).sub(rel), 0.9)).mul(start).mul(flow.mul(0.7).add(0.3));
  // Shock diamonds: about one bell diameter apart, fading down the flame.
  const cell = metres.sub(0.07).div(0.12).add(0.5);
  const alongCell = abs(fract(cell).sub(0.5)).mul(2);
  const rhombus = float(1).sub(smoothstep(0.55, 1, alongCell.add(d.div(coreWidth.mul(1.3)))));
  const diamond = rhombus.mul(exp(rel.mul(-2.4))).mul(float(1).sub(smoothstep(0.45, 0.9, rel))).mul(smoothstep(0.03, 0.06, metres)).mul(float(1).sub(alongCell.mul(0.5))).mul(boost);
  // The frame is tone mapped with AgX, which washes bright fire toward peach and white (fire-sheets.ts): the inputs are
  // redder than the look, and only the very core goes yellow-white.
  const coreColour = mix(vec3(2.4, 1.45, 0.45), vec3(2.0, 0.7, 0.06), smoothstep(0.05, 0.4, rel));
  const outer = mix(vec3(1.6, 0.28, 0.0), vec3(0.6, 0.04, 0.0), smoothstep(0.25, 0.9, rel));
  const rgb = coreColour.mul(core).add(vec3(2.2, 1.3, 0.4).mul(diamond)).add(outer.mul(envelope)).mul(glow);
  const cover = smoothstep(0, 0.4, core.add(envelope).add(diamond.mul(0.5))).mul(0.95).mul(min(glow, 1));
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.FrontSide });
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor;
  m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  m.colorNode = rgb;
  m.opacityNode = cover;
  m.toneMapped = false;
  m.fog = false;
  m.name = 'jetpack-flame';
  return m;
}

/** Heat shimmer under the bells: the frame behind, wobbled by noise streaming down, strongest near the bells and on the axis. */
function hazeMaterial(jet: JetUniform, noise: THREE.Texture): THREE.MeshBasicNodeMaterial {
  const { region: nozzle } = regionOf();
  const s = float(1).sub(uv().y);
  const d = axisDistance();
  const wobble = texture(noise, vec2(s.mul(3).sub(time.mul(5)).mul(1 / 8).add(nozzle.mul(0.5)), d.mul(3 / 8).add(jet.w.mul(0.37))));
  const n1 = wobble.r.mul(2).sub(1);
  const n2 = wobble.g.mul(2).sub(1);
  const mask = exp(d.mul(d).mul(-3)).mul(pow(float(1).sub(s), 1.2)).mul(smoothstep(0, 0.08, s)).mul(min(jet.y, 1));
  const offset = vec2(n1, n2).mul(mask).mul(float(0.02).div(max(positionView.z.negate(), 1.5)));
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false });
  m.colorNode = viewportSharedTexture(screenUV.add(offset)).rgb;
  m.opacityNode = clamp(mask.mul(2), 0, 1);
  m.toneMapped = false;
  m.fog = false;
  m.name = 'jetpack-haze';
  return m;
}

/** Whether a wearer's thrust puts a flame out, for the view and the debug hook. */
export const flaming = (thrust: number | undefined): boolean => (thrust ?? JetThrust.Off) !== JetThrust.Off;
