import { beforeAll, describe, expect, it } from 'vitest';
import { aimRay, BLAST_CHUNK_RADIUS, Buttons, CITY_WITH_BASE, CRUSH_MARGIN, HEAT_POINTS, HIMARS_REACH, initPhysics, isDead, landShape, MAX_CHUNKS_PER_SNAPSHOT, MAX_HEALTH, POLY_INDEX, polyOfChunk, TICK_DT, TOPPLE_SOFT, toppleBlockOf, toppleLandTicks, toppleObstacles, toppleStop, VEHICLE_HEALTH, VehicleModel, Weapon, WEAPONS, frameToWorld, type DestructibleBuilding, type InputCommand, type RebuildMessage, type ToppleBlock, type ToppleMessage } from '@game/shared';
import { facade, outside, polyAt, polyIndex, SOURCE, wakeAt } from './miami-poly-util';
import { Room } from './room';

/**
 * The owner's rules on real Miami buildings in a real Room (F6 #1574): explosives break walls and guns don't, one
 * HIMARS rocket doesn't level a building, what comes down crushes (250) whoever and whatever is under it, a tower
 * topples onto the street and its neighbours, a late joiner hears all of it and a sleeping zone's rebuild.
 */
beforeAll(() => initPhysics());

const quiet = { traffic: 0, peds: 0, police: true, cruisers: false, marine: false, dogs: 0, truck: false, smuggling: false, warships: 0, drawbridges: false, miamiLingerSeconds: 3, rebuildAfter: 1e9 } as const;

const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
const TOWER = 'bk-w294683622'; // 11.4 x 25.5 m, 30 m tall (nine bands), 37 degrees
const SMASHER = 'sb-w255437882'; // a 46.8 m tower with a 6 m building in the way of a fall toward +v
const SHED = 'sb-w255427228'; // 3.6 x 3.9 m, one storey, 12 chunks

/** The first of a building's walls (longest first) with `out` m of open street in front of its middle: no building within a metre of the line. */
function openWall(b: number, out: number): number {
  for (let edge = 0; edge < 8; edge++) {
    let open = true;
    try {
      const f = facade(b, edge);
      for (let s = 1.5; s <= out && open; s += 1) open = SOURCE.near(f.x + f.nx * s, f.z + f.nz * s, 1, true).length === 0;
    } catch {
      break;
    }
    if (open) return edge;
  }
  throw new Error(`no wall of ${b} with ${out} m of street`);
}

