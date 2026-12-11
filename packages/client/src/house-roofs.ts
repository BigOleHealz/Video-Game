import * as THREE from 'three/webgpu';
import { clamp, color, dot, pow, texture, uv, vec3 } from 'three/tsl';
import type { Footprint } from '@game/shared';
import type { AssetLibrary } from './assets';

/**
 * Hipped barrel-tile roofs on the houses (layout kind 'house'): a Florida house's terracotta roof instead of a flat roof
 * behind a parapet. Each roof sits on the parapet's top with its eaves `EAVE` out past the walls, rising at `PITCH` to
 * a ridge along the house's longer side; under the eaves a white soffit, round them a white fascia. One mesh of tiles
 * and one of trim for every house.
 *
 * The roofs are dressing on the kit's flat roof (no collision of their own, like a soffit). A house's roof comes off
 * while the house is damaged (`setHeld`), showing the kit's flat roof and walls the destruction drew, and goes back on
 * with its rebuild. The barrel-tile set (Palazzo Mare's roofs wear it) downloads only once the camera comes within
 * `WAKE` metres of a house; until then the tiles are plain terracotta.
 */

/** Roof pitch (rad): a Florida hip roof's 5-in-12. */
export const PITCH = Math.atan(5 / 12);
/** How far the eaves reach past the walls (m). */
export const EAVE = 0.55;
/** The fascia's depth (m). */
const FASCIA = 0.22;
/** How near the camera comes before the tile textures download (m). */
const WAKE = 160;
const TERRACOTTA = 0xb4633b;
/** The barrel-tile colour map's mean linear luminance (measured from assets/materials/barrel-tile/color.jpg). */
const MAP_MEAN = 0.0266;

interface Built {
  tiles: number[];
  tileUv: number[];
  trim: number[];
}

