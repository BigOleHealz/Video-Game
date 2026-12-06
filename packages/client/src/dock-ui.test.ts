import { describe, expect, it } from 'vitest';
import { boatSpec, CITY, RENTAL_BERTHS, RENTAL_DEPOSIT, RENTAL_FEE, SUB_BERTHS, SUB_DEPOSIT, SUB_FEE } from '@game/shared';
import { dockPrompt, rentalBerths } from './dock-ui';

const [first] = rentalBerths(CITY.boats);
const moored = { id: first!.id, x: first!.berth.x, z: first!.berth.z, yaw: first!.berth.yaw, speed: 0, berth: first!.berth };

describe('rental dock prompt', () => {
  it('finds every rental berth in the city moorings', () => {
    expect(rentalBerths(CITY.boats).map((r) => r.berth)).toEqual([...RENTAL_BERTHS, ...SUB_BERTHS]);
  });

  it('prices the submarine at its own hire, from the jetty head beside it', () => {
    const sub = rentalBerths(CITY.boats).find((r) => r.berth.model === SUB_BERTHS[0]!.model)!;
    const at = { id: sub.id, x: sub.berth.x, z: sub.berth.z, yaw: sub.berth.yaw, speed: 0, berth: sub.berth };
    const line = dockPrompt(97, sub.berth.z, 0, 2000, [at], false)!;
    expect(line).toContain('hire this submarine');
    expect(line).toContain(`$${SUB_FEE + SUB_DEPOSIT}`);
    expect(dockPrompt(97, sub.berth.z, 0, 100, [at], false)).toContain('Submarine hire');
    expect(dockPrompt(97, sub.berth.z, sub.id, 0, [at], false)).toContain(`$${SUB_DEPOSIT} deposit`);
  });

  it('offers the hire on the pier beside a moored boat, and says when you can’t afford it', () => {
    const pier = { x: moored.x, z: -423.4 };
    expect(dockPrompt(pier.x, pier.z, 0, 500, [moored], false)).toContain(`$${RENTAL_FEE + RENTAL_DEPOSIT}`);
    expect(dockPrompt(pier.x, pier.z, 0, 10, [moored], true)).toContain('you have $10');
    // Not from the far end of the jetty, and not for a boat that's away from its berth.
    expect(dockPrompt(moored.x - 12, pier.z, 0, 500, [moored], false)).toBeNull();
    expect(dockPrompt(pier.x, pier.z, 0, 500, [{ ...moored, x: moored.x + 30 }], false)).toBeNull();
  });

  it('shows the hire only within the hull\'s boarding reach, where E works (#957)', () => {
    const reach = boatSpec(moored.berth).boardRange;
    // 2 m from the hull (the playtest's spot on the jetty) is past a jet ski's 1.4 m reach.
    const edge = moored.z - boatSpec(moored.berth).halfWidth;
    expect(dockPrompt(moored.x, edge - 2, 0, 500, [moored], false)).toBeNull();
    expect(dockPrompt(moored.x, edge - reach + 0.1, 0, 500, [moored], false)).not.toBeNull();
  });

  it('tells the helmsman to tie up for the deposit once stopped at the berth', () => {
    expect(dockPrompt(0, 0, moored.id, 0, [moored], false)).toContain(`$${RENTAL_DEPOSIT} deposit back`);
    expect(dockPrompt(0, 0, moored.id, 0, [{ ...moored, speed: 4 }], false)).toBeNull();
    expect(dockPrompt(0, 0, moored.id, 0, [{ ...moored, z: moored.z + 20 }], false)).toBeNull();
  });
});
