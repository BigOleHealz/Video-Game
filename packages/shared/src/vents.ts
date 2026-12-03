import { createRng } from './rng';
import { DEEP_WRECK_SITE, deepSeabedY } from './water';

/**
 * The bubble vents northeast of the shipwreck: a field of gas seeps on the deep floor (about 43 m down), where
 * volcanic gas leaks through the sand. Mineral chimneys one and a half to four metres high stand over the strongest, each pouring a
 * stream of bubbles up to the surface, ringed by pale bacterial mats; weaker seeps trickle straight from the sand.
 * Seeded, so every client draws the same field; the chimneys are solid to swimmers (drop-off-rocks.ts' rock grid).
 */

/** The field's middle and reach (m). */
export const VENT_SITE = { x: DEEP_WRECK_SITE.x + 62, z: DEEP_WRECK_SITE.z - 48, radius: 26 } as const;

/** A vent: where, the floor under it, its chimney (radius at the base and height, 0 for a bare seep) and how strongly it bubbles (0..1). */
export interface Vent {
  x: number;
  z: number;
  floor: number;
  radius: number;
  height: number;
  strength: number;
}

/** The field's vents: the chimneys first, then the seeps. A pure lookup table (the deep floor doesn't depend on lands). */
export const VENTS: readonly Vent[] = (() => {
  const rng = createRng(0xb0b1);
  const out: Vent[] = [];
  const place = (chimney: boolean): void => {
    for (let tries = 0; tries < 60; tries++) {
      const a = rng.next() * Math.PI * 2;
      const d = Math.sqrt(rng.next()) * VENT_SITE.radius * (chimney ? 0.75 : 1);
      const x = VENT_SITE.x + Math.cos(a) * d;
      const z = VENT_SITE.z + Math.sin(a) * d;
      const radius = chimney ? 0.5 + rng.next() * 0.45 : 0;
      const height = chimney ? 1.4 + rng.next() * 2.4 : 0;
      const strength = chimney ? 0.6 + rng.next() * 0.4 : 0.2 + rng.next() * 0.35;
      if (out.some((v) => Math.hypot(v.x - x, v.z - z) < Math.max(v.radius, 0.6) + Math.max(radius, 0.6) + 1.6)) continue;
      out.push({ x, z, floor: deepSeabedY(x, z), radius, height, strength });
      return;
    }
  };
  for (let i = 0; i < 9; i++) place(true);
  for (let i = 0; i < 10; i++) place(false);
  return out;
})();

/** The chimneys as flat-topped boxes for swimmers: middle, half width, top. */
export function ventSolids(): { x: number; z: number; half: number; top: number }[] {
  return VENTS.filter((v) => v.height > 0).map((v) => ({ x: v.x, z: v.z, half: v.radius * 0.8, top: v.floor + v.height }));
}

/** Whether (x, z) is anywhere in the field (quick rejection). */
export function nearVents(x: number, z: number, pad = 0): boolean {
  return Math.hypot(x - VENT_SITE.x, z - VENT_SITE.z) < VENT_SITE.radius + pad;
}
