import { performance } from 'node:perf_hooks';
import { WebSocket } from 'ws';
import { Buttons, decode, encode, MessageType, type InputCommand, type SnapshotMessage } from '@game/shared';

import { CAFE_AT, CRASH_CAR, GAP_AT, MISSED, RUN_IN, runInBlocked, SWING, wayTracker } from './run-in';

const car = CRASH_CAR;
/** Metres along the run in: how far ahead of itself the car aims, and how far short of the gap it backs out to for another go. */
const LOOK_AHEAD = 8;
const BACK_OUT = 9;
/** Longest the bot waits for the run in to clear before going anyway (seconds): the server perf gives it 20 s in all. */
const MAX_WAIT = 6;
/** How far short of SWING the bot waits, so it reaches the turn at speed (metres). */
const STAGE = 16;
/**
 * Knocked this far off the run in's line (metres), the bot gives the run up and goes round to SWING for a fresh one: the
 * soak's bot finished 22 m off the line, out on the cross street at 14 m/s with the café whole (faster-first-join,
 * 2026-12-02), still steering for a point on the line it never got back to. Wide of the 5-6 m a car is thrown sideways
 * when it hits the café.
 */
const OFF_LINE = 8;
/**
 * Rams on one run in before the bot gives the crossing back: it reverses out past SWING and takes the run in again from
 * the start, through the wait for traffic. Traffic queued at the crossing waits on the bot while the bot rams the queue
 * from a few metres back at 7 m/s, which never wrecks anything: the soak's bot did that for its whole 120 s on #1580's
 * first run (traffic stood at the signal by the café, eight cars at a standstill).
 */
const RAMS_BEFORE_RETREAT = 3;
/** How far behind SWING the retreat goes (metres along the run in): the hold then backs off to STAGE and waits. */
const RETREAT_TO = -6;

export interface Bot {
  stop(): void;
  /** Where the bot is and the cars around it, for a failed run's log. */
  describe(): string;
}

