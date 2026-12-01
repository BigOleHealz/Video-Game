import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { Buttons, decode, encode, MessageType, MAINLAND, type InputCommand, type SnapshotMessage } from '@game/shared';

const cafe = MAINLAND.buildings.find((b) => b.id === 'cafe')!;
const car = MAINLAND.vehicles[0]!;
/**
 * Drive up the avenue towards the cross street, then turn in at the café's south face. The turn starts 19 m short of
 * the face: from 11 m the car swung wide at 16 m/s into the traffic signal on the corner, which since signals became
 * solid (#292) folds over and leaves the car 40% of its speed, too slow to break the café (the soak's crash bot failed).
 */
const SWING = { x: car.x, z: cafe.z + cafe.d / 2 + 19 };

export interface Bot {
  stop(): void;
  /** Where the bot is and the cars around it, for a failed run's log. */
  describe(): string;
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
  /** When the car last made way, and until when it is backing out of a jam. */
  let movingAt = performance.now() / 1000;
  let reverseUntil = 0;
  /** Where the car was when it last made way: pinned against a car, its wheels can spin with the speed still high. */
  let lastX = 0;
  let lastZ = 0;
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
        // Nose to nose with traffic that is waiting on us, a driver backs off and tries again. Stuck is judged by where the
        // car is, not its speed: pinned against a car, the wheels can spin with the speed still high (a soak run, PR #281).
        const moved = Math.hypot(me.x - lastX, me.z - lastZ) > 1;
        if (moved) {
          lastX = me.x;
          lastZ = me.z;
        }
        if (moved || t < reverseUntil) movingAt = t;
        if (t - movingAt > 2) reverseUntil = t + 1.2;
        if (t < reverseUntil) input = { seq: ++seq, moveX: Math.max(-1, Math.min(1, err * 2)), moveZ: 1, yaw: 0, buttons: 0 };
        else input = { seq: ++seq, moveX: Math.max(-1, Math.min(1, -err * 2)), moveZ: Math.abs(err) > 0.4 ? -0.3 : -1, yaw: 0, buttons: 0 };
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
    ws.once('open', () => resolve({
      stop: () => { clearInterval(timer); ws.close(); },
      describe: () => {
        const snap = last as SnapshotMessage | null;
        const me = snap?.players.find((p) => p.id === id);
        const cars = (snap?.vehicles ?? []).filter((v) => !me || Math.hypot(v.x - me.x, v.z - me.z) < 20);
        return JSON.stringify({ phase, leg, me: me && { x: +me.x.toFixed(1), z: +me.z.toFixed(1), vehicle: me.vehicle }, cars: cars.map((v) => ({ id: v.id, x: +v.x.toFixed(1), z: +v.z.toFixed(1), speed: +v.speed.toFixed(1), driver: v.driver, wrecked: v.wrecked })) });
      },
    }));
  });
}
