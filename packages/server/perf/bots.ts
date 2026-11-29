import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { Buttons, decode, encode, MessageType, SLICE_BLOCK, type InputCommand, type SnapshotMessage } from '@game/shared';

const cafe = SLICE_BLOCK.buildings.find((b) => b.id === 'cafe')!;
const car = SLICE_BLOCK.vehicles[0]!;
/** Swing out into the avenue first, so the run-up to the café clears the midrise's corner. */
const SWING = { x: cafe.x + cafe.w / 2 + 12, z: -4 };

export interface Bot {
  stop(): void;
}

/**
 * A scripted player on a real socket. Role `driver` walks to the Cheetah, gets in and drives
 * it into the café; any other index walks slow laps, every third one sprinting.
 */
export function startBot(wsUrl: string, role: 'driver' | number, onSnapshot?: (m: SnapshotMessage, bytes: number) => void): Promise<Bot> {
  const ws = new WebSocket(wsUrl);
  ws.binaryType = 'arraybuffer';
  let id = 0;
  let seq = 0;
  let last: SnapshotMessage | null = null;
  let phase: 'walk' | 'board' | 'drive' = 'walk';
  let pressedAt = -1;
  let leg = 0;
  ws.on('message', (data: ArrayBuffer) => {
    const m = decode(data);
    if (m.type === MessageType.Hello) id = m.playerId;
    if (m.type === MessageType.Snapshot) {
      last = m;
      onSnapshot?.(m, data.byteLength);
    }
  });
  const timer = setInterval(() => {
    if (ws.readyState !== WebSocket.OPEN || !last) return;
    const me = last.players.find((p) => p.id === id);
    if (!me) return;
    const t = performance.now() / 1000;
    let input: InputCommand;
    if (role === 'driver') {
      if (phase === 'drive' && leg === 0 && Math.hypot(me.x - SWING.x, me.z - SWING.z) < 4) leg = 1;
      const target = phase === 'walk' ? car : leg === 0 ? SWING : { x: cafe.x, z: cafe.z };
      const dx = target.x - me.x;
      const dz = target.z - me.z;
      if (phase === 'walk' && Math.hypot(dx, dz) < 3.5) phase = 'board';
      if (phase === 'board' && me.vehicle) phase = 'drive';
      const want = Math.atan2(-dx, -dz);
      if (phase === 'drive') {
        // Positive steer turns right (yaw decreases). Ease off the throttle in tight turns.
        const err = Math.atan2(Math.sin(want - me.yaw), Math.cos(want - me.yaw));
        input = { seq: ++seq, moveX: Math.max(-1, Math.min(1, -err * 2)), moveZ: Math.abs(err) > 0.4 ? -0.3 : -1, yaw: 0, buttons: 0 };
      } else {
        // Use toggles on every input that carries it, so press once and wait for the snapshot.
        const press = phase === 'board' && t - pressedAt > 0.5;
        if (press) pressedAt = t;
        input = { seq: ++seq, moveX: 0, moveZ: phase === 'walk' ? -1 : 0, yaw: want, buttons: press ? Buttons.Use : 0 };
      }
    } else {
      input = { seq: ++seq, moveX: 0.3, moveZ: -1, yaw: role * 0.7 + t * 0.4, buttons: role % 3 === 0 ? Buttons.Sprint : 0 };
    }
    ws.send(encode({ type: MessageType.Input, inputs: [input] }));
  }, 1000 / 30);
  return new Promise((resolve, reject) => {
    ws.once('error', reject);
    ws.once('open', () => resolve({ stop: () => { clearInterval(timer); ws.close(); } }));
  });
}
