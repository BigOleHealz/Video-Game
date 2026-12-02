import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, mix, sin, texture, uniform, uv, vec3, vertexColor } from 'three/tsl';
import { LUCERO, LUCERO_CANOPY, LUCERO_CURB_OUT, LUCERO_DOOR, LUCERO_DOOR_HEIGHT, LUCERO_POSTS, LUCERO_ROPES, LUCERO_VALET, LUCERO_WALL_ROPE, LUCERO_POST_HEIGHT, type Footprint } from '@game/shared';

/**
 * Club Lucero's look: a black lacquer box that reads as a gentlemen's club from the end of the street. Each street face
 * carries a black sign board with LUCERO in hot-pink neon tubes, GENTLEMEN'S CLUB under it, a neon pole-dancer
 * silhouette either side and a pink border; a blade sign at the corner spells GIRLS down its length; the ground floor
 * is blacked-out glass with LIVE DANCERS and OPEN LATE lettered in neon, and the roof is ringed in violet. The south
 * face, on the drive to the casino, is the way in: a black canopy with downlights over a red carpet to the curb, chrome
 * posts and a velvet rope queue along the wall, and a valet stand at the curb (shared club-lucero.ts places all of it,
 * and the server's colliders). The north face has a hooded side door. After dark a
 * pink and violet glow spills over the sidewalk.
 *
 * Everything is procedural (canvas textures, no downloads) and four draws: the trim (one merged mesh, vertex colours,
 * with its neon glowing per vertex), the glass, the sign lettering (one canvas atlas), and the glow decals.
 */

const PINK = 0xff2fa8;
const VIOLET = 0x9a4dff;
const WARM = 0xffe6c4;
const BLACK = 0x0e0c11;
const LACQUER = 0x0b090d;
const CHROME = 0xd9dbe0;
const VELVET = 0x8a0f24;
const CARPET = 0x8c0d22;
const BRASS = 0xc89b4a;

const NORTH = LUCERO.z - LUCERO.d / 2;
const SOUTH = LUCERO.z + LUCERO.d / 2;
/** Sidewalk paving's top (block-view.ts lays it at about 1 cm). */
const PAVING = 0.012;

/** A street face: world x of a point `u` metres right of the face's centre (as seen from outside), z of `out` metres out. */
interface Face {
  x(u: number): number;
  z(out: number): number;
  /** +1 on the south face, -1 on the north: the outward normal's z. */
  nz: number;
}
/**
 * The black skin over the kit's walls: thick enough to bury its window frames, piers and door surround. Everything on a
 * street face is measured out from the skin's face.
 */
const SKIN = 0.25;
/** The doors' height (the walk-in club's real doorway: shared LUCERO_DOOR_HEIGHT). */
const DOOR_TOP = LUCERO_DOOR_HEIGHT;
const FACES: { north: Face; south: Face } = {
  north: { x: (u) => LUCERO.x - u, z: (out) => NORTH - SKIN - out, nz: -1 },
  south: { x: (u) => LUCERO.x + u, z: (out) => SOUTH + SKIN + out, nz: 1 },
};
/** The face with the real door (the walk-in's), the canopy and the carpet; the other has a side door under a hood. */
const FRONT: keyof typeof FACES = LUCERO_DOOR.out > 0 ? 'south' : 'north';
/** The way out of the front along z. */
const OUT = LUCERO_DOOR.out;

// ---------------------------------------------------------------------------------------------------------------------
// Canvas art.

const FONT = (px: number, weight = 700) => `${weight} ${px}px "Futura", "Century Gothic", "Avenir Next", "Josefin Sans", "Trebuchet MS", sans-serif`;

/** A round-capped limb through `pts`, tapering through the widths `w` (one per point). */
function limb(g: CanvasRenderingContext2D, pts: [number, number][], w: number[]): void {
  g.lineCap = 'round';
  g.strokeStyle = g.fillStyle;
  for (let i = 0; i < pts.length - 1; i++) {
    const [a, b] = [pts[i]!, pts[i + 1]!];
    for (let s = 0; s < 8; s++) {
      const t0 = s / 8;
      const t1 = (s + 1) / 8;
      g.lineWidth = w[i]! + (w[i + 1]! - w[i]!) * ((t0 + t1) / 2);
      g.beginPath();
      g.moveTo(a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0);
      g.lineTo(a[0] + (b[0] - a[0]) * t1, a[1] + (b[1] - a[1]) * t1);
      g.stroke();
    }
  }
}

/**
 * A pole dancer in silhouette, in a 256 x 512 box: one hand high on the pole, back arched, hair down, one leg hooked round
 * the pole. Facing right (the pole is on her right). Suggestive, not explicit: a silhouette, like every roadside club sign.
 */
