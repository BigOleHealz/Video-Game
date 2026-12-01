import { beforeAll, describe, expect, it } from 'vitest';
import { BARS, CITY, DRINK_GAP_TICKS, DRINK_POINTS, DRINKING_TICKS, DRUNK_CAP, DRUNK_FADE_PER_SECOND, drinkNotice, initPhysics, MAX_HEALTH, PASS_OUT_TICKS, TICK_HZ, WAKE_POINTS, type DrinkStateMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup() {
  const room = new Room(CITY);
  const id = room.addPlayer().id;
  const sent: DrinkStateMessage[] = [];
  const flush = () => room.drinks.flush(room.players.keys(), (to, m) => to === id && sent.push(structuredClone(m)));
  const at = (bar: number) => {
    const z = BARS[bar]!.zone;
    room.sim.setPlayer(id, { x: (z.x0 + z.x1) / 2, y: 0, z: (z.z0 + z.z1) / 2, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  };
  return { room, id, sent, flush, at };
}

describe('Drinks', () => {
  it('serves a drink at each bar, builds drunkenness and shows the glass', () => {
    for (const bar of BARS.keys()) {
      const { room, id, sent, flush, at } = setup();
      at(bar);
      room.drinks.order(id, bar, room.tick);
      flush();
      expect(sent.at(-1)?.notice).toBe(drinkNotice('Cheers.'));
      expect(room.drinks.view(id, room.tick)).toEqual({ drunk: DRINK_POINTS, drinking: true });
      expect(room.drinks.view(id, room.tick + DRINKING_TICKS).drinking).toBe(false);
      const snap = room.snapshotPlayers().find((p) => p.id === id)!;
      expect(snap).toMatchObject({ drunk: DRINK_POINTS, drinking: true });
    }
  });

  it('refuses away from the bar, at the wrong bar, in a car and too fast', () => {
    const { room, id, sent, flush, at } = setup();
    room.sim.setPlayer(id, { x: 0, y: 0, z: 0, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.drinks.order(id, 0, 0);
    flush();
    expect(sent.at(-1)?.notice).toBe(drinkNotice('Walk up to the bar.'));
    at(1);
    room.drinks.order(id, 0, 0);
    flush();
    expect(sent.at(-1)?.notice).toBe(drinkNotice('Walk up to the bar.'));
    room.drinks.order(id, 1, 0);
    room.drinks.order(id, 1, 5);
    flush();
    expect(sent.at(-1)?.notice).toBe(drinkNotice('Give it a minute.'));
    expect(room.drinks.view(id, 5).drunk).toBe(DRINK_POINTS);
    room.drinks.order(id, 1, DRINK_GAP_TICKS);
    expect(room.drinks.view(id, DRINK_GAP_TICKS).drunk).toBe(DRINK_POINTS * 2);
    room.drinks.order(id, 99, 10_000);
    expect(room.drinks.view(id, 10_000).drunk).toBe(DRINK_POINTS * 2);
  });

  it('fades over a few minutes', () => {
    const { room, id, at } = setup();
    at(0);
    room.drinks.order(id, 0, 0);
    for (let t = 1; t <= 30 * TICK_HZ; t++) room.drinks.step(t);
    expect(Math.abs(room.drinks.view(id, 0).drunk - (DRINK_POINTS - 30 * DRUNK_FADE_PER_SECOND))).toBeLessThanOrEqual(1);
    for (let t = 31 * TICK_HZ; t <= 90 * TICK_HZ; t++) room.drinks.step(t);
    expect(room.drinks.view(id, 0).drunk).toBe(0);
  });

  it('passes out at the cap, then wakes still groggy where they fell', () => {
    const { room, id, sent, flush, at } = setup();
    at(0);
    let tick = 0;
    while (room.drinks.view(id, tick).drunk < DRUNK_CAP && !room.sim.players.get(id)!.down) {
      room.drinks.order(id, 0, tick);
      if (room.sim.players.get(id)!.down) break;
      tick += DRINK_GAP_TICKS;
    }
    flush();
    expect(sent.at(-1)?.notice).toBe(drinkNotice('Last one. You’re out.'));
    const p = room.sim.players.get(id)!;
    expect(p.down).toBe(true);
    const fell = { x: p.x, z: p.z };
    // Can't order while out.
    room.drinks.order(id, 0, tick + 1);
    expect(room.drinks.view(id, tick).drunk).toBe(DRUNK_CAP);
    room.drinks.step(tick + PASS_OUT_TICKS - 1);
    expect(room.drinks.view(id, tick).drunk).toBe(DRUNK_CAP);
    room.drinks.step(tick + PASS_OUT_TICKS);
    flush();
    expect(sent.at(-1)?.notice).toBe(drinkNotice('You wake up with a pounding head.'));
    expect(room.drinks.view(id, tick).drunk).toBe(WAKE_POINTS);
    expect(Math.hypot(p.x - fell.x, p.z - fell.z)).toBeLessThan(0.1);
  });

  it('sobers up on death and is forgotten on leaving', () => {
    const { room, id, at } = setup();
    at(0);
    room.drinks.order(id, 0, 0);
    room.sim.players.get(id)!.health = 0;
    room.drinks.step(1);
    expect(room.drinks.view(id, 1).drunk).toBe(0);
    room.removePlayer(id);
    expect(room.drinks.view(id, 1)).toEqual({ drunk: 0, drinking: false });
  });
});
