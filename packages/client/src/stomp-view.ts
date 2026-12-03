import { STOMP_IMPACT_TICKS, STOMP_TICKS, TICK_DT } from '@game/shared';

/**
 * The head-stomp finisher's timeline, as the clients play it (the server's part is Combat.stomp: it pins the dog and
 * kills it at STOMP_IMPACT_TICKS). It starts when the 'stomp' swing arrives and runs STOMP_SECONDS: the stomper grabs the
 * dog by the scruff, hauls it onto its mark, lifts a boot over its head and drives it down; the head bursts as it lands;
 * the boot grinds a moment and lets go. Everything here is pure (the pose is stomp-pose.ts, the camera cut is main.ts),
 * so the timing can be tested without a renderer.
 */

/** The whole finisher, s. */
export const STOMP_SECONDS = STOMP_TICKS * TICK_DT;
/** When the server kills the dog, s into it. The boot lands a hair sooner, so the burst (which arrives with the kill) follows it. */
export const STOMP_KILL_SECONDS = STOMP_IMPACT_TICKS * TICK_DT;
export const STOMP_CONTACT = STOMP_KILL_SECONDS - 0.04;

/** Seconds at which each beat of the stomp starts. */
export const BEATS = {
  /** Reaching down, hands on the dog's scruff, the body folding over it. */
  grab: 0,
  /** Hands let go, the right boot rising. */
  lift: 0.46,
  /** The boot hangs over its head. */
  poise: 0.7,
  /** Down, fast. */
  slam: 0.76,
  /** Weight on it, grinding. */
  grind: STOMP_CONTACT,
  /** Boot comes off, the body straightens. */
  release: 1.12,
} as const;

const clamp01 = (x: number): number => Math.max(0, Math.min(1, x));
const ease = (x: number): number => {
  const t = clamp01(x);
  return t * t * (3 - 2 * t);
};
const span = (t: number, from: number, to: number): number => clamp01((t - from) / (to - from));
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;

/** How much of the pose is laid on the body: eased in over the first moments, out over the last. 0 outside the stomp. */
export function poseWeight(t: number): number {
  if (t < 0 || t > STOMP_SECONDS) return 0;
  return ease(span(t, 0, 0.2)) * (1 - ease(span(t, BEATS.release, STOMP_SECONDS)));
}

/** How far the hands are on the dog (1 gripping its scruff, 0 not). */
export function gripWeight(t: number): number {
  return ease(span(t, 0.08, 0.34)) * (1 - ease(span(t, BEATS.lift, BEATS.lift + 0.14)));
}

/**
 * Where the stomping boot's ankle goes, in the stomper's frame from their feet: how far ahead, how high, and how far
 * to the right (the boot is the right one). Rest is where it stands.
 */
export function bootGoal(t: number): { fwd: number; up: number; right: number } {
  const rest = { fwd: 0.02, up: 0.1, right: 0.1 };
  const raised = { fwd: 0.4, up: 0.78, right: 0.08 };
  const down = { fwd: 0.52, up: 0.26, right: 0.04 };
  const grind = { fwd: 0.54, up: 0.17, right: 0.04 };
  let a: typeof rest;
  let b: typeof rest;
  let k = 0;
  if (t < BEATS.lift) { a = b = rest; }
  else if (t < BEATS.poise) { a = rest; b = raised; k = ease(span(t, BEATS.lift, BEATS.poise)); }
  else if (t < BEATS.slam) { a = b = raised; }
  else if (t < BEATS.grind) { a = raised; b = down; k = span(t, BEATS.slam, BEATS.grind) ** 2; }
  else if (t < BEATS.release) { a = down; b = grind; k = ease(span(t, BEATS.grind, BEATS.release)); }
  else { a = grind; b = rest; k = ease(span(t, BEATS.release, STOMP_SECONDS)); }
  return { fwd: mix(a.fwd, b.fwd, k), up: mix(a.up, b.up, k), right: mix(a.right, b.right, k) };
}

/** How far the trunk leans forward over the dog (rad): folded over for the grab, rocked back for the lift, driving down on it. */
export function lean(t: number): number {
  if (t < BEATS.lift) return mix(0, 0.62, ease(span(t, 0, 0.3)));
  if (t < BEATS.slam) return mix(0.62, 0.05, ease(span(t, BEATS.lift, BEATS.poise)));
  if (t < BEATS.grind) return mix(0.05, 0.5, span(t, BEATS.slam, BEATS.grind) ** 2);
  return mix(0.5, 0.0, ease(span(t, BEATS.release, STOMP_SECONDS)));
}

