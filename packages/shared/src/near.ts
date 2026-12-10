/**
 * `Math.hypot(dx, dz) < r`, bit for bit, without the hypot (slow in V8) unless the point is within a hair of the circle:
 * the squared distance carries a relative error of a few ulps, so a margin of 1e-9 on either side settles every other
 * case exactly as hypot would. Hot loops (every gator against every player, every tick) use it.
 */
export function hypotLess(dx: number, dz: number, r: number): boolean {
  const d2 = dx * dx + dz * dz;
  const r2 = r * r;
  if (d2 < r2 * (1 - 1e-9)) return true;
  if (d2 > r2 * (1 + 1e-9)) return false;
  return Math.hypot(dx, dz) < r;
}
