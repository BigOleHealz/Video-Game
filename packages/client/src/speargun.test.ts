import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { MoveMode, SPEAR_DEPTH, SWIM_REST_Y } from '@game/shared';
import { holdsSpeargun, newMount, SPEAR_RELOAD_SECONDS, SPEAR_SPEED, speargunPose, Spears, spearTravel } from './speargun';

describe('holdsSpeargun', () => {
  const diver = { y: SWIM_REST_Y - SPEAR_DEPTH - 0.3, mode: MoveMode.Swim };
  it('arms a diver with their head under, as the server does', () => {
    expect(holdsSpeargun(diver)).toBe(true);
    expect(holdsSpeargun({ ...diver, air: 3, vehicle: 0 })).toBe(true);
  });
  it('not at the surface, surfacing, out of air, in a boat or on land', () => {
    expect(holdsSpeargun({ ...diver, y: SWIM_REST_Y })).toBe(false);
    expect(holdsSpeargun({ ...diver, surfacing: true })).toBe(false);
    expect(holdsSpeargun({ ...diver, air: 0 })).toBe(false);
    expect(holdsSpeargun({ ...diver, vehicle: 4 })).toBe(false);
    expect(holdsSpeargun({ ...diver, mode: MoveMode.Walk })).toBe(false);
  });
});

describe('speargunPose', () => {
  it('is loaded and still when never fired and once the reload is done', () => {
    for (const age of [Infinity, SPEAR_RELOAD_SECONDS, SPEAR_RELOAD_SECONDS + 5]) expect(speargunPose(age)).toEqual({ shaft: 1, band: 1, pull: null, kick: 0, tuck: 0 });
  });
  it('kicks, then has no shaft and a slack band just after a shot', () => {
    const p = speargunPose(0);
    expect(p.kick).toBe(1);
    expect(p.shaft).toBeNull();
    expect(p.band).toBeLessThan(0.2);
    expect(speargunPose(0.25).kick).toBe(0);
  });
  it('slides a shaft in, then the left hand pulls the band back to the notch as the reload ends', () => {
    const r = SPEAR_RELOAD_SECONDS;
    let shaft = 0;
    let band = 0;
    let pulled = false;
    for (let t = 0.2 * r; t < r; t += r / 60) {
      const p = speargunPose(t);
      // Nothing goes backwards.
      expect(p.shaft ?? 0).toBeGreaterThanOrEqual(shaft);
      expect(p.band).toBeGreaterThanOrEqual(band);
      shaft = p.shaft ?? 0;
      band = p.band;
      if (p.pull !== null) pulled = true;
      expect(p.tuck).toBeGreaterThanOrEqual(0);
      expect(p.tuck).toBeLessThanOrEqual(1);
    }
    expect(pulled).toBe(true);
    expect(speargunPose(r * 0.98).band).toBeGreaterThan(0.98);
    expect(speargunPose(r * 0.98).shaft).toBe(1);
  });
});

describe('spearTravel', () => {
  it('flies at spear speed, stays where it stopped for a moment, then is gone', () => {
    expect(spearTravel(6, 0.1)).toBeCloseTo(SPEAR_SPEED * 0.1);
    expect(spearTravel(6, 6 / SPEAR_SPEED + 0.5)).toBe(6);
    expect(spearTravel(6, 6 / SPEAR_SPEED + 5)).toBeNull();
  });
});

describe('a shaft that ends in a body', () => {
  it('is gone the moment it lands when a stuck one takes over', () => {
    expect(spearTravel(6, 6 / SPEAR_SPEED - 0.01, 0)).toBeCloseTo(6 - 0.01 * SPEAR_SPEED);
    expect(spearTravel(6, 6 / SPEAR_SPEED + 0.01, 0)).toBeNull();
  });
});

describe('spears stuck in animals', () => {
  const stuck = (serial: number, animal = 5) => ({ serial, animal, at: [0, 0, 0.5] as [number, number, number], dir: [0, 0, -1] as [number, number, number] });
  /** The world position of the first drawn shaft's tip. */
  const tip = (spears: Spears): THREE.Vector3 => new THREE.Vector3().setFromMatrixPosition((() => { const m = new THREE.Matrix4(); spears.mesh.getMatrixAt(0, m); return m; })());

  it('shows after the flight, rides the animal wherever it goes, and goes when the server drops it or the animal is not drawn', () => {
    const spears = new Spears();
    const mount = newMount();
    mount.live = true;
    let drawn: typeof mount | null = mount;
    spears.mountOf = () => drawn;
    spears.syncLodged([stuck(1)], () => 0.5);
    spears.update(0.2);
    expect(spears.mesh.count).toBe(0);
    spears.update(0.4);
    expect(spears.mesh.count).toBe(1);
    expect(tip(spears).z).toBeCloseTo(0.5);
    // The animal swims off 3 m and turns: the spear goes with it.
    mount.matrix.compose(new THREE.Vector3(10, -2, 3), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI), new THREE.Vector3(1, 1, 1));
    spears.update(0.1);
    expect(tip(spears).toArray()).toEqual([expect.closeTo(10), expect.closeTo(-2), expect.closeTo(2.5)]);
    // The same spear listed again is not a new one (it doesn't wait out another delay).
    spears.syncLodged([stuck(1)], () => 9);
    spears.update(0.1);
    expect(spears.mesh.count).toBe(1);
    expect(spears.stuck).toBe(1);
    // Out of draw range the spear isn't drawn, but it is kept for when the animal is back.
    drawn = null;
    spears.update(0.1);
    expect(spears.mesh.count).toBe(0);
    expect(spears.stuck).toBe(1);
    drawn = mount;
    spears.update(0.1);
    expect(spears.mesh.count).toBe(1);
    // The server drops it (the body is gone).
    spears.syncLodged([], () => 0);
    spears.update(0.1);
    expect(spears.mesh.count).toBe(0);
    expect(spears.stuck).toBe(0);
    spears.dispose();
  });

  it('draws a shaft through a carcass until its time is up', () => {
    const spears = new Spears();
    const mount = newMount();
    mount.live = true;
    spears.carry(mount, [0, 0, 0.3], [0, 0, -1], 0, 2);
    spears.update(0.5);
    expect(spears.mesh.count).toBe(1);
    expect(spears.stuck).toBe(1);
    spears.update(2);
    expect(spears.mesh.count).toBe(0);
    expect(spears.stuck).toBe(0);
    spears.dispose();
  });
});
