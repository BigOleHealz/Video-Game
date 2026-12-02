/**
 * Where the hands go for a throw, in the gun root's frame (from the right shoulder's pivot; -Z ahead, +X right, +Y up).
 * Ready: the grenade or bottle held at the chest in the right hand, the left by it. Winding up (Fire held): the right
 * arm cocked back with the hand up behind the ear, the left arm out ahead pointing at the target. Thrown: the right
 * hand whips over the top and out ahead, lets go, and follows through down across the body, then comes back to ready.
 * Rocketbox has no throwing clip, so the arms are posed onto these points by the same IK that holds the guns.
 */
type Vec3 = [number, number, number];

export const THROW_READY_RIGHT: Vec3 = [-0.04, -0.22, -0.3];
export const THROW_READY_LEFT: Vec3 = [-0.2, -0.24, -0.28];
export const THROW_WIND_RIGHT: Vec3 = [0.12, 0.22, 0.2];
export const THROW_WIND_LEFT: Vec3 = [-0.32, 0.04, -0.48];
/** Over the top of the shoulder on the way through, where it's let go, and the end of the follow-through. */
const THROW_TOP: Vec3 = [0.06, 0.3, -0.12];
const THROW_RELEASE: Vec3 = [0.0, 0.14, -0.52];
const THROW_FOLLOW: Vec3 = [-0.16, -0.2, -0.5];
const FOLLOW_LEFT: Vec3 = [-0.26, -0.28, -0.12];

/** Seconds from letting go of Fire to the hand reaching the release point (the thing leaves the hand then), the follow-through, and back to ready. */
export const THROW_RELEASE_AT = 0.1;
const THROW_FOLLOWED = 0.28;
export const THROW_DONE = 0.62;
/** How long the arm takes to cock back once Fire is held (s). */
export const THROW_WIND_TIME = 0.22;

const ease = (t: number): number => t * t * (3 - 2 * t);
const mix = (a: Vec3, b: Vec3, t: number): Vec3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

/**
 * The hands for this frame: `wind` how far the arm is cocked back (0..1), `age` seconds since the throw (Infinity for
 * none). Also how far the chest is turned into the throw (-1 coiled back to the right, 0 square, 1 unwound through to the
 * left) and whether the thing is still in the hand.
 */
export function throwHands(wind: number, age: number): { right: Vec3; left: Vec3; twist: number; holding: boolean } {
  const w = ease(Math.max(0, Math.min(1, wind)));
  if (age < THROW_DONE) {
    if (age < THROW_RELEASE_AT) {
      // From wherever the arm was cocked, over the top to the release.
      const t = age / THROW_RELEASE_AT;
      const from = mix(THROW_READY_RIGHT, THROW_WIND_RIGHT, Math.max(w, 0.6));
      const right = t < 0.5 ? mix(from, THROW_TOP, ease(t * 2)) : mix(THROW_TOP, THROW_RELEASE, ease(t * 2 - 1));
      return { right, left: mix(THROW_WIND_LEFT, FOLLOW_LEFT, t * 0.4), twist: -1 + 1.6 * ease(t), holding: true };
    }
    if (age < THROW_FOLLOWED) {
      const t = ease((age - THROW_RELEASE_AT) / (THROW_FOLLOWED - THROW_RELEASE_AT));
      return { right: mix(THROW_RELEASE, THROW_FOLLOW, t), left: mix(mix(THROW_WIND_LEFT, FOLLOW_LEFT, 0.4), FOLLOW_LEFT, t), twist: 0.6 + 0.4 * t, holding: false };
    }
    const t = ease((age - THROW_FOLLOWED) / (THROW_DONE - THROW_FOLLOWED));
    return { right: mix(THROW_FOLLOW, THROW_READY_RIGHT, t), left: mix(FOLLOW_LEFT, THROW_READY_LEFT, t), twist: 1 - t, holding: false };
  }
  return { right: mix(THROW_READY_RIGHT, THROW_WIND_RIGHT, w), left: mix(THROW_READY_LEFT, THROW_WIND_LEFT, w), twist: -w, holding: true };
}
