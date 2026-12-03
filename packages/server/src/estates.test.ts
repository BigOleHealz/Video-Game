import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CASA_POOL, CASA_UPPER_FLOOR, CITY, ESTATES, estateAt, houseAt, initPhysics, isSwimming, DIAL_MISSES, DIAL_RANGE, SAFE_DIAL_STEPS, SAFE_DIAL_STOP, SAFE_RESTOCK_SECONDS, TICK_DT, startSwimming, WRECK_STRONGBOX, type BlockLayout, type InputCommand } from '@game/shared';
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
  const tick = (buttons = 0, moveZ = 0, yaw = 0) => {
    room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ, yaw, buttons } satisfies InputCommand]);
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
  /** The dial's next number, as the cracker's own state message carries it. */
  const target = () => room.estates.stateFor(id).you.dialTarget;
  const wrong = () => (target() + 50) % DIAL_RANGE;
  const dial = (item: number) => room.estates.action(id, item, room.tick);
  return { room, id, s, put, press, wait, tick, safe, target, wrong, dial };
}

describe('Estates', () => {
  it('walks straight into Casa Luma through its entrance on the motor court: no Use, no teleport', () => {
    const { s, put, tick } = setup();
    // The motor court, east of the foyer's tall doors (x -25, z -411.2..-408.2), facing west into them.
    put(-22.4, -409.7);
    expect(estateAt(s.x, s.z)).toBeNull();
    for (let i = 0; i < 45; i++) tick(0, -1, Math.PI / 2);
    expect(estateAt(s.x, s.z)).toBe(CASA);
    expect(s.x).toBeLessThan(-26.5);
    // The travertine beside the doors stops you.
    put(-22.4, -402);
    for (let i = 0; i < 45; i++) tick(0, -1, Math.PI / 2);
    expect(s.x).toBeGreaterThan(-25);
  });

  it('climbs Casa Luma\'s floating stair to the upper level', () => {
    const { s, put, tick } = setup();
    // The stair's foot in the great room, facing east up the north wall.
    put(-38.7, -412.1);
    for (let i = 0; i < 150 && s.x < -30; i++) tick(0, -1, -Math.PI / 2);
    expect(s.x).toBeGreaterThan(-31);
    expect(s.y).toBeGreaterThan(CASA_UPPER_FLOOR - 0.1);
    expect(houseAt(s.x, s.z, s.y)?.room.floor).toBe(CASA_UPPER_FLOOR);
    // Then south down the upper level and through the door into the master suite on the cantilever.
    for (let i = 0; i < 240 && s.z < -398.5; i++) tick(0, -1, Math.atan2(-(-35.7 - s.x), -(-398 - s.z)));
    expect(s.z).toBeGreaterThan(-399.5);
    expect(s.y).toBeGreaterThan(CASA_UPPER_FLOOR - 0.1);
  });

  it('walks straight from the great room through the study door to the safe pad', () => {
    const { s, put, tick } = setup();
    // The study door (x -31, z -402.1..-400.5) lines up with the aisle between the desk and the reading chair, so the
    // safe is one straight walk from the great room (a dog-leg round the desk's end stalled players on slow clients).
    for (const z of [-401.8, -401.3, -400.8]) {
      put(-32.5, z);
      for (let i = 0; i < 150 && Math.hypot(-26.15 - s.x, -401.5 - s.z) > 0.3; i++) tick(0, -1, Math.atan2(-(-26.15 - s.x), -(-401.5 - s.z)));
      expect(Math.hypot(s.x + 26.15, s.z + 401.5), `from z ${z}`).toBeLessThan(0.5);
    }
  });

  it('swims in Casa Luma\'s infinity pool', () => {
    const { s, put, tick } = setup();
    // The terrace north of the deep end, walking south into the water.
    put(-50, -393.2);
    for (let i = 0; i < 60; i++) tick(0, -1, Math.PI);
    expect(isSwimming(s)).toBe(true);
    expect(s.z).toBeGreaterThan(-392);
    expect(s.z).toBeLessThan(CASA_POOL.south);
  });

  it('walks into Palazzo Mare through its front door under the portico, and its walls keep you out elsewhere', () => {
    const { s, put, tick } = setup();
    put(30, -457);
    for (let i = 0; i < 45; i++) tick(0, -1);
    expect(estateAt(s.x, s.z)).toBe(PALAZZO);
    expect(s.z).toBeLessThan(-460);
    // A window bay along the front: the wall holds.
    put(20.5, -457.6);
    for (let i = 0; i < 45; i++) tick(0, -1);
    expect(estateAt(s.x, s.z)).toBeNull();
  });

  it('has no estate action except at a safe (Use at a door does nothing)', () => {
    const { s, put, press } = setup();
    put(-25, -418);
    press();
    expect(Math.hypot(s.x + 25, s.z + 418)).toBeLessThan(0.05);
  });

  it('cracks the safe like the vault: turn to each number, a wrong try trips the silent alarm at the limit, and it pays out', () => {
    const { room, id, put, press, wait, safe, target, wrong, dial } = setup();
    const cash = room.economy.cash(id);
    put(CASA!.safe.pad.x, CASA!.safe.pad.z);
    expect(target()).toBe(-1);
    press();
    expect(safe(1)).toMatchObject({ phase: 'cracking', cracker: id, dial: 0 });
    expect(target()).toBeGreaterThanOrEqual(0);
    // Wrong numbers do nothing but count; the limit trips the alarm once and brings the heat.
    for (let i = 0; i < DIAL_MISSES - 1; i++) dial(wrong());
    expect(safe(1).alarm).toBe(false);
    dial(wrong());
    expect(safe(1)).toMatchObject({ alarm: true, dial: 0 });
    expect(room.police.heat(id)).toBeGreaterThan(0);
    // A number a couple off still counts as the click, and each right number moves the dial on to a new target.
    const first = target();
    dial((first + 2) % DIAL_RANGE);
    expect(safe(1).dial).toBe(1);
    expect(target()).not.toBe(first);
    for (let i = 1; i < SAFE_DIAL_STEPS; i++) dial(target());
    expect(safe(1)).toMatchObject({ phase: 'empty', cracker: 0, dial: 0 });
    expect(room.economy.cash(id)).toBe(cash + CASA!.cash);
    expect(target()).toBe(-1);
    // Empty until restocked.
    press();
    expect(safe(1).phase).toBe('empty');
    wait(SAFE_RESTOCK_SECONDS + 1);
    expect(safe(1)).toMatchObject({ phase: 'ready', dial: 0, alarm: false });
  });

  it('starts a quiet crack with no alarm and no heat when every number is found first try', () => {
    const { room, id, put, press, safe, target, dial } = setup();
    put(PALAZZO!.safe.pad.x, PALAZZO!.safe.pad.z);
    press();
    for (let i = 0; i < SAFE_DIAL_STEPS; i++) dial(target());
    expect(safe(0).phase).toBe('empty');
    expect(room.police.heat(id)).toBe(0);
  });

  for (const [i, estate] of [PALAZZO!, CASA!].entries()) {
    it(`keeps ${estate.id}'s safe standing and workable when the house comes down round it`, () => {
      const { room, id, s, put, press, wait, safe, target, dial } = setup();
      const d = room.sim.destruction;
      const b = d.buildings.find((x) => x.house === estate.house.id)!;
      const all = d.chunks.slice(b.first, b.first + b.count);
      room.sim.breakChunks(all.map((c) => c.id), 0);
      // Wait out the falling rubble.
      wait(6);
      // The safe is free-standing furniture, not a chunk: no wall section is left standing for it.
      expect(all.filter((c) => d.isAlive(c.id) && c.kind === 'wall')).toEqual([]);
      expect(d.mound(b)).not.toBeNull();
      put(estate.safe.pad.x, estate.safe.pad.z);
      wait(0.5);
      expect(s.y).toBeLessThan(1);
      const cash = room.economy.cash(id);
      press();
      expect(safe(i)).toMatchObject({ phase: 'cracking', cracker: id });
      for (let n = 0; n < SAFE_DIAL_STEPS; n++) dial(target());
      expect(safe(i).phase).toBe('empty');
      expect(room.economy.cash(id)).toBe(cash + estate.cash);
    });
  }

  it('keeps the numbers found when the cracker steps away or puts the dial down, and loses them if they are hurt or leave', () => {
    const { room, id, put, press, wait, tick, safe, target, dial } = setup();
    put(PALAZZO!.safe.pad.x, PALAZZO!.safe.pad.z);
    press();
    dial(target());
    const next = target();
    // Use again while the dial is up does nothing (the touch ENTER button is Use).
    press();
    expect(safe(0)).toMatchObject({ cracker: id, dial: 1 });
    // The Step away button puts it down; the same combination is there on the next go.
    dial(SAFE_DIAL_STOP);
    expect(safe(0)).toMatchObject({ phase: 'ready', cracker: 0, dial: 1 });
    press();
    expect(safe(0)).toMatchObject({ phase: 'cracking', cracker: id, dial: 1 });
    expect(target()).toBe(next);
    // Walking out of reach of the safe puts it down too.
    for (let i = 0; i < 30; i++) tick(0, 1);
    expect(safe(0)).toMatchObject({ phase: 'ready', cracker: 0, dial: 1 });
    // A number tried from out of reach is ignored.
    dial(next);
    expect(safe(0).dial).toBe(1);
    // Back at the dial; then hurt.
    put(PALAZZO!.safe.pad.x, PALAZZO!.safe.pad.z);
    press();
    room.combat.hurt(id, 10, room.tick);
    wait(0.2);
    expect(safe(0)).toMatchObject({ phase: 'ready', dial: 0, cracker: 0 });
    expect(target()).toBe(-1);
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

  it("cracks the captain's strongbox on the shipwreck's bridge, under water, with no alarm: a run of misses jams it", () => {
    const { room, id, s, press, safe, target, wrong, dial } = setup();
    const before = room.economy.cash(id);
    const sb = WRECK_STRONGBOX;
    // A diver on the bridge, at the box (the bridge floor is about 36 m down).
    const floor = sb.y - 0.5;
    const dive = () => {
      startSwimming(s, sb.pad.x, sb.pad.z);
      Object.assign(s, { x: sb.pad.x, z: sb.pad.z, y: floor + 0.1, scuba: true, air: 1e6 });
      room.sim.physics.placeCharacter(id, s.x, s.y, s.z);
    };
    dive();
    press();
    expect(safe(sb.index).cracker).toBe(id);
    // Misses jam it (no alarm, no heat), losing the work.
    for (let i = 0; i < DIAL_MISSES; i++) dial(wrong());
    expect(safe(sb.index).cracker).toBe(0);
    expect(room.police.heat(id)).toBe(0);
    // Start again and crack it.
    dive();
    press();
    for (let i = 0; i < SAFE_DIAL_STEPS; i++) dial(target());
    expect(safe(sb.index).phase).toBe('empty');
    expect(room.economy.cash(id) - before).toBe(sb.cash);
  });
});
