import { Buttons } from '@game/shared';
import { describe, expect, it } from 'vitest';
import { STICK_RADIUS, TouchState, stickToAxes } from './touch-controls';

describe('stickToAxes on foot', () => {
  it('ignores the dead zone', () => {
    expect(stickToAxes(2, 2, false)).toEqual({ moveX: 0, moveZ: 0, buttons: 0 });
  });
  it('walks on a light push, runs on a firm one, sprints past the ring', () => {
    expect(stickToAxes(0, -STICK_RADIUS * 0.3, false).buttons).toBe(Buttons.Walk);
    expect(stickToAxes(0, -STICK_RADIUS * 0.8, false).buttons).toBe(0);
    expect(stickToAxes(0, -STICK_RADIUS * 1.6, false).buttons).toBe(Buttons.Sprint);
  });
  it('pushing up is forward (negative moveZ) at full length', () => {
    const a = stickToAxes(0, -STICK_RADIUS * 0.3, false);
    expect(a.moveX).toBeCloseTo(0);
    expect(a.moveZ).toBeCloseTo(-1);
  });
});

describe('stickToAxes driving', () => {
  it('is analog: half push is partial throttle and no gait buttons', () => {
    const a = stickToAxes(0, -STICK_RADIUS * 0.5, true);
    expect(a.moveZ).toBeLessThan(-0.3);
    expect(a.moveZ).toBeGreaterThan(-0.7);
    expect(a.buttons).toBe(0);
  });
  it('caps at 1 and steers right with +x', () => {
    const a = stickToAxes(STICK_RADIUS * 3, 0, true);
    expect(a.moveX).toBe(1);
  });
});

describe('TouchState', () => {
  it('sprint button overrides walk on foot', () => {
    const t = new TouchState();
    t.stickY = -STICK_RADIUS * 0.3;
    t.sprint = true;
    expect(t.axes().buttons).toBe(Buttons.Sprint);
  });
  it('gas and brake drive the throttle axis only in a car', () => {
    const t = new TouchState();
    t.gas = true;
    expect(t.axes().moveZ).toBe(0);
    t.driving = true;
    expect(t.axes().moveZ).toBe(-1);
    t.gas = false;
    t.brake = true;
    expect(t.axes().moveZ).toBe(1);
  });
  it('the DRIFT button holds the handbrake, only in a car', () => {
    const t = new TouchState();
    t.handbrake = true;
    expect(t.axes().buttons & Buttons.Handbrake).toBe(0);
    t.driving = true;
    expect(t.axes().buttons & Buttons.Handbrake).toBe(Buttons.Handbrake);
    t.handbrake = false;
    expect(t.axes().buttons & Buttons.Handbrake).toBe(0);
  });
  it('wearing the jetpack, THRUST held climbs and CROUCH held lets down', () => {
    const t = new TouchState();
    t.jumpHeld = t.crouchHeld = true;
    expect(t.axes().buttons & (Buttons.Rise | Buttons.Dive)).toBe(0);
    t.jetpack = true;
    expect(t.axes().buttons & (Buttons.Rise | Buttons.Dive)).toBe(Buttons.Rise | Buttons.Dive);
    t.reset();
    expect(t.axes().buttons & (Buttons.Rise | Buttons.Dive)).toBe(0);
  });
  it('look deltas are consumed once', () => {
    const t = new TouchState();
    t.lookDx = 0.2;
    t.lookDy = -0.1;
    expect(t.takeLook()).toEqual({ dx: 0.2, dy: -0.1 });
    expect(t.takeLook()).toEqual({ dx: 0, dy: 0 });
  });
});

describe('touch controls in an aircraft', () => {
  it('CLIMB and DESCEND hold, SHOOT fires the gun and ROCKETS the rockets; the car pedals do nothing', () => {
    const t = new TouchState();
    t.driving = t.flying = t.gun = true;
    t.rise = true;
    expect(t.axes().buttons & Buttons.Rise).toBeTruthy();
    t.rise = false;
    t.dive = true;
    t.fire = true;
    t.sprint = true;
    const b = t.axes().buttons;
    expect(b & Buttons.Dive).toBeTruthy();
    expect(b & Buttons.Fire).toBeTruthy();
    expect(b & Buttons.Aim).toBeTruthy();
    t.gas = true;
    expect(t.axes().moveZ).toBe(0);
    // The Black Hawk has no gun: SHOOT does nothing.
    t.gun = false;
    expect(t.axes().buttons & (Buttons.Fire | Buttons.Aim)).toBe(0);
  });
});

describe('touch wingsuit', () => {
  it('flies on an analog stick while gliding: half a push is half the pitch', () => {
    const t = new TouchState();
    t.gliding = true;
    t.stickY = STICK_RADIUS * 0.5;
    const a = t.axes();
    expect(a.moveZ).toBeGreaterThan(0.3);
    expect(a.moveZ).toBeLessThan(0.7);
  });
});
