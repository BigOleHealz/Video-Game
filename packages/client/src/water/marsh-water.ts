/**
 * Sawgrass Island's marsh water: clear but stained dark with tannin (the colour of strong tea) over a bed of peat and
 * periphyton a hand's breadth to a metre down. Seen from a boat, the tower or the air it reads dark tea-brown, and only
 * at grazing angles does it turn into a mirror of the sky. The water shader takes these over the island's coast (the
 * glade tint map's B channel); the open bay, the flats and Mangrove Key keep their own water.
 */

/**
 * Absorption per metre (red, green, blue) of the marsh's tannin-stained water. The Everglades' sloughs carry enough
 * dissolved organic matter that blue is gone within a few decimetres and green soon after: through a prairie pool the
 * golden periphyton shows as a dark tea-brown, and a creek's metre of water is nearly black.
 */
export const MARSH_ABSORPTION = [1.2, 2.4, 5] as const;

/** Light the marsh's water scatters back up (linear albedo): very little, and brown, not the bay's green. */
export const MARSH_BODY = [0.03, 0.022, 0.011] as const;

/**
 * How much of the water's reflection the marsh keeps, seen steeply from above (looking down at more than about 25
 * degrees) and at grazing angles (lower than about 6 degrees). Between, it rises smoothly. Floating litter, stems and the
 * algal film break up and dull the surface, so from above the dark water and what lies in it show instead of a pale sky
 * sheen; low over the water the sky's mirror image wins anyway.
 */
export const MARSH_SHEEN_STEEP = 0.3;
/** The view's height (sine of its angle over the water) where the sheen starts to rise, and where it is whole. */
export const MARSH_SHEEN_RISE = [0.42, 0.1] as const;

const smoothstep = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The share of the water's reflection kept at a point `inside` (0..1) the island's coast, seen at `viewUp` (sine of the
 * view's angle over the water). Open water (inside 0) keeps all of it. The shader's twin.
 */
export function marshSheen(inside: number, viewUp: number): number {
  const kept = MARSH_SHEEN_STEEP + (1 - MARSH_SHEEN_STEEP) * smoothstep(MARSH_SHEEN_RISE[0], MARSH_SHEEN_RISE[1], viewUp);
  return 1 + (kept - 1) * Math.min(1, Math.max(0, inside));
}

/**
 * What of the light from the bed `depth` metres down comes back out through the marsh's water, per channel, seen at
 * `viewUp`: down to the bed and back up along the view, as the shader's refraction absorbs it.
 */
export function marshTransmit(depth: number, viewUp: number): [number, number, number] {
  const path = depth + depth / Math.max(viewUp, 0.05);
  return [Math.exp(-MARSH_ABSORPTION[0] * path), Math.exp(-MARSH_ABSORPTION[1] * path), Math.exp(-MARSH_ABSORPTION[2] * path)];
}

/**
 * Low's marsh water (no refraction, so the bed can't be seen through it): the prairie's golden bed under a quarter of a
 * metre of tea, seen from about 45 degrees, as one colour.
 */
export function marshBedSeen(bed: readonly [number, number, number]): [number, number, number] {
  const t = marshTransmit(0.25, Math.SQRT1_2);
  return [bed[0] * t[0], bed[1] * t[1], bed[2] * t[2]];
}
