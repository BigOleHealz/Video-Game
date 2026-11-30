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

  // Regression: the body faced the direction of travel while shots left along the camera yaw, so a player
  // strafing or running past a target shot one way while facing another.
  it('faces the aim, not the direction of travel, while firing or aiming', () => {
    for (const held of [Buttons.Fire, Buttons.Aim]) {
      let s = createPlayerState();
      // Camera looks north (yaw 0), the player strafes east.
      for (let i = 0; i < 30; i++) s = stepPlayer(s, { seq: i, moveX: 1, moveZ: 0, yaw: 0, buttons: held }, TICK_DT);
      expect(s.vx).toBeGreaterThan(RUN_SPEED * 0.9);
      expect(s.yaw).toBeCloseTo(0, 5);
      // Standing still and firing turns to face the shot, and keeps that facing after letting go.
      for (let i = 0; i < 30; i++) s = stepPlayer(s, { seq: i, moveX: 0, moveZ: 0, yaw: 2.5 + 2 * Math.PI, buttons: held }, TICK_DT);
      expect(s.yaw).toBeCloseTo(2.5, 5);
      for (let i = 0; i < 5; i++) s = stepPlayer(s, { seq: i, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
      expect(s.yaw).toBeCloseTo(2.5, 5);
      // Letting go while moving turns back to the direction of travel.
      for (let i = 0; i < 30; i++) s = stepPlayer(s, { seq: i, moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
      expect(s.yaw).toBeCloseTo(-Math.PI / 2, 2);
    }
  });
});
