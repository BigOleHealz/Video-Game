/**
 * Each car model's engine voice, and a gearbox that turns road speed and throttle into gear, revs and load. Pure maths and
 * lookup tables, tested without audio (car-voices.test.ts); EngineSounds (engines.ts) plays what they return.
 */
import { carClassIndex, carSpec, isArmoredTruckId, VehicleModel } from '@game/shared';

/** The engine families a land vehicle can sound like. Keyed by the car's model (its class and paint), never by who drives it. */
export type EngineVoice = 'supercar' | 'sedan' | 'suv' | 'coupe' | 'pickup' | 'taxi' | 'police' | 'diesel';

/** The horn each voice blows (recordings, see tools/assets/src/audio.ts). */
export type HornName = 'horn-car' | 'horn-truck' | 'horn-compact';

export interface VoiceSpec {
  /** The idle recording, and its playback rate at idle. */
  idle: string;
  idleRate: number;
  /** The on-load recording, and its playback rate at idle revs and at the redline. */
  run: string;
  runRate: readonly [number, number];
  /** A brighter high-revs layer over the run (the supercar's), crossfaded in toward the redline. */
  high?: string;
  /** Forward gears. Their spacing is spread over the model's own top speed (`gearTops`). */
  gears: number;
  /** Loudness against the other cars. */
  level: number;
  horn: HornName;
  /** The horn's pitch: a big truck's lower, a little car's higher. */
  hornRate: number;
}

/**
 * The voices. Recordings in the first download (engine-sedan, engine-supercar, engine-supercar-high) stand in until a
 * voice's own idle and run land (`voiceSounds`, fetched the first time a car of that voice is in earshot).
 */
export const VOICES: Readonly<Record<EngineVoice, VoiceSpec>> = {
  // The Cheetah: a V8 burble at idle, its own recordings above it, seven close gears to 200 mph.
  supercar: { idle: 'engine-idle-v8', idleRate: 1.05, run: 'engine-supercar', runRate: [0.72, 1.55], high: 'engine-supercar-high', gears: 7, level: 1, horn: 'horn-car', hornRate: 1.08 },
  // A modern four-door: a small four's idle, the saloon recording under load.
  sedan: { idle: 'engine-idle-four', idleRate: 1, run: 'engine-sedan', runRate: [0.7, 1.4], gears: 6, level: 0.85, horn: 'horn-car', hornRate: 1 },
  // The compact SUV: a six on a dyno, heavier and lower.
  suv: { idle: 'engine-idle-four', idleRate: 0.9, run: 'engine-run-six', runRate: [0.75, 1.6], gears: 6, level: 0.9, horn: 'horn-car', hornRate: 0.94 },
  // The sport coupé: a light, tight four that revs high.
  coupe: { idle: 'engine-idle-sport', idleRate: 1.05, run: 'engine-sedan', runRate: [0.8, 1.7], gears: 6, level: 0.9, horn: 'horn-compact', hornRate: 1.05 },
  // The crew-cab pickup: a lumpy V8 and a big, slow-revving run. Four speeds.
  pickup: { idle: 'engine-idle-muscle', idleRate: 1, run: 'engine-run-v8', runRate: [0.62, 1.25], gears: 4, level: 1, horn: 'horn-truck', hornRate: 1 },
  // The full-size taxi: the cruiser's V8, worn and lazy.
  taxi: { idle: 'engine-idle-v8', idleRate: 0.9, run: 'engine-sedan', runRate: [0.62, 1.2], gears: 4, level: 0.85, horn: 'horn-car', hornRate: 0.92 },
  // The police interceptor: the same V8, wound out hard.
  police: { idle: 'engine-idle-v8', idleRate: 0.95, run: 'engine-run-v8', runRate: [0.68, 1.5], gears: 5, level: 1.05, horn: 'horn-car', hornRate: 0.96 },
  // The Humvee, the HIMARS and the cash truck: a truck's diesel.
  diesel: { idle: 'engine-inboard', idleRate: 0.9, run: 'engine-inboard', runRate: [0.85, 1.5], gears: 5, level: 1.2, horn: 'horn-truck', hornRate: 0.85 },
};

/** The voice for each of CAR_CLASSES (cheetah, sedan, wagon, compact, pickup, taxi). */
const CLASS_VOICES: readonly EngineVoice[] = ['supercar', 'sedan', 'suv', 'coupe', 'pickup', 'taxi'];

/** The engine voice of a land vehicle: from its model, its police paint, the cash truck's id or its traffic class. */
export function engineVoiceFor(c: { id: number; model?: number; police?: boolean }): EngineVoice {
  if (c.model === VehicleModel.Humvee || c.model === VehicleModel.Himars || c.model === VehicleModel.Bus) return 'diesel';
  if (isArmoredTruckId(c.id)) return 'diesel';
  // The airport's baggage truck: a small utility motor, never its id's traffic class (which could be the supercar).
  if (c.model === VehicleModel.BaggageTruck) return 'pickup';
  if (c.police) return 'police';
  return CLASS_VOICES[carClassIndex(c.id)] ?? 'sedan';
}

/** The top speed (m/s) a vehicle's gearing is spread over. */
export function topSpeedFor(c: { id: number; model?: number; police?: boolean }): number {
  return carSpec(c).maxSpeed;
}

/** What a voice downloads: its idle and run (and high), beyond the first download. */
export function voiceSounds(v: EngineVoice): string[] {
  const s = VOICES[v];
  return [s.idle, s.run, ...(s.high ? [s.high] : [])];
}

