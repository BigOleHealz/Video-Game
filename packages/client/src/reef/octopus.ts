import * as THREE from 'three/webgpu';
import { abs, attribute, faceDirection, float, Fn, fract, mix, mx_noise_float, normalView, normalWorld, positionView, smoothstep, vec3, vertexColor } from 'three/tsl';
import { createRng, OCTO_ARM, OCTO_MANTLE, OctoGround, octopuses, WATER_LEVEL, waterClarity, type Land, type Octopus } from '@game/shared';
import { SEE_THROUGH } from '../underwater';
import { causticLight, throughWater } from './water-light';

/**
 * Octopuses on the reefs' sand and the shipwreck's decks (shared octopuses.ts places them). An octopus sits with its
 * arms spread and slowly curling, its mantle breathing, its skin mottled to match the ground under it and raised into
 * papillae. When a diver comes close it blanches, flushes dark, squirts a cloud of ink and jets off mantle first with
 * its arms trailing, lands at another of its spots, spreads its arms and fades back into the background.
 *
 * Nothing is downloaded. Each octopus near the camera is its own small mesh (about 3k triangles) whose vertices are
 * worked out on the CPU every frame: every arm is a chain of segments whose bend is integrated down its length (a
 * travelling curl wave, tips that roll up, the arm pressed flat where it meets the ground), skinned with rings in
 * parallel-transported frames so the suckers stay on the arm's underside however it twists. The skin's colour is
 * written per vertex too, so camouflage, blanching and the dark flush are just colours blended by state.
 */

type V3 = THREE.Node<'vec3'>;
type F = THREE.Node<'float'>;

export interface OctoQuality {
  range: number;
  /** Octopuses drawn at once (the nearest). */
  max: number;
  fromAbove: boolean;
}

export function octoQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): OctoQuality {
  if (tier === 'low') return { range: 18, max: 1, fromAbove: false };
  if (tier === 'medium') return { range: 28, max: 2, fromAbove: refraction };
  return { range: 36, max: 3, fromAbove: refraction };
}

const TAU = Math.PI * 2;
const ARMS = 8;
/** Spine points per arm, sides round each arm, rings along the head and sides round it, and web rows between arms. */
const SEG = 20;
const SIDES = 8;
const HEAD_RINGS = 16;
const HEAD_SIDES = 18;
const WEB = 6;
const EYE_ROWS = 5;
const EYE_COLS = 10;

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;

/** An arm's radius at u (0 base .. 1 tip), metres for a standard octopus. */
const armRadius = (u: number): number => 0.029 * (1 - u) ** 0.95 + 0.0017;
/** The head and mantle's radius along its axis (t: 0 the arm crown .. 1 the mantle's tip), and the axis' length. */
const HEAD_LENGTH = OCTO_MANTLE + 0.07;
function headRadius(t: number): number {
  // The crown, swelling to the eyes, a slight neck, the big rounded mantle, closing to a blunt tip.
  const crown = 0.036 + 0.02 * smooth(0, 0.16, t);
  const neck = -0.008 * Math.exp(-(((t - 0.33) / 0.07) ** 2));
  const mantle = 0.08 * Math.sin(Math.PI * Math.min(1, Math.max(0, (t - 0.22) / 0.8))) ** 0.7;
  const r = Math.max(crown * (1 - smooth(0.25, 0.5, t)), mantle) + neck;
  return t >= 1 ? 0 : r * (t > 0.92 ? Math.sqrt(Math.max(0, (1 - t) / 0.08)) : 1);
}

// ---------------------------------------------------------------------------------------------------------------
// Mesh layout: the vertex ranges and the static index buffer, the same for every octopus.

const ARM_VERTS = SEG * SIDES + 1;
const HEAD_START = ARMS * ARM_VERTS;
const HEAD_VERTS = HEAD_RINGS * HEAD_SIDES + 2;
const EYE_START = HEAD_START + HEAD_VERTS;
const EYE_VERTS = (EYE_ROWS + 1) * (EYE_COLS + 1);
const WEB_START = EYE_START + 2 * EYE_VERTS;
const WEB_VERTS = (WEB + 1) * 3;
const VERTS = WEB_START + ARMS * WEB_VERTS;

