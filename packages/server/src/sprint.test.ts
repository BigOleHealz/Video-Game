import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, MAINLAND, SPRINT_GATES, type Simulation, type SprintStateMessage } from '@game/shared';
import { Room } from './room';
import { Sprint } from './sprint';

beforeAll(() => initPhysics());

type P = { x: number; z: number; vehicle: number };

function setup() {
  const players = new Map<number, P>();
  const sim = { players } as unknown as Simulation;
  const sprint = new Sprint(sim);
  const sent: { id: number; message: SprintStateMessage }[] = [];
  const flush = () => sprint.flush(players.keys(), (id, message) => sent.push({ id, message }));
  const add = (id: number) => {
    players.set(id, { x: 500, z: 500, vehicle: 0 });
    sprint.join(id);
  };
  const put = (id: number, gate: number, vehicle = 1) => Object.assign(players.get(id)!, { x: SPRINT_GATES[gate]!.x, z: SPRINT_GATES[gate]!.z, vehicle });
  return { players, sprint, sent, flush, add, put };
}

describe('Sprint (server)', () => {
  it('sends a newcomer the board once, then nothing until something changes', () => {
    const { add, flush, sent } = setup();
    add(1);
    flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ id: 1, message: { board: [], you: { phase: 'idle' } } });
    flush();
    expect(sent).toHaveLength(1);
  });

  it('tells only the racer about their own run, and everyone when the board changes', () => {
    const { add, put, sprint, flush, sent } = setup();
    add(1);
    add(2);
    flush();
    sent.length = 0;
    put(1, 0);
    sprint.step(100);
    flush();
    expect(sent.map((m) => m.id)).toEqual([1]);
    expect(sent[0]!.message.you).toMatchObject({ phase: 'running', gate: 1, startTick: 100 });
    sent.length = 0;
    // Drive the rest of the course: the finish changes the board, so both players hear.
    for (let g = 1; g < SPRINT_GATES.length; g++) {
      put(1, g);
      sprint.step(100 + g * 200);
    }
    flush();
    expect(sent.map((m) => m.id).sort()).toEqual([1, 2]);
    const mine = sent.find((m) => m.id === 1)!.message;
    expect(mine).toMatchObject({ board: [{ player: 1, time: 800 }], you: { phase: 'finished', lastTime: 800, best: 800, rank: 1 } });
    expect(sent.find((m) => m.id === 2)!.message.you).toMatchObject({ phase: 'idle', rank: 0 });
  });

  it('does not count players on foot, and drops a leaver from the board', () => {
    const { add, put, sprint, flush, sent, players } = setup();
    add(1);
    add(2);
    put(1, 0, 0);
    sprint.step(10);
    expect(sprint.race.runOf(1).phase).toBe('idle');
    put(2, 0);
    sprint.step(20);
    for (let g = 1; g < SPRINT_GATES.length; g++) {
      put(2, g);
      sprint.step(20 + g * 100);
    }
    flush();
    expect(sprint.race.board()).toHaveLength(1);
    sent.length = 0;
    players.delete(2);
    sprint.remove(2);
    flush();
    expect(sprint.race.board()).toHaveLength(0);
    expect(sent.at(-1)!.message.board).toEqual([]);
  });

  it('keeps each room\'s race to itself', () => {
    const a = setup();
    const b = setup();
    a.add(1);
    a.put(1, 0);
    a.sprint.step(1);
    expect(a.sprint.race.runOf(1).phase).toBe('running');
    expect(b.sprint.race.runOf(1).phase).toBe('idle');
  });
});

describe('Sprint in a Room', () => {
  it('times a driver through the five gates and puts them on the board, per room', () => {
    const room = new Room(MAINLAND);
    const other = new Room(MAINLAND);
    const p = room.addPlayer();
    const car = room.sim.vehicles.get(1)!;
    car.driver = p.id;
    const at = (gate: number) => {
      const g = SPRINT_GATES[gate]!;
      Object.assign(car, { x: g.x, z: g.z, vx: 0, vz: 0 });
      room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: g.x, y: 0, z: g.z, vx: 0, vz: 0, vehicle: car.id });
      room.step();
    };
    at(0);
    expect(room.sprint.race.runOf(p.id).phase).toBe('running');
    for (let g = 1; g < SPRINT_GATES.length; g++) at(g);
    const run = room.sprint.race.runOf(p.id);
    expect(run.phase).toBe('finished');
    expect(run.lastTime).toBeGreaterThan(0);
    expect(room.sprint.race.board()).toEqual([{ player: p.id, time: run.lastTime }]);
    // Another room's leaderboard is untouched.
    expect(other.sprint.race.board()).toEqual([]);
    room.removePlayer(p.id);
    expect(room.sprint.race.board()).toEqual([]);
  });
});
