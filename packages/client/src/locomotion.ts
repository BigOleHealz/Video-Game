import * as THREE from 'three/webgpu';

/** Per-clip data baked by tools/assets: duration and how fast the stance foot moves over the ground. */
export interface ClipInfo {
  duration: number;
  groundSpeed: number;
}

/** Gait clips, slowest first. Walk, jog and sprint share one phase so blending them keeps the feet in step. */
export const GAITS = ['walk', 'jog', 'sprint'] as const;
const STILL = 0.05;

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

/** Plays idle and blended gaits on one avatar, driven by how fast it actually moves. */
export class Locomotion {
  private mixer: THREE.AnimationMixer;
  private idle: THREE.AnimationAction;
  private gaits: THREE.AnimationAction[];
  private phase = 0;
  private last: THREE.Vector3 | null = null;
  /** Smoothed horizontal speed, m/s. */
  speed = 0;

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
  }

  /** Call once per frame with the avatar's current world position. */
  update(dt: number, position: THREE.Vector3): void {
    if (dt <= 0) return;
    let raw = 0;
    if (this.last) {
      const dx = position.x - this.last.x;
      const dz = position.z - this.last.z;
      raw = Math.hypot(dx, dz) / dt;
      if (raw > 12) raw = this.speed; // teleport or getting out of a car
    }
    this.last = (this.last ?? new THREE.Vector3()).copy(position);
    this.speed += (raw - this.speed) * (1 - Math.exp(-dt / 0.12));

    const blend = gaitBlend(this.speed, this.info);
    this.phase = (this.phase + dt / blend.cycle) % 1;
    this.idle.setEffectiveWeight(blend.idle);
    this.gaits.forEach((a, i) => {
      a.setEffectiveWeight(blend.gaits[i]!);
      a.time = this.phase * a.getClip().duration;
    });
    this.mixer.update(dt);
  }

  /** Forget the last position, e.g. after the avatar was hidden in a car. */
  reset(): void {
    this.last = null;
    this.speed = 0;
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.mixer.uncacheRoot(this.mixer.getRoot());
  }
}
