import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY_WITH_BASE, Destruction, MARE_PIECES } from '@game/shared';
import { MergeBuilder } from './interior-kit';
import { concatRuns, hideFallenInstances, KeyedIndex } from './keyed-mesh';
import { marePieces } from './palazzo-mare-view';

describe('keyed meshes (a destructible house drawn merged)', () => {
  it('lays each key out as one run and draws only the standing keys', () => {
    const m = new MergeBuilder();
    const mat = new THREE.MeshBasicMaterial();
    // Out of order on purpose: 7, never-falls, 3, 7 again.
    for (const key of [7, -1, 3, 7]) {
      m.key = key;
      m.box(mat, 1, 1, 1, key, 0, 0);
    }
    const [g] = m.build(new THREE.Group());
    const runs = m.runs.get(g!)!;
    expect([...runs.keys]).toEqual([-1, 3, 7]);
    const box = g!.index!.count / 4;
    expect([...runs.count]).toEqual([box, box, 2 * box]);
    const keyed = new KeyedIndex(g!, runs);
    expect(keyed.write((k) => k !== 7)).toBe(2 * box);
    expect(g!.drawRange.count).toBe(2 * box);
    // Key -1 never goes, whatever stands.
    expect(keyed.write(() => false)).toBe(box);
    expect(keyed.write(() => true)).toBe(4 * box);
    g!.dispose();
  });

  it("joins several meshes' runs for a shadow proxy merged from them", () => {
    const a = { keys: Int32Array.of(1, 2), start: Uint32Array.of(0, 6), count: Uint32Array.of(6, 3) };
    const out = concatRuns([{ runs: a, indices: 9 }, { runs: undefined, indices: 12 }, { runs: a, indices: 9 }]);
    expect([...out.keys]).toEqual([1, 2, -1, 1, 2]);
    expect([...out.start]).toEqual([0, 6, 9, 21, 27]);
    expect([...out.count]).toEqual([6, 3, 12, 6, 3]);
  });

  it('hides the instances of a fallen chunk and puts them back', () => {
    const mesh = new THREE.InstancedMesh(new THREE.BoxGeometry(), new THREE.MeshBasicMaterial(), 2);
    mesh.setMatrixAt(0, new THREE.Matrix4().makeTranslation(1, 2, 3));
    mesh.setMatrixAt(1, new THREE.Matrix4().makeTranslation(4, 5, 6));
    mesh.userData.owners = [10, -1];
    const root = new THREE.Group().add(mesh);
    hideFallenInstances(root, (id) => id !== 10);
    expect(mesh.instanceMatrix.array[0]).toBe(0);
    expect(mesh.instanceMatrix.array[16 + 12]).toBe(4);
    hideFallenInstances(root, () => true);
    expect(mesh.instanceMatrix.array[0]).toBe(1);
    expect(mesh.instanceMatrix.array[12]).toBe(1);
  });
});

describe("Palazzo Mare's pieces and their chunks", () => {
  const d = new Destruction(CITY_WITH_BASE);
  const b = d.buildings.find((x) => x.house === 'palazzo')!;
  const chunks = d.chunks.slice(b.first, b.first + b.count);
  const all = marePieces(b.houseParts!, chunks);

  it('nothing drawn up off the ground is left with no chunk to go with (it would float over a fallen house)', () => {
    const floating = all.flatMap((pieces, i) => (MARE_PIECES[i]!.bottom >= 0.5 && pieces.some((p) => p.owner < 0) ? [`${MARE_PIECES[i]!.mat} ${MARE_PIECES[i]!.x},${MARE_PIECES[i]!.z}`] : []));
    expect(floating).toEqual([]);
  });

  it('the main hip roof goes with a roof chunk, not the attic wall under its biggest piece', () => {
    const i = MARE_PIECES.findIndex((p) => p.mat === 'roof' && p.shape === 'hip' && p.w > 20);
    const owner = d.chunks[all[i]![0]!.owner]!;
    expect(4 * owner.hx * owner.hz).toBeGreaterThan(30);
  });

  it('a long wall is drawn cut where its chunks meet, each piece with its own chunk', () => {
    const i = MARE_PIECES.findIndex((p, k) => p.solid && p.shape === 'box' && !p.door && p.mat !== 'shutter' && p.mat !== 'upperGlass' && !p.books && all[k]!.length > 2);
    const pieces = all[i]!;
    expect(new Set(pieces.map((p) => p.owner)).size).toBe(pieces.length);
    const span = (p: { piece: { w: number; d: number } }) => Math.max(p.piece.w, p.piece.d);
    const whole = Math.max(MARE_PIECES[i]!.w, MARE_PIECES[i]!.d);
    expect(pieces.reduce((s, p) => s + span(p), 0)).toBeCloseTo(whole, 3);
  });
});
