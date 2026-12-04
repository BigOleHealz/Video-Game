import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, CAST_CHARGE_SECONDS, FishingActionCode, FishingPhase, FISHING_NOTICES, GEAR, GearActionCode, initPhysics, lurePoint, lureWater, MAX_HEALTH, runWarning, TICK_HZ, type FishingLinesMessage, type FishingStateMessage, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** Standing on the mainland's north quay, 1.5 m in from the seawall: open bay to the north. */
const main = CITY.lands.find((l) => l.kind === 'land' && l.west <= 0 && l.east >= 0 && l.north <= 0 && l.south >= 0)!;
const JETTY = { x: 0, z: main.north + 1.5 };

/** A yaw from (x, z) whose full cast lands in water (and one whose short cast lands on dry ground, if any). */
function waterYaw(x: number, z: number): number {
  for (let i = 0; i < 64; i++) {
    const yaw = (i / 64) * Math.PI * 2;
    const ok = [0, 0.5, 1].every((power) => {
      const p = lurePoint(x, z, yaw, power);
      return lureWater(CITY.lands, p.x, p.z) > 2;
    });
    if (ok) return yaw;
  }
  throw new Error('no water around the jetty');
}

function setup(rod = true) {
  const room = new Room(CITY);
  const id = room.addPlayer().id;
  room.sim.setPlayer(id, { x: JETTY.x, y: 0.5, z: JETTY.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  if (rod) {
    room.gear.restore(id, 'rod');
    room.gear.action(id, GearActionCode.Wear, GEAR.indexOf('rod'));
  }
  let seq = 0;
  const yaw = waterYaw(JETTY.x, JETTY.z);
  const tick = (buttons = 0, aim = yaw) => {
    room.receiveInputs(id, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: aim, buttons, view: room.tick + 1 } satisfies InputCommand]);
    room.step();
  };
  const cast = (aim = yaw) => {
    for (let i = 0; i < CAST_CHARGE_SECONDS * TICK_HZ; i++) tick(Buttons.Fire, aim);
    tick(0, aim);
  };
  /** Waits (pressing nothing) until a fish strikes. */
  const waitForStrike = () => {
    for (let i = 0; i < 60 * TICK_HZ && room.fishing.phase(id) !== FishingPhase.Strike; i++) tick();
  };
  const sent: (FishingStateMessage | FishingLinesMessage)[] = [];
  const flush = () => room.fishing.flush(room.players.keys(), room.tick, (to, m) => to === id && sent.push(structuredClone(m)));
  return { room, id, tick, cast, waitForStrike, sent, flush, yaw };
}

const notice = (m: FishingStateMessage | undefined) => FISHING_NOTICES[m?.notice ?? 0];
const lastState = (sent: (FishingStateMessage | FishingLinesMessage)[]) => sent.filter((m): m is FishingStateMessage => 'phase' in m).at(-1);

describe('Fishing', () => {
  it('without a rod, Fire is not the rod’s', () => {
    const { room, id, cast } = setup(false);
    expect(room.fishing.armed(id)).toBe(false);
    cast();
    expect(room.fishing.phase(id)).toBe(FishingPhase.Idle);
  });

  it('casts into the water, gets a bite, sets the hook, fights and lands the fish into the catch bag', () => {
    const { room, id, tick, cast, waitForStrike, sent, flush } = setup();
    expect(room.fishing.armed(id)).toBe(true);
    cast();
    expect(room.fishing.phase(id)).toBe(FishingPhase.Out);
    waitForStrike();
    expect(room.fishing.phase(id)).toBe(FishingPhase.Strike);
    tick(Buttons.Fire);
    expect(room.fishing.phase(id)).toBe(FishingPhase.Fight);
    const cash = room.economy.cash(id);
    // A decent angler: reel unless the fish is running or about to, or the line is near breaking.
    for (let i = 0; i < 300 * TICK_HZ && room.fishing.phase(id) === FishingPhase.Fight; i++) {
      const f = room.fishing.fightOf(id)!;
      tick(f.run <= 0 && !runWarning(f) && f.tension < 0.85 ? Buttons.Fire : 0);
      if (i % 3 === 0) flush();
    }
    flush();
    const last = lastState(sent)!;
    expect(notice(last)).toBe('Landed!');
    expect(last.landed?.kept).toBe(true);
    // On the combined branch the catch goes into the fish market's bag (sold at the stall), not straight to cash.
    expect(room.economy.cash(id)).toBe(cash);
    expect(room.fishMarket.bag(id).length).toBe(1);
    // The fight was streamed to the angler while it lasted.
    expect(sent.some((m) => 'phase' in m && m.fight)).toBe(true);
    // Fire is still down from the last reel: letting go doesn't throw a cast.
    tick(0);
    expect(room.fishing.phase(id)).toBe(FishingPhase.Idle);
  });

  it('a strike not answered in time leaves the lure out', () => {
    const { room, id, tick, cast, waitForStrike, sent, flush } = setup();
    cast();
    waitForStrike();
    for (let i = 0; i < 2 * TICK_HZ; i++) tick();
    flush();
    expect(room.fishing.phase(id)).toBe(FishingPhase.Out);
    expect(notice(lastState(sent))).toBe('Too slow: the fish spat the hook.');
  });

  it('refuses a cast onto dry land', () => {
    const { room, id, cast, sent, flush } = setup();
    // Facing inland from the quay, the cast lands on the street.
    cast(Math.PI);
    flush();
    expect(room.fishing.phase(id)).toBe(FishingPhase.Idle);
    expect(notice(lastState(sent))).toBe('Cast into open water.');
  });

  it('putting the rod away or dying loses the fish; reel-in brings the lure back', () => {
    const { room, id, tick, cast, waitForStrike } = setup();
    cast();
    room.fishing.action(id, FishingActionCode.ReelIn, 0);
    expect(room.fishing.phase(id)).toBe(FishingPhase.Idle);
    cast();
    waitForStrike();
    tick(Buttons.Fire);
    expect(room.fishing.phase(id)).toBe(FishingPhase.Fight);
    room.sim.players.get(id)!.health = 0;
    tick();
    expect(room.fishing.phase(id)).toBe(FishingPhase.Idle);
  });

  it('everyone hears the lines: the angler and their lure', () => {
    const { room, id, cast } = setup();
    const other = room.addPlayer().id;
    cast();
    while (room.tick % 3 !== 0) room.step();
    const got: FishingLinesMessage[] = [];
    room.fishing.flush(room.players.keys(), room.tick, (to, m) => to === other && 'lines' in m && got.push(m));
    expect(got.at(-1)?.lines).toEqual([expect.objectContaining({ id, phase: FishingPhase.Out })]);
  });
});
