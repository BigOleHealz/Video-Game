import * as THREE from 'three/webgpu';
import { MARCH_BANNER, MARCH_LOOK, MARCH_SLOGANS, MARCHER_LOOKS } from '@game/shared';

/**
 * What the march on Cayo Pilar carries (shared/world/pilar-march.ts): placards on poles held up in front, and the front
 * row's banner between its two end marchers. Drawn only for marchers the pedestrian view draws (so its range and count
 * cull them: 50 m and the crowd allowance on Low), all of it rebuilt each frame into one mesh, one draw call, from the
 * hands' places once the walk has posed the body.
 *
 * Whoever holds something has that arm set in place over the walk: the upper arm down and a little forward, the
 * forearm up toward the pole (or forward, for the banner), so the hand stays put while the rest of them walks.
 */

/** Placard board (m) and where it sits over the hand; the pole's ends below and above the hand. */
const BOARD = { w: 0.62, h: 0.46, above: 0.92 } as const;
const POLE = { below: 0.32, above: 1.15, half: 0.016 } as const;
/** The banner's height, hung from the holders' hands, and how far in front of them it hangs (m). */
const BANNER = { h: 0.82, out: 0.08 } as const;
/** The two holders must be about one row's width apart to carry it (m). */
const BANNER_SPAN = { min: 3.5, max: 9 } as const;

/** The atlas: one cell per slogan (two across, three down), the banner's strip, and a strip of wood for the poles (px). */
const ATLAS = { w: 1024, cellW: 512, cellH: 384, bannerH: 128, woodH: 32 } as const;
const ATLAS_H = ATLAS.cellH * 3 + ATLAS.bannerH + ATLAS.woodH;
/** Each slogan's board and lettering. */
const COLOURS: readonly (readonly [string, string])[] = [
  ['#f4f1e8', '#141414'],
  ['#f2c94c', '#141414'],
  ['#161616', '#f4f1e8'],
  ['#f4f1e8', '#7a1414'],
  ['#161616', '#f2c94c'],
  ['#f4f1e8', '#1d2a4a'],
];

const MAX_QUADS = 6 * 32 + 2;

/** Atlas rectangles in UV (u0, v0, u1, v1; v up). */
type Rect = readonly [number, number, number, number];
const uvRect = (x: number, y: number, w: number, h: number): Rect => [x / ATLAS.w, 1 - (y + h) / ATLAS_H, (x + w) / ATLAS.w, 1 - y / ATLAS_H];
const SLOGAN_UV: readonly Rect[] = MARCH_SLOGANS.map((_, i) => uvRect((i % 2) * ATLAS.cellW + 6, Math.floor(i / 2) * ATLAS.cellH + 6, ATLAS.cellW - 12, ATLAS.cellH - 12));
const BANNER_UV = uvRect(0, ATLAS.cellH * 3, ATLAS.w, ATLAS.bannerH);
const WOOD_UV = uvRect(0, ATLAS.cellH * 3 + ATLAS.bannerH + 4, ATLAS.w, ATLAS.woodH - 8);

