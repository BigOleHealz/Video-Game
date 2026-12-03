import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { DEFAULT_LOOK, EXTRAS, EYEWEAR, HATS, PLAYER_BODIES, type Look } from '@game/shared';
import { disposeAccessories, dressBody } from './accessories';
import { hatFit, kippahFit, kippahRim, tonesOf } from './outfit-dye';

/** A stand-in body: the three bones accessories hang from, posed like a real rig's bind pose. */
function rig(): THREE.Object3D {
  const model = new THREE.Group();
  const spine = Object.assign(new THREE.Bone(), { name: 'Bip01_Spine2' });
  spine.position.set(0, 1.3, 0);
  const head = Object.assign(new THREE.Bone(), { name: 'Bip01_Head' });
  head.position.set(0, 0.3, 0);
  const forearm = Object.assign(new THREE.Bone(), { name: 'Bip01_L_Forearm' });
  forearm.position.set(-0.4, 0, 0);
  spine.add(head, forearm);
  model.add(spine);
  return model;
}

const meshesUnder = (o: THREE.Object3D): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  o.traverse((m) => { if ((m as THREE.Mesh).isMesh) out.push(m as THREE.Mesh); });
  return out;
};

describe('accessories', () => {
  it('leaves a body without any as it was', () => {
    const model = rig();
    dressBody(model, DEFAULT_LOOK);
    expect(meshesUnder(model)).toHaveLength(0);
  });

  it('hangs each piece from the bone it moves with, for every body, hat and eyewear', () => {
    for (let body = 0; body < PLAYER_BODIES.length; body++) {
      for (let i = 0; i < Math.max(HATS.length, EYEWEAR.length); i++) {
        const look: Look = { ...DEFAULT_LOOK, body, hat: (i % HATS.length) + 1, eyes: (i % EYEWEAR.length) + 1, extras: (1 << EXTRAS.length) - 1 };
        const model = rig();
        dressBody(model, look);
        const head = model.getObjectByName('Bip01_Head')!;
        expect(head.children.filter((c) => c.name === 'accessory')).toHaveLength(2);
        expect(model.getObjectByName('Bip01_Spine2')!.children.some((c) => c.name === 'accessory')).toBe(true);
        expect(model.getObjectByName('Bip01_L_Forearm')!.children.filter((c) => c.name === 'accessory')).toHaveLength(2);
        for (const mesh of meshesUnder(model)) {
          // Never more than position, normal and uv: WebGPU allows 8 vertex buffers a mesh.
          expect(Object.keys(mesh.geometry.attributes).length, `${body}/${i}`).toBeLessThanOrEqual(3);
          const p = mesh.geometry.attributes.position!.array as Float32Array;
          expect(p.every(Number.isFinite), `${body}/${i}`).toBe(true);
        }
      }
    }
    disposeAccessories();
  });

  it('puts the hat on the head and the glasses at the eyes, in the body bind pose', () => {
    const model = rig();
    dressBody(model, { ...DEFAULT_LOOK, hat: 1, eyes: 1 });
    model.updateMatrixWorld(true);
    const [hat, glasses] = model.getObjectByName('Bip01_Head')!.children.map((c) => new THREE.Vector3().setFromMatrixPosition(c.matrixWorld));
    // civilian-1: band 1.661 m, eyes 1.612 m (body-tones.json).
    expect(hat!.y).toBeCloseTo(1.661, 2);
    expect(glasses!.y).toBeCloseTo(1.612, 2);
    disposeAccessories();
  });

  // Regressions for the C4 rough edges: hats lifted off the head by an afro or dreadlocks, and a watch strap stretched
  // round a long sleeve.
  it('fits hats to the skull and watches to the wrist on every body', () => {
    for (const body of PLAYER_BODIES) {
      const t = tonesOf(body.model)!;
      const h = hatFit(t.fit);
      // 5.5 cm above the eyes, or a little more under a tall afro (MAX_CROWN), not the 9 cm it rode up before.
      expect(h.band - t.fit.eyeY, body.model).toBeLessThanOrEqual(0.08);
      expect(h.rx - t.fit.skullX, body.model).toBeLessThanOrEqual(0.0121);
      expect(h.rz - t.fit.skullZ, body.model).toBeLessThanOrEqual(0.0121);
      expect(h.crown, body.model).toBeLessThanOrEqual(0.1051);
      expect(t.fit.watch.a, body.model).toBeLessThan(0.045);
      expect(t.fit.watch.b, body.model).toBeLessThan(0.035);
      expect(t.ankle, body.model).toBeGreaterThan(0.05);
    }
  });

  it('has kippot in the hat list, each lying on the crown of every body, snug and within the head', () => {
    const kippot = HATS.map((h, i) => ({ h, i: i + 1 })).filter(({ h }) => h.kind.startsWith('kippah'));
    expect(kippot.length).toBeGreaterThanOrEqual(3);
    for (let body = 0; body < PLAYER_BODIES.length; body++) {
      const t = tonesOf(PLAYER_BODIES[body]!.model)!;
      const hat = hatFit(t.fit);
      const k = kippahFit(t.fit, t.faceZ);
      // Closer to the scalp than a hat, never above it, and its rim well over the eyes and brow.
      expect(k.crown, String(body)).toBeLessThan(hat.crown);
      expect(k.crown, String(body)).toBeGreaterThanOrEqual(0.04);
      expect(kippahRim(k.band, k.crown, k.rx) - t.fit.eyeY, String(body)).toBeGreaterThan(0.05);
      for (const { i } of kippot) {
        const model = rig();
        dressBody(model, { ...DEFAULT_LOOK, body, hat: i });
        const head = model.getObjectByName('Bip01_Head')!;
        const piece = head.children.filter((c) => c.name === 'accessory');
        expect(piece, `${body}/${i}`).toHaveLength(1);
        model.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(piece[0]!);
        // About 15 cm across (a kippah is a skullcap, not a hat's 20+), a few centimetres deep.
        expect(box.max.x - box.min.x, `${body}/${i}`).toBeLessThan(0.175);
        expect(box.max.x - box.min.x, `${body}/${i}`).toBeGreaterThan(0.1);
        expect(box.max.y - box.min.y, `${body}/${i}`).toBeLessThan(0.06);
      }
    }
    disposeAccessories();
  });
});