function buildIndex(): number[] {
  const index: number[] = [];
  for (let a = 0; a < ARMS; a++) {
    const o = a * ARM_VERTS;
    for (let j = 0; j < SEG - 1; j++) {
      for (let k = 0; k < SIDES; k++) {
        const p = o + j * SIDES + k;
        const q = o + j * SIDES + ((k + 1) % SIDES);
        index.push(p, q, p + SIDES, q, q + SIDES, p + SIDES);
      }
    }
    const tip = o + SEG * SIDES;
    for (let k = 0; k < SIDES; k++) index.push(o + (SEG - 1) * SIDES + k, o + (SEG - 1) * SIDES + ((k + 1) % SIDES), tip);
  }
  const h = HEAD_START;
  for (let i = 0; i < HEAD_RINGS - 1; i++) {
    for (let k = 0; k < HEAD_SIDES; k++) {
      const p = h + i * HEAD_SIDES + k;
      const q = h + i * HEAD_SIDES + ((k + 1) % HEAD_SIDES);
      index.push(p, p + HEAD_SIDES, q, q, p + HEAD_SIDES, q + HEAD_SIDES);
    }
  }
  const capLow = h + HEAD_RINGS * HEAD_SIDES;
  const capTip = capLow + 1;
  for (let k = 0; k < HEAD_SIDES; k++) {
    index.push(capLow, h + ((k + 1) % HEAD_SIDES), h + k);
    index.push(capTip, h + (HEAD_RINGS - 1) * HEAD_SIDES + k, h + (HEAD_RINGS - 1) * HEAD_SIDES + ((k + 1) % HEAD_SIDES));
  }
  for (let e = 0; e < 2; e++) {
    const o = EYE_START + e * EYE_VERTS;
    for (let i = 0; i < EYE_ROWS; i++) {
      for (let k = 0; k < EYE_COLS; k++) {
        const p = o + i * (EYE_COLS + 1) + k;
        index.push(p, p + EYE_COLS + 1, p + 1, p + 1, p + EYE_COLS + 1, p + EYE_COLS + 2);
      }
    }
  }
  for (let a = 0; a < ARMS; a++) {
    const o = WEB_START + a * WEB_VERTS;
    for (let j = 0; j < WEB; j++) {
      const r0 = o + j * 3;
      const r1 = r0 + 3;
      index.push(r0, r1, r0 + 1, r0 + 1, r1, r1 + 1, r0 + 1, r1 + 1, r0 + 2, r0 + 2, r1 + 1, r1 + 2);
    }
  }
  return index;
}

// ---------------------------------------------------------------------------------------------------------------
// The pose: what one octopus is doing this frame, turned into vertices.

/** Inputs to one frame's vertices (all in world axes, relative to the mesh's origin). */
export interface OctoPose {
  /** The arm crown (where the arms meet, under the head), the head's axis toward the mantle tip, and the way the eyes face. */
  crown: THREE.Vector3;
  axis: THREE.Vector3;
  facing: THREE.Vector3;
  /** Ground height under it (relative), or -Infinity in open water. */
  ground: number;
  /** 0 sat with arms spread .. 1 jetting with arms trailing behind the crown. */
  jet: number;
  /** Mantle breathing (0..1), and how the arms move: seconds for the waves, curl and spread amounts. */
  breath: number;
  time: number;
  size: number;
  seed: number;
  /** Colours: camouflage (by ground), pale (blanched), dark (flushed); weights sum to about 1. Papillae up (0..1). */
  ground2: OctoGround;
  pale: number;
  dark: number;
  papillae: number;
  /** Which arm is reaching out to feel around, and how far into the reach (0..1, 0 none). */
  probeArm: number;
  probe: number;
}

const spine: THREE.Vector3[][] = Array.from({ length: ARMS }, () => Array.from({ length: SEG }, () => new THREE.Vector3()));
const jetSpine = Array.from({ length: SEG }, () => new THREE.Vector3());
const t0 = new THREE.Vector3();
const n0 = new THREE.Vector3();
const b0 = new THREE.Vector3();
const tmp = new THREE.Vector3();
const side = new THREE.Vector3();
const front = new THREE.Vector3();
const up = new THREE.Vector3(0, 1, 0);

