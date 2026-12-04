import { beforeAll, describe, expect, it } from 'vitest';
import { BOAT_ID_BASE, Buttons, CITY_WITH_BASE, decode, encode, initPhysics, MessageType, Predictor, quantizeInput, Simulation, MAINLAND, TICK_DT, type InputCommand, type SnapshotMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/**
 * One client and a room in virtual time, with every message going through the real codec and a
 * fixed one-way delay. The client renders at `frameInterval` and samples input at 30 Hz like
 * main.ts (frame time clamped to 0.25 s). Walks north, then turns west into the midrise.
 * Returns the largest jump in the raw prediction caused by a reconcile.
 */
type Script = (t: number) => Omit<InputCommand, 'seq'>;
const walk: Script = (t) => ({ moveX: 0, moveZ: -1, yaw: t > 4 ? Math.PI / 2 : 0, buttons: 0 });

function largestCorrection(frameInterval: number, oneWay = 0.075, script: Script = walk, start?: { x: number; z: number }, prepare?: (sim: Simulation) => void): number {
  const room = new Room();
  const a = room.addPlayer();
  room.addPlayer();
  if (start) room.sim.setPlayer(a.id, { x: start.x, y: 0, z: start.z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  // The client has the room's world, as a real one does (the Isla Highway crosses the east promenade these scripts use).
  const client = new Simulation(start ? CITY_WITH_BASE : MAINLAND);
  if (start) client.spawnVehicles();
  prepare?.(room.sim);
  prepare?.(client);
  const toServer: { at: number; inputs: InputCommand[] }[] = [];
  const toClient: { at: number; m: SnapshotMessage }[] = [];
  const recent: InputCommand[] = [];
  let predictor: Predictor | null = null;
  let seq = 0;
  let t = 0;
  let nextTick = 0;
  let nextFrame = 0;
  let lastFrame = 0;
  let accumulator = 0;
  let worst = 0;
  const publish = (): void => {
    const m = encode({ type: MessageType.Snapshot, tick: room.tick, ack: a.ack, players: room.snapshotPlayers(), vehicles: room.snapshotVehicles(), chunks: [], shots: [], blasts: [], peds: [] });
    toClient.push({ at: t + oneWay, m: decode(m) as SnapshotMessage });
  };
  publish();
  while (t < (start ? 14 : 8)) {
    t = Math.min(nextTick, nextFrame);
    while (toServer.length && toServer[0]!.at <= t) room.receiveInputs(a.id, toServer.shift()!.inputs);
    if (t === nextTick) {
      room.step();
      if (room.tick % 2 === 0) publish();
      nextTick += TICK_DT;
    }
    if (t === nextFrame) {
      while (toClient.length && toClient[0]!.at <= t) {
        const m = toClient.shift()!.m;
        predictor ??= new Predictor(client, a.id);
        const before = predictor.state ? { ...predictor.state } : null;
        predictor.reconcile({ ...m.players.find((p) => p.id === a.id)! }, m.vehicles, m.ack);
        if (before) worst = Math.max(worst, Math.hypot(before.x - predictor.state!.x, before.y - predictor.state!.y, before.z - predictor.state!.z));
      }
      accumulator += Math.min(0.25, t - lastFrame);
      lastFrame = t;
      while (accumulator >= TICK_DT) {
        accumulator -= TICK_DT;
        if (!predictor) continue;
        const cmd = quantizeInput({ seq: ++seq, ...script(t) });
        predictor.apply(cmd);
        recent.push(cmd);
        if (recent.length > 4) recent.shift();
        toServer.push({ at: t + oneWay, inputs: [...recent] });
      }
      nextFrame += frameInterval;
    }
  }
  return worst;
}

describe('prediction through the wire', () => {
  // Regression: the character controller stalled for a tick every second or so on flat ground,
  // starting from slightly different (quantized) states on each side. Each stall became a
  // 10 to 30 cm correction at every frame rate, seen in the 150 ms e2e test.
  it.each([60, 30, 2])('keeps corrections under 3 cm at %i fps with 150 ms round trip', (fps) => {
    expect(largestCorrection(1 / fps)).toBeLessThan(0.03);
  });
});

describe('prediction through the wire, along the seawall', () => {
  // Regression: sliding along any wall, the client's replay started from the snapshot's rounded state
  // (float32 position, cm/s velocity) while the server carried on from its unrounded one, and the
  // character controller's slide turned that into 5 to 25 cm corrections. The sim now keeps players
  // on the wire's grid (snapPlayerToWire). Walking north-east along the east promenade, pressed
  // against the parapet but not straight on, so it never vaults.
  it.each([60, 30])('keeps corrections under 3 cm sliding along the seawall at %i fps', (fps) => {
    expect(largestCorrection(1 / fps, 0.075, () => ({ moveX: 0.6, moveZ: -1, yaw: 0, buttons: 0 }), { x: 42, z: 20 })).toBeLessThan(0.03);
  });
});

describe('prediction through the wire, in the water', () => {
  // Vault the east seawall, swim out, dive, surface, swim back and climb out.
  const swim: Script = (t) => {
    if (t < 4) return { moveX: 1, moveZ: 0, yaw: 0, buttons: 0 };
    if (t < 6) return { moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive };
    if (t < 8) return { moveX: 0.7, moveZ: -0.7, yaw: 0, buttons: Buttons.Rise };
    return { moveX: -1, moveZ: 0, yaw: 0, buttons: 0 };
  };
  it.each([60, 30])('keeps a swimmer\'s corrections under 3 cm at %i fps with 150 ms round trip', (fps) => {
    expect(largestCorrection(1 / fps, 0.075, swim, { x: 40, z: 20 })).toBeLessThan(0.03);
  });

  // Step aboard the cruiser off the east promenade, take her out and swing her about.
  let used = false;
  const sail: Script = (t) => {
    if (t < 0.1) used = false;
    const use = t > 0.5 && !used ? Buttons.Use : 0;
    if (use) used = true;
    if (t < 1) return { moveX: 0, moveZ: 0, yaw: 0, buttons: use };
    if (t < 4) return { moveX: 0.6, moveZ: -1, yaw: 0, buttons: 0 };
    if (t < 9) return { moveX: 1, moveZ: -1, yaw: 0, buttons: 0 };
    return { moveX: -0.5, moveZ: -1, yaw: 0, buttons: 0 };
  };
  // Out in the bay, 4 m off the wall.
  const offshore = (sim: Simulation): void => {
    const boat = sim.vehicles.get(BOAT_ID_BASE)!;
    sim.setVehicle({ ...boat, x: boat.x + 4 });
  };
  it.each([60, 30])('keeps a boat\'s corrections under 3 cm at %i fps with 150 ms round trip', (fps) => {
    expect(largestCorrection(1 / fps, 0.075, sail, { x: 42.5, z: 30 }, offshore)).toBeLessThan(0.03);
  });
  // Leaving the mooring, the stern scrapes the seawall as she turns away.
  it.each([60, 30])('keeps corrections under 3 cm while a boat scrapes off its mooring at %i fps', (fps) => {
    expect(largestCorrection(1 / fps, 0.075, sail, { x: 42.5, z: 30 })).toBeLessThan(0.03);
  });
});
