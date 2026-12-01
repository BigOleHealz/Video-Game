import { describe, expect, it } from 'vitest';
import { DIVE_HEIGHT, DOCK_LADDER_TREADS, RUNG_PITCH } from '@game/shared';
import { dockLadderLimbs, ladderClipPhase, ladderLimb, Limb, LADDER_CYCLE } from './ladder-gait';

const heights = (from: number, to: number, step = 0.01): number[] => Array.from({ length: Math.round((to - from) / step) + 1 }, (_, i) => from + i * step);

describe('the ladder gait', () => {
  it('holds each limb on a rung while it takes weight, and moves it four rungs at a time', () => {
    for (let limb = 0; limb < 4; limb++) {
      let planted = 0;
      let total = 0;
      for (const y of heights(1, 1 + LADDER_CYCLE * 3)) {
        const t = ladderLimb(limb, y);
        total++;
        if (t.lift === 0) {
          planted++;
          expect(Number.isInteger(Math.round(t.rung * 1e6) / 1e6), `limb ${limb} at ${y}`).toBe(true);
        }
      }
      expect(planted / total).toBeGreaterThanOrEqual(0.48);
      const before = ladderLimb(limb, 2).rung;
      expect(ladderLimb(limb, 2 + LADDER_CYCLE).rung - before).toBeCloseTo(4, 6);
    }
  });

  it('moves diagonal pairs together, the pairs in turn, never all four at once', () => {
    for (const y of heights(1, 5)) {
      const lift = [0, 1, 2, 3].map((l) => ladderLimb(l, y).lift);
      expect(lift[Limb.LeftHand]).toBeCloseTo(lift[Limb.RightFoot]!, 6);
      expect(lift[Limb.RightHand]).toBeCloseTo(lift[Limb.LeftFoot]!, 6);
      expect(Math.min(lift[Limb.LeftHand]!, lift[Limb.RightHand]!)).toBe(0);
    }
  });

  it('keeps the hands between the chest and a reach over the head, the feet between the ankles and the knees', () => {
    for (const y of heights(0.6, 5.4)) {
      for (const limb of [Limb.LeftHand, Limb.RightHand]) {
        const rel = ladderLimb(limb, y).y - y;
        expect(rel).toBeGreaterThan(1.1);
        expect(rel).toBeLessThan(1.95);
      }
      for (const limb of [Limb.LeftFoot, Limb.RightFoot]) {
        const rel = ladderLimb(limb, y).y - y;
        expect(rel).toBeGreaterThan(0);
        expect(rel).toBeLessThan(0.8);
      }
    }
  });

  it('starts from the ground and the first rung, and tops out on the stiles and the deck', () => {
    // The left foot on the first rung, the right stepping up off the ground.
    expect(ladderLimb(Limb.LeftFoot, 0)).toMatchObject({ rung: 1, lift: 0 });
    expect(ladderLimb(Limb.LeftFoot, 0).y).toBeCloseTo(RUNG_PITCH + 0.075, 3);
    expect(ladderLimb(Limb.RightFoot, -0.3).y).toBeCloseTo(0.075, 3);
    expect(ladderLimb(Limb.RightFoot, 0).lift).toBeGreaterThan(0);
    for (const limb of [Limb.LeftFoot, Limb.RightFoot]) expect(ladderLimb(limb, DIVE_HEIGHT).y).toBeCloseTo(DIVE_HEIGHT + 0.075, 3);
    for (const limb of [Limb.LeftHand, Limb.RightHand]) {
      const t = ladderLimb(limb, DIVE_HEIGHT);
      expect(t.y).toBeLessThan(8.5);
      expect(Math.abs(t.across)).toBeCloseTo(0.25, 3);
    }
  });

  it('plays one clip cycle per four rungs, locked to the height', () => {
    expect(ladderClipPhase(1)).toBeCloseTo(ladderClipPhase(1 + LADDER_CYCLE), 6);
    expect(ladderClipPhase(1.3) - ladderClipPhase(1)).toBeCloseTo(0.25, 6);
  });
});

describe('the dock ladder climb out', () => {
  it('puts the hands on the rails and the feet up the treads, then onto the deck, and hands back to the clips at the end', () => {
    const at = (t: number) => dockLadderLimbs(t);
    // Hands on the rails early, off before the step in.
    expect(at(0.3)[Limb.LeftHand]!.weight).toBe(1);
    expect(at(0.3)[Limb.RightHand]!.across).toBeGreaterThan(0);
    expect(at(0.8)[Limb.LeftHand]!.weight).toBe(0);
    // Left foot on the first tread, right on the second.
    expect(at(0.4)[Limb.LeftFoot]!.y).toBeCloseTo(DOCK_LADDER_TREADS[0] + 0.075, 3);
    expect(at(0.45)[Limb.RightFoot]!.y).toBeCloseTo(DOCK_LADDER_TREADS[1] + 0.075, 3);
    // Both on the deck (in from its edge) by the time the body's up.
    for (const limb of [Limb.LeftFoot, Limb.RightFoot]) {
      expect(at(0.8)[limb]!.y).toBeCloseTo(0.075, 3);
      expect(at(0.8)[limb]!.out).toBeLessThan(0);
      expect(at(1)[limb]!.weight).toBe(0);
    }
    // Nothing jumps from one moment to the next.
    for (let t = 0; t < 1; t += 0.01) {
      const a = at(t);
      const b = at(t + 0.01);
      a.forEach((l, i) => expect(Math.hypot(l.y - b[i]!.y, l.out - b[i]!.out), `limb ${i} at ${t.toFixed(2)}`).toBeLessThan(0.12));
    }
  });
});
