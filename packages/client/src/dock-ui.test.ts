import { describe, expect, it } from 'vitest';
import { CITY, RENTAL_BERTHS, RENTAL_DEPOSIT, RENTAL_FEE } from '@game/shared';
import { dockPrompt, rentalBerths } from './dock-ui';

const [first] = rentalBerths(CITY.boats);
const moored = { id: first!.id, x: first!.berth.x, z: first!.berth.z, yaw: first!.berth.yaw, speed: 0, berth: first!.berth };

describe('rental dock prompt', () => {
  it('finds every rental berth in the city moorings', () => {
    expect(rentalBerths(CITY.boats).map((r) => r.berth)).toEqual(RENTAL_BERTHS);
  });

  it('offers the hire on the pier beside a moored boat, and says when you can’t afford it', () => {
    const pier = { x: moored.x, z: -424.9 };
    expect(dockPrompt(pier.x, pier.z, 0, 500, [moored], false)).toContain(`$${RENTAL_FEE + RENTAL_DEPOSIT}`);
    expect(dockPrompt(pier.x, pier.z, 0, 10, [moored], true)).toContain('you have $10');
    // Not from the far end of the jetty, and not for a boat that's away from its berth.
    expect(dockPrompt(moored.x - 12, pier.z, 0, 500, [moored], false)).toBeNull();
    expect(dockPrompt(pier.x, pier.z, 0, 500, [{ ...moored, x: moored.x + 30 }], false)).toBeNull();
  });

  it('tells the helmsman to tie up for the deposit once stopped at the berth', () => {
    expect(dockPrompt(0, 0, moored.id, 0, [moored], false)).toContain(`$${RENTAL_DEPOSIT} deposit back`);
    expect(dockPrompt(0, 0, moored.id, 0, [{ ...moored, speed: 4 }], false)).toBeNull();
    expect(dockPrompt(0, 0, moored.id, 0, [{ ...moored, z: moored.z + 20 }], false)).toBeNull();
  });
});
