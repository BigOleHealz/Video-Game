import * as THREE from 'three/webgpu';
import { attribute, float, mix, mx_noise_float, normalWorld, positionLocal, positionWorld, sin, smoothstep, time, vec3, vertexColor } from 'three/tsl';
import { BALES, createRng, FOCSLE_AFT, HOUSE, MAIN_DECK, TANK_TOP, WRECK_SECTIONS, type WreckSection } from '@game/shared';
import { causticLight, throughWater } from './water-light';

/**
 * The things a diver finds inside the shipwreck that aren't the ship: a skeleton slumped against a bunk, bales of
 * contraband in the forward hold, a moray eel in a broken pipe and an octopus on the deck. All in one mesh, the
 * animals swaying in the vertex shader (`sway` is how far a vertex moves, `phase` when).
 */

type Tint = readonly [number, number, number];
const BONE: Tint = [0.78, 0.74, 0.62];
const WRAP: Tint = [0.24, 0.27, 0.2];
const WRAP_DARK: Tint = [0.12, 0.13, 0.12];
const TAPE: Tint = [0.62, 0.55, 0.3];
const BRICK: Tint = [0.86, 0.85, 0.8];
const EEL: Tint = [0.36, 0.4, 0.18];
const EEL_BELLY: Tint = [0.5, 0.52, 0.3];
const OCTOPUS: Tint = [0.34, 0.15, 0.1];
const EYE: Tint = [0.85, 0.75, 0.35];
const PIPE: Tint = [0.3, 0.22, 0.17];

const v3 = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export class Builder {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  sway: number[] = [];
  phase: number[] = [];
  /** Where the next shapes go: a section's frame (u, y, v as x, y, z) to the world. */
  frame = new THREE.Matrix4();
  section: WreckSection = WRECK_SECTIONS[0]!;
  local: { u: number; v: number; y: number }[] = [];
  /** Sway and phase for boxes (the eel's jaws move with its head). */
  swayNow = 0;
  phaseNow = 0;

  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, tint: Tint, sw: readonly [number, number, number] = [0, 0, 0], ph = 0): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a)).normalize().transformDirection(this.frame);
    [a, b, c].forEach((p, i) => {
      this.local.push({ u: p.x, v: p.z, y: p.y });
      const w = p.clone().applyMatrix4(this.frame);
      this.pos.push(w.x, w.y, w.z);
      this.nor.push(n.x, n.y, n.z);
      this.col.push(tint[0], tint[1], tint[2]);
      this.sway.push(sw[i]!);
      this.phase.push(ph);
    });
  }

  /** A tube through `points` with radii `radii`, `sides` round, sway rising along it from `sw0` to `sw1`. */
  tube(points: THREE.Vector3[], radii: number[], tint: Tint, sides = 6, sw0 = 0, sw1 = 0, ph = 0, capEnd = true): void {
    const rings: THREE.Vector3[][] = [];
    for (let i = 0; i < points.length; i++) {
      const p = points[i]!;
      const next = points[Math.min(points.length - 1, i + 1)]!;
      const prev = points[Math.max(0, i - 1)]!;
      const axis = new THREE.Vector3().subVectors(next, prev).normalize();
      const side = Math.abs(axis.y) < 0.9 ? v3(0, 1, 0) : v3(1, 0, 0);
      const e1 = new THREE.Vector3().crossVectors(axis, side).normalize();
      const e2 = new THREE.Vector3().crossVectors(axis, e1);
      rings.push(Array.from({ length: sides }, (_x, k) => {
        const t = (k / sides) * Math.PI * 2;
        return p.clone().addScaledVector(e1, Math.cos(t) * radii[i]!).addScaledVector(e2, Math.sin(t) * radii[i]!);
      }));
    }
    const swAt = (i: number) => sw0 + ((sw1 - sw0) * i) / Math.max(1, points.length - 1);
    for (let i = 0; i < rings.length - 1; i++) {
      for (let k = 0; k < sides; k++) {
        const j = (k + 1) % sides;
        const a = rings[i]![k]!;
        const b = rings[i]![j]!;
        const c = rings[i + 1]![j]!;
        const d = rings[i + 1]![k]!;
        this.tri(a, b, c, tint, [swAt(i), swAt(i), swAt(i + 1)], ph);
        this.tri(a, c, d, tint, [swAt(i), swAt(i + 1), swAt(i + 1)], ph);
      }
    }
    if (capEnd) {
      const last = rings.length - 1;
      for (let k = 0; k < sides; k++) this.tri(points[last]!, rings[last]![(k + 1) % sides]!, rings[last]![k]!, tint, [swAt(last), swAt(last), swAt(last)], ph);
    }
  }

  /** An ellipsoid at c with radii (rx, ry, rz), turned `turn` about y. */
  blob(c: THREE.Vector3, rx: number, ry: number, rz: number, tint: Tint, turn = 0, sw = 0, ph = 0, rows = 5, cols = 8): void {
    const m = new THREE.Matrix4().compose(c, new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), turn), v3(rx, ry, rz));
    const at = (r: number, k: number) => {
      const a = (r / rows) * Math.PI;
      const b = (k / cols) * Math.PI * 2;
      return v3(Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)).applyMatrix4(m);
    };
    for (let r = 0; r < rows; r++) {
      for (let k = 0; k < cols; k++) {
        const a = at(r, k);
        const b = at(r, k + 1);
        const cc = at(r + 1, k + 1);
        const d = at(r + 1, k);
        if (r > 0) this.tri(a, b, cc, tint, [sw, sw, sw], ph);
        if (r < rows - 1) this.tri(a, cc, d, tint, [sw, sw, sw], ph);
      }
    }
  }

  /** A box: centre, half sizes, turned about y then tipped about its own z (`pitch`) and x (`roll`). */
  box(cx: number, cy: number, cz: number, hx: number, hy: number, hz: number, tint: Tint, turn = 0, pitch = 0, roll = 0): void {
    const m = new THREE.Matrix4().compose(v3(cx, cy, cz), new THREE.Quaternion().setFromEuler(new THREE.Euler(roll, turn, pitch, 'YZX')), v3(1, 1, 1));
    const c = (sx: number, sy: number, sz: number) => v3(sx * hx, sy * hy, sz * hz).applyMatrix4(m);
    const p = [c(-1, -1, -1), c(1, -1, -1), c(1, 1, -1), c(-1, 1, -1), c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)];
    for (const [a, b, cc, d] of [[0, 3, 2, 1], [4, 5, 6, 7], [0, 4, 7, 3], [1, 2, 6, 5], [3, 7, 6, 2], [0, 1, 5, 4]] as const) {
      const sw = [this.swayNow, this.swayNow, this.swayNow] as const;
      this.tri(p[a]!, p[b]!, p[cc]!, tint, sw, this.phaseNow);
      this.tri(p[a]!, p[cc]!, p[d]!, tint, sw, this.phaseNow);
    }
  }

  use(section: WreckSection): void {
    this.section = section;
    this.frame.compose(v3(section.x, section.y, section.z), new THREE.Quaternion().setFromAxisAngle(v3(0, 1, 0), section.yaw), v3(1, 1, 1));
  }
}