/** Writes an octopus' positions and per-vertex colour and papillae for `p` into the arrays. */
export function poseOctopus(p: OctoPose, pos: Float32Array, col: Float32Array, fx: Float32Array, pattern: Float32Array): void {
  const s = p.size;
  const L = OCTO_ARM * s;
  const seg = L / (SEG - 1);
  const rng = createRng(Math.floor(p.seed * 1e6));
  // The head's frame: axis toward the mantle tip, `front` toward the eyes, `side` across.
  const axis = p.axis;
  front.copy(p.facing).addScaledVector(axis, -p.facing.dot(axis)).normalize();
  side.crossVectors(axis, front).normalize();
  // The crown's plane: arms leave it outward round the axis (in the sitting pose that is nearly level).
  for (let a = 0; a < ARMS; a++) {
    const phase = rng.next() * TAU;
    const curl = 1.2 + rng.next() * 2.4;
    const spread = (rng.next() - 0.5) * 0.25;
    // Each arm curves off round the body one way or the other, some pulled in close, some out at full length.
    const coil = (rng.next() < 0.5 ? -1 : 1) * (0.5 + rng.next() * 1.8);
    const reach = 0.7 + rng.next() * 0.3;
    const phi = ((a + 0.5) / ARMS) * TAU + spread;
    // Outward from the crown, in the plane across the axis.
    const ox = Math.cos(phi);
    const oz = Math.sin(phi);
    const outward = tmp.copy(front).multiplyScalar(ox).addScaledVector(side, oz);
    const base = spine[a]![0]!.copy(p.crown).addScaledVector(outward, 0.03 * s).addScaledVector(axis, 0.006 * s);
    // --- Sitting: integrate the bend from the base, outward and down to the ground, along it, tip rolled up. ---
    const heading0 = Math.atan2(outward.z, outward.x);
    const probing = a === p.probeArm ? p.probe : 0;
    const wave = p.time * 0.55;
    let x = base.x;
    let y = base.y;
    let z = base.z;
    let pitch: number;
    for (let j = 1; j < SEG; j++) {
      const u = j / (SEG - 1);
      // Down off the crown, level along the ground; the tip rolls into a spiral that breathes in and out, mostly
      // flat on the ground and lifting a little at the very end.
      const roll = curl * (0.75 + 0.25 * Math.sin(wave * 0.9 + phase)) * smooth(0.5, 1, u);
      pitch = lerp(-0.75, 0, smooth(0, 0.22, u)) + roll * 0.18 * smooth(0.75, 1, u) + probing * 0.9 * smooth(0.2, 0.9, u);
      // The arm's own curve round the body, a slow side-to-side wave travelling out along it, and the spiral tip.
      const yaw = heading0 + coil * u ** 1.5 * (1 - probing * 0.7) + Math.sign(coil) * roll + 0.3 * u * Math.sin(wave - u * 4 + phase) + probing * 0.3 * Math.sin(p.time * 3 + phase) * u;
      const step = seg * reach * (1 + 0.3 * probing);
      x += Math.cos(pitch) * Math.cos(yaw) * step;
      y += Math.sin(pitch) * step;
      z += Math.cos(pitch) * Math.sin(yaw) * step;
      // Pressed on the ground: an arm can't go into the sand or the deck.
      if (Number.isFinite(p.ground)) y = Math.max(y, p.ground + armRadius(u) * s * 0.85);
      spine[a]![j]!.set(x, y, z);
    }
    // --- Jetting: the arms trail straight back from the crown in a loose bundle, rippling. ---
    if (p.jet > 0) {
      const back = t0.copy(axis).negate();
      jetSpine[0]!.copy(base);
      for (let j = 1; j < SEG; j++) {
        const u = j / (SEG - 1);
        const fan = 0.06 + 0.12 * u;
        const ripple = 0.12 * Math.sin(p.time * 7 - u * 6 + phase) * u;
        n0.copy(back).addScaledVector(outward, fan + ripple).normalize();
        jetSpine[j]!.copy(jetSpine[j - 1]!).addScaledVector(n0, seg);
      }
      for (let j = 0; j < SEG; j++) spine[a]![j]!.lerp(jetSpine[j]!, p.jet);
    }
  }

  // Skin the arms: rings in parallel-transported frames, the dorsal side starting up (away from the ground).
  for (let a = 0; a < ARMS; a++) {
    const sp = spine[a]!;
    const o = a * ARM_VERTS;
    n0.copy(axis);
    for (let j = 0; j < SEG; j++) {
      const u = j / (SEG - 1);
      t0.subVectors(sp[Math.min(SEG - 1, j + 1)]!, sp[Math.max(0, j - 1)]!).normalize();
      n0.addScaledVector(t0, -n0.dot(t0));
      if (n0.lengthSq() < 1e-8) n0.copy(up).addScaledVector(t0, -up.dot(t0));
      n0.normalize();
      b0.crossVectors(t0, n0);
      const r = armRadius(u) * s;
      for (let k = 0; k < SIDES; k++) {
        const ang = (k / SIDES) * TAU;
        // A little flatter top to bottom, the underside broad where the suckers are.
        const c = Math.cos(ang) * 0.85;
        const sn = Math.sin(ang);
        const i = (o + j * SIDES + k) * 3;
        pos[i] = sp[j]!.x + (n0.x * c + b0.x * sn) * r;
        pos[i + 1] = sp[j]!.y + (n0.y * c + b0.y * sn) * r;
        pos[i + 2] = sp[j]!.z + (n0.z * c + b0.z * sn) * r;
      }
    }
    const tip = (o + SEG * SIDES) * 3;
    t0.subVectors(sp[SEG - 1]!, sp[SEG - 2]!).normalize();
    pos[tip] = sp[SEG - 1]!.x + t0.x * 0.003 * s;
    pos[tip + 1] = sp[SEG - 1]!.y + t0.y * 0.003 * s;
    pos[tip + 2] = sp[SEG - 1]!.z + t0.z * 0.003 * s;
  }

  // The head and mantle: rings round the axis, breathing.
  const h = HEAD_START;
  for (let i = 0; i < HEAD_RINGS; i++) {
    const t = i / (HEAD_RINGS - 1) * 0.985;
    const swell = 1 + 0.07 * p.breath * smooth(0.35, 0.6, t);
    const r = headRadius(t) * s * swell;
    // The mantle sags a little toward the ground when sitting.
    const c = t0.copy(p.crown).addScaledVector(axis, t * HEAD_LENGTH * s);
    for (let k = 0; k < HEAD_SIDES; k++) {
      const ang = (k / HEAD_SIDES) * TAU;
      // Wider across than front to back round the eyes.
      const wide = 1 + 0.12 * Math.exp(-(((t - 0.17) / 0.1) ** 2));
      const v = (h + i * HEAD_SIDES + k) * 3;
      const fx2 = Math.cos(ang) * r;
      const sx = Math.sin(ang) * r * wide;
      pos[v] = c.x + front.x * fx2 + side.x * sx;
      pos[v + 1] = c.y + front.y * fx2 + side.y * sx;
      pos[v + 2] = c.z + front.z * fx2 + side.z * sx;
    }
  }
  const low = (h + HEAD_RINGS * HEAD_SIDES) * 3;
  pos[low] = p.crown.x - axis.x * 0.008 * s;
  pos[low + 1] = p.crown.y - axis.y * 0.008 * s;
  pos[low + 2] = p.crown.z - axis.z * 0.008 * s;
  const tipV = low + 3;
  pos[tipV] = p.crown.x + axis.x * HEAD_LENGTH * s;
  pos[tipV + 1] = p.crown.y + axis.y * HEAD_LENGTH * s;
  pos[tipV + 2] = p.crown.z + axis.z * HEAD_LENGTH * s;

  // Eyes: domes on the sides of the head, up a little, the pupil a horizontal bar.
  for (let e = 0; e < 2; e++) {
    const sgn = e ? 1 : -1;
    const t = 0.18;
    const ang = sgn * 1.15;
    const r = headRadius(t) * s * 1.12;
    const out = n0.copy(front).multiplyScalar(Math.cos(ang)).addScaledVector(side, Math.sin(ang)).addScaledVector(axis, 0.25).normalize();
    const centre = b0.copy(p.crown).addScaledVector(axis, t * HEAD_LENGTH * s).addScaledVector(out, r * 0.9);
    const er = 0.013 * s;
    const t1 = t0.copy(axis).addScaledVector(out, -axis.dot(out)).normalize();
    const t2 = tmp.crossVectors(out, t1);
    const o = EYE_START + e * EYE_VERTS;
    for (let i = 0; i <= EYE_ROWS; i++) {
      for (let k = 0; k <= EYE_COLS; k++) {
        const th = (i / EYE_ROWS) * Math.PI * 0.55;
        const ph = (k / EYE_COLS) * TAU;
        const v = (o + i * (EYE_COLS + 1) + k) * 3;
        const ct = Math.cos(th);
        const st = Math.sin(th);
        pos[v] = centre.x + (out.x * ct + (t1.x * Math.cos(ph) + t2.x * Math.sin(ph)) * st) * er;
        pos[v + 1] = centre.y + (out.y * ct + (t1.y * Math.cos(ph) + t2.y * Math.sin(ph)) * st) * er;
        pos[v + 2] = centre.z + (out.z * ct + (t1.z * Math.cos(ph) + t2.z * Math.sin(ph)) * st) * er;
      }
    }
  }

  // The web between neighbouring arms over their first stretch, sagging between them, shallower toward its edge.
  for (let a = 0; a < ARMS; a++) {
    const A = spine[a]!;
    const B = spine[(a + 1) % ARMS]!;
    const o = WEB_START + a * WEB_VERTS;
    for (let j = 0; j <= WEB; j++) {
      const webReach = 1 - smooth(0, WEB, j) * 0.55;
      const pa = A[j]!;
      const pb = B[j]!;
      const v = (o + j * 3) * 3;
      // From each arm's flank toward the middle; the middle draws back toward the crown at the web's edge.
      const mx = (pa.x + pb.x) / 2;
      const my = (pa.y + pb.y) / 2;
      const mz = (pa.z + pb.z) / 2;
      const k = 1 - webReach;
      pos[v] = lerp(pa.x, mx, 0.15);
      pos[v + 1] = lerp(pa.y, my, 0.15);
      pos[v + 2] = lerp(pa.z, mz, 0.15);
      pos[v + 3] = lerp(mx, p.crown.x, k * 0.7);
      pos[v + 4] = lerp(my, p.crown.y, k * 0.7) - 0.002 * s;
      pos[v + 5] = lerp(mz, p.crown.z, k * 0.7);
      pos[v + 6] = lerp(pb.x, mx, 0.15);
      pos[v + 7] = lerp(pb.y, my, 0.15);
      pos[v + 8] = lerp(pb.z, mz, 0.15);
    }
  }

  // Colour, per vertex, from its pattern values: the camouflage of the ground, blanched pale, or flushed dark.
  const camo = Math.max(0, 1 - p.pale - p.dark);
  const reef = p.ground2 === OctoGround.Reef;
  // Passing-cloud display: dark bands sweeping over the body now and then while it sits.
  const cloud = camo * Math.max(0, Math.sin(p.time * 0.21 + p.seed * 9)) ** 6;
  for (let v = 0; v < VERTS; v++) {
    const blot = pattern[v * 4]!;
    const fine = pattern[v * 4 + 1]!;
    const band = pattern[v * 4 + 2]!;
    const under = pattern[v * 4 + 3]!;
    const dark = reef ? [0.1, 0.05, 0.022] : [0.11, 0.045, 0.018];
    const light = reef ? [0.46, 0.28, 0.12] : [0.4, 0.19, 0.07];
    const spot = reef ? [0.55, 0.5, 0.42] : [0.45, 0.34, 0.24];
    const k = smooth(0.3, 0.7, blot);
    const white = smooth(0.86, 0.93, fine) * 0.7;
    const grain = 0.85 + 0.3 * fine;
    const shade = 1 - 0.45 * cloud * Math.max(0, Math.sin(band * 9 - p.time * 2.4)) ** 3;
    for (let c = 0; c < 3; c++) {
      let camoC = lerp(lerp(dark[c]!, light[c]!, k) * grain, spot[c]!, white) * shade;
      // Paler underneath (the web's underside and the arms' suckered side).
      camoC = lerp(camoC, [0.42, 0.34, 0.27][c]!, under * 0.45);
      const paleC = lerp(0.62, 0.72, fine) * [1, 0.96, 0.9][c]!;
      const darkC = lerp([0.3, 0.06, 0.025][c]!, [0.42, 0.12, 0.05][c]!, k) * lerp(1, 1.4, under);
      col[v * 3 + c] = camoC * camo + paleC * p.pale + darkC * p.dark;
    }
    fx[v] = p.papillae;
  }
}