/** The road speed (m/s) at the redline in each gear: closer ratios at the top, spread over the model's top speed. */
export function gearTops(top: number, gears: number): number[] {
  return Array.from({ length: gears }, (_, i) => top * ((i + 1) / gears) ** 0.75);
}

/** Share of the redline the engine idles at. */
const IDLE = 0.14;
const clamp01 = (x: number): number => Math.min(1, Math.max(0, x));

export interface GearState {
  /** 1 = first; reverse counts as first. */
  gear: number;
  /** Revs, 0 at idle to 1 at the redline. */
  rpm: number;
  /** How hard the engine is working, 0 (off the throttle, coasting or braking) to 1 (flat out). Dips during a shift. */
  load: number;
  /** In the middle of a shift (the throttle cut). */
  shifting: boolean;
}

/**
 * A geared engine: picks a gear from road speed and throttle the way an automatic does (light throttle shifts early,
 * flat out holds to near the redline, lifting lets it fall back), and reads the revs off the gear. A clutch slips at a
 * standstill, so a launch revs before the car moves. Stateful only in the gear and the shift; deterministic for its
 * inputs.
 */
export class Gearbox {
  gear = 1;
  private shiftLeft = 0;
  private readonly tops: number[];

  constructor(readonly top: number, readonly gears: number) {
    this.tops = gearTops(top, gears);
  }

  /** `speed` m/s (either way), `throttle` 0..1, `dt` s. */
  step(speed: number, throttle: number, dt: number): GearState {
    const v = Math.abs(speed);
    const th = clamp01(throttle);
    const n = this.gears;
    const ratio = (g: number): number => v / this.tops[g - 1]!;
    // Upshift near the redline flat out, much earlier cruising; drop back when the revs sag, or kick down for a hard push.
    const up = 0.5 + 0.43 * th;
    const down = 0.24 + 0.3 * th;
    if (this.shiftLeft > 0) this.shiftLeft = Math.max(0, this.shiftLeft - dt);
    if (speed < -0.2) this.gear = 1;
    else if (this.gear < n && ratio(this.gear) > up && ratio(this.gear + 1) > down + 0.06) {
      this.gear++;
      this.shiftLeft = 0.32 - 0.16 * th;
    } else if (this.gear > 1 && ratio(this.gear) < down && ratio(this.gear - 1) < up - 0.04) {
      this.gear--;
      this.shiftLeft = 0.12;
    }
    while (this.gear > 1 && ratio(this.gear - 1) < IDLE) this.gear--;
    let rpm = clamp01((ratio(this.gear) - IDLE) / (1 - IDLE));
    // The clutch slips under the launch: the revs rise with the throttle before the wheels catch up.
    if (this.gear === 1) rpm = Math.max(rpm, th * 0.45 * (1 - clamp01(v / (this.tops[0]! * 0.5))));
    const shifting = this.shiftLeft > 0;
    return { gear: this.gear, rpm, load: shifting ? th * 0.15 : th, shifting };
  }
}

/**
 * Throttle read off a car's acceleration along its heading (m/s², smoothed), for cars whose pedal we can't see: pulling
 * away is a hard push, holding a pace a light one, slowing is off the throttle.
 */
export function loadFromAccel(accel: number, speed: number): number {
  const v = Math.abs(speed);
  // Speed rising in either direction (reversing too) is the engine working.
  const gain = Math.sign(speed || 1) * accel;
  if (gain > 0.4) return clamp01(0.35 + gain / 4);
  if (gain < -0.6) return 0;
  return v > 1 ? 0.3 : 0.1;
}

export interface VoiceMix {
  idle: { rate: number; gain: number };
  run: { rate: number; gain: number };
  high: { rate: number; gain: number };
  /** Overall level, before distance. */
  level: number;
  /**
   * Low-pass cutoff (Hz) for the voice: open under load, closed down off the throttle, so lifting off sounds like the
   * overrun (muffled, quieter) and pressing on sounds like work, on the one recording.
   */
  tone: number;
}

/** Layer rates and gains from gear state. `occupied`: someone at the wheel, so a stopped car still idles. */
export function voiceMix(spec: VoiceSpec, g: Pick<GearState, 'rpm' | 'load'>, occupied: boolean, moving: boolean): VoiceMix {
  const r = clamp01(g.rpm);
  const load = clamp01(g.load);
  const fade = (lo: number, hi: number): number => clamp01((r - lo) / (hi - lo));
  const live = occupied || moving;
  const idleGain = Math.cos(fade(0.03, 0.32) * Math.PI / 2);
  const toRun = Math.sin(fade(0.03, 0.32) * Math.PI / 2);
  const toHigh = spec.high ? Math.sin(fade(0.55, 0.92) * Math.PI / 2) : 0;
  const runRate = spec.runRate[0] + (spec.runRate[1] - spec.runRate[0]) * r;
  return {
    idle: { rate: spec.idleRate * (1 + 0.8 * r), gain: idleGain },
    run: { rate: runRate, gain: toRun * (1 - 0.6 * toHigh) },
    high: { rate: runRate * 0.85 + 0.2, gain: toRun * toHigh },
    level: live ? spec.level * (0.5 + 0.22 * r + 0.28 * load) * (occupied || load > 0 ? 1 : 0.85) : 0,
    tone: 1100 + 9000 * (0.2 + 0.8 * load) ** 1.6 * (0.6 + 0.4 * r),
  };
}
