import { describe, expect, it } from 'vitest';
import { DOOR_SWING, JACK_EJECT, JACK_EJECT_TICKS, JACK_SPOTS, JACK_THROW, JACK_TICKS, jackBeats, jackDoor, jackEject, jackSpot } from './carjack';
import { CHEETAH, createVehicle } from './vehicle';

describe('carjack beats', () => {
  it('the door is shut on arrival, flung open with a bounce, held, and shut again before the thief is in', () => {
    expect(jackDoor(0)).toBe(0);
    expect(jackDoor(0.06)).toBe(0);
    // Swinging out fast: most of the way by the middle of the yank, past its stop and back.
    expect(jackDoor(0.15)).toBeGreaterThan(0.8);
    let peak = 0;
    for (let u = 0.07; u <= 0.24; u += 0.002) peak = Math.max(peak, jackDoor(u));
    expect(peak).toBeGreaterThan(1.02);
    expect(peak).toBeLessThan(1.15);
    expect(jackDoor(0.5)).toBe(1);
    expect(jackDoor(0.9)).toBeGreaterThan(0.5);
    expect(jackDoor(0.98)).toBeCloseTo(0, 6);
    expect(jackDoor(1)).toBe(0);
    expect(DOOR_SWING * peak).toBeLessThan(1.4);
  });

  it('runs the beats in order: flinch with the door, haul, the throw, then in', () => {
    const at = (u: number) => jackBeats(u);
    expect(at(0.05)).toMatchObject({ flinch: 0, haul: 0, enter: 0 });
    expect(at(0.2).flinch).toBe(1);
    expect(at(0.3).haul).toBe(0);
    expect(at(JACK_EJECT).haul).toBe(1);
    expect(at(JACK_EJECT).enter).toBe(0);
    // Pulling the whole way to the throw, let go soon after.
    expect(at(0.25).pull).toBeCloseTo(0.25 / JACK_EJECT, 6);
    expect(at(0.6).pull).toBeNull();
    expect(at(0.86).enter).toBe(1);
    // Continuous: no beat jumps between neighbouring frames.
    for (let u = 0; u < 1; u += 0.002) {
      const a = at(u);
      const b = at(u + 0.002);
      for (const k of ['door', 'flinch', 'haul', 'enter', 'step'] as const) expect(Math.abs(b[k] - a[k])).toBeLessThan(0.05);
    }
  });

  it('throws the driver on the tick halfway through the pull', () => {
    expect(JACK_EJECT_TICKS).toBe(JACK_TICKS / 2);
    expect(1 - JACK_EJECT_TICKS / JACK_TICKS).toBeCloseTo(JACK_EJECT, 6);
  });

  it('throws them from just outside the driver’s door, out and back, carrying the car’s roll', () => {
    const v = createVehicle(1, 10, 20, 0);
    const e = jackEject(v);
    // Facing north, the driver's (left) door is west.
    expect(e.x).toBeCloseTo(10 + JACK_SPOTS.out.x, 6);
    expect(e.z).toBeCloseTo(20 + JACK_SPOTS.out.z, 6);
    expect(e.x).toBeLessThan(10 - CHEETAH.halfWidth);
    expect(e.vx).toBeCloseTo(JACK_THROW.x * JACK_THROW.speed, 6);
    expect(e.vz).toBeCloseTo(JACK_THROW.z * JACK_THROW.speed, 6);
    expect(e.yaw).toBeCloseTo(Math.PI / 2, 6);
    // Turned to face east, the left door is north.
    const east = jackEject({ ...v, yaw: -Math.PI / 2 });
    expect(east.z).toBeLessThan(20 - CHEETAH.halfWidth);
    const rolling = jackEject({ ...v, speed: 2 });
    expect(rolling.vz).toBeLessThan(e.vz - 0.9);
  });

  it('keeps where the thief hauls from clear of the open door and of the thrown driver', () => {
    const v = createVehicle(1, 0, 0, 0.7);
    const haul = jackSpot(v, JACK_SPOTS.haul);
    const out = jackSpot(v, JACK_SPOTS.out);
    expect(Math.hypot(haul.x - out.x, haul.z - out.z)).toBeGreaterThan(0.45);
    // The longest door (the supercar's, 1.2 m from a hinge as far forward as any style's) at its widest swing: its whole
    // edge stays a body's width from where the thief stands.
    const hinge = { x: -CHEETAH.halfWidth, z: -0.92 };
    for (let s = 0; s <= 1.0001; s += 0.05) {
      const ex = hinge.x - Math.sin(DOOR_SWING) * 1.2 * s;
      const ez = hinge.z + Math.cos(DOOR_SWING) * 1.2 * s;
      expect(Math.hypot(JACK_SPOTS.haul.x - ex, JACK_SPOTS.haul.z - ez)).toBeGreaterThan(0.4);
    }
  });
});