/** Per-vertex static data: (part 0 head, 1 arm, 2 web, 3 eye; u along the arm or t along the head; cos to the underside; per-arm seed), and the pattern values. */
function staticAttributes(): { octo: Float32Array; pattern: Float32Array } {
  const octo = new Float32Array(VERTS * 4);
  const pattern = new Float32Array(VERTS * 4);
  const rng = createRng(0x0c7a);
  const noise = (x: number, y: number, z: number, f: number): number => {
    // Smooth pattern noise from a few seeded waves (enough for blotches; the shader adds fine detail).
    let t = 0;
    for (let i = 0; i < 5; i++) {
      const a = Math.sin(i * 12.9898 + f) * 43758.5453;
      const d = [Math.sin(a), Math.cos(a * 1.3), Math.sin(a * 0.7)];
      t += Math.sin((x * d[0]! + y * d[1]! + z * d[2]!) * f * (1 + i * 0.37) + i * 1.7);
    }
    return 0.5 + t / 10;
  };
  const set = (v: number, part: number, u: number, under: number, seed: number, px: number, py: number, pz: number, band: number): void => {
    octo.set([part, u, under, seed], v * 4);
    pattern.set([noise(px, py, pz, 9), noise(px, py, pz, 37), band, Math.max(0, under)], v * 4);
  };
  for (let a = 0; a < ARMS; a++) {
    const seed = rng.next();
    for (let j = 0; j < SEG; j++) {
      const u = j / (SEG - 1);
      for (let k = 0; k < SIDES; k++) {
        const ang = (k / SIDES) * TAU;
        set(a * ARM_VERTS + j * SIDES + k, 1, u, -Math.cos(ang), seed, a * 3.1 + u * 4, Math.cos(ang) * 0.3, Math.sin(ang) * 0.3, u * 2 + a * 0.13);
      }
    }
    set(a * ARM_VERTS + SEG * SIDES, 1, 1, 0, seed, a * 3.1 + 4, 0, 0, 2);
  }
  for (let i = 0; i < HEAD_RINGS; i++) {
    for (let k = 0; k < HEAD_SIDES; k++) {
      const t = i / (HEAD_RINGS - 1);
      const ang = (k / HEAD_SIDES) * TAU;
      set(HEAD_START + i * HEAD_SIDES + k, 0, t, 0, 0.5, t * 2.2, Math.cos(ang) * 0.8, Math.sin(ang) * 0.8, -t * 1.5);
    }
  }
  set(HEAD_START + HEAD_RINGS * HEAD_SIDES, 0, 0, 1, 0.5, 0, 0, 0, 0);
  set(HEAD_START + HEAD_RINGS * HEAD_SIDES + 1, 0, 1, 0, 0.5, 2.2, 0, 0, -1.5);
  for (let e = 0; e < 2; e++) {
    for (let i = 0; i <= EYE_ROWS; i++) {
      for (let k = 0; k <= EYE_COLS; k++) {
        const v = EYE_START + e * EYE_VERTS + i * (EYE_COLS + 1) + k;
        // u: 0 at the dome's crown .. 1 at its rim; `under` carries the angle round it for the bar pupil.
        set(v, 3, i / EYE_ROWS, Math.cos((k / EYE_COLS) * TAU), 0, e, i, k, 0);
      }
    }
  }
  for (let a = 0; a < ARMS; a++) {
    for (let j = 0; j <= WEB; j++) {
      for (let c = 0; c < 3; c++) set(WEB_START + a * WEB_VERTS + j * 3 + c, 2, j / (SEG - 1), 0.25, 0, a * 3.1 + c, j * 0.2, 0, (j / (SEG - 1)) * 2);
    }
  }
  return { octo, pattern };
}