/** One house's hip roof, in world space, appended to `out`. Exported for tests. */
export function hipRoof(b: Footprint, out: Built = { tiles: [], tileUv: [], trim: [] }): Built {
  const x0 = b.x - b.w / 2 - EAVE;
  const x1 = b.x + b.w / 2 + EAVE;
  const z0 = b.z - b.d / 2 - EAVE;
  const z1 = b.z + b.d / 2 + EAVE;
  const y = b.h;
  const alongX = x1 - x0 >= z1 - z0;
  const half = (alongX ? z1 - z0 : x1 - x0) / 2;
  const rise = Math.tan(PITCH) * half;
  const top = y + rise;
  // The ridge, inset by `half` from both ends (the hips run up at the same pitch).
  const r0: [number, number] = alongX ? [x0 + half, b.z] : [b.x, z0 + half];
  const r1: [number, number] = alongX ? [x1 - half, b.z] : [b.x, z1 - half];
  const slope = half / Math.cos(PITCH);
  // A sloped face: its eave corners (a, b, counter-clockwise seen from outside, above) and its ridge points.
  const face = (a: [number, number], c: [number, number], ridge: [number, number][]) => {
    // A square house's ridge is a point: its trapezoids close to triangles.
    const apex = ridge.filter((p, i) => i === 0 || Math.hypot(p[0] - ridge[0]![0], p[1] - ridge[0]![1]) > 1e-6);
    const pts: [number, number, number][] = [[a[0], y, a[1]], [c[0], y, c[1]], ...apex.map(([x, z]) => [x, top, z] as [number, number, number])];
    // UVs in metres: u along the eave, v up the slope (the tiles' courses run along the eave, their barrels up it).
    const ex = c[0] - a[0];
    const ez = c[1] - a[1];
    const len = Math.hypot(ex, ez);
    const ux = ex / len;
    const uz = ez / len;
    // Inward from the eave, level.
    const nx = -uz;
    const nz = ux;
    const uv = pts.map(([px, , pz]) => [(px - a[0]) * ux + (pz - a[1]) * uz, (((px - a[0]) * nx + (pz - a[1]) * nz) / half) * slope]);
    for (let i = 1; i < pts.length - 1; i++) {
      for (const k of [0, i, i + 1]) {
        out.tiles.push(...pts[k]!);
        out.tileUv.push(...uv[k]!);
      }
    }
  };
  // Seen from above, counter-clockwise round the eave: south (z1) west to east, east north, north east to west, west south.
  const sw: [number, number] = [x0, z1];
  const se: [number, number] = [x1, z1];
  const ne: [number, number] = [x1, z0];
  const nw: [number, number] = [x0, z0];
  if (alongX) {
    // Ridge east-west: r0 west, r1 east.
    const [rw, re] = [r0, r1];
    face(sw, se, [re, rw]);
    face(se, ne, [re]);
    face(ne, nw, [rw, re]);
    face(nw, sw, [rw]);
  } else {
    // Ridge north-south: r0 north, r1 south.
    face(sw, se, [r1]);
    face(se, ne, [r0, r1]);
    face(ne, nw, [r0]);
    face(nw, sw, [r1, r0]);
  }
  // Soffit (facing down) round the walls, and the fascia (facing out) under the eave's edge.
  const quad = (p: [number, number, number][]) => out.trim.push(...p[0]!, ...p[1]!, ...p[2]!, ...p[0]!, ...p[2]!, ...p[3]!);
  const wx0 = b.x - b.w / 2;
  const wx1 = b.x + b.w / 2;
  const wz0 = b.z - b.d / 2;
  const wz1 = b.z + b.d / 2;
  const ys = y - 0.01;
  // Soffit strips, counter-clockwise seen from below.
  quad([[x0, ys, z1], [wx0, ys, wz1], [wx1, ys, wz1], [x1, ys, z1]]);
  quad([[x1, ys, z1], [wx1, ys, wz1], [wx1, ys, wz0], [x1, ys, z0]]);
  quad([[x1, ys, z0], [wx1, ys, wz0], [wx0, ys, wz0], [x0, ys, z0]]);
  quad([[x0, ys, z0], [wx0, ys, wz0], [wx0, ys, wz1], [x0, ys, z1]]);
  const yf = y + 0.04;
  const yb = y - FASCIA;
  quad([[x0, yb, z1], [x1, yb, z1], [x1, yf, z1], [x0, yf, z1]]);
  quad([[x1, yb, z1], [x1, yb, z0], [x1, yf, z0], [x1, yf, z1]]);
  quad([[x1, yb, z0], [x0, yb, z0], [x0, yf, z0], [x1, yf, z0]]);
  quad([[x0, yb, z0], [x0, yb, z1], [x0, yf, z1], [x0, yf, z0]]);
  return out;
}

/** An index over every vertex in order (a triangle list), for dropping a house's run of triangles out of the draw. */
function withIndex(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const count = g.getAttribute('position').count;
  const index = new Uint32Array(count);
  for (let i = 0; i < count; i++) index[i] = i;
  g.setIndex(new THREE.BufferAttribute(index, 1));
  return g;
}

function geometry(position: number[], uv?: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  else g.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((position.length / 3) * 2), 2));
  g.computeVertexNormals();
  return g;
}

/**
 * Every house's hip roof, all in one mesh of tiles and one of trim (two draws, not two per house). A damaged house's roof
 * drops out of the index until the house stands again.
 */
export class HouseRoofs {
  readonly group = new THREE.Group();
  /** Each house's triangles (start and count in the indices) in the tile and trim meshes. */
  private readonly spans = new Map<string, { tiles: [number, number]; trim: [number, number] }>();
  private readonly down = new Set<string>();
  private readonly tiles: THREE.Mesh;
  private readonly trim: THREE.Mesh;
  private readonly tileMaterial = new THREE.MeshStandardNodeMaterial({ color: TERRACOTTA, roughness: 0.78 });
  private readonly trimMaterial = new THREE.MeshStandardNodeMaterial({ color: 0xf2efe8, roughness: 0.85 });
  private readonly textures: THREE.Texture[] = [];
  private woken = false;
  private disposed = false;

