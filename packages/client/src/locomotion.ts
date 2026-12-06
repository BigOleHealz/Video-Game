import * as THREE from 'three/webgpu';
import { ladderClipPhase } from './ladder-gait';

/** Per-clip data baked by tools/assets: duration and how fast the stance foot moves over the ground. */
export interface ClipInfo {
  duration: number;
  groundSpeed: number;
}

/** Gait clips, slowest first. Walk, jog and sprint share one phase so blending them keeps the feet in step. */
export const GAITS = ['walk', 'jog', 'sprint'] as const;
const STILL = 0.05;
/** Crossfade between land and water clips (s), and the swimming pace the stroke clip looks right at (m/s). */
const SWIM_FADE = 0.12;
const SWIM_CLIP_SPEED = 1.9;

export interface GaitBlend {
  idle: number;
  /** Weight per entry of GAITS. */
  gaits: number[];
  /** Seconds per stride cycle for the blended gait. */
  cycle: number;
}

/**
 * Picks gait weights for a horizontal speed so the blended stance foot moves at that speed
 * (no foot sliding). Between two gaits the stride is blended and the cycle stretched to match.
 * Below walking speed, idle fades into walk at the walk's own rate.
 */
export function gaitBlend(speed: number, clips: Record<(typeof GAITS)[number], ClipInfo>): GaitBlend {
  const infos = GAITS.map((g) => clips[g]);
  const gaits = infos.map(() => 0);
  const walk = infos[0]!;
  if (speed <= STILL) return { idle: 1, gaits, cycle: walk.duration };
  if (speed < walk.groundSpeed) {
    const w = speed / walk.groundSpeed;
    gaits[0] = w;
    return { idle: 1 - w, gaits, cycle: walk.duration };
  }
  let i = 0;
  while (i < infos.length - 1 && speed > infos[i + 1]!.groundSpeed) i++;
  const a = infos[i]!;
  const b = infos[i + 1];
  const w = b ? (speed - a.groundSpeed) / (b.groundSpeed - a.groundSpeed) : 0;
  gaits[i] = 1 - w;
  if (b) gaits[i + 1] = w;
  // Distance the stance foot covers in one cycle, blended, then the cycle that covers it at `speed`.
  const stride = a.groundSpeed * a.duration * (1 - w) + (b ? b.groundSpeed * b.duration * w : 0);
  return { idle: 0, gaits, cycle: stride / speed };
}

/** A jump bigger than this between two samples is a teleport (respawn, getting out of a car), not movement. */
const TELEPORT = 3;
/**
 * Speed is measured over a sliding window of this many seconds. It is a whole number of 30 Hz
 * ticks, because the local avatar's position can step once per tick: on a 120 Hz screen most
 * frames see no movement and every fourth frame sees a big jump.
 */
const WINDOW = 0.2;

/** Smoothed horizontal speed from positions sampled once per rendered frame, at any frame rate. */
export class SpeedEstimator {
  speed = 0;
  private last: { x: number; z: number } | null = null;
  private samples: { dt: number; step: number }[] = [];
  private distance = 0;
  private elapsed = 0;

  update(dt: number, x: number, z: number): number {
    if (dt <= 0) return this.speed;
    let step = 0;
    if (this.last) {
      step = Math.hypot(x - this.last.x, z - this.last.z);
      if (step >= TELEPORT) step = 0;
    }
    this.last = { x, z };
    this.samples.push({ dt, step });
    this.distance += step;
    this.elapsed += dt;
    while (this.samples.length > 1 && this.elapsed - this.samples[0]!.dt >= WINDOW) {
      const old = this.samples.shift()!;
      this.distance -= old.step;
      this.elapsed -= old.dt;
    }
    const raw = this.distance / this.elapsed;
    this.speed += (raw - this.speed) * (1 - Math.exp(-dt / 0.08));
    return this.speed;
  }

  reset(): void {
    this.last = null;
    this.speed = 0;
    this.samples = [];
    this.distance = 0;
    this.elapsed = 0;
  }
}

/**
 * Directional running clips (Quaternius jogs, CC0, retargeted onto Bip01 by tools/rig) for a body that runs one way
 * while facing another: aiming while strafing or backing off. Each sits at its direction of travel relative to the
 * facing, radians, counter-clockwise seen from above (+ is to the body's left).
 */
export const STRAFES = [
  { name: 'jogFwdLeft', angle: Math.PI / 4 },
  { name: 'jogLeft', angle: Math.PI / 2 },
  { name: 'jogBack', angle: Math.PI },
  { name: 'jogRight', angle: -Math.PI / 2 },
  { name: 'jogFwdRight', angle: -Math.PI / 4 },
] as const;
/** Each direction's anchor, forward (the ordinary gaits) first, walking round the circle. */
const ANCHORS: { name: string | null; angle: number }[] = [
  { name: null, angle: 0 },
  { name: 'jogFwdLeft', angle: Math.PI / 4 },
  { name: 'jogLeft', angle: Math.PI / 2 },
  { name: 'jogBack', angle: Math.PI },
  { name: 'jogRight', angle: (3 * Math.PI) / 2 },
  { name: 'jogFwdRight', angle: (7 * Math.PI) / 4 },
  { name: null, angle: 2 * Math.PI },
];

/**
 * Weights for travelling at `relative` radians from the facing (+ to the left): `forward` goes to the ordinary gaits,
 * the rest to the STRAFES clips by name. Between two neighbouring directions the weight moves linearly, so it always
 * sums to 1 and turning the aim sweeps smoothly through the clips.
 */
