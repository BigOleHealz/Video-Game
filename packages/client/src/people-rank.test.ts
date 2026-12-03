import { describe, expect, it } from 'vitest';
import { PartyAct, POLICE_LOOK, ZOMBIE_LOOK } from '@game/shared';
import { drawRank } from './people-rank';

describe('drawRank', () => {
  it('draws a zombie 30 m off ahead of pedestrians and officers close by', () => {
    // Regression: with the medium tier's 12 places taken by people nearer the player, zombies at 30 m weren't drawn.
    const zombie = drawRank({ look: ZOMBIE_LOOK + 3 }, 30);
    expect(zombie).toBeLessThan(drawRank({ look: 4 }, 5));
    expect(zombie).toBeLessThan(drawRank({ look: POLICE_LOOK }, 5));
  });
  it('keeps the nearer of two zombies first, and dancers ahead of other partiers', () => {
    expect(drawRank({ look: ZOMBIE_LOOK }, 10)).toBeLessThan(drawRank({ look: ZOMBIE_LOOK }, 20));
    expect(drawRank({ look: 2, act: PartyAct.Dance }, 10)).toBeLessThan(drawRank({ look: 2 }, 9));
  });
});
