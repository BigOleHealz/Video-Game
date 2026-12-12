import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY_WITH_BASE, initPhysics, MAX_HEALTH, MIAMI_LANDS, insideLand, miamiToWorld, MoveMode, SWIM_REST_Y, TICK_DT, VehicleModel } from '@game/shared';
import { DECK_TOP, marinaEntrance, marinaLayout, MIAMI_BOAT_IDS, MOORED_HULLS } from '@game/shared/miami-crossings-code';
import { Room } from './room';
import { RETURN_SECONDS } from './marina';

beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, miamiLingerSeconds: 3 } as const;
const SECOND = Math.round(1 / TICK_DT);

/** A room with a player at the marina (?at=miami-marina), the zone awake and filled round them. */
async function atMarina(place = 'miami-marina') {
  const room = new Room(CITY_WITH_BASE, quiet);
  await room.prepareStart(place);
  const start = room.startAt(place)!;
  const p = room.addPlayer(start);
  for (let i = 0; i < 2000 && !room.miami.filled; i++) room.step();
  expect(room.miami.filled).toBe(true);
  let seq = 1;
  const send = (moveX: number, moveZ: number, buttons = 0) => {
    room.receiveInputs(p.id, [{ seq: seq++, moveX, moveZ, yaw: 0, buttons }]);
    room.step();
  };
  return { room, p, send };
}

const onLand = (x: number, z: number) => MIAMI_LANDS.some((l) => l.kind !== 'bridge' && insideLand(l, x, z));
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

