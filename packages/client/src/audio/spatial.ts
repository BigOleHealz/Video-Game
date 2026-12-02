/**
 * Distance, direction and air cues shared by every positional sound. Pure maths, so it is tested
 * without an AudioContext. Ported from the old game's spatial-audio.js, with the listener's
 * orientation taken from the camera yaw used here (forward is -sin(yaw), -cos(yaw)).
 */

export const SPEED_OF_SOUND = 343;

export interface Listener {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface Profile {
  /** Distance at which the level has fallen to one half (metres). */
  ref: number;
  /** How much outdoor echo the sound excites (0..1.3). */
  echo: number;
  /** Whether its arrival is delayed by the speed of sound. */
  delay: boolean;
}

export const PROFILES = {
  gun: { ref: 30, echo: 1, delay: true },
  blast: { ref: 60, echo: 1.3, delay: true },
  impact: { ref: 11, echo: 0.35, delay: true },
  step: { ref: 3.6, echo: 0.08, delay: false },
  melee: { ref: 6, echo: 0.15, delay: true },
  engine: { ref: 13, echo: 0.22, delay: false },
  flyby: { ref: 8, echo: 0.1, delay: false },
  fire: { ref: 14, echo: 0.3, delay: false },
  voice: { ref: 6, echo: 0.15, delay: false },
  /** A gull's call: loud and carrying, out over the water. */
  bird: { ref: 14, echo: 0.2, delay: true },
  /** A dog's bark: sharp, carrying down a street. */
  dog: { ref: 12, echo: 0.35, delay: true },
  music: { ref: 10, echo: 0.25, delay: false },
  rotor: { ref: 40, echo: 0.4, delay: false },
  /** A fighter's engine: louder than anything else in the city, heard right across the bay. */
  jet: { ref: 70, echo: 0.6, delay: false },
  /** A rocket motor's roar: loud, heard a long way down the street. */
  rocket: { ref: 25, echo: 0.5, delay: false },
  flame: { ref: 16, echo: 0.4, delay: false },
} as const satisfies Record<string, Profile>;

export interface Placement {
  gain: number;
  /** -1 (left) to 1 (right). */
  pan: number;
  distance: number;
  /** Low-pass cutoff in Hz: air absorbs highs with range, and the head shadows what is behind. */
  air: number;
  /** Share of the sound sent to the outdoor reverb. Distant sources are wetter. */
  wet: number;
  /** Seconds before the sound arrives. */
  delay: number;
}

export function placement(listener: Listener, point: { x: number; y?: number; z: number }, profile: Profile): Placement {
  const dx = point.x - listener.x;
  const dz = point.z - listener.z;
  const dy = (point.y ?? listener.y) - listener.y;
  const distance = Math.hypot(dx, dy, dz);
  const flat = Math.max(3, distance);
  const sin = Math.sin(listener.yaw);
  const cos = Math.cos(listener.yaw);
  const right = (dx * cos - dz * sin) / flat;
  const ahead = (-dx * sin - dz * cos) / flat;
  const gain = 1 / (1 + (distance / profile.ref) ** 1.5);
  const behind = distance < 2 ? 0 : Math.max(0, -ahead);
  const air = Math.max(1400, Math.min(20000, 21000 * Math.exp(-distance / 150))) * (1 - 0.38 * behind);
  const wet = Math.min(1, 0.22 + (0.78 * distance) / (profile.ref * 3));
  const delay = profile.delay && distance > 9 ? Math.min(0.8, distance / SPEED_OF_SOUND) : 0;
  return { gain, pan: Math.max(-0.93, Math.min(0.93, right)), distance, air, wet, delay };
}

/** Pitch factor for a source closing on (positive) or receding from (negative) the listener, in m/s. */
export function dopplerFactor(closingSpeed: number): number {
  if (!Number.isFinite(closingSpeed)) return 1;
  const v = Math.max(-90, Math.min(90, closingSpeed));
  return Math.max(0.8, Math.min(1.25, SPEED_OF_SOUND / (SPEED_OF_SOUND - v)));
}

/** 0 for the near recording, 1 for the far one; they crossfade between `near` and `far` metres. */
export function distantBlend(distance: number, near = 35, far = 150): number {
  const t = Math.max(0, Math.min(1, (distance - near) / (far - near)));
  return t * t * (3 - 2 * t);
}

/** Closing speed (m/s) of a source at `from` moving with velocity (vx, vz) towards the listener. */
export function closingSpeed(listener: Listener, from: { x: number; z: number }, vx: number, vz: number): number {
  const dx = listener.x - from.x;
  const dz = listener.z - from.z;
  const d = Math.hypot(dx, dz);
  return d < 0.5 ? 0 : (vx * dx + vz * dz) / d;
}

/** Shortest distance from the listener to the shot's line, and how far along it that point is (0..1). */
export function nearestApproach(listener: Listener, from: readonly [number, number, number], to: readonly [number, number, number]): { distance: number; t: number } {
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dz = to[2] - from[2];
  const len2 = dx * dx + dy * dy + dz * dz;
  const lx = listener.x - from[0];
  const ly = listener.y + 1.5 - from[1];
  const lz = listener.z - from[2];
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, (lx * dx + ly * dy + lz * dz) / len2));
  return { distance: Math.hypot(lx - dx * t, ly - dy * t, lz - dz * t), t };
}

