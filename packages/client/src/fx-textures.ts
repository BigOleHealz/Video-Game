import * as THREE from 'three/webgpu';
import { createRng } from '@game/shared';

/**
 * Textures for the client effects, generated at load so there are no files to fetch. Each is small (the puff atlas,
 * the largest, is 256 px square) and built once per world.
 */

/** Smooth value noise on a lattice seeded by `seed`, in 0..1. */
function valueNoise(seed: number): (x: number, y: number) => number {
  const rng = createRng(seed);
  const size = 64;
  const grid = Float32Array.from({ length: size * size }, () => rng.next());
  const at = (i: number, j: number) => grid[(((j % size) + size) % size) * size + (((i % size) + size) % size)]!;
  return (x, y) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const u = fx * fx * (3 - 2 * fx);
    const v = fy * fy * (3 - 2 * fy);
    const a = at(i, j) + (at(i + 1, j) - at(i, j)) * u;
    const b = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * u;
    return a + (b - a) * v;
  };
}

/** Four octaves of value noise, roughly 0..1. */
function fbm(noise: (x: number, y: number) => number, x: number, y: number): number {
  let sum = 0;
  let amp = 0.5;
  let f = 1;
  for (let o = 0; o < 4; o++) {
    sum += noise(x * f, y * f) * amp;
    f *= 2.03;
    amp *= 0.5;
  }
  return sum / 0.9375;
}

function finish(data: Uint8Array, width: number, height: number, srgb: boolean): THREE.DataTexture {
  const tex = new THREE.DataTexture(data, width, height);
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

/** Side of one cell of the puff atlas, px. */
const CELL = 128;

/**
 * Four billowy puffs in a 2x2 atlas. Alpha is the puff's density: a round falloff broken up by turbulent noise, so
 * an eroding threshold eats it from its thin edges in (see PuffLayer). RGB (linear, not a colour) is how much light gets through from above:
 * where the puff is dense above a point that point is in its own shade, which gives smoke a lit top and a dark belly.
 */
export function puffAtlas(): THREE.DataTexture {
  const size = CELL * 2;
  const data = new Uint8Array(size * size * 4);
  for (let cell = 0; cell < 4; cell++) {
    const noise = valueNoise(11 + cell * 7);
    const ox = (cell % 2) * CELL;
    const oy = Math.floor(cell / 2) * CELL;
    const density = new Float32Array(CELL * CELL);
    for (let j = 0; j < CELL; j++) {
      for (let i = 0; i < CELL; i++) {
        const u = (i + 0.5) / CELL - 0.5;
        const v = (j + 0.5) / CELL - 0.5;
        const n = fbm(noise, u * 5 + cell * 9.1, v * 5 + cell * 3.7);
        // A lumpy edge: the radius the falloff reaches swells and shrinks with the noise.
        const r = Math.hypot(u, v) * 2 * (0.78 + (1 - n) * 0.42);
        // The noise can push the edge past the cell's border, so a hard round window keeps every puff inside its circle:
        // without it a big faint puff shows its square.
        const window = Math.min(1, Math.max(0, (1 - Math.hypot(u, v) * 2) / 0.25));
        const body = Math.max(0, 1 - r) ** 0.8 * window;
        density[j * CELL + i] = Math.min(1, body * (0.55 + n * 0.9));
      }
    }
    for (let j = 0; j < CELL; j++) {
      for (let i = 0; i < CELL; i++) {
        const d = density[j * CELL + i]!;
        // Density between here and the top of the puff (row CELL - 1 is the top of the quad).
        let above = 0;
        for (let k = 1; k <= 4; k++) above += density[Math.min(CELL - 1, j + k * 6) * CELL + i]!;
        const lit = Math.exp(-above * 0.55);
        const lum = 0.3 + 0.7 * lit;
        const k = ((oy + j) * size + ox + i) * 4;
        data[k] = data[k + 1] = data[k + 2] = Math.round(Math.min(1, lum) * 255);
        // A thin border of empty texels keeps the mips from bleeding between cells.
        const edge = i < 2 || j < 2 || i > CELL - 3 || j > CELL - 3;
        data[k + 3] = edge ? 0 : Math.round(d * 255);
      }
    }
  }
  return finish(data, size, size, false);
}

/** A spark's streak: bright down the middle, soft across, tapering to both ends. */
export function streakTexture(): THREE.DataTexture {
  const w = 16;
  const h = 64;
  const data = new Uint8Array(w * h * 4);
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const u = ((i + 0.5) / w - 0.5) * 2;
      const v = (j + 0.5) / h;
      const across = Math.exp(-u * u * 5);
      // The head (top) is brighter than the tail.
      const along = Math.sin(Math.PI * v) * (0.35 + 0.65 * v);
      const k = (j * w + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(Math.min(1, across * along * 1.3) * 255);
    }
  }
  return finish(data, w, h, true);
}