/** The skin: vertex colours, suckers down the arms' undersides, papillae raised when it's camouflaged, eyes. */
function octoMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
  m.side = THREE.DoubleSide;
  const o = attribute('octo', 'vec4');
  const papillae = attribute('papillae', 'float');
  const part = o.x;
  const u = o.y;
  const under = o.z;
  const arm = smoothstep(0.5, 0.9, part).mul(float(1).sub(smoothstep(1.5, 1.9, part)));
  const eye = smoothstep(2.5, 2.9, part);
  const P = attribute('rest', 'vec3');
  // Fine mottling over the vertex colours: freckles and small blotches, strongest when camouflaged.
  const freckle = mx_noise_float(P.mul(55)).mul(0.5).add(0.5);
  const blotch = mx_noise_float(P.mul(18).add(3)).mul(0.5).add(0.5);
  let col: V3 = vertexColor().rgb.mul(mix(float(1), freckle.mul(0.5).add(0.75).mul(blotch.mul(0.5).add(0.75)), papillae.mul(0.8).add(0.2)));
  // Suckers: two staggered rows of pale rings down the underside of each arm, smaller toward the tip.
  const count = float(46);
  const along = u.mul(count);
  const row = smoothstep(0.55, 0.75, under);
  const cell = fract(along.add(smoothstep(0, 1, under).mul(0.5)));
  const ring = abs(cell.sub(0.5)).mul(2);
  const sucker = float(1).sub(smoothstep(0.55, 0.8, ring)).mul(row).mul(arm).mul(smoothstep(0.02, 0.08, u));
  const rim = smoothstep(0.25, 0.45, ring).mul(sucker);
  col = mix(col, vec3(0.5, 0.42, 0.36), rim.mul(0.35));
  col = mix(col, vec3(0.38, 0.3, 0.26), sucker.mul(float(1).sub(rim)).mul(0.5));
  // Eyes: a golden iris, a dark horizontal bar for the pupil, a skin-coloured rim.
  const bar = float(1).sub(smoothstep(0.18, 0.3, abs(under))).mul(float(1).sub(smoothstep(0.55, 0.7, u)));
  const iris = mix(vec3(0.72, 0.6, 0.3), vec3(0.03, 0.03, 0.03), bar);
  col = mix(col, iris, eye.mul(float(1).sub(smoothstep(0.7, 0.95, u))));
  m.colorNode = throughWater(col);
  m.emissiveNode = causticLight(0.6).mul(col).mul(normalWorld.y.max(0)).mul(faceDirection.max(0));
  m.roughnessNode = mix(float(0.62), float(0.15), eye);
  // Papillae: little skin bumps all over when it's camouflaged, smooth when it's jetting.
  const near = float(1).sub(smoothstep(1.5, 7, positionView.z.negate()));
  const bumps = smoothstep(0.35, 0.8, mx_noise_float(P.mul(80))).mul(0.0022).mul(papillae).add(mx_noise_float(P.mul(220)).mul(0.0003));
  const height: F = bumps.mul(near).mul(float(1).sub(eye)).mul(float(1).sub(sucker));
  m.normalNode = Fn(() => {
    const dHdx = height.dFdx();
    const dHdy = height.dFdy();
    const sx = positionView.dFdx();
    const sy = positionView.dFdy();
    const n = normalView;
    const r1 = sy.cross(n);
    const r2 = n.cross(sx);
    const det = sx.dot(r1).mul(faceDirection);
    const grad = det.sign().mul(dHdx.mul(r1).add(dHdy.mul(r2)));
    return det.abs().mul(n).sub(grad).normalize();
  })();
  return m;
}

