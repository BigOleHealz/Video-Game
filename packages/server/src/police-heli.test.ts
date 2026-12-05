import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, HELI_CRUISE_ALT, HELI_HEALTH, HELI_ID_BASE, HELI_ORBIT_RADIUS, HELI_STARS, HELI_WRECK_TICKS, HEAT_POINTS, HEAT_THRESHOLDS, initPhysics, MAINLAND_LAND, MAX_HEALTH, starsFor, WATER_LEVEL, WEAPONS, type InputCommand } from '@game/shared';
import { Room } from './room';

/** The east promenade: open to the bay on one side, so a helicopter has a clear view down. */
const SX = MAINLAND_LAND.east - 2;
// South of the Isla Larga highway (z -21..3), so the bay off the promenade is open water.
const SZ = 40;

beforeAll(() => initPhysics());

/** A suspect standing in the open avenue at `stars`, police on. */
function suspect(stars: number) {
  const room = new Room(CITY, { police: true, traffic: 0, peds: 0, k9s: false });
  const p = room.addPlayer();
  room.sim.setPlayer(p.id, { x: SX, y: 0, z: SZ, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  room.step();
  const s = room.police.sessions.get(p.id)!;
  s.heat = HEAT_THRESHOLDS[stars - 1]!;
  room.police.spot(p.id, SX, SZ, room.tick);
  // Keep them alive and where they are: the police shoot back, and this is about the helicopter.
  const hold = () => room.sim.setPlayer(p.id, { x: SX, y: 0, z: SZ, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  return { room, p, s, hold };
}

const run = (room: Room, ticks: number, each?: () => void) => {
  for (let i = 0; i < ticks; i++) {
    each?.();
    room.step();
  }
};

describe('police helicopter', () => {
  it('stays away under HELI_STARS', () => {
    const { room, hold } = suspect(HELI_STARS - 1);
    run(room, 30 * 20, hold);
    expect(room.helis.helis.size).toBe(0);
    expect(room.helis.snapshot()).toEqual([]);
  });

  it('flies in from out of sight at HELI_STARS, then circles the suspect overhead with its searchlight on them', () => {
    const { room, p, hold } = suspect(HELI_STARS);
    room.step();
    const [h] = room.helis.snapshot();
    expect(h).toBeDefined();
    expect(h!.id).toBe(HELI_ID_BASE);
    expect(Math.hypot(h!.x - SX, h!.z - SZ)).toBeGreaterThan(200);
    // Some 25 s to arrive, then it should hold the circle.
    run(room, 30 * 25, hold);
    const gaps: number[] = [];
    let lowest = Infinity;
    let lit = 0;
    run(room, 30 * 15, () => {
      hold();
      const now = room.helis.snapshot()[0]!;
      gaps.push(Math.hypot(now.x - SX, now.z - SZ));
      lowest = Math.min(lowest, now.y);
      if (now.light === p.id) lit++;
    });
    expect(Math.min(...gaps)).toBeGreaterThan(HELI_ORBIT_RADIUS - 8);
    expect(Math.max(...gaps)).toBeLessThan(HELI_ORBIT_RADIUS + 8);
    expect(lowest).toBeGreaterThan(HELI_CRUISE_ALT - 3);
    expect(lit / gaps.length).toBeGreaterThan(0.9);
    // It keeps the police in contact: the suspect never slips into a search.
    expect(room.police.view(p.id, room.tick).phase).toBe('pursuit');
  });

  it('climbs over the tallest tower rather than flying through it', () => {
    const { room, hold } = suspect(HELI_STARS);
    const tall = [...CITY.buildings].sort((a, b) => b.h - a.h)[0]!;
    room.sim.setPlayer(room.sim.players.keys().next().value!, { x: tall.x + tall.w / 2 + 6, y: 0, z: tall.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    let clipped = 0;
    run(room, 30 * 40, () => {
      const h = room.helis.snapshot()[0];
      if (h && Math.abs(h.x - tall.x) < tall.w / 2 && Math.abs(h.z - tall.z) < tall.d / 2 && h.y < tall.h) clipped++;
    });
    void hold;
    expect(clipped).toBe(0);
  });

  it("has a marksman who fires at the suspect once they've been in view a while", () => {
    const { room, hold } = suspect(HELI_STARS);
    let heliShots = 0;
    run(room, 30 * 45, () => {
      hold();
      heliShots += room.combat.takeShots().filter((s) => s.shooter >= HELI_ID_BASE && s.shooter < HELI_ID_BASE + 8).length;
    });
    expect(heliShots).toBeGreaterThan(2);
  });

  it('flies off and is cleared once the stars drop under HELI_STARS', () => {
    const { room, s, hold } = suspect(HELI_STARS);
    run(room, 30 * 25, hold);
    expect(room.helis.helis.size).toBe(1);
    s.heat = HEAT_THRESHOLDS[HELI_STARS - 2]!;
    expect(starsFor(s.heat)).toBe(HELI_STARS - 1);
    run(room, 30 * 40, hold);
    expect(room.helis.helis.size).toBe(0);
  });

  it('can be shot down by gunfire: it falls, explodes where it lands, and the shooter is wanted for it', () => {
    const { room, p, s, hold } = suspect(HELI_STARS);
    run(room, 30 * 30, hold);
    const h = room.helis.helis.values().next().value!;
    const heat = s.heat;
    // Aim at the hit sphere's centre from the shooter's eye, holding the trigger until it goes down (a magazine is enough).
    let seq = 0;
    let rounds = 0;
    while (!h.state.down && rounds < 120) {
      hold();
      const me = room.state(p.id)!;
      const ox = me.x + 0.55;
      const yaw = Math.atan2(-(h.state.x - ox), -(h.state.z - me.z));
      const pitch = Math.atan2(h.state.y + 1.3 - (me.y + 1.5), Math.hypot(h.state.x - ox, h.state.z - me.z));
      const input: InputCommand = { seq: ++seq, moveX: 0, moveZ: 0, yaw, pitch, view: room.tick, buttons: Buttons.Fire };
      room.receiveInputs(p.id, [input]);
      room.step();
      rounds++;
    }
    expect(h.state.down).toBe(true);
    expect(h.state.health).toBe(0);
    // 500 hit points at 22 a round: at least 23 hits.
    expect(HELI_HEALTH / WEAPONS[0]!.damage).toBeLessThan(rounds);
    expect(s.heat).toBeGreaterThanOrEqual(Math.min(15, heat + HEAT_POINTS.officer));
    // It comes down and blows up where it lands (on land: back over the avenue, out of the bay).
    Object.assign(h.state, { x: SX - 40, vx: 0, vz: 0 });
    let blasts = 0;
    room.combat.takeBlasts();
    run(room, 30 * 15, () => {
      hold();
      blasts += room.combat.takeBlasts().length;
    });
    expect(h.state.y).toBe(0);
    expect(blasts).toBeGreaterThan(0);
    // No light while down, and the wreck is cleared in time (a new one may come for the suspect).
    expect(h.state.light).toBe(0);
    run(room, HELI_WRECK_TICKS + 10, hold);
    expect(room.helis.helis.get(h.state.id)).toBeUndefined();
  });

  it('shot down over the bay, it splashes in and sinks without a blast', () => {
    const { room, p, hold } = suspect(HELI_STARS);
    run(room, 30 * 30, hold);
    const h = room.helis.helis.values().next().value!;
    // Out over open water, 60 m off the promenade, then brought down.
    Object.assign(h.state, { x: SX + 60, z: SZ, y: 30 });
    room.helis.damage(h.state.id, HELI_HEALTH, room.tick, p.id);
    expect(h.state.down).toBe(true);
    let blasts = 0;
    let crashed = 0;
    const was = room.helis.onCrash;
    room.helis.onCrash = (...args) => {
      crashed++;
      was?.(...args);
    };
    room.combat.takeBlasts();
    let lowest = Infinity;
    run(room, 30 * 15, () => {
      hold();
      blasts += room.combat.takeBlasts().length;
      lowest = Math.min(lowest, h.state.y);
    });
    expect(crashed).toBe(0);
    expect(blasts).toBe(0);
    // Down past the surface, leaning over as it goes.
    expect(lowest).toBeLessThan(WATER_LEVEL - 3);
    expect(h.state.pitch).toBeGreaterThan(0.2);
    run(room, HELI_WRECK_TICKS, hold);
    expect(room.helis.helis.get(h.state.id)).toBeUndefined();
  });
});
