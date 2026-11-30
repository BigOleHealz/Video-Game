/**
 * Animated, tileable wave slopes for the bay, baked once at load from an ocean wave spectrum
 * (Tessendorf's FFT method). The result is a looping stack of frames: x and z slopes plus height
 * for each texel of a square patch, at evenly spaced times over one loop. On the GPU it becomes a
 * 3D texture whose third axis is time, so one linearly filtered sample gives wave slopes that
 * move with real deep-water dispersion and loop seamlessly in space and time.
 *
 * Every wave's angular frequency is rounded to a whole multiple of 2π / loop, so frame N equals
 * frame 0. Waves too fast to survive linear blending between frames are left out; the water
 * shader adds them back by sampling the same texture at a smaller scale and a faster clock, which
 * is physically consistent because deep-water waves are self-similar (scale space by s, time by √s).
 */

const GRAVITY = 9.81;

export interface SpectrumOptions {
  /** Texels per side. A power of two. */
  size: number;
  /** Frames over one loop. */
  frames: number;
  /** Seconds per loop. */
  loop: number;
  /** Metres per side of the patch. */
  patch: number;
  /** Wind speed (m/s) and direction (radians, 0 = +x). */
  wind: number;
  windAngle: number;
  /** Root-mean-square slope of the result, which sets how choppy the water looks. */
  rmsSlope: number;
  seed: number;
}

export interface WaveFrames {
  size: number;
  frames: number;
  /** RGBA per texel per frame, frame-major: R = x slope, G = z slope (both centred on 128), B = height (centred on 128), A = 255. */
  data: Uint8Array;
  /** Slope that R or G = 255 stands for (0 stands for minus this). */
  slopeRange: number;
  /** Height in metres that B = 255 stands for. */
  heightRange: number;
}

/** A small seeded generator (mulberry32), so the same seed always bakes the same water. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal pair (Box-Muller). */
function gaussian(next: () => number): [number, number] {
  const u = Math.max(1e-12, next());
  const v = next();
  const r = Math.sqrt(-2 * Math.log(u));
  return [r * Math.cos(2 * Math.PI * v), r * Math.sin(2 * Math.PI * v)];
}

/** In-place iterative radix-2 complex FFT of length n with stride, inverse (e^{+i}) without scaling. */
function fft1d(re: Float64Array, im: Float64Array, offset: number, stride: number, n: number): void {
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const a = offset + i * stride;
      const b = offset + j * stride;
      [re[a], re[b]] = [re[b]!, re[a]!];
      [im[a], im[b]] = [im[b]!, im[a]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const angle = (2 * Math.PI) / len;
    const wr = Math.cos(angle);
    const wi = Math.sin(angle);
    for (let i = 0; i < n; i += len) {
      let cr = 1;
      let ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = offset + (i + k) * stride;
        const b = offset + (i + k + len / 2) * stride;
        const tr = re[b]! * cr - im[b]! * ci;
        const ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr;
        im[b] = im[a]! - ti;
        re[a] = re[a]! + tr;
        im[a] = im[a]! + ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = nr;
      }
    }
  }
}

/** Inverse 2D FFT of an n×n grid (row-major), unscaled. */
export function ifft2d(re: Float64Array, im: Float64Array, n: number): void {
  for (let row = 0; row < n; row++) fft1d(re, im, row * n, 1, n);
  for (let col = 0; col < n; col++) fft1d(re, im, col, n, n);
}

/** The initial spectrum, frequencies and wave numbers, shared by every frame. */
interface Spectrum {
  n: number;
  h0re: Float64Array;
  h0im: Float64Array;
  omega: Float64Array;
  kx: Float64Array;
  kz: Float64Array;
}

