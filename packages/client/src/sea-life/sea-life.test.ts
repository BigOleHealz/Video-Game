import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { MarinePhase, marineScale, Species, SPECIES, WATER_LEVEL, type MarineSnapshot } from '@game/shared';
import { SeaLife } from './sea-life';
import { createManatee, strokeManatee } from './manatee';

const shark = (over: Partial<MarineSnapshot> = {}): MarineSnapshot => ({ id: 1, species: Species.Shark, phase: MarinePhase.Cruise, x: 0, y: WATER_LEVEL - 1, z: -10, yaw: 0, pitch: 0, target: 0, ...over });

function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera();
  c.position.set(0, 2, 0);
  c.updateMatrixWorld();
  return c;
}

describe('sea life view', () => {
  it('draws the nearest few within range, and lets the rest go', () => {
    // Without assets every animal is the code-built body, which is enough to test the choice.
    const life = new SeaLife(null, { count: 2, range: 50, lod: 0 });
    const cam = camera();
    const animals = [shark({ id: 1, z: -40 }), shark({ id: 2, z: -10 }), shark({ id: 3, z: -20 }), shark({ id: 4, z: -80 })];
    life.update(animals, cam, 1 / 60);
    expect(life.drawn).toBe(2);
    expect(life.group.children).toHaveLength(2);
    expect(life.jaws(2, new THREE.Vector3())).not.toBeNull();
    expect(life.jaws(1, new THREE.Vector3())).toBeNull();
    life.update([shark({ id: 1, z: -5 })], cam, 1 / 60);
    expect(life.group.children).toHaveLength(1);
    expect(life.jaws(2, new THREE.Vector3())).toBeNull();
    life.dispose();
  });

  it('puts the jaws at the nose, ahead along the heading and pitch', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const a = shark({ yaw: Math.PI / 2, pitch: 0.3 });
    life.update([a], camera(), 1 / 60);
    const jaw = life.jaws(1, new THREE.Vector3())!;
    const half = (SPECIES[Species.Shark].length / 2) * marineScale(1);
    // Heading -X, nose up.
    expect(jaw.x).toBeLessThan(a.x - half * 0.8);
    expect(jaw.y).toBeGreaterThan(a.y + half * 0.2);
    expect(Math.abs(jaw.z - a.z)).toBeLessThan(0.05);
    life.dispose();
  });

  it('puts blood in the water on a bite and a kill, and rolls the dead belly up', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const blood: { y: number; amount: number }[] = [];
    life.onBlood = (_x, y, _z, amount) => blood.push({ y, amount });
    const cam = camera();
    life.update([shark({ phase: MarinePhase.Charge })], cam, 1 / 60);
    life.update([shark({ phase: MarinePhase.Bite, y: WATER_LEVEL + 0.5 })], cam, 1 / 60);
    expect(blood).toHaveLength(1);
    // Under the surface even when the bite breaks it.
    expect(blood[0]!.y).toBeLessThan(WATER_LEVEL);
    life.update([shark({ phase: MarinePhase.Feed })], cam, 1 / 60);
    expect(blood.at(-1)!.amount).toBeGreaterThan(1);
    for (let i = 0; i < 300; i++) life.update([shark({ phase: MarinePhase.Dead })], cam, 1 / 60);
    const root = life.group.children[0]!;
    expect(Math.abs(root.rotation.z)).toBeGreaterThan(2.8);
    life.dispose();
  });
});

describe('manatee', () => {
  it('is a skinned body of the right length whose tail strokes', () => {
    const m = createManatee(3.1);
    m.root.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(m.root);
    const size = box.getSize(new THREE.Vector3());
    expect(size.z).toBeGreaterThan(3);
    expect(size.z).toBeLessThan(3.3);
    // About a third as wide as long, flippers out.
    expect(size.x / size.z).toBeGreaterThan(0.3);
    expect(size.x / size.z).toBeLessThan(0.45);
    expect(m.mesh.skeleton.bones).toHaveLength(4);
    expect(m.mesh.geometry.getIndex()!.count / 3).toBeLessThan(4000);
    strokeManatee(m, Math.PI / 2, 1);
    expect(m.bones[2]!.rotation.x).toBeGreaterThan(0.2);
    strokeManatee(m, -Math.PI / 2, 1);
    expect(m.bones[2]!.rotation.x).toBeLessThan(-0.2);
  });
});
