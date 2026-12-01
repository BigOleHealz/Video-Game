import * as THREE from 'three/webgpu';
import { isLocked, lockProgress, LOCK_RANGE, RocketKind, updateLock, type Lock, type LockTarget, type Rocket } from '@game/shared';

const CSS = `
.lock-box{position:absolute;left:0;top:0;pointer-events:none;display:none;border:2px solid #ffc04a;box-sizing:border-box;transform:translate(-50%,-50%);font:600 11px system-ui,sans-serif;letter-spacing:.12em;color:#ffc04a;text-shadow:0 1px 2px #000a}
.lock-box span{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:4px;white-space:nowrap}
.lock-box.locked{border-color:#ff3b30;color:#ff3b30}
.lock-warn{position:absolute;left:50%;top:22%;transform:translateX(-50%);pointer-events:none;display:none;font:700 18px system-ui,sans-serif;letter-spacing:.2em;color:#ff3b30;text-shadow:0 1px 3px #000c;animation:lock-blink .5s steps(2) infinite}
@keyframes lock-blink{50%{opacity:.25}}
`;

/** The seeker's state for the HUD and the tone: 0 searching, 1 acquiring, 2 locked. */
export type LockState = 0 | 1 | 2;

/** A missile in the air is coming for `me` if it points at it within this (rad), inside this range (m). */
const WARN_CONE = 0.12;
const WARN_RANGE = 1500;

/**
 * Whether a missile in flight is heading for a point (us, or the vehicle we're in): one of the jets' missiles,
 * closing, pointed within WARN_CONE of it and inside WARN_RANGE. Pure, for tests.
 */
export function missileIncoming(r: Pick<Rocket, 'kind' | 'dx' | 'dy' | 'dz'>, at: { x: number; y: number; z: number }, me: { x: number; y: number; z: number }): boolean {
  if (r.kind !== RocketKind.Missile) return false;
  const x = me.x - at.x;
  const y = me.y - at.y;
  const z = me.z - at.z;
  const d = Math.hypot(x, y, z);
  if (d > WARN_RANGE || d < 1) return false;
  return (x * r.dx + y * r.dy + z * r.dz) / d > Math.cos(WARN_CONE);
}

/**
 * The F-35 pilot's missile seeker on screen: a box over what the aim is on that closes in as the lock builds and
 * turns red when it's made (the server runs the same lock, homing.ts), and a MISSILE warning for anyone a missile
 * is coming at. Belongs to the world session: dispose() takes it off the page.
 */
export class LockHud {
  private style = document.createElement('style');
  private box = document.createElement('div');
  private label = document.createElement('span');
  private warn = document.createElement('div');
  private lock: Lock | null = null;
  private v = new THREE.Vector3();
  state: LockState = 0;
  /** A missile is coming at us. */
  incoming = false;

  constructor() {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.box.className = 'lock-box';
    this.box.appendChild(this.label);
    this.warn.className = 'lock-warn';
    this.warn.textContent = 'MISSILE';
    document.body.append(this.box, this.warn);
  }

  /** The target the seeker is on, if any (tests). */
  get target(): number | null {
    return this.lock?.target ?? null;
  }

  /**
   * Once a frame. `seeker` is the jet's seeker frame when we fly one that carries missiles (null otherwise), with the
   * targets in view and the server tick; `threat` is whether a missile is coming at us.
   */
  update(seeker: { origin: { x: number; y: number; z: number }; aim: { x: number; y: number; z: number }; nose: { x: number; y: number; z: number }; skip: number } | null, targets: readonly LockTarget[], tick: number, camera: THREE.Camera, threat: boolean): void {
    this.incoming = threat;
    this.warn.style.display = threat ? 'block' : 'none';
    this.lock = seeker ? updateLock(this.lock, seeker.origin, seeker.aim, seeker.nose, targets, seeker.skip, Math.floor(tick)) : null;
    const t = this.lock ? targets.find((c) => c.id === this.lock!.target) : undefined;
    if (!this.lock || !t || !seeker) {
      this.state = 0;
      this.box.style.display = 'none';
      return;
    }
    const locked = isLocked(this.lock, Math.floor(tick));
    this.state = locked ? 2 : 1;
    this.v.set(t.x, t.y, t.z).project(camera);
    if (this.v.z > 1) {
      this.box.style.display = 'none';
      return;
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    // The box closes in from wide to tight round the target as the lock builds.
    const progress = lockProgress(this.lock, Math.floor(tick));
    const size = Math.round(locked ? 34 : 90 - 50 * progress);
    const range = Math.hypot(t.x - seeker.origin.x, t.y - seeker.origin.y, t.z - seeker.origin.z);
    this.box.style.display = 'block';
    this.box.classList.toggle('locked', locked);
    this.box.style.left = `${((this.v.x + 1) / 2) * w}px`;
    this.box.style.top = `${((1 - this.v.y) / 2) * h}px`;
    this.box.style.width = this.box.style.height = `${size}px`;
    const text = `${locked ? 'LOCK' : 'SEEK'} ${Math.round(Math.min(range, LOCK_RANGE * 1.2))} m`;
    if (this.label.textContent !== text) this.label.textContent = text;
  }

  dispose(): void {
    this.box.remove();
    this.warn.remove();
    this.style.remove();
  }
}