export function strafeBlend(relative: number): { forward: number; clips: Record<string, number> } {
  const a = ((relative % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI);
  const clips: Record<string, number> = {};
  let forward = 0;
  for (let i = 0; i < ANCHORS.length - 1; i++) {
    const lo = ANCHORS[i]!;
    const hi = ANCHORS[i + 1]!;
    if (a < lo.angle || a > hi.angle) continue;
    const t = (a - lo.angle) / (hi.angle - lo.angle);
    for (const [anchor, w] of [[lo, 1 - t], [hi, t]] as const) {
      if (w <= 0) continue;
      if (anchor.name) clips[anchor.name] = (clips[anchor.name] ?? 0) + w;
      else forward += w;
    }
    break;
  }
  return { forward, clips };
}

/** The strafing clips' playback rate is clamped to this range: past it the steps look frantic, so the feet slide a little instead. */
const STRAFE_RATE = [0.6, 1.7] as const;

/** Crouch layer over locomotion: `in` plays crouchIn once, `hold` loops crouchIdle, `out` plays crouchOut once. */
export type CrouchPhase = 'stand' | 'in' | 'hold' | 'out';
export interface CrouchState {
  phase: CrouchPhase;
  /** Seconds into the phase's clip. */
  t: number;
}
/** Seconds the crouch layer takes to fade in over locomotion, and back out at the end. */
export const CROUCH_FADE = 0.25;

/**
 * Advances the crouch layer one frame. Changing your mind half way reverses from the matching
 * point of the other clip (halfway down is halfway up), so the body never jumps.
 */
export function crouchStep(c: CrouchState, down: boolean, dt: number, inDuration: number, outDuration: number): CrouchState {
  switch (c.phase) {
    case 'stand':
      return down ? { phase: 'in', t: 0 } : c;
    case 'in':
      if (!down) return { phase: 'out', t: outDuration * (1 - c.t / inDuration) };
      return c.t + dt >= inDuration ? { phase: 'hold', t: 0 } : { phase: 'in', t: c.t + dt };
    case 'hold':
      return down ? { phase: 'hold', t: c.t + dt } : { phase: 'out', t: 0 };
    case 'out':
      if (down) return { phase: 'in', t: inDuration * (1 - c.t / outDuration) };
      return c.t + dt >= outDuration ? { phase: 'stand', t: 0 } : { phase: 'out', t: c.t + dt };
  }
}

/** How much the crouch layer covers locomotion, 0..1. */
export function crouchWeight(c: CrouchState, outDuration: number): number {
  if (c.phase === 'stand') return 0;
  if (c.phase === 'in') return Math.min(1, c.t / CROUCH_FADE);
  if (c.phase === 'out') return Math.min(1, (outDuration - c.t) / CROUCH_FADE);
  return 1;
}

/** Seconds a ragdoll blends into the crouch before the stand-up plays, and the hand-back to walking at its end. */
export const GETUP_INTO_CROUCH = 0.4;

/**
 * The carjack door pull (Rocketbox m/f_try_door_outwards), sampled from the built clips. Male: right hand on the
 * handle by 0.6 s, left joins by 1.8 s, both haul with the hips dropping back to 4.0 s, let go by 4.6 s. Female: left
 * hand on by 1.0 s, right joins by 3.25 s, both haul to 5.0 s. The layer plays PULL_START → PULL_END over the pull,
 * which shows the reach and the two-handed haul in both and never the letting go (the thief is in the seat by then).
 */
export const PULL_START = 0.4;
export const PULL_END = 4.2;
/** Seconds the pull fades in over locomotion, and back out if the carjack is called off. */
export const PULL_FADE = 0.15;
/** Snap the layer to the server's progress when it has drifted more than this far into the clip (s). */
const PULL_RESYNC = 0.3;

export interface PullState {
  /** Seconds into the clip, or -1 when not pulling. */
  time: number;
  /** Layer weight over locomotion, 0..1. */
  weight: number;
}

/**
 * Advances the door-pull layer one frame. `progress` is the carjack's 0..1 progress (from the snapshot's ticks left),
 * or null when nobody is pulling. `seconds` is how long the whole pull lasts. The clip runs smoothly at the rate that
 * fits PULL_END into the pull and only snaps to `progress` when it falls well out of step (a late join, a lost packet).
 */
export function pullStep(s: PullState, progress: number | null, dt: number, seconds: number): PullState {
  if (progress === null) {
    if (s.time < 0) return s;
    const weight = Math.max(0, s.weight - dt / PULL_FADE);
    return weight > 0 ? { time: s.time, weight } : { time: -1, weight: 0 };
  }
  const span = PULL_END - PULL_START;
  const want = PULL_START + Math.min(1, Math.max(0, progress)) * span;
  let time = s.time < 0 ? want : Math.min(PULL_END, s.time + (dt * span) / seconds);
  if (Math.abs(time - want) > PULL_RESYNC) time = want;
  return { time, weight: Math.min(1, s.weight + dt / PULL_FADE) };
}

/**
 * Street-fight punches (Quaternius jab and cross, CC0, retargeted onto Bip01 by tools/rig), with each clip's contact
 * moment: the hand is furthest out at 0.2 s in the jab and 0.27 s in the cross (sampled from the built clips).
 */
/** The high-dive's clips: hand over hand up the ladder, the spring off the board, and the drop. */
export const DIVE_FADE = 0.2;
export interface DivePose {
  /** DivePhase: 0 up the ladder, 1 out along the board, 2 waiting at its end, 3 off it. */
  phase: number;
  /** Seconds into the phase. */
  seconds: number;
  /** The spring's length before the drop, s. */
  spring: number;
  /** Feet's height (m): on the ladder, the climb clip is locked to it so the hands and feet meet the rungs. */
  height: number;
  /** In the water already (the swim clips take over). */
  wet: boolean;
}

/** Which dive clip shows and at what weight: climb on the ladder, the spring, then the drop until the water. Pure, for tests. */
export function diveWeights(d: DivePose | null): { climb: number; spring: number; drop: number } {
  if (!d || d.wet) return { climb: 0, spring: 0, drop: 0 };
  if (d.phase === 0) return { climb: 1, spring: 0, drop: 0 };
  if (d.phase !== 3) return { climb: 0, spring: 0, drop: 0 };
  // Crossfade from the spring into the drop around take-off.
  const k = Math.min(1, Math.max(0, (d.seconds - d.spring + DIVE_FADE / 2) / DIVE_FADE));
  return { climb: 0, spring: 1 - k, drop: k };
}

/** Jumping: the take-off from jumpStart, the air loop, and the first moments of the landing. */
export const JUMP_TAKEOFF = 0.15;
export const JUMP_LANDING = 0.3;
/** The part of jumpStart that shows at take-off (fractions of the clip): its crouch is skipped, as the sim leaves the ground at once. */
const JUMP_START_FROM = 0.33;
const JUMP_START_TO = 0.55;

/**
 * Which jump clip shows and at what weight, `air` seconds after take-off (null on the ground) and `landed`
 * seconds after touching down (null when no landing is playing). Pure, for tests.
 */
export function jumpWeights(air: number | null, landed: number | null): { start: number; air: number; land: number } {
  if (air !== null) {
    const k = Math.min(1, Math.max(0, (air - JUMP_TAKEOFF) / JUMP_TAKEOFF));
    return { start: 1 - k, air: k, land: 0 };
  }
  if (landed !== null && landed < JUMP_LANDING) return { start: 0, air: 0, land: 1 - landed / JUMP_LANDING };
  return { start: 0, air: 0, land: 0 };
}

export const PUNCH_CLIPS = [
  { name: 'punchJab', contact: 0.2 },
  { name: 'punchCross', contact: 0.27 },
] as const;
/** Seconds a punch takes to come up out of locomotion into the guard, and to settle back after it. */
export const PUNCH_FADE_IN = 0.1;
export const PUNCH_FADE_OUT = 0.2;

/**
 * Weight of a punch layer `elapsed` seconds after it was thrown, at clip time `time` in a clip `duration` long: up
 * into the guard, held through the punch, and back down over the end of the clip. 0 once the clip is over.
 */
export function punchWeight(elapsed: number, time: number, duration: number, fadeIn = PUNCH_FADE_IN, fadeOut = PUNCH_FADE_OUT): number {
  if (time >= duration) return 0;
  return Math.max(0, Math.min(1, elapsed / fadeIn, (duration - time) / fadeOut));
}

/** The kick (a CMU soccer kick, from its own small set fetched with the first dog): the foot meets the dog this far in (s). */
export const KICK_CONTACT = 0.55;
/** It starts no earlier than the plant step (s into the clip): before it the take has a hop that reads as a stumble. */
export const KICK_START = 0.4;
/** The kick comes up out of locomotion quickly, and settles back over the follow-through. */
export const KICK_FADE_IN = 0.12;
export const KICK_FADE_OUT = 0.35;

/** Flinches when a punch or a melee hit lands (Quaternius hit reactions, CC0), taken in turn. */
export const HIT_CLIPS = ['hitHead', 'hitChest', 'hitStomach'] as const;
/** A flinch snaps in (it's a blow) and settles back a little slower. */
export const HIT_FADE_IN = 0.04;
export const HIT_FADE_OUT = 0.15;
/** An upper-body overlay covers at most this share of the spine and arms, so the pose never quite pops. */
const UPPER_MAX = 0.95;
/** Tracks below the waist (the root, hips and legs): an upper-body overlay leaves these to locomotion. */
const LOWER_BODY = /^Bip01(\.|_Pelvis\.|_[LR]_(Thigh|Calf|Foot|Toe0)\.)/;

/** The clip without its hip and leg tracks, to play from the waist up over whatever the legs are doing. */
export function upperBody(clip: THREE.AnimationClip): THREE.AnimationClip {
  return new THREE.AnimationClip(`${clip.name}:upper`, clip.duration, clip.tracks.filter((t) => !LOWER_BODY.test(t.name)));
}

/**
 * The weight to give an upper-body overlay so it covers `share` of the bones it moves. The mixer averages every
 * action on a bone by weight, and the full-body layers under it add up to 1, so covering s takes s / (1 - s).
 */
export function upperWeight(share: number): number {
  const s = Math.min(UPPER_MAX, Math.max(0, share));
  return s / (1 - s);
}
const GETUP_HANDBACK = 0.25;

/**
 * Basketball, from CMU motion capture (subject 86, free for any use), retargeted onto Bip01 by tools/rig: `dribble`
 * is four beats of a right-handed dribble, `shot` a jump shot from the gather to the landing (its beats are in
 * hoops.ts, which times the ball to them).
 */
export const HOOPS = {
  /** The shot clip's length (s): it hands back to the legs over the last moments. */
  end: 1.6,
  /** The pass and dunk clips' lengths (s), likewise. */
  passEnd: 1.2,
  dunkEnd: 2.0,
  /** Seconds the dribble and the shot take to come in over locomotion, or to hand back. */
  fade: 0.2,
} as const;

/**
 * What a basketball player is doing with the ball: dribbling, the shot clip at a time (the gather while charging, then
 * the release), the chest pass (from the waist up, so the legs keep moving) or the dunk (the whole body) at a time.
 */
export interface HoopPose {
  dribble: boolean;
  shot: number | null;
  pass: number | null;
  dunk: number | null;
  /** On defence: sat down in a guard's stance (the crouch idle at part weight, knees bent, under the walk). */
  guard: boolean;
}

/** Beach volleyball's whole-body moves, from CMU motion capture (tools/rig, the `-volley` sets). */
export const VOLLEY_CLIPS = ['block', 'dig', 'spike', 'serve'] as const;
export type VolleyClip = (typeof VOLLEY_CLIPS)[number];
/** A volleyball move at a time into its clip (Volley.motionFor works it out from the rally). */
export interface VolleyPose {
  clip: VolleyClip;
  time: number;
  /** The move's own weight (0..1) when it hands back by itself; otherwise it fades over the clip's last moments. */
  weight?: number;
}

/** How deep a guard sits into the crouch (its weight over the standing body), and how fast they get down into it (s). */
export const GUARD_DEPTH = 0.42;
const GUARD_FADE = 0.18;

/** The crouch-walk clips by direction of travel relative to the facing, forward first (from their own set). */
export const CROUCH_WALKS = ['crouchWalk', 'crouchBack', 'crouchLeft', 'crouchRight'] as const;
/** Easing onto the belly and back up (s, the time constant): about the sim's PRONE_DOWN_TICKS all told. */
export const PRONE_FADE = 0.18;
/**
 * Gives a lying-down idle clip the body height of its moving clip. The crawl idles (the player's and the infected's) come
 * out of the rig with no track for the root bone's position, so on their own they hold the pelvis at its standing bind
 * height, about 0.75 m off the ground; the crawls carry it down at the belly. Each position track the idle lacks gets
 * the moving clip's average, held still. Done once per clip (the clips are shared between bodies), and returns it.
 */
export function groundIdleClip(idle: THREE.AnimationClip, moving: THREE.AnimationClip): THREE.AnimationClip {
  const have = new Set(idle.tracks.map((t) => t.name));
  for (const track of moving.tracks) {
    if (!track.name.endsWith('.position') || have.has(track.name)) continue;
    const n = track.times.length;
    const mean = [0, 0, 0];
    for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) mean[k]! += track.values[i * 3 + k]! / n;
    idle.tracks.push(new THREE.VectorKeyframeTrack(track.name, [0], mean));
  }
  return idle;
}
/** Easing into and out of a ledge climb (s, the time constant). */
export const LEDGE_FADE = 0.06;
/**
 * Which ledge clip shows, and where in it, `t` (0..1) through a ledge move of LedgeKind `kind`: the grab (climbEnter,
 * from standing up onto the wall) then the pull up and over (climbExit, from the wall to standing), crossfaded about
 * the moment the hands take the weight. Vaults (kind 1) grab sooner.
 */
