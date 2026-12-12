import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { decodeBlockout, Destruction, MAINLAND, miamiBaseY, POLY_INDEX, type Chunk, type DestructibleBuilding } from '@game/shared';
import { MIAMI_BLOCKOUT_DATA } from '@game/shared/miami-blockout';
import { polySource } from '@game/shared/miami-poly';
import { MiamiBlockoutView } from './miami-blockout-view';
import { brokenEdges, CEILING, FACE, FACE_LOOSE, FLOOR, FLOOR_TINT, occlusion, padColour, PLASTERS, polyBlock, polyMesh, polyMeshBuild, polyVisible, RUN, SLICE, type PolyMesh } from './miami-poly-mesh';
import { MiamiPolyView, SHELL_BAND, SHELL_FROM } from './miami-poly-view';

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const source = polySource(d, null);
const material = () => new THREE.MeshBasicNodeMaterial();
const materials = () => ({ asphalt: material(), paving: material(), grass: material(), sand: material(), massing: material() });

/** Real buildings of different shapes (ids are OSM's; the same ones shared/poly-destruction.test.ts cuts). */
const TURNED = 'bk-w640369108'; // a rectangle 22.8 x 14.3 m, two storeys, standing 37 degrees to the axes
const ELL = 'bk-w640367989'; // an L, two storeys, 37 degrees
const YARD = 'sb-r6458674'; // a square round a courtyard, two storeys
const DIAGONAL = 'ot-w435807518'; // seven corners, two diagonal walls
const TOWER = 'bk-w294683622'; // 11.4 x 25.5 m, 30 m tall (nine bands), 37 degrees
const PODIUM = 'dt-w648127394'; // two towers to 108.7 m on a podium to 36.7 m (three prisms)

const at = (id: string): number => {
  const b = d.ids.indexOf(id);
  if (b < 0) throw new Error(`no building ${id}`);
  return b;
};
const fresh = (): Destruction => {
  const dest = new Destruction(MAINLAND);
  dest.setPolySource(source);
  return dest;
};
const cut = (dest: Destruction, id: string): DestructibleBuilding => dest.ensureBuilding(POLY_INDEX + at(id))!;
const meshOf = (dest: Destruction, b: DestructibleBuilding): PolyMesh => polyMesh(d, b, dest.chunksOf(b), miamiBaseY(d, b.poly!.b, null));

/** A triangle of a mesh: corners, colours and its normal. */
interface Tri {
  p: THREE.Vector3[];
  c: THREE.Color[];
  n: THREE.Vector3;
}
function tri(pos: ArrayLike<number>, col: ArrayLike<number>, index: ArrayLike<number>, at: number): Tri {
  const p = [0, 1, 2].map((k) => new THREE.Vector3().fromArray(pos, index[at + k]! * 3));
  const c = [0, 1, 2].map((k) => new THREE.Color().fromArray(col, index[at + k]! * 3));
  const n = new THREE.Vector3().subVectors(p[1]!, p[0]!).cross(new THREE.Vector3().subVectors(p[2]!, p[0]!));
  return { p, c, n: n.lengthSq() > 0 ? n.normalize() : n };
}

/** The massing's triangles of one building: its tile built, its run of the tile's index read. */
function massingOf(view: MiamiBlockoutView, b: number): Tri[] {
  const key = [...view.massingTiles.entries()].find(([, list]) => list.includes(b))![0];
  const mesh = view.group.children.find((m) => m.name === 'miami-massing' && (m as THREE.Mesh).userData.tile === key) as THREE.Mesh;
  const run = view.massingRun(b)!;
  const g = mesh.geometry;
  const out: Tri[] = [];
  for (let i = run[0]; i < run[0] + run[1]; i += 3) out.push(tri(g.getAttribute('position').array, g.getAttribute('color').array, g.index!.array, i));
  return out;
}

/** The massing's colour at a point on (or within `slack` of) one of its triangles facing `n`, or null if no triangle is there. */
function massingAt(tris: readonly Tri[], q: THREE.Vector3, n: THREE.Vector3, slack: number): THREE.Color | null {
  let best: THREE.Color | null = null;
  let bestOff = Infinity;
  const bary = new THREE.Vector3();
  const on = new THREE.Vector3();
  for (const t of tris) {
    if (t.n.dot(n) < 0.999) continue;
    const off = Math.abs(new THREE.Vector3().subVectors(q, t.p[0]!).dot(t.n));
    if (off > slack) continue;
    // Its place in the triangle: inside, or within `slack` of an edge.
    on.copy(q).addScaledVector(t.n, -new THREE.Vector3().subVectors(q, t.p[0]!).dot(t.n));
    new THREE.Triangle(t.p[0]!, t.p[1]!, t.p[2]!).getBarycoord(on, bary);
    const near = new THREE.Triangle(t.p[0]!, t.p[1]!, t.p[2]!).closestPointToPoint(on, new THREE.Vector3());
    const away = near.distanceTo(on);
    if (away > slack || away + off >= bestOff) continue;
    bestOff = away + off;
    new THREE.Triangle(t.p[0]!, t.p[1]!, t.p[2]!).getBarycoord(near, bary);
    best = new THREE.Color(0, 0, 0);
    for (let k = 0; k < 3; k++) {
      const w = k === 0 ? bary.x : k === 1 ? bary.y : bary.z;
      best.r += t.c[k]!.r * w;
      best.g += t.c[k]!.g * w;
      best.b += t.c[k]!.b * w;
    }
  }
  return best;
}

