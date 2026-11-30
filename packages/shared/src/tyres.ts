/**
 * Shot-out tyres. A car's `flats` is a bitmask of wheels running on the rim (bit per Wheel). A flat
 * keeps a share of its grip, drags on its side of the car (the pull toward the flat), and lowers the
 * top speed. The server owns it; it rides on the wire in the fuel field's spare bits.
 */

/** Wheel bits in VehicleState.flats. */
export const Wheel = { FrontLeft: 1, FrontRight: 2, RearLeft: 4, RearRight: 8 } as const;
export const ALL_WHEELS = 15;

/** Share of a tyre's grip left on the rim (sideways and under the brakes). */
export const FLAT_GRIP = 0.45;
/** Rolling drag of a wheel on its rim, as a share of the wheel's load, and how it grows with speed (doubling by this m/s). */
export const FLAT_DRAG = 0.1;
export const FLAT_DRAG_PACE = 25;
/** The pull toward a flat side, as a multiple of the rim drag's own moment: a rim's smaller rolling radius steers the car too. */
export const FLAT_PULL = 2;
/** Top speed kept per flat: the rim and the flapping rubber hold the car back. */
export const FLAT_TOP_SPEED = 0.82;

/** Wheel centre in the car's frame: metres ahead of the centre (negative behind) and to the right, and its height. */
export const WHEEL_RADIUS = 0.34;
/** A shot counts on a wheel within this far of its centre, along the car and up (m): the tyre's side face. */
const WHEEL_HIT_ALONG = 0.45;
const WHEEL_HIT_HEIGHT = 0.75;
/** And this far in from the car's side (m): the box is a little wider than the track. */
const WHEEL_HIT_INSET = 0.45;

export function flatCount(flats: number | undefined): number {
  let n = 0;
  for (let f = flats ?? 0; f; f &= f - 1) n++;
  return n;
}

/** Grip factors per axle, 0..1: [front, rear]. */
export function axleGrip(flats: number | undefined): [number, number] {
  const f = flats ?? 0;
  const k = (bit: number): number => (f & bit ? FLAT_GRIP : 1);
  return [(k(Wheel.FrontLeft) + k(Wheel.FrontRight)) / 2, (k(Wheel.RearLeft) + k(Wheel.RearRight)) / 2];
}

/** Flats on the left and on the right of the car. */
export function sideFlats(flats: number | undefined): [number, number] {
  const f = flats ?? 0;
  return [(f & Wheel.FrontLeft ? 1 : 0) + (f & Wheel.RearLeft ? 1 : 0), (f & Wheel.FrontRight ? 1 : 0) + (f & Wheel.RearRight ? 1 : 0)];
}

/**
 * The wheel a shot struck, from where it hit the car's box: `along` metres ahead of the car's centre, `side` to its
 * right, `height` above the car's base. `axles` are the axle positions (front negative, as CHEETAH.axles), `halfWidth`
 * the box's. 0 when the shot hit bodywork.
 */
export function wheelHit(along: number, side: number, height: number, axles: readonly [number, number], halfWidth: number): number {
  if (height > WHEEL_HIT_HEIGHT || height < -0.2) return 0;
  if (Math.abs(side) < halfWidth - WHEEL_HIT_INSET) return 0;
  const front = Math.abs(along + axles[0]) < WHEEL_HIT_ALONG;
  const rear = Math.abs(along + axles[1]) < WHEEL_HIT_ALONG;
  if (!front && !rear) return 0;
  const right = side > 0;
  return front ? (right ? Wheel.FrontRight : Wheel.FrontLeft) : right ? Wheel.RearRight : Wheel.RearLeft;
}
