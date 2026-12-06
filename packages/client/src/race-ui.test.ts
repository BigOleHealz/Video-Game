import { describe, expect, it } from 'vitest';
import { RACE_ROUTES, RacePhase, type RaceStateMessage } from '@game/shared';
import { raceHud, raceKeysLine } from './race-ui';
import { raceDraws } from './races-view';

const base: RaceStateMessage = { type: 52, route: 0, phase: RacePhase.Running, wait: 0, goTick: 100, gate: 2, lap: 1, place: 2, racers: 4, penalty: 0, finish: 0, cash: 0, best: 0, results: [] };

describe('race overlay', () => {
  it('says nothing when not racing', () => {
    expect(raceHud(null, 0, 1)).toBeNull();
    expect(raceHud({ ...base, phase: RacePhase.Idle }, 0, 1)).toBeNull();
  });
  it('shows the lobby wait and the countdown', () => {
    expect(raceHud({ ...base, phase: RacePhase.Lobby, wait: 300, racers: 1 }, 0, 1)!.title).toContain('starts in 10');
    expect(raceHud({ ...base, phase: RacePhase.Countdown, wait: 45 }, 0, 1)!.title).toBe('2');
  });
  it('shows clock, place, lap and gate while running, and offers reset only on the ground or sea', () => {
    const h = raceHud(base, 100 + 30 * 12, 1)!;
    expect(h.title).toContain('0:12.0');
    expect(h.title).toContain('2nd of 4');
    expect(h.title).toContain('lap 1/2');
    expect(h.title).toContain('gate 3/');
    expect(h.canReset).toBe(true);
    const air = RACE_ROUTES.findIndex((r) => r.class === 'air');
    expect(raceHud({ ...base, route: air }, 200, 1)!.canReset).toBe(false);
  });
  it('shows the results board with You and the pay', () => {
    const h = raceHud({ ...base, phase: RacePhase.Done, finish: 1800, cash: 500, results: [{ player: 3, time: 1700 }, { player: 1, time: 1800 }, { player: 2, time: 0 }] }, 0, 1)!;
    expect(h.title).toContain('1:00.0');
    expect(h.lines).toContain('Paid $500');
    expect(h.lines).toContain('2. You  1:00.0');
    expect(h.lines).toContain('3. Player 2  DNF');
  });
  it('names the keys on desktop and leaves them to the panel buttons on touch (#960)', () => {
    const running = raceHud(base, 200, 1);
    expect(raceKeysLine(running, RacePhase.Running, false)).toBe('Reset (T) · Quit (Backspace)');
    expect(raceKeysLine(running, RacePhase.Running, true)).toBeNull();
    const lobby = raceHud({ ...base, phase: RacePhase.Lobby, wait: 300 }, 0, 1);
    expect(raceKeysLine(lobby, RacePhase.Lobby, false)).toBe('Quit (Backspace)');
    expect(raceKeysLine(raceHud({ ...base, phase: RacePhase.Done }, 0, 1), RacePhase.Done, false)).toBeNull();
    expect(raceKeysLine(null, undefined, false)).toBeNull();
  });
});

describe('race rings', () => {
  it('draws the start line before the race, the next three gates during it, and nothing after', () => {
    expect(raceDraws({ ...base, phase: RacePhase.Lobby }).map((d) => d.style)).toEqual(['start', 'later']);
    expect(raceDraws(base).map((d) => d.style)).toEqual(['next', 'later', 'later']);
    expect(raceDraws({ ...base, phase: RacePhase.Done })).toEqual([]);
    expect(raceDraws(null)).toEqual([]);
  });
  it('lights the finish on the last gate and stops there', () => {
    const route = RACE_ROUTES[0]!;
    const total = route.waypoints.length * route.laps;
    const d = raceDraws({ ...base, gate: total - 1 });
    expect(d.map((x) => x.style)).toEqual(['finish']);
  });
});
