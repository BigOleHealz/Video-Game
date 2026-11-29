import { beforeAll, describe, expect, it } from 'vitest';
import { decode, encode, initPhysics, MessageType, Predictor, quantizeInput, Simulation, MAINLAND, TICK_DT, type InputCommand, type SnapshotMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/**
 * One client and a room in virtual time, with every message going through the real codec and a
 * fixed one-way delay. The client renders at `frameInterval` and samples input at 30 Hz like
 * main.ts (frame time clamped to 0.25 s). Walks north, then turns west into the midrise.
 * Returns the largest jump in the raw prediction caused by a reconcile.
 */
function largestCorrection(frameInterval: number, oneWay = 0.075): number {
  const room = new Room();
  const a = room.addPlayer();
  room.addPlayer();
  const client = new Simulation(MAINLAND);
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
  while (t < 8) {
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
        if (before) worst = Math.max(worst, Math.hypot(before.x - predictor.state!.x, before.z - predictor.state!.z));
      }
      accumulator += Math.min(0.25, t - lastFrame);
      lastFrame = t;
      while (accumulator >= TICK_DT) {
        accumulator -= TICK_DT;
        if (!predictor) continue;
        const cmd = quantizeInput({ seq: ++seq, moveX: 0, moveZ: -1, yaw: t > 4 ? Math.PI / 2 : 0, buttons: 0 });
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
