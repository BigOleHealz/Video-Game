import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { FALL_HARM, fallDamage, fallDistance, HARD_LANDING } from './fall';
import { onLand } from './world/block';
import { JUMP_TICKS } from './jump';
import { CLUB_DECK, CLUB_FIXTURES, CLUB_POOL, CLUB_POOL_SURFACE, fixtureBase } from './leisure/beach-club';
import { SWIM_DRAFT } from './swim';
import { gladesBedY } from './world/glades-bank';
import { WATER_LEVEL } from './water';
import { CITY } from './world/city';
import { bridgesOf, deckHeight } from './bridge';
import { Predictor } from './prediction';
import { decode, encode, MessageType } from './net/codec';

beforeAll(() => initPhysics());

const WEST = Math.PI / 2;
const EAST = -Math.PI / 2;
const ahead = (yaw: number, buttons = 0): Omit<InputCommand, 'seq'> => ({ moveX: 0, moveZ: -1, yaw, buttons });

/** The Beach Club's back bar: a shelf unit 2.9 m tall on the deck's west side, with nothing but sand to its west. */
const SHELF = CLUB_FIXTURES.find((f) => f.kind === 'shelf')!;
const SHELF_TOP = fixtureBase(SHELF) + SHELF.h;

function standing(x: number, y: number, z: number) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x, y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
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

describe('falling', () => {
  it("set down over a deep Sawgrass Island gator hole, drops in rather than standing on the water (it used to hover at 0)", () => {
    // A pond 1.2 m deep: its bed is a wading slope (water.ts beachGround), which once counted as somewhere to stand.
    const bed = gladesBedY(1701, -1351);
    expect(bed).toBeLessThan(WATER_LEVEL - 1);
    const { run } = standing(1701, 0, -1351);
    let me = run(ahead(0), 2);
    for (let i = 0; i < 120; i++) me = run({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 });
    expect(me.y).toBeLessThan(WATER_LEVEL - 0.9);
    expect(me.y).toBeGreaterThan(bed - 0.3);
  });

  it('walks off the top of the back bar, falls under gravity and lands on the sand (it used to hang in the air)', () => {
    const { sim, run } = standing(SHELF.x, SHELF_TOP, SHELF.z);
    let me = run(ahead(WEST));
    expect(me.y).toBeCloseTo(SHELF_TOP, 2);
    let start = -1;

    for (let i = 0; i < 90 && me.mode !== MoveMode.Fall; i++) me = run(ahead(WEST));
    expect(me.mode).toBe(MoveMode.Fall);
    const top = me.y;
    // The drop follows the arc from where they left the shelf.
    for (let t = 1; t <= 10; t++) {
      me = run(ahead(WEST));
      expect(me.mode).toBe(MoveMode.Fall);
      expect(me.move).toBe(t);
      expect(me.y).toBeCloseTo(top - fallDistance(t), 4);
    }
    for (let i = 0; i < 60 && me.mode === MoveMode.Fall; i++) {
      me = run(ahead(WEST));
      start = i;
    }
    expect(start).toBeGreaterThan(0);
    expect(me.mode).toBeUndefined();
    expect(me.y).toBeCloseTo(0, 3);
    // Still running once down.
    const x = me.x;
    me = run(ahead(WEST), 10);
    expect(me.x).toBeLessThan(x - 0.5);
    expect(me.y).toBeCloseTo(0, 3);
    sim.dispose();
  });

  it("doesn't fall walking along level ground, up the deck's edge or across it", () => {
    const { sim, run } = standing(38.5, 0, -206);
    for (let i = 0; i < 150; i++) {
      const me = run(ahead(EAST));
      expect(me.mode).toBeUndefined();
    }
    expect(sim.players.get(1)!.y).toBeCloseTo(CLUB_DECK.y, 2);
    sim.dispose();
  });

  it("wading down a beach into the bay never counts as a fall (the slope has no collider)", () => {
    const { sim, run } = standing(72, 0, -240);
    for (let i = 0; i < 240; i++) {
      const me = run(ahead(EAST));
      expect(me.mode === MoveMode.Fall).toBe(false);
      if (me.mode === MoveMode.Swim) break;
    }
    expect(sim.players.get(1)!.mode).toBe(MoveMode.Swim);
    sim.dispose();
  });

  it("walking up a bridge's ramp onto its raised deck never counts as a fall (the walk stands people on its profile)", () => {
    const bridges = bridgesOf(CITY.lands);
    const b = bridges[0]!;
    const { sim, run } = standing(b.x, 0, b.south - 0.5);
    let top = 0;
    for (let i = 0; i < 30 * 60 && sim.players.get(1)!.z > b.openSouth + 2; i++) {
      const me = run(ahead(0));
      expect(me.mode === MoveMode.Fall).toBe(false);
      top = Math.max(top, me.y);
    }
    const me = sim.players.get(1)!;
    expect(me.z).toBeLessThan(b.openSouth + 2.5);
    expect(me.y).toBeCloseTo(deckHeight(bridges, me.x, me.z)!, 1);
    expect(top).toBeGreaterThan(2);
    sim.dispose();
  });

  it('a jump off a ledge comes down to the ground below, not to the height it took off from', () => {
    const { sim, run } = standing(SHELF.x, SHELF_TOP, SHELF.z);
    run(ahead(WEST), 4);
    let me = run(ahead(WEST, Buttons.Jump));
    expect(me.mode).toBe(MoveMode.Jump);
    me = run(ahead(WEST), JUMP_TICKS + 40);
    expect(me.mode).toBeUndefined();
    expect(me.y).toBeCloseTo(0, 3);
    sim.dispose();
  });

  it('predicts the fall with no correction, and carries it over the wire', () => {
    const server = standing(SHELF.x, SHELF_TOP, SHELF.z);
    const client = new Simulation(CITY);
    client.setPlayer(1, { ...server.sim.players.get(1)! });
    const predictor = new Predictor(client, 1);
    const inputs: InputCommand[] = [];
    let seq = 0;
    for (let i = 0; i < 50; i++) {
      const cmd = { seq: ++seq, ...ahead(WEST) };
      inputs.push(cmd);
      predictor.apply(cmd);
    }
    // Acked on the shelf, in the air and after landing.
    for (const acked of [3, 12, 18, 45]) {
      const fresh = standing(SHELF.x, SHELF_TOP, SHELF.z);
      for (const input of inputs.slice(0, acked)) fresh.sim.applyInput(1, input, TICK_DT);
      const mid = { ...fresh.sim.players.get(1)! };
      const before = { ...client.players.get(1)! };
      predictor.reconcile(mid, [], inputs[acked - 1]!.seq);
      expect(client.players.get(1)).toEqual(before);
      fresh.sim.dispose();
    }
    const faller = { id: 7, x: 40, y: 1.5, z: -199, vx: -3.4, vz: 0, yaw: WEST, vehicle: 0, health: 100, weapon: 0, ammo: 30, reloading: false, down: false, mode: MoveMode.Fall, move: 9 };
    const decoded = decode(encode({ type: MessageType.Snapshot, tick: 1, ack: 1, players: [faller], vehicles: [], chunks: [], shots: [], blasts: [], peds: [] }));
    if (decoded.type !== MessageType.Snapshot) throw new Error('wrong type');
    expect(decoded.players[0]).toMatchObject({ mode: MoveMode.Fall, move: 9 });
    server.sim.dispose();
    client.dispose();
  });
});

