import { distantBlend, dopplerFactor } from './spatial';

/** An aircraft's gun as heard: the Apache's 30 mm chain gun, or the F-35B's 25 mm cannon. */
export type GunKind = 'chain' | 'cannon';

/** Who is firing an aircraft's gun, and how fast their aircraft moves (m/s), for the doppler shift. */
export interface AircraftGunner {
  gun: GunKind;
  vx: number;
  vy: number;
  vz: number;
}

/** One voice of a round's report: a recording, its level and its playback rate. */
export interface GunVoice {
  name: 'turret' | 'turret-far';
  level: number;
  rate: number;
}

/**
 * The heavy machine gun's single shot, pitched down so each round is a deep thump: the chain gun lower and heavier
 * than the F-35's lighter, faster cannon. `body` is the lower copy laid under the report for weight.
 */
const VOICES: Record<GunKind, { rate: number; level: number; body: number }> = {
  chain: { rate: 0.68, level: 1.35, body: 0.6 },
  cannon: { rate: 0.9, level: 1.15, body: 0.5 },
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
    out.push({ name: 'turret', level: v.level * (1 - far), rate: v.rate * doppler });
    out.push({ name: 'turret', level: v.level * v.body * (1 - far), rate: v.rate * 0.62 * doppler });
  }
  if (far > 0 && round % 3 === 0) out.push({ name: 'turret-far', level: far * 1.6, rate: (kind === 'chain' ? 0.85 : 1) * doppler });
  return out;
}