function buildSpectrum(o: SpectrumOptions): Spectrum {
  const n = o.size;
  const next = rng(o.seed);
  const h0re = new Float64Array(n * n);
  const h0im = new Float64Array(n * n);
  const omega = new Float64Array(n * n);
  const kx = new Float64Array(n * n);
  const kz = new Float64Array(n * n);
  const peak = (o.wind * o.wind) / GRAVITY;
  const [wx, wz] = [Math.cos(o.windAngle), Math.sin(o.windAngle)];
  const omega0 = (2 * Math.PI) / o.loop;
  const dt = o.loop / o.frames;
  // Linear blending between frames dt apart smears any wave whose period is under about 4 dt.
  const fastest = (2 * Math.PI) / (4 * dt);
  // Ripples shorter than two texels alias.
  const smallest = 2 * (o.patch / n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      // FFT layout: index i stands for wave number i, or i - n past the middle.
      const mi = i < n / 2 ? i : i - n;
      const mj = j < n / 2 ? j : j - n;
      const x = (2 * Math.PI * mi) / o.patch;
      const z = (2 * Math.PI * mj) / o.patch;
      kx[idx] = x;
      kz[idx] = z;
      const k = Math.hypot(x, z);
      const [g1, g2] = gaussian(next);
      if (k === 0) continue;
      const w = Math.sqrt(GRAVITY * k);
      // Whole multiples of the loop frequency, never zero, so every wave moves and the stack loops.
      omega[idx] = Math.max(1, Math.round(w / omega0)) * omega0;
      if (w > fastest || (2 * Math.PI) / k < smallest) continue;
      // Phillips spectrum with soft directional spreading (a bay has cross chop as well as wind waves).
      const cosine = (x * wx + z * wz) / k;
      const spread = 0.4 + 0.6 * cosine * cosine;
      const phillips = (Math.exp(-1 / (k * peak) ** 2) / k ** 4) * spread;
      const amp = Math.sqrt(phillips / 2);
      h0re[idx] = g1 * amp;
      h0im[idx] = g2 * amp;
    }
  }
  return { n, h0re, h0im, omega, kx, kz };
}

/** Height and slope fields at time t, unscaled (the caller normalises). */
function fieldsAt(s: Spectrum, t: number): { height: Float64Array; sx: Float64Array; sz: Float64Array } {
  const { n } = s;
  const hre = new Float64Array(n * n);
  const him = new Float64Array(n * n);
  // Slopes packed as one complex field: real part = x slope, imaginary part = z slope.
  const pre = new Float64Array(n * n);
  const pim = new Float64Array(n * n);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const idx = j * n + i;
      const neg = ((n - j) % n) * n + ((n - i) % n);
      const c = Math.cos(s.omega[idx]! * t);
      const sn = Math.sin(s.omega[idx]! * t);
      // h(k, t) = h0(k) e^{iωt} + conj(h0(-k)) e^{-iωt}: a real height field.
      const ar = s.h0re[idx]! * c - s.h0im[idx]! * sn;
      const ai = s.h0re[idx]! * sn + s.h0im[idx]! * c;
      const br = s.h0re[neg]! * c - s.h0im[neg]! * sn;
      const bi = -(s.h0re[neg]! * sn) - s.h0im[neg]! * c;
      const re = ar + br;
      const im = ai + bi;
      hre[idx] = re;
      him[idx] = im;
      // i·kx·h and i·kz·h; packing the second times i into the imaginary part.
      const xr = -s.kx[idx]! * im;
      const xi = s.kx[idx]! * re;
      const zr = -s.kz[idx]! * im;
      const zi = s.kz[idx]! * re;
      pre[idx] = xr - zi;
      pim[idx] = xi + zr;
    }
  }
  ifft2d(hre, him, n);
  ifft2d(pre, pim, n);
  return { height: hre, sx: pre, sz: pim };
}

/** Bakes the looping stack. About 50 ms for 128² × 32 frames. */
export function bakeWaveFrames(o: SpectrumOptions): WaveFrames {
  const spectrum = buildSpectrum(o);
  const n = o.size;
  const fields = Array.from({ length: o.frames }, (_, f) => fieldsAt(spectrum, (f * o.loop) / o.frames));
  // Normalise so the root-mean-square slope matches the option, then encode.
  let sum = 0;
  let maxHeight = 0;
  for (const { sx, sz, height } of fields) {
    for (let i = 0; i < n * n; i++) {
      sum += sx[i]! ** 2 + sz[i]! ** 2;
      maxHeight = Math.max(maxHeight, Math.abs(height[i]!));
    }
  }
  const rms = Math.sqrt(sum / (2 * n * n * o.frames)) || 1;
  const scale = o.rmsSlope / rms;
  const slopeRange = o.rmsSlope * 4;
  const heightRange = maxHeight * scale || 1;
  const data = new Uint8Array(n * n * 4 * o.frames);
  const encode = (v: number, range: number) => Math.max(0, Math.min(255, Math.round(127.5 + (v / range) * 127.5)));
  fields.forEach(({ sx, sz, height }, f) => {
    const base = f * n * n * 4;
    for (let i = 0; i < n * n; i++) {
      data[base + i * 4] = encode(sx[i]! * scale, slopeRange);
      data[base + i * 4 + 1] = encode(sz[i]! * scale, slopeRange);
      data[base + i * 4 + 2] = encode(height[i]! * scale, heightRange);
      data[base + i * 4 + 3] = 255;
    }
  });
  return { size: n, frames: o.frames, data, slopeRange, heightRange };
}

/** Test hook: the raw (unscaled) height field at any time, to check the loop closes. */
export function heightFieldAt(o: SpectrumOptions, t: number): Float64Array {
  return fieldsAt(buildSpectrum(o), t).height;
}
