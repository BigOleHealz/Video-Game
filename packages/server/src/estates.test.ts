import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, ESTATES, estateAt, initPhysics, SAFE_RESTOCK_SECONDS, TICK_DT, type BlockLayout, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

// Lantern Point's two estates are in CITY.
const LAYOUT: BlockLayout = CITY;
const [PALAZZO, CASA] = ESTATES;

function setup() {
  const room = new Room(LAYOUT, { police: true });
  const id = room.addPlayer().id;
  const s = room.sim.players.get(id)!;
  const put = (x: number, z: number) => {
    Object.assign(s, { x, z, vx: 0, vz: 0 });
    room.sim.physics.placeCharacter(id, x, 0, z);
  };
  let seq = 0;
  const tick = (buttons = 0, moveZ = 0) => {
    room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ, yaw: 0, buttons } satisfies InputCommand]);
    room.step();
  };
  const press = () => {
    tick(0);
    tick(Buttons.Use);
  };
  const wait = (seconds: number) => {
    for (let i = 0; i < Math.round(seconds / TICK_DT); i++) tick();
  };
  const safe = (i: number) => room.estates.view()[i]!;
  return { room, id, s, put, press, wait, tick, safe };
}

describe('Estates', () => {
  it('has a door only for estates whose building is in the layout, each on open ground', () => {
    expect(new Room(CITY).estates.doors.map((d) => d.estate.id)).toEqual(['palazzo', 'casa']);
    const bare: BlockLayout = { ...CITY, buildings: CITY.buildings.filter((b) => !b.id.startsWith('estate-')) };
    expect(new Room(bare).estates.doors).toHaveLength(0);
    // The door and the step you come back out on are outside every footprint (Casa Luma's opens into its court).
    for (const door of new Room(CITY).estates.doors) {
      for (const p of [door, door.exit]) {
        expect(CITY.buildings.some((b) => Math.abs(p.x - b.x) < b.w / 2 && Math.abs(p.z - b.z) < b.d / 2)).toBe(false);
      }
    }
  });

  it('goes in at the front door and out again by the study door', () => {
    const { room, s, put, press } = setup();
    const door = room.estates.doors[1]!;
    put(door.x, door.z);
    press();
    expect(estateAt(s.x, s.z)).toBe(CASA);
    put(CASA!.exit.x, CASA!.exit.z);
    press();
    expect(estateAt(s.x, s.z)).toBeNull();
    expect(Math.hypot(s.x - door.exit.x, s.z - door.exit.z)).toBeLessThan(0.5);
  });

  it('cracks the safe for a player who keeps still, trips the silent alarm part way, and pays out', () => {
    const { room, id, put, press, wait, safe } = setup();
    const cash = room.economy.cash(id);
    put(CASA!.safe.pad.x, CASA!.safe.pad.z);
    press();
    expect(safe(1)).toMatchObject({ phase: 'cracking', cracker: id });
    wait(CASA!.crackSeconds * 0.65);
    expect(safe(1).alarm).toBe(true);
    expect(room.police.heat(id)).toBeGreaterThan(0);
    wait(CASA!.crackSeconds * 0.4);
    expect(safe(1)).toMatchObject({ phase: 'empty', cracker: 0 });
    expect(room.economy.cash(id)).toBe(cash + CASA!.cash);
    // Empty until restocked.
    press();
    expect(safe(1).phase).toBe('empty');
    wait(SAFE_RESTOCK_SECONDS + 1);
    expect(safe(1)).toMatchObject({ phase: 'ready', progress: 0 });
  });

  it('pauses while the cracker walks away, and loses the work if they are hurt or leave', () => {
    const { room, id, put, press, wait, tick, safe } = setup();
    put(PALAZZO!.safe.pad.x, PALAZZO!.safe.pad.z);
    press();
    wait(5);
    const done = safe(0).progress;
    expect(done).toBeGreaterThan(0.1);
    // Walk off: no progress while away.
    for (let i = 0; i < 30; i++) tick(0, 1);
    const away = safe(0).progress;
    wait(3);
    expect(safe(0).progress).toBe(away);
    expect(safe(0).cracker).toBe(id);
    // Back at the dial; then hurt.
    put(PALAZZO!.safe.pad.x, PALAZZO!.safe.pad.z);
    wait(1);
    expect(safe(0).progress).toBeGreaterThan(away);
    room.combat.hurt(id, 10, room.tick);
    wait(0.2);
    expect(safe(0)).toMatchObject({ phase: 'ready', progress: 0, cracker: 0 });
  });

  it('lets only one player work a safe at a time', () => {
    const { room, id, put, press, safe } = setup();
    put(CASA!.safe.pad.x, CASA!.safe.pad.z);
    press();
    const other = room.addPlayer().id;
    const o = room.sim.players.get(other)!;
    Object.assign(o, { x: CASA!.safe.pad.x + 0.5, z: CASA!.safe.pad.z });
    room.sim.physics.placeCharacter(other, o.x, 0, o.z);
    room.receiveInputs(other, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use }]);
    room.step();
    expect(safe(1).cracker).toBe(id);
  });
});
