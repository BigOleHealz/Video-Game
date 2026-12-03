import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { frontFaceCards } from './assets';

describe('character alpha cards', () => {
  it('draws only the front of a Rocketbox character’s hair cards, and leaves other materials alone', () => {
    const cards = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
    cards.name = 'f003_opacity';
    const body = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide });
    body.name = 'f003_body';
    const root = new THREE.Group();
    root.add(new THREE.Mesh(new THREE.BufferGeometry(), cards), new THREE.Mesh(new THREE.BufferGeometry(), body));
    frontFaceCards(root);
    expect(cards.side).toBe(THREE.FrontSide);
    expect(body.side).toBe(THREE.DoubleSide);
  });
});
