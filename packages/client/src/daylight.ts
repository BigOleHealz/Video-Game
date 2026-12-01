/**
 * The light curves the time of day runs on, from the sun's height (the y of its unit direction). Pure, for tests;
 * World applies them.
 */
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** How dark it is (0 day .. 1 night): dark once the sun is well down. Lamps, windows and headlights follow it. */
export const nightOf = (sunY: number): number => 1 - smooth(-0.05, 0.15, sunY);

/** The afterglow (0..1): strongest just after sunset (before sunrise), gone by full night and by golden hour. */
export const duskOf = (sunY: number): number => smooth(-0.22, -0.05, sunY) * (1 - smooth(0, 0.14, sunY));

/** The golden hour (0..1): the sun low but up, warm light and long shadows; full at about 15 degrees and under. */
export const goldenOf = (sunY: number): number => smooth(-0.04, 0.04, sunY) * (1 - smooth(0.2, 0.5, sunY));

/** Sun rises at 6, peaks at 13, sets at 20 (Miami-ish): its elevation (rad) and azimuth (rad) at `hour`. */
export function sunAngles(hour: number): { elevation: number; azimuth: number } {
  const dayAngle = ((hour - 6) / 14) * Math.PI;
  return { elevation: Math.sin(dayAngle) * 1.25, azimuth: Math.PI * 0.75 - ((hour - 6) / 14) * Math.PI };
}

/** The sun's height (y of its unit direction) at `hour`. */
export const sunHeight = (hour: number): number => Math.sin(sunAngles(hour).elevation);