describe('Miami Beach Marina’s boats players can take (#1510 AC4)', () => {
  it('moors a cabin cruiser and a speedboat at their slips while the zone is awake, and takes them away when it sleeps', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const home = room.addPlayer();
    for (let i = 0; i < 10; i++) room.step();
    // Nobody near Miami: no boats, nothing sent.
    for (const id of MIAMI_BOAT_IDS) expect(room.sim.vehicles.has(id)).toBe(false);
    await room.prepareStart('miami-marina');
    const visitor = room.addPlayer(room.startAt('miami-marina')!);
    room.step();
    const berths = marinaLayout().berths;
    expect(berths.map((b) => b.model)).toEqual([VehicleModel.Paloma, VehicleModel.Speedboat]);
    for (const b of berths) {
      const v = room.sim.vehicles.get(b.id)!;
      expect(v).toBeDefined();
      expect(v.model).toBe(b.model);
      expect([v.x, v.z, v.yaw]).toEqual([b.x, b.z, b.yaw]);
      expect(room.sim.spawns.get(b.id)).toMatchObject({ x: b.x, z: b.z, model: b.model });
      expect(room.snapshotVehicles().some((s) => s.id === b.id)).toBe(true);
    }
    room.removePlayer(visitor.id);
    for (let i = 0; i < 5 * SECOND; i++) room.step();
    expect(room.miami.active).toBe(false);
    for (const id of MIAMI_BOAT_IDS) {
      expect(room.sim.vehicles.has(id)).toBe(false);
      expect(room.sim.spawns.has(id)).toBe(false);
    }
    expect(room.sim.players.has(home.id)).toBe(true);
    room.dispose();
  }, 120_000);

  it('can be taken from the dock, driven out of its slip through the marina entrance into Government Cut, and comes back when left', async () => {
    // The place link (?at=miami-marina-boats) starts them on the dock behind her stern.
    const { room, p, send } = await atMarina('miami-marina-boats');
    const berth = marinaLayout().berths[0]!;
    const slip = marinaLayout().slips.find((s) => s.id === berth.slip)!;
    for (let i = 0; i < 5; i++) room.step();
    expect(room.sim.players.get(p.id)!.y).toBeCloseTo(DECK_TOP, 1);
    send(0, 0, Buttons.Use);
    send(0, 0);
    expect(room.state(p.id)!.vehicle).toBe(berth.id);
    const v = room.sim.vehicles.get(berth.id)!;
    // Waypoints: straight out of the slip, the entrance, outside the breakwater's corner, then Government Cut off South
    // Pointe (packet-local metres, placed by the Miami frame).
    const entrance = marinaEntrance();
    const route = [
      { x: berth.x - Math.sin(berth.yaw) * 22, z: berth.z - Math.cos(berth.yaw) * 22 },
      entrance,
      miamiToWorld(-935, 540),
      miamiToWorld(-700, 880),
      miamiToWorld(-470, 950),
    ];
    for (const w of route) expect(onLand(w.x, w.z)).toBe(false);
    let leg = 0;
    let stuck = 0;
    let best = Infinity;
    for (let i = 0; i < 300 * SECOND && leg < route.length; i++) {
      const w = route[leg]!;
      const d = Math.hypot(w.x - v.x, w.z - v.z);
      if (d < 12) {
        leg++;
        best = Infinity;
        stuck = 0;
        continue;
      }
      // Steer for it: positive helm turns her yaw down (boat.ts), her forward is (-sin yaw, -cos yaw).
      const err = wrap(Math.atan2(-(w.x - v.x), -(w.z - v.z)) - v.yaw);
      const throttle = Math.abs(err) > 0.6 ? 0.35 : leg < 2 ? 0.5 : 1;
      send(Math.max(-1, Math.min(1, -err * 2.5)), -throttle);
      if (d < best - 0.5) {
        best = d;
        stuck = 0;
      } else if (++stuck > 30 * SECOND) break;
    }
    expect(leg).toBe(route.length);
    // Out in the Cut: well clear of the marina, afloat, whole.
    expect(Math.hypot(v.x - berth.x, v.z - berth.z)).toBeGreaterThan(400);
    expect(v.wrecked).toBeFalsy();
    // The slip she left shows no moored boat (the instanced one never stood there).
    expect(slip.boat).toBeNull();
    // Left out there: the player goes ashore on the marina's street, more than ALONE from her and her berth.
    room.sim.exitVehicle(p.id);
    room.sim.setVehicle({ ...v, speed: 0, lateral: 0, spin: 0 });
    const ashore = miamiToWorld(-600, 300);
    room.sim.setPlayer(p.id, { x: ashore.x, y: 0, z: ashore.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    for (let i = 0; i < (RETURN_SECONDS + 5) * SECOND; i++) room.step();
    const back = room.sim.vehicles.get(berth.id)!;
    expect(Math.hypot(back.x - berth.x, back.z - berth.z)).toBeLessThan(0.01);
    expect(back.yaw).toBe(berth.yaw);
    room.dispose();
  }, 300_000);

  it('stops a driven boat at a dock’s edge and against a moored hull instead of passing through', async () => {
    const { room, p } = await atMarina();
    const layout = marinaLayout();
    const berth = layout.berths[1]!;
    const v = room.sim.vehicles.get(berth.id)!;
    room.sim.setPlayer(p.id, { ...room.sim.players.get(p.id)!, vehicle: 0 });
    // Put the speedboat 15 m out from a long dock's side, bow at it, between two fingers' tips: full astern-first
    // would leave the slip; full ahead runs her into the dock.
    const slip = layout.slips.find((s) => s.boat && s.cls === 'large' && s.dock !== berth.slip.split(':')[0])!;
    const at = { x: slip.boat!.x + slip.nx * 14, z: slip.boat!.z + slip.nz * 14 };
    room.sim.setVehicle({ ...v, x: at.x, z: at.z, yaw: Math.atan2(slip.nx, slip.nz), speed: 0, lateral: 0, spin: 0 });
    const driven = room.sim.vehicles.get(berth.id)!;
    for (let i = 0; i < 10 * SECOND; i++) room.sim.driveAI(driven, { throttle: 1, steer: 0 }, TICK_DT);
    // She's stopped at the moored hull's stern (it stands out past the fingers), not inside it or at the dock.
    const along = (driven.x - slip.x) * slip.nx + (driven.z - slip.z) * slip.nz;
    const stern = 1 + 2 * MOORED_HULLS[slip.boat!.model].halfLength * slip.boat!.scale;
    expect(along).toBeGreaterThan(stern + 4.25 - 0.3);
    // And with the hull out of the way (an empty slip), the dock's edge stops her.
    const empty = layout.slips.find((s) => !s.boat && !s.berth && s.cls === 'large')!;
    room.sim.setVehicle({ ...driven, x: empty.x + empty.nx * 14, z: empty.z + empty.nz * 14, yaw: Math.atan2(empty.nx, empty.nz), speed: 0, lateral: 0, spin: 0 });
    for (let i = 0; i < 10 * SECOND; i++) room.sim.driveAI(driven, { throttle: 1, steer: 0 }, TICK_DT);
    const into = (driven.x - empty.x) * empty.nx + (driven.z - empty.z) * empty.nz;
    // Her bow (4.25 m ahead of her middle) is at the deck's edge or short of it, not under the dock.
    expect(into).toBeGreaterThan(4.25 - 0.3);
    room.dispose();
  }, 120_000);

  it('lets a swimmer climb out of the water by a marina ladder onto the dock (#1510 AC5)', async () => {
    const { room, p } = await atMarina('miami-marina-boats');
    const ladder = marinaLayout().ladders.find((l) => Math.hypot(l.x - room.sim.players.get(p.id)!.x, l.z - room.sim.players.get(p.id)!.z) < 40)!;
    expect(ladder).toBeDefined();
    // In the water 1.6 m off it, facing it (forward is (-sin yaw, -cos yaw)).
    const yaw = Math.atan2(ladder.nx, ladder.nz);
    room.sim.setPlayer(p.id, { x: ladder.x + ladder.nx * 1.6, y: SWIM_REST_Y, z: ladder.z + ladder.nz * 1.6, vx: 0, vz: 0, yaw, vehicle: 0, health: MAX_HEALTH, mode: MoveMode.Swim });
    let seq = 1;
    let climbed = false;
    for (let i = 0; i < 6 * SECOND; i++) {
      room.receiveInputs(p.id, [{ seq: seq++, moveX: 0, moveZ: -1, yaw, buttons: 0 }]);
      room.step();
      const q = room.sim.players.get(p.id)!;
      if (q.mode === MoveMode.Climb) climbed = true;
      if (climbed && !q.mode) break;
    }
    const q = room.sim.players.get(p.id)!;
    expect(climbed).toBe(true);
    expect(q.mode ?? 0).toBe(0);
    // Standing on the deck, a step in from its edge.
    expect(q.y).toBeCloseTo(DECK_TOP, 1);
    expect((q.x - ladder.x) * ladder.nx + (q.z - ladder.z) * ladder.nz).toBeLessThan(0);
    for (let i = 0; i < SECOND; i++) room.step();
    expect(room.sim.players.get(p.id)!.y).toBeCloseTo(DECK_TOP, 1);
    room.dispose();
  }, 120_000);
});