export function drawDancer(g: CanvasRenderingContext2D): void {
  const P = 176;
  g.fillRect(P - 4, 0, 8, 512);
  // Head tipped back, hair down her back.
  g.beginPath();
  g.ellipse(132, 74, 16, 19, -0.35, 0, Math.PI * 2);
  g.fill();
  g.beginPath();
  g.moveTo(140, 58);
  g.bezierCurveTo(112, 48, 100, 80, 104, 110);
  g.bezierCurveTo(106, 140, 96, 160, 88, 178);
  g.bezierCurveTo(108, 170, 118, 140, 120, 112);
  g.bezierCurveTo(122, 96, 128, 86, 136, 82);
  g.closePath();
  g.fill();
  // Torso: arched back, hourglass.
  g.beginPath();
  g.moveTo(128, 92);
  g.bezierCurveTo(118, 112, 114, 136, 118, 160);
  g.bezierCurveTo(122, 184, 124, 196, 118, 214);
  g.bezierCurveTo(100, 236, 96, 262, 108, 284);
  g.lineTo(150, 286);
  g.bezierCurveTo(156, 262, 150, 236, 146, 218);
  g.bezierCurveTo(144, 200, 148, 182, 158, 168);
  g.bezierCurveTo(170, 158, 170, 136, 156, 126);
  g.bezierCurveTo(148, 118, 146, 104, 142, 92);
  g.closePath();
  g.fill();
  // The raised arm, her hand round the pole overhead; the other hand on her hip.
  limb(g, [[128, 112], [150, 66], [P - 2, 26]], [17, 12, 9]);
  g.beginPath();
  g.ellipse(P, 24, 8, 10, 0, 0, Math.PI * 2);
  g.fill();
  limb(g, [[124, 116], [108, 170], [124, 214]], [15, 11, 9]);
  // The standing leg, on tiptoe in a heel.
  limb(g, [[122, 270], [126, 360], [130, 452], [134, 486]], [36, 22, 12, 8]);
  g.beginPath();
  g.moveTo(128, 482);
  g.lineTo(150, 500);
  g.lineTo(146, 506);
  g.lineTo(130, 498);
  g.closePath();
  g.fill();
  g.fillRect(128, 488, 4, 20);
  // The hooked leg: thigh up round the pole, calf folded back, toes pointed.
  limb(g, [[138, 272], [200, 300], [168, 380], [158, 400]], [32, 18, 11, 7]);
}

