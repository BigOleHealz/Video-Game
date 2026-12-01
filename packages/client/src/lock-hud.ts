import * as THREE from 'three/webgpu';
import { isLocked, lockProgress, LOCK_RANGE, LOCK_TICKS, RocketKind, ThreatLevel, updateLock, type Lock, type LockTarget, type Rocket, type SeekerSpec } from '@game/shared';

const CSS = `
.lock-box{position:absolute;left:0;top:0;pointer-events:none;display:none;border:2px solid #ffc04a;box-sizing:border-box;transform:translate(-50%,-50%);font:600 11px system-ui,sans-serif;letter-spacing:.12em;color:#ffc04a;text-shadow:0 1px 2px #000a}
.lock-box span{position:absolute;left:50%;top:100%;transform:translateX(-50%);margin-top:4px;white-space:nowrap}
.lock-box.locked{border-color:#ff3b30;color:#ff3b30}
.lock-warn{position:absolute;left:50%;top:22%;transform:translateX(-50%);pointer-events:none;display:none;text-align:center;font:700 18px system-ui,sans-serif;letter-spacing:.2em;color:#ff3b30;text-shadow:0 1px 3px #000c}
.lock-warn small{display:block;margin-top:3px;font:600 11px system-ui,sans-serif;letter-spacing:.14em;opacity:.9}
.lock-warn.seek{color:#ffc04a}
.lock-warn.missile{animation:lock-blink .5s steps(2) infinite}
.lock-arrow{position:absolute;left:50%;top:50%;width:0;height:0;pointer-events:none;display:none}
.lock-arrow i{position:absolute;left:-11px;top:-128px;border-left:11px solid transparent;border-right:11px solid transparent;border-bottom:20px solid #ff3b30;filter:drop-shadow(0 1px 2px #000c)}
@keyframes lock-blink{50%{opacity:.25}}
`;

/** The seeker's state for the HUD and the tone: 0 searching, 1 acquiring, 2 locked. */
export type LockState = 0 | 1 | 2;
/** What the crew are warned of: 0 nothing, then ThreatLevel (1 a seeker on us, 2 locked, 3 a missile tracking us). */
export type WarnLevel = 0 | 1 | 2 | 3;

/** A missile in the air is coming for `me` if it points at it within this (rad), inside this range (m). */
const WARN_CONE = 0.12;
const WARN_RANGE = 1500;

/** Missiles that home: the jets' and the Stinger's. */
const guided = (kind: number | undefined): boolean => kind === RocketKind.Missile || kind === RocketKind.Stinger;

/**
 * Whether a missile in flight is heading for a point (us, or the vehicle we're in): a homing kind, closing, pointed
 * within WARN_CONE of it and inside WARN_RANGE. Pure, for tests. The server's threat list is the real word for a
 * vehicle's crew; this covers someone on foot a missile happens to be flying at.
 */
export function missileIncoming(r: Pick<Rocket, 'kind' | 'dx' | 'dy' | 'dz'>, at: { x: number; y: number; z: number }, me: { x: number; y: number; z: number }): boolean {
  if (!guided(r.kind)) return false;
  const x = me.x - at.x;
  const y = me.y - at.y;
  const z = me.z - at.z;
  const d = Math.hypot(x, y, z);
  if (d > WARN_RANGE || d < 1) return false;
  return (x * r.dx + y * r.dy + z * r.dz) / d > Math.cos(WARN_CONE);
}

/**
 * Where on the ring round the crosshair the arrow to something goes: its bearing from us relative to the way the camera
 * looks (rad, 0 straight ahead, + to the right), from the top down. Pure, for tests.
 */
export function bearingFrom(cameraYaw: number, me: { x: number; z: number }, at: { x: number; z: number }): number {
  // World yaw of the line to it (forward is -Z at yaw 0, + turns left), then how far right of the view that is.
  const yaw = Math.atan2(-(at.x - me.x), -(at.z - me.z));
  let d = cameraYaw - yaw;
  while (d > Math.PI) d -= 2 * Math.PI;
  while (d < -Math.PI) d += 2 * Math.PI;
  return d;
}

/** The warning's words for a level, with the missile's range when one is tracking us and the countermeasure's key. */
export function warnText(level: WarnLevel, range?: number, counter?: string | null): { title: string; detail: string } {
  if (level === ThreatLevel.Missile) return { title: 'MISSILE', detail: `INCOMING${range !== undefined ? ` ${Math.round(range)} m` : ''}${counter ? ` · X ${counter}` : ''}` };
  if (level === ThreatLevel.Lock) return { title: 'LOCKED', detail: 'A SEEKER HAS LOCKED YOU' };
  if (level === ThreatLevel.Seek) return { title: 'LOCK WARNING', detail: 'A SEEKER IS ON YOU' };
  return { title: '', detail: '' };
}

/** The seeker this frame: its frame, what it never locks (our own vehicle), and how it locks (range, hold, line of sight). */
export interface HudSeeker {
  origin: { x: number; y: number; z: number };
  aim: { x: number; y: number; z: number };
  nose: { x: number; y: number; z: number };
  skip: number;
  spec?: SeekerSpec;
}

