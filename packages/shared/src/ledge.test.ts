import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { CITY } from './world/city';
import { Predictor } from './prediction';
import { LEDGE_TICKS, LedgeKind } from './ledge';
import { JUMP_TICKS } from './jump';
import { bridgesOf, toWorld, BRIDGE_PARAPET, PARAPET_HEIGHT } from './bridge';
import { decode, encode, MessageType, type PlayerSnapshot } from './net/codec';

beforeAll(() => initPhysics());

const EAST = -Math.PI / 2;
const still = (buttons = 0, yaw = EAST): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: 0, yaw, buttons });
const ahead = (buttons = 0, yaw = EAST): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: -1, yaw, buttons });

/**
 * A walker on the cross street south of the spawn tower (clear from x 4 to the seawall at x 43), facing east, with a
 * box `w` deep (along x), `h` high, its west face `gap` m in front of them.
 */
function facing(h: number, w: number, gap = 0.4) {
  const sim = new Simulation(CITY);
  const x = 8;
  const z = 32;
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: EAST, vehicle: 0 });
  const face = x + 0.3 + gap;
  sim.physics.addProp(9001, [{ x: face + w / 2, y: h / 2, z, hx: w / 2, hy: h / 2, hz: 3, yaw: 0 }]);
  let seq = 0;
  const run = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
    return sim.players.get(1)!;
  };
  return { sim, run, face };
}

