/**
 * three's TSL `mx_noise_float` (MaterialX 2D Perlin noise, three/src/nodes/materialx/lib/mx_noise.js) on the CPU, bit
 * for bit: lets placement code (sea grass tufts) follow a pattern a shader paints (the keys' turtle-grass meadows,
 * cays-view.ts) so the two never disagree.
 */
const rotl = (x: number, k: number) => ((x << k) | (x >>> (32 - k))) >>> 0;

function bjfinal(a: number, b: number, c: number): number {
  c = (c ^ b) >>> 0;
  c = (c - rotl(b, 14)) >>> 0;
  a = (a ^ c) >>> 0;
  a = (a - rotl(c, 11)) >>> 0;
  b = (b ^ a) >>> 0;
  b = (b - rotl(a, 25)) >>> 0;
  c = (c ^ b) >>> 0;
  c = (c - rotl(b, 16)) >>> 0;
  a = (a ^ c) >>> 0;
  a = (a - rotl(c, 4)) >>> 0;
  b = (b ^ a) >>> 0;
  b = (b - rotl(a, 14)) >>> 0;
  c = (c ^ b) >>> 0;
  c = (c - rotl(b, 24)) >>> 0;
  return c;
}

const SEED2 = (0xdeadbeef + (2 << 2) + 13) >>> 0;

function hash2(x: number, y: number): number {
  return bjfinal((SEED2 + (x >>> 0)) >>> 0, (SEED2 + (y >>> 0)) >>> 0, SEED2);
}

function gradient(hash: number, x: number, y: number): number {
  const h = hash & 7;
  const u = h < 4 ? x : y;
  const v = 2 * (h < 4 ? y : x);
  return (h & 1 ? -u : u) + (h & 2 ? -v : v);
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/** mx_noise_float(vec2(x, y)): about -1..1. */
export function mxNoise(x: number, y: number): number {
  const X = Math.floor(x);
  const Y = Math.floor(y);
  const fx = x - X;
  const fy = y - Y;
  const u = fade(fx);
  const v = fade(fy);
  const g00 = gradient(hash2(X, Y), fx, fy);
  const g10 = gradient(hash2(X + 1, Y), fx - 1, fy);
  const g01 = gradient(hash2(X, Y + 1), fx, fy - 1);
  const g11 = gradient(hash2(X + 1, Y + 1), fx - 1, fy - 1);
  const s1 = 1 - u;
  return 0.6616 * ((1 - v) * (g00 * s1 + g10 * u) + v * (g01 * s1 + g11 * u));
}