/** Neon tube lettering: a soft halo, the tube in its colour, and a hot white-ish core. */
export function neonText(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, px: number, maxW: number, color: string, spacing = 0): void {
  g.save();
  g.font = FONT(px);
  g.letterSpacing = `${spacing}px`;
  const fit = g.measureText(text).width;
  if (fit > maxW) {
    px = Math.floor((px * maxW) / fit);
    g.font = FONT(px);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.shadowColor = color;
  g.shadowBlur = px * 0.15;
  g.strokeStyle = color;
  g.lineWidth = Math.max(3, px * 0.11);
  g.strokeText(text, cx, cy);
  g.strokeText(text, cx, cy);
  g.shadowBlur = 0;
  g.strokeStyle = 'rgba(255,236,248,0.95)';
  g.lineWidth = Math.max(1.5, px * 0.035);
  g.strokeText(text, cx, cy);
  g.restore();
}

/** The atlas: every piece of lettering and both silhouettes, 1024 x 1024. Regions are [x, y, w, h] in pixels. */
const ATLAS = 1024;
const REGION = {
  name: [0, 0, 1024, 256],
  gentlemen: [0, 256, 1024, 128],
  live: [0, 384, 512, 64],
  late: [512, 384, 512, 64],
  dancer: [0, 448, 256, 512],
  girls: [256, 448, 128, 512],
  valet: [384, 448, 256, 64],
} as const satisfies Record<string, readonly [number, number, number, number]>;
type Region = keyof typeof REGION;

function atlasTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = ATLAS;
  const g = canvas.getContext('2d')!;
  const pink = '#ff2fa8';
  const r = REGION;
  neonText(g, 'LUCERO', r.name[0] + r.name[2] / 2, r.name[1] + r.name[3] / 2 + 6, 200, r.name[2] - 70, pink, 18);
  neonText(g, "GENTLEMEN'S CLUB", r.gentlemen[0] + r.gentlemen[2] / 2, r.gentlemen[1] + r.gentlemen[3] / 2, 84, r.gentlemen[2] - 50, '#7fe9ff', 10);
  neonText(g, 'LIVE DANCERS', r.live[0] + r.live[2] / 2, r.live[1] + r.live[3] / 2, 50, r.live[2] - 24, '#c08cff', 2);
  neonText(g, 'OPEN LATE', r.late[0] + r.late[2] / 2, r.late[1] + r.late[3] / 2, 50, r.late[2] - 24, pink, 6);
  neonText(g, 'VALET', r.valet[0] + r.valet[2] / 2, r.valet[1] + r.valet[3] / 2, 44, r.valet[2] - 30, '#ffffff', 6);
  // GIRLS, stacked down the blade.
  const letters = [...'GIRLS'];
  const pitch = r.girls[3] / letters.length;
  letters.forEach((ch, i) => neonText(g, ch, r.girls[0] + r.girls[2] / 2, r.girls[1] + pitch * (i + 0.5), 92, r.girls[2] - 24, pink));
  // The dancer: the silhouette's edge as a neon tube (a band just outside its outline), with a faint fill inside.
  const [dx, dy, dw, dh] = r.dancer;
  const mask = document.createElement('canvas');
  mask.width = dw;
  mask.height = dh;
  const m = mask.getContext('2d')!;
  m.fillStyle = '#fff';
  drawDancer(m);
  const band = document.createElement('canvas');
  band.width = dw;
  band.height = dh;
  const b = band.getContext('2d')!;
  const tube = 5;
  for (let k = 0; k < 16; k++) b.drawImage(mask, Math.cos((k / 16) * Math.PI * 2) * tube, Math.sin((k / 16) * Math.PI * 2) * tube);
  b.globalCompositeOperation = 'destination-out';
  b.drawImage(mask, 0, 0);
  b.globalCompositeOperation = 'source-in';
  b.fillStyle = pink;
  b.fillRect(0, 0, dw, dh);
  g.save();
  g.globalAlpha = 0.16;
  g.drawImage(mask, dx, dy);
  g.globalCompositeOperation = 'source-atop';
  g.fillStyle = pink;
  g.fillRect(dx, dy, dw, dh);
  g.restore();
  g.save();
  g.shadowColor = pink;
  g.shadowBlur = 10;
  g.drawImage(band, dx, dy);
  g.drawImage(band, dx, dy);
  g.restore();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A soft round spot for the glow decals. */
function glowTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const g = canvas.getContext('2d')!;
  // A gaussian falloff, so the spots have no visible rim.
  const img = g.createImageData(64, 64);
  for (let y = 0; y < 64; y++) {
    for (let x = 0; x < 64; x++) {
      const r2 = ((x - 31.5) ** 2 + (y - 31.5) ** 2) / 32 ** 2;
      const v = Math.round(255 * Math.max(0, Math.exp(-r2 * 4.5) - Math.exp(-4.5)) / (1 - Math.exp(-4.5)));
      img.data.set([v, v, v, 255], (y * 64 + x) * 4);
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.NoColorSpace;
  return tex;
}

// ---------------------------------------------------------------------------------------------------------------------
// Geometry plans (pure: tested without a GPU).

/** A trim part: a box, cylinder or sphere in world space, its colour, and how it shades. */
export interface TrimPart {
  shape: 'box' | 'cyl' | 'ball';
  /** Box size, or [radius, height, radius] for a cylinder, [radius, radius, radius] for a ball. */
  size: [number, number, number];
  at: [number, number, number];
  color: number;
  /** Neon strength (0 for solid parts). */
  glow?: number;
  /** Shiny metal (chrome, brass). */
  metal?: boolean;
  /** For a cylinder: the direction its axis runs (normalised), when not vertical. */
  axis?: [number, number, number];
}

/** One lettering quad on the atlas. */
export interface SignQuad {
  region: Region;
  at: [number, number, number];
  /** Unit vectors: the reader's right along the quad, and the way it faces. */
  right: [number, number, number];
  normal: [number, number, number];
  w: number;
  h: number;
  /** Mirror the art left to right. */
  flip?: boolean;
  /** Blink rate (rad/s) and phase; 0 is steady. */
  blink?: number;
  phase?: number;
}

/** A glow decal: a soft spot laid on the ground (or standing on a wall, `wall`), coloured, seen only at night. */
export interface GlowSpot {
  at: [number, number, number];
  w: number;
  h: number;
  color: number;
  strength: number;
  /** Stands on a wall facing +-Z (the face's nz, +1 or -1), or -X (-2), instead of lying on the ground. */
  wall?: number;
}

export interface ClubPlan {
  trim: TrimPart[];
  glass: [number, number, number, number, number, number][];
  signs: SignQuad[];
  glow: GlowSpot[];
}

const BOARD = { half: 6.6, bottom: 4.75, top: 9.65 } as const;
const GLASS = { inner: 1.5, outer: 6.6, bottom: 0.3, top: 3.95 } as const;

/** Where every piece of the club's look goes, from the shared layout. */
export function clubPlan(b: Footprint = LUCERO): ClubPlan {
  const trim: TrimPart[] = [];
  const glass: ClubPlan['glass'] = [];
  const signs: SignQuad[] = [];
  const glow: GlowSpot[] = [];
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number, opts: Partial<TrimPart> = {}): void => {
    trim.push({ shape: 'box', size: [w, h, d], at: [x, y, z], color, ...opts });
  };
  /** A box on a face: `w` along the face, `d` out from it, centred at (u, y, out). */
  const onFace = (f: Face, w: number, h: number, d: number, u: number, y: number, out: number, color: number, opts: Partial<TrimPart> = {}): void =>
    box(w, h, d, f.x(u), y, f.z(out), color, opts);
  const rod = (from: [number, number, number], to: [number, number, number], r: number, color: number, opts: Partial<TrimPart> = {}): void => {
    const d = [to[0] - from[0], to[1] - from[1], to[2] - from[2]] as [number, number, number];
    const len = Math.hypot(...d);
    trim.push({ shape: 'cyl', size: [r, len, r], at: [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2], axis: [d[0] / len, d[1] / len, d[2] / len], color, ...opts });
  };

  for (const side of ['north', 'south'] as const) {
    const f = FACES[side];
    const n: [number, number, number] = [0, 0, f.nz];
    // The reader's right, looking at the face from outside.
    const right: [number, number, number] = [f.nz > 0 ? 1 : -1, 0, 0];
    const quad = (region: Region, u: number, y: number, out: number, w: number, h: number, extra: Partial<SignQuad> = {}): void => {
      signs.push({ region, at: [f.x(u), y, f.z(out)], right, normal: n, w, h, ...extra });
    };

    // The sign board, its pink border tube, and a violet rule under the lettering.
    const bh = BOARD.top - BOARD.bottom;
    onFace(f, BOARD.half * 2, bh, 0.1, 0, BOARD.bottom + bh / 2, 0.05, LACQUER);
    const t = 0.07;
    onFace(f, BOARD.half * 2 - 0.2, t, t, 0, BOARD.top - 0.14, 0.14, PINK, { glow: 1 });
    onFace(f, BOARD.half * 2 - 0.2, t, t, 0, BOARD.bottom + 0.14, 0.14, PINK, { glow: 1 });
    onFace(f, t, bh - 0.28, t, -BOARD.half + 0.13, BOARD.bottom + bh / 2, 0.14, PINK, { glow: 1 });
    onFace(f, t, bh - 0.28, t, BOARD.half - 0.13, BOARD.bottom + bh / 2, 0.14, PINK, { glow: 1 });
    onFace(f, 6.4, 0.05, 0.05, 0, 5.62, 0.14, VIOLET, { glow: 1 });

    // Lettering and the dancers either side, each facing the name.
    quad('name', 0, 8.05, 0.12, 7.8, 1.95);
    quad('gentlemen', 0, 6.35, 0.12, 7.4, 0.925);
    quad('dancer', -5.05, 7.2, 0.12, 2.0, 4.0);
    quad('dancer', 5.05, 7.2, 0.12, 2.0, 4.0, { flip: true });

    // A black skin over the kit's facade (its pale trim bands and door surround), behind the glass, the door and the board.
    // A walk-in club (the front door is real: club-interior.ts) leaves the doorway open in it.
    const doorway = b.open && side === FRONT;
    if (doorway) {
      const hw = LUCERO_DOOR.halfWidth;
      const sideW = b.w / 2 + SKIN - hw;
      onFace(f, sideW, b.h, SKIN, -(hw + sideW / 2), b.h / 2, -SKIN / 2, LACQUER);
      onFace(f, sideW, b.h, SKIN, hw + sideW / 2, b.h / 2, -SKIN / 2, LACQUER);
      onFace(f, hw * 2, b.h - DOOR_TOP, SKIN, 0, (b.h + DOOR_TOP) / 2, -SKIN / 2, LACQUER);
    } else {
      onFace(f, b.w + SKIN * 2, b.h, SKIN, 0, b.h / 2, -SKIN / 2, LACQUER);
    }

    // Blacked-out glass either side of the door, on black mullions, with neon lettering behind it.
    for (const s of [-1, 1]) {
      const [a, c] = [s * GLASS.inner, s * GLASS.outer];
      const w = Math.abs(c - a);
      const mid = (a + c) / 2;
      const gh = GLASS.top - GLASS.bottom;
      glass.push([w, gh, 0.06, f.x(mid), GLASS.bottom + gh / 2, f.z(0.04)]);
      for (let k = 0; k <= 3; k++) onFace(f, 0.09, gh + 0.1, 0.1, a + ((c - a) * k) / 3, GLASS.bottom + gh / 2, 0.07, BLACK, { metal: true });
      onFace(f, w + 0.1, 0.1, 0.12, mid, GLASS.top + 0.05, 0.07, BLACK, { metal: true });
      onFace(f, w + 0.1, 0.3, 0.14, mid, GLASS.bottom - 0.15 + 0.01, 0.07, BLACK, { metal: true });
    }
    quad('live', -4.05, 2.45, 0.135, 4.6, 0.575, { blink: 2.4 });
    quad('late', 4.05, 2.45, 0.135, 4.6, 0.575);

    // The door: black lacquer with chrome pulls, in a pink neon frame. The walk-in club's real doors swing (club-interior.ts).
    const dw = LUCERO_DOOR.halfWidth * 2;
    if (!doorway) {
      onFace(f, dw, DOOR_TOP, 0.08, 0, DOOR_TOP / 2, 0.04, LACQUER);
      onFace(f, 0.02, DOOR_TOP, 0.09, 0, DOOR_TOP / 2, 0.05, BLACK);
    }
    for (const s of [-1, 1]) {
      if (!doorway) {
        onFace(f, 0.04, 1.3, 0.04, s * 0.22, 1.45, 0.16, CHROME, { metal: true });
        onFace(f, 0.04, 0.04, 0.1, s * 0.22, 2.08, 0.11, CHROME, { metal: true });
        onFace(f, 0.04, 0.04, 0.1, s * 0.22, 0.82, 0.11, CHROME, { metal: true });
      }
      onFace(f, t, 3.1, t, s * (LUCERO_DOOR.halfWidth + 0.15), 1.55, 0.12, PINK, { glow: 1 });
    }
    onFace(f, dw + 0.37, t, t, 0, 3.1, 0.12, PINK, { glow: 1 });
    // The side door gets a black hood (over the kit's pale one) with a pink tube under its lip; the front has the canopy.
    if (side !== FRONT) {
      onFace(f, 3.2, 0.34, 0.95, 0, 3.42, 0.47, LACQUER);
      onFace(f, 3.2, 0.05, 0.05, 0, 3.24, 0.92, PINK, { glow: 1 });
    }

    // The blade sign, standing out from the wall and above the roof, read from along the street: at the south face's east
    // corner, and the north face's west corner (the apartments next door stand 2 m further out and hide its east end).
    const bladeU = BOARD.half + 0.12;
    const blade = { bottom: 4.6, top: b.h + 1.8, out: 1.45 };
    const bladeH = blade.top - blade.bottom;
    onFace(f, 0.26, bladeH, blade.out, bladeU, blade.bottom + bladeH / 2, blade.out / 2 + 0.1, LACQUER);
    for (const s of [-1, 1]) {
      const sx = f.x(bladeU) + s * 0.16;
      box(t, bladeH - 0.2, t, sx, blade.bottom + bladeH / 2, f.z(blade.out - 0.02), PINK, { glow: 1 });
      box(t, t, blade.out - 0.1, sx, blade.top - 0.12, f.z(blade.out / 2 + 0.1), PINK, { glow: 1 });
      box(t, t, blade.out - 0.1, sx, blade.bottom + 0.12, f.z(blade.out / 2 + 0.1), PINK, { glow: 1 });
      // GIRLS down both sides; the reader on the +X side has the face's outward direction on their right when it points -Z.
      const bright: [number, number, number] = [0, 0, -s];
      signs.push({ region: 'girls', at: [sx + s * 0.03, blade.bottom + bladeH / 2, f.z(blade.out / 2 + 0.1)], right: bright, normal: [s, 0, 0], w: 1.15, h: Math.min(bladeH - 0.6, 4.6), blink: 1.6, phase: s });
    }

    // Night glow over the sidewalk and a halo behind the name.
    glow.push({ at: [f.x(0), 7.3, f.z(0.105)], w: 14, h: 6, color: PINK, strength: 0.14, wall: f.nz });
    glow.push({ at: [f.x(0), PAVING + 0.03, f.z(1.2)], w: 12, h: side === FRONT ? 7 : 5.5, color: PINK, strength: 0.6 });
    glow.push({ at: [f.x(-5), PAVING + 0.031, f.z(0.9)], w: 8, h: 4.5, color: VIOLET, strength: 0.45 });
    glow.push({ at: [f.x(5), PAVING + 0.031, f.z(0.9)], w: 8, h: 4.5, color: VIOLET, strength: 0.45 });
  }

  // The side walls skinned black too (the kit's pale bands and corner piers), the corners capped, the parapet coped.
  const [west, east] = [b.x - b.w / 2, b.x + b.w / 2];
  box(SKIN, b.h, b.d, west - SKIN / 2, b.h / 2, b.z, LACQUER);
  box(SKIN, b.h, b.d, east + SKIN / 2, b.h / 2, b.z, LACQUER);
  for (const cx of [west, east]) for (const cz of [NORTH, SOUTH]) box(SKIN * 2 + 0.2, b.h + 0.06, SKIN * 2 + 0.2, cx, (b.h + 0.06) / 2, cz, LACQUER);
  box(b.w + SKIN * 2, 0.08, SKIN + 0.4, b.x, b.h + 0.04, NORTH + 0.2 - SKIN / 2, LACQUER);
  box(b.w + SKIN * 2, 0.08, SKIN + 0.4, b.x, b.h + 0.04, SOUTH - 0.2 + SKIN / 2, LACQUER);
  box(SKIN + 0.4, 0.08, b.d, west + 0.2 - SKIN / 2, b.h + 0.04, b.z, LACQUER);
  box(SKIN + 0.4, 0.08, b.d, east - 0.2 + SKIN / 2, b.h + 0.04, b.z, LACQUER);
  // The west wall faces the bay and the casino across the water: the name again, a dancer at each end, a violet rule.
  {
    const wx = west - SKIN - 0.06;
    const wq = (region: Region, z: number, y: number, w: number, h: number, extra: Partial<SignQuad> = {}): void => {
      signs.push({ region, at: [wx, y, z], right: [0, 0, 1], normal: [-1, 0, 0], w, h, ...extra });
    };
    wq('name', b.z, 7.4, 8.8, 2.2);
    wq('gentlemen', b.z, 5.5, 7.6, 0.95);
    wq('dancer', b.z - 6.2, 6.6, 2.1, 4.2);
    wq('dancer', b.z + 6.2, 6.6, 2.1, 4.2, { flip: true });
    box(0.05, 0.05, 6.6, west - SKIN - 0.05, 4.75, b.z, VIOLET, { glow: 1 });
    glow.push({ at: [west - SKIN - 0.045, 6.8, b.z], w: 15, h: 6, color: PINK, strength: 0.12, wall: -2 });
  }

  // Violet neon round the roof's parapet.
  const ringY = b.h - 0.25;
  const off = SKIN + 0.16;
  box(b.w + off * 2, 0.08, 0.08, b.x, ringY, NORTH - off, VIOLET, { glow: 1 });
  box(b.w + off * 2, 0.08, 0.08, b.x, ringY, SOUTH + off, VIOLET, { glow: 1 });
  box(0.08, 0.08, b.d + off * 2, b.x - b.w / 2 - off, ringY, b.z, VIOLET, { glow: 1 });
  box(0.08, 0.08, b.d + off * 2, b.x + b.w / 2 + off, ringY, b.z, VIOLET, { glow: 1 });

  // The entrance: canopy on chrome tie rods, downlights, a pink tube under its edges, and the red carpet to the curb.
  const f = FACES[FRONT];
  const c = LUCERO_CANOPY;
  onFace(f, c.w, 0.32, c.depth, 0, c.height + 0.16, c.depth / 2, LACQUER);
  onFace(f, c.w + 0.04, 0.06, 0.06, 0, c.height - 0.02, c.depth - 0.02, PINK, { glow: 1 });
  for (const s of [-1, 1]) {
    onFace(f, 0.06, 0.06, c.depth - 0.1, s * (c.w / 2 - 0.02), c.height - 0.02, c.depth / 2, PINK, { glow: 1 });
    rod([f.x(s * (c.w / 2 - 0.15)), c.height + 0.3, f.z(c.depth - 0.15)], [f.x(s * (c.w / 2 - 0.15)), c.height + 1.5, f.z(0.02)], 0.025, CHROME, { metal: true });
  }
  for (const u of [-1.3, 0, 1.3]) onFace(f, 0.34, 0.03, 0.34, u, c.height - 0.01, c.depth * 0.55, WARM, { glow: 1.4 });
  // The carpet runs across the sidewalk to the curb (the street lamp that would stand on it moved aside: clearOfLuceroDoor).
  const carpetOut = LUCERO_CURB_OUT - 0.05 - SKIN;
  onFace(f, 1.7, 0.03, carpetOut, 0, PAVING + 0.015, carpetOut / 2, CARPET);
  for (const s of [-1, 1]) onFace(f, 0.05, 0.035, carpetOut, s * 0.875, PAVING + 0.0175, carpetOut / 2, BRASS, { metal: true });

  // The velvet rope: chrome posts (base, stem, ball) and sagging red ropes.
  for (const p of LUCERO_POSTS) {
    trim.push({ shape: 'cyl', size: [0.17, 0.04, 0.17], at: [p.x, PAVING + 0.02, p.z], color: CHROME, metal: true });
    trim.push({ shape: 'cyl', size: [0.028, LUCERO_POST_HEIGHT, 0.028], at: [p.x, PAVING + LUCERO_POST_HEIGHT / 2, p.z], color: CHROME, metal: true });
    trim.push({ shape: 'ball', size: [0.055, 0.055, 0.055], at: [p.x, PAVING + LUCERO_POST_HEIGHT + 0.03, p.z], color: CHROME, metal: true });
  }
  const sag = (a: [number, number, number], z: [number, number, number]): void => {
    // Four straight pieces down a shallow catenary.
    const pts: [number, number, number][] = [];
    for (let k = 0; k <= 4; k++) {
      const t2 = k / 4;
      pts.push([a[0] + (z[0] - a[0]) * t2, a[1] + (z[1] - a[1]) * t2 - Math.sin(Math.PI * t2) * 0.17, a[2] + (z[2] - a[2]) * t2]);
    }
    for (let k = 0; k < 4; k++) rod(pts[k]!, pts[k + 1]!, 0.022, VELVET);
  };
  const ropeY = PAVING + LUCERO_POST_HEIGHT - 0.04;
  for (const [i, j] of LUCERO_ROPES) sag([LUCERO_POSTS[i]!.x, ropeY, LUCERO_POSTS[i]!.z], [LUCERO_POSTS[j]!.x, ropeY, LUCERO_POSTS[j]!.z]);
  const w0 = LUCERO_POSTS[LUCERO_WALL_ROPE.post]!;
  sag([w0.x, ropeY, w0.z], [LUCERO_WALL_ROPE.x, ropeY + 0.05, LUCERO_WALL_ROPE.z + OUT * (SKIN + 0.04)]);
  box(0.08, 0.08, 0.06, LUCERO_WALL_ROPE.x, ropeY + 0.05, LUCERO_WALL_ROPE.z + OUT * (SKIN + 0.03), BRASS, { metal: true });

  // The valet stand: a black lectern with a chrome lip, lit VALET on its street side.
  const v = LUCERO_VALET;
  box(v.hx * 2, v.height - 0.06, v.hz * 2, v.x, PAVING + (v.height - 0.06) / 2, v.z, LACQUER);
  box(v.hx * 2 + 0.06, 0.06, v.hz * 2 + 0.08, v.x, PAVING + v.height - 0.03, v.z + OUT * 0.02, CHROME, { metal: true });
  signs.push({ region: 'valet', at: [v.x, PAVING + v.height - 0.32, v.z + OUT * (v.hz + 0.012)], right: [OUT, 0, 0], normal: [0, 0, OUT], w: 0.62, h: 0.155 });
  glow.push({ at: [v.x, PAVING + 0.032, v.z - OUT * 0.9], w: 3, h: 2.6, color: WARM, strength: 0.18 });

  return { trim, glass, signs, glow };
}

// ---------------------------------------------------------------------------------------------------------------------
// The view.

function partGeometry(p: TrimPart): THREE.BufferGeometry {
  let g: THREE.BufferGeometry;
  if (p.shape === 'box') g = new THREE.BoxGeometry(...p.size);
  else if (p.shape === 'ball') g = new THREE.SphereGeometry(p.size[0], 10, 6);
  else {
    g = new THREE.CylinderGeometry(p.size[0], p.size[2], p.size[1], 10, 1);
    if (p.axis) g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3(...p.axis)));
  }
  g.translate(...p.at);
  const n = g.attributes.position!.count;
  const c = new THREE.Color(p.color);
  const color = new Float32Array(n * 3);
  const shade = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    color.set([c.r, c.g, c.b], i * 3);
    shade.set([p.glow ?? 0, p.metal ? 1 : 0], i * 2);
  }
  g.setAttribute('color', new THREE.BufferAttribute(color, 3));
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 2));
  return g;
}