const area = (t: Tri): number => new THREE.Triangle(t.p[0]!, t.p[1]!, t.p[2]!).getArea();

describe("a cut Miami building's mesh (F6 #1574)", () => {
  // The fracture moves an outline by up to 0.1 m each way onto straight lines (poly-fracture.ts SNAP), and the chunks'
  // boxes are to the millimetre: a cut building's outside is its massing's to within that.
  const SLACK = 0.16;

  it.each([[TURNED], [ELL], [YARD], [DIAGONAL], [TOWER], [PODIUM]])('%s: its outside faces lie on its massing\'s walls and roofs, in the same colours', (id) => {
    const dest = fresh();
    const b = cut(dest, id);
    const mesh = meshOf(dest, b);
    const view = new MiamiBlockoutView(d, materials(), null);
    view.buildAll();
    const massing = massingOf(view, b.poly!.b);
    let [outside, off, tucked, worst] = [0, 0, 0, 0];
    for (const start of mesh.outside) {
      const t = tri(mesh.position, mesh.color, mesh.index, start);
      outside += area(t);
      for (let k = 0; k < 3; k++) {
        let want = massingAt(massing, t.p[k]!, t.n, SLACK);
        if (!want) {
          // At an inside corner a wall piece runs on by its thickness into the wall it meets (poly-fracture.ts: the
          // corner post), and its outer face with it: in the massing's plane still, inside the building, behind the
          // other wall's face.
          want = massingAt(massing, t.p[k]!, t.n, 0.3 + SLACK);
          if (want && source.distance(b.poly!.b, t.p[k]!.x, t.p[k]!.z) < SLACK) tucked++;
          else off++;
          continue;
        }
        worst = Math.max(worst, Math.abs(want.r - t.c[k]!.r), Math.abs(want.g - t.c[k]!.g), Math.abs(want.b - t.c[k]!.b));
      }
    }
    // Every corner of every outside face is on a massing face that looks the same way (a few tucked into an inside corner)...
    expect(off, `${off} of ${mesh.outside.length * 3} corners off the massing`).toBe(0);
    expect(tucked).toBeLessThan(mesh.outside.length * 3 * 0.12);
    // ...in its colour there (the wall's shade by height, the roof's shade): to a shade no eye tells apart.
    expect(worst).toBeLessThan(0.004);
    // And they cover it: the same area, but for what the fracture's straightening and its inside corners add or drop.
    const whole = massing.reduce((n, t) => n + area(t), 0);
    expect(outside / whole).toBeGreaterThan(0.97);
    expect(outside / whole).toBeLessThan(1.06);
    // Three vertex buffers, well inside WebGPU's eight.
    expect(mesh.position.length).toBe(mesh.normal.length);
    expect(mesh.position.length).toBe(mesh.color.length);
    view.dispose();
  });

  it('gives every chunk a run of the shell and one of the interior, and hiding one leaves out exactly its own', () => {
    const dest = fresh();
    const b = cut(dest, TURNED);
    const mesh = meshOf(dest, b);
    const n = b.count;
    expect(mesh.runs.length).toBe(n * RUN);
    // The shell first, chunk by chunk; then the floor on the ground and the interior, chunk by chunk.
    let [shellEnd, innerEnd] = [0, mesh.shell + mesh.pad];
    for (let i = 0; i < n; i++) {
      const r = i * RUN;
      expect(mesh.runs[r]).toBe(shellEnd);
      expect(mesh.runs[r + 3]).toBe(innerEnd);
      for (const k of [0, 1, 3, 4]) expect(mesh.runs[r + k + 1]!).toBeGreaterThanOrEqual(mesh.runs[r + k]!);
      // Every chunk has faces that always draw, in one part or the other.
      expect(mesh.runs[r + 1]! - mesh.runs[r]! + mesh.runs[r + 4]! - mesh.runs[r + 3]!).toBeGreaterThan(0);
      [shellEnd, innerEnd] = [mesh.runs[r + 2]!, mesh.runs[r + 5]!];
    }
    expect(shellEnd).toBe(mesh.shell);
    expect(innerEnd).toBe(mesh.index.length);
    const none = new Uint8Array(n);
    const out = new Uint32Array(mesh.index.length);
    const all = polyVisible(mesh, () => true, none, out).count;
    // Whole: the floor on the ground and every chunk's standing faces, no broken edge.
    const own = (i: number): number => mesh.runs[i * RUN + 1]! - mesh.runs[i * RUN]! + mesh.runs[i * RUN + 4]! - mesh.runs[i * RUN + 3]!;
    let standing = mesh.pad;
    for (let i = 0; i < n; i++) standing += own(i);
    expect(all).toBe(standing);
    const ofChunk = (i: number, at: number): boolean => (at >= mesh.runs[i * RUN]! && at < mesh.runs[i * RUN + 2]!) || (at >= mesh.runs[i * RUN + 3]! && at < mesh.runs[i * RUN + 5]!);
    for (const gone of [0, 7, n - 1]) {
      const drawn = polyVisible(mesh, (i) => i !== gone, none, out).count;
      // Gone: its own faces, every one. Come: the broken edges of the chunks that lay against it, and only those.
      let uncovered = 0;
      for (let f = 0; f < mesh.faces.length; f += FACE) {
        const against = [...mesh.faces.subarray(f + 2, f + FACE)];
        if (against.includes(gone) && !ofChunk(gone, mesh.faces[f]!)) uncovered += mesh.faces[f + 1]! - mesh.faces[f]!;
      }
      expect(uncovered).toBeGreaterThan(0);
      expect(drawn).toBe(all - own(gone) + uncovered);
      // Its vertices are its own (no face shares one with another chunk's), and none of them is drawn.
      const mine = new Set([...mesh.index.subarray(mesh.runs[gone * RUN]!, mesh.runs[gone * RUN + 2]!), ...mesh.index.subarray(mesh.runs[gone * RUN + 3]!, mesh.runs[gone * RUN + 5]!)]);
      expect(out.subarray(0, drawn).some((v) => mine.has(v))).toBe(false);
      const others = new Set(out.subarray(0, drawn));
      expect([...others].length).toBeGreaterThan(0);
    }
    // A falling block is every face of its chunks, edges included.
    const block = polyBlock(mesh, (i) => i < 10, out);
    let want = 0;
    for (let i = 0; i < 10; i++) want += mesh.runs[i * RUN + 2]! - mesh.runs[i * RUN]! + mesh.runs[i * RUN + 5]! - mesh.runs[i * RUN + 3]!;
    expect(block).toBe(want);
  });

  it.each([[TURNED], [DIAGONAL], [TOWER], [PODIUM]])('%s: draws its shell as the prefix of what stands, and the shell is what is seen from outside', (id) => {
    const dest = fresh();
    const b = cut(dest, id);
    const chunks = dest.chunksOf(b);
    const mesh = meshOf(dest, b);
    // A hole in the ground storey's wall and a piece of the floor over it.
    const wall = chunks.find((c) => c.kind === 'wall' && c.storey === 0)!;
    const floor = chunks.filter((c) => c.kind === 'slab').sort((p, q) => Math.hypot(p.x - wall.x, p.z - wall.z) - Math.hypot(q.x - wall.x, q.z - wall.z))[0]!;
    dest.apply([wall.id, floor.id]);
    const alive = (i: number): boolean => dest.isAlive(b.first + i);
    const edges = brokenEdges(b.poly!.rule, alive, b.poly!.cell, b.plan.storeys.floorHeight);
    const out = new Uint32Array(mesh.index.length);
    const { count, shell } = polyVisible(mesh, alive, edges, out);
    expect(shell).toBeGreaterThan(0);
    expect(shell).toBeLessThan(count);
    // Which part of the index each triangle is from, by its first three entries.
    const key = (a: ArrayLike<number>, k: number): number => a[k]! * 4294967296 + a[k + 1]! * 65536 + a[k + 2]!;
    const part = new Map<number, 'shell' | 'inner'>();
    for (let k = 0; k < mesh.index.length; k += 3) part.set(key(mesh.index, k), k < mesh.shell ? 'shell' : 'inner');
    for (let k = 0; k < count; k += 3) expect(part.get(key(out, k)), `triangle ${k / 3} of ${count / 3}`).toBe(k < shell ? 'shell' : 'inner');
    // Every outside face of what stands is in the shell, and the shell has no floor top, ceiling or partition.
    const prefix = new Set<number>();
    for (let k = 0; k < shell; k += 3) prefix.add(key(out, k));
    for (let i = 0; i < b.count; i++) {
      if (!alive(i)) continue;
      for (const start of mesh.outside) if (start >= mesh.runs[i * RUN]! && start < mesh.runs[i * RUN + 1]!) expect(prefix.has(key(mesh.index, start))).toBe(true);
    }
    for (let i = 0; i < b.count; i++) {
      const c = chunks[i]!;
      if (c.kind !== 'partition' && c.kind !== 'slab') continue;
      // A partition is all interior. A floor's top and ceiling are; its broken edges (the slab's rim in a hole) are the
      // shell's, and so is the underside of a part raised over the street (a podium's overhang: the massing draws it).
      if (c.kind === 'partition') expect(mesh.runs[i * RUN + 2]).toBe(mesh.runs[i * RUN]);
      for (let k = mesh.runs[i * RUN]!; k < mesh.runs[i * RUN + 1]!; k++) expect(mesh.normal[mesh.index[k]! * 3 + 1]).toBe(-1);
    }
    // Far off it is much less: the floors, ceilings and partitions are most of a building's standing faces.
    expect(shell / count).toBeLessThan(0.75);
  });

  it('bakes a dim, warm interior: walls lighter than floors, ceilings darkest, darker deep inside and toward the top', () => {
    const lum = (c: readonly number[]): number => 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
    for (const p of PLASTERS) {
      expect(lum(p.toArray())).toBeGreaterThan(0.35);
      expect(lum(p.toArray())).toBeLessThan(0.45);
    }
    expect(lum(FLOOR.toArray())).toBeLessThan(Math.min(...PLASTERS.map((p) => lum(p.toArray()))));
    expect(lum(CEILING.toArray())).toBeLessThan(lum(FLOOR.toArray()));
    // Warm: more red than blue, so a floor lit by the blue sky alone doesn't read as water.
    for (const c of [...PLASTERS, FLOOR, CEILING]) expect(c.r).toBeGreaterThan(c.b);
    // A 20 m square: by a wall, its middle, and a wall's head.
    const lit = occlusion([{ bottom: 0, top: 6, rings: [[[0, 0], [20, 0], [20, 20], [0, 20]]] }], 0);
    const white = [1, 1, 1];
    const edge = lit(white, 0.1, 1, 10, 0);
    const middle = lit(white, 10, 1, 10, 0);
    // Half the open sky's light at the walls, warm (the sky's blue cut most), half that again in the middle.
    expect(edge[0]).toBeCloseTo(0.55, 5);
    expect(edge[2]).toBeLessThan(edge[0]! * 0.7);
    expect(middle[0]! / edge[0]!).toBeCloseTo(0.5, 2);
    expect(lit(white, 0.1, 3, 10, 1)[0]).toBeLessThan(edge[0]!);
    expect(lit(white, 0.1, 1, 10, 0, FLOOR_TINT)[2]).toBeLessThan(edge[2]!);
  });

  it('shows broken edges only on the pieces beside a fallen one', () => {
    const dest = fresh();
    const b = cut(dest, TURNED);
    const chunks = dest.chunksOf(b);
    const wall = chunks.find((c) => c.kind === 'wall' && c.storey === 0)!;
    dest.apply([wall.id]);
    const alive = (i: number): boolean => dest.isAlive(b.first + i);
    const edges = brokenEdges(b.poly!.rule, alive, b.poly!.cell, b.plan.storeys.floorHeight);
    const far = (c: Chunk): number => Math.hypot(c.x - wall.x, c.y - wall.y, c.z - wall.z);
    const shown = chunks.filter((c, i) => edges[i]);
    expect(shown.length).toBeGreaterThan(2);
    expect(shown.length).toBeLessThan(chunks.length / 3);
    // The pieces touching the hole are among them, the fallen one isn't, and nothing across the building is.
    for (const c of chunks) {
      const i = c.id - b.first;
      if (c.id === wall.id) expect(edges[i]).toBe(0);
      else if (far(c) < 2) expect(edges[i], `${c.kind} ${far(c).toFixed(2)} m from the hole`).toBe(1);
      else if (far(c) > 12) expect(edges[i]).toBe(0);
    }
    // Face by face: a standing piece shows a broken edge only where the piece it lay against is the one that fell.
    // The wall beside the hole shows the end that faced it and keeps its other end, its top and its foot hidden.
    const mesh = meshOf(dest, b);
    const out = new Uint32Array(mesh.index.length);
    const drawn = new Set<number>();
    const n = polyVisible(mesh, alive, edges, out).count;
    for (let k = 0; k < n; k += 3) drawn.add(out[k]! * 4294967296 + out[k + 1]! * 65536 + out[k + 2]!);
    const shownFace = (f: number): boolean => drawn.has(mesh.index[mesh.faces[f]!]! * 4294967296 + mesh.index[mesh.faces[f]! + 1]! * 65536 + mesh.index[mesh.faces[f]! + 2]!);
    const gone = wall.id - b.first;
    let [uncovered, hidden, loose] = [0, 0, 0];
    for (let i = 0; i < b.count; i++) {
      if (i === gone) continue;
      for (let f = mesh.faceRuns[i]! * FACE; f < mesh.faceRuns[i + 1]! * FACE; f += FACE) {
        const against = [...mesh.faces.subarray(f + 2, f + FACE)];
        if (against[0] === FACE_LOOSE) {
          loose++;
          expect(shownFace(f)).toBe(edges[i] === 1);
        } else if (against.includes(gone)) {
          uncovered++;
          expect(shownFace(f)).toBe(true);
        } else {
          hidden++;
          expect(shownFace(f)).toBe(false);
        }
      }
    }
    // The walls either side of it, the one over it and the floor it stood on (or thereabouts), of some hundreds.
    expect(uncovered).toBeGreaterThanOrEqual(3);
    expect(uncovered).toBeLessThan(12);
    expect(hidden).toBeGreaterThan(300);
    // Few faces lie against nothing (a panel's free end).
    expect(loose).toBeLessThan(hidden / 5);
    // Nothing down: no edges at all.
    const whole = fresh();
    const w = cut(whole, TURNED);
    expect(brokenEdges(w.poly!.rule, () => true, w.poly!.cell, w.plan.storeys.floorHeight).some((v) => v)).toBe(false);
  });

  it.each([[TURNED], [TOWER]])('%s: nothing inside it lies in, or in front of, the plane of an outside face', (id) => {
    // What went wrong in the first screenshots: a plaster face ending in the next wall's outer face at a corner, a
    // ceiling running 4 mm out through the wall, a broken edge's rim in the wall's plane. Each showed through the
    // outside as a dotted line. Both buildings are convex boxes, so every inside vertex must be behind every outside
    // plane, by a few millimetres at least.
    const dest = fresh();
    const b = cut(dest, id);
    const mesh = meshOf(dest, b);
    // (Each outside triangle's own plane, tested against what lies within a few metres of it: the mesh is in float32
    // at world coordinates, so a plane carried across the whole building is millimetres out.)
    const planes: { n: THREE.Vector3; d: number; mid: THREE.Vector3 }[] = [];
    const isOutside = new Set<number>();
    for (const start of mesh.outside) {
      isOutside.add(start);
      const t = tri(mesh.position, mesh.color, mesh.index, start);
      if (area(t) < 0.5) continue;
      planes.push({ n: t.n, d: t.n.dot(t.p[0]!), mid: new THREE.Vector3().add(t.p[0]!).add(t.p[1]!).add(t.p[2]!).divideScalar(3) });
    }
    expect(planes.length).toBeGreaterThan(mesh.outside.length * 0.8);
    let [checked, bad, nearest] = [0, 0, -Infinity];
    const v = new THREE.Vector3();
    const chunks = dest.chunksOf(b);
    /** Which piece a triangle is of: the floor on the ground, or a chunk's kind and whether it is a broken edge. */
    const what = (i: number): string => {
      if (i >= mesh.shell && i < mesh.shell + mesh.pad) return 'ground floor';
      for (let c = 0; c < b.count; c++) {
        for (const r of [c * RUN, c * RUN + 3]) if (i >= mesh.runs[r]! && i < mesh.runs[r + 2]!) return `${chunks[c]!.kind}${i >= mesh.runs[r + 1]! ? ' edge' : ''}`;
      }
      return '?';
    };
    const kinds = new Map<string, number>();
    for (let i = 0; i < mesh.index.length; i += 3) {
      if (isOutside.has(i)) continue;
      for (let k = 0; k < 3; k++) {
        v.fromArray(mesh.position, mesh.index[i + k]! * 3);
        checked++;
        for (const q of planes) {
          if (q.mid.distanceToSquared(v) > 9) continue;
          const off = q.n.dot(v) - q.d;
          nearest = Math.max(nearest, off);
          if (off > -0.003) {
            bad++;
            kinds.set(what(i), Math.max(kinds.get(what(i)) ?? -Infinity, off));
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(mesh.outside.length * 3);
    expect(bad, `${bad} inside corners within 3 mm of an outside plane or past it (the nearest ${nearest.toFixed(4)} m): ${[...kinds].map(([k, o]) => `${k} ${o.toFixed(4)}`).join(', ')}`).toBe(0);
  });

  it('keeps a wall\'s inner face inside the outline at a corner sharper than a right angle', () => {
    const dest = fresh();
    const b = cut(dest, DIAGONAL);
    const mesh = meshOf(dest, b);
    // Every vertex of every face that always draws is within the building's footprint (a hair of slack for the
    // straightening), below its roof: nothing pokes out through a wall.
    const seen = new Set<number>();
    for (let i = 0; i < b.count; i++) for (const r of [i * RUN, i * RUN + 3]) for (let k = mesh.runs[r]!; k < mesh.runs[r + 1]!; k++) seen.add(mesh.index[k]!);
    let out = 0;
    for (const v of seen) if (source.distance(b.poly!.b, mesh.position[v * 3]!, mesh.position[v * 3 + 2]!) > SLACK) out++;
    expect(out).toBe(0);
  });
});

describe('the tile massing and a cut building (F6 #1574)', () => {
  it('leaves a cut building out of its tile and takes it back, without rebuilding the tile', () => {
    const view = new MiamiBlockoutView(d, materials(), null);
    view.buildAll();
    const b = at(TURNED);
    const neighbour = at(ELL);
    const whole = view.massingTriangles(b);
    expect(whole).toBeGreaterThanOrEqual(10);
    const tiles = view.counts.tiles;
    const meshes = [...view.group.children];
    const key = [...view.massingTiles.entries()].find(([, list]) => list.includes(b))![0];
    const mesh = meshes.find((m) => m.name === 'miami-massing' && m.userData.tile === key) as THREE.Mesh;
    const geometry = mesh.geometry;
    const version = geometry.index!.version;
    view.setCut(b, true);
    expect(view.isCut(b)).toBe(true);
    expect(view.massingTriangles(b)).toBe(0);
    // The same mesh, geometry and index buffer (uploaded again, not rebuilt), the neighbours untouched.
    expect(mesh.geometry).toBe(geometry);
    expect(geometry.index!.version).toBeGreaterThan(version);
    expect(view.counts.tiles).toBe(tiles);
    expect(view.massingTriangles(neighbour)).toBeGreaterThan(0);
    view.setCut(b, false);
    expect(view.massingTriangles(b)).toBe(whole);
    expect(view.cutCount).toBe(0);
    view.dispose();
  });

  it('builds a tile that comes into range without the buildings cut while it was out', () => {
    const view = new MiamiBlockoutView(d, materials(), null);
    const b = at(TOWER);
    const xz = [d.xz[d.ringStart[d.prismRing[d.buildingPrism[b]!]!]! * 2]!, d.xz[d.ringStart[d.prismRing[d.buildingPrism[b]!]!]! * 2 + 1]!] as const;
    // Cut before its tile was ever built, then its tile built: it isn't drawn in it.
    view.setCut(b, true);
    const near = (x: number, z: number): void => {
      view.update(x, z, Infinity, 400);
      while (view.pending) view.update(x, z, Infinity, 400);
    };
    near(xz[0], xz[1]);
    expect(view.massingTriangles(b)).toBe(0);
    // The camera goes 6 km off (the tile freed) and comes back: still out. Rebuilt: back in.
    near(xz[0] + 6000, xz[1]);
    near(xz[0], xz[1]);
    expect(view.massingTriangles(b)).toBe(0);
    view.setCut(b, false);
    expect(view.massingTriangles(b)).toBeGreaterThanOrEqual(10);
    view.dispose();
  });
});

describe("the cut buildings' view (F6 #1574)", () => {
  const make = () => {
    const dest = fresh();
    const blockout = new MiamiBlockoutView(d, materials(), null);
    blockout.buildAll();
    const view = new MiamiPolyView(d, material(), dest, blockout, null);
    return { dest, blockout, view };
  };

  it('builds a mesh over frames, swaps it for the massing in one step, hides fallen chunks and frees everything at the rebuild', () => {
    const { dest, blockout, view } = make();
    const b = cut(dest, TOWER);
    const whole = blockout.massingTriangles(b.poly!.b);
    view.wake(b);
    // Queued: the massing still draws it.
    expect(view.counts).toMatchObject({ meshes: 0, pending: 1 });
    expect(blockout.massingTriangles(b.poly!.b)).toBe(whole);
    // A frame's budget at a time: several steps for a tower of 621 chunks, the massing whole until the last.
    let steps = 0;
    const { ox, oz } = b.poly!.frame;
    while (view.counts.pending) {
      expect(blockout.massingTriangles(b.poly!.b)).toBe(whole);
      view.update(0, ox, oz);
      steps++;
    }
    expect(steps).toBeGreaterThan(3);
    expect(view.counts.meshes).toBe(1);
    expect(blockout.massingTriangles(b.poly!.b)).toBe(0);
    const mesh = view.meshOf(b.poly!.b)!;
    expect(mesh.parent).toBe(view.group);
    expect(Object.keys(mesh.geometry.attributes).length).toBeLessThanOrEqual(8);
    expect(mesh.castShadow).toBe(true);
    const standing = mesh.geometry.drawRange.count;
    // A wall piece falls: fewer triangles of the walls, more of the broken edges round the hole.
    const wall = dest.chunksOf(b).find((c) => c.kind === 'wall' && c.storey === 2)!;
    dest.apply([wall.id]);
    view.refresh();
    const holed = mesh.geometry.drawRange.count;
    expect(holed).not.toBe(standing);
    expect(view.list()[0]).toMatchObject({ id: TOWER, falling: false });
    // The rebuild (the simulation frees it): the mesh and its geometry go and the massing is back.
    let disposed = 0;
    mesh.geometry.addEventListener('dispose', () => disposed++);
    view.free(b);
    expect(disposed).toBe(1);
    expect(view.counts).toMatchObject({ meshes: 0, pending: 0, triangles: 0 });
    expect(view.group.children.length).toBe(0);
    expect(blockout.massingTriangles(b.poly!.b)).toBe(whole);
    view.dispose();
    blockout.dispose();
  });

  it('draws a failed storey\'s block and a topple\'s from the mesh\'s own buffers, and ends them', () => {
    const { dest, blockout, view } = make();
    const b = cut(dest, TOWER);
    view.wake(b);
    // (Not built yet: a fall builds it at once rather than lose the block.)
    const upper = new Set(dest.chunksOf(b).filter((c) => c.storey >= 4).map((c) => c.id));
    dest.apply([...upper]);
    expect(view.fall(b.index + 1, upper, 7)).toBe(false);
    expect(view.fall(b.index, upper, 7)).toBe(true);
    expect(view.counts).toMatchObject({ meshes: 1, pending: 0, falling: 1 });
    view.refresh();
    const mesh = view.meshOf(b.poly!.b)!;
    const pivot = view.group.children.find((c) => c !== mesh)!;
    const block = pivot.children[0]!.children[0] as THREE.Mesh;
    // The same vertex buffers under an index of its own: nothing copied or uploaded but the index.
    for (const name of ['position', 'normal', 'color']) expect(block.geometry.getAttribute(name)).toBe(mesh.geometry.getAttribute(name));
    expect(block.geometry.index).not.toBe(mesh.geometry.index);
    expect(block.material).toBe(mesh.material);
    expect(block.geometry.drawRange.count).toBeGreaterThan(0);
    // Standing and falling together are every standing face once: the block took what the mesh left out.
    expect(mesh.geometry.drawRange.count).toBeLessThan(mesh.geometry.index!.count);
    // It drops under gravity and is gone once it is in the ground.
    view.step(0.5);
    expect(pivot.position.y).toBeLessThan(0);
    for (let i = 0; i < 40; i++) view.step(0.25);
    expect(view.counts.falling).toBe(0);
    expect(pivot.visible).toBe(false);
    // A topple: about the hinge the debris view gives, round the level axis at right angles to the fall.
    let angle = 0.4;
    let done = false;
    expect(view.fall(b.index, upper, 7, { x: 10, y: 3, z: -4, dir: 0, ax: 0.8, az: -0.6, angle: () => angle, done: () => done })).toBe(true);
    view.step(0.1);
    expect(pivot.position.toArray()).toEqual([10, 3, -4]);
    const top = new THREE.Vector3(0, 10, 0).applyQuaternion(pivot.quaternion);
    // Its top goes the way it falls, (0.8, -0.6), and down.
    expect(top.x).toBeCloseTo(10 * Math.sin(0.4) * 0.8, 5);
    expect(top.z).toBeCloseTo(10 * Math.sin(0.4) * -0.6, 5);
    expect(top.y).toBeCloseTo(10 * Math.cos(0.4), 5);
    angle = 1.2;
    done = true;
    view.step(0.1);
    expect(view.counts.falling).toBe(0);
    // Freed with its building: both geometries.
    let disposed = 0;
    mesh.geometry.addEventListener('dispose', () => disposed++);
    block.geometry.addEventListener('dispose', () => disposed++);
    view.dispose();
    expect(disposed).toBe(2);
    expect(blockout.cutCount).toBe(0);
    blockout.dispose();
  });

  it('paints the floor on the ground for shade while a floor or roof stands over it, and for the sun once none does', () => {
    const { dest, blockout, view } = make();
    const b = cut(dest, TURNED);
    view.wake(b);
    view.buildAll();
    const mesh = view.meshOf(b.poly!.b)!;
    const colour = mesh.geometry.getAttribute('color');
    const first = (): number[] => [colour.getX(0), colour.getY(0), colour.getZ(0)];
    const [shade, sun] = [padColour(false), padColour(true)];
    // In shade the sky's blue light is countered by a floor's warm tint (barely tinted, it rendered blue like water).
    expect(shade[2] / shade[0]).toBeLessThan(0.4);
    expect(sun[2] / sun[0]).toBeGreaterThan(0.6);
    first().forEach((v, k) => expect(v).toBeCloseTo(shade[k]!, 5));
    // A wall down: still under its floors.
    dest.apply([dest.chunksOf(b).find((c) => c.kind === 'wall')!.id]);
    view.refresh();
    first().forEach((v, k) => expect(v).toBeCloseTo(shade[k]!, 5));
    // Every floor and roof down: the slab lies in the sun.
    const over = dest.chunksOf(b).filter((c) => c.kind === 'slab' || c.kind === 'roof');
    expect(over.length).toBeGreaterThan(0);
    dest.apply(over.map((c) => c.id));
    view.refresh();
    first().forEach((v, k) => expect(v).toBeCloseTo(sun[k]!, 5));
    view.dispose();
    blockout.dispose();
  });

  it('draws only the shell of a cut building far off, without its shadow, with a band of hysteresis', () => {
    const { dest, blockout, view } = make();
    const b = cut(dest, TOWER);
    view.wake(b);
    view.buildAll();
    const mesh = view.meshOf(b.poly!.b)!;
    const s = mesh.geometry.boundingSphere!;
    /** The camera `d` m out from the bounding sphere's surface, level with its middle. */
    const at = (d: number): void => view.update(0, s.center.x + s.radius + d, s.center.z, s.center.y);
    at(10);
    const whole = mesh.geometry.drawRange.count;
    expect(whole).toBe(mesh.geometry.index!.count > 0 ? whole : 0);
    expect(mesh.castShadow).toBe(true);
    expect(view.counts.far).toBe(0);
    // Past SHELL_FROM: the shell, a prefix of the same live index, and no shadow.
    at(SHELL_FROM + 5);
    const shell = mesh.geometry.drawRange.count;
    expect(mesh.geometry.drawRange.start).toBe(0);
    expect(shell).toBeGreaterThan(0);
    expect(shell).toBeLessThan(whole * 0.75);
    expect(mesh.castShadow).toBe(false);
    expect(view.list()[0]).toMatchObject({ far: true, triangles: shell / 3 });
    // Back inside it but within the band: still the shell. Inside the band: whole again.
    at(SHELL_FROM - SHELL_BAND / 2);
    expect(mesh.geometry.drawRange.count).toBe(shell);
    at(SHELL_FROM - SHELL_BAND - 5);
    expect(mesh.geometry.drawRange.count).toBe(whole);
    expect(mesh.castShadow).toBe(true);
    // Far off, a piece falls: the shell it draws is written again (still a prefix, and less the piece's outer face).
    at(SHELL_FROM + 50);
    const wall = dest.chunksOf(b).find((c) => c.kind === 'wall' && c.storey === 3)!;
    dest.apply([wall.id]);
    view.refresh();
    expect(mesh.geometry.drawRange.count).not.toBe(shell);
    expect(mesh.castShadow).toBe(false);
    at(0);
    expect(mesh.geometry.drawRange.count).toBeGreaterThan(whole * 0.9);
    view.dispose();
    blockout.dispose();
  });

  it('builds a joiner\'s many cut buildings nearest first, within its budget a frame', () => {
    const { dest, blockout, view } = make();
    const ids = [TURNED, ELL, YARD, DIAGONAL, TOWER];
    const buildings = ids.map((id) => cut(dest, id));
    for (const b of buildings) view.wake(b);
    expect(view.counts.pending).toBe(ids.length);
    // From beside the tower: its mesh first.
    const f = buildings[4]!.poly!.frame;
    while (view.counts.meshes === 0) view.update(0, f.ox, f.oz);
    expect(view.list().map((e) => e.id)).toEqual([TOWER]);
    view.buildAll();
    expect(view.counts).toMatchObject({ meshes: ids.length, pending: 0 });
    expect(blockout.cutCount).toBe(ids.length);
    // No step of a build is long: it stops after every slice of chunks (counted, not timed: a clock is no judge on a
    // loaded test box), and the view kept each step's time for the readout.
    const tower = buildings[4]!;
    const chunks = dest.chunksOf(tower);
    const job = polyMeshBuild(d, tower, chunks, miamiBaseY(d, tower.poly!.b, null));
    let stops = 0;
    while (!job.next().done) stops++;
    expect(chunks.length).toBeGreaterThan(SLICE * 20);
    expect(stops).toBeGreaterThanOrEqual(Math.floor((chunks.length - 1) / SLICE));
    expect(view.timing.step).toBeGreaterThan(0);
    expect(view.timing.built).toBe(ids.length);
    view.dispose();
    expect(blockout.cutCount).toBe(0);
    blockout.dispose();
  });
});
