import { describe, expect, it } from 'vitest';
import { BountyKind } from '@game/shared';
import { bountyBanner, money, who } from './bounty-view';

const m = (over: Partial<Parameters<typeof bountyBanner>[0]>) => ({ kind: BountyKind.State, target: 0, killer: 0, amount: 0, targetName: '', killerName: '', ...over });

describe('bounty banners', () => {
  it('formats money and names', () => {
    expect(money(1500)).toBe('$1,500');
    expect(who(3, '', 1)).toBe('PLAYER 3');
    expect(who(3, 'Dana', 1)).toBe('DANA');
    expect(who(1, 'Dana', 1)).toBe('YOU');
  });

  it('announces a new target once, to the target and to everyone else', () => {
    expect(bountyBanner(m({ target: 2, amount: 1000, targetName: 'Dana' }), 0, 1)).toEqual({ text: 'BOUNTY: DANA · $1,000', mine: false });
    expect(bountyBanner(m({ target: 2, amount: 1000 }), 0, 2)).toEqual({ text: 'YOU HAVE A $1,000 BOUNTY', mine: true });
    expect(bountyBanner(m({ target: 2, amount: 1100 }), 2, 1)).toBeNull();
    expect(bountyBanner(m({ target: 0 }), 2, 1)).toBeNull();
  });

  it('announces a claim from each point of view', () => {
    const claim = m({ kind: BountyKind.Claimed, target: 2, killer: 3, amount: 1500, targetName: 'Sam', killerName: 'Dana' });
    expect(bountyBanner(claim, 2, 1)?.text).toBe("DANA CLAIMED SAM'S $1,500 BOUNTY");
    expect(bountyBanner(claim, 2, 3)?.text).toBe("YOU CLAIMED SAM'S $1,500 BOUNTY");
    expect(bountyBanner(claim, 2, 2)).toEqual({ text: 'DANA CLAIMED YOUR $1,500 BOUNTY', mine: true });
  });
});
