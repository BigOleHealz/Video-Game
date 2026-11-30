import { describe, expect, it } from 'vitest';
import { ROAD_WIDTH, STREETS_Z, AVENUES_X } from '../world/mainland';
import { SPRINT_BOARD_SIZE, SPRINT_GATES, SPRINT_GATE_RADIUS, SPRINT_LIMIT_TICKS, SprintRace, type SprintPlayer } from './rules';

const at = (id: number, gate: number, inVehicle = true): SprintPlayer => ({ id, x: SPRINT_GATES[gate]!.x, z: SPRINT_GATES[gate]!.z, inVehicle });
const far: Omit<SprintPlayer, 'id'> = { x: 500, z: 500, inVehicle: true };

/** Drives one player through the whole course, a second apart, from `tick`; returns the tick they finish on. */
function drive(race: SprintRace, id: number, tick: number, lap = 600): number {
  race.step(tick, [at(id, 0)]);
  race.step(tick + 30, [{ id, ...far }]);
  let t = tick;
  for (let g = 1; g < SPRINT_GATES.length; g++) {
    t = tick + (lap * g) / (SPRINT_GATES.length - 1);
    race.step(t, [at(id, g)]);
  }
  return t;
}

describe('Marina Sprint course', () => {
  it('runs along streets and avenues of the grid, with every gate on a crossing', () => {
    for (const g of SPRINT_GATES) {
      expect(AVENUES_X).toContain(g.x);
      expect(STREETS_Z).toContain(g.z);
    }
    expect(SPRINT_GATES).toHaveLength(5);
    expect(SPRINT_GATE_RADIUS).toBeLessThan(ROAD_WIDTH);
    // Consecutive gates are on one straight road and clear of each other.
    for (let i = 1; i < SPRINT_GATES.length; i++) {
      const a = SPRINT_GATES[i - 1]!;
      const b = SPRINT_GATES[i]!;
      expect(a.x === b.x || a.z === b.z).toBe(true);
      expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(SPRINT_GATE_RADIUS * 2);
    }
  });
});

describe('SprintRace', () => {
  it('starts the clock at the first gate, takes the gates in order, and records the time', () => {
    const race = new SprintRace();
    race.step(100, [at(1, 0)]);
    expect(race.runOf(1)).toMatchObject({ phase: 'running', gate: 1, startTick: 100 });
    race.step(130, [{ id: 1, ...far }]);
    // Skipping ahead to the last gate counts for nothing.
    race.step(200, [at(1, 4)]);
    expect(race.runOf(1).gate).toBe(1);
    for (let g = 1; g < 4; g++) {
      race.step(200 + g * 50, [at(1, g)]);
      expect(race.runOf(1).gate).toBe(g + 1);
    }
    race.step(1000, [at(1, 4)]);
    expect(race.runOf(1)).toMatchObject({ phase: 'finished', lastTime: 900 });
    expect(race.bestOf(1)).toBe(900);
    expect(race.rankOf(1)).toBe(1);
  });

  it('does not start on foot, and starts once per pass through the gate', () => {
    const race = new SprintRace();
    race.step(10, [at(1, 0, false)]);
    expect(race.runOf(1).phase).toBe('idle');
    race.step(20, [at(1, 0)]);
    expect(race.runOf(1).startTick).toBe(20);
    // Sitting in the gate does not restart the clock.
    race.step(40, [at(1, 0)]);
    expect(race.runOf(1).startTick).toBe(20);
  });

  it('abandons the run when the player gets out or takes too long, and lets them start again', () => {
    const race = new SprintRace();
    race.step(0, [at(1, 0)]);
    race.step(30, [{ id: 1, x: 10, z: 27, inVehicle: false }]);
    expect(race.runOf(1).phase).toBe('abandoned');
    race.step(60, [{ id: 1, ...far }]);
    race.step(90, [at(1, 0)]);
    expect(race.runOf(1).phase).toBe('running');
    race.step(90 + SPRINT_LIMIT_TICKS + 1, [{ id: 1, ...far }]);
    expect(race.runOf(1).phase).toBe('abandoned');
    expect(race.bestOf(1)).toBe(0);
    expect(race.rankOf(1)).toBe(0);
  });

  it('keeps each player\'s best, fastest first, and only the top few', () => {
    const race = new SprintRace();
    let tick = 0;
    for (let id = 1; id <= SPRINT_BOARD_SIZE + 2; id++) {
      tick = drive(race, id, tick + 100, 600 + id * 10);
    }
    const board = race.board();
    expect(board).toHaveLength(SPRINT_BOARD_SIZE);
    expect(board.map((e) => e.player)).toEqual([1, 2, 3, 4, 5]);
    expect(board[0]!.time).toBeLessThan(board[1]!.time);
    // A slower lap does not replace a better time; a faster one does.
    const revision = race.boardRevision;
    drive(race, 1, tick + 5000, 900);
    expect(race.bestOf(1)).toBe(610);
    expect(race.boardRevision).toBe(revision);
    drive(race, 1, tick + 9000, 300);
    expect(race.bestOf(1)).toBe(300);
    expect(race.boardRevision).toBeGreaterThan(revision);
  });

  it('forgets a player who leaves, and reports who changed', () => {
    const race = new SprintRace();
    race.step(0, [at(1, 0)]);
    expect([...race.takeChanged()]).toEqual([1]);
    expect(race.takeChanged().size).toBe(0);
    drive(race, 2, 100);
    expect(race.board().map((e) => e.player)).toEqual([2]);
    const revision = race.boardRevision;
    race.remove(2);
    expect(race.board()).toEqual([]);
    expect(race.boardRevision).toBe(revision + 1);
    expect(race.runOf(2).phase).toBe('idle');
  });
});