export function ledgeWeights(t: number, kind: number): { enter: number; exit: number; enterAt: number; exitAt: number } {
  const split = kind === 1 ? 0.3 : 0.4;
  const blend = 0.08;
  const exit = Math.min(1, Math.max(0, (t - (split - blend)) / (2 * blend)));
  return { enter: 1 - exit, exit, enterAt: Math.min(1, t / split) * 0.95, exitAt: Math.min(1, Math.max(0, (t - split) / (1 - split))) };
}
/** Speed (m/s) at which a low body is fully into its moving clip rather than its idle. */
const LOW_MOVING = 0.4;
/** The fastest and slowest a low body's moving clip plays against its own pace, so the feet and hands keep up. */
const LOW_RATE = [0.5, 2.2] as const;

/**
 * Weights for the crouch walks travelling at `relative` radians from the facing (+ to the left), over whichever of them
 * the set has: forward, back, left and right share by how much the travel points their way. Exported for tests.
 */
export function crouchWalkBlend(relative: number, have: ReadonlySet<string>): Record<string, number> {
  const c = Math.cos(relative);
  const sn = Math.sin(relative);
  const raw: Record<string, number> = { crouchWalk: Math.max(0, c), crouchBack: Math.max(0, -c), crouchLeft: Math.max(0, sn), crouchRight: Math.max(0, -sn) };
  // A direction the set lacks plays as the forward walk (the body turns to it unless aiming).
  for (const name of CROUCH_WALKS.slice(1)) {
    if (!have.has(name)) {
      raw.crouchWalk! += raw[name]!;
      raw[name] = 0;
    }
  }
  const sum = CROUCH_WALKS.reduce((n, k) => n + raw[k]!, 0) || 1;
  const out: Record<string, number> = {};
  for (const k of CROUCH_WALKS) out[k] = raw[k]! / sum;
  return out;
}

/** Plays idle and blended gaits on one avatar, driven by how fast it actually moves. */
/** The seated clips: at a wheel or bars (`drive`), or sat with the hands free (`sit`). */
export const SEAT_CLIPS = ['drive', 'sit'] as const;
export type SeatClip = (typeof SEAT_CLIPS)[number];
/** Easing into and out of the seated clip, s (the time constant). */
const SEAT_FADE = 0.08;
/** The Beach Club party's clips (CMU mocap: dances, cheering, a drink, talking; and the sit), from their own set fetched near the club; Club Lucero's dancers add the pole, sway and pose of the female club set. */
export const PARTY_CLIPS = ['twist', 'salsa', 'charleston', 'cheer', 'drink', 'chat', 'sit', 'pole', 'sway', 'pose'] as const;
export type PartyClip = (typeof PARTY_CLIPS)[number];
/** Crossfade between party clips, and into and out of them, s (the time constant). */
const PARTY_FADE = 0.25;
/**
 * The bank hold-up's clips (CMU mocap, from their own set fetched when a bank's people are drawn): hands up standing and
 * cowering with the hands over the head, each as the way in, a hold and the way out (getting back up), and the manager's
 * hand-over of the vault keycard.
 */
export const HOSTAGE_CLIPS = ['handsUpIn', 'handsUpHold', 'handsUpOut', 'cowerIn', 'cowerHold', 'cowerOut', 'handOver'] as const;
/**
 * The kneel (CMU 23_03, a kneel to comfort someone) is in hostage sets built since 2026-12-06. A set without it still
 * plays the rest, and a kneel then falls back to hands up standing.
 */
export const KNEEL_CLIPS = ['kneelIn', 'kneelHold', 'kneelOut'] as const;
/**
 * How a person at gunpoint holds themselves: arms raised where they stand, ducked down with the hands over the head, or
 * down on their knees with their hands raised before their face.
 */
export type Surrender = 'handsUp' | 'cower' | 'kneel';

/** Bones of the upper body (arms, neck and head) that a kneeling hostage takes from the cowering clips. */
const UPPER = /Clavicle|UpperArm|Forearm|Hand|Finger|Neck|Head/;

/**
 * The kneel's legs, hips and back with another clip's arms and head (the cower's: hands raised before the face, head
 * ducked). CMU has no surrender take; the kneel's own arms reach out to comfort someone, and the hands-up clip's (a reach
 * up to grab something) reach forward over a kneeling body.
 */
export function kneelWithArms(kneel: THREE.AnimationClip, hands: THREE.AnimationClip, name: string): THREE.AnimationClip {
  const upper = (t: THREE.KeyframeTrack): boolean => UPPER.test(t.name.split('.')[0]!);
  const tracks = [...kneel.tracks.filter((t) => !upper(t)), ...hands.tracks.filter(upper)].map((t) => t.clone());
  return new THREE.AnimationClip(name, Math.max(kneel.duration, hands.duration), tracks);
}
/** Seconds the hand-over blends in and out over. */
const HAND_OVER_FADE = 0.3;

/** Where a hold clip is `t` seconds in: it plays forwards then backwards, so a short span of mocap holds without a seam. */
export function pingPong(t: number, duration: number): number {
  if (duration <= 0) return 0;
  const m = ((t % (2 * duration)) + 2 * duration) % (2 * duration);
  return m < duration ? m : 2 * duration - m;
}

/** How fast the swim stroke plays at `pace` m/s: freely with the pace, but barely at all when a scooter tows the diver (no fin kicking). */
export const TOWED_STROKE = 0.1;
export const swimTimeScale = (pace: number, towed: boolean): number => (towed ? TOWED_STROKE : Math.max(0.6, Math.min(3.4, pace / SWIM_CLIP_SPEED)));

