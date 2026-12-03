import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { SCHOOLS, WATER_LEVEL } from '@game/shared';
import { ReefFish } from './reef-fish';

describe('speared fish', () => {
  const school = SCHOOLS[0]!;
  const camera = new THREE.Vector3(school.x, WATER_LEVEL - 2, school.z + 5);
  const dead = (reef: ReefFish, delay = 0) => reef.spear(0, school.x, WATER_LEVEL - 1.5, school.z, 0, { x: 0.1, y: 0.2, z: 0.4 }, new THREE.Vector3(0, 0, -1), WATER_LEVEL - 6, delay)!;

  it('hangs on the shaft, rolls over and sinks to the bottom, lies there a while and is then gone', () => {
    const reef = new ReefFish(null, 200);
    const { mount, at, dir } = dead(reef);
    // The shaft goes in along the fish's own length (it faces -z with no turn), tip out the far side.
    expect(dir.z).toBeCloseTo(-1);
    expect(at.z).toBeLessThan(-0.2);
    reef.update(0, null, camera, 0.1);
    expect(mount.live).toBe(true);
    const y0 = new THREE.Vector3().setFromMatrixPosition(mount.matrix).y;
    for (let i = 0; i < 40; i++) reef.update(0, null, camera, 0.1);
    const y1 = new THREE.Vector3().setFromMatrixPosition(mount.matrix).y;
    expect(y1).toBeLessThan(y0 - 0.5);
    // Belly up: its up axis points down.
    expect(new THREE.Vector3(0, 1, 0).applyMatrix4(new THREE.Matrix4().extractRotation(mount.matrix)).y).toBeLessThan(-0.5);
    expect(reef.dead).toBe(1);
    for (let i = 0; i < 400; i++) reef.update(0, null, camera, 0.1);
    expect(reef.dead).toBe(0);
    // Nothing is left for its shaft to ride.
    expect(mount.live).toBe(false);
    reef.dispose();
  });

  it('waits for the shaft to arrive, and is not drawn while the camera is far from the reef', () => {
    const reef = new ReefFish(null, 200);
    const { mount } = dead(reef, 0.5);
    reef.update(0, null, camera, 0.2);
    expect(mount.live).toBe(false);
    reef.update(0, null, camera, 0.4);
    expect(mount.live).toBe(true);
    reef.update(0, null, new THREE.Vector3(school.x + 5000, 0, school.z), 0.1);
    expect(mount.live).toBe(false);
    reef.dispose();
  });

  it('keeps only the newest few', () => {
    const reef = new ReefFish(null, 200);
    for (let i = 0; i < 30; i++) dead(reef);
    expect(reef.dead).toBeLessThanOrEqual(18);
    reef.dispose();
  });

  // Fish have no LODs: a school out of range draws none, even while another is in range.
  it('draws each school only within range of the camera', () => {
    const reef = new ReefFish(null, 40);
    const first = SCHOOLS[0]!;
    reef.update(0, null, new THREE.Vector3(first.x, 0, first.z), 0);
    const inRange = SCHOOLS.filter((s) => Math.hypot(s.x - first.x, s.z - first.z) <= 40).reduce((n, s) => n + s.count, 0);
    expect(reef.drawn).toBe(inRange);
    expect(reef.drawn).toBeLessThan(SCHOOLS.reduce((n, s) => n + s.count, 0));
  });
});
