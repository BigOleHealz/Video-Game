import { describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { ADS_SPEED, Buttons, createPlayerState, RUN_SPEED, SPRINT_SPEED, stepPlayer, turnRate, TURN_RATE_SPRINT } from './movement';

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

  it('walks no faster than ADS_SPEED down the sights, sprinting or not', () => {
    for (const extra of [0, Buttons.Sprint]) {
      const s = run(60, Buttons.Aim | Buttons.Sights | extra);
      expect(Math.hypot(s.vx, s.vz)).toBeCloseTo(ADS_SPEED, 2);
      expect(s.yaw).toBeCloseTo(0, 5);
    }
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

  describe('momentum', () => {
    const speedOf = (s: { vx: number; vz: number }) => Math.hypot(s.vx, s.vz);

    it('reaches a run quickly but builds to a sprint over about half a second', () => {
      expect(speedOf(run(8))).toBeGreaterThan(RUN_SPEED * 0.95);
      const early = speedOf(run(8, Buttons.Sprint));
      expect(early).toBeLessThan(SPRINT_SPEED * 0.75);
      expect(speedOf(run(25, Buttons.Sprint))).toBeCloseTo(SPRINT_SPEED, 1);
    });

    it('skids a short way when letting go at a sprint', () => {
      let s = run(40, Buttons.Sprint);
      const z = s.z;
      let ticks = 0;
      while (speedOf(s) > 0.05 && ticks < 60) {
        s = stepPlayer(s, { seq: 0, moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
        ticks++;
      }
      expect(ticks).toBeGreaterThan(6);
      expect(ticks).toBeLessThan(20);
      expect(z - s.z).toBeGreaterThan(0.6);
      expect(z - s.z).toBeLessThan(2);
    });

    it('plants and brakes before reversing at a sprint, facing the old way while braking', () => {
      let s = run(40, Buttons.Sprint);
      // Pull back: the stick now points +Z.
      const back = { seq: 0, moveX: 0, moveZ: 1, yaw: 0, buttons: Buttons.Sprint };
      s = stepPlayer(s, back, TICK_DT);
      expect(s.vz).toBeLessThan(0);
      expect(s.yaw).toBeCloseTo(0, 5);
      for (let i = 0; i < 30; i++) s = stepPlayer(s, back, TICK_DT);
      expect(s.vz).toBeGreaterThan(RUN_SPEED * 0.9);
      expect(Math.abs(s.yaw)).toBeCloseTo(Math.PI, 2);
    });

    it('carves a sprint turn rather than pivoting, but turns sharply at a run', () => {
      expect(turnRate(SPRINT_SPEED)).toBeCloseTo(TURN_RATE_SPRINT, 6);
      expect(turnRate(RUN_SPEED)).toBeGreaterThan(turnRate(SPRINT_SPEED) * 2);
      // A hard right at full sprint: a fifth of a second in, still heading mostly north (about a 2.2 m radius).
      let s = run(40, Buttons.Sprint);
      for (let i = 0; i < 6; i++) s = stepPlayer(s, { seq: 0, moveX: 1, moveZ: 0, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
      expect(-s.vz).toBeGreaterThan(s.vx);
      for (let i = 0; i < 20; i++) s = stepPlayer(s, { seq: 0, moveX: 1, moveZ: 0, yaw: 0, buttons: Buttons.Sprint }, TICK_DT);
      expect(s.vx).toBeGreaterThan(SPRINT_SPEED * 0.9);
      // The same turn at a run is done in a few ticks.
      let r = run(40);
      for (let i = 0; i < 8; i++) r = stepPlayer(r, { seq: 0, moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
      expect(r.vx).toBeGreaterThan(RUN_SPEED * 0.9);
    });
  });
});