// ---------------------------------------------------------------------------------------------------------------
// Behaviour.

/** What an octopus is doing. */
export const OctoState = { Sit: 0, Alarm: 1, Jet: 2, Land: 3 } as const;
export type OctoState = (typeof OctoState)[keyof typeof OctoState];

export interface OctoMind {
  state: OctoState;
  /** Seconds in the state. */
  t: number;
  spot: number;
  /** Where the jet started and where it's going (spot index). */
  from: number;
  to: number;
  /** How settled its colours are (0 just landed, dark .. 1 fully camouflaged), and seconds before it can take fright again. */
  calm: number;
  cooldown: number;
  /** An arm feeling around: which, and seconds into it. */
  probeArm: number;
  probeT: number;
}

export const ALARM_TIME = 0.35;
/** Jet speed (m/s): a startled octopus covers a few metres a second. */
export const JET_SPEED = 3.2;
export const LAND_TIME = 0.9;
/** A diver this close (m) frightens it. */
export const FRIGHT = 2.6;

export function newMind(): OctoMind {
  return { state: OctoState.Sit, t: 0, spot: 0, from: 0, to: 0, calm: 1, cooldown: 0, probeArm: -1, probeT: 0 };
}

/** Steps one octopus' mind by dt. `diverDist` is the nearest diver's distance to it (Infinity if none). Returns true on the frame it inks. */
export function stepOcto(o: Octopus, mind: OctoMind, dt: number, diverDist: number, rand: () => number): boolean {
  mind.t += dt;
  mind.cooldown = Math.max(0, mind.cooldown - dt);
  let inked = false;
  switch (mind.state) {
    case OctoState.Sit:
      mind.calm = Math.min(1, mind.calm + dt / 4);
      if (diverDist < FRIGHT && mind.cooldown <= 0) {
        mind.state = OctoState.Alarm;
        mind.t = 0;
      }
      // Now and then one arm reaches out to feel around.
      if (mind.probeArm < 0 && rand() < dt / 5) {
        mind.probeArm = Math.floor(rand() * ARMS);
        mind.probeT = 0;
      }
      break;
    case OctoState.Alarm:
      if (mind.t >= ALARM_TIME) {
        // Off to the spot furthest from the diver it can reach: the next one round.
        mind.from = mind.spot;
        mind.to = (mind.spot + 1 + Math.floor(rand() * (o.spots.length - 1))) % o.spots.length;
        mind.state = OctoState.Jet;
        mind.t = 0;
        inked = true;
      }
      break;
    case OctoState.Jet: {
      const a = o.spots[mind.from]!;
      const b = o.spots[mind.to]!;
      if (mind.t >= jetTime(a, b)) {
        mind.spot = mind.to;
        mind.state = OctoState.Land;
        mind.t = 0;
        mind.calm = 0;
      }
      break;
    }
    case OctoState.Land:
      if (mind.t >= LAND_TIME) {
        mind.state = OctoState.Sit;
        mind.t = 0;
        mind.cooldown = 3;
      }
      break;
  }
  if (mind.probeArm >= 0) {
    mind.probeT += dt;
    if (mind.probeT > 4 || mind.state !== OctoState.Sit) mind.probeArm = -1;
  }
  return inked;
}