/** The warning this frame: its level, and where the missile tracking us is (null when none, or it's not drawn yet). */
export interface HudWarning {
  level: WarnLevel;
  missile: { x: number; y: number; z: number } | null;
  /** Where we are (for the missile's range and bearing). */
  me: { x: number; y: number; z: number } | null;
  /** The countermeasure's name on the key hint ('FLARES', 'SMOKE'), or null when we carry none. */
  counter: string | null;
}

/**
 * The missile seekers on screen and the crew's warnings. A seeker (the F-35's, or a Stinger aimed down) draws a box
 * over what it's on that closes in as the lock builds and turns red when it's made (the server runs the same lock,
 * homing.ts). Inside a vehicle someone's seeker is on, the server's threat list lights the warning: LOCK WARNING while
 * they look, LOCKED once they have it, and a blinking MISSILE with its range and an arrow round the crosshair pointing
 * at it while one is tracking us. Belongs to the world session: dispose() takes it off the page.
 */
export class LockHud {
  private style = document.createElement('style');
  private box = document.createElement('div');
  private label = document.createElement('span');
  private warn = document.createElement('div');
  private warnTitle = document.createTextNode('');
  private warnDetail = document.createElement('small');
  private arrow = document.createElement('div');
  private lock: Lock | null = null;
  private v = new THREE.Vector3();
  private dir = new THREE.Vector3();
  state: LockState = 0;
  /** A missile is coming at us. */
  incoming = false;
  /** The warning showing (WarnLevel). */
  warning: WarnLevel = 0;

  constructor() {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.box.className = 'lock-box';
    this.box.appendChild(this.label);
    this.warn.className = 'lock-warn';
    this.warn.append(this.warnTitle, this.warnDetail);
    this.arrow.className = 'lock-arrow';
    this.arrow.appendChild(document.createElement('i'));
    document.body.append(this.box, this.warn, this.arrow);
  }

  /** The target the seeker is on, if any (tests). */
  get target(): number | null {
    return this.lock?.target ?? null;
  }

  /** Once a frame: our seeker (null when we have none up) with the targets in view and the server tick, and our warning. */
  update(seeker: HudSeeker | null, targets: readonly LockTarget[], tick: number, camera: THREE.Camera, warning: HudWarning): void {
    this.showWarning(warning, camera);
    const now = Math.floor(tick);
    this.lock = seeker ? updateLock(this.lock, seeker.origin, seeker.aim, seeker.nose, targets, seeker.skip, now, seeker.spec) : null;
    const t = this.lock ? targets.find((c) => c.id === this.lock!.target) : undefined;
    if (!this.lock || !t || !seeker) {
      this.state = 0;
      this.box.style.display = 'none';
      return;
    }
    const ticks = seeker.spec?.ticks ?? LOCK_TICKS;
    const locked = isLocked(this.lock, now, ticks);
    this.state = locked ? 2 : 1;
    this.v.set(t.x, t.y, t.z).project(camera);
    if (this.v.z > 1) {
      this.box.style.display = 'none';
      return;
    }
    const w = window.innerWidth;
    const h = window.innerHeight;
    // The box closes in from wide to tight round the target as the lock builds.
    const progress = lockProgress(this.lock, now, ticks);
    const size = Math.round(locked ? 34 : 90 - 50 * progress);
    const range = Math.hypot(t.x - seeker.origin.x, t.y - seeker.origin.y, t.z - seeker.origin.z);
    this.box.style.display = 'block';
    this.box.classList.toggle('locked', locked);
    this.box.style.left = `${((this.v.x + 1) / 2) * w}px`;
    this.box.style.top = `${((1 - this.v.y) / 2) * h}px`;
    this.box.style.width = this.box.style.height = `${size}px`;
    const text = `${locked ? 'LOCK' : 'SEEK'} ${Math.round(Math.min(range, (seeker.spec?.range ?? LOCK_RANGE) * 1.2))} m`;
    if (this.label.textContent !== text) this.label.textContent = text;
  }

  private showWarning(w: HudWarning, camera: THREE.Camera): void {
    this.warning = w.level;
    this.incoming = w.level === ThreatLevel.Missile;
    if (!w.level) {
      this.warn.style.display = 'none';
      this.arrow.style.display = 'none';
      return;
    }
    const range = w.missile && w.me ? Math.hypot(w.missile.x - w.me.x, w.missile.y - w.me.y, w.missile.z - w.me.z) : undefined;
    const { title, detail } = warnText(w.level, range, w.counter);
    if (this.warnTitle.data !== title) this.warnTitle.data = title;
    if (this.warnDetail.textContent !== detail) this.warnDetail.textContent = detail;
    this.warn.style.display = 'block';
    this.warn.classList.toggle('seek', w.level === ThreatLevel.Seek);
    this.warn.classList.toggle('missile', w.level === ThreatLevel.Missile);
    if (w.level === ThreatLevel.Missile && w.missile && w.me) {
      camera.getWorldDirection(this.dir);
      const yaw = Math.atan2(-this.dir.x, -this.dir.z);
      this.arrow.style.display = 'block';
      this.arrow.style.transform = `rotate(${bearingFrom(yaw, w.me, w.missile).toFixed(3)}rad)`;
    } else this.arrow.style.display = 'none';
  }

  dispose(): void {
    this.box.remove();
    this.warn.remove();
    this.arrow.remove();
    this.style.remove();
  }
}