type Vec = readonly [number, number, number];
interface Key { t: number; eye: Vec; look: Vec }

/**
 * The camera's cut, as keys of (right, up, forward) from the stomper's feet, in their heading: a low three-quarter shot
 * for the grab, over their shoulder as the boot goes up, pushed in close on the head for the slam.
 */
const SHOT: readonly Key[] = [
  { t: 0, eye: [1.5, 1.2, -0.6], look: [0, 0.5, 0.7] },
  { t: 0.4, eye: [1.3, 0.9, -0.1], look: [0, 0.45, 0.7] },
  { t: 0.7, eye: [1.15, 0.65, 0.25], look: [0, 0.45, 0.55] },
  { t: BEATS.slam, eye: [1.0, 0.5, 0.35], look: [0, 0.3, 0.5] },
  { t: STOMP_CONTACT, eye: [0.85, 0.38, 0.5], look: [0, 0.2, 0.5] },
  { t: 1.2, eye: [0.95, 0.45, 0.55], look: [0, 0.2, 0.5] },
  { t: STOMP_SECONDS, eye: [1.4, 1.1, 0.0], look: [0, 0.5, 0.6] },
];

/** How much of the camera is the cut's (1) and how much is the player's own (0): cut in fast, a longer ease back. */
export function shotWeight(t: number): number {
  if (t < 0 || t > STOMP_SECONDS) return 0;
  return ease(span(t, 0, 0.22)) * (1 - ease(span(t, 1.1, STOMP_SECONDS)));
}

export interface Shot {
  /** Right, up and forward from the stomper's feet. */
  eye: [number, number, number];
  look: [number, number, number];
  weight: number;
  /** The landing's jolt on the view, m (decaying): move the camera by this much, any way. */
  shake: number;
}

/** The camera for `t` seconds into a stomp. */
export function stompShot(t: number): Shot {
  const at = Math.max(0, Math.min(STOMP_SECONDS, t));
  let i = 0;
  while (i < SHOT.length - 2 && at >= SHOT[i + 1]!.t) i++;
  const a = SHOT[i]!;
  const b = SHOT[i + 1]!;
  const k = ease(span(at, a.t, b.t));
  const blend = (x: Vec, y: Vec): [number, number, number] => [mix(x[0], y[0], k), mix(x[1], y[1], k), mix(x[2], y[2], k)];
  // The boot landing jolts the view and it settles over a third of a second.
  const since = t - STOMP_CONTACT;
  const shake = since >= 0 && since < 0.35 ? 0.05 * (1 - since / 0.35) ** 2 : 0;
  return { eye: blend(a.eye, b.eye), look: blend(a.look, b.look), weight: shotWeight(t), shake };
}

/** Who is stomping, and how far into it they are. */
export class StompDirector {
  private readonly active = new Map<number, { dog: number; t: number }>();
  /** Stomps that reached the boot's contact, drained by `takeLanded` (the thud and the first spray). */
  private landed: number[] = [];

  /** `player` began stomping `dog` (the server's word). */
  start(player: number, dog: number): void {
    this.active.set(player, { dog, t: 0 });
  }

  has(player: number): boolean {
    return this.active.has(player);
  }

  /** The dog `player` is stomping, or 0. */
  dogOf(player: number): number {
    return this.active.get(player)?.dog ?? 0;
  }

  /** Seconds into `player`'s stomp, or null when they aren't stomping. */
  timeOf(player: number): number | null {
    return this.active.get(player)?.t ?? null;
  }

  /** Who is stomping now. */
  get players(): IterableIterator<number> {
    return this.active.keys();
  }

  get size(): number {
    return this.active.size;
  }

  /** For screenshots and tests: every stomp is held at this many seconds in (not aging) while set. */
  hold: number | null = null;

  /** Ages every stomp by `dt`; the finished ones are dropped. */
  update(dt: number): void {
    if (this.hold !== null) {
      for (const s of this.active.values()) s.t = this.hold;
      return;
    }
    for (const [id, s] of this.active) {
      const was = s.t;
      s.t += dt;
      if (was < STOMP_CONTACT && s.t >= STOMP_CONTACT) this.landed.push(id);
      if (s.t > STOMP_SECONDS) this.active.delete(id);
    }
  }

  /** Stompers whose boot came down since the last call. */
  takeLanded(): number[] {
    const out = this.landed;
    this.landed = [];
    return out;
  }

  /** Someone left, or the world went: forget them. */
  remove(player: number): void {
    this.active.delete(player);
  }

  clear(): void {
    this.active.clear();
    this.landed = [];
  }
}
