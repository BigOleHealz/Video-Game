import type { ZoneCrossings } from '@game/shared';
import { decodeCrossings, miamiCrossings, provideMiamiCoast, zoneCrossings, type MiamiCrossing } from '@game/shared/miami-crossings-code';
import { COAST_PIECES } from '@game/shared/miami-coast';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from '@game/shared/miami-crossings';

/**
 * Real Miami's coast rings (25 KB) and its crossings (the causeways and bridges, ~136 KB of JSON text), a lazy chunk:
 * imported as the camera or the player comes within MIAMI_RANGE + MIAMI_RANGE_SLACK of Miami's land, or the map first
 * shows it (shared world/miami/lands.ts: until then each land's outline is its 8-sided hull). Kept for the page once in:
 * a constant, like the code that brought it. They come together, so the prediction world never opens Miami's zone with
 * the coast's seawalls standing across a crossing's landing, or without the crossings the server's zone has.
 */
export function provideCoast(): readonly MiamiCrossing[] {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  return coastCrossings();
}

/** provideCoast, handing back the crossings' collider pieces (world/miami/crossings-physics.ts) for the prediction zone. */
export function provideCoastZone(): ZoneCrossings {
  return zoneCrossings(provideCoast());
}

/** The crossings alone, for the map (the coast must be in already: the map bakes Miami only once it is). */
export function coastCrossings(): readonly MiamiCrossing[] {
  return miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
}
