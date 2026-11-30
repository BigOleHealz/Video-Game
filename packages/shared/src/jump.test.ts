import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode, SPRINT_SPEED } from './movement';
import type { InputCommand } from './input';
import { JUMP_HEIGHT, JUMP_TICKS } from './jump';
import { VAULT_TICKS } from './swim';
import { CITY } from './world/city';
import { Predictor } from './prediction';
import { decode, encode, MessageType } from './net/codec';

beforeAll(() => initPhysics());

const EAST = -Math.PI / 2;
const NORTH = 0;
/** Running (or with `buttons`) the way the camera faces. */
const ahead = (yaw: number, buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: -1, yaw, buttons });
const still = (yaw: number, buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: 0, yaw, buttons });

/** A player on the mainland at (x, z): the cross street south of the spawn tower runs clear from x 4 to the seawall at x 43. */
function standing(x: number, z: number) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  let seq = 0;
  const inputs: InputCommand[] = [];
  const run = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
    for (let i = 0; i < ticks; i++) {
      const cmd = { seq: ++seq, ...input };
      inputs.push(cmd);
      sim.applyInput(1, cmd, TICK_DT);
    }
    return sim.players.get(1)!;
  };
  return { sim, run, inputs };
}

describe('jumping', () => {
  it('hops about half a metre and lands where it took off from, carrying the run', () => {
    const { sim, run } = standing(20, 32);
    run(ahead(EAST, Buttons.Sprint), 30);
    const x0 = sim.players.get(1)!.x;
    const y0 = sim.players.get(1)!.y;
    let p = run(ahead(EAST, Buttons.Sprint | Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Jump);
    let peak = 0;
    for (let i = 1; i < JUMP_TICKS; i++) {
      // Space stays held through the jump: only the press jumps.
      p = run(ahead(EAST, Buttons.Sprint | Buttons.Rise));
      peak = Math.max(peak, p.y);
    }
    expect(peak).toBeGreaterThan(JUMP_HEIGHT - 0.05);
    expect(peak).toBeLessThan(JUMP_HEIGHT + 0.01);
    expect(p.mode).toBeUndefined();
    expect(p.y).toBeCloseTo(y0, 5);
    // About a sprinting stride's worth of ground covered in the air.
    expect(p.x - x0).toBeGreaterThan(SPRINT_SPEED * JUMP_TICKS * TICK_DT * 0.8);
    // Holding Space after landing doesn't jump again.
    p = run(ahead(EAST, Buttons.Rise), 10);
    expect(p.mode).toBeUndefined();
    expect(p.y).toBeCloseTo(0, 5);
    sim.dispose();
  });

  it('jumps on the spot, and again once down', () => {
    const { sim, run } = standing(20, 32);
    let p = run(still(EAST, Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Jump);
    p = run(still(EAST, Buttons.Jump), 3);
    // A second press in the air does nothing.
    expect(p.move).toBe(4);
    p = run(still(EAST), JUMP_TICKS);
    expect(p.mode).toBeUndefined();
    expect(p).toMatchObject({ x: 20, z: 32 });
    p = run(still(EAST, Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Jump);
    sim.dispose();
  });

  it('at the seawall, heading for the water, goes over it into the bay', () => {
    // 1.2 m short of the mainland's east edge (x 43).
    const { sim, run } = standing(41.8, 32);
    let p = run(ahead(EAST, Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Vault);
    p = run(still(EAST), VAULT_TICKS);
    expect(p.mode).toBe(MoveMode.Swim);
    expect(p.x).toBeGreaterThan(43);
    sim.dispose();
  });

  it('carried into the seawall by a running jump, goes over it too', () => {
    // Too far back to vault at take-off; the run carries the jump to the wall.
    const { sim, run } = standing(36, 32);
    run(ahead(EAST, Buttons.Sprint), 18);
    let p = run(ahead(EAST, Buttons.Sprint | Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Jump);
    expect(p.x).toBeLessThan(43 - 1.6);
    // Over the wall before the jump would have landed: no stop at the rail, no push.
    for (let i = 0; i < JUMP_TICKS && p.mode === MoveMode.Jump; i++) p = run(ahead(EAST, Buttons.Sprint));
    expect(p.mode).toBe(MoveMode.Vault);
    p = run(ahead(EAST, Buttons.Sprint), VAULT_TICKS);
    expect(p.mode).toBe(MoveMode.Swim);
    sim.dispose();
  });

  it('along the seawall, just jumps', () => {
    const { sim, run } = standing(42.2, 32);
    run(ahead(NORTH), 10);
    const p = run(ahead(NORTH, Buttons.Jump));
    expect(p.mode).toBe(MoveMode.Jump);
    sim.dispose();
  });

  it('predicts the jump with no correction, and carries it over the wire', () => {
    const server = standing(20, 32);
    const client = new Simulation(CITY);
    client.setPlayer(1, { ...server.sim.players.get(1)! });
    const predictor = new Predictor(client, 1);
    const inputs: InputCommand[] = [];
    let seq = 0;
    const script = [...Array.from({ length: 20 }, () => ahead(EAST)), ahead(EAST, Buttons.Jump), ...Array.from({ length: JUMP_TICKS + 10 }, () => ahead(EAST))];
    for (const input of script) {
      const cmd = { seq: ++seq, ...input };
      inputs.push(cmd);
      predictor.apply(cmd);
    }
    // Acked before, during (rising and falling) and after the jump.
    for (const acked of [15, 23, 21 + Math.round(JUMP_TICKS * 0.75), 21 + JUMP_TICKS + 4]) {
      const fresh = standing(20, 32);
      for (const input of inputs.slice(0, acked)) fresh.sim.applyInput(1, input, TICK_DT);
      const mid = { ...fresh.sim.players.get(1)! };
      const before = { ...client.players.get(1)! };
      predictor.reconcile(mid, [], inputs[acked - 1]!.seq);
      expect(client.players.get(1)).toEqual(before);
      fresh.sim.dispose();
    }
    const jumper = { id: 7, x: 20, y: 0.4, z: 32, vx: 3.4, vz: 0, yaw: EAST, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false, mode: MoveMode.Jump, move: 6 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [jumper], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players[0]).toMatchObject({ mode: MoveMode.Jump, move: 6 });
    server.sim.dispose();
    client.dispose();
  });
});
