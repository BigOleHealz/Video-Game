import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { Builder, wreckFinds } from './wreck-finds';

/** Share of triangles whose normal points away from `centre` (1 = all outward). */
function outward(b: Builder, centre: THREE.Vector3): number {
  let out = 0;
  let n = 0;
  for (let i = 0; i < b.pos.length; i += 9) {
    const c = new THREE.Vector3((b.pos[i]! + b.pos[i + 3]! + b.pos[i + 6]!) / 3, (b.pos[i + 1]! + b.pos[i + 4]! + b.pos[i + 7]!) / 3, (b.pos[i + 2]! + b.pos[i + 5]! + b.pos[i + 8]!) / 3);
    const nor = new THREE.Vector3(b.nor[i]!, b.nor[i + 1]!, b.nor[i + 2]!);
    if (nor.dot(c.sub(centre)) > 0) out++;
    n++;
  }
  return out / n;
}

describe('the finds in the shipwreck', () => {
  it('builds its blobs and tubes facing outward, so the renderer does not cull them', () => {
    const blob = new Builder();
    blob.blob(new THREE.Vector3(1, 2, 3), 0.2, 0.3, 0.1, [1, 1, 1]);
    expect(outward(blob, new THREE.Vector3(1, 2, 3))).toBe(1);
    const tube = new Builder();
    tube.tube([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0.5), new THREE.Vector3(0, 0, 1)], [0.1, 0.1, 0.1], [1, 1, 1], 6, 0, 0, 0, false);
    expect(outward(tube, new THREE.Vector3(0, 0, 0.5))).toBe(1);
  });

  it('stays within the vertex-buffer limit, in the wreck', () => {
    const { geometry } = wreckFinds(() => 0.5);
    expect(Object.keys(geometry.attributes).length).toBeLessThanOrEqual(8);
    geometry.computeBoundingBox();
    expect(geometry.boundingBox!.max.y).toBeLessThan(-30);
  });
});