/** Never the same take twice in a row: a seeded pick that steps past the previous index. */
export function pickTake(count: number, seed: number, previous: number): number {
  if (count <= 1) return 0;
  let index = Math.floor(unit(seed) * count) % count;
  if (index === previous) index = (index + 1) % count;
  return index;
}

/** Deterministic value in [0, 1) from a seed, for small variations that keep repeats from sounding cloned. */
export function unit(seed: number): number {
  const h = Math.sin((seed + 1) * 12.9898) * 43758.5453;
  return h - Math.floor(h);
}

function noise(length: number, seed: number): Float32Array {
  const out = new Float32Array(length);
  let s = seed >>> 0;
  for (let i = 0; i < length; i++) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    out[i] = s / 2147483648 - 1;
  }
  return out;
}

/**
 * Outdoor echo for a city: discrete slaps off facades followed by a faint, low diffuse tail.
 * Returns one array per channel.
 */
export function outdoorImpulse(rate: number, seconds = 2.1): [Float32Array, Float32Array] {
  const length = Math.round(rate * seconds);
  const taps: [number, number][] = [[0.048, 0.42], [0.093, 0.33], [0.151, 0.27], [0.214, 0.22], [0.297, 0.16], [0.41, 0.12], [0.56, 0.08], [0.78, 0.05]];
  const channels = [0, 1].map((c) => {
    const out = new Float32Array(length);
    const n = noise(length, 5281 + c * 131);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      const k = 1 - Math.exp((-2 * Math.PI * 2600 * Math.exp(-t * 0.8)) / rate);
      low += k * (n[i]! - low);
      out[i] = low * 0.06 * Math.exp(-3.2 * t) * Math.min(1, t * 30);
    }
    for (const [time, gain] of taps) {
      // Each reflection is a short smeared burst; the channels differ slightly for width.
      const at = Math.round(time * (1 + (c ? 0.06 : -0.04)) * rate);
      const spread = Math.round(rate * (0.004 + time * 0.012));
      for (let j = 0; j < spread && at + j < length; j++) out[at + j]! += gain * (c ? 0.9 : 1) * n[(j * 7 + c * 13) % length]! * Math.exp(-j / (spread * 0.35));
    }
    return out;
  });
  return [channels[0]!, channels[1]!];
}

/**
 * A small room's reverb: a few hard early reflections off close walls and a dense tail that dies in about half a
 * second and gets duller as it goes. Heard on gunfire and blasts when the listener is inside a building. Stereo.
 */
export function roomImpulse(rate: number, seconds = 0.7): [Float32Array, Float32Array] {
  const length = Math.round(rate * seconds);
  const taps: [number, number][] = [[0.006, 0.9], [0.011, 0.75], [0.017, 0.6], [0.026, 0.5], [0.038, 0.38], [0.055, 0.28]];
  const channels = [0, 1].map((c) => {
    const out = new Float32Array(length);
    const n = noise(length, 9127 + c * 211);
    let low = 0;
    for (let i = 0; i < length; i++) {
      const t = i / rate;
      // Bright at first, duller as the walls soak up the highs.
      const k = 1 - Math.exp((-2 * Math.PI * 5200 * Math.exp(-t * 4.5)) / rate);
      low += k * (n[i]! - low);
      out[i] = low * 0.18 * Math.exp(-6.9 * t / 0.55) * Math.min(1, t * 400);
    }
    for (const [time, gain] of taps) {
      const at = Math.round(time * (1 + (c ? 0.08 : -0.06)) * rate);
      for (let j = 0; j < 40 && at + j < length; j++) out[at + j]! += gain * (c ? 0.9 : 1) * n[(j * 5 + c * 17 + at) % length]! * Math.exp(-j / 12);
    }
    return out;
  });
  return [channels[0]!, channels[1]!];
}
