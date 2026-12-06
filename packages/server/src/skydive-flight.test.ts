import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY_WITH_BASE, initPhysics, Medal, MoveMode, SKYDIVE_COURSES, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/**
 * The ring courses flown on the real server sim with player inputs only (no teleporting through gates), so the medal
 * times are checked against how the wingsuit and canopy actually fly (#1021: gold took a third of its time, so every
 * finisher got it). The canopy opens after the last ring once below `openBelow` m, then steers for the pad and flares low. Sprint spreads the suit
 * (held running off the roof, pressed once out of a helicopter).
 */
function fly(courseId: number, start: { x: number; y: number; z: number; vz: number; yaw: number; fall: boolean }, forward: number, openBelow: number) {
  const course = SKYDIVE_COURSES.find((c) => c.id === courseId)!;
  const room = new Room(CITY_WITH_BASE, { traffic: 0, peds: 0, police: false, cruisers: false, drawbridges: false });
  const id = room.addPlayer().id;
  // (The first ticks place a newcomer at the spawn.)
  for (let i = 0; i < 5; i++) room.step();
  room.sim.setPlayer(id, { x: start.x, y: start.y, z: start.z, vx: 0, vz: start.vz, yaw: start.yaw, vehicle: 0, health: 100, ...(start.fall ? { mode: MoveMode.Fall, move: 0 } : {}) });
  let seq = 0;
  let opened = -1;
  for (let t = 0; t < 30 * 90; t++) {
    const p = room.sim.players.get(id)!;
    const you = room.skydive.stateFor(id).you;
    if (t > 30 && you.phase !== 'running' && you.phase !== 'idle') return { you, room };
    if (opened < 0 && you.gate >= course.gates.length && p.y < openBelow) opened = t;
    const chute = opened >= 0;
    const pad = course.pad;
    const near = Math.hypot(pad.x - p.x, pad.z - p.z);
    const input: InputCommand = chute
      ? { seq: ++seq, moveX: 0, moveZ: near > 1 ? -1 : 0, yaw: Math.atan2(-(pad.x - p.x), -(pad.z - p.z)), view: room.tick, buttons: t === opened || p.y < 6 ? Buttons.Jump : 0 }
      : { seq: ++seq, moveX: 0, moveZ: forward, yaw: start.yaw, view: room.tick, buttons: !start.fall || t === 12 ? Buttons.Sprint : 0 };
    room.receiveInputs(id, [input]);
    room.step();
  }
  throw new Error('the run never ended');
}

const plunge = { x: -118, y: 96.5, z: 44, vz: 0, yaw: -Math.PI / 2, fall: false };
const avenue = { x: 0, y: 232, z: -350, vz: 30, yaw: Math.PI, fall: true };

describe('skydive courses flown on the sim', () => {
  it('Palma Plunge: sprinting off the roof edge takes every ring and lands in the pad for gold', () => {
    const { you } = fly(2, plunge, -1, 999);
    expect(you).toMatchObject({ phase: 'finished', misses: 0, medal: Medal.Gold });
  });

  it('Avenue Drop: gold only for opening the canopy low; opening straight after the last ring is silver', () => {
    const late = fly(3, avenue, 0, 20).you;
    expect(late).toMatchObject({ phase: 'finished', misses: 0, medal: Medal.Gold });
    const early = fly(3, avenue, 0, 999).you;
    expect(early).toMatchObject({ phase: 'finished', misses: 0, medal: Medal.Silver });
  });

  it('Avenue Drop: a missed ring holding back the whole way is no better than bronze', () => {
    const you = fly(3, avenue, 1, 999).you;
    expect(you.phase).toBe('finished');
    expect(you.misses).toBeGreaterThan(0);
    expect(you.medal).toBeLessThanOrEqual(Medal.Bronze);
  });
});
