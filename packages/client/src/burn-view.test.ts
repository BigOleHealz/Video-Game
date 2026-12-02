import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Burns, CHAR_SECONDS, CORPSE_FLAME, CORPSE_SMOULDER, charAmount, corpseFlame, corpseGlow, corpseSmoulder, type BurnBody } from './burn-view';

function person() {
  const shared = new THREE.MeshStandardMaterial({ color: 0xc08060, roughness: 0.6 });
  const root = new THREE.Group();
  const pelvis = new THREE.Bone();
  pelvis.name = 'Bip01_Pelvis';
  const head = new THREE.Bone();
  head.name = 'Bip01_Head';
  head.position.y = 1.6;
  root.add(pelvis, head);
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(), shared);
  root.add(mesh);
  return { root, mesh, shared };
}

function scene() {
  const drawn = new Map<number, BurnBody>();
  const calls: { key: number; flame: number; smoulder: number; points: number }[] = [];
  const kept: number[][] = [];
  const fx = {
    burnCorpse: (key: number, points: readonly THREE.Vector3[], flame: number, smoulder: number) => { calls.push({ key, flame, smoulder, points: points.length }); },
    keepCorpses: (keys: ReadonlySet<number>) => { kept.push([...keys]); },
  };
  const burns = new Burns(fx, (id) => drawn.get(id) ?? null);
  const run = (burning: number[], seconds: number, step = 0.5) => {
    let out: ReturnType<Burns['update']> = [];
    for (let t = 0; t < seconds; t += step) out = burns.update(new Set(burning), step);
    return out;
  };
  return { drawn, calls, kept, burns, run };
}

describe('the fire on a body over time', () => {
  it('flames hard, dies down to smouldering, and goes cold; the charring comes on and stays', () => {
    expect(corpseFlame(1)).toBe(1);
    expect(corpseFlame(CORPSE_FLAME - 1)).toBeGreaterThan(0);
    expect(corpseFlame(CORPSE_FLAME)).toBe(0);
    expect(corpseSmoulder(1)).toBe(0);
    expect(corpseSmoulder(CORPSE_FLAME + 2)).toBeGreaterThan(0.5);
    expect(corpseSmoulder(CORPSE_SMOULDER)).toBe(0);
    expect(charAmount(0)).toBe(0);
    expect(charAmount(CHAR_SECONDS / 2)).toBeCloseTo(0.5, 5);
    expect(charAmount(CHAR_SECONDS)).toBe(1);
    expect(charAmount(600)).toBe(1);
    expect(corpseGlow(5)).toBeGreaterThan(0.9);
    expect(corpseGlow(CORPSE_SMOULDER)).toBe(0);
  });
});

describe('burning people', () => {
  it('scream while on their feet, in their own voice, from their heads', () => {
    const { drawn, run } = scene();
    const a = person();
    drawn.set(7, { root: a.root, dead: false, female: true });
    const out = run([7], 0.5);
    expect(out).toEqual([{ id: 7, x: 0, y: 1.6, z: 0, female: true }]);
  });

  it('who die burning keep burning where they lie, charring black on a copy of their material, then smoulder', () => {
    const { drawn, calls, burns, run } = scene();
    const a = person();
    drawn.set(7, { root: a.root, dead: false, female: false });
    run([7], 1);
    // Dead the next snapshot (the server stops listing them as burning when they die).
    drawn.set(7, { root: a.root, dead: true, female: false });
    const screams = run([], 1);
    expect(screams).toEqual([]);
    expect(burns.bodies.map((b) => b.id)).toEqual([7]);
    expect(calls.at(-1)).toMatchObject({ key: 7, flame: 1, smoulder: 0, points: 2 });
    run([], CHAR_SECONDS + 1);
    const charred = a.mesh.material as THREE.MeshStandardMaterial;
    expect(charred).not.toBe(a.shared);
    expect(Math.max(charred.color.r, charred.color.g, charred.color.b)).toBeLessThan(0.04);
    expect(charred.emissive.r).toBeGreaterThan(0.05);
    // The shared material is untouched.
    expect(a.shared.color.getHex()).toBe(0xc08060);
    run([], CORPSE_FLAME);
    expect(calls.at(-1)!.flame).toBe(0);
    expect(calls.at(-1)!.smoulder).toBeGreaterThan(0);
    // Long after: cold and black, still charred, no more fire drawn.
    const before = calls.length;
    run([], CORPSE_SMOULDER);
    expect(calls.length).toBeLessThan(before + CORPSE_SMOULDER * 2);
    expect(burns.bodies[0]!.char).toBe(1);
    expect((a.mesh.material as THREE.MeshStandardMaterial).emissive.r).toBe(0);
    expect((a.mesh.material as THREE.MeshStandardMaterial).color.r).toBeLessThan(0.04);
  });

  it('do not char if they were not burning when they died', () => {
    const { drawn, burns, run } = scene();
    const a = person();
    drawn.set(3, { root: a.root, dead: true, female: false });
    run([], 2);
    expect(burns.bodies).toEqual([]);
    expect(a.mesh.material).toBe(a.shared);
  });

  it('give the body its own material back once it is cleared or back on its feet', () => {
    const { drawn, burns, run } = scene();
    const a = person();
    drawn.set(9, { root: a.root, dead: true, female: true });
    burns.ignite(9);
    run([], 3);
    expect(a.mesh.material).not.toBe(a.shared);
    drawn.set(9, { root: a.root, dead: false, female: true });
    run([], 0.5);
    expect(a.mesh.material).toBe(a.shared);
    expect(burns.bodies).toEqual([]);
  });

  it('light a dead body caught in the stream, and only the dead', () => {
    const { drawn, burns } = scene();
    const a = person();
    drawn.set(4, { root: a.root, dead: false, female: false });
    burns.ignite(4);
    expect(burns.bodies).toEqual([]);
    drawn.set(4, { root: a.root, dead: true, female: false });
    burns.ignite(4);
    expect(burns.burning(4)).toBe(true);
  });
});
