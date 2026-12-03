import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CRITTERS, CritterKind, seabedCritters, CITY_WITH_BASE } from '@game/shared';
import { critterQuality, cucumberGeometry, SeabedLife, urchinGeometry } from './seabed-life';

const triangles = (g: THREE.BufferGeometry): number => (g.index ? g.index.count : g.getAttribute('position').count) / 3;

/** Share of triangles facing away from the geometry's centre of mass (a closed body drawn the right way out). */
function outward(g: THREE.BufferGeometry, only = Infinity): number {
  const pos = g.getAttribute('position');
  const nor = g.getAttribute('normal');
  const c = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) c.add(new THREE.Vector3().fromBufferAttribute(pos, i));
  c.divideScalar(pos.count);
  let out = 0;
  let n = 0;
  for (let i = 0; i < Math.min(pos.count, only * 3); i += 3) {
    const mid = new THREE.Vector3().fromBufferAttribute(pos, i).add(new THREE.Vector3().fromBufferAttribute(pos, i + 1)).add(new THREE.Vector3().fromBufferAttribute(pos, i + 2)).divideScalar(3);
    if (new THREE.Vector3().fromBufferAttribute(nor, i).dot(mid.sub(c)) > 0) out++;
    n++;
  }
  return out / n;
}

describe('seabed life', () => {
  it('builds the urchin and the sea cucumber small, outward-facing and within the vertex-buffer limit', () => {
    // The urchin's first 120 triangles are its body (the spines after them are thin needles, sideways to any centre).
    for (const [g, body] of [[urchinGeometry(), 110], [cucumberGeometry(), Infinity]] as const) {
      // position, normal, color and limb, plus the instance matrix and the gait buffer on the mesh: 6 of WebGPU's 8.
      expect(Object.keys(g.attributes).length + 2).toBeLessThanOrEqual(8);
      expect(triangles(g)).toBeLessThan(900);
      expect(outward(g, body)).toBeGreaterThan(0.95);
    }
  });

  it('rests the urchin and the cucumber on y = 0, one unit across', () => {
    for (const g of [urchinGeometry(), cucumberGeometry()]) {
      g.computeBoundingBox();
      expect(g.boundingBox!.min.y).toBeGreaterThanOrEqual(-0.02);
      expect(g.boundingBox!.min.y).toBeLessThan(0.1);
      const size = g.boundingBox!.getSize(new THREE.Vector3());
      expect(Math.max(size.x, size.y, size.z)).toBeLessThan(1.05);
    }
  });

  it('draws nothing and loads nothing until the camera is under water near an animal', () => {
    const life = new SeabedLife(null, CITY_WITH_BASE.lands, critterQuality('medium', true));
    const camera = new THREE.PerspectiveCamera();
    // On the mainland, far from every site.
    camera.position.set(0, 3, 0);
    life.update(0, camera);
    expect(life.group.visible).toBe(false);
    expect(life.drawn).toBe(0);
    // Well above the wreck (past where the water lets a camera see the bed).
    const turtle = seabedCritters(CITY_WITH_BASE.lands).find((c) => c.kind === CritterKind.Loggerhead)!;
    camera.position.set(turtle.x, 60, turtle.z);
    life.update(0, camera);
    expect(life.group.visible).toBe(false);
    life.dispose();
  });

  it('keeps all the turtles and thins the others on the Low tier', () => {
    const all = new SeabedLife(null, CITY_WITH_BASE.lands, critterQuality('high', true)).critters;
    const low = new SeabedLife(null, CITY_WITH_BASE.lands, critterQuality('low', false)).critters;
    expect(low.length).toBeLessThan(all.length);
    expect(low.filter((c) => c.kind === CritterKind.Loggerhead).length).toBe(all.filter((c) => c.kind === CritterKind.Loggerhead).length);
    for (const kind of Object.values(CritterKind)) expect(low.some((c) => c.kind === kind), CRITTERS[kind]!.name).toBe(true);
  });
});
