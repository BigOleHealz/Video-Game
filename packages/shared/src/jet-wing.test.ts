import { describe, expect, it } from 'vitest';
import { Buttons, MoveMode, type PlayerState } from './movement';
import { BOOST_THROTTLE, burn, CRUISE_THROTTLE, WING_FUEL_FULL, JET_WING_PARAMS, jetThrust, lightJetWing, spool, stepJets, throttleWanted, wantsJetWing } from './jet-wing';
import { flyWing, isJetWing, isWing, WING } from './wingsuit';
import { canDeploy, deployChute, isChute } from './chute';

const DT = 1 / 30;
const faller = (move: number): PlayerState => ({ x: 0, y: 300, z: 0, vx: 0, vz: -8, yaw: 0, mode: MoveMode.Fall, move, side: 0 });

/** Flies `seconds` with the stick and buttons held, as fall.ts does each tick. */
function fly(p: PlayerState, seconds: number, buttons = 0, moveZ = 0, moveX = 0): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    const thrust = stepJets(p, { buttons });
    flyWing(p, { moveX, moveZ }, DT, JET_WING_PARAMS, thrust);
    p.y -= -(p.vy ?? 0) * DT;
  }
}

describe('jet wing turbines and fuel', () => {
  it('cruises by default, boosts on Sprint and idles on C (Dive)', () => {
    expect(throttleWanted({ buttons: 0 })).toBe(CRUISE_THROTTLE);
    expect(throttleWanted({ buttons: Buttons.Sprint | Buttons.Dive })).toBe(BOOST_THROTTLE);
    expect(throttleWanted({ buttons: Buttons.Dive })).toBe(0);
  });
  it('spools one step a tick, and down to idle with empty tanks', () => {
    let t = 0;
    for (let i = 0; i < 10; i++) t = spool(t, BOOST_THROTTLE, 100);
    expect(t).toBe(10);
    for (let i = 0; i < 40; i++) t = spool(t, BOOST_THROTTLE, 0);
    expect(t).toBe(0);
    expect(jetThrust(BOOST_THROTTLE)).toBeGreaterThan(jetThrust(CRUISE_THROTTLE));
  });
  it('lasts 90 s at cruise and 45 s flat out', () => {
    let f = WING_FUEL_FULL;
    for (let i = 0; i < 45 * 30; i++) f = burn(f, BOOST_THROTTLE);
    expect(f).toBe(0);
    f = WING_FUEL_FULL;
    for (let i = 0; i < 89 * 30; i++) f = burn(f, CRUISE_THROTTLE);
    expect(f).toBe(30);
    expect(burn(10, 0)).toBe(10);
  });
});

describe('lighting the jet wing', () => {
  it('lights on X in a free fall a moment old, or out of a wingsuit glide, never on the first step off a ledge', () => {
    expect(wantsJetWing(faller(2), { buttons: Buttons.Flare })).toBe(false);
    expect(wantsJetWing(faller(20), { buttons: 0 })).toBe(false);
    expect(wantsJetWing(faller(20), { buttons: Buttons.Flare })).toBe(true);
    expect(wantsJetWing({ ...faller(20), side: WING }, { buttons: Buttons.Flare })).toBe(true);
    expect(wantsJetWing({ mode: MoveMode.Walk }, { buttons: Buttons.Flare })).toBe(false);
    const p = faller(30);
    lightJetWing(p);
    expect(isJetWing(p)).toBe(true);
    expect(isWing(p)).toBe(true);
    expect(p.side).toBe(WING);
    expect(isJetWing(p)).toBe(true);
    expect(p.vy).toBeLessThan(-8);
    expect(p.wingFuel).toBe(WING_FUEL_FULL);
  });
  it('opens the parachute from the jet wing, dropping its fuel and turbines', () => {
    const p = faller(30);
    lightJetWing(p);
    fly(p, 3);
    expect(canDeploy(p, { buttons: Buttons.Jump })).toBe(true);
    deployChute(p);
    expect(isChute(p)).toBe(true);
    expect(p.wingFuel).toBeUndefined();
    expect(p.wingThrottle).toBeUndefined();
  });
});

describe('jet wing flight', () => {
  it('pulls out of the fall and cruises near 80 km/h, holding height', () => {
    const p = faller(60);
    lightJetWing(p);
    fly(p, 25);
    const speed = Math.hypot(p.vx, p.vy ?? 0, p.vz);
    expect(speed * 3.6).toBeGreaterThan(70);
    expect(speed * 3.6).toBeLessThan(95);
    // About level: within a metre and a half a second up or down.
    expect(Math.abs(p.vy ?? 0)).toBeLessThan(1.5);
  });
  it('climbs on boost with a little pull, and tops out a little over 100 km/h pushed over to level', () => {
    const p = faller(60);
    lightJetWing(p);
    fly(p, 20);
    const y0 = p.y;
    fly(p, 10, Buttons.Sprint, 0.3);
    expect(p.y - y0).toBeGreaterThan(10);
    fly(p, 20, Buttons.Sprint, -0.5);
    expect(Math.abs(p.vy ?? 0)).toBeLessThan(1);
    const speed = Math.hypot(p.vx, p.vy ?? 0, p.vz) * 3.6;
    expect(speed).toBeGreaterThan(95);
    expect(speed).toBeLessThan(120);
  });
  it('glides down slowly with the turbines at idle, and runs dry into a glide', () => {
    const p = faller(60);
    lightJetWing(p);
    fly(p, 20);
    fly(p, 15, Buttons.Dive);
    expect(p.wingThrottle).toBe(0);
    expect(p.vy ?? 0).toBeLessThan(-1.5);
    expect(p.vy ?? 0).toBeGreaterThan(-5);
    const q = faller(60);
    lightJetWing(q);
    fly(q, 50, Buttons.Sprint);
    expect(q.wingFuel).toBe(0);
    expect(q.wingThrottle).toBe(0);
  });
  it('turns on the bank', () => {
    const p = faller(60);
    lightJetWing(p);
    fly(p, 15);
    const yaw = p.yaw;
    fly(p, 3, 0, 0, 1);
    expect(Math.abs(Math.atan2(Math.sin(p.yaw - yaw), Math.cos(p.yaw - yaw)))).toBeGreaterThan(0.6);
  });
});
