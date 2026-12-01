import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { WATER_LEVEL } from '@game/shared';
import { flatAttitude, launchPiece, newFlight, stepPiece, sunk } from './aircraft-breakup';

const centre = new THREE.Vector3(0, 20, 0);

function thrown(seed: number, index: number, at = new THREE.Vector3(0, 20, 6), vel = new THREE.Vector3(), shaft: THREE.Vector3 | null = null) {
  return launchPiece(seed, index, centre, at, vel, shaft, newFlight(at, new THREE.Quaternion()));
}

describe('aircraft breakup', () => {
  it('throws each piece the same way on every client (seeded by the aircraft and the piece), outward and up', () => {
    const a = thrown(80, 1);
    const b = thrown(80, 1);
    expect(a.v.toArray()).toEqual(b.v.toArray());
    expect(a.w.toArray()).toEqual(b.w.toArray());
    expect(thrown(80, 2).v.toArray()).not.toEqual(a.v.toArray());
    // Out away from the blast (the piece is behind it, +z) and up.
    expect(a.v.z).toBeGreaterThan(0);
    expect(a.v.y).toBeGreaterThan(5);
  });

  it('carries the aircraft own speed: a jet blown up at 80 m/s throws its wings on ahead', () => {
    const f = thrown(82, 0, new THREE.Vector3(-3, 20, 0), new THREE.Vector3(0, 0, -80));
    expect(f.v.z).toBeLessThan(-60);
  });

  it('a rotor flies off spinning about its shaft, higher than the rest', () => {
    const rotor = thrown(80, 0, new THREE.Vector3(0, 22, 0), new THREE.Vector3(), new THREE.Vector3(0, 1, 0));
    expect(Math.abs(rotor.w.y)).toBeGreaterThan(10);
    expect(rotor.v.y).toBeGreaterThanOrEqual(10);
  });

  it('falls, bounces off the ground, then settles lying flat with its lowest point on the ground', () => {
    const f = thrown(80, 1);
    const events: string[] = [];
    for (let i = 0; i < 60 * 12 && f.state !== 'resting'; i++) {
      const e = stepPiece(f, 1 / 60, 0.4, 2, false);
      if (e !== 'none') events.push(e);
    }
    expect(f.state).toBe('resting');
    expect(events[0]).toBe('bounce');
    expect(events.at(-1)).toBe('land');
    expect(f.p.y).toBeCloseTo(2.4, 5);
    // Flat: its up is straight up or straight down.
    expect(Math.abs(new THREE.Vector3(0, 1, 0).applyQuaternion(f.q).y)).toBeCloseTo(1, 5);
  });

  it('thrown off an airframe sitting on the ground (touching it already), it flies instead of settling where it was', () => {
    const at = new THREE.Vector3(0, 1.8, 6);
    const f = launchPiece(80, 1, new THREE.Vector3(0, 1.8, 0), at, new THREE.Vector3(), null, newFlight(at, new THREE.Quaternion()));
    // The ground a hair above its lowest point, as a pad's surface can be.
    let peak = 0;
    for (let i = 0; i < 60 * 3 && f.state === 'flying'; i++) {
      stepPiece(f, 1 / 60, 1.8, 0.05, false);
      peak = Math.max(peak, f.p.y);
    }
    expect(peak).toBeGreaterThan(3);
    expect(Math.hypot(f.p.x - at.x, f.p.z - at.z)).toBeGreaterThan(8);
  });

  it('into the bay it splashes once and sinks out of sight', () => {
    const f = thrown(80, 3);
    const events: string[] = [];
    for (let i = 0; i < 60 * 15 && !sunk(f); i++) {
      const e = stepPiece(f, 1 / 60, 0.4, WATER_LEVEL, true);
      if (e !== 'none') events.push(e);
    }
    expect(events).toEqual(['splash']);
    expect(sunk(f)).toBe(true);
    expect(f.p.y).toBeLessThan(WATER_LEVEL - 4);
  });

  it('light wreckage floats at the surface, drifting to a stop and lying flat, before it goes down', () => {
    const f = thrown(81, 2);
    let floatedFor = 0;
    let lowest = Infinity;
    for (let i = 0; i < 60 * 40 && !sunk(f); i++) {
      stepPiece(f, 1 / 60, 0.4, WATER_LEVEL, true, 20);
      if (f.state === 'floating') {
        floatedFor += 1 / 60;
        lowest = Math.min(lowest, f.p.y);
        expect(f.p.y).toBeGreaterThan(WATER_LEVEL);
        expect(f.p.y).toBeLessThan(WATER_LEVEL + 0.4);
      }
    }
    expect(floatedFor).toBeGreaterThan(19.9);
    expect(floatedFor).toBeLessThan(20.1);
    expect(lowest).toBeGreaterThan(WATER_LEVEL);
    expect(sunk(f)).toBe(true);
  });

  it('a floating piece comes to rest lying flat and stops drifting', () => {
    const f = thrown(82, 1);
    for (let i = 0; i < 60 * 15; i++) stepPiece(f, 1 / 60, 0.4, WATER_LEVEL, true, 30);
    expect(f.state).toBe('floating');
    expect(Math.hypot(f.v.x, f.v.z)).toBeLessThan(0.05);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(f.q);
    expect(Math.abs(up.y)).toBeGreaterThan(0.98);
  });

  it('lies flat keeping its heading, right way up or upside down, whichever is nearer', () => {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0.4, 1.1, 2.8, 'YXZ'));
    const flat = flatAttitude(q, new THREE.Quaternion());
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(flat);
    expect(up.y).toBeCloseTo(-1, 5);
    const before = new THREE.Vector3(0, 0, -1).applyQuaternion(q);
    const after = new THREE.Vector3(0, 0, -1).applyQuaternion(flat);
    expect(Math.atan2(after.x, after.z)).toBeCloseTo(Math.atan2(before.x, before.z), 5);
  });
});
