/** How a car's speed and slip turn into engine and tyre sound. Pure maths, tested without audio. */

/** Speeds (m/s) at which each gear tops out. The Cheetah's top speed is 30 m/s. */
const GEAR_TOPS = [7, 13, 20, 30] as const;

export interface EngineState {
  /** Playback rate of the low-rev loop. */
  rate: number;
  /** 0 = only the low loop, 1 = only the high-rev loop. */
  high: number;
  /** Overall level, 0..1. */
  level: number;
}

/**
 * Engine state from road speed: revs climb within a gear and drop on each shift, like a
 * geared car. `idle` is a car with a driver standing still.
 */
export function engineState(speed: number, occupied: boolean): EngineState {
  const v = Math.abs(speed);
  if (v < 0.4) return { rate: 0.62, high: 0, level: occupied ? 0.45 : 0 };
  let lo = 0;
  let rpm = 1;
  for (const top of GEAR_TOPS) {
    if (v <= top) {
      rpm = (v - lo) / (top - lo);
      break;
    }
    lo = top;
  }
  return { rate: 0.7 + 0.75 * rpm, high: Math.min(1, Math.max(0, (rpm - 0.35) / 0.5)), level: 0.55 + 0.45 * Math.min(1, v / 20) };
}

/** Simpler engine for traffic: one loop, rate and level rise with speed. */
export function trafficEngine(speed: number): { rate: number; level: number } {
  const v = Math.min(1, Math.abs(speed) / 18);
  return { rate: 0.75 + 0.55 * v, level: 0.35 + 0.45 * v };
}

/**
 * The tank's engine room (its own recording, engine-tank): a deep idle with someone in the hatch, rising in pitch and
 * weight with the hull's speed (m/s, out of TANK_AHEAD 9) or a pivot turn on the spot (spin, rad/s, out of 1).
 */
export function tankEngine(speed: number, spin: number, manned: boolean): { rate: number; level: number } {
  const load = Math.min(1, Math.max(Math.abs(speed) / 9, Math.abs(spin) * 0.75));
  if (!manned && load < 0.02) return { rate: 0.8, level: 0 };
  return { rate: 0.8 + 0.42 * load, level: 0.5 + 0.45 * load };
}

/**
 * The tank's other layers, over the engine: an M1A1's gas turbine whine (pitch and weight follow the load), the
 * clatter of the tracks (its rate follows how fast the tracks run, a pivot turn runs them against each other, and it
 * stops dead when the hull does) and the squeal of the tracks and idlers under a hard turn.
 */
export function tankLayers(speed: number, spin: number, manned: boolean): { turbine: { rate: number; level: number }; tracks: { rate: number; level: number }; squeal: { rate: number; level: number } } {
  const v = Math.min(1, Math.abs(speed) / 9);
  const w = Math.min(1, Math.abs(spin));
  const load = Math.min(1, Math.max(v, w * 0.75));
  const track = Math.min(1, Math.max(v, w * 0.8));
  const turbine = !manned && load < 0.02 ? 0 : 0.35 + 0.55 * load;
  // The clatter is the sound of motion: silent standing still, whoever is in the hatch.
  const tracks = track < 0.03 ? 0 : Math.min(1, 0.3 + 0.8 * track);
  // Squeal needs a real turn: a pivot, or a turn under way; it builds smoothly and does not sing on a straight line.
  const t = Math.min(1, Math.max(0, (w - 0.22) / 0.55));
  const squeal = t * t * (3 - 2 * t) * (0.55 + 0.45 * Math.min(1, v * 3 + w));
  return {
    turbine: { rate: 0.8 + 0.5 * load, level: turbine },
    tracks: { rate: 0.55 + 0.85 * track, level: tracks },
    squeal: { rate: 0.9 + 0.25 * w, level: squeal * 0.8 },
  };
}

/** Tyre squeal level (0..1) from sideways slip (m/s) and speed: it takes a real slide, not a gentle turn. */
export function squealLevel(lateral: number, speed: number): number {
  const slip = Math.abs(lateral);
  const t = Math.min(1, Math.max(0, (slip - 1.6) / 4));
  return t * t * Math.min(1, Math.abs(speed) / 8);
}

/** How hard the tyres are working against the road, 0..1: a sideways slide, or driven wheels spinning (a burnout). For squeal and tyre smoke. */
export function tyreLevel(lateral: number, speed: number, wheelspin = 0): number {
  return Math.max(squealLevel(lateral, speed), Math.min(1, wheelspin));
}

