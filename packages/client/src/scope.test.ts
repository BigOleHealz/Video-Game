import { describe, expect, it } from 'vitest';
import { BREATH_HOLD, KICK_PITCH, kickAt, Scope, SWAY_HELD, SWAY_PRONE, SWAY_RADIUS, swayAt, swayScale, WINDED_TIME } from './scope';
import { boltPose, SNIPER_BOLT } from './weapons';

const ZOOMS = [14, 7, 3.6];
const STILL = { stance: 'stand', moving: false } as const;

/** Runs a scope for `seconds` at 60 fps, summing what it adds to the aim. */
function run(scope: Scope, seconds: number, on: boolean, opts: { zoomBy?: number; hold?: boolean } = {}) {
  let yaw = 0;
  let pitch = 0;
  let fov = 0;
  for (let i = 0; i < Math.round(seconds * 60); i++) {
    const r = scope.update(1 / 60, on, ZOOMS, i === 0 ? (opts.zoomBy ?? 1) : 1, !!opts.hold, STILL);
    yaw += r.dYaw;
    pitch += r.dPitch;
    fov = r.fov;
  }
  return { yaw, pitch, fov };
}

describe('sniper scope', () => {
  it('steps through the zoom ring with the wheel or a pinch, and stops at either end', () => {
    const scope = new Scope();
    expect(run(scope, 0.5, true).fov).toBe(14);
    // A wheel notch in (the camera's distance asked to shrink) is one step.
    expect(run(scope, 0.5, true, { zoomBy: 0.85 }).fov).toBe(7);
    expect(run(scope, 0.5, true, { zoomBy: 0.5 }).fov).toBe(3.6);
    expect(run(scope, 0.5, true, { zoomBy: 0.5 }).fov).toBe(3.6);
    expect(run(scope, 0.5, true, { zoomBy: 1.2 }).fov).toBe(7);
    expect(scope.magnification).toBeCloseTo(60 / 7);
    // Off the scope the wheel is the camera's again.
    expect(run(scope, 0.5, false, { zoomBy: 0.5 }).fov).toBe(7);
  });

  it('sways a little standing, much less prone, and least holding the breath', () => {
    expect(swayScale({ stance: 'prone', moving: false }, false, false)).toBe(SWAY_PRONE);
    expect(swayScale(STILL, true, false)).toBe(SWAY_HELD);
    expect(swayScale({ stance: 'stand', moving: true }, false, false)).toBeGreaterThan(1);
    // Winded beats holding: the breath ran out.
    expect(swayScale(STILL, true, true)).toBeGreaterThan(1);
    let most = 0;
    for (let t = 0; t < 30; t += 0.05) {
      const s = swayAt(t, SWAY_RADIUS);
      most = Math.max(most, Math.abs(s.yaw), Math.abs(s.pitch));
    }
    expect(most).toBeGreaterThan(SWAY_RADIUS * 0.6);
    expect(most).toBeLessThanOrEqual(SWAY_RADIUS);
  });

  it('moves the aim itself, and gives back all it added when the scope comes down', () => {
    const scope = new Scope();
    const up = run(scope, 2.3, true);
    expect(Math.abs(up.yaw) + Math.abs(up.pitch)).toBeGreaterThan(0);
    const down = run(scope, 1, false);
    expect(up.yaw + down.yaw).toBeCloseTo(0, 6);
    expect(up.pitch + down.pitch).toBeCloseTo(0, 6);
  });

  it('holds the breath for a few seconds, then leaves you winded until it comes back', () => {
    const scope = new Scope();
    run(scope, 1, true, { hold: true });
    expect(scope.holding).toBe(true);
    expect(scope.breath).toBeCloseTo(BREATH_HOLD - 1, 1);
    run(scope, BREATH_HOLD, true, { hold: true });
    expect(scope.holding).toBe(false);
    expect(scope.winded).toBeGreaterThan(0);
    run(scope, WINDED_TIME + 0.1, true);
    expect(scope.winded).toBe(0);
    expect(scope.breath).toBeGreaterThan(0);
  });

  it('kicks up on a shot and settles back', () => {
    expect(kickAt(0.05)).toBeCloseTo(KICK_PITCH);
    expect(kickAt(1.2)).toBeLessThan(KICK_PITCH * 0.01);
    const scope = new Scope();
    run(scope, 1, true);
    scope.shot();
    const kicked = run(scope, 0.05, true);
    expect(kicked.pitch).toBeGreaterThan(KICK_PITCH * 0.5);
    const settled = run(scope, 1.5, true);
    expect(kicked.pitch + settled.pitch).toBeLessThan(SWAY_RADIUS * 2);
  });
});

describe('sniper bolt', () => {
  it('turns up, draws back, runs home and turns down, all before the next round is ready', () => {
    expect(boltPose(0)).toEqual({ turn: 0, back: 0, hand: 0 });
    expect(boltPose(SNIPER_BOLT.upEnd).turn).toBeCloseTo(SNIPER_BOLT.lift);
    expect(boltPose(SNIPER_BOLT.back)).toMatchObject({ back: SNIPER_BOLT.stroke, hand: 1 });
    expect(boltPose(SNIPER_BOLT.home).back).toBeCloseTo(0);
    expect(boltPose(SNIPER_BOLT.end).turn).toBeCloseTo(0);
    expect(boltPose(SNIPER_BOLT.done)).toEqual({ turn: 0, back: 0, hand: 0 });
    // The server's bolt is 45 ticks (1.5 s): the hand is back on the grip well before.
    expect(SNIPER_BOLT.done).toBeLessThan(1.5);
  });
});