/** The shock front: a thin bright ring with a soft trailing inside, broken up a little so it reads as dust thrown out. */
export function ringTexture(): THREE.DataTexture {
  const size = 128;
  const noise = valueNoise(5);
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size - 0.5;
      const v = (j + 0.5) / size - 0.5;
      const r = Math.hypot(u, v) * 2;
      const front = Math.exp(-(((r - 0.9) / 0.05) ** 2));
      const wake = r < 0.9 ? Math.max(0, (r - 0.45) / 0.45) ** 2 * 0.35 : 0;
      const a = Math.atan2(v, u);
      const broken = 0.6 + 0.4 * fbm(noise, Math.cos(a) * 3 + 3, Math.sin(a) * 3 + 3);
      const k = (j * size + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(Math.min(1, (front + wake) * broken) * 255);
    }
  }
  return finish(data, size, size, true);
}

/**
 * A scorch mark: soot that is darkest at the centre, rays of it thrown out along the ground, and a ragged edge.
 * White in RGB (the material's colour darkens it); alpha is how much soot.
 */
export function scorchTexture(): THREE.DataTexture {
  const size = 128;
  const noise = valueNoise(23);
  const rays = valueNoise(29);
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size - 0.5;
      const v = (j + 0.5) / size - 0.5;
      const r = Math.hypot(u, v) * 2;
      const a = Math.atan2(v, u);
      const ray = rays(Math.cos(a) * 9 + 20, Math.sin(a) * 9 + 20);
      const n = fbm(noise, u * 7, v * 7);
      const reach = 0.55 + ray * 0.45;
      const soot = Math.max(0, 1 - r / reach) ** 0.6 * (0.55 + 0.45 * n);
      const core = Math.max(0, 1 - r / 0.35) * 0.35;
      const k = (j * size + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(Math.min(1, (soot + core) * 0.95) * 255);
    }
  }
  return finish(data, size, size, true);
}

/**
 * A bullet pock in a wall: a dark hole in the middle, a ragged crater of chipped-out render round it (lighter, the
 * fresh core showing), and a faint dusting beyond. RGB is the colour (the instance colour tints it), alpha how much.
 */
export function pockTexture(): THREE.DataTexture {
  const size = 64;
  const noise = valueNoise(41);
  const data = new Uint8Array(size * size * 4);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size - 0.5;
      const v = (j + 0.5) / size - 0.5;
      const a = Math.atan2(v, u);
      // A ragged edge: the crater's reach wanders with the angle.
      const rag = 0.75 + 0.5 * noise(Math.cos(a) * 3 + 9, Math.sin(a) * 3 + 9);
      const r = (Math.hypot(u, v) * 2) / rag;
      const n = fbm(noise, u * 9, v * 9);
      let shade: number;
      let alpha: number;
      if (r < 0.22) {
        shade = 0.08;
        alpha = 1;
      } else if (r < 0.62) {
        // The crater: pale chipped core, shaded darker toward the hole.
        shade = 0.55 + 0.35 * ((r - 0.22) / 0.4) * (0.7 + 0.3 * n);
        alpha = 0.9;
      } else {
        shade = 0.85;
        alpha = Math.max(0, 1 - (r - 0.62) / 0.38) * 0.35 * n;
      }
      const k = (j * size + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = Math.round(shade * 255);
      data[k + 3] = Math.round(alpha * 255);
    }
  }
  return finish(data, size, size, true);
}
