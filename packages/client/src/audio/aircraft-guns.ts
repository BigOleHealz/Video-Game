import { distantBlend, dopplerFactor } from './spatial';

/** An aircraft's gun as heard: the Apache's 30 mm chain gun, the F-35B's 25 mm cannon, or a Black Hawk's door minigun. */
export type GunKind = 'chain' | 'cannon' | 'minigun' | 'phalanx';

/** Who is firing an aircraft's gun, and how fast their aircraft moves (m/s), for the doppler shift. */
export interface AircraftGunner {
  /** The shooter's player id, so each gunner's chain-gun burst is its own voice. */
  id?: number;
  gun: GunKind;
  vx: number;
  vy: number;
  vz: number;
}

/** One voice of a round's report: a recording, its level and its playback rate. */
export interface GunVoice {
  name: 'cannon' | 'cannon-far';
  level: number;
  rate: number;
}

/**
 * The F-35B's cannon plays a recording of a round (slices of an M61A2's burst), unpitched: pitching a recording is what
 * made the old take sound fake. The Apache's chain gun and the Phalanx are not here: it is one long recording of an M230 burst
 * (gun-bursts.ts), so it has no per-round voices.
 */
const CANNON = { near: 'cannon', far: 'cannon-far', level: 1.1 } as const;
/** The M134 is a Gatling too: the cannon's rotary burst, a little quieter for the smaller round. */
const MINIGUN = { ...CANNON, level: 0.9 } as const;

/**
 * What to play for one round of an aircraft's per-round gun, `distance` metres away (0 for your own gun) with the
 * aircraft closing at `closing` m/s. Pure, so the cadence and falloff are tested without an AudioContext. The near
 * report fades into the distant take with range; the long distant take plays for one round in three, as a burst of
 * them every tenth of a second would pile up into noise. The chain gun returns nothing: see GunBursts.
 */
export function gunVoices(kind: GunKind, distance: number, closing: number, round: number): GunVoice[] {
  if (kind === 'chain' || kind === 'phalanx') return [];
  const v = kind === 'minigun' ? MINIGUN : CANNON;
  const doppler = dopplerFactor(closing);
  const far = distantBlend(distance, 60, 260);
  const out: GunVoice[] = [];
  if (far < 1) out.push({ name: v.near, level: v.level * (1 - far), rate: doppler });
  if (far > 0 && round % 3 === 0) out.push({ name: v.far, level: far * 1.6, rate: doppler });
  return out;
}
