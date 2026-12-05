import { describe, expect, it } from 'vitest';
import type { SkydiveStateMessage } from '@game/shared';
import { SKYDIVE_COURSES } from '@game/shared';
import { skydiveHud } from './skydive-ui';

const C = SKYDIVE_COURSES[0]!;

const state = (you: Partial<SkydiveStateMessage['you']>, board: SkydiveStateMessage['board'] = [], boardCourse = C.id): SkydiveStateMessage => ({
  type: 54,
  boardCourse,
  board,
  you: { phase: 'idle', course: 0, gate: 0, startTick: 0, misses: 0, core: 0, lastTime: 0, medal: 0, fail: 0, best: 0, rank: 0, ...you },
});

describe('skydiveHud', () => {
  it('says nothing until the player is near a start or on a run', () => {
    expect(skydiveHud(null, 0, 1)).toBeNull();
    expect(skydiveHud(state({}), 0, 1)).toBeNull();
  });

  it('shows no course banner near a start', () => {
    expect(skydiveHud(state({}, [{ player: 1, time: 150 }]), 0, 1)).toBeNull();
  });

  it('shows the clock and ring count while flying, then the landing', () => {
    expect(skydiveHud(state({ phase: 'running', course: C.id, gate: 1, startTick: 100 }), 190, 1)!.title).toBe(`0:03.0   ring 2 of ${C.gates.length}`);
    const landing = skydiveHud(state({ phase: 'running', course: C.id, gate: C.gates.length, startTick: 100, misses: 1 }), 190, 1)!;
    expect(landing.title).toContain('land on the pad');
    expect(landing.lines[0]).toContain('1 missed');
  });

  it('shows the result and the medal, and why a run ended', () => {
    const done = skydiveHud(state({ phase: 'finished', course: C.id, lastTime: 140, best: 140, medal: 3, rank: 1 }), 0, 1, true)!;
    expect(done.title).toBe(`${C.name}: 0:04.6 · Gold`);
    expect(skydiveHud(state({ phase: 'failed', course: C.id, fail: 2 }), 0, 1, true)!.title).toBe('You landed before the last ring');
    expect(skydiveHud(state({ phase: 'failed', course: C.id, fail: 2 }), 0, 1, false)).toBeNull();
  });
});
