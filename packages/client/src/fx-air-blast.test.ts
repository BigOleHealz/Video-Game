import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { Effects, PIECE_FIRE } from './fx';

const camera = new THREE.PerspectiveCamera();
camera.position.set(0, 5, 40);

describe('aircraft explosions', () => {
  it('go up far bigger than a car: many times the puffs, and still smoking long after the fireball', () => {
    const car = new Effects(1, false);
    car.blast(0, 1, 0, camera, 0);
    car.update(0.5, camera, 1);
    const air = new Effects(1, false);
    air.airBlast({ x: 0, y: 2, z: 0, yaw: 0, half: 8, ground: 0 }, camera);
    air.update(0.5, camera, 1);
    expect(air.blasts).toBe(1);
    expect(air.puffs).toBeGreaterThan(car.puffs * 2);
    for (let t = 0; t < 8; t += 0.1) air.update(0.1, camera, 1);
    // The column still hangs over it eight seconds on.
    expect(air.puffs).toBeGreaterThan(10);
    car.dispose();
    air.dispose();
  });

  it('broken-off pieces trail fire while they fly and burn out where they lie', () => {
    const fx = new Effects(1, false);
    const piece = { key: 1, x: 0, y: 3, z: 0, ground: 0, size: 6, flying: true, age: 0 };
    for (let t = 0; t < 1; t += 0.05) fx.burningPiece(piece, 0.05);
    fx.update(0.05, camera, 1);
    expect(fx.puffs).toBeGreaterThan(15);
    const out = new Effects(1, false);
    for (let t = 0; t < 1; t += 0.05) out.burningPiece({ ...piece, flying: false, age: PIECE_FIRE + 40 }, 0.05);
    out.update(0.05, camera, 1);
    expect(out.puffs).toBe(0);
    fx.dispose();
    out.dispose();
  });
});