export class Locomotion {
  private mixer: THREE.AnimationMixer;
  private idle: THREE.AnimationAction;
  private gaits: THREE.AnimationAction[];
  /** Crouch-to-stand clips, when the clip set has them: a body getting up off the ground ends with these. */
  private rise: { idle: THREE.AnimationAction; out: THREE.AnimationAction } | null = null;
  /** Seconds into a get-up, or -1 when not getting up. */
  private rising = -1;
  private phase = 0;
  private estimator = new SpeedEstimator();
  /** Treading water and the swimming stroke, when the clip set has them. */
  private tread: THREE.AnimationAction | null = null;
  private swim: THREE.AnimationAction | null = null;
  /** 0 on land, 1 in the water: eases over a short crossfade. */
  private water = 0;
  private crouchClips: { in: THREE.AnimationAction; hold: THREE.AnimationAction; out: THREE.AnimationAction } | null = null;
  private crouchState: CrouchState = { phase: 'stand', t: 0 };
  /** Crouch (hostages, cover) when the clip set has the crouch clips; otherwise ignored. */
  crouch = false;
  /** A player's stance (stance.ts): 1 crouches (walking with the crouch walks once loaded), 2 lies prone and crawls. */
  stance = 0;
  private crouchWalks: Map<string, { action: THREE.AnimationAction; info: ClipInfo }> | null = null;
  private crawlClips: { moving: THREE.AnimationAction; idle: THREE.AnimationAction; groundSpeed: number } | null = null;
  private proneWeight = 0;
  private crouchedWeight = 0;
  /** How far down into a basketball guard's stance (0..GUARD_DEPTH). */
  private guardWeight = 0;
  private crouchPhase = 0;
  private pullClip: THREE.AnimationAction | null = null;
  private pull: PullState = { time: -1, weight: 0 };
  /** Carjack door pull: 0..1 progress while pulling a driver out, null otherwise. Ignored without the clip. */
  doorPull: number | null = null;
  /** How long a door pull lasts, s (the shared sim's JACK_TICKS). */
  pullSeconds = 1.5;
  /** On the high-dive: where in the climb or the jump, or null. Ignored without the clips. */
  dive: DivePose | null = null;
  private diveClips: { climb: THREE.AnimationAction; spring: THREE.AnimationAction; drop: THREE.AnimationAction } | null = null;
  private diveWeight = { climb: 0, spring: 0, drop: 0 };
  /** How much the ladder climb holds the body (0..1): the hands and feet go onto the rungs by this much. */
  get ladderWeight(): number {
    return this.diveClips ? this.diveWeight.climb : 0;
  }
  /** Seconds since take-off while in the air, else null. Ignored without the jump clips. */
  jump: number | null = null;
  /** Climbing or vaulting a ledge: how far through the move (0..1) and its LedgeKind, else null. Ignored without the clips. */
  ledge: { t: number; kind: number } | null = null;
  private ledgeClips: { enter: THREE.AnimationAction; exit: THREE.AnimationAction } | null = null;
  private ledgeWeight = 0;
  private ledgeMix = { enter: 1, exit: 0 };
  private jumpClips: { start: THREE.AnimationAction; air: THREE.AnimationAction; land: THREE.AnimationAction } | null = null;
  /** Seconds since the last landing while its clip plays, else null. */
  private landed: number | null = null;
  private wasJumping = false;
  /**
   * A one-shot over locomotion (a punch or a flinch): its action, seconds since it started, clip time (negative while
   * holding the start), its fades, and whether it plays from the waist up only.
   */
  private overlay: { action: THREE.AnimationAction; elapsed: number; time: number; fadeIn: number; fadeOut: number } | null = null;
  private overlays = new Map<string, THREE.AnimationAction>();
  private punchCount = 0;
  private hitCount = 0;
  /** Players punch from the waist up, so their legs keep walking; pedestrians plant their feet to fight. */
  upperBodyPunches = false;
  /** Basketball: set each frame while on the court with the ball (null otherwise). Ignored without the hoops clips. */
  hoop: HoopPose | null = null;
  private hoopClips: { dribble: THREE.AnimationAction; shot: THREE.AnimationAction; pass: THREE.AnimationAction | null; dunk: THREE.AnimationAction | null } | null = null;
  private dribbleWeight = 0;
  private shotWeight = 0;
  private passWeight = 0;
  private dunkWeight = 0;
  /** Seconds into the dribble loop (wraps at its length). */
  dribbleTime = 0;
  /** Volleyball: the move under way (a block, a dive, a spike's jump, a serve), or null. Ignored without the clips. */
  volley: VolleyPose | null = null;
  private volleyClips: Map<VolleyClip, { action: THREE.AnimationAction; weight: number }> | null = null;

