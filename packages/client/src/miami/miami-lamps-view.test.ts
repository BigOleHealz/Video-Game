import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { MIAMI_LANDS, groundFieldOf, miamiToWorld } from '@game/shared';
import { MIAMI_LAMP_TINTS, MIAMI_LAMP_TYPES, lampRecordsOf } from '@game/shared/miami-tables';
import { MiamiLampsView, lampTriangles } from './miami-lamps-view';

const repo = resolve(import.meta.dirname, '../../../..');
const rows = (JSON.parse(readFileSync(join(repo, 'assets/miami/street-lights.json'), 'utf8')) as { lamps: number[][] }).lamps;
const records = lampRecordsOf(
  rows.map((r) => {
    const w = miamiToWorld(r[0]!, r[1]!);
    return { x: w.x, z: w.z, yaw: r[2]!, type: MIAMI_LAMP_TYPES[r[3]!]!, tint: MIAMI_LAMP_TINTS[r[4]!]!, span: r[5]!, mapped: r[6] === 1 };
  }),
);
const field = groundFieldOf(MIAMI_LANDS);

/** Triangles drawn by the posts now (each type mesh's instances times its triangles). */
function postTriangles(view: MiamiLampsView): number {
  let t = 0;
  for (const m of view.group.children) {
    if (!(m instanceof THREE.InstancedMesh) || !m.visible || !m.name.startsWith('miami-lamps-')) continue;
    t += m.count * lampTriangles(m.name.slice('miami-lamps-'.length) as never);
  }
  return t;
}

describe("real Miami's street lights view (#1440)", () => {
  // Ocean Drive at 8th Street, and Washington Avenue at Española Way, where five or six lamp types meet.
  const spots = [miamiToWorld(80, -335), miamiToWorld(-108, -1357)];

  it('draws within the Low budget (6 draws, 40k post triangles) and the Medium one (8 draws), by day and night', () => {
    for (const [near, maxDraws] of [[150, 6], [300, 8]] as const) {
      const view = new MiamiLampsView(records, field, { near });
      for (const at of spots) {
        for (const night of [0, 1]) {
          view.setNight(night);
          view.update(at.x, at.z);
          expect(view.counts.near).toBeGreaterThan(20);
          expect(view.counts.draws).toBeLessThanOrEqual(maxDraws);
          if (near === 150) expect(postTriangles(view)).toBeLessThan(40_000);
          // Pools and far heads only at night.
          if (night === 0) expect(view.counts.draws).toBeLessThanOrEqual(maxDraws - 2);
          else expect(view.counts.far).toBeGreaterThan(500);
        }
      }
      for (const m of view.group.children as THREE.Mesh[]) expect(Object.keys(m.geometry.attributes).length).toBeLessThanOrEqual(8);
      view.dispose();
      expect(view.group.parent).toBeNull();
    }
  });

  it('draws nothing near far from every lamp, and adds no real lights', () => {
    const view = new MiamiLampsView(records, field, { near: 150 });
    view.setNight(1);
    view.update(0, 0);
    expect(view.counts.near).toBe(0);
    let lights = 0;
    view.group.traverse((o) => {
      if ((o as THREE.Light).isLight) lights++;
    });
    expect(lights).toBe(0);
    view.dispose();
  });
});