/** Where the lap walkers' turning starts (s): the uptime a local perf:server run reached when its bots set off. */
const WALK_TURN_FROM = 6.4;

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
  /** Whether the car covers ground (run-in.ts): its speed alone reads high while it is pinned against a standing car. */
  const makingWay = wayTracker();
  let reverseUntil = 0;
  /** When the car got stuck on the run in and began backing out for another go, or -1. */
  let backingSince = -1;
  /** When the bot began waiting short of the run in for traffic to clear it, or -1. */
  let waitingSince = -1;
  /** Rams on this run in that broke nothing (each ends in a back-out). */
  let rams = 0;
  /** Where the driver was each half second over the last 20 s, printed by describe() when a run fails. */
  const trail: string[] = [];
  let trailAt = 0;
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
      const vehicles = last.vehicles;
      // Wait short of the run in while a car stands in it or drives at the crossing: ramming traffic shoved a car into the
      // gap by the café, where the bot then sat stuck behind it for the rest of the run (soak and server perf, 2026-12-02).
      const blocked = phase === 'drive' && leg === 0 && runInBlocked(vehicles, me.vehicle);
      if (blocked && waitingSince < 0) waitingSince = t;
      const hold = blocked && t - waitingSince < MAX_WAIT;
      if (!blocked) waitingSince = -1;
      if (phase === 'drive' && leg === 0 && !hold && Math.hypot(me.x - SWING.x, me.z - SWING.z) < 4) leg = 1;
      // On the run in, aim at the point LOOK_AHEAD along the line from wherever the car is, so it settles onto the line.
      const along = (me.x - SWING.x) * RUN_IN.x + (me.z - SWING.z) * RUN_IN.z;
      // Past the café without breaking it, or knocked well off the line: go round to SWING and start the run in again.
      const across = Math.abs((me.x - SWING.x) * RUN_IN.z - (me.z - SWING.z) * RUN_IN.x);
      if (leg === 1 && backingSince < 0 && (along > CAFE_AT + MISSED || across > OFF_LINE)) leg = 0;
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
        const way = makingWay(me.x, me.z, t);
        if ((speed > 2 && way) || t < reverseUntil || backingSince >= 0) movingAt = t;
        if (leg === 1 && (backingSince >= 0 || along > GAP_AT - BACK_OUT)) {
          // Stuck near the end of the run in (a lamp, a traffic car, the café's wall): back straight out along the line and
          // go again, since nudging forward from a standstill never has the speed to break anything.
          if (backingSince < 0 && t - movingAt > 2) { backingSince = t; rams++; }
          const retreat = rams >= RAMS_BEFORE_RETREAT;
          if (backingSince >= 0 && (along < (retreat ? RETREAT_TO : GAP_AT - BACK_OUT) || t - backingSince > (retreat ? 12 : 5))) {
            backingSince = -1;
            movingAt = t;
            if (retreat) { rams = 0; leg = 0; }
          }
        } else if (t - movingAt > 2) {
          // Nose to nose with traffic that is waiting on us, a driver backs off and tries again.
          reverseUntil = t + 1.2;
        }
        const forward = last.vehicles.find((v) => v.id === me.vehicle)?.speed ?? 0;
        if (t - trailAt >= 0.5) {
          trailAt = t;
          trail.push(`${me.x.toFixed(1)},${me.z.toFixed(1)} v${forward.toFixed(0)} leg${leg}${hold ? ' hold' : ''}${backingSince >= 0 ? ' back' : ''}${t < reverseUntil ? ' rev' : ''}`);
          if (trail.length > 40) trail.shift();
        }
        const fromSwing = Math.hypot(me.x - SWING.x, me.z - SWING.z);
        if (hold && fromSwing < STAGE) {
          // Wait well short of SWING, so the run in still starts at speed: from a standstill at SWING the car crept into
          // the corner signal and stopped against it. Back away (nose still to SWING) to STAGE metres out, then stand.
          movingAt = t;
          const back = fromSwing < STAGE - 2;
          input = { seq: ++seq, moveX: back ? Math.max(-1, Math.min(1, err * 2)) : 0, moveZ: back || forward > 0.5 ? 1 : 0, yaw: 0, buttons: 0 };
        } else if (t < reverseUntil || backingSince >= 0) input = { seq: ++seq, moveX: Math.max(-1, Math.min(1, err * 2)), moveZ: 1, yaw: 0, buttons: 0 };
        else input = { seq: ++seq, moveX: Math.max(-1, Math.min(1, -err * 2)), moveZ: Math.abs(err) > 0.4 ? -0.3 : -1, yaw: 0, buttons: 0 };
      } else {
        // Use toggles on every input that carries it, so press once and wait for the snapshot.
        const press = phase === 'board' && t - pressedAt > 0.5;
        if (press) pressedAt = t;
        input = { seq: ++seq, moveX: 0, moveZ: phase === 'walk' ? -1 : 0, yaw: want, buttons: press ? Buttons.Use : 0 };
      }
    } else {
      // Turning on the bot's own input count, not the clock: the process's uptime (the warm-up's length, the runner's speed)
      // used to set where each walker went, so runs walked different streets and interiors and the tick's mean followed
      // the route. WALK_TURN_FROM keeps the route a local run used to take (its walkers started ~6.4 s into the process).
      input = { seq: ++seq, moveX: 0.3, moveZ: -1, yaw: role * 0.7 + (WALK_TURN_FROM + seq / 30) * 0.4, buttons: role % 3 === 0 ? Buttons.Sprint : 0 };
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
        return JSON.stringify({ phase, leg, me: me && { x: +me.x.toFixed(1), z: +me.z.toFixed(1), vehicle: me.vehicle }, cars: cars.map((v) => ({ id: v.id, x: +v.x.toFixed(1), z: +v.z.toFixed(1), speed: +v.speed.toFixed(1), driver: v.driver, wrecked: v.wrecked })), trail });
      },
    }));
  });
}
