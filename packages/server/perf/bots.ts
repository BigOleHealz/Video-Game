import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { Buttons, decode, encode, knockableProps, MessageType, MAINLAND, PropKind, type InputCommand, type SnapshotMessage } from '@game/shared';

const cafe = MAINLAND.buildings.find((b) => b.id === 'cafe')!;
const car = MAINLAND.vehicles[0]!;
/**
 * Drive up the avenue towards the cross street, then run in at the café's south face. The turn starts 19 m short of
 * the face: from 11 m the car swung wide at 16 m/s into the traffic signal on the corner, which since signals became
 * solid (#292) folds over and leaves the car 40% of its speed, too slow to break the café (the soak's crash bot failed).
 * Half a metre left of the lane's centre, so the car passes the signal on the near corner of the cross street with a
 * metre and more to spare.
 */
const SWING = { x: car.x - 0.5, z: cafe.z + cafe.d / 2 + 19 };
/**
 * The run in crosses the corner sidewalk between the traffic signal and the street lamp by the café's south-west corner.
 * Both are walls to a slow car (a lamp below 4 m/s). Aiming at the café's centre took the car past the lamp with a metre
 * to spare, on a line that wandered 3 m from run to run, so one nudge (a traffic car) left it sat against the lamp, and
 * creeping forward from there never broke the café (the crash bot failed on b9c765f). So the bot follows a fixed line
 * from SWING through the middle of the gap, and backs out along it for a fresh run when it gets stuck near the end.
 */
const corner = { x: cafe.x - cafe.w / 2, z: cafe.z + cafe.d / 2 };
const nearest = (kind: PropKind): { x: number; z: number } =>
  knockableProps(MAINLAND).filter((p) => p.kind === kind).reduce((a, b) => (Math.hypot(a.x - corner.x, a.z - corner.z) < Math.hypot(b.x - corner.x, b.z - corner.z) ? a : b));
const GAP = ((a, b) => ({ x: (a.x + b.x) / 2, z: (a.z + b.z) / 2 }))(nearest(PropKind.Signal), nearest(PropKind.LampPost));
const RUN_IN = ((dx, dz) => ({ x: dx / Math.hypot(dx, dz), z: dz / Math.hypot(dx, dz) }))(GAP.x - SWING.x, GAP.z - SWING.z);
/** Metres along the run in: how far ahead of itself the car aims, and how far short of the gap it backs out to for another go. */
const LOOK_AHEAD = 8;
const BACK_OUT = 9;
/** Where the run in meets the gap and the café's middle, and how far past the café counts as a miss. */
const GAP_AT = (GAP.x - SWING.x) * RUN_IN.x + (GAP.z - SWING.z) * RUN_IN.z;
const CAFE_AT = (cafe.x - SWING.x) * RUN_IN.x + (cafe.z - SWING.z) * RUN_IN.z;
const MISSED = 6;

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
  /** When the car got stuck on the run in and began backing out for another go, or -1. */
  let backingSince = -1;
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
      // On the run in, aim at the point LOOK_AHEAD along the line from wherever the car is, so it settles onto the line.
      const along = (me.x - SWING.x) * RUN_IN.x + (me.z - SWING.z) * RUN_IN.z;
      // Past the café without breaking it: go round to SWING and start the run in again.
      if (leg === 1 && backingSince < 0 && along > CAFE_AT + MISSED) leg = 0;
      const ahead = { x: SWING.x + RUN_IN.x * (along + LOOK_AHEAD), z: SWING.z + RUN_IN.z * (along + LOOK_AHEAD) };
      const target = phase === 'walk' ? car : leg === 0 ? SWING : ahead;
      const dx = target.x - me.x;
      const dz = target.z - me.z;
      if (phase === 'walk' && Math.hypot(dx, dz) < 3.5) phase = 'board';
      if (phase === 'board' && me.vehicle) phase = 'drive';
      const want = Math.atan2(-dx, -dz);
      if (phase === 'drive') {
        // Positive steer turns right (yaw decreases). Ease off the throttle in tight turns.
        const err = Math.atan2(Math.sin(want - me.yaw), Math.cos(want - me.yaw));
        const speed = Math.abs(last.vehicles.find((v) => v.id === me.vehicle)?.speed ?? 0);
        if (speed > 2 || t < reverseUntil || backingSince >= 0) movingAt = t;
        if (leg === 1 && (backingSince >= 0 || along > GAP_AT - BACK_OUT)) {
          // Stuck near the end of the run in (a lamp, a traffic car, the café's wall): back straight out along the line and
          // go again, since nudging forward from a standstill never has the speed to break anything.
          if (backingSince < 0 && t - movingAt > 2) backingSince = t;
          if (backingSince >= 0 && (along < GAP_AT - BACK_OUT || t - backingSince > 5)) { backingSince = -1; movingAt = t; }
        } else if (t - movingAt > 2) {
          // Nose to nose with traffic that is waiting on us, a driver backs off and tries again.
          reverseUntil = t + 1.2;
        }
        if (t < reverseUntil || backingSince >= 0) input = { seq: ++seq, moveX: Math.max(-1, Math.min(1, err * 2)), moveZ: 1, yaw: 0, buttons: 0 };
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
