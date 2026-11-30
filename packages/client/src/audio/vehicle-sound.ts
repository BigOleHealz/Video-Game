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
