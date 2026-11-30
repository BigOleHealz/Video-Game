import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { splitRotor } from './heli-view';
import { rotorLevel } from './audio/rotors';

/** A fuselage box with five flat blades above it round a mast at (0.2, -0.1). */
function model(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [new THREE.BoxGeometry(2, 0.6, 0.6).toNonIndexed()];
  for (let i = 0; i < 5; i++) {
    const blade = new THREE.PlaneGeometry(1.2, 0.08).rotateX(-Math.PI / 2).translate(0.6, 0, 0).rotateY((i / 5) * Math.PI * 2).translate(0.2, 0.36, -0.1).toNonIndexed();
    blade.deleteAttribute('uv');
    blade.deleteAttribute('normal');
    parts.push(blade);
  }
  for (const p of parts) {
    if (p.getAttribute('uv')) p.deleteAttribute('uv');
    if (p.getAttribute('normal')) p.deleteAttribute('normal');
  }
  const count = parts.reduce((n, p) => n + p.getAttribute('position').count, 0);
  const data = new Float32Array(count * 3);
  let o = 0;
  for (const p of parts) {
    data.set(p.getAttribute('position').array as Float32Array, o);
    o += p.getAttribute('position').count * 3;
  }
  return new THREE.BufferGeometry().setAttribute('position', new THREE.BufferAttribute(data, 3));
}

describe('helicopter model', () => {
  it('cuts the main rotor out of the model and finds the mast it turns on', () => {
    const { body, rotor, hub } = splitRotor(model(), 0.31, 1.35);
    // Five blades of two triangles each; the fuselage box's 12 stay with the body.
    expect(rotor.getAttribute('position').count).toBe(5 * 2 * 3);
    expect(body.getAttribute('position').count).toBe(12 * 3);
    expect(hub.x).toBeCloseTo(0.2, 1);
    expect(hub.z).toBeCloseTo(-0.1, 1);
  });

  it('rotor sound: full overhead, fading with range, silent past it', () => {
    expect(rotorLevel(10)).toBeGreaterThan(0.9);
    expect(rotorLevel(150)).toBeLessThan(rotorLevel(40));
    expect(rotorLevel(150)).toBeGreaterThan(0);
    expect(rotorLevel(400)).toBe(0);
  });
});
