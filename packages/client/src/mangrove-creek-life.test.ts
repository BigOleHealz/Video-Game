import * as THREE from 'three/webgpu';
import { describe, expect, it } from 'vitest';
import { cayInland, mangroveGroundAt, MANGROVE_KEY, WATER_LEVEL } from '@game/shared';
import { crabShuffle, CREEK_BOXES, CREEK_REACH, creekLeaves, fiddlerCrabs, leafGeometry, leafPose, MULLET_SCHOOLS, mulletPose, OYSTER_BAND, oysterMatrices, propaguleGeometry, type MulletPose } from './mangrove-creek-life';

const depth = (x: number, z: number) => WATER_LEVEL - mangroveGroundAt(MANGROVE_KEY, x, z);

describe('Mangrove Key creek life', () => {
  it('floats leaves on the creek and inlet water near the shore, the same every time', () => {
    const leaves = creekLeaves();
    expect(leaves.length).toBeGreaterThan(250);
    expect(leaves.length).toBeLessThan(4000);
    expect(creekLeaves()).toEqual(leaves);
    for (const l of leaves) {
      // (A raft's leaves scatter 35 cm round its spot, so allow that much onto the mud's edge.)
      expect(depth(l.x, l.z)).toBeGreaterThan(-0.05);
      expect(-cayInland(MANGROVE_KEY, l.x, l.z)).toBeLessThan(18.1);
      expect(CREEK_BOXES.some(([x0, z0, x1, z1]) => l.x > x0 - 1 && l.x < x1 + 1 && l.z > z0 - 1 && l.z < z1 + 1)).toBe(true);
    }
    // Most are browned or yellowed; a few propagules.
    const pods = leaves.filter((l) => l.kind === 3).length;
    expect(pods).toBeGreaterThan(leaves.length * 0.04);
    expect(pods).toBeLessThan(leaves.length * 0.2);
  });

  it('drifts each leaf only a little way round its rest', () => {
    const [l] = creekLeaves();
    for (let t = 0; t < 600; t += 13) {
      const p = leafPose(l!, t);
      expect(Math.hypot(p.x - l!.x, p.z - l!.z)).toBeLessThanOrEqual(l!.drift * Math.SQRT2 + 1e-9);
    }
  });

  it('keeps every mullet in water deep enough, under the surface and over the bed, for ten minutes', () => {
    const pose: MulletPose = { x: 0, y: 0, z: 0, yaw: 0 };
    for (const s of MULLET_SCHOOLS) {
      for (let t = 0; t < 600; t += 1.7) {
        for (let i = 0; i < s.count; i++) {
          mulletPose(s, i, t, pose);
          expect(depth(pose.x, pose.z)).toBeGreaterThan(0.25);
          expect(pose.y).toBeLessThan(WATER_LEVEL - 0.1);
          expect(pose.y).toBeGreaterThanOrEqual(mangroveGroundAt(MANGROVE_KEY, pose.x, pose.z) + 0.12 - 1e-9);
          expect(Number.isFinite(pose.yaw)).toBe(true);
        }
      }
    }
  });

  it('moves a school along its line over time (it swims, it is not parked)', () => {
    const s = MULLET_SCHOOLS[0]!;
    const a = mulletPose(s, 0, 0, { x: 0, y: 0, z: 0, yaw: 0 });
    const b = mulletPose(s, 0, 30, { x: 0, y: 0, z: 0, yaw: 0 });
    expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(5);
  });

  it('sets fiddler crab colonies on the open mud just up from the water, deterministically', () => {
    const crabs = fiddlerCrabs();
    expect(crabs.length).toBeGreaterThan(60);
    expect(fiddlerCrabs()).toEqual(crabs);
    for (const c of crabs) {
      expect(c.y).toBeGreaterThan(WATER_LEVEL + 0.02);
      expect(c.y).toBeLessThan(WATER_LEVEL + 0.5);
      expect(c.by).toBeGreaterThan(WATER_LEVEL - 0.1);
      expect(Math.hypot(c.bx - c.x, c.bz - c.z)).toBeLessThan(0.75);
    }
  });

  it("shuffles a crab only a few centimetres, in short steps", () => {
    let moving = 0;
    for (let t = 0; t < 70; t += 0.1) {
      const s = crabShuffle(3.3, t);
      expect(Math.abs(s.side)).toBeLessThanOrEqual(0.061);
      if (s.moving) moving++;
    }
    expect(moving).toBeGreaterThan(30);
    expect(moving).toBeLessThan(200);
  });

  it('seats oysters only in the tide band, apart, and caps them per tree', () => {
    // A ring of root points round a tree, from the mud up to 1.5 m, facing out.
    const samples: { p: THREE.Vector3; n: THREE.Vector3 }[] = [];
    for (let k = 0; k < 400; k++) {
      const a = k * 2.399;
      samples.push({ p: new THREE.Vector3(Math.cos(a) * 1.2, (k % 50) * 0.03, Math.sin(a) * 1.2), n: new THREE.Vector3(Math.cos(a), 0, Math.sin(a)) });
    }
    const base = new THREE.Matrix4().makeTranslation(1800, WATER_LEVEL - 0.5, -370);
    const ms = oysterMatrices(samples, base, 7);
    expect(ms.length).toBeGreaterThan(2);
    expect(ms.length).toBeLessThanOrEqual(12);
    const at = ms.map((m) => new THREE.Vector3().setFromMatrixPosition(m));
    for (const p of at) {
      expect(p.y).toBeGreaterThan(OYSTER_BAND.low - 0.05);
      expect(p.y).toBeLessThan(OYSTER_BAND.high + 0.05);
    }
    for (let i = 0; i < at.length; i++) for (let j = i + 1; j < at.length; j++) expect(at[i]!.distanceTo(at[j]!)).toBeGreaterThan(0.2);
    expect(oysterMatrices(samples, base, 7).map((m) => m.elements)).toEqual(ms.map((m) => m.elements));
    // A tree standing high on the mud has no wet roots: no oysters.
    expect(oysterMatrices(samples, new THREE.Matrix4().makeTranslation(1800, WATER_LEVEL + 0.4, -370), 7)).toEqual([]);
  });

  it('builds light leaf and propagule meshes (positions, normals, uvs only)', () => {
    for (const g of [leafGeometry(), propaguleGeometry()]) {
      const tris = (g.index?.count ?? g.getAttribute('position').count) / 3;
      expect(tris).toBeLessThan(150);
      expect(Object.keys(g.attributes).sort()).toEqual(['normal', 'position', 'uv']);
    }
  });

  it('draws only leaves and mullet on Low', () => {
    expect(CREEK_REACH.low.oysters).toBe(0);
    expect(CREEK_REACH.low.crabs).toBe(0);
    expect(CREEK_REACH.low.leaves).toBeGreaterThan(0);
  });
});