/** Lettering that fills a box: words wrapped into as few lines as fit, as large as fit. */
function letter(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, w: number, h: number): void {
  const words = text.split(' ');
  let best: { lines: string[]; size: number } = { lines: [text], size: 8 };
  for (let n = 1; n <= Math.min(3, words.length); n++) {
    const per = Math.ceil(words.length / n);
    const lines: string[] = [];
    for (let i = 0; i < words.length; i += per) lines.push(words.slice(i, i + per).join(' '));
    let size = Math.floor((h * 0.82) / (lines.length * 1.08));
    ctx.font = `900 ${size}px Arial, Helvetica, sans-serif`;
    const widest = Math.max(...lines.map((l) => ctx.measureText(l).width));
    if (widest > w * 0.9) size = Math.floor((size * w * 0.9) / widest);
    if (size > best.size) best = { lines, size };
  }
  ctx.font = `900 ${best.size}px Arial, Helvetica, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const lh = best.size * 1.08;
  best.lines.forEach((l, i) => ctx.fillText(l, x + w / 2, y + h / 2 + (i - (best.lines.length - 1) / 2) * lh));
}

function atlas(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS.w;
  canvas.height = ATLAS_H;
  const ctx = canvas.getContext('2d')!;
  MARCH_SLOGANS.forEach((text, i) => {
    const x = (i % 2) * ATLAS.cellW;
    const y = Math.floor(i / 2) * ATLAS.cellH;
    const [bg, fg] = COLOURS[i % COLOURS.length]!;
    ctx.fillStyle = bg;
    ctx.fillRect(x, y, ATLAS.cellW, ATLAS.cellH);
    ctx.fillStyle = fg;
    letter(ctx, text, x + 20, y + 20, ATLAS.cellW - 40, ATLAS.cellH - 40);
  });
  // The banner: white letters on black, a yellow rule along its edges.
  const by = ATLAS.cellH * 3;
  ctx.fillStyle = '#121212';
  ctx.fillRect(0, by, ATLAS.w, ATLAS.bannerH);
  ctx.fillStyle = '#f2c94c';
  ctx.fillRect(0, by + 6, ATLAS.w, 5);
  ctx.fillRect(0, by + ATLAS.bannerH - 11, ATLAS.w, 5);
  ctx.fillStyle = '#f4f1e8';
  letter(ctx, MARCH_BANNER, 30, by + 14, ATLAS.w - 60, ATLAS.bannerH - 28);
  // Pale pine for the poles.
  ctx.fillStyle = '#b8935f';
  ctx.fillRect(0, by + ATLAS.bannerH, ATLAS.w, ATLAS.woodH);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

const UP = new THREE.Vector3(0, 1, 0);
const t = {
  a: new THREE.Vector3(), b: new THREE.Vector3(), cur: new THREE.Vector3(), d1: new THREE.Vector3(), d2: new THREE.Vector3(),
  q: new THREE.Quaternion(), wq: new THREE.Quaternion(), pq: new THREE.Quaternion(),
  f: new THREE.Vector3(), r: new THREE.Vector3(), hand: new THREE.Vector3(), c: new THREE.Vector3(),
  p0: new THREE.Vector3(), p1: new THREE.Vector3(), p2: new THREE.Vector3(), p3: new THREE.Vector3(),
};

/** Turns `bone` (keeping its place) so the line to `child` runs along world direction `dir`. */
function aim(bone: THREE.Object3D, child: THREE.Object3D, dir: THREE.Vector3): void {
  bone.getWorldPosition(t.a);
  child.getWorldPosition(t.b);
  t.cur.subVectors(t.b, t.a);
  if (t.cur.lengthSq() < 1e-8) return;
  t.cur.normalize();
  t.q.setFromUnitVectors(t.cur, dir);
  bone.getWorldQuaternion(t.wq).premultiply(t.q);
  if (bone.parent) bone.parent.getWorldQuaternion(t.pq);
  else t.pq.identity();
  bone.quaternion.copy(t.pq.invert().multiply(t.wq));
  bone.updateMatrixWorld(true);
}

interface Arm {
  upper: THREE.Object3D;
  fore: THREE.Object3D;
  hand: THREE.Object3D;
}

/** A banner holder's inner hand this frame, and which end they hold. */
interface Grip {
  end: 'left' | 'right';
  x: number;
  y: number;
  z: number;
  fx: number;
  fz: number;
}

export class PilarMarchView {
  readonly mesh: THREE.Mesh;
  private readonly geometry = new THREE.BufferGeometry();
  private readonly pos = new Float32Array(MAX_QUADS * 4 * 3);
  private readonly nor = new Float32Array(MAX_QUADS * 4 * 3);
  private readonly uv = new Float32Array(MAX_QUADS * 4 * 2);
  private readonly texture = atlas();
  private readonly material: THREE.MeshStandardNodeMaterial;
  private quads = 0;
  private readonly grips: Grip[] = [];
  /** Each drawn avatar's arm bones, found once (null: the rig has none). */
  private readonly arms = new WeakMap<THREE.Object3D, { L: Arm | null; R: Arm | null }>();

  constructor(parent: THREE.Object3D) {
    const index = new Uint16Array(MAX_QUADS * 6);
    for (let q = 0; q < MAX_QUADS; q++) index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
    this.geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.geometry.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('normal', new THREE.BufferAttribute(this.nor, 3).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    this.geometry.setDrawRange(0, 0);
    this.material = new THREE.MeshStandardNodeMaterial({ map: this.texture, roughness: 0.85, metalness: 0 });
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'march-signs';
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    parent.add(this.mesh);
  }

  /** How many placards and banners are drawn now (tests). */
  get shown(): number {
    return this.quads;
  }

  begin(): void {
    this.quads = 0;
    this.grips.length = 0;
  }

  /** A marcher drawn on their feet this frame, after the walk has posed them: their arm set and what they hold placed. */
  pose(_id: number, look: number, avatar: THREE.Object3D): void {
    const m = MARCHER_LOOKS[look - MARCH_LOOK];
    if (!m || (m.sign < 0 && !m.banner)) return;
    const arms = this.armsOf(avatar);
    // The way they face (yaw 0 faces -Z) and their right.
    const yaw = avatar.rotation.y;
    t.f.set(-Math.sin(yaw), 0, -Math.cos(yaw));
    t.r.set(Math.cos(yaw), 0, -Math.sin(yaw));
    if (m.banner) {
      // The banner's end in the inner hand: the right hand on its left end, the left on its right end.
      const inner = m.banner === 'left' ? 1 : -1;
      const arm = m.banner === 'left' ? arms.R : arms.L;
      if (!arm) return;
      this.hold(arm, t.d1.copy(t.f).multiplyScalar(0.28).addScaledVector(t.r, 0.1 * inner).addScaledVector(UP, -0.95), t.d2.copy(t.f).multiplyScalar(0.92).addScaledVector(UP, 0.3));
      arm.hand.getWorldPosition(t.hand);
      this.grips.push({ end: m.banner, x: t.hand.x, y: t.hand.y, z: t.hand.z, fx: t.f.x, fz: t.f.z });
      return;
    }
    const arm = arms.R;
    if (!arm) return;
    this.hold(arm, t.d1.copy(t.f).multiplyScalar(0.3).addScaledVector(t.r, 0.12).addScaledVector(UP, -0.95), t.d2.copy(t.f).multiplyScalar(0.72).addScaledVector(t.r, -0.06).addScaledVector(UP, 0.7));
    arm.hand.getWorldPosition(t.hand);
    this.placard(t.hand, m.sign);
  }

  end(): void {
    this.banner();
    const n = this.quads;
    this.geometry.setDrawRange(0, n * 6);
    this.mesh.visible = n > 0;
    if (!n) return;
    for (const name of ['position', 'normal', 'uv'] as const) {
      const attr = this.geometry.getAttribute(name) as THREE.BufferAttribute;
      attr.clearUpdateRanges();
      attr.addUpdateRange(0, n * 4 * attr.itemSize);
      attr.needsUpdate = true;
    }
  }

  private armsOf(avatar: THREE.Object3D): { L: Arm | null; R: Arm | null } {
    let a = this.arms.get(avatar);
    if (!a) {
      const arm = (s: 'L' | 'R'): Arm | null => {
        const upper = avatar.getObjectByName(`Bip01_${s}_UpperArm`);
        const fore = avatar.getObjectByName(`Bip01_${s}_Forearm`);
        const hand = avatar.getObjectByName(`Bip01_${s}_Hand`);
        return upper && fore && hand ? { upper, fore, hand } : null;
      };
      a = { L: arm('L'), R: arm('R') };
      this.arms.set(avatar, a);
    }
    return a;
  }

  /** Sets an arm: the upper arm along `upper`, the forearm along `fore` (world directions). */
  private hold(arm: Arm, upper: THREE.Vector3, fore: THREE.Vector3): void {
    upper.normalize();
    fore.normalize();
    aim(arm.upper, arm.fore, upper);
    aim(arm.fore, arm.hand, fore);
  }

  /** A placard on its pole, the pole upright through the hand, the board facing the way they walk, lettered both sides. */
  private placard(hand: THREE.Vector3, sign: number): void {
    if (this.quads + 6 > MAX_QUADS) return;
    const uv = SLOGAN_UV[sign % SLOGAN_UV.length]!;
    // The board, front (seen from ahead) and back (seen from behind), each reading the right way round.
    t.c.copy(hand).addScaledVector(UP, BOARD.above).addScaledVector(t.f, 0.03);
    const hw = BOARD.w / 2;
    const hh = BOARD.h / 2;
    const corner = (out: THREE.Vector3, side: number, up: number, ahead: number): THREE.Vector3 => out.copy(t.c).addScaledVector(t.r, side).addScaledVector(UP, up).addScaledVector(t.f, ahead);
    this.quad(corner(t.p0, hw, -hh, 0.006), corner(t.p1, -hw, -hh, 0.006), corner(t.p2, -hw, hh, 0.006), corner(t.p3, hw, hh, 0.006), uv);
    this.quad(corner(t.p0, -hw, -hh, -0.006), corner(t.p1, hw, -hh, -0.006), corner(t.p2, hw, hh, -0.006), corner(t.p3, -hw, hh, -0.006), uv);
    // The pole: two crossed strips, each lit from both sides.
    const lo = hand.y - POLE.below;
    const hi = hand.y + POLE.above;
    for (const across of [t.r, t.f]) {
      t.p0.copy(hand).addScaledVector(across, -POLE.half).setY(lo);
      t.p1.copy(hand).addScaledVector(across, POLE.half).setY(lo);
      t.p2.copy(hand).addScaledVector(across, POLE.half).setY(hi);
      t.p3.copy(hand).addScaledVector(across, -POLE.half).setY(hi);
      this.quad(t.p0, t.p1, t.p2, t.p3, WOOD_UV);
      this.quad(t.p1, t.p0, t.p3, t.p2, WOOD_UV);
    }
  }

  /** The front row's banner, between its holders' hands, when both are drawn and about a row's width apart. */
  private banner(): void {
    const l = this.grips.find((g) => g.end === 'left');
    const r = this.grips.find((g) => g.end === 'right');
    if (!l || !r || this.quads + 2 > MAX_QUADS) return;
    const span = Math.hypot(r.x - l.x, r.z - l.z);
    if (span < BANNER_SPAN.min || span > BANNER_SPAN.max) return;
    const fx = (l.fx + r.fx) / 2;
    const fz = (l.fz + r.fz) / 2;
    const top = (l.y + r.y) / 2 + 0.06;
    // This face looks back (from behind, the left holder's end is on the viewer's left); the next looks ahead.
    t.p0.set(l.x + fx * BANNER.out, top - BANNER.h, l.z + fz * BANNER.out);
    t.p1.set(r.x + fx * BANNER.out, top - BANNER.h, r.z + fz * BANNER.out);
    t.p2.set(r.x + fx * BANNER.out, top, r.z + fz * BANNER.out);
    t.p3.set(l.x + fx * BANNER.out, top, l.z + fz * BANNER.out);
    this.quad(t.p0, t.p1, t.p2, t.p3, BANNER_UV);
    // The front, reading the right way round for whoever meets the march.
    this.quad(t.p1, t.p0, t.p3, t.p2, BANNER_UV);
  }

  /** One quad, corners counter-clockwise seen from the side it faces: bottom left, bottom right, top right, top left. */
  private quad(bl: THREE.Vector3, br: THREE.Vector3, tr: THREE.Vector3, tl: THREE.Vector3, uv: Rect): void {
    const q = this.quads++;
    const p = this.pos;
    const n = this.nor;
    const o = q * 12;
    for (const [i, v] of [bl, br, tr, tl].entries()) {
      p[o + i * 3] = v.x;
      p[o + i * 3 + 1] = v.y;
      p[o + i * 3 + 2] = v.z;
    }
    t.a.subVectors(br, bl).cross(t.b.subVectors(tl, bl)).normalize();
    for (let i = 0; i < 4; i++) {
      n[o + i * 3] = t.a.x;
      n[o + i * 3 + 1] = t.a.y;
      n[o + i * 3 + 2] = t.a.z;
    }
    const u = this.uv;
    const k = q * 8;
    u.set([uv[0], uv[1], uv[2], uv[1], uv[2], uv[3], uv[0], uv[3]], k);
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
  }
}