/** A crewman who didn't get out: sat on deck A's floor, his back to the lower bunk, legs out, skull dropped forward. */
function skeleton(b: Builder): void {
  const floor = MAIN_DECK;
  const u = HOUSE.u0 + 1.55;
  const back = 2.85;
  const bone = (a: THREE.Vector3, c: THREE.Vector3, r: number) => b.tube([a, c], [r, r * 0.85], BONE, 5);
  // Spine up from the pelvis, leaning back on the bunk.
  const pelvis = v3(u, floor + 0.13, back - 0.25);
  const neck = v3(u + 0.04, floor + 0.68, back - 0.05);
  bone(pelvis, neck, 0.022);
  b.blob(pelvis, 0.15, 0.07, 0.11, BONE, 0.1);
  // Ribs: curved hoops either side of the spine.
  for (let i = 0; i < 6; i++) {
    const t = 0.25 + i * 0.1;
    const s = pelvis.clone().lerp(neck, t);
    for (const side of [-1, 1]) {
      const pts = [0, 0.33, 0.66, 1].map((k) => {
        const a = k * Math.PI * 0.9;
        return v3(s.x + side * Math.sin(a) * 0.13, s.y - k * 0.04, s.z - (1 - Math.cos(a)) * 0.09);
      });
      b.tube(pts, [0.01, 0.01, 0.01, 0.008], BONE, 4, 0, 0, 0, false);
    }
  }
  // Skull, slumped forward onto the chest, and the jaw dropped.
  b.blob(v3(u + 0.03, floor + 0.8, back - 0.14), 0.085, 0.1, 0.1, BONE);
  b.blob(v3(u + 0.03, floor + 0.71, back - 0.22), 0.06, 0.03, 0.05, BONE);
  for (const side of [-1, 1]) {
    b.blob(v3(u + 0.03 + side * 0.035, floor + 0.8, back - 0.235), 0.022, 0.02, 0.01, WRAP_DARK);
    // Arms: one down at the side, one fallen across the lap.
    const shoulder = v3(u + side * 0.17, floor + 0.62, back - 0.08);
    const elbow = side < 0 ? v3(u - 0.22, floor + 0.32, back - 0.12) : v3(u + 0.18, floor + 0.3, back - 0.3);
    const hand = side < 0 ? v3(u - 0.24, floor + 0.04, back - 0.3) : v3(u - 0.05, floor + 0.2, back - 0.48);
    bone(shoulder, elbow, 0.017);
    bone(elbow, hand, 0.014);
    // Legs out across the floor, one knee up.
    const hip = v3(u + side * 0.09, floor + 0.1, back - 0.32);
    const knee = side < 0 ? v3(u - 0.13, floor + 0.07, back - 0.75) : v3(u + 0.15, floor + 0.32, back - 0.62);
    const heel = side < 0 ? v3(u - 0.16, floor + 0.04, back - 1.2) : v3(u + 0.18, floor + 0.04, back - 0.98);
    bone(hip, knee, 0.024);
    bone(knee, heel, 0.019);
    b.box(heel.x, heel.y, heel.z - 0.07, 0.04, 0.025, 0.09, BONE);
  }
  // His boots and a torn oilskin under him.
  b.box(u, floor + 0.01, back - 0.45, 0.35, 0.01, 0.4, WRAP, 0.3);
}

