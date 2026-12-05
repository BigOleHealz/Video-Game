import { describe, expect, it } from 'vitest';
import { MoveMode, REPEAT_COOLDOWN_TICKS, REPEAT_PAYOUT, MEDAL_PAYOUT, Medal, SKYDIVE_COURSES, type Simulation, type SkydiveStateMessage, type Wallet } from '@game/shared';
import { Skydive } from './skydive';

const course = SKYDIVE_COURSES[0]!;

type P = { x: number; y: number; z: number; mode: number; health?: number };

function setup() {
  const players = new Map<number, P>();
  const sim = { players } as unknown as Simulation;
  const paid: { id: number; amount: number; reason: string }[] = [];
  const wallet: Wallet = { cash: () => 0, pay: () => true, give: (id, amount, reason) => void paid.push({ id, amount, reason }) };
  const skydive = new Skydive(sim, wallet);
  const sent: { id: number; message: SkydiveStateMessage }[] = [];
  const flush = () => skydive.flush(players.keys(), (id, message) => sent.push({ id, message }));
  const add = (id: number) => {
    players.set(id, { x: 500, y: 0, z: 500, mode: MoveMode.Walk });
    skydive.join(id);
  };
  const put = (id: number, x: number, y: number, z: number, mode: number = MoveMode.Fall) => Object.assign(players.get(id)!, { x, y, z, mode });
  /** Flies a player through the course's gates from `tick` and lands them on the pad `landAfter` ticks after the last gate. */
  const run = (id: number, tick: number, landAfter = 120): number => {
    course.gates.forEach((g, i) => {
      put(id, g.x - g.nx * 2, g.y - g.ny * 2, g.z - g.nz * 2);
      skydive.step(tick + i * 30);
      put(id, g.x + g.nx * 2, g.y + g.ny * 2, g.z + g.nz * 2);
      skydive.step(tick + i * 30 + 1);
    });
    const end = tick + (course.gates.length - 1) * 30 + 1 + landAfter;
    put(id, course.pad.x, 0, course.pad.z, MoveMode.Walk);
    skydive.step(end);
    return end;
  };
  return { players, skydive, sent, flush, add, put, run, paid };
}

describe('Skydive (server)', () => {
  it('sends a newcomer the state once, then nothing until something changes', () => {
    const { add, flush, sent } = setup();
    add(1);
    flush();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ id: 1, message: { boardCourse: 0, board: [], you: { phase: 'idle', course: 0 } } });
    flush();
    expect(sent).toHaveLength(1);
  });

  it('tells only the flyer about their own run, and everyone on that course when its board changes', () => {
    const { add, run, skydive, flush, sent } = setup();
    add(1);
    add(2);
    flush();
    sent.length = 0;
    // Player 1 starts: only they hear of it.
    const g = course.gates[0]!;
    const players = (skydive as unknown as { sim: Simulation }).sim.players;
    Object.assign(players.get(1)!, { x: g.x, y: g.y + 2, z: g.z, mode: MoveMode.Fall });
    skydive.step(1);
    Object.assign(players.get(1)!, { x: g.x, y: g.y - 2, z: g.z });
    skydive.step(2);
    flush();
    expect(sent.map((s) => s.id)).toEqual([1]);
    expect(sent[0]!.message.you).toMatchObject({ phase: 'running', course: course.id, gate: 1 });
    sent.length = 0;
    // A finished run changes the board: everyone hears.
    run(1, 10);
    flush();
    expect(sent.map((s) => s.id).sort()).toEqual([1, 2]);
    expect(sent.find((s) => s.id === 2)!.message.board).toHaveLength(1);
  });

  it('pays a medal tier once, then a small repeat payout no more than once per cooldown', () => {
    const { add, run, paid } = setup();
    add(1);
    // A fast clean run: gold on the tiers' own clock.
    let t = 10;
    t = run(1, t, 1);
    const first = paid.splice(0);
    expect(first).toHaveLength(1);
    expect(first[0]!.amount).toBeGreaterThanOrEqual(MEDAL_PAYOUT[Medal.Bronze]);
    // The same medal again soon: a repeat, then nothing until the timer is up.
    t = run(1, t + 10, 1);
    expect(paid.splice(0)).toEqual([{ id: 1, amount: REPEAT_PAYOUT, reason: 'skydive repeat' }]);
    t = run(1, t + 10, 1);
    expect(paid).toHaveLength(0);
    run(1, t + REPEAT_COOLDOWN_TICKS, 1);
    expect(paid.splice(0)).toHaveLength(1);
  });

  it('pays nothing for a run that earns no medal, and drops a leaver', () => {
    const { add, run, paid, skydive } = setup();
    add(1);
    run(1, 10, 100_000);
    expect(paid).toHaveLength(0);
    skydive.remove(1);
    expect(skydive.race.board(1)).toEqual([]);
  });
});