/** A room awake at a building with one player `out` m from its open wall, facing it, and a way to send their inputs. */
async function setup(id: string, out = 14, options: Partial<ConstructorParameters<typeof Room>[1]> = {}) {
  const room = new Room(CITY_WITH_BASE, { ...quiet, ...options });
  const b = polyAt(id);
  const edge = openWall(b, out + 2);
  const f = facade(b, edge);
  const player = await wakeAt(room, b, 30);
  const stand = { x: f.x + f.nx * out, z: f.z + f.nz * out };
  room.sim.setPlayer(player, { x: stand.x, y: 0, z: stand.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const send = (input: Partial<InputCommand>, ticks = 1): void => {
    for (let i = 0; i < ticks; i++) {
      room.receiveInputs(player, [{ seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, view: room.tick, ...input }]);
      room.step();
    }
  };
  /** Yaw and pitch from where the player stands to a point. */
  const aim = (x: number, y: number, z: number): { yaw: number; pitch: number } => {
    const me = room.sim.players.get(player)!;
    let yaw = 0;
    let pitch = 0;
    for (let i = 0; i < 4; i++) {
      const o = aimRay(me.x, me.y, me.z, yaw, pitch);
      yaw = Math.atan2(-(x - o.ox), -(z - o.oz));
      pitch = Math.atan2(y - o.oy, Math.hypot(x - o.ox, z - o.oz));
    }
    return { yaw, pitch };
  };
  send({}, 3);
  return { room, player, b, edge, f, send, aim, d: room.sim.destruction };
}
/** The polygon buildings cut now, by blockout index. */
const cutNow = (room: Room): number[] => room.sim.destruction.polyBuilt().map((x) => x.poly!.b).sort((p, q) => p - q);
/** The destructible buildings a blast of radius `r` at a point reaches (their footprint in plan, and not over their roof). */
const reached = (x: number, y: number, z: number, r: number): number[] => SOURCE.near(x, z, r).filter((n) => y - r <= SOURCE.top[n]!);

describe('explosives break Miami walls, guns do not', () => {
  it("a player's rocket on a facade opens a hole, cuts only the buildings its blast reaches, and is demolition for the police", async () => {
    const { room, player, b, f, send, aim, d } = await setup(TURNED);
    const at = aim(f.x, 1.5, f.z);
    send({ ...at, select: Weapon.Launcher }, 40);
    room.combat.takeBlasts();
    expect(d.polyCounts.tables).toBe(0);
    // Solid before: a ray from the street stops on the wall.
    const from = { x: f.x + f.nx * 6, y: 1.5, z: f.z + f.nz * 6 };
    const ray = () => room.sim.physics.raycast(from.x, from.y, from.z, -f.nx, 0, -f.nz, 30);
    expect(ray()!.t).toBeCloseTo(6, 1);
    send({ ...at, select: Weapon.Launcher, buttons: Buttons.Fire });
    let blasts = room.combat.takeBlasts();
    for (let i = 0; i < 90 && !blasts.length; i++) {
      send({ ...at, select: Weapon.Launcher });
      blasts = room.combat.takeBlasts();
    }
    expect(blasts.length).toBe(1);
    const blast = blasts[0]!;
    expect(SOURCE.distance(b, blast.x, blast.z)).toBeLessThan(0.6);
    // Exactly the buildings the blast's reach touches are cut, the one it hit among them.
    expect(cutNow(room)).toEqual(reached(blast.x, blast.y, blast.z, BLAST_CHUNK_RADIUS));
    expect(cutNow(room)).toContain(b);
    const mine = d.building(POLY_INDEX + b)!;
    const down = d.downIn(mine);
    expect(down).toBeGreaterThan(0);
    expect(down).toBeLessThan(mine.count * 0.3);
    // The hole: the same ray now goes through the wall into the building (a far wall, a partition or nothing).
    const through = ray();
    expect(through === null || through.t > 7).toBe(true);
    // ...and the wall along from it still stops one.
    const side = { x: from.x - f.nz * (f.length / 2 - 1), z: from.z + f.nx * (f.length / 2 - 1) };
    const beside = room.sim.physics.raycast(side.x, 1.5, side.z, -f.nx, 0, -f.nz, 30)!;
    expect(beside.t).toBeCloseTo(6, 0);
    expect(beside.chunk).toBeDefined();
    expect(polyOfChunk(beside.chunk!)).toBe(b);
    // The police: a hole is demolition; with a floor tile gone (its reach goes up past the first floor) a collapse.
    const floors = d.order.some((id) => d.chunk(id)!.kind === 'slab' || d.chunk(id)!.kind === 'roof');
    expect(room.police.heat(player)).toBe(floors ? HEAT_POINTS.collapse : HEAT_POINTS.demolition);
    room.dispose();
  }, 120_000);

  it('one HIMARS rocket on a facade or through a roof does a lot of damage and leaves the building standing', async () => {
    for (const where of ['facade', 'roof'] as const) {
      const { room, b, f, d } = await setup(TURNED);
      const at = where === 'facade' ? { x: f.x + f.nx * 0.3, y: 1, z: f.z + f.nz * 0.3 } : { x: (SOURCE.bounds[b * 4]! + SOURCE.bounds[b * 4 + 2]!) / 2, y: SOURCE.top[b]! + 0.2, z: (SOURCE.bounds[b * 4 + 1]! + SOURCE.bounds[b * 4 + 3]!) / 2 };
      room.combat.himarsBurst(at, room.tick, 0);
      const mine = d.building(POLY_INDEX + b)!;
      const down = d.downIn(mine);
      expect(down, where).toBeGreaterThan(8);
      expect(down, where).toBeLessThan(mine.count * 0.5);
      expect(d.mound(mine), where).toBeNull();
      // Only what its reach touches is cut.
      expect(cutNow(room), where).toEqual(reached(at.x, at.y, at.z, BLAST_CHUNK_RADIUS * HIMARS_REACH));
      room.dispose();
    }
  }, 120_000);

  it('one HIMARS rocket at the wall of a small building holes it and leaves it standing; four, one at each wall, level it', async () => {
    // A 3.6 x 3.9 m building of 12 chunks: before the reach was capped by a building's size, one rocket here brought all 12 down.
    const room = new Room(CITY_WITH_BASE, { ...quiet });
    const b = polyAt(SHED);
    await wakeAt(room, b, 30);
    const d = room.sim.destruction;
    const roofUp = (mine: DestructibleBuilding): number => d.chunksOf(mine).filter((c) => c.kind === 'roof' && d.isAlive(c.id)).length;
    const levelled: boolean[] = [];
    for (let edge = 0; edge < 4; edge++) {
      const f = facade(b, edge);
      room.combat.himarsBurst({ x: f.x + f.nx * 0.3, y: 1, z: f.z + f.nz * 0.3 }, room.tick, 0);
      room.step();
      const mine = d.building(POLY_INDEX + b)!;
      if (edge === 0) {
        expect(d.downIn(mine)).toBeGreaterThan(0);
        expect(roofUp(mine)).toBeGreaterThan(0);
        expect(d.downIn(mine)).toBeLessThanOrEqual(0.6 * mine.count);
      }
      levelled.push(roofUp(mine) === 0 || d.downIn(mine) > 0.9 * mine.count);
    }
    expect(levelled[0]).toBe(false);
    expect(levelled[3]).toBe(true);
    room.dispose();
  }, 120_000);

  it('automatic fire at a wall cuts nothing and breaks nothing: the rounds stop on the solid building', async () => {
    const { room, f, send, aim, d } = await setup(TURNED);
    const at = aim(f.x, 1.5, f.z);
    send({ ...at, select: Weapon.Carbine }, WEAPONS[Weapon.Carbine]!.interval + 10);
    room.combat.takeShots();
    let shots = 0;
    const burst = (ticks: number, weapon: number = Weapon.Carbine): void => {
      for (let i = 0; i < ticks; i++) {
        send({ ...at, select: weapon, buttons: Buttons.Fire });
        for (const s of room.combat.takeShots()) {
          shots++;
          // Each round ends on the wall it was aimed at.
          expect(SOURCE.distance(polyAt(TURNED), s.to[0], s.to[2])).toBeLessThan(0.5);
        }
      }
    };
    burst(90);
    expect(shots).toBeGreaterThan(10);
    expect(d.polyCounts.tables).toBe(0);
    expect(d.order.length).toBe(0);
    expect(room.miami.polyState.excluded).toBe(0);
    // Cut by a blast in the air off its eaves (which breaks nothing), it is no softer: more rounds bring nothing down.
    const air = outside(polyAt(TURNED), 1, SOURCE.top[polyAt(TURNED)]! + BLAST_CHUNK_RADIUS - 0.01);
    room.combat.blast(air.x, air.y, air.z, room.tick);
    expect(d.building(polyIndex(TURNED))).toBeDefined();
    expect(d.order.length).toBe(0);
    const fired = shots;
    send({ ...at, select: Weapon.Sidearm }, WEAPONS[Weapon.Sidearm]!.interval + 10);
    burst(60, Weapon.Sidearm);
    expect(shots).toBeGreaterThan(fired + 2);
    expect(d.order.length).toBe(0);
    room.dispose();
  }, 120_000);
});

describe('what comes down crushes', () => {
  it('a wall piece blown out upstairs kills whoever is under it', async () => {
    const { room, player, b, d } = await setup(TURNED);
    const mine = d.ensureBuilding(POLY_INDEX + b)!;
    const panel = d.chunksOf(mine).find((c) => c.kind === 'wall' && c.storey === 1)!;
    room.sim.setPlayer(player, { x: panel.x, y: 0, z: panel.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks([panel.id]);
    for (let t = 0; t < 60; t++) room.step();
    expect(isDead(room.sim.players.get(player)!)).toBe(true);
    room.dispose();
  }, 120_000);

  it("a piece that falls from above wrecks the car under it and dents the tank, measured in the piece's own turn", async () => {
    const { room, b, d } = await setup(TURNED);
    const mine = d.ensureBuilding(POLY_INDEX + b)!;
    const piece = d.chunksOf(mine).find((c) => c.kind === 'wall' && c.storey === 1 && Math.abs(Math.sin(2 * c.yaw!)) > 0.5)!;
    const cars = [...room.sim.vehicles.values()].filter((v) => !v.model);
    const [car, clear] = cars as [typeof cars[0], typeof cars[0]];
    const tank = [...room.sim.vehicles.values()].find((v) => v.model === VehicleModel.Tank)!;
    const reach = CRUSH_MARGIN + landShape(car).halfWidth;
    const [ux, uz] = [Math.cos(piece.yaw!), -Math.sin(piece.yaw!)]; // the piece's long axis (its local +x) in the world
    const along = piece.hx + reach - 0.15;
    // One car under the piece's end along its wall: inside its turned box (plus the car's reach), outside the box read
    // as if it lay along the world's axes. The tank under its other end.
    Object.assign(car, { x: piece.x + ux * along, z: piece.z + uz * along, y: 0, health: VEHICLE_HEALTH });
    expect(Math.abs(car.x - piece.x) < piece.hx + reach && Math.abs(car.z - piece.z) < piece.hz + reach).toBe(false);
    Object.assign(tank, { x: piece.x - ux * along, z: piece.z - uz * along, y: 0, health: VEHICLE_HEALTH });
    // Another the same distance off along the world's x: inside the box read along the world's axes, clear of the real one.
    Object.assign(clear, { x: piece.x + along, z: piece.z, y: 0, health: VEHICLE_HEALTH });
    expect(Math.abs(along * Math.sin(piece.yaw!))).toBeGreaterThan(piece.hz + reach);
    // The piece comes down from above (what held it went): not one the blast hit.
    d.apply([piece.id]);
    room.combat.collapse([piece.id], [], 0, room.tick);
    expect(car.health).toBe(0);
    expect(clear.health).toBe(VEHICLE_HEALTH);
    expect(tank.health).toBeGreaterThan(VEHICLE_HEALTH / 2);
    expect(tank.health).toBeLessThan(VEHICLE_HEALTH);
    room.dispose();
  }, 120_000);

  it('hurts nobody standing clear of a building coming down', async () => {
    const { room, player, b, f, d } = await setup(TURNED, 14);
    const mine = d.ensureBuilding(POLY_INDEX + b)!;
    room.sim.breakChunks(d.chunksOf(mine).filter((c) => c.storey === 0 && c.y - c.hy < 0.01).map((c) => c.id));
    expect(d.downIn(mine)).toBe(mine.count);
    for (let t = 0; t < 90; t++) room.step();
    const me = room.sim.players.get(player)!;
    expect(Math.hypot(me.x - (f.x + f.nx * 14), me.z - (f.z + f.nz * 14))).toBeLessThan(1);
    expect(me.health).toBe(MAX_HEALTH);
    room.dispose();
  }, 120_000);
});

/** A point of a block's swath in the world: `s` m beyond the hinge along the fall, `c` across (as v0..v1). */
const swathPoint = (b: DestructibleBuilding, block: ToppleBlock, s: number, c: number): { x: number; z: number } => {
  const sign = block.dir === 0 || block.dir === 2 ? 1 : -1;
  const along = block.hinge + sign * s;
  return block.dir < 2 ? frameToWorld(b.poly!.frame, along, c) : frameToWorld(b.poly!.frame, c, along);
};

describe('a Miami tower topples', () => {
  it('onto the street: a player and a car under its landing are crushed, at the edge of its swath as in the middle, and one beside it is not', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const d = room.sim.destruction;
    const victim = await wakeAt(room, polyAt(TOWER), 30);
    const bystander = room.addPlayer().id;
    const mine = d.ensureBuilding(polyIndex(TOWER))!;
    const dir = 0;
    const block = toppleBlockOf(mine, 0, dir);
    const { stop } = toppleStop(block, toppleObstacles(d, [], mine.index, block.y0 + TOPPLE_SOFT * block.height).obstacles);
    // Where its top comes down (four fifths of the way out, or just short of whatever stops it), a metre in from the swath's edge.
    const s = stop >= 85 ? block.height * 0.8 : 2;
    const edge = swathPoint(mine, block, s, block.v1 - 1);
    const beside = swathPoint(mine, block, s, block.v1 + 2.5);
    room.sim.setPlayer(victim, { x: edge.x, y: 0, z: edge.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setPlayer(bystander, { x: beside.x, y: 0, z: beside.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    const cars = [...room.sim.vehicles.values()].filter((v) => !v.model);
    const [car, clear] = cars as [typeof cars[0], typeof cars[0]];
    const under = swathPoint(mine, block, s, block.v0 + 1.5);
    const off = swathPoint(mine, block, s, block.v0 - 4);
    Object.assign(car, { x: under.x, z: under.z, y: 0, health: VEHICLE_HEALTH });
    Object.assign(clear, { x: off.x, z: off.z, y: 0, health: VEHICLE_HEALTH });
    const topples: ToppleMessage[] = [];
    room.combat.topples.flush([victim], (_id, m) => topples.push(m));
    expect(room.knockOutHalfBase(TOWER, dir)).toBeGreaterThan(0);
    expect(d.topples.get(mine.index)).toMatchObject({ storey: 0, dir, stop });
    expect(room.combat.topples.fallingCount).toBe(1);
    room.combat.topples.flush([victim], (_id, m) => topples.push(m));
    expect(topples.at(-1)!.topples).toEqual([expect.objectContaining({ building: mine.index, storey: 0, dir, stop })]);
    // Nobody is hurt while it falls.
    const lands = toppleLandTicks(block.height, stop);
    for (let t = 0; t < lands - 2; t++) room.step();
    expect(room.sim.players.get(victim)!.health).toBe(MAX_HEALTH);
    expect(car.health).toBe(VEHICLE_HEALTH);
    for (let t = 0; t < 6; t++) room.step();
    expect(room.combat.topples.fallingCount).toBe(0);
    expect(isDead(room.sim.players.get(victim)!)).toBe(true);
    expect(car.health).toBe(0);
    expect(room.sim.players.get(bystander)!.health).toBe(MAX_HEALTH);
    expect(clear.health).toBe(VEHICLE_HEALTH);
    // Its debris field lies where it fell, turned with its frame.
    expect(d.field(mine)?.yaw).toBe(mine.poly!.frame.yaw);
    room.dispose();
  }, 120_000);

  it('worn down evenly all round (TOPPLE_AT dir 4), a tower comes straight down instead of toppling', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const d = room.sim.destruction;
    await wakeAt(room, polyAt(TOWER), 40);
    expect(room.knockOutHalfBase(TOWER, 4)).toBeGreaterThan(0);
    const mine = d.building(polyIndex(TOWER))!;
    expect(d.topples.size).toBe(0);
    for (let t = 0; t < 10; t++) room.step();
    expect(d.downIn(mine)).toBe(mine.count);
    expect(d.mound(mine)?.yaw).toBe(mine.poly!.frame.yaw);
    room.dispose();
  }, 120_000);

  it('into a lower neighbour: the neighbour is cut only when the block reaches it, and breaks there', async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const d = room.sim.destruction;
    await wakeAt(room, polyAt(SMASHER), 60);
    const mine = d.ensureBuilding(polyIndex(SMASHER))!;
    const block = toppleBlockOf(mine, 0, 2);
    const { obstacles, owners } = toppleObstacles(d, [], mine.index, block.y0 + TOPPLE_SOFT * block.height);
    const { stop, through } = toppleStop(block, obstacles);
    expect(through.length).toBeGreaterThan(0);
    const low = owners[through[0]!.index]!;
    expect(room.knockOutHalfBase(SMASHER, 2)).toBeGreaterThan(0);
    expect(d.topples.get(mine.index)).toMatchObject({ dir: 2, stop });
    // Until the block reaches it the neighbour is its prism.
    const reaches = toppleLandTicks(block.height, through[0]!.deg);
    for (let t = 0; t < reaches - 2; t++) room.step();
    expect(d.building(low)).toBeUndefined();
    for (let t = 0; t < 4; t++) room.step();
    const neighbour = d.building(low)!;
    expect(neighbour).toBeDefined();
    const smashed = d.downIn(neighbour);
    expect(smashed).toBeGreaterThan(0);
    // Landed, it lies in more of it; nothing beside the swath was cut for it.
    for (let t = 0; t < toppleLandTicks(block.height, stop) - reaches + 4; t++) room.step();
    expect(room.combat.topples.fallingCount).toBe(0);
    expect(d.downIn(neighbour)).toBeGreaterThanOrEqual(smashed);
    const inWay = new Set(through.map((h) => owners[h.index]!));
    for (const b of d.polyBuilt()) expect(b.index === mine.index || inWay.has(b.index) || d.downIn(b) > 0, b.id).toBe(true);
    room.dispose();
  }, 120_000);
});

describe('joiners and sleepers', () => {
  it("a late joiner's baseline carries the fallen chunks and the standing topple; the zone asleep, the rebuild is told and nothing of Miami is left to send", async () => {
    const room = new Room(CITY_WITH_BASE, quiet);
    const d = room.sim.destruction;
    const visitor = await wakeAt(room, polyAt(TOWER), 30);
    const at = outside(polyAt(TURNED), 0.3);
    room.combat.blast(at.x, at.y, at.z, room.tick);
    expect(room.knockOutHalfBase(TOWER, 0)).toBeGreaterThan(0);
    const block = toppleBlockOf(d.building(polyIndex(TOWER))!, 0, 0);
    for (let t = 0; t < toppleLandTicks(block.height, d.topples.get(polyIndex(TOWER))!.stop) + 5; t++) room.step();
    const send = (out: (RebuildMessage | ToppleMessage)[]) => (_id: number, m: RebuildMessage | ToppleMessage) => void out.push(m);
    // The visitor is up to date.
    const seen: (RebuildMessage | ToppleMessage)[] = [];
    room.combat.topples.flush([visitor], send(seen));
    while (room.takeChunks(visitor).length);
    // Someone joins at the spawn, far from Miami: every fallen chunk, in the order they fell, and the topple.
    const late = room.addPlayer().id;
    const got: number[] = [];
    for (let next = room.takeChunks(late); next.length; next = room.takeChunks(late)) {
      expect(next.length).toBeLessThanOrEqual(MAX_CHUNKS_PER_SNAPSHOT);
      got.push(...next);
    }
    expect(got).toEqual(d.order);
    expect(new Set(got.map(polyOfChunk))).toContain(polyAt(TURNED));
    expect(new Set(got.map(polyOfChunk))).toContain(polyAt(TOWER));
    const baseline: (RebuildMessage | ToppleMessage)[] = [];
    room.combat.topples.flush([visitor, late], send(baseline));
    expect(baseline).toEqual([expect.objectContaining({ topples: [expect.objectContaining({ building: polyIndex(TOWER), storey: 0, dir: 0 })] })]);
    // More damage while they watch, then the visitor leaves and the zone sleeps.
    const again = outside(polyAt(TURNED), 0.3, 1.5, 1);
    room.combat.blast(again.x, again.y, again.z, room.tick);
    room.step();
    const damaged = [...new Set(d.order.map((id) => POLY_INDEX + polyOfChunk(id)))].sort((p, q) => p - q);
    room.removePlayer(visitor);
    for (let i = 0; i < Math.round(quiet.miamiLingerSeconds / TICK_DT) + 2; i++) room.step();
    expect(room.miami.active).toBe(false);
    // One Rebuild for the late joiner, naming every damaged building; no topple stands; nothing more to send them.
    const told: (RebuildMessage | ToppleMessage)[] = [];
    room.rebuilds.flush([late], send(told));
    expect(told.length).toBe(1);
    expect([...(told[0] as RebuildMessage).buildings].sort((p, q) => p - q)).toEqual(damaged);
    expect(room.takeChunks(late)).toEqual([]);
    expect(d.topples.size).toBe(0);
    // And one who joins now hears of none of it.
    const after = room.addPlayer().id;
    expect(room.takeChunks(after)).toEqual([]);
    const none: (RebuildMessage | ToppleMessage)[] = [];
    room.combat.topples.flush([after], send(none));
    room.rebuilds.flush([after], send(none));
    expect(none).toEqual([]);
    room.dispose();
  }, 120_000);
});

describe('the room option', () => {
  it('miamiDestruction off: a blast at a Miami building cuts nothing, breaks nothing, and the wall still stops a ray', async () => {
    const { room, b, f, d } = await setup(TURNED, 14, { miamiDestruction: false });
    expect(room.sim.miamiDestruction).toBe(false);
    expect(room.sim.miamiPolyOn).toBe(false);
    const at = outside(b, 0.3);
    room.combat.blast(at.x, at.y, at.z, room.tick);
    room.combat.himarsBurst(at, room.tick, 0);
    expect(room.knockOutHalfBase(TOWER, 0)).toBe(0);
    for (let i = 0; i < 5; i++) room.step();
    expect(d.polyCounts).toEqual({ tables: 0, chunks: 0, deferred: 0, empty: 0, wallSlack: 0, wallFeet: 0, towerWalls: 0, unders: 0, neighbours: 0 });
    expect(d.order.length).toBe(0);
    expect(room.miami.polyState).toEqual({ given: false, excluded: 0 });
    const ray = room.sim.physics.raycast(f.x + f.nx * 6, 1.5, f.z + f.nz * 6, -f.nx, 0, -f.nz, 30)!;
    expect(ray.t).toBeCloseTo(6, 1);
    expect(ray.chunk).toBeUndefined();
    // On (the default), the same blast cuts it.
    const on = await setup(TURNED);
    expect(on.room.sim.miamiDestruction).toBe(true);
    on.room.combat.blast(at.x, at.y, at.z, on.room.tick);
    expect(on.d.order.length).toBeGreaterThan(0);
    room.dispose();
    on.room.dispose();
  }, 120_000);
});
