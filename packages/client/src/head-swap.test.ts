import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { HEAD_SWAP, headDonor, KEEP_OWN_HEAD, skinMatches, swapHead } from './head-swap';
import { PED_CAST, tierCast } from './pedestrians-view';

const IDS = Array.from({ length: 2000 }, (_, i) => 1000 + i);
const HIGH = tierCast(PED_CAST.length).map((c) => c.model);

describe('head swaps', () => {
  it('only swaps between bare-headed women with matching skin, from bodies the tier holds', () => {
    for (const { model, clips } of PED_CAST) {
      for (const id of IDS.slice(0, 300)) {
        const donor = headDonor(id, model, HIGH);
        if (!donor) continue;
        expect(clips, model).toBe('rocketbox/female');
        expect(HEAD_SWAP.has(model) && HEAD_SWAP.has(donor)).toBe(true);
        expect(donor).not.toBe(model);
        expect(skinMatches(model, donor), `${model} ← ${donor}`).toBe(true);
        expect(HIGH).toContain(donor);
      }
    }
    // Never the headscarf scan or a man.
    for (const id of IDS) expect(headDonor(id, 'characters/civilian-36', HIGH)).toBeNull();
    for (const id of IDS) expect(headDonor(id, 'characters/civilian-2', HIGH)).toBeNull();
  });

  it('gives a fair share of eligible women another head, the same one on every client', () => {
    const swapped = IDS.filter((id) => headDonor(id, 'characters/civilian-3', HIGH)).length / IDS.length;
    expect(swapped).toBeGreaterThan(1 - KEEP_OWN_HEAD - 0.05);
    expect(swapped).toBeLessThan(1 - KEEP_OWN_HEAD + 0.05);
    expect(IDS.map((id) => headDonor(id, 'characters/civilian-3', HIGH))).toEqual(IDS.map((id) => headDonor(id, 'characters/civilian-3', HIGH)));
  });

  it('does nothing on Low, whose women have no skin match among the bodies it holds', () => {
    const low = tierCast(5).map((c) => c.model);
    for (const model of low) for (const id of IDS.slice(0, 200)) expect(headDonor(id, model, low)).toBeNull();
  });

  it("puts the donor's head and hair on the body's skeleton and takes the body's own off", () => {
    const person = (name: string): THREE.Group => {
      const bones = [new THREE.Bone(), new THREE.Bone()];
      bones[0]!.add(bones[1]!);
      const skeleton = new THREE.Skeleton(bones);
      const group = new THREE.Group();
      group.add(bones[0]!);
      for (const part of ['body', 'head', 'opacity']) {
        const mesh = new THREE.SkinnedMesh(new THREE.BufferGeometry(), new THREE.MeshStandardMaterial({ name: `${name}_${part}` }));
        mesh.bind(skeleton);
        group.add(mesh);
      }
      return group;
    };
    const model = person('f011');
    const donor = person('f020');
    const body = model.children.find((c) => (c as THREE.SkinnedMesh).isSkinnedMesh && ((c as THREE.Mesh).material as THREE.Material).name === 'f011_body') as THREE.SkinnedMesh;
    expect(swapHead(model, donor)).toBe(true);
    const parts = model.children.filter((c) => (c as THREE.SkinnedMesh).isSkinnedMesh) as THREE.SkinnedMesh[];
    expect(parts.map((p) => (p.material as THREE.Material).name).sort()).toEqual(['f011_body', 'f020_head', 'f020_opacity']);
    for (const p of parts) expect(p.skeleton).toBe(body.skeleton);
  });
});