const jetTime = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.max(1.2, Math.hypot(b.x - a.x, b.z - a.z) / JET_SPEED);

// ---------------------------------------------------------------------------------------------------------------
// The view.

interface Slot {
  mesh: THREE.Mesh;
  geometry: THREE.BufferGeometry;
  pos: Float32Array;
  col: Float32Array;
  fx: Float32Array;
  owner: number;
}

const pose: OctoPose = {
  crown: new THREE.Vector3(),
  axis: new THREE.Vector3(),
  facing: new THREE.Vector3(),
  ground: 0,
  jet: 0,
  breath: 0,
  time: 0,
  size: 1,
  seed: 0,
  ground2: OctoGround.Reef,
  pale: 0,
  dark: 0,
  papillae: 1,
  probeArm: -1,
  probe: 0,
};
const where = new THREE.Vector3();
const dir = new THREE.Vector3();

export class OctopusView {
  readonly group = new THREE.Group();
  readonly all: readonly Octopus[];
  readonly minds: OctoMind[];
  private slots: Slot[] = [];
  private material?: THREE.MeshStandardNodeMaterial;
  private index?: number[];
  private statics?: { octo: Float32Array; pattern: Float32Array; rest: Float32Array };
  private rng = createRng(0x1c70);
  /** Holds the clock (screenshots); null runs on. */
  frozen: number | null = null;
  drawn = 0;
  /** Called when an octopus inks: where, and the way it is jetting (unit). */
  onInk: ((x: number, y: number, z: number, dx: number, dy: number, dz: number) => void) | null = null;

  constructor(
    lands: readonly Land[],
    private readonly quality: OctoQuality,
  ) {
    this.group.name = 'octopuses';
    this.group.visible = false;
    this.all = octopuses(lands);
    this.minds = this.all.map(() => newMind());
  }

  /** Frightens octopus `i` now (debug). */
  scare(i: number): void {
    const m = this.minds[i];
    if (m && m.state === OctoState.Sit) {
      m.state = OctoState.Alarm;
      m.t = 0;
    }
  }

  /** Where octopus `i` is and what it's doing (tests, debug, aiming a screenshot). */
  stateOf(i: number): { x: number; y: number; z: number; state: OctoState; spot: number } | null {
    const o = this.all[i];
    const m = this.minds[i];
    if (!o || !m) return null;
    this.place(o, m, this.frozen ?? 0);
    return { x: where.x, y: where.y, z: where.z, state: m.state, spot: m.spot };
  }

  /** Works out the pose for `o` (into `pose`, crown in world space in `where`). */
  private place(o: Octopus, m: OctoMind, time: number): void {
    const s = o.size;
    const spot = o.spots[m.spot]!;
    pose.size = s;
    pose.seed = o.seed;
    pose.time = time + o.seed * 100;
    pose.breath = 0.5 + 0.5 * Math.sin(time * 2.1 + o.seed * 30);
    pose.probeArm = m.probeArm;
    pose.probe = m.probeArm >= 0 ? Math.sin(Math.min(1, m.probeT / 4) * Math.PI) : 0;
    const crownUp = 0.035 * s;
    const sitAxis = (yaw: number) => dir.set(Math.sin(yaw) * 0.62, 0.78, Math.cos(yaw) * 0.62).normalize();
    const facingOf = (yaw: number) => pose.facing.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    if (m.state === OctoState.Jet) {
      const a = o.spots[m.from]!;
      const b = o.spots[m.to]!;
      const k = Math.min(1, m.t / jetTime(a, b));
      const e = k * k * (3 - 2 * k);
      const hop = Math.sin(Math.PI * k) * Math.min(1.6, 0.25 * Math.hypot(b.x - a.x, b.z - a.z));
      where.set(lerp(a.x, b.x, e), lerp(a.y, b.y, e) + crownUp + hop, lerp(a.z, b.z, e));
      // Mantle first along the way it's going (and up, then down, with the hop).
      const vy = Math.cos(Math.PI * k) * hop * 0.6;
      pose.axis.set(b.x - a.x, vy, b.z - a.z).normalize();
      pose.facing.set(0, 1, 0);
      pose.jet = smooth(0, 0.25, m.t) * (1 - smooth(0.85, 1, k) * 0.3);
      pose.ground = -Infinity;
      pose.ground2 = b.ground;
      pose.pale = 0.15;
      pose.dark = 0.85;
      pose.papillae = 0;
    } else {
      const yaw = spot.yaw;
      where.set(spot.x, spot.y + crownUp, spot.z);
      pose.axis.copy(sitAxis(yaw));
      facingOf(yaw);
      pose.ground = spot.y;
      pose.ground2 = spot.ground;
      pose.jet = 0;
      if (m.state === OctoState.Land) {
        // Arms spreading out from the trail as it settles, the mantle swinging back up.
        const k = Math.min(1, m.t / LAND_TIME);
        pose.jet = 0.7 * (1 - smooth(0, 1, k));
        pose.pale = 0;
        pose.dark = 1;
        pose.papillae = 0.2 * k;
      } else if (m.state === OctoState.Alarm) {
        // Blanch white, then flush dark just before it goes.
        const k = m.t / ALARM_TIME;
        pose.pale = k < 0.6 ? smooth(0, 0.3, k) : 1 - smooth(0.6, 1, k);
        pose.dark = smooth(0.6, 1, k);
        pose.papillae = 1 - k;
        pose.axis.lerp(dir.set(0, 1, 0), smooth(0, 1, k) * 0.5).normalize();
      } else {
        // Settling: dark fades back to camouflage, papillae rise.
        pose.dark = 1 - smooth(0, 1, m.calm);
        pose.pale = 0;
        pose.papillae = smooth(0.4, 1, m.calm);
      }
    }
    // Relative to the mesh's origin (the crown), for precision.
    pose.crown.set(0, 0, 0);
    if (Number.isFinite(pose.ground)) pose.ground -= where.y;
  }