function signGeometry(quads: readonly SignQuad[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const blink: number[] = [];
  const index: number[] = [];
  quads.forEach((q, i) => {
    const [x, y, w, h] = REGION[q.region];
    const [u0, u1] = q.flip ? [(x + w) / ATLAS, x / ATLAS] : [x / ATLAS, (x + w) / ATLAS];
    const [v0, v1] = [1 - (y + h) / ATLAS, 1 - y / ATLAS];
    const corners: [number, number, number, number][] = [[-0.5, -0.5, u0, v0], [0.5, -0.5, u1, v0], [0.5, 0.5, u1, v1], [-0.5, 0.5, u0, v1]];
    for (const [a, b, cu, cv] of corners) {
      pos.push(q.at[0] + q.right[0] * a * q.w, q.at[1] + b * q.h, q.at[2] + q.right[2] * a * q.w);
      nor.push(...q.normal);
      uvs.push(cu, cv);
      blink.push(q.blink ?? 0, q.phase ?? 0);
    }
    const o = i * 4;
    index.push(o, o + 1, o + 2, o, o + 2, o + 3);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setAttribute('blink', new THREE.Float32BufferAttribute(blink, 2));
  g.setIndex(index);
  return g;
}

function glowGeometry(spots: readonly GlowSpot[]): THREE.BufferGeometry {
  const parts = spots.map((s) => {
    const g = new THREE.PlaneGeometry(s.w, s.h);
    if (s.wall === -2) g.rotateY(-Math.PI / 2);
    else if (s.wall) {
      if (s.wall < 0) g.rotateY(Math.PI);
    } else g.rotateX(-Math.PI / 2);
    g.translate(...s.at);
    const c = new THREE.Color(s.color).multiplyScalar(s.strength);
    const n = g.attributes.position!.count;
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(Array.from({ length: n }, () => [c.r, c.g, c.b]).flat()), 3));
    return g;
  });
  const g = mergeGeometries(parts, false)!;
  for (const p of parts) p.dispose();
  return g;
}

export class ClubLuceroView {
  readonly group = new THREE.Group();
  private readonly night = uniform(0);
  private readonly time = uniform(0);
  private readonly disposables: { dispose(): void }[] = [];

  constructor(shadows: boolean) {
    this.group.name = 'club-lucero';
    const plan = clubPlan();

    // The trim: vertex colours; neon parts glow (a little by day, hard at night), metal parts shine.
    const parts = plan.trim.map(partGeometry);
    const trimGeo = mergeGeometries(parts, false)!;
    for (const p of parts) p.dispose();
    const trimMat = new THREE.MeshStandardNodeMaterial();
    const shade = attribute<'vec2'>('shade', 'vec2');
    trimMat.colorNode = vertexColor();
    trimMat.metalnessNode = shade.y.mul(0.95);
    trimMat.roughnessNode = mix(float(0.55), float(0.16), shade.y);
    trimMat.emissiveNode = vertexColor().mul(shade.x.mul(this.night.mul(3.4).add(0.45)));
    const trim = new THREE.Mesh(trimGeo, trimMat);
    trim.name = 'club-lucero:trim';
    trim.castShadow = shadows;
    trim.receiveShadow = shadows;
    this.group.add(trim);
    this.disposables.push(trimGeo, trimMat);

    // Blacked-out glass: a dark mirror by day; at night a faint magenta haze shows through, banded like blinds.
    const glassParts = plan.glass.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    const glassGeo = mergeGeometries(glassParts, false)!;
    for (const p of glassParts) p.dispose();
    const glassMat = new THREE.MeshStandardNodeMaterial({ color: 0x07050a, roughness: 0.07, metalness: 0.9 });
    const blinds = sin(uv().y.mul(70)).mul(0.25).add(0.75);
    glassMat.emissiveNode = vec3(0.55, 0.04, 0.32).mul(this.night.mul(0.05).mul(blinds).mul(uv().y.mul(0.6).add(0.4)));
    const glassMesh = new THREE.Mesh(glassGeo, glassMat);
    glassMesh.name = 'club-lucero:glass';
    glassMesh.receiveShadow = shadows;
    this.group.add(glassMesh);
    this.disposables.push(glassGeo, glassMat);

    // The lettering and silhouettes: neon on by day (it's a club), blazing at night; LIVE DANCERS and GIRLS blink.
    const atlas = atlasTexture();
    const signGeo = signGeometry(plan.signs);
    const signMat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.5, metalness: 0 });
    const art = texture(atlas, uv());
    const blink = attribute<'vec2'>('blink', 'vec2');
    const on = blink.x.greaterThan(0).select(sin(this.time.mul(blink.x).add(blink.y)).greaterThan(-0.35).select(float(1), float(0.12)), float(1));
    signMat.colorNode = art.rgb;
    signMat.opacityNode = art.a;
    signMat.emissiveNode = art.rgb.mul(this.night.mul(3.6).add(0.55).mul(on));
    const signMesh = new THREE.Mesh(signGeo, signMat);
    signMesh.name = 'club-lucero:signs';
    signMesh.renderOrder = 2;
    this.group.add(signMesh);
    this.disposables.push(signGeo, signMat, atlas);

    // The glow that spills over the sidewalk after dark: additive, so it only ever brightens.
    const spot = glowTexture();
    const glowGeo = glowGeometry(plan.glow);
    const glowMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    glowMat.colorNode = vertexColor().mul(texture(spot, uv()).r).mul(this.night);
    const glowMesh = new THREE.Mesh(glowGeo, glowMat);
    glowMesh.name = 'club-lucero:glow';
    glowMesh.renderOrder = 3;
    this.group.add(glowMesh);
    this.disposables.push(glowGeo, glowMat, spot);
  }

  /** 0 by day to 1 at night. */
  setNight(night: number): void {
    this.night.value = night;
  }

  /** Seconds, for the blinking signs. */
  update(seconds: number): void {
    this.time.value = seconds;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}
