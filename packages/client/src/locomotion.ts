import * as THREE from 'three/webgpu';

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

/** Seconds a ragdoll blends into the crouch before the stand-up plays, and the hand-back to walking at its end. */
export const GETUP_INTO_CROUCH = 0.4;
const GETUP_HANDBACK = 0.25;

/** Plays idle and blended gaits on one avatar, driven by how fast it actually moves. */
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

  /** Smoothed horizontal speed, m/s. */
  get speed(): number {
    return this.estimator.speed;
  }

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
    }
  }

  /**
   * Starts getting up off the ground: the crouch, then the stand-up clip, then back to walking.
   * Returns how long the ragdoll should blend into the clips and how long the whole get-up lasts,
   * or null when this clip set has no crouch clips (the ragdoll then blends straight into idle).
   */
  getUp(): { blend: number; total: number } | null {
    if (!this.rise) return null;
    this.rising = 0;
    this.rise.out.reset().play();
    this.rise.out.paused = true;
    return { blend: GETUP_INTO_CROUCH, total: GETUP_INTO_CROUCH + this.rise.out.getClip().duration };
  }

  /** True when the clip set can swim. */
  get canSwim(): boolean {
    return this.swim !== null;
  }

  /** Call once per frame with the avatar's current world position, and whether it is swimming. */
  update(dt: number, position: THREE.Vector3, swimming = false): void {
    if (dt <= 0) return;
    this.estimator.update(dt, position.x, position.z);
    const target = swimming && this.swim ? 1 : 0;
    this.water += (target - this.water) * (1 - Math.exp(-dt / SWIM_FADE));
    if (Math.abs(target - this.water) < 0.01) this.water = target;
    const land = 1 - this.water;

    const blend = gaitBlend(this.speed, this.info);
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
    this.idle.setEffectiveWeight(blend.idle * gait * land);
    this.gaits.forEach((a, i) => {
      a.setEffectiveWeight(blend.gaits[i]! * gait * land);
      a.time = this.phase * a.getClip().duration;
    });
    if (this.swim && this.tread) {
      // Treading water at rest, the stroke once moving; the stroke's rate follows the pace.
      const stroke = Math.min(1, this.speed / 0.6);
      this.tread.setEffectiveWeight(this.water * (1 - stroke));
      this.swim.setEffectiveWeight(this.water * stroke);
      this.swim.timeScale = Math.max(0.6, Math.min(1.8, this.speed / SWIM_CLIP_SPEED));
    }
    this.mixer.update(this.rise && this.rising >= 0 ? 0 : dt);
  }

  /** Forget the last position, e.g. after the avatar was hidden in a car. */
  reset(): void {
    this.estimator.reset();
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
