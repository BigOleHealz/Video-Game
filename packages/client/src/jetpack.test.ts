import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { JET_BOOST_SPEED, JET_FUEL_FULL, JET_SIDE, JetThrust, MoveMode } from '@game/shared';
import { easeLean, jetLean, JET_MAX_LEAN, JetPose } from './jet-pose';
import { JET_LOW, jetGauge } from './jetpack-hud';
import { FLAME_LENGTH, flameLength, JetpackView, packGeometry } from './jetpack-view';
import { jetpackRoar, roarTone } from './audio/jetpack-roar';

const flying = { jetpack: true, mode: MoveMode.Fall, side: JET_SIDE };

describe('jetpack fuel gauge', () => {
  it('shows in flight, and on the ground only until the pack is full again', () => {
    expect(jetGauge({ ...flying }, false)).toEqual({ share: 1, low: false, note: '' });
    expect(jetGauge({ jetpack: true }, false)).toBeNull();
    expect(jetGauge({ jetpack: true, jetFuel: JET_FUEL_FULL / 2 }, false)).toEqual({ share: 0.5, low: false, note: '' });
    expect(jetGauge({ jetpack: true, jetFuel: 100 }, true)?.note).toBe('REFUELLING');
  });
  it('warns under a fifth of a tank and says when it is dry', () => {
    expect(jetGauge({ ...flying, jetFuel: Math.floor(JET_FUEL_FULL * JET_LOW) - 1 }, false)?.low).toBe(true);
    expect(jetGauge({ ...flying, jetFuel: Math.ceil(JET_FUEL_FULL * JET_LOW) }, false)?.low).toBe(false);
    expect(jetGauge({ jetpack: true, jetFuel: 0, mode: MoveMode.Fall }, false)?.note).toBe('EMPTY');
  });
  it('hides without the pack on, and in a vehicle', () => {
    expect(jetGauge({ mode: MoveMode.Fall, side: JET_SIDE }, false)).toBeNull();
    expect(jetGauge({ jetpack: true, jetFuel: 10, vehicle: 3 }, false)).toBeNull();
    expect(jetGauge(null, false)).toBeNull();
  });
});

describe('jetpack lean', () => {
  it('leans toward the flight, more the faster, up to the cap', () => {
    expect(jetLean(0, 0)).toEqual({ x: 0, z: 0 });
    const slow = jetLean(0, -JET_BOOST_SPEED / 4);
    expect(slow.x).toBeCloseTo(0);
    expect(slow.z).toBeCloseTo(-JET_MAX_LEAN / 4);
    const fast = jetLean(JET_BOOST_SPEED * 3, 0);
    expect(Math.hypot(fast.x, fast.z)).toBeCloseTo(JET_MAX_LEAN);
  });
  it('eases toward the target at any frame rate', () => {
    const target = { x: 0.3, z: 0 };
    let a = { x: 0, z: 0 };
    for (let i = 0; i < 30; i++) a = easeLean(a, target, 1 / 30);
    let b = { x: 0, z: 0 };
    for (let i = 0; i < 120; i++) b = easeLean(b, target, 1 / 120);
    expect(a.x).toBeCloseTo(b.x, 3);
    expect(a.x).toBeGreaterThan(0.29);
  });
  it('tips the pelvis toward the velocity and lets it go after landing', () => {
    const avatar = new THREE.Group();
    const pelvis = new THREE.Bone();
    pelvis.name = 'Bip01_Pelvis';
    const head = new THREE.Object3D();
    head.position.y = 1;
    pelvis.add(head);
    avatar.add(pelvis);
    const pose = new JetPose();
    for (let i = 0; i < 60; i++) {
      pelvis.quaternion.identity();
      pose.apply(1, avatar, true, JET_BOOST_SPEED, 0, 1 / 30);
    }
    avatar.updateMatrixWorld(true);
    const top = head.getWorldPosition(new THREE.Vector3());
    // Flying toward +x: the head goes forward over it.
    expect(top.x).toBeGreaterThan(0.25);
    for (let i = 0; i < 120; i++) {
      pelvis.quaternion.identity();
      pose.apply(1, avatar, false, 0, 0, 1 / 30);
    }
    expect(pelvis.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(0.01);
  });
});

describe('jetpack view', () => {
  it('is a light model: under 3k triangles, position, normal and uv only', () => {
    const { paint, dark } = packGeometry();
    const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    expect(tris(paint) + tris(dark)).toBeLessThan(3000);
    for (const g of [paint, dark]) expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'uv']);
    paint.dispose();
    dark.dispose();
  });
  it('lengthens the flame with the thrust, and puts it out when off', () => {
    let l = 0;
    for (let i = 0; i < 30; i++) l = flameLength(l, JetThrust.Boost, 1 / 30);
    expect(l).toBeCloseTo(FLAME_LENGTH[JetThrust.Boost], 2);
    for (let i = 0; i < 30; i++) l = flameLength(l, JetThrust.Hover, 1 / 30);
    expect(l).toBeCloseTo(FLAME_LENGTH[JetThrust.Hover], 2);
    for (let i = 0; i < 30; i++) l = flameLength(l, JetThrust.Off, 1 / 30);
    expect(l).toBeLessThan(0.01);
    expect(FLAME_LENGTH[JetThrust.Hover]).toBeLessThan(FLAME_LENGTH[JetThrust.Thrust]);
    expect(FLAME_LENGTH[JetThrust.Thrust]).toBeLessThan(FLAME_LENGTH[JetThrust.Boost]);
  });
  it('builds nothing until someone wears one, and takes the pack off with them', () => {
    const view = new JetpackView();
    const avatar = new THREE.Group();
    view.update(1, avatar, false, 0, 1 / 60);
    expect(view.wearers).toBe(0);
    expect(avatar.children.length).toBe(0);
    view.update(1, avatar, true, JetThrust.Thrust, 1 / 60);
    expect(view.wearers).toBe(1);
    expect(avatar.getObjectByName('jetpack')).toBeDefined();
    view.update(1, avatar, false, 0, 1 / 60);
    expect(view.wearers).toBe(0);
    expect(avatar.getObjectByName('jetpack')).toBeUndefined();
    view.dispose();
  });
});

describe('jetpack roar', () => {
  it('loops without a click and stays within full scale', () => {
    const s = jetpackRoar(8000);
    expect(s.length).toBe(16000);
    expect(Math.max(...s.map(Math.abs))).toBeLessThanOrEqual(1);
    const steps = s.slice(1).map((v, i) => Math.abs(v - s[i]!));
    const mean = steps.reduce((a, b) => a + b, 0) / steps.length;
    expect(Math.abs(s[0]! - s[s.length - 1]!)).toBeLessThan(mean * 4);
  });
  it('is silent off, and louder and brighter with more thrust', () => {
    expect(roarTone(JetThrust.Off).level).toBe(0);
    const [h, t, b] = [roarTone(JetThrust.Hover), roarTone(JetThrust.Thrust), roarTone(JetThrust.Boost)];
    expect(h.level).toBeLessThan(t.level);
    expect(t.level).toBeLessThan(b.level);
    expect(h.bright).toBeLessThan(t.bright);
    expect(t.bright).toBeLessThan(b.bright);
  });
});
