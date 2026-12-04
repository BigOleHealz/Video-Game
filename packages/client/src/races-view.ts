import { gatesToTake, RACE_ROUTES, RacePhase, routeGates, type RaceStateMessage } from '@game/shared';
import { GatesView, type GateDraw } from './gates-view';

/** How many gates ahead a racer sees lit. */
export const RACE_LOOKAHEAD = 3;

/**
 * The rings a racer sees: the start line while the field forms, then the next few gates (the next one bright, the
 * rest dim, the very last the finish). Nothing once they are done or not in a race. Pure, for tests.
 */
export function raceDraws(state: RaceStateMessage | null): GateDraw[] {
  const route = state ? RACE_ROUTES[state.route] : undefined;
  if (!state || !route || state.phase === RacePhase.Idle || state.phase === RacePhase.Done) return [];
  const gates = routeGates(route);
  const n = gates.length;
  if (state.phase !== RacePhase.Running) return [{ gate: gates[n - 1]!, style: 'start' }, { gate: gates[0]!, style: 'later' }];
  const total = gatesToTake(route);
  const out: GateDraw[] = [];
  for (let k = 0; k < RACE_LOOKAHEAD && state.gate + k < total; k++) {
    const i = state.gate + k;
    out.push({ gate: gates[i % n]!, style: i === total - 1 ? 'finish' : k === 0 ? 'next' : 'later' });
  }
  return out;
}

/** The race's rings in the world: one instanced draw. */
export class RacesView {
  private readonly rings = new GatesView(RACE_LOOKAHEAD + 2, 'race-gates');
  readonly group = this.rings.group;

  show(state: RaceStateMessage | null): void {
    this.rings.set(raceDraws(state));
  }

  get count(): number {
    return this.rings.count;
  }

  dispose(): void {
    this.rings.dispose();
  }
}