/** Bales of contraband, shrink-wrapped and taped, stacked under the pontoon; one split, its bricks spilled. */
function bales(b: Builder): void {
  const rng = createRng(0xba1e);
  const B = BALES;
  const bale = (u: number, y: number, v: number, turn: number, pitch = 0, roll = 0) => {
    b.box(u, y + 0.22, v, 0.33, 0.22, 0.24, rng.next() < 0.5 ? WRAP : WRAP_DARK, turn, pitch, roll);
    for (const f of [-0.6, 0, 0.6]) b.box(u + Math.cos(turn) * f * 0.33, y + 0.22, v - Math.sin(turn) * f * 0.33, 0.035, 0.23, 0.25, TAPE, turn, pitch, roll);
  };
  const cols = 2;
  const rows = 4;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const u = B.u0 + 0.38 + i * 0.78;
      const v = B.v0 + 0.27 + j * 0.48;
      bale(u, TANK_TOP, v, (rng.next() - 0.5) * 0.1);
      if (j !== 1) bale(u + (rng.next() - 0.5) * 0.06, TANK_TOP + 0.46, v + (rng.next() - 0.5) * 0.04, (rng.next() - 0.5) * 0.15);
    }
  }
  // Fallen off the stack, and one burst open on the floor.
  bale(B.u0 - 0.6, TANK_TOP, B.v0 + 0.4, 0.7, 0, 0.25);
  bale(B.u1 + 0.5, TANK_TOP, B.v0 + 0.9, -0.5);
  b.box(B.u0 - 0.5, TANK_TOP + 0.08, B.v0 - 0.45, 0.36, 0.08, 0.26, WRAP_DARK, 0.2);
  for (let i = 0; i < 9; i++) {
    const u = B.u0 - 0.9 + rng.next() * 0.9;
    const v = B.v0 - 0.9 + rng.next() * 0.6;
    b.box(u, TANK_TOP + 0.04, v, 0.11, 0.04, 0.07, BRICK, rng.next() * 3, (rng.next() - 0.5) * 0.3);
  }
}

/** A broken pipe out of the fo'c'sle bulkhead, low in the forward hold, with a moray eel's head out of it. */
function moray(b: Builder): void {
  const y = TANK_TOP + 0.55;
  const v = 1.4;
  const wall = FOCSLE_AFT - 0.15;
  const mouth = wall - 0.75;
  // The pipe: a thick stub with a ragged end, and its flange on the bulkhead.
  b.tube([v3(wall, y, v), v3(mouth, y, v)], [0.2, 0.2], PIPE, 10, 0, 0, 0, false);
  b.tube([v3(mouth + 0.02, y, v), v3(wall, y, v)], [0.17, 0.17], PIPE, 10, 0, 0, 0, false);
  b.tube([v3(wall + 0.02, y, v), v3(wall - 0.05, y, v)], [0.3, 0.3], PIPE, 10);
  // The eel: body back in the pipe, head and neck out, mouth agape.
  const pts: THREE.Vector3[] = [];
  const radii: number[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    pts.push(v3(wall - 0.2 - t * 0.95, y - 0.05 + Math.sin(t * 2.5) * 0.04, v + Math.sin(t * 3) * 0.03));
    radii.push(0.085 - Math.max(0, t - 0.85) * 0.35);
  }
  b.tube(pts, radii, EEL, 7, 0, 1, 0.7);
  const head = pts.at(-1)!;
  // Head: a long snout over the gaping lower jaw, and the eyes high on it, all swaying with the neck.
  b.blob(v3(head.x - 0.07, head.y + 0.025, head.z), 0.13, 0.065, 0.07, EEL, 0, 1, 0.7, 5, 8);
  b.blob(v3(head.x - 0.06, head.y - 0.045, head.z), 0.11, 0.03, 0.055, EEL_BELLY, 0, 1, 0.7, 4, 8);
  b.blob(v3(head.x - 0.1, head.y - 0.005, head.z), 0.06, 0.03, 0.05, WRAP_DARK, 0, 1, 0.7, 4, 6);
  for (const side of [-1, 1]) b.blob(v3(head.x - 0.08, head.y + 0.065, head.z + side * 0.045), 0.014, 0.014, 0.014, WRAP_DARK, 0, 1, 0.7);
  b.swayNow = 0;
  b.phaseNow = 0;
}

