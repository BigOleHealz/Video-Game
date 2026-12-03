import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { JET_BOOST_SPEED, JET_FUEL_FULL, JET_SIDE, JetThrust, MoveMode } from '@game/shared';
import { easeLean, jetLean, JET_MAX_LEAN, JetPose } from './jet-pose';
import { JET_LOW, jetGauge } from './jetpack-hud';
import { exhaustGeometry, FLAME_LENGTH, flameLength, JetpackView, packGeometry } from './jetpack-view';
import { isScreenOnly } from './screen-only';
import { jetpackRoar, roarTone, thrustMix } from './audio/jetpack-roar';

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
  it('never stacks the lean when the clips leave the pelvis alone (the held air frame), so the body never flips', () => {
    // The mixer only rewrites a bone whose keyframe changes: with the air frame held, nothing resets the pelvis
    // between frames. Before the fix each frame's lean went on top of the last and the flyer tumbled end over end.
    const avatar = new THREE.Group();
    const pelvis = new THREE.Bone();
    pelvis.name = 'Bip01_Pelvis';
    avatar.add(pelvis);
    const pose = new JetPose();
    let most = 0;
    for (const [vx, vz] of [[JET_BOOST_SPEED, 0], [0, -JET_BOOST_SPEED], [-JET_BOOST_SPEED * 0.6, JET_BOOST_SPEED * 0.6]] as const) {
      for (let i = 0; i < 300; i++) {
        pose.unpose(1);
        pose.apply(1, avatar, true, vx, vz, 1 / 60);
        most = Math.max(most, pelvis.quaternion.angleTo(new THREE.Quaternion()));
      }
    }
    expect(most).toBeLessThanOrEqual(JET_MAX_LEAN + 1e-3);
    // Hovering still: it levels back out.
    for (let i = 0; i < 300; i++) {
      pose.unpose(1);
      pose.apply(1, avatar, true, 0, 0, 1 / 60);
    }
    pose.unpose(1);
    expect(pelvis.quaternion.angleTo(new THREE.Quaternion())).toBeLessThan(1e-6);
  });
});

describe('jetpack view', () => {
  it('is a detailed but light model: under 6k triangles in three meshes, position, normal and uv only', () => {
    const geos = Object.values(packGeometry());
    const tris = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    expect(geos).toHaveLength(3);
    const total = geos.reduce((n, g) => n + tris(g), 0);
    expect(total).toBeGreaterThan(3000);
    expect(total).toBeLessThan(6000);
    // WebGPU allows 8 vertex buffers a mesh: three here.
    for (const g of geos) expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'uv']);
    for (const g of geos) g.dispose();
  });
  it('faces every triangle the way its normals point (no inside-out straps or bells)', () => {
    const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
    for (const g of Object.values(packGeometry())) {
      const p = g.getAttribute('position');
      const nor = g.getAttribute('normal');
      let wrong = 0;
      for (let i = 0; i < p.count; i += 3) {
        a.fromBufferAttribute(p, i);
        b.fromBufferAttribute(p, i + 1).sub(a);
        c.fromBufferAttribute(p, i + 2).sub(a);
        const face = b.cross(c);
        if (face.lengthSq() < 1e-14) continue;
        n.fromBufferAttribute(nor, i).add(c.fromBufferAttribute(nor, i + 1)).add(c.fromBufferAttribute(nor, i + 2));
        if (face.dot(n) < 0) wrong++;
      }
      expect(wrong / (p.count / 3)).toBeLessThan(0.01);
      g.dispose();
    }
  });
  it('draws both flames in one mesh, the right nozzle tagged apart in its uv', () => {
    const g = exhaustGeometry(0.075, 0.105, 14);
    expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'uv']);
    const uv = g.getAttribute('uv');
    const regions = new Set<number>();
    for (let i = 0; i < uv.count; i++) regions.add(Math.floor(uv.getX(i) * 0.1 + 0.05));
    expect([...regions].sort()).toEqual([0, 1]);
    g.dispose();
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
  it('adds at most five draws a wearer, and keeps the heat shimmer to the main camera', () => {
    const view = new JetpackView(true);
    const avatar = new THREE.Group();
    view.update(1, avatar, true, JetThrust.Boost, 1 / 60);
    const meshes: THREE.Mesh[] = [];
    avatar.getObjectByName('jetpack')!.traverse((o) => { if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh); });
    expect(meshes.length).toBeLessThanOrEqual(5);
    const haze = avatar.getObjectByName('jetpack-haze')!;
    expect(isScreenOnly(haze)).toBe(true);
    for (const m of meshes) if (m !== haze) expect(isScreenOnly(m)).toBe(false);
    for (const m of meshes) expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
    view.dispose();
    // Without shimmer (Low), no frame-reading mesh at all.
    const plain = new JetpackView(false);
    const other = new THREE.Group();
    plain.update(2, other, true, JetThrust.Boost, 1 / 60);
    expect(other.getObjectByName('jetpack-haze')).toBeUndefined();
    plain.dispose();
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
  it('layers a burn, a rumble that grows with thrust, and a hiss; all silent off', () => {
    const off = thrustMix(JetThrust.Off);
    expect(off.body + off.rumble + off.hiss).toBe(0);
    const [h, t, b] = [thrustMix(JetThrust.Hover), thrustMix(JetThrust.Thrust), thrustMix(JetThrust.Boost)];
    expect(h.rumble).toBeLessThan(t.rumble);
    expect(t.rumble).toBeLessThan(b.rumble);
    expect(h.bodyRate).toBeLessThan(b.bodyRate);
    for (const m of [h, t, b]) expect(m.hiss).toBeGreaterThan(0);
  });
});