  constructor(private readonly houses: readonly Footprint[], private readonly assets: AssetLibrary | null, shadows: boolean) {
    this.group.name = 'house-roofs';
    this.tileMaterial.name = 'house-roof-tiles';
    this.trimMaterial.name = 'house-roof-trim';
    const tiles: number[] = [];
    const tileUv: number[] = [];
    const trim: number[] = [];
    for (const h of houses) {
      const built = hipRoof(h);
      // Unindexed triangle lists: a house's triangles are its run of vertices.
      this.spans.set(h.id, { tiles: [tiles.length / 3, built.tiles.length / 3], trim: [trim.length / 3, built.trim.length / 3] });
      tiles.push(...built.tiles);
      tileUv.push(...built.tileUv);
      trim.push(...built.trim);
    }
    this.tiles = new THREE.Mesh(withIndex(geometry(tiles, tileUv)), this.tileMaterial);
    this.trim = new THREE.Mesh(withIndex(geometry(trim)), this.trimMaterial);
    this.tiles.name = 'house-roof-tiles';
    this.trim.name = 'house-roof-trim';
    for (const m of [this.tiles, this.trim]) {
      m.castShadow = shadows;
      m.receiveShadow = true;
      this.group.add(m);
    }
  }

  /** Whether house `id`'s roof is on (off while the house is damaged). */
  setHeld(id: string, held: boolean): void {
    if (!this.spans.has(id) || held === !this.down.has(id)) return;
    if (held) this.down.delete(id);
    else this.down.add(id);
    this.reindex(this.tiles, 'tiles');
    this.reindex(this.trim, 'trim');
  }

  /** Whether house `id`'s roof is drawn. */
  held(id: string): boolean {
    return this.spans.has(id) && !this.down.has(id);
  }

  /** Writes the index again with only the standing houses' vertices. */
  private reindex(mesh: THREE.Mesh, part: 'tiles' | 'trim'): void {
    const index = mesh.geometry.getIndex()!;
    const out = index.array as Uint32Array;
    let n = 0;
    for (const [id, span] of this.spans) {
      if (this.down.has(id)) continue;
      const [start, count] = span[part];
      for (let v = start; v < start + count; v++) out[n++] = v;
    }
    mesh.geometry.setDrawRange(0, n);
    mesh.visible = n > 0;
    index.needsUpdate = true;
  }

  /** Each frame: the tile textures download once the camera nears a house. */
  update(camera: THREE.Vector3): void {
    if (this.woken || !this.assets) return;
    if (!this.houses.some((h) => Math.hypot(h.x - camera.x, h.z - camera.z) < WAKE)) return;
    this.woken = true;
    void this.wake(this.assets);
  }

  private async wake(assets: AssetLibrary): Promise<void> {
    const set = assets.material('barrel-tile');
    if (!set) return;
    const maps = assets.setMaps(set, 512);
    const load = async (file: string | undefined, srgb: boolean): Promise<THREE.Texture | null> => {
      if (!file) return null;
      const t = await assets.setTexture(file, { srgb, tile: set.tile, anisotropy: 8 });
      if (this.disposed) assets.releaseTexture(t);
      else this.textures.push(t);
      return t;
    };
    // The set's colour map is a dark, mossy, heavily shaded clay (mean luminance `MAP_MEAN`): it gives only the tiles'
    // light and shade, compressed, over the roofs' own terracotta.
    const [map, normalMap, orm] = await Promise.all([load(maps.color, true), load(maps.normal, false), load(maps.orm, false)]);
    if (this.disposed) return;
    const m = this.tileMaterial;
    if (map) {
      // The map's repeat is the set's tile size (UVs are metres); a texture node reads raw UVs, so scale them here.
      const lum = dot(texture(map, uv().div(set.tile ?? 1)).rgb, vec3(0.2126, 0.7152, 0.0722));
      m.colorNode = color(TERRACOTTA).mul(clamp(pow(lum.div(MAP_MEAN), 0.45), 0.35, 1.45));
    }
    m.normalMap = normalMap;
    m.roughnessMap = orm;
    m.aoMap = orm;
    m.normalScale.set(1.4, 1.4);
    m.needsUpdate = true;
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    this.tiles.geometry.dispose();
    this.trim.geometry.dispose();
    this.tileMaterial.dispose();
    this.trimMaterial.dispose();
    for (const t of this.textures) this.assets?.releaseTexture(t);
  }
}
