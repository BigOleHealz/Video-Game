import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { VehicleModel } from '@game/shared';
import { AIRFRAMES } from './aircraft-view';
import { labelTriangles } from './airframe-cut';

/** Every triangle's corners, flattened, from a plain-float GLB's meshes. */
function glbTriangles(file: string): Float32Array {
  const d = readFileSync(file);
  const jsonLen = d.readUInt32LE(12);
  const j = JSON.parse(d.subarray(20, 20 + jsonLen).toString('utf8'));
  const binAt = 20 + jsonLen + 8;
  const out: number[] = [];
  for (const m of j.meshes) {
    for (const pr of m.primitives) {
      const a = j.accessors[pr.attributes.POSITION];
      const bv = j.bufferViews[a.bufferView];
      const base = binAt + (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
      const stride = bv.byteStride ?? 12;
      const at = (i: number): number[] => [0, 4, 8].map((o) => d.readFloatLE(base + i * stride + o));
      let idx: number[];
      if (pr.indices !== undefined) {
        const ia = j.accessors[pr.indices];
        const iv = j.bufferViews[ia.bufferView];
        const ib = binAt + (iv.byteOffset ?? 0) + (ia.byteOffset ?? 0);
        const size = ia.componentType === 5125 ? 4 : ia.componentType === 5123 ? 2 : 1;
        idx = Array.from({ length: ia.count }, (_, i) => (size === 4 ? d.readUInt32LE(ib + i * 4) : size === 2 ? d.readUInt16LE(ib + i * 2) : d.readUInt8(ib + i)));
      } else idx = Array.from({ length: a.count }, (_, i) => i);
      for (const i of idx) out.push(...at(i));
    }
  }
  return new Float32Array(out);
}

/** The centre of the circle through a rotor's outermost points (least squares), in the disc's plane. */
function tipCentre(pts: number[][], axis: number): [number, number] {
  const [u, v] = [0, 1, 2].filter((c) => c !== axis) as [number, number];
  const reach = Math.max(...pts.map((p) => Math.hypot(p[u]!, p[v]!)));
  void reach;
  // Solve x² + y² = 2ax + 2by + c by normal equations.
  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  const r = [0, 0, 0];
  for (const p of pts) {
    const row = [2 * p[u]!, 2 * p[v]!, 1];
    const y = p[u]! ** 2 + p[v]! ** 2;
    for (let i = 0; i < 3; i++) {
      r[i]! += row[i]! * y;
      for (let k = 0; k < 3; k++) m[i * 3 + k]! += row[i]! * row[k]!;
    }
  }
  const det = (a: number[]): number => a[0]! * (a[4]! * a[8]! - a[5]! * a[7]!) - a[1]! * (a[3]! * a[8]! - a[5]! * a[6]!) + a[2]! * (a[3]! * a[7]! - a[4]! * a[6]!);
  const d0 = det(m);
  const col = (c: number): number => det(m.map((x, i) => (i % 3 === c ? r[Math.floor(i / 3)]! : x)));
  return [col(0) / d0, col(1) / d0];
}

describe('rotor hubs sit on the rotor discs', () => {
  const files: [number, string][] = [
    [VehicleModel.Apache, '../../../assets/models/military/ah-64-apache.glb'],
    [VehicleModel.BlackHawk, '../../../assets/models/military/uh-60-black-hawk.glb'],
  ];
  for (const [model, rel] of files) {
    const frame = AIRFRAMES[model]!;
    it(`the ${frame.asset} blades turn about their hub, not beside it`, () => {
      const pos = glbTriangles(new URL(rel, import.meta.url).pathname);
      const labels = labelTriangles(pos, frame.rotors.map((r) => r.cut), [], frame.strip ?? []);
      frame.rotors.forEach((r, i) => {
        const a = { x: 0, y: 1, z: 2 }[r.cut.axis];
        const [u, v] = [0, 1, 2].filter((c) => c !== a) as [number, number];
        const pts: number[][] = [];
        labels.forEach((l, t) => {
          if (l !== i + 1) return;
          for (let k = 0; k < 3; k++) pts.push([0, 1, 2].map((c) => pos[(t * 3 + k) * 3 + c]! - r.cut.hub[c]!));
        });
        expect(pts.length).toBeGreaterThan(30);
        const reach = Math.max(...pts.map((p) => Math.hypot(p[u]!, p[v]!)));
        const tips = pts.filter((p) => Math.hypot(p[u]!, p[v]!) > 0.75 * reach);
        const [cu, cv] = tipCentre(tips, a);
        expect(Math.hypot(cu, cv)).toBeLessThan(0.05);
      });
    });
  }
});