  update(clock: number, dt: number, camera: THREE.Camera, divers: readonly { x: number; y: number; z: number }[]): void {
    const time = this.frozen ?? clock;
    const step = this.frozen !== null ? 0 : Math.min(0.1, Math.max(0, dt));
    const c = camera.position;
    const under = c.y < WATER_LEVEL;
    const range = this.quality.range;
    const near = this.all.some((o) => o.spots.some((s) => (s.x - c.x) ** 2 + (s.z - c.z) ** 2 < (range + 12) ** 2));
    const visible = near && (under || (this.quality.fromAbove && c.y < WATER_LEVEL + 30 && waterClarity(c.x, c.z) > SEE_THROUGH));
    this.group.visible = visible;
    this.drawn = 0;
    if (!visible) return;
    // Minds run for the octopuses near the camera; the nearest few are drawn.
    const ranked: { i: number; d: number }[] = [];
    this.all.forEach((o, i) => {
      const m = this.minds[i]!;
      this.place(o, m, time);
      const d = Math.hypot(where.x - c.x, where.y - c.y, where.z - c.z);
      if (d > range + 12) return;
      let diver = Infinity;
      for (const p of divers) diver = Math.min(diver, Math.hypot(p.x - where.x, p.y - where.y, p.z - where.z));
      if (stepOcto(o, m, step, diver, () => this.rng.next()) && this.onInk) {
        const b = o.spots[m.to]!;
        const a = o.spots[m.from]!;
        dir.set(b.x - a.x, 0.3, b.z - a.z).normalize();
        this.onInk(where.x, where.y + 0.1, where.z, dir.x, dir.y, dir.z);
      }
      if (d < range) ranked.push({ i, d });
    });
    ranked.sort((a, b) => a.d - b.d);
    const show = ranked.slice(0, this.quality.max);
    while (this.slots.length < show.length) this.slots.push(this.makeSlot());
    this.slots.forEach((slot, k) => {
      const pick = show[k];
      slot.mesh.visible = !!pick;
      if (!pick) return;
      const o = this.all[pick.i]!;
      this.place(o, this.minds[pick.i]!, time);
      slot.mesh.position.copy(where);
      poseOctopus(pose, slot.pos, slot.col, slot.fx, this.statics!.pattern);
      const g = slot.geometry;
      g.getAttribute('position').needsUpdate = true;
      g.getAttribute('color').needsUpdate = true;
      g.getAttribute('papillae').needsUpdate = true;
      g.computeVertexNormals();
      slot.mesh.updateMatrix();
      this.drawn++;
    });
  }

  private makeSlot(): Slot {
    if (!this.material) {
      this.material = octoMaterial();
      this.index = buildIndex();
      const { octo, pattern } = staticAttributes();
      // The rest pose's positions, for the shader's skin detail to ride on the body.
      const rest = new Float32Array(VERTS * 3);
      const col = new Float32Array(VERTS * 3);
      const fx = new Float32Array(VERTS);
      this.place(this.all[0] ?? { site: 'reef', spots: [{ x: 0, y: 0, z: 0, yaw: 0, ground: OctoGround.Reef }], size: 1, seed: 0 }, newMind(), 0);
      pose.crown.set(0, 0, 0);
      poseOctopus(pose, rest, col, fx, pattern);
      this.statics = { octo, pattern, rest };
    }
    const pos = new Float32Array(VERTS * 3);
    const col = new Float32Array(VERTS * 3);
    const fx = new Float32Array(VERTS);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('papillae', new THREE.BufferAttribute(fx, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('octo', new THREE.BufferAttribute(this.statics!.octo, 4));
    g.setAttribute('rest', new THREE.BufferAttribute(this.statics!.rest, 3));
    g.setIndex(this.index!);
    g.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 3);
    const mesh = new THREE.Mesh(g, this.material);
    mesh.name = 'octopus';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    this.group.add(mesh);
    return { mesh, geometry: g, pos, col, fx, owner: -1 };
  }

  dispose(): void {
    for (const s of this.slots) s.geometry.dispose();
    this.material?.dispose();
    this.slots = [];
    this.group.clear();
  }
}

export const OCTO_VERTS = VERTS;
export const octoIndex = buildIndex;
