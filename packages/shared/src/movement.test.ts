import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { Buttons, createPlayerState, RUN_SPEED, SPRINT_SPEED, stepPlayer } from './movement';

const forward = (seq: number, buttons = 0) => ({ seq, moveX: 0, moveZ: -1, yaw: 0, buttons });

function run(ticks: number, buttons = 0) {
  let s = createPlayerState();
  for (let i = 0; i < ticks; i++) s = stepPlayer(s, forward(i, buttons), TICK_DT);
  return s;
}

describe('stepPlayer', () => {
  it('is deterministic', () => {
    expect(run(90)).toEqual(run(90));
  });

  it('accelerates to run speed and faces the direction of travel', () => {
    const s = run(60);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(RUN_SPEED, 1);
    expect(s.z).toBeLessThan(0);
    expect(s.yaw).toBeCloseTo(0, 5);
  });

  it('sprints faster than it runs', () => {
    expect(Math.hypot(run(60, Buttons.Sprint).vz)).toBeCloseTo(SPRINT_SPEED, 1);
  });

  it('does not move faster diagonally', () => {
    let s = createPlayerState();
    for (let i = 0; i < 60; i++) s = stepPlayer(s, { seq: i, moveX: 1, moveZ: -1, yaw: 0, buttons: 0 }, TICK_DT);
    expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(RUN_SPEED, 1);
  });

  it('moves relative to the camera yaw', () => {
    let s = createPlayerState();
    for (let i = 0; i < 30; i++) s = stepPlayer(s, { seq: i, moveX: 0, moveZ: -1, yaw: Math.PI / 2, buttons: 0 }, TICK_DT);
    // Yaw +90° turns "forward" from -Z to -X.
    expect(s.x).toBeLessThan(-1);
    expect(Math.abs(s.z)).toBeLessThan(1e-6);
  });

  it('keeps its facing when it stops', () => {
    let s = run(30);
    for (let i = 0; i < 60; i++) s = stepPlayer(s, { seq: i, moveX: 0, moveZ: 0, yaw: 2, buttons: 0 }, TICK_DT);
    expect(s.yaw).toBeCloseTo(0, 5);
  });
});
