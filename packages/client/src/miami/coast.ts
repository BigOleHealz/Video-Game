import { provideMiamiCoast } from '@game/shared';
import { COAST_PIECES } from '@game/shared/miami-coast';

/**
 * Real Miami's coast rings (25 KB, a lazy chunk): imported as the camera or the player comes within MIAMI_RANGE +
 * MIAMI_RANGE_SLACK of Miami's land, or the map first shows it (shared world/miami/lands.ts: until then each land's
 * outline is its 8-sided hull). Kept for the page once in: a constant, like the code that brought it.
 */
export function provideCoast(): void {
  provideMiamiCoast(COAST_PIECES);
}
