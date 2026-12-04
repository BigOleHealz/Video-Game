import { describe, expect, it } from 'vitest';
import { BOUNTY_TICKS, FishKind, MoveMode, SCHOOLS, SWIM_REST_Y, type PlayerState } from '@game/shared';
import { catchLine, spearPrompt } from './spear-ui';

const diver = (x: number, z: number, depth: number): PlayerState => ({ x, y: SWIM_REST_Y - depth, z, vx: 0, vz: 0, yaw: 0, mode: MoveMode.Swim, air: 20 });

describe('catchLine', () => {
  it('names the fish, its size and what it will fetch, and what made it special', () => {
    expect(catchLine({ kind: FishKind.Coral, lengthCm: 52, points: 52, cash: 5, trophy: false, bounty: false, best: false, streak: 1 })).toBe('Coral fish, 52 cm · +52 pts · worth $5');
    expect(catchLine({ kind: FishKind.Barracuda, lengthCm: 128, points: 1690, cash: 169, trophy: true, bounty: true, best: true, streak: 3 })).toBe('Great barracuda, 128 cm · +1690 pts · worth $169 · trophy · bounty ×2 · streak 3 · new best');
  });
});

describe('spearPrompt', () => {
  const reef = SCHOOLS[1]!;
  it('shows the speargun to a diver with their head under near the reef', () => {
    expect(spearPrompt(diver(reef.x, reef.z, 1), false, 0, null)).toBe('Speargun: Click to shoot · bounty Coral fish');
    expect(spearPrompt(diver(reef.x, reef.z, 1), true, BOUNTY_TICKS, null)).toBe('Speargun: Tap FIRE to shoot · bounty Atlantic spadefish');
  });
  it('stays hidden at the surface, far from the reef, and on land', () => {
    expect(spearPrompt(diver(reef.x, reef.z, 0.1), false, 0, null)).toBeNull();
    expect(spearPrompt(diver(reef.x + 200, reef.z, 1), false, 0, null)).toBeNull();
    expect(spearPrompt({ ...diver(reef.x, reef.z, 1), mode: MoveMode.Walk }, false, 0, null)).toBeNull();
    expect(spearPrompt(null, false, 0, null)).toBeNull();
  });
});