describe('hard landings', () => {
  /** Someone dropped from `height` m over (x, z), falling from rest. */
  function drop(x: number, z: number, height: number) {
    const { sim, run } = standing(x, height, z);
    const p = sim.players.get(1)!;
    p.mode = MoveMode.Fall;
    p.move = 0;
    p.side = 0;
    const landings: number[] = [];
    sim.onHardLanding = (_id, d) => landings.push(d);
    let me = p;
    for (let i = 0; i < 120 && (i === 0 || me.mode === MoveMode.Fall); i++) me = run({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 });
    return { me, landings, sim };
  }
  const street = { x: CITY.spawn.x, z: CITY.spawn.z };

  it('lands on their feet from a drop under HARD_LANDING', () => {
    const { me, landings, sim } = drop(street.x, street.z, HARD_LANDING - 0.5);
    expect(me.mode).toBeUndefined();
    expect(me.down).toBeFalsy();
    expect(landings).toEqual([]);
    sim.dispose();
  });

  it('is knocked down from a higher drop, and the server hears how far they fell', () => {
    const { me, landings, sim } = drop(street.x, street.z, 9);
    expect(me.mode).toBeUndefined();
    expect(me.y).toBeCloseTo(0, 3);
    expect(me.down).toBe(true);
    expect(landings).toHaveLength(1);
    expect(landings[0]).toBeCloseTo(9, 1);
    sim.dispose();
  });

  it('comes down in the bay without a knockdown', () => {
    // Open water south of the Isla Larga highway (z -21..3).
    const bay = { x: 120, z: 40 };
    expect(onLand(CITY, bay.x, bay.z)).toBe(false);
    const { landings, sim } = drop(bay.x, bay.z, 9);
    expect(landings).toEqual([]);
    sim.dispose();
  });

  it("comes down in the Beach Club pool's deep end swimming, without a knockdown", () => {
    const { me, landings, sim } = drop(CLUB_POOL.x, CLUB_POOL.z + CLUB_POOL.d / 2 - 1, 9);
    expect(me.mode).toBe(MoveMode.Swim);
    expect(me.y).toBeCloseTo(CLUB_POOL_SURFACE - SWIM_DRAFT, 2);
    expect(me.down).toBeFalsy();
    expect(landings).toEqual([]);
    sim.dispose();
  });

  it('hurts from FALL_HARM up, and a five-storey drop is lethal', () => {
    expect(fallDamage(FALL_HARM)).toBe(0);
    expect(fallDamage(8)).toBeGreaterThan(20);
    expect(fallDamage(8)).toBeLessThan(50);
    expect(fallDamage(17)).toBeGreaterThanOrEqual(100);
  });
});
