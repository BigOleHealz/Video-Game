import { describe, expect, it } from 'vitest';
import { ChaseYaw, JetCamera } from './chase-camera';
import { stickAfter } from './input';

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const dt = 1 / 60;

describe('chase camera yaw', () => {
  it('swings behind the car once on getting in', () => {
    const c = new ChaseYaw();
    let yaw = 2;
    for (let i = 0; i < 60 * 4; i++) yaw = c.update(yaw, 0, false, dt);
    expect(Math.abs(wrap(yaw))).toBeLessThan(0.02);
  });

  it('never pulls a look-back round behind the car, however long it is held', () => {
    const c = new ChaseYaw();
    let yaw = 0;
    for (let i = 0; i < 60; i++) yaw = c.update(yaw, 0, false, dt);
    // The player looks back over their shoulder, then lets go of the mouse.
    yaw += Math.PI;
    yaw = c.update(yaw, 0, true, dt);
    for (let i = 0; i < 60 * 20; i++) yaw = c.update(yaw, 0, false, dt);
    expect(Math.abs(wrap(yaw - Math.PI))).toBeLessThan(1e-9);
  });

  it('turns with the car, so the view keeps its angle to the car through a corner', () => {
    const c = new ChaseYaw();
    let yaw = 0;
    for (let i = 0; i < 60 * 3; i++) yaw = c.update(yaw, 0, false, dt);
    yaw = c.update(yaw + 0.8, 0, true, dt);
    let car = 0;
    for (let i = 0; i < 60 * 5; i++) {
      car += 0.6 * dt;
      yaw = c.update(yaw, car, false, dt);
    }
    expect(Math.abs(wrap(yaw - car - 0.8))).toBeLessThan(1e-6);
  });

  it('cancels the getting-in swing as soon as the player looks around', () => {
    const c = new ChaseYaw();
    let yaw = c.update(2, 0, false, dt);
    yaw = c.update(yaw, 0, true, dt);
    const held = yaw;
    for (let i = 0; i < 60 * 4; i++) yaw = c.update(yaw, 0, false, dt);
    expect(yaw).toBeCloseTo(held, 9);
  });

  it('leaves the on-foot camera alone', () => {
    const c = new ChaseYaw();
    expect(c.update(1.3, null, false, dt)).toBe(1.3);
    for (let i = 0; i < 100; i++) expect(c.update(1.3, null, false, dt)).toBe(1.3);
  });
});

describe('jet chase camera', () => {
  it('looks along the nose, and comes over the top of a loop with it rather than swinging round to the side', () => {
    const cam = new JetCamera();
    const first = cam.update({ yaw: 0.5, pitch: -0.3 }, 1 / 60);
    expect(first.heading).toBeCloseTo(0.5, 6);
    // Nose up 0.3 rad: the view pitches up with it, a little under the nose.
    expect(first.pitch).toBeGreaterThan(0.15);
    expect(first.pitch).toBeLessThan(0.3);
    // A loop at 0.6 rad/s seen at 60 fps: the nose's elevation runs 0..2π; past vertical the yaw flips by π and the
    // pitch comes back down (the Euler angles of the same continuous motion).
    let worstSide = 0;
    for (let i = 0; i <= 600; i++) {
      const e = (i / 600) * Math.PI * 2;
      const up = Math.cos(e) < 0;
      const yaw = up ? 0.5 + Math.PI : 0.5;
      const pitch = -Math.atan2(Math.sin(e), Math.abs(Math.cos(e)));
      const v = cam.update({ yaw, pitch }, 1 / 60);
      // Wherever the camera faces horizontally, it's along the loop's plane (ahead or back), never off to the side.
      const side = Math.abs(Math.sin(v.heading - 0.5)) * Math.cos(v.pitch);
      worstSide = Math.max(worstSide, side);
      expect(Math.abs(v.pitch)).toBeLessThanOrEqual(1.4);
    }
    expect(worstSide).toBeLessThan(0.02);
  });
});

describe('jet stick from the mouse', () => {
  it('pulls with the mouse moving up, tops out at full, and springs back to the centre', () => {
    // About 100 px of mouse (0.25 rad) is a full pull; down pushes.
    expect(stickAfter(0, 0.125, 0)).toBeCloseTo(0.5, 6);
    expect(stickAfter(0, 1, 0)).toBe(1);
    expect(stickAfter(0, -0.1, 0)).toBeCloseTo(-0.4, 6);
    // Let go: under a third left after half a second.
    let s = 1;
    for (let i = 0; i < 15; i++) s = stickAfter(s, 0, 1 / 30);
    expect(s).toBeLessThan(0.33);
    expect(s).toBeGreaterThan(0);
  });
});
