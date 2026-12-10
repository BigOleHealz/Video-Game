import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { StreetLights } from './street-lights';

const lamp = (x: number) => ({ x, z: 0, yaw: 0 });

describe('street lights far out', () => {
  // The Strip's lamps (4.7 km from the spawn) drew from the spawn: an instanced mesh draws every instance.
  it('leaves the far lamps out of the drawn instances until asked, keeping each lamp where it stands', () => {
    const lights = new StreetLights([lamp(0), lamp(5000), lamp(10), lamp(5010), lamp(20)], 0, false, [], (l) => (l.x > 1000 ? 1 : 0));
    const posts = lights.group.children[0] as THREE.InstancedMesh;
    lights.limit(0);
    expect(posts.count).toBe(3);
    const xs = (n: number) => Array.from({ length: n }, (_, i) => new THREE.Vector3().setFromMatrixPosition(posts.getMatrixAt(i, new THREE.Matrix4())).x);
    expect(xs(3)).toEqual([0, 10, 20]);
    expect(lights.uprightNear(5000, 0)).toBe(false);
    lights.limit(1 << 1);
    expect(posts.count).toBe(5);
    expect(xs(5).sort((a, b) => a - b)).toEqual([0, 10, 20, 5000, 5010]);
    expect(lights.uprightNear(5000, 0)).toBe(true);
    // A car knocks lamp 3 (the far one at 5010) over: its own instance moves, no other.
    lights.place(3, { x: 5010, y: 0.3, z: 2, qx: 0, qy: 0, qz: Math.SQRT1_2, qw: Math.SQRT1_2 });
    expect(lights.uprightNear(5010, 0, 3)).toBe(false);
    expect(lights.uprightNear(5000, 0)).toBe(true);
    // Hidden and shown again, the knocked lamp still lies where it fell.
    lights.limit(0);
    lights.limit(1 << 1);
    expect(lights.uprightNear(5010, 0, 3)).toBe(false);
    expect(lights.uprightNear(5000, 0)).toBe(true);
    lights.dispose();
  });

  it('draws two far places apart: either one alone, without the other', () => {
    const lights = new StreetLights([lamp(0), lamp(3000), lamp(6000), lamp(10)], 0, false, [], (l) => (l.x > 5000 ? 2 : l.x > 1000 ? 1 : 0));
    const posts = lights.group.children[0] as THREE.InstancedMesh;
    const drawn = () => Array.from({ length: posts.count }, (_, i) => new THREE.Vector3().setFromMatrixPosition(posts.getMatrixAt(i, new THREE.Matrix4())).x).sort((a, b) => a - b);
    lights.limit(1 << 2);
    expect(drawn()).toEqual([0, 10, 6000]);
    lights.limit(1 << 1);
    expect(drawn()).toEqual([0, 10, 3000]);
    lights.limit(0);
    expect(drawn()).toEqual([0, 10]);
    lights.dispose();
  });
});
