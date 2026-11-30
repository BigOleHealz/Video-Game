import { describe, expect, it } from 'vitest';
import { MessageType, SPRINT_GATES, type SprintStateMessage } from '@game/shared';
import { formatLap, nearSprintStart, sprintHud } from './sprint-ui';
import { gateOpacity, gateRoles } from './sprint-view';

const idle = { phase: 'idle' as const, gate: 0, startTick: 0, lastTime: 0, best: 0, rank: 0 };
const state = (you: Partial<SprintStateMessage['you']> = {}, board: SprintStateMessage['board'] = []): SprintStateMessage => ({ type: MessageType.SprintState, board, you: { ...idle, ...you } });

describe('formatLap', () => {
  it('reads minutes, seconds and tenths', () => {
    expect(formatLap(0)).toBe('0:00.0');
    expect(formatLap(30 * 65 + 15)).toBe('1:05.5');
    expect(formatLap(30 * 9)).toBe('0:09.0');
  });
});

describe('sprintHud', () => {
  it('says nothing away from the start when not racing', () => {
    expect(sprintHud(state(), 100, 1, false, true)).toBeNull();
    expect(sprintHud(null, 100, 1, true, true)).toBeNull();
  });

  it('invites you to start only when you drive up to the gate (regression: banner at the spawn on foot)', () => {
    expect(sprintHud(state(), 0, 1, true, true)!.title).toMatch(/drive through the gate to start/);
    expect(sprintHud(state(), 0, 1, true, false)).toBeNull();
    expect(sprintHud(state({ lastTime: 900, best: 900 }), 0, 1, true, false)).toBeNull();
  });

  it('runs the clock and the gate while racing', () => {
    const hud = sprintHud(state({ phase: 'running', gate: 2, startTick: 1000, best: 2400 }), 1000 + 30 * 12, 1, false, true)!;
    expect(hud.title).toBe('0:12.0   gate 2 of 4');
    expect(hud.lines[0]).toBe('Best 1:20.0');
  });

  it('shows the result just after finishing, and the board with "You" for yourself', () => {
    const s = state({ phase: 'finished', lastTime: 1800, best: 1800, rank: 1 }, [{ player: 7, time: 1800 }, { player: 3, time: 2000 }]);
    const hud = sprintHud(s, 5000, 7, false, true, true)!;
    expect(hud.title).toBe('Finished 1:00.0');
    expect(hud.lines).toEqual(['Best 1:00.0 · #1 in the room', '1. You  1:00.0', '2. Player 3  1:06.6']);
    // Driving away after the result has had its time.
    expect(sprintHud(s, 5000, 7, false, true, false)).toBeNull();
  });
});

describe('nearSprintStart and the gate colours', () => {
  it('knows the start gate', () => {
    expect(nearSprintStart(SPRINT_GATES[0]!.x, SPRINT_GATES[0]!.z)).toBe(true);
    expect(nearSprintStart(SPRINT_GATES[2]!.x, SPRINT_GATES[2]!.z)).toBe(false);
  });

  it('shows the start gold when idle, and the next gate green once racing', () => {
    expect(gateRoles(idle)).toEqual(['start', 'later', 'later', 'later', 'later']);
    expect(gateRoles({ ...idle, phase: 'running', gate: 3 })).toEqual(['taken', 'taken', 'taken', 'next', 'later']);
    expect(gateRoles({ ...idle, phase: 'finished', lastTime: 900 })[0]).toBe('start');
  });

  it('marks nothing in free roam until you use the course (regression: rings and beams everywhere)', () => {
    const shown = (you: SprintStateMessage['you'], near: boolean): boolean[] => gateRoles(you).map((r) => gateOpacity(r, near) > 0);
    expect(shown(idle, false)).toEqual([false, false, false, false, false]);
    expect(shown(idle, true)).toEqual([true, false, false, false, false]);
    expect(shown({ ...idle, phase: 'running', gate: 2 }, true)).toEqual([false, false, true, false, false]);
    expect(Math.max(...gateRoles({ ...idle, phase: 'running', gate: 2 }).map((r) => gateOpacity(r, false)))).toBeLessThanOrEqual(0.5);
  });
});
