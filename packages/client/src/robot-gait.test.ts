import { describe, expect, it } from 'vitest';
import { ROBOT_BODY } from '@game/shared';
import { CLEARANCE, RobotGait, footSpot, legIk, type GaitFrame } from './robot-gait';

const flat = (): number => 0;
/** Stairs going up northwards (-z) from z 0: 17 cm risers, 30 cm treads. */
const stairs = (_x: number, z: number): number => (z >= 0 ? 0 : Math.ceil(-z / 0.3) * 0.17);

/** Runs a robot along a path: `at(t)` gives its position, heading and velocity; returns every frame's gait state. */
function run(gait: RobotGait, seconds: number, at: (t: number) => { x: number; z: number; heading: number; vx: number; vz: number }, ground: (x: number, z: number) => number = flat, each?: (t: number, frame: GaitFrame) => void): void {
  const dt = 1 / 60;
  for (let t = 0; t < seconds; t += dt) {
    const p = at(t);
    const frame: GaitFrame = { ...p, y: ground(p.x, p.z), dt, stand: 1, ground: (x, z) => ground(x, z) };
    gait.update(frame);
    each?.(t, frame);
  }
}

describe('robot gait', () => {
  it('trots in diagonal pairs, and a planted foot never slides', () => {
    const gait = new RobotGait();
    const v = 1.8;
    let last = gait.feet.map((f) => ({ x: f.x, z: f.z, swinging: f.swinging }));
    let steps = 0;
    run(gait, 3, (t) => ({ x: 0, z: -v * t, heading: 0, vx: 0, vz: -v }), flat, (t) => {
      const swinging = gait.feet.map((f) => f.swinging);
      // Never both front legs, both left legs or both right legs in the air: only a diagonal pair.
      expect(swinging[0] && swinging[1]).toBe(false);
      expect(swinging[0] && swinging[2]).toBe(false);
      expect(swinging[1] && swinging[3]).toBe(false);
      expect(swinging[2] && swinging[3]).toBe(false);
      gait.feet.forEach((f, i) => {
        if (t > 0.02 && !f.swinging && !last[i]!.swinging) {
          expect(f.x).toBe(last[i]!.x);
          expect(f.z).toBe(last[i]!.z);
        }
      });
      steps += gait.landed.length;
      last = gait.feet.map((f) => ({ x: f.x, z: f.z, swinging: f.swinging }));
    });
    // About 2.9 cycles a second at this speed, four footfalls a cycle.
    expect(steps).toBeGreaterThan(26);
    expect(steps).toBeLessThan(42);
  });

  it('keeps the body level and at its height while trotting on the flat', () => {
    const gait = new RobotGait();
    let lo = Infinity;
    let hi = -Infinity;
    run(gait, 3, (t) => ({ x: 0, z: -2.6 * t, heading: 0, vx: 0, vz: -2.6 }), flat, (t) => {
      if (t < 0.5) return;
      expect(Math.abs(gait.body.pitch)).toBeLessThan(0.05);
      expect(Math.abs(gait.body.roll)).toBeLessThan(0.02);
      lo = Math.min(lo, gait.body.y);
      hi = Math.max(hi, gait.body.y);
    });
    expect(hi - lo).toBeLessThan(0.03);
    expect(Math.abs((hi + lo) / 2 - ROBOT_BODY.stand)).toBeLessThan(0.03);
  });

  it('squares its feet with a short step or two once it stops, then stands still', () => {
    const gait = new RobotGait();
    const stopAt = 2;
    const stopZ = -1.8 * stopAt;
    let after = 0;
    run(gait, 4, (t) => (t < stopAt ? { x: 0, z: -1.8 * t, heading: 0, vx: 0, vz: -1.8 } : { x: 0, z: stopZ, heading: 0, vx: 0, vz: 0 }), flat, (t) => {
      if (t > stopAt + 1.2) after += gait.landed.length + (gait.stepping ? 1 : 0);
    });
    expect(after).toBe(0);
    gait.feet.forEach((f, i) => {
      const spot = footSpot(i, 0, stopZ, 0);
      expect(Math.hypot(f.x - spot.x, f.z - spot.z)).toBeLessThan(0.07);
    });
  });

  it('steps round on the spot when its body turns, and ends square to its new heading', () => {
    const gait = new RobotGait();
    let steps = 0;
    run(gait, 2.5, (t) => ({ x: 0, z: 0, heading: Math.min(1.5, Math.max(0, t - 0.3) * 2.4), vx: 0, vz: 0 }), flat, () => {
      steps += gait.landed.length;
    });
    expect(steps).toBeGreaterThanOrEqual(4);
    gait.feet.forEach((f, i) => {
      const spot = footSpot(i, 0, 0, 1.5);
      expect(Math.hypot(f.x - spot.x, f.z - spot.z)).toBeLessThan(0.07);
    });
  });

  it('climbs stairs: each foot lands on the tread under it and clears the step edge on the way', () => {
    const gait = new RobotGait();
    let minLift = Infinity;
    run(gait, 4, (t) => ({ x: 0, z: 0.6 - 1.2 * t, heading: 0, vx: 0, vz: -1.2 }), stairs, () => {
      for (const i of gait.landed) {
        const f = gait.feet[i]!;
        expect(f.y).toBeCloseTo(stairs(f.x, f.z), 5);
      }
      for (const f of gait.feet) {
        if (!f.swinging) continue;
        // Mid-swing, over the higher of the two treads.
        const along = Math.abs(f.z - f.from.z) / Math.max(1e-6, Math.abs(f.to.z - f.from.z));
        if (along > 0.3 && along < 0.7) minLift = Math.min(minLift, f.y - Math.max(f.from.y, f.to.y));
      }
    });
    expect(minLift).toBeGreaterThan(CLEARANCE * 0.9);
    // Up the flight, the body pitches nose up with it.
    expect(gait.body.pitch).toBeGreaterThan(0.2);
  });

  it('solves a leg so its foot lands where asked, knee behind', () => {
    const a = ROBOT_BODY.thigh;
    const b = ROBOT_BODY.shin;
    for (const [fwd, down] of [[0, 0.5], [0.15, 0.45], [-0.2, 0.4], [0.05, 0.3]] as const) {
      const { hip, knee } = legIk(fwd, down, a, b);
      const kx = a * Math.sin(hip);
      const ky = a * Math.cos(hip);
      const fx = kx + b * Math.sin(hip + knee);
      const fy = ky + b * Math.cos(hip + knee);
      expect(fx).toBeCloseTo(fwd, 5);
      expect(fy).toBeCloseTo(down, 5);
      // The knee sits behind the straight line from hip to foot.
      expect(kx - (fwd * ky) / down).toBeLessThan(0);
    }
  });
});