/** Squeal level: only paving screeches. Sand, grass and dirt just scrub, so they stay quiet. */
export function squealOn(surface: 'hard' | 'sand' | 'grass' | undefined, lateral: number, speed: number, wheelspin = 0): number {
  return surface === undefined || surface === 'hard' ? tyreLevel(lateral, speed, wheelspin) : 0;
}

/** Which engine recording a boat runs on: the cruiser's inboard diesel, a two-stroke jet ski, or an outboard. */
export type BoatEngine = 'inboard' | 'jetski' | 'outboard' | 'ship' | 'airboat';

/**
 * A boat's engine from its speed over its top speed (0..1, either way) and whether anyone is at the helm: a single
 * loop whose rate climbs with the revs. The jet ski's two-stroke screams higher than an outboard; the cruiser's
 * diesel stays low and steady. Idle at the helm still runs.
 */
export function boatEngine(kind: BoatEngine, pace: number, occupied: boolean): { rate: number; level: number } {
  const p = Math.min(1, Math.max(0, Math.abs(pace)));
  if (p < 0.02 && !occupied) return { rate: 1, level: 0 };
  if (kind === 'inboard') return { rate: 0.8 + 0.35 * p, level: 0.4 + 0.4 * p };
  if (kind === 'jetski') return { rate: 1.1 + 1.0 * p, level: 0.35 + 0.55 * p };
  // A warship's turbines spool slowly: a deep steady drone that only climbs a little with speed.
  if (kind === 'ship') return { rate: 0.85 + 0.3 * p, level: 0.5 + 0.4 * p };
  // The airboat's propeller is always loud, and the revs climb with the throttle.
  if (kind === 'airboat') return { rate: 0.8 + 0.6 * p, level: 0.55 + 0.45 * p };
  return { rate: 0.85 + 0.75 * p, level: 0.35 + 0.5 * p };
}

/**
 * The jet ski's two-stroke, as three layers of one recording (an idle, a steady run and a harder, brighter run)
 * crossfaded by the revs. `rev` is how hard the engine works, 0..1: the jet follows the throttle, so a launch jumps
 * the revs ahead of the speed, coasting drops them straight to idle, and a hull in the air (the jet pump sucking air)
 * screams to the limiter. `accel` is m/s² along the hull.
 */
export function jetskiRev(pace: number, accel: number, occupied: boolean, air = false): number {
  const p = Math.min(1, Math.abs(pace));
  if (p < 0.02 && !occupied) return 0;
  if (air) return Math.min(1, Math.max(p, 0.8) + 0.15);
  if (accel > 1.2) return Math.min(1, Math.max(Math.pow(p, 0.7), 0.5 + 0.5 * Math.min(1, accel / 9)));
  if (accel < -1.5) return 0.08 + 0.1 * p;
  // Steady pace: she's holding a throttle that keeps it there.
  return Math.max(0.1, Math.pow(p, 0.75));
}

export interface JetskiEngine {
  idle: number;
  run: number;
  hard: number;
  /** Playback rates: the idle loop's, and the run and hard loops' (same recording pitch, so one rate). */
  idleRate: number;
  rate: number;
  level: number;
}

/** Layer gains and pitch for a given rev (see jetskiRev). */
export function jetskiEngine(rev: number): JetskiEngine {
  const r = Math.min(1, Math.max(0, rev));
  const fade = (lo: number, hi: number) => Math.min(1, Math.max(0, (r - lo) / (hi - lo)));
  const idle = Math.cos(fade(0.05, 0.4) * Math.PI / 2);
  const hard = Math.sin(fade(0.5, 0.95) * Math.PI / 2);
  const run = Math.sin(fade(0.05, 0.4) * Math.PI / 2) * Math.cos(fade(0.6, 1) * Math.PI / 2);
  return { idle, run, hard, idleRate: 0.85 + 0.3 * r, rate: 0.5 + 1.25 * r, level: 0.5 + 0.5 * r };
}

/**
 * The hull through the water, 0..1: a wash of wake and spray that rises with speed (m/s), and a slap each time the bow
 * meets a wave. Waves come about every 4 m, so the slaps quicken with speed; `t` is a running clock in seconds and
 * `seed` keeps boats out of step.
 */
export function hullWash(speed: number, t: number, seed = 0): number {
  const v = Math.abs(speed);
  if (v < 0.3) return 0;
  const wash = Math.min(1, v / 14);
  const phase = (t * v) / 4 + seed * 0.61;
  const slap = Math.pow(Math.max(0, Math.sin(phase * Math.PI * 2)), 12);
  return Math.min(1, wash * (0.55 + 0.6 * slap * Math.min(1, v / 6)));
}
