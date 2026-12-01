import { distantBlend, dopplerFactor } from './spatial';

/** An aircraft's gun as heard: the Apache's 30 mm chain gun, the F-35B's 25 mm cannon, or a Black Hawk's door minigun. */
export type GunKind = 'chain' | 'cannon' | 'minigun';

/** Who is firing an aircraft's gun, and how fast their aircraft moves (m/s), for the doppler shift. */
export interface AircraftGunner {
  gun: GunKind;
  vx: number;
  vy: number;
  vz: number;
}

/** One voice of a round's report: a recording, its level and its playback rate. */
export interface GunVoice {
  name: 'chain' | 'chain-far' | 'cannon' | 'cannon-far';
  level: number;
  rate: number;
}

/**
 * Each gun plays its real recording (an M230 round cut from recorded 600 rpm bursts; slices of an M61A2's burst for the
 * cannon), unpitched: pitching a recording is what made the old take sound fake. The chain gun also gets a quiet
 * copy a little lower under the report for the weight of a 30 mm round.
 */
const VOICES: Record<GunKind, { near: 'chain' | 'cannon'; far: 'chain-far' | 'cannon-far'; level: number; body: number }> = {
  chain: { near: 'chain', far: 'chain-far', level: 1.2, body: 0.3 },
  cannon: { near: 'cannon', far: 'cannon-far', level: 1.1, body: 0 },
  // The M134 is a Gatling too: the cannon's rotary burst, a little quieter for the smaller round.
  minigun: { near: 'cannon', far: 'cannon-far', level: 0.9, body: 0 },
};

/**
 * What to play for one round of an aircraft's gun, `distance` metres away (0 for your own gun) with the aircraft
 * closing at `closing` m/s. Pure, so the cadence and falloff are tested without an AudioContext. The near report
 * fades into the distant take with range; the long distant take plays for one round in three, as a burst of them
 * every tenth of a second would pile up into noise.
 */
export function gunVoices(kind: GunKind, distance: number, closing: number, round: number): GunVoice[] {
  const v = VOICES[kind];
  const doppler = dopplerFactor(closing);
  const far = distantBlend(distance, 60, 260);
  const out: GunVoice[] = [];
  if (far < 1) {
    out.push({ name: v.near, level: v.level * (1 - far), rate: doppler });
    if (v.body > 0) out.push({ name: v.near, level: v.level * v.body * (1 - far), rate: 0.8 * doppler });
  }
  if (far > 0 && round % 3 === 0) out.push({ name: v.far, level: far * 1.6, rate: doppler });
  return out;
}
