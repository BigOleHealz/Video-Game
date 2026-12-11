/**
 * Real Miami's hero buildings (docs/MIAMI-ISLAND.md, "Buildings": the landmarks with hand-built facades, MI5 on): the
 * blockout's ids whose plain massing the client leaves out because a hero view draws them. Their colliders stay
 * (blockout-physics.ts). Empty until the first hero lands.
 */
export const MIAMI_HERO_IDS: ReadonlySet<string> = new Set();

/** True for a building id a hero view draws (the blockout draws no massing for it). */
export function isMiamiHero(id: string): boolean {
  return MIAMI_HERO_IDS.has(id);
}