  /** The basketball clips (dribble, shot), from their own set fetched near the court; a set without them is ignored. */
  addHoopsClips(clips: Map<string, THREE.AnimationClip>): void {
    if (this.hoopClips) return;
    const dribble = clips.get('dribble');
    const shot = clips.get('shot');
    if (!dribble || !shot) return;
    const play = (clip: THREE.AnimationClip): THREE.AnimationAction => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0; // timed by hand
      a.setEffectiveWeight(0);
      return a;
    };
    // The dribble and the pass ride over the legs (walk, jog or stand); the shot and the dunk are the whole body, jump and all.
    const pass = clips.get('pass');
    const dunk = clips.get('dunk');
    this.hoopClips = { dribble: play(upperBody(dribble)), shot: play(shot), pass: pass ? play(upperBody(pass)) : null, dunk: dunk ? play(dunk) : null };
  }

  /** The volleyball clips (block, dig, spike, serve), from their own set fetched near the court. */
  addVolleyClips(clips: Map<string, THREE.AnimationClip>): void {
    if (this.volleyClips) return;
    const found = new Map<VolleyClip, { action: THREE.AnimationAction; weight: number }>();
    for (const name of VOLLEY_CLIPS) {
      const clip = clips.get(name);
      if (!clip) continue;
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0; // timed by hand
      a.setEffectiveWeight(0);
      found.set(name, { action: a, weight: 0 });
    }
    if (found.size) this.volleyClips = found;
  }

  /** True once the volleyball clips are in. */
  get hasVolley(): boolean {
    return this.volleyClips !== null;
  }

  /** True once the basketball clips are in. */
  get hasHoops(): boolean {
    return this.hoopClips !== null;
  }

  /** The ledge clips (climbEnter, climbExit), from their own small set fetched with the jump clips; a set without them is ignored. */
  addLedgeClips(clips: Map<string, THREE.AnimationClip>): void {
    if (this.ledgeClips) return;
    const enter = clips.get('climbEnter');
    const exit = clips.get('climbExit');
    if (!enter || !exit) return;
    const start = (clip: THREE.AnimationClip): THREE.AnimationAction => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0; // timed by hand from the move's ticks
      a.setEffectiveWeight(0);
      return a;
    };
    this.ledgeClips = { enter: start(enter), exit: start(exit) };
  }

  /** The jump clips (jumpStart, jump, land), from their own small set fetched after the first download; a set without them is ignored. */
  addJumpClips(clips: Map<string, THREE.AnimationClip>): void {
    if (this.jumpClips) return;
    const start = clips.get('jumpStart');
    const air = clips.get('jump');
    const land = clips.get('land');
    if (!start || !air || !land) return;
    const play = (clip: THREE.AnimationClip): THREE.AnimationAction => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0; // timed by hand from the jump's ticks
      a.setEffectiveWeight(0);
      return a;
    };
    this.jumpClips = { start: play(start), air: play(air), land: play(land) };
  }

  /**
   * The seated clips (`drive`, `sit`), from their own small set fetched the first time anyone takes the controls of a
   * vehicle; a set without them is ignored. While `seated` names one, it owns the whole body.
   */
  addSeatClips(clips: Map<string, THREE.AnimationClip>): void {
    if (this.seatClips) return;
    const found = SEAT_CLIPS.map((n) => [n, clips.get(n)] as const).filter((e): e is readonly [SeatClip, THREE.AnimationClip] => !!e[1]);
    if (found.length === 0) return;
    this.seatClips = new Map(found.map(([n, clip]) => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.setEffectiveWeight(0);
      return [n, a];
    }));
  }

  /**
   * The stance clips (the crouch walks and the crawl), from their own small set fetched the first time anyone crouches
   * or goes prone; a set without them is ignored. Without them a crouch holds the crouch idle and prone isn't drawn.
   */
  addStanceClips(clips: Map<string, THREE.AnimationClip>, info: Record<string, ClipInfo>): void {
    const play = (clip: THREE.AnimationClip): THREE.AnimationAction => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0; // timed by hand
      a.setEffectiveWeight(0);
      return a;
    };
    if (!this.crouchWalks && clips.has('crouchWalk') && info.crouchWalk) {
      this.crouchWalks = new Map(CROUCH_WALKS.filter((n) => clips.has(n) && info[n]).map((n) => [n, { action: play(clips.get(n)!), info: info[n]! }]));
    }
    const crawl = clips.get('crawl');
    const crawlIdle = clips.get('crawlIdle');
    if (!this.crawlClips && crawl && crawlIdle) this.crawlClips = { moving: play(crawl), idle: play(groundIdleClip(crawlIdle, crawl)), groundSpeed: info.crawl?.groundSpeed || 0.25 };
  }

  /** True once the stance clips are in. */
  get hasStance(): boolean {
    return this.crawlClips !== null;
  }

  /** How far the body is into a crouch or onto the belly, 0..1 (the gun follows the shoulder while above 0). */
  get low(): number {
    return Math.max(this.crouchedWeight, this.proneWeight);
  }

  /** True once the seated clips are in. */
  get hasSeat(): boolean {
    return this.seatClips !== null;
  }

  /** At the controls of a vehicle: the seated clip to hold, or null on foot (or standing at a console, which is the idle). */
  seated: SeatClip | null = null;
  private seatClips: Map<SeatClip, THREE.AnimationAction> | null = null;
  private seatWeight = 0;

  /**
   * The party clips, from their own set fetched near the Beach Club; a set without them is ignored. While `party` names
   * one, it owns the body standing still (walking off fades it out). `partyOffset` (s) and `partyRate` keep a crowd out
   * of step with each other.
   */
  addPartyClips(clips: Map<string, THREE.AnimationClip>): void {
    if (this.partyClips) return;
    const found = PARTY_CLIPS.map((n) => [n, clips.get(n)] as const).filter((e): e is readonly [PartyClip, THREE.AnimationClip] => !!e[1]);
    if (!found.length) return;
    this.partyClips = new Map(found.map(([n, clip]) => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0; // timed by hand
      a.setEffectiveWeight(0);
      return [n, { action: a, weight: 0 }];
    }));
  }

  /** True once the party clips are in. */
  get hasParty(): boolean {
    return this.partyClips !== null;
  }

  /**
   * The hold-up clips (HOSTAGE_CLIPS), from their own set; a set without them is ignored. While `surrender` names a pose
   * the body takes it (the way in, the hold, and the way out once it is null again). `startHandOver()` plays the keycard
   * hand-over once.
   */
  addHostageClips(clips: Map<string, THREE.AnimationClip>): void {
    if (this.hostageClips) return;
    const found = HOSTAGE_CLIPS.map((n) => [n, clips.get(n)] as const).filter((e): e is readonly [(typeof HOSTAGE_CLIPS)[number], THREE.AnimationClip] => !!e[1]);
    if (found.length < HOSTAGE_CLIPS.length) return;
    const all: (readonly [string, THREE.AnimationClip])[] = [...found];
    if (KNEEL_CLIPS.every((n) => clips.has(n))) {
      for (const part of ['In', 'Hold', 'Out'] as const) all.push([`kneel${part}`, kneelWithArms(clips.get(`kneel${part}`)!, clips.get(`cower${part}`)!, `kneel${part}`)]);
    }
    this.hostageClips = new Map(all.map(([n, clip]) => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0; // timed by hand
      a.setEffectiveWeight(0);
      return [n, a];
    }));
  }

  /** True once the hold-up clips are in. */
  get hasHostage(): boolean {
    return this.hostageClips !== null;
  }

  /** The pose to hold (hands up, or cowering), or null to stand normally; changing to null plays the way out. */
  surrender: Surrender | null = null;
  private surrenderPose: Surrender = 'cower';
  private surrenderState: CrouchState = { phase: 'stand', t: 0 };
  private hostageClips: Map<string, THREE.AnimationAction> | null = null;
  /** Seconds into the keycard hand-over, or -1 when not handing over. */
  private handing = -1;

  /** Starts the keycard hand-over (once; it plays to its end). */
  startHandOver(): void {
    if (this.hostageClips && this.handing < 0) this.handing = 0;
  }

  /** How much the hold-up clips hold the body (0..1). */
  get hostageWeight(): number {
    return this.surrendered;
  }
  private surrendered = 0;

  party: PartyClip | null = null;
  partyOffset = 0;
  partyRate = 1;
  private partyClock = 0;
  private partyClips: Map<PartyClip, { action: THREE.AnimationAction; weight: number }> | null = null;

  /** How much of the body the party clips hold (0..1), e.g. for seating a body by its pelvis only once it sits. */
  get partyWeight(): number {
    let w = 0;
    if (this.partyClips) for (const c of this.partyClips.values()) w += c.weight;
    return Math.min(1, w);
  }

  /** How much the `sit` clip holds the body. */
  get sitWeight(): number {
    return this.partyClips?.get('sit')?.weight ?? 0;
  }

  /** The strafing clips (STRAFES), from their own small set fetched with the jump clips; a set without them is ignored. */
  addStrafeClips(clips: Map<string, THREE.AnimationClip>, info: Record<string, ClipInfo>): void {
    if (this.strafes || !STRAFES.every((s) => clips.has(s.name) && info[s.name])) return;
    this.strafes = new Map(STRAFES.map((s) => {
      const a = this.mixer.clipAction(clips.get(s.name)!);
      a.play();
      a.timeScale = 0; // timed by the strafe phase
      a.setEffectiveWeight(0);
      return [s.name, { action: a, info: info[s.name]! }];
    }));
  }

  private strafes: Map<string, { action: THREE.AnimationAction; info: ClipInfo }> | null = null;

  /** Current weight of each strafing clip (debug and tests); empty until the clips load. */
  get strafeWeights(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const [name, s] of this.strafes ?? []) out[name] = Math.round(s.action.getEffectiveWeight() * 1000) / 1000;
    return out;
  }
  private strafePhase = 0;
  /**
   * A player's facing (yaw) and velocity from the sim, which can point different ways while they aim; null for
   * bodies that always face where they go. With the strafing clips loaded, running sideways or backwards relative
   * to the facing plays those clips. (The sim's own velocity, not one measured from positions, so a player turning
   * without aiming, whose yaw follows the velocity exactly, never flashes a backpedal.)
   */
  travel: { yaw: number; vx: number; vz: number } | null = null;

  /** Smoothed horizontal speed, m/s. */
  get speed(): number {
    return this.estimator.speed;
  }

  private clipSet: Map<string, THREE.AnimationClip>;

  constructor(
    root: THREE.Object3D,
    clips: Map<string, THREE.AnimationClip>,
    private info: Record<(typeof GAITS)[number], ClipInfo>,
  ) {
    this.mixer = new THREE.AnimationMixer(root);
    const action = (name: string): THREE.AnimationAction => {
      const clip = clips.get(name);
      if (!clip) throw new Error(`animation clip ${name} is missing`);
      const a = this.mixer.clipAction(clip);
      a.play();
      return a;
    };
    this.idle = action('idle');
    this.clipSet = clips;
    this.gaits = GAITS.map((g) => {
      const a = action(g);
      a.timeScale = 0; // timed by the shared phase
      return a;
    });
    if (clips.has('swim') && clips.has('tread')) {
      this.tread = action('tread');
      this.swim = action('swim');
      this.tread.setEffectiveWeight(0);
      this.swim.setEffectiveWeight(0);
    }
    if (clips.has('crouchIdle') && clips.has('crouchOut')) {
      this.rise = { idle: action('crouchIdle'), out: action('crouchOut') };
      this.rise.idle.setEffectiveWeight(0);
      this.rise.out.setEffectiveWeight(0);
      this.rise.out.setLoop(THREE.LoopOnce, 1);
      this.rise.out.clampWhenFinished = true;
      // The crouch layer shares the get-up's crouchIdle and crouchOut actions (a mixer has one action per clip) and times them by hand.
      if (clips.has('crouchIn')) {
        const into = action('crouchIn');
        into.timeScale = 0;
        into.setEffectiveWeight(0);
        this.crouchClips = { in: into, hold: this.rise.idle, out: this.rise.out };
      }
    }
    this.addDiveClips(clips);
    if (clips.has('doorPull')) {
      this.pullClip = action('doorPull');
      this.pullClip.timeScale = 0; // timed by hand from the carjack's progress
      this.pullClip.setEffectiveWeight(0);
    }
  }

  /**
   * The high-dive's clips (climb, jumpStart, jump). They come in their own small set, loaded only once someone is
   * near the tower, so they can arrive after the avatar is built; a set without them is ignored.
   */
  addDiveClips(clips: Map<string, THREE.AnimationClip>): void {
    if (this.diveClips) return;
    const climb = clips.get('climb');
    const spring = clips.get('jumpStart');
    const drop = clips.get('jump');
    if (!climb || !spring || !drop) return;
    const start = (clip: THREE.AnimationClip): THREE.AnimationAction => {
      const a = this.mixer.clipAction(clip);
      a.play();
      a.timeScale = 0; // timed by hand from the dive's ticks
      a.setEffectiveWeight(0);
      return a;
    };
    this.diveClips = { climb: start(climb), spring: start(spring), drop: start(drop) };
  }

  /**
   * Throws a punch that lands `lead` seconds from now (the server's wind-up), alternating jab and cross. Ignored
   * without the punch clips. A punch thrown while one is in the air replaces it.
   */
  punch(lead: number): void {
    if (!PUNCH_CLIPS.every((c) => this.clipSet.has(c.name))) return;
    const c = PUNCH_CLIPS[this.punchCount++ % PUNCH_CLIPS.length]!;
    this.play(c.name, this.upperBodyPunches, c.contact - lead, PUNCH_FADE_IN, PUNCH_FADE_OUT);
  }

  /** The kick clip, from its own set (fetched the first time a dog is drawn); a set without one is ignored. */
  addKickClips(clips: Map<string, THREE.AnimationClip>): void {
    const kick = clips.get('kick');
    if (kick) this.extraClips.set('kick', kick);
  }
  private extraClips = new Map<string, THREE.AnimationClip>();

  /** True once the kick clip is in. */
  get hasKick(): boolean {
    return this.extraClips.has('kick');
  }

  /**
   * Kicks (a dog in front, bare-handed): the whole body, landing `lead` seconds from now (the server's wind-up). Falls
   * back to a punch without the kick clip.
   */
  kick(lead: number): void {
    if (!this.extraClips.has('kick')) return this.punch(lead);
    this.play('kick', false, Math.max(KICK_START, KICK_CONTACT - lead), KICK_FADE_IN, KICK_FADE_OUT);
  }

  /** Takes a blow: a short flinch from the waist up, so someone hit while running keeps running. Cuts off a punch. */
  flinch(): void {
    const names = HIT_CLIPS.filter((n) => this.clipSet.has(n));
    if (names.length === 0) return;
    this.play(names[this.hitCount++ % names.length]!, true, 0, HIT_FADE_IN, HIT_FADE_OUT);
  }

  private play(name: string, upper: boolean, time: number, fadeIn: number, fadeOut: number): void {
    const key = upper ? `${name}:upper` : name;
    let action = this.overlays.get(key);
    if (!action) {
      const clip = this.clipSet.get(name) ?? this.extraClips.get(name)!;
      action = this.mixer.clipAction(upper ? upperBody(clip) : clip);
      action.timeScale = 0; // timed by hand (a punch lands on the server's tick)
      action.play();
      this.overlays.set(key, action);
    }
    for (const a of this.overlays.values()) a.setEffectiveWeight(0);
    this.overlay = { action, elapsed: 0, time, fadeIn, fadeOut };
    this.overlayUpper = upper;
  }

  private overlayUpper = false;

  /**
   * Starts getting up off the ground: the crouch, then the stand-up clip, then back to walking.
   * Returns how long the ragdoll should blend into the clips and how long the whole get-up lasts,
   * or null when this clip set has no crouch clips (the ragdoll then blends straight into idle).
   */
  getUp(): { blend: number; total: number } | null {
    if (!this.rise) return null;
    this.rising = 0;
    this.crouchState = { phase: 'stand', t: 0 };
    this.crouchClips?.in.setEffectiveWeight(0);
    this.rise.out.reset().play();
    this.rise.out.paused = true;
    return { blend: GETUP_INTO_CROUCH, total: GETUP_INTO_CROUCH + this.rise.out.getClip().duration };
  }

  /** True when the clip set can swim. */
  get canSwim(): boolean {
    return this.swim !== null;
  }

  /**
   * Call once per frame with the avatar's current world position, and whether it is swimming. `still` holds the idle
   * clip however fast it moves (a rider: the ride carries them, and their pose is set over the idle).
   */
  update(dt: number, position: THREE.Vector3, swimming = false, still = false, climb = 0, towed = false): void {
    if (dt <= 0) return;
    this.estimator.update(dt, position.x, position.z);
    const target = swimming && this.swim ? 1 : 0;
    this.water += (target - this.water) * (1 - Math.exp(-dt / SWIM_FADE));
    if (Math.abs(target - this.water) < 0.01) this.water = target;
    const land = 1 - this.water;

    // Prone: the crawl owns the body, eased in and out as the body gets down onto the belly and back up.
    const proneTarget = this.stance === 2 && this.crawlClips && this.rising < 0 ? 1 : 0;
    this.proneWeight += (proneTarget - this.proneWeight) * (1 - Math.exp(-dt / PRONE_FADE));
    if (Math.abs(proneTarget - this.proneWeight) < 0.01) this.proneWeight = proneTarget;
    const prone = this.proneWeight;
    if (this.crawlClips) {
      const moving = Math.min(1, this.speed / LOW_MOVING);
      const k = this.crawlClips;
      k.moving.setEffectiveWeight(prone * moving);
      k.idle.setEffectiveWeight(prone * (1 - moving));
      k.moving.time = (k.moving.time + dt * Math.max(LOW_RATE[0], Math.min(LOW_RATE[1], this.speed / k.groundSpeed))) % k.moving.getClip().duration;
      k.idle.time = (k.idle.time + dt) % k.idle.getClip().duration;
    }

    let crouched = 0;
    const c = this.crouchClips;
    // A get-up owns the shared crouch actions while it runs.
    if (c && this.rising < 0) {
      const inD = c.in.getClip().duration;
      const outD = c.out.getClip().duration;
      this.crouchState = crouchStep(this.crouchState, this.crouch || this.stance === 1, dt, inD, outD);
      const { phase, t } = this.crouchState;
      crouched = crouchWeight(this.crouchState, outD) * (1 - prone);
      // Moving in a crouch: the crouch walks take over from the crouch idle, by direction, at the pace of the travel.
      let walking = 0;
      if (this.crouchWalks && phase === 'hold') {
        walking = Math.min(1, this.speed / LOW_MOVING);
        const way = this.travel;
        const relative = way && Math.hypot(way.vx, way.vz) > STILL ? Math.atan2(-way.vx, -way.vz) - way.yaw : 0;
        const dirs = crouchWalkBlend(relative, new Set(this.crouchWalks.keys()));
        let ground = 0;
        let duration = 0;
        for (const [name, w] of this.crouchWalks) {
          ground += (dirs[name] ?? 0) * w.info.groundSpeed;
          duration += (dirs[name] ?? 0) * w.info.duration;
        }
        const rate = ground > 0.05 ? Math.max(LOW_RATE[0], Math.min(LOW_RATE[1], this.speed / ground)) : 1;
        this.crouchPhase = (this.crouchPhase + (dt * rate) / Math.max(0.1, duration)) % 1;
        for (const [name, w] of this.crouchWalks) {
          w.action.setEffectiveWeight(crouched * walking * (dirs[name] ?? 0));
          w.action.time = this.crouchPhase * w.action.getClip().duration;
        }
      } else if (this.crouchWalks) for (const w of this.crouchWalks.values()) w.action.setEffectiveWeight(0);
      c.in.setEffectiveWeight(phase === 'in' ? crouched : 0);
      c.hold.setEffectiveWeight(phase === 'hold' ? crouched * (1 - walking) : 0);
      c.out.setEffectiveWeight(phase === 'out' ? crouched : 0);
      if (phase === 'in') c.in.time = t;
      if (phase === 'hold') c.hold.time = t % c.hold.getClip().duration;
      if (phase === 'out') {
        c.out.paused = false;
        c.out.time = t;
      }
    }

    this.crouchedWeight = crouched;
    // Basketball defence: down in a guard's stance, the crouch idle part way over the legs (walking or not), unless a
    // real crouch or a get-up has the crouch clips.
    const guardTarget = this.hoop?.guard && c && this.rising < 0 && crouched < 0.01 && prone < 0.01 ? GUARD_DEPTH : 0;
    this.guardWeight += (guardTarget - this.guardWeight) * (1 - Math.exp(-dt / GUARD_FADE));
    if (this.guardWeight < 0.01 && !guardTarget) this.guardWeight = 0;
    if (c && this.guardWeight > 0 && crouched < 0.01) {
      c.hold.time = (c.hold.time + dt) % c.hold.getClip().duration;
      c.hold.setEffectiveWeight(this.guardWeight);
      crouched = this.guardWeight;
    }
    // From here on, what a crouch covers a prone body covers too.
    crouched = Math.min(1, crouched + prone);

    let pulling = 0;
    if (this.pullClip) {
      this.pull = pullStep(this.pull, this.rising < 0 ? this.doorPull : null, dt, this.pullSeconds);
      pulling = this.pull.weight * (1 - crouched);
      this.pullClip.setEffectiveWeight(pulling);
      if (this.pull.time >= 0) this.pullClip.time = this.pull.time;
    }

    const blend = gaitBlend(still ? 0 : this.speed, this.info);
    this.phase = (this.phase + dt / blend.cycle) % 1;
    // Getting up: hold the crouch while the ragdoll blends into it, play the stand-up, and fade back to the gaits over its last moment.
    let gait = 1;
    if (this.rise && this.rising >= 0) {
      this.rising += dt;
      const out = this.rise.out;
      const length = out.getClip().duration;
      const into = this.rising < GETUP_INTO_CROUCH;
      out.paused = into;
      if (!into) out.time = Math.min(length, this.rising - GETUP_INTO_CROUCH);
      const left = GETUP_INTO_CROUCH + length - this.rising;
      gait = left < GETUP_HANDBACK ? 1 - Math.max(0, left) / GETUP_HANDBACK : 0;
      this.rise.idle.setEffectiveWeight(into ? 1 : 0);
      out.setEffectiveWeight(into ? 0 : 1 - gait);
      if (left <= 0) {
        this.rising = -1;
        out.setEffectiveWeight(0);
        gait = 1;
      }
    }
    // A punch or flinch: full-body ones take their share from the layers below; upper-body ones ride over them.
    let punched = 0;
    if (this.overlay && this.rising < 0) {
      const o = this.overlay;
      o.elapsed += dt;
      o.time += dt;
      const duration = o.action.getClip().duration;
      const w = punchWeight(o.elapsed, Math.max(0, o.time), duration, o.fadeIn, o.fadeOut) * (1 - crouched);
      if (this.overlayUpper) o.action.setEffectiveWeight(upperWeight(w));
      else {
        punched = w;
        o.action.setEffectiveWeight(w);
      }
      o.action.time = Math.min(duration, Math.max(0, o.time));
      if (o.time >= duration) {
        o.action.setEffectiveWeight(0);
        this.overlay = null;
      }
    } else if (this.overlay) {
      // A get-up owns the body: drop whatever was in the air.
      this.overlay.action.setEffectiveWeight(0);
      this.overlay = null;
    }
    // The high-dive: the climb and the jump own the body; the walk out and the wait on the board are ordinary walking and idle.
    let diving = 0;
    if (this.diveClips) {
      const target = diveWeights(this.dive);
      const k = 1 - Math.exp(-dt / (DIVE_FADE / 3));
      const c = this.diveClips;
      for (const key of ['climb', 'spring', 'drop'] as const) {
        this.diveWeight[key] += (target[key] - this.diveWeight[key]) * k;
        if (Math.abs(target[key] - this.diveWeight[key]) < 0.01) this.diveWeight[key] = target[key];
        c[key].setEffectiveWeight(this.diveWeight[key]);
      }
      diving = Math.min(1, this.diveWeight.climb + this.diveWeight.spring + this.diveWeight.drop);
      const d = this.dive;
      if (d) {
        const climb = c.climb.getClip().duration;
        // One clip cycle per four rungs, locked to the climber's height (ladder-pose.ts puts the hands and feet on them).
        if (d.phase === 0) c.climb.time = ladderClipPhase(d.height) * climb;
        if (d.phase === 3) {
          const spring = c.spring.getClip().duration;
          // The clip's crouch and push fill the spring; its own landing half never shows.
          c.spring.time = Math.min(spring * 0.55, (d.seconds / Math.max(0.1, d.spring)) * spring * 0.5);
          const drop = c.drop.getClip().duration;
          c.drop.time = Math.max(0, d.seconds - d.spring) % drop;
        }
      }
    }
    // A ledge: the grab and the pull up own the body, timed to the move; it eases back to the legs (or the fall) after.
    let ledging = 0;
    if (this.ledgeClips) {
      const target = this.ledge ? 1 : 0;
      this.ledgeWeight += (target - this.ledgeWeight) * (1 - Math.exp(-dt / LEDGE_FADE));
      if (Math.abs(target - this.ledgeWeight) < 0.01) this.ledgeWeight = target;
      ledging = this.ledgeWeight;
      const c = this.ledgeClips;
      if (this.ledge) {
        const w = ledgeWeights(this.ledge.t, this.ledge.kind);
        c.enter.time = w.enterAt * c.enter.getClip().duration;
        c.exit.time = w.exitAt * c.exit.getClip().duration;
        this.ledgeMix = w;
      }
      c.enter.setEffectiveWeight(ledging * this.ledgeMix.enter);
      c.exit.setEffectiveWeight(ledging * this.ledgeMix.exit);
    }
    // A jump: the push off, the air, and the first moments of the landing over whatever the legs were doing.
    let jumping = 0;
    if (this.jump !== null) this.landed = null;
    else if (this.wasJumping) this.landed = 0;
    else if (this.landed !== null) this.landed = this.landed + dt < JUMP_LANDING ? this.landed + dt : null;
    this.wasJumping = this.jump !== null;
    if (this.jumpClips) {
      const w = jumpWeights(this.jump, this.landed);
      const c = this.jumpClips;
      c.start.setEffectiveWeight(w.start * (1 - ledging));
      c.air.setEffectiveWeight(w.air * (1 - ledging));
      c.land.setEffectiveWeight(w.land * (1 - ledging));
      jumping = Math.min(1, w.start + w.air + w.land) * (1 - ledging);
      if (this.jump !== null) {
        const start = c.start.getClip().duration;
        c.start.time = start * (JUMP_START_FROM + (JUMP_START_TO - JUMP_START_FROM) * Math.min(1, this.jump / JUMP_TAKEOFF));
        c.air.time = Math.max(0, this.jump - JUMP_TAKEOFF) % c.air.getClip().duration;
      }
      if (this.landed !== null) c.land.time = Math.min(c.land.getClip().duration, this.landed);
    }
    // Basketball: the dribble from the waist up, the shot over everything.
    let shooting = 0;
    if (this.hoopClips) {
      const h = this.hoop;
      const ease = 1 - Math.exp(-dt / (HOOPS.fade / 3));
      this.dribbleWeight += ((h?.dribble ? 1 : 0) - this.dribbleWeight) * ease;
      this.shotWeight += ((h?.shot !== null && h?.shot !== undefined ? 1 : 0) - this.shotWeight) * ease;
      if (this.dribbleWeight < 0.01 && !h?.dribble) this.dribbleWeight = 0;
      if (this.shotWeight < 0.01) this.shotWeight = 0;
      const d = this.hoopClips.dribble;
      this.dribbleTime = (this.dribbleTime + dt) % d.getClip().duration;
      d.time = this.dribbleTime;
      // A one-shot clip at the pose's time, handing back over its last moments.
      const drive = (action: THREE.AnimationAction | null, time: number | null | undefined, end: number, weight: number): number => {
        if (!action) return 0;
        if (time !== null && time !== undefined) action.time = Math.min(action.getClip().duration, Math.max(0, time));
        const tail = time !== null && time !== undefined ? Math.min(1, (end - time) / 0.25) : 1;
        const w = weight * Math.max(0, tail);
        action.setEffectiveWeight(w);
        return w;
      };
      const c = this.hoopClips;
      this.passWeight += ((h?.pass != null && c.pass ? 1 : 0) - this.passWeight) * ease;
      this.dunkWeight += ((h?.dunk != null && c.dunk ? 1 : 0) - this.dunkWeight) * ease;
      if (this.passWeight < 0.01) this.passWeight = 0;
      if (this.dunkWeight < 0.01) this.dunkWeight = 0;
      // The landing hands back to the legs over the last moments of the clip.
      const dunking = drive(c.dunk, h?.dunk, HOOPS.dunkEnd, this.dunkWeight * (1 - crouched));
      shooting = Math.min(1, dunking + drive(c.shot, h?.shot, HOOPS.end, this.shotWeight * (1 - crouched) * (1 - dunking)));
      const passing = c.pass ? this.passWeight * (1 - shooting) : 0;
      if (c.pass) {
        if (h?.pass != null) c.pass.time = Math.min(c.pass.getClip().duration, Math.max(0, h.pass));
        const tail = h?.pass != null ? Math.min(1, (HOOPS.passEnd - h.pass) / 0.2) : 1;
        c.pass.setEffectiveWeight(upperWeight(passing * Math.max(0, tail)));
      }
      d.setEffectiveWeight(upperWeight(this.dribbleWeight * (1 - shooting) * (1 - passing)));
    }
    // Volleyball: a move owns the whole body at its time, coming in quickly and handing back over its last moments.
    if (this.volleyClips) {
      const v = this.volley;
      const ease = 1 - Math.exp(-dt / 0.03);
      let moving = 0;
      for (const [name, c] of this.volleyClips) {
        const on = v?.clip === name;
        c.weight += ((on ? 1 : 0) - c.weight) * ease;
        if (c.weight < 0.01 && !on) c.weight = 0;
        const end = c.action.getClip().duration;
        if (on) c.action.time = Math.min(end, Math.max(0, v.time));
        const tail = on ? (v.weight ?? Math.max(0, Math.min(1, (end - v.time) / 0.3))) : 1;
        const w = c.weight * tail * (1 - crouched) * (1 - shooting);
        c.action.setEffectiveWeight(w);
        moving += w;
      }
      shooting = Math.min(1, shooting + moving);
    }
    // In a vehicle: the seated clip owns the body, eased in and out over a moment as the body sits and stands.
    let sitting = 0;
    if (this.seatClips) {
      const target = this.seated && this.seatClips.has(this.seated) ? 1 : 0;
      this.seatWeight += (target - this.seatWeight) * (1 - Math.exp(-dt / SEAT_FADE));
      if (Math.abs(target - this.seatWeight) < 0.01) this.seatWeight = target;
      sitting = this.seatWeight;
      for (const [name, a] of this.seatClips) a.setEffectiveWeight(name === this.seated || (target === 0 && a.getEffectiveWeight() > 0) ? sitting : 0);
    }
    // At gunpoint: the way in, the hold (played forwards then back) and the way out of the chosen pose, and the keycard
    // hand-over over the top of any of them.
    let surrendering = 0;
    const hc = this.hostageClips;
    if (hc) {
      if (this.surrender) this.surrenderPose = this.surrender === 'kneel' && !hc.has('kneelIn') ? 'handsUp' : this.surrender;
      const pose = this.surrenderPose;
      const into = hc.get(`${pose}In`)!;
      const hold = hc.get(`${pose}Hold`)!;
      const out = hc.get(`${pose}Out`)!;
      const outD = out.getClip().duration;
      this.surrenderState = crouchStep(this.surrenderState, this.surrender !== null, dt, into.getClip().duration, outD);
      const { phase, t } = this.surrenderState;
      surrendering = crouchWeight(this.surrenderState, outD) * (1 - prone);
      for (const [name, a] of hc) {
        if (name === 'handOver') continue;
        const mine = name.startsWith(pose) ? name.slice(pose.length) : '';
        const weight = (mine === 'In' && phase === 'in') || (mine === 'Hold' && phase === 'hold') || (mine === 'Out' && phase === 'out') ? surrendering : 0;
        a.setEffectiveWeight(weight);
      }
      into.time = Math.min(t, into.getClip().duration);
      hold.time = pingPong(t, hold.getClip().duration);
      out.time = Math.min(t, outD);
      const give = hc.get('handOver')!;
      const giveD = give.getClip().duration;
      let giving = 0;
      if (this.handing >= 0) {
        this.handing += dt;
        if (this.handing >= giveD) this.handing = -1;
        else giving = Math.min(1, this.handing / HAND_OVER_FADE, (giveD - this.handing) / HAND_OVER_FADE);
        give.time = Math.max(0, this.handing);
      }
      give.setEffectiveWeight(giving);
      // The hand-over takes the body over from the pose it is held in; either one covers locomotion.
      for (const [name, a] of hc) if (name !== 'handOver') a.setEffectiveWeight(a.getEffectiveWeight() * (1 - giving));
      surrendering = Math.min(1, surrendering * (1 - giving) + giving);
    }
    this.surrendered = surrendering;
    // At the party: the clip owns the body while they stand there, eased between clips and out as they walk off.
    let partying = 0;
    if (this.partyClips) {
      this.partyClock += dt * this.partyRate;
      const still = Math.max(0, 1 - this.speed / 0.6) * land * (1 - crouched) * (1 - sitting) * (1 - ledging) * (1 - surrendering);
      const k = 1 - Math.exp(-dt / PARTY_FADE);
      for (const [name, c] of this.partyClips) {
        const target = name === this.party ? still : 0;
        c.weight += (target - c.weight) * k;
        if (Math.abs(target - c.weight) < 0.01) c.weight = target;
        c.action.setEffectiveWeight(c.weight);
        const length = c.action.getClip().duration;
        c.action.time = (((this.partyClock + this.partyOffset) % length) + length) % length;
        partying += c.weight;
      }
      partying = Math.min(1, partying);
    }
    const stand = (1 - crouched) * (1 - pulling) * (1 - punched) * (1 - diving) * (1 - jumping) * (1 - shooting) * (1 - sitting) * (1 - ledging) * (1 - partying) * (1 - surrendering);
    // Running one way while facing another (aiming): share the moving weight out between the forward gaits and the strafes.
    let forward = 1;
    if (this.strafes) {
      const t = this.travel;
      const moving = t !== null && Math.hypot(t.vx, t.vz) > STILL && this.speed > STILL && !still;
      const dirs = moving ? strafeBlend(Math.atan2(-t.vx, -t.vz) - t.yaw) : { forward: 1, clips: {} as Record<string, number> };
      forward = dirs.forward;
      let ground = 0;
      let duration = 0;
      for (const [name, s] of this.strafes) {
        const w = dirs.clips[name] ?? 0;
        ground += w * s.info.groundSpeed;
        duration += w * s.info.duration;
      }
      const share = 1 - forward;
      if (share > 0) {
        const rate = Math.min(STRAFE_RATE[1], Math.max(STRAFE_RATE[0], this.speed / (ground / share)));
        this.strafePhase = (this.strafePhase + (dt * rate) / (duration / share)) % 1;
      }
      for (const [name, s] of this.strafes) {
        s.action.setEffectiveWeight((dirs.clips[name] ?? 0) * (1 - blend.idle) * gait * land * stand);
        s.action.time = this.strafePhase * s.action.getClip().duration;
      }
    }
    this.idle.setEffectiveWeight(blend.idle * gait * land * stand);
    this.gaits.forEach((a, i) => {
      a.setEffectiveWeight(blend.gaits[i]! * forward * gait * land * stand);
      a.time = this.phase * a.getClip().duration;
    });
    if (this.swim && this.tread) {
      // Treading water at rest, the stroke once moving; the stroke's rate follows the pace.
      // Diving or rising on the keys is swimming too: `climb` (m/s, either way) counts toward the pace, so the stroke (which the body is tipped over) shows rather than the upright tread.
      const pace = Math.hypot(this.speed, climb);
      const stroke = Math.min(1, pace / 0.6);
      this.tread.setEffectiveWeight(this.water * (1 - stroke) * (1 - sitting));
      this.swim.setEffectiveWeight(this.water * stroke * (1 - sitting));
      // Towed by the scooter the body only drifts: the stroke is slowed to almost nothing (the legs are posed straight over it).
      this.swim.timeScale = swimTimeScale(pace, towed);
    }
    if (this.stale) {
      forgetWritten(this.mixer);
      this.stale = false;
    }
    this.mixer.update(this.rise && this.rising >= 0 ? 0 : dt);
  }

  /** Set when something other than the clips posed the bones (a ragdoll, a get-up blend): the next update writes every bone. */
  private stale = false;

  /**
   * Something else posed the bones since the last update (the body lay as a ragdoll, or a get-up blend wrote over the
   * clips): make the next update write every bone again. The mixer only writes a bone whose value changed since it last
   * wrote it, so a still idle would otherwise leave the body in whatever pose it was left in (#939: respawned lying flat
   * in the air in the death pose until the player moved).
   */
  resync(): void {
    this.stale = true;
  }

  /**
   * Stands idle in `clip` rather than the clip set's own idle, `start` seconds into it: a crowd standing about, each
   * with their own idle and out of step with each other.
   */
  useIdle(clip: THREE.AnimationClip, start = 0): void {
    const next = this.mixer.clipAction(clip);
    if (next === this.idle) return;
    next.play();
    next.time = ((start % clip.duration) + clip.duration) % clip.duration;
    next.setEffectiveWeight(this.idle.getEffectiveWeight());
    this.idle.stop();
    this.idle = next;
  }

  /** Starts the idle `start` seconds in, so people who arrive together don't fidget in step. */
  offsetIdle(start: number): void {
    const d = this.idle.getClip().duration;
    this.idle.time = ((start % d) + d) % d;
  }

  /** Forget the last position, e.g. after the avatar was hidden in a car. */
  reset(): void {
    this.estimator.reset();
    this.stale = true;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}

/**
 * Makes an AnimationMixer write every bone on its next update. Each PropertyMixer keeps what it accumulated on the last
 * two frames (buffer layout [incoming | accu0 | accu1 | orig | ...]) and writes the bone only when the two differ. NaN
 * in last frame's accumulator never matches, so every binding is written once; next frame's (the one the update
 * accumulates into) is left alone, since a binding no clip weighs mixes the rest pose into what it holds.
 */
export function forgetWritten(mixer: THREE.AnimationMixer): void {
  const m = mixer as unknown as { _accuIndex?: number; _bindings?: { buffer: Float64Array | number[]; valueSize: number }[] };
  const last = m._accuIndex ?? 0;
  for (const b of m._bindings ?? []) {
    const n = b.valueSize;
    const from = n + last * n;
    for (let i = from; i < from + n; i++) b.buffer[i] = NaN;
  }
}