/** An octopus on the main deck beside the aft hatch's coaming: its mantle up, arms curled out across the steel. */
function octopus(b: Builder): void {
  const c = v3(3.5, MAIN_DECK, -2.6);
  // Mantle up and back, head and eyes low over the arms' roots.
  b.blob(v3(c.x - 0.12, c.y + 0.36, c.z), 0.26, 0.3, 0.22, OCTOPUS, 0.4, 0.15, 2.1, 7, 12);
  b.blob(v3(c.x + 0.1, c.y + 0.16, c.z), 0.19, 0.14, 0.19, OCTOPUS, 0, 0.1, 2.1, 6, 10);
  for (const side of [-1, 1]) b.blob(v3(c.x + 0.16, c.y + 0.25, c.z + side * 0.12), 0.035, 0.035, 0.035, EYE, 0, 0.1, 2.1);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.3;
    const pts: THREE.Vector3[] = [];
    const radii: number[] = [];
    for (let i = 0; i <= 9; i++) {
      const t = i / 9;
      const r = 0.12 + t * 0.85;
      const curl = a + t * t * 1.4 * (k % 2 ? 1 : -1);
      pts.push(v3(c.x + 0.1 + Math.cos(curl) * r, c.y + 0.07 + t * t * t * 0.35, c.z + Math.sin(curl) * r));
      radii.push(0.065 * (1 - t) + 0.01);
    }
    b.tube(pts, radii, OCTOPUS, 6, 0, 1, k * 0.8);
  }
}

/** The finds as one geometry (world space) with a per-vertex `shade` from `light`, and its material. */
export function wreckFinds(light: (s: WreckSection, u: number, v: number, y: number) => number): { geometry: THREE.BufferGeometry; material: THREE.MeshStandardNodeMaterial } {
  const [bow, stern] = WRECK_SECTIONS as [WreckSection, WreckSection];
  const b = new Builder();
  const shade: number[] = [];
  const shadeFrom = (s: WreckSection) => {
    for (let i = shade.length; i < b.local.length; i++) shade.push(light(s, b.local[i]!.u, b.local[i]!.v, b.local[i]!.y));
  };
  b.use(stern);
  skeleton(b);
  shadeFrom(stern);
  b.use(bow);
  bales(b);
  moray(b);
  octopus(b);
  shadeFrom(bow);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(b.pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(b.nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(b.col, 3));
  g.setAttribute('shade', new THREE.Float32BufferAttribute(shade, 1));
  g.setAttribute('sway', new THREE.Float32BufferAttribute(b.sway, 1));
  g.setAttribute('phase', new THREE.Float32BufferAttribute(b.phase, 1));
  g.computeBoundingSphere();

  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
  m.name = 'shipwreck-finds';
  const sway = attribute('sway', 'float');
  const phase = attribute('phase', 'float');
  // The eel breathes and weaves its head; the octopus's arm tips curl and uncurl. Both slow.
  const t = time.mul(1.3).add(phase);
  const wave = vec3(sin(t.add(positionLocal.x.mul(3))).mul(0.035), sin(t.mul(0.7).add(positionLocal.z.mul(4))).mul(0.025), sin(t.mul(1.1).add(positionLocal.y.mul(5))).mul(0.035));
  m.positionNode = positionLocal.add(wave.mul(sway));
  const shadeNode = attribute('shade', 'float');
  // A fine mottle (bones stained, plastic fouled, skin patterned) over the base colours.
  // Animals (anything that sways) get a bolder pattern: an octopus's blotches, an eel's spots.
  const animal = smoothstep(0, 0.05, sway);
  const mottle = mx_noise_float(positionWorld.mul(mix(float(9), float(14), animal))).mul(mix(float(0.25), float(0.9), animal)).add(mix(float(0.9), float(0.85), animal)).max(0.25);
  const up = smoothstep(0.35, 0.9, normalWorld.y);
  const silt = mix(float(1), float(0.8), up.mul(float(1).sub(sway)));
  const color = vertexColor().rgb.mul(mottle).mul(silt).mul(shadeNode);
  m.colorNode = throughWater(color);
  m.emissiveNode = causticLight(1.1).mul(color).mul(up.mul(0.7).add(0.3)).mul(shadeNode.sub(0.4).max(0).mul(1.6));
  return { geometry: g, material: m };
}
