import { describe, expect, it } from 'vitest';
import type { SkydiveStateMessage } from '@game/shared';
import { skydiveHud } from './skydive-ui';

const state = (you: Partial<SkydiveStateMessage['you']>, board: SkydiveStateMessage['board'] = [], boardCourse = 1): SkydiveStateMessage => ({
  type: 54,
  boardCourse,
  board,
  you: { phase: 'idle', course: 0, gate: 0, startTick: 0, misses: 0, core: 0, lastTime: 0, medal: 0, fail: 0, best: 0, rank: 0, ...you },
});

describe('skydiveHud', () => {
  it('says nothing until the player is near a start or on a run', () => {
    expect(skydiveHud(null, 0, 1, 1)).toBeNull();
    expect(skydiveHud(state({}), 0, 1, 0)).toBeNull();
  });

  it('invites the player near a start without naming a key', () => {
    const hud = skydiveHud(state({}, [{ player: 1, time: 150 }]), 0, 1, 1)!;
    expect(hud.title).toContain('Maravela Hop');
    expect(hud.lines.join(' ')).toContain('first ring');
    expect(hud.lines).toContain('1. You  0:05.0');
    expect(JSON.stringify(hud)).not.toMatch(/\b(Space|Shift|Enter)\b/);
  });

  it('shows the clock and ring count while flying, then the landing', () => {
    expect(skydiveHud(state({ phase: 'running', course: 1, gate: 1, startTick: 100 }), 190, 1, 1)!.title).toBe('0:03.0   ring 2 of 3');
    const landing = skydiveHud(state({ phase: 'running', course: 1, gate: 3, startTick: 100, misses: 1 }), 190, 1, 1)!;
    expect(landing.title).toContain('land on the pad');
    expect(landing.lines[0]).toContain('1 missed');
  });

  it('shows the result and the medal, and why a run ended', () => {
    const done = skydiveHud(state({ phase: 'finished', course: 1, lastTime: 140, best: 140, medal: 3, rank: 1 }), 0, 1, 0, true)!;
    expect(done.title).toBe('Maravela Hop: 0:04.6 · Gold');
    expect(skydiveHud(state({ phase: 'failed', course: 1, fail: 2 }), 0, 1, 0, true)!.title).toBe('You landed before the last ring');
    expect(skydiveHud(state({ phase: 'failed', course: 1, fail: 2 }), 0, 1, 0, false)).toBeNull();
  });
});