describe('ledges', () => {
  it('Jump at a chest-high block climbs up onto it and stands on top', () => {
    const { run, face } = facing(1.4, 3);
    const p = run(still(Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Ledge);
    expect(p.side).toBe(LedgeKind.Onto);
    let highest = 0;
    for (let i = 1; i < LEDGE_TICKS[LedgeKind.Onto]; i++) highest = Math.max(highest, run(still()).y);
    expect(p.mode).toBeUndefined();
    expect(p.y).toBeCloseTo(1.4, 2);
    expect(highest).toBeLessThanOrEqual(1.4 + 1e-4);
    expect(p.x).toBeGreaterThan(face + 0.3);
    // Standing up there: walks on along the top without falling.
    run(ahead(), 20);
    expect(p.y).toBeCloseTo(1.4, 2);
    expect(p.mode).toBeUndefined();
  });

  it('something standing close behind a thin wall (a shelf inside a shop window): they come down just past the wall', () => {
    const { sim, run, face } = facing(1, 0.3);
    // A shelf 0.75 m behind the wall's far face, taller than they could see over.
    sim.physics.addProp(9002, [{ x: face + 0.3 + 0.75 + 0.2, y: 1, z: 32, hx: 0.2, hy: 1, hz: 3, yaw: 0 }]);
    const p = run(still(Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Ledge);
    expect(p.side).toBe(LedgeKind.Over);
    run(still(), LEDGE_TICKS[LedgeKind.Over] + 20);
    expect(p.x).toBeGreaterThan(face + 0.3 + 0.25);
    expect(p.x).toBeLessThan(face + 0.3 + 0.75 - 0.25);
    expect(p.y).toBeCloseTo(0, 1);
  });

  it('a thin waist-high wall is vaulted: over the top and down on the far side, still on their feet', () => {
    const { run, face } = facing(1, 0.3);
    const p = run(still(Buttons.Jump));
    expect(p.side).toBe(LedgeKind.Over);
    let highest = 0;
    for (let i = 1; i < LEDGE_TICKS[LedgeKind.Over]; i++) highest = Math.max(highest, run(still()).y);
    expect(highest).toBeGreaterThan(1);
    expect(p.mode).toBe(MoveMode.Fall);
    run(still(), 30);
    expect(p.mode).toBeUndefined();
    expect(p.y).toBeCloseTo(0, 2);
    expect(p.x).toBeGreaterThan(face + 0.3 + 0.3);
    expect(p.down).toBeFalsy();
  });

  it('a thin wall too high to vault is climbed over, more slowly', () => {
    const { run } = facing(1.9, 0.3);
    const p = run(still(Buttons.Jump));
    expect(p.side).toBe(LedgeKind.ClimbOver);
    run(still(), LEDGE_TICKS[LedgeKind.ClimbOver] + 40);
    expect(p.mode).toBeUndefined();
    expect(p.y).toBeCloseTo(0, 2);
  });

  it('too low, too high or too far away is an ordinary jump', () => {
    for (const [h, gap] of [[0.3, 0.3], [2.8, 0.3], [1.2, 1.6]] as const) {
      const { run } = facing(h, 3, gap);
      expect(run(still(Buttons.Jump)).mode).toBe(MoveMode.Jump);
    }
  });

  it('jumping while running at a wall grabs it in the air', () => {
    const { run } = facing(1.7, 3, 3);
    run(ahead(Buttons.Sprint), 12);
    let p = run(ahead(Buttons.Sprint | Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Jump);
    for (let i = 0; i < JUMP_TICKS && p.mode === MoveMode.Jump; i++) p = run(ahead(Buttons.Sprint));
    expect(p.mode).toBe(MoveMode.Ledge);
    run(still(), 40);
    expect(p.y).toBeCloseTo(1.7, 2);
  });

  it('goes over a drawbridge\'s parapet and drops into the bay, swimming, unhurt', () => {
    const sim = new Simulation(CITY);
    const b = bridgesOf(CITY.lands)[0]!;
    // On the deck of a fixed span, against the west (local -x) parapet, facing out over it.
    const lz = b.north + (b.openNorth - b.north) * 0.5;
    const [x, z] = toWorld(b, b.x - b.width / 2 + BRIDGE_PARAPET + 0.35, lz);
    const y = sim.physics.slopeAt(x, z)!;
    expect(y).toBeGreaterThan(1);
    const [ox, oz] = toWorld(b, -1, 0);
    const yaw = Math.atan2(-(ox - toWorld(b, 0, 0)[0]), -(oz - toWorld(b, 0, 0)[1]));
    sim.setPlayer(1, { x, y, z, vx: 0, vz: 0, yaw, vehicle: 0 });
    let seq = 0;
    const run = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
      for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      return sim.players.get(1)!;
    };
    const p = run(still(Buttons.Jump, yaw));
    expect(p.mode).toBe(MoveMode.Ledge);
    // Its top, and the feet clear it by a hand.
    expect(p.ledge!.top).toBeCloseTo(y + PARAPET_HEIGHT + 0.1, 1);
    run(still(0, yaw), 120);
    expect(p.mode).toBe(MoveMode.Swim);
    expect(p.down).toBeFalsy();
    // Out past the bridge's side.
    const outward = (p.x - x) * (ox - toWorld(b, 0, 0)[0]) + (p.z - z) * (oz - toWorld(b, 0, 0)[1]);
    expect(outward).toBeGreaterThan(1);
  });

  it('prediction replays a climb from a snapshot taken partway, as the server runs it', () => {
    const server = facing(1.4, 3);
    const sim = new Simulation(CITY);
    sim.physics.addProp(9001, [{ x: server.face + 1.5, y: 0.7, z: 32, hx: 1.5, hy: 0.7, hz: 3, yaw: 0 }]);
    const predictor = new Predictor(sim, 1);
    predictor.reconcile({ ...server.sim.players.get(1)! }, [], 0);
    const inputs = [still(Buttons.Jump), ...Array<Omit<InputCommand, 'seq'>>(40).fill(still())];
    let seq = 0;
    let mid: { state: PlayerSnapshot; seq: number } | null = null;
    for (const input of inputs) {
      const cmd = { seq: ++seq, ...input };
      predictor.apply(cmd);
      server.sim.applyInput(1, cmd, TICK_DT);
      if (seq === 10) {
        // As the wire carries it.
        const s = server.sim.players.get(1)!;
        const snap: PlayerSnapshot = { id: 1, x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, yaw: s.yaw, vehicle: 0, health: 100, weapon: 0, ammo: 0, reloading: false, down: false, mode: s.mode!, move: s.move!, side: s.side!, ledge: s.ledge! };
        const out = decode(encode({ type: MessageType.Snapshot, tick: 5, ack: 0, players: [snap], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
        if (out.type !== MessageType.Snapshot) throw new Error('not a snapshot');
        mid = { state: out.players[0]!, seq };
      }
    }
    expect(mid!.state.mode).toBe(MoveMode.Ledge);
    expect(mid!.state.ledge).toBeDefined();
    const m = mid!.state;
    predictor.reconcile({ x: m.x, y: m.y, z: m.z, vx: m.vx, vz: m.vz, yaw: m.yaw, vehicle: 0, mode: m.mode!, move: m.move!, side: m.side!, ledge: m.ledge! }, [], mid!.seq);
    const s = server.sim.players.get(1)!;
    const c = predictor.state!;
    expect(c.mode).toBe(s.mode);
    expect(c.x).toBeCloseTo(s.x, 4);
    expect(c.y).toBeCloseTo(s.y, 4);
    expect(c.z).toBeCloseTo(s.z, 4);
  });

  it('the wire carries a ledge move only while climbing', () => {
    const base: PlayerSnapshot = { id: 1, x: 1, y: 0, z: 2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false };
    const ledge = { x: Math.fround(3.25), z: Math.fround(-7.5), top: Math.fround(1.35), reach: Math.fround(0.45) };
    const players: PlayerSnapshot[] = [{ ...base }, { ...base, id: 2, mode: MoveMode.Ledge, move: 9, side: LedgeKind.Over, ledge }, { ...base, id: 3 }];
    const out = decode(encode({ type: MessageType.Snapshot, tick: 5, ack: 0, players, vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (out.type !== MessageType.Snapshot) throw new Error('not a snapshot');
    expect(out.players[0]!.ledge).toBeUndefined();
    expect(out.players[1]).toMatchObject({ mode: MoveMode.Ledge, move: 9, side: LedgeKind.Over, ledge });
    expect(out.players[2]!.id).toBe(3);
  });
});
