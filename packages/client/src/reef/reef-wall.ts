import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { attribute, float, mix, mx_noise_float, normalMap, normalWorld, positionLocal, positionWorld, select, smoothstep, texture, normalView, uniform, uv, vec2, vec3 } from 'three/tsl';
import { archRockAt, CAVE_OPENINGS, CoralKind, createRng, deepSeabedY, FLOOR_DEPTH, LEDGE, nearArches, outsideShelf, type OutcropGrowth, strataAt, WALL_PERIMETER, WALL_SHAPED_TO, wallPoint, wallProfile, wallShape, type WallShape, WATER_LEVEL } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { causticLight, throughWater } from './water-light';

/** Metres of wall (along the plateau's edge) in one near chunk. */
export const CHUNK = 24;
const CHUNKS = Math.ceil(WALL_PERIMETER / CHUNK);
/** Near chunks within this far (m, from the camera to the chunk's middle at the wall) are drawn in full detail. */
const NEAR_RANGE = 46;
/** The rock texture is fetched once the camera comes within this far (m) inside the plateau's edge (or anywhere past it). */
const LOAD_INSIDE = 120;
/** The camera moves this far (m) before the near chunks are picked again. */
const REPICK = 3;

/** How the wall is drawn on a tier: near chunks at once and their spacing (m) along the wall and down it. */
export interface WallQuality {
  near: number;
  along: number;
  down: number;
  /** The whole ring's spacing (m) along the wall and down it. */
  ringAlong: number;
  ringDown: number;
}
export function wallQuality(tier: 'low' | 'medium' | 'high'): WallQuality {
  if (tier === 'low') return { near: 3, along: 1, down: 0.5, ringAlong: 6, ringDown: 3 };
  if (tier === 'medium') return { near: 4, along: 0.6, down: 0.32, ringAlong: 4, ringDown: 2 };
  return { near: 4, along: 0.5, down: 0.28, ringAlong: 4, ringDown: 2 };
}

/** The rows (m out from the plateau's edge) of a wall mesh: coarse on the flat floor at the top and the bottom, `down` apart where the strata are. */
export function wallRows(down: number): number[] {
  const rows = [0, 2, 4, 6];
  for (let o = 8; o < 50; o += down) rows.push(o);
  rows.push(50, 52, 55, 59, WALL_SHAPED_TO);
  return rows;
}

/** A drawn point of the wall (see wallVertex). */
export interface WallVertex {
  x: number;
  y: number;
  z: number;
  /** The same point before the rock's knobs and hollows. */
  sx: number;
  sy: number;
  sz: number;
  shade: number;
  band: number;
}
const vertex = (): WallVertex => ({ x: 0, y: 0, z: 0, sx: 0, sy: 0, sz: 0, shade: 0, band: 0 });

/** How far (m) the lip of each ledge juts out over the cliff below it, at full strength. */
const LIP = 0.5;

/**
 * A point of the drawn wall at wall distance `s`, `o` metres out: on the seabed (deepSeabedY), except that the lip of
 * each ledge is pushed out over the cliff below it (a swimmer's physics doesn't know about the overhang, which is
 * small). Also how shaded it is (0 open .. 1 in a crevice) and its stratum's index, for the colour.
 */
export function wallVertex(s: number, o: number, shape: WallShape, out: WallVertex): void {
  const p = wallPoint(s, o);
  const d = wallProfile(shape, o);
  const { f, strength } = strataAt(d, shape);
  // The lip: just over the cliff's top edge.
  const lip = strength * smoothstep01((f - LEDGE + 0.02) / 0.06) * (1 - smoothstep01((f - LEDGE - 0.08) / 0.1));
  const q = wallPoint(s, o + lip * LIP);
  const y = deepSeabedY(p.x, p.z) + lip * 0.15;
  // Rough rock, not a clean terrace: knobs and hollows a few tens of centimetres deep, strongest on the wall and
  // gone on the flat floor at its top and foot (where it meets the plateau's bed and the deep bed).
  const rough = ROUGH * Math.min(1, Math.max(0, (o - 5) / 6)) * Math.min(1, Math.max(0, (WALL_SHAPED_TO - 4 - o) / 8));
  out.x = q.x + rough * valueNoise(q.x * 0.45, y * 0.45, q.z * 0.45, 1) + rough * 0.45 * valueNoise(q.x * 1.2, y * 1.2, q.z * 1.2, 4);
  out.y = y + rough * valueNoise(q.x * 0.45, y * 0.45, q.z * 0.45, 2) + rough * 0.45 * valueNoise(q.x * 1.2, y * 1.2, q.z * 1.2, 5);
  out.z = q.z + rough * valueNoise(q.x * 0.45, y * 0.45, q.z * 0.45, 3) + rough * 0.45 * valueNoise(q.x * 1.2, y * 1.2, q.z * 1.2, 6);
  // Shade under the lip (the top of the cliff), at the cliff's foot where it meets the ledge below, and down gullies.
  const underLip = smoothstep01((f - LEDGE - 0.04) / 0.08) * (1 - smoothstep01((f - 0.8) / 0.12));
  const foot = smoothstep01((f - 0.86) / 0.1) + (1 - smoothstep01(f / 0.12)) * 0.6;
  out.shade = Math.min(1, strength * (underLip * 0.75 + foot * 0.45) + Math.max(0, shape.shift - 4) * 0.06 * Math.min(1, strength + 0.3));
  out.band = Math.floor(d / shape.band + shape.phase);
  // Where the rock would be without its knobs (texture coordinates follow this, so they don't shear column to column).
  out.sx = q.x;
  out.sy = y;
  out.sz = q.z;
  void p;
}

/** How far (m) the rock's knobs and hollows stand off the seabed swimmers touch, at most. */
const ROUGH = 0.32;

/** Smooth value noise in 3D (-1..1), seeded by `seed`. */
export function valueNoise(x: number, y: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fy = y - iy;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uy = fy * fy * (3 - 2 * fy);
  const uz = fz * fz * (3 - 2 * fz);
  const h = (i: number, j: number, k: number) => {
    let n = Math.imul(ix + i, 374761393) ^ Math.imul(iy + j, 668265263) ^ Math.imul(iz + k, 1274126177) ^ Math.imul(seed, 0x27d4eb2d);
    n = Math.imul(n ^ (n >>> 13), 1103515245);
    return (((n ^ (n >>> 16)) >>> 0) / 4294967296) * 2 - 1;
  };
  const x00 = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * ux;
  const x10 = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * ux;
  const x01 = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * ux;
  const x11 = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * ux;
  const y0 = x00 + (x10 - x00) * uy;
  const y1 = x01 + (x11 - x01) * uy;
  return y0 + (y1 - y0) * uz;
}

function smoothstep01(t: number): number {
  const u = Math.min(1, Math.max(0, t));
  return u * u * (3 - 2 * u);
}

/**
 * A stretch of wall from s0 to s1 as a grid (`along` m between columns, `rows` out from the edge), with normals
 * from the wall's own shape (by finite differences `along`/`down` wide, so chunks agree along their shared edges),
 * a crevice shade and each vertex's stratum. `chunk` tags each vertex with its near chunk (the far ring hides those
 * drawn near).
 */
export function wallGeometry(s0: number, s1: number, along: number, rows: readonly number[], tagChunks = false): THREE.BufferGeometry {
  const cols = Math.max(1, Math.round((s1 - s0) / along));
  const n = (cols + 1) * rows.length;
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  const shade = new Float32Array(n);
  const sand = new Float32Array(n);
  const band = new Float32Array(n);
  const uv = new Float32Array(n * 2);
  const chunk = tagChunks ? new Float32Array(n) : null;
  const v = vertex();
  const a = vertex();
  const b = vertex();
  const du = new THREE.Vector3();
  const dv = new THREE.Vector3();
  const nrm = new THREE.Vector3();
  let k = 0;
  for (let c = 0; c <= cols; c++) {
    const s = s0 + ((s1 - s0) * c) / cols;
    // Texture coordinates in metres: along the wall, and down its face (so a cliff isn't smeared as a ledge is): the
    // distance out plus the drop, which follows the face the way its length would without adding up differently in
    // neighbouring columns (a path length did, and the texture sheared into zigzags at the foot).
    const ds = Math.min(along, 1.5);
    const shape = wallShape(s);
    const before = wallShape(s - ds);
    const after = wallShape(s + ds);
    for (let r = 0; r < rows.length; r++) {
      const o = rows[r]!;
      wallVertex(s, o, shape, v);
      position.set([v.x, v.y, v.z], k * 3);
      uv[k * 2] = s;
      uv[k * 2 + 1] = o + (WATER_LEVEL - FLOOR_DEPTH - v.sy);
      shade[k] = v.shade;
      sand[k] = sandAt(o);
      band[k] = v.band;
      if (chunk) chunk[k] = Math.min(CHUNKS - 1, Math.floor((s0 + s1) / 2 / CHUNK));
      // Normal: across the wall and down it, both through the drawn surface.
      wallVertex(s - ds, o, before, a);
      wallVertex(s + ds, o, after, b);
      du.set(b.x - a.x, b.y - a.y, b.z - a.z);
      const dn = Math.max(0.12, Math.min(1, (rows[Math.min(rows.length - 1, r + 1)]! - rows[Math.max(0, r - 1)]!) / 2));
      wallVertex(s, Math.max(0, o - dn), shape, a);
      wallVertex(s, o + dn, shape, b);
      dv.set(b.x - a.x, b.y - a.y, b.z - a.z);
      nrm.crossVectors(du, dv).normalize();
      if (nrm.y < -1 || Number.isNaN(nrm.x)) nrm.set(0, 1, 0);
      normal.set([nrm.x, nrm.y, nrm.z], k * 3);
      k++;
    }
  }
  const index: number[] = [];
  const R = rows.length;
  for (let c = 0; c < cols; c++) {
    for (let r = 0; r + 1 < R; r++) {
      const i = c * R + r;
      // Columns run clockwise round the plateau (seen from above), rows outward: these wind facing up (and out).
      index.push(i, i + R, i + 1, i + 1, i + R, i + R + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
  g.setAttribute('shade', new THREE.BufferAttribute(shade, 1));
  g.setAttribute('sand', new THREE.BufferAttribute(sand, 1));
  g.setAttribute('band', new THREE.BufferAttribute(band, 1));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  if (chunk) g.setAttribute('chunk', new THREE.BufferAttribute(chunk, 1));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}

/**
 * The reef wall down the plateau's edge (shared deepSeabedY): the whole ring as one coarse mesh, and the stretches
 * near the camera as fine chunks, which the ring collapses out of its own drawing so the two never fight. Limestone
 * banded by stratum, darker under the ledges' lips, at the foot of each cliff and down the gullies, with algae turf,
 * crusting coralline and sponges on what faces up. Drawn wherever the deep bed is.
 */
export class ReefWall {
  readonly group = new THREE.Group();
  private readonly far: THREE.Mesh;
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly farMaterial: THREE.MeshStandardNodeMaterial;
  private readonly near: THREE.Mesh[] = [];
  /** Built chunk geometries by chunk index (a few kept round the camera). */
  private readonly cache = new Map<number, THREE.BufferGeometry>();
  private readonly hidden = uniform(new THREE.Vector4(-1, -1, -1, -1));
  private readonly tile = uniform(3);
  private readonly rows: number[];
  private last = new THREE.Vector2(Infinity, Infinity);
  /** The chunks drawn in detail now (tests, the debug hook). */
  nearChunks: number[] = [];

  /** The reef-rock maps: placeholders until the set loads, swapped in place (no shader rebuild). */
  private readonly maps: WallMaps;
  private readonly placeholders: THREE.Texture[];
  private readonly held: THREE.Texture[] = [];
  private requested = false;
  private disposed = false;

  constructor(
    private readonly assets: AssetLibrary | null = null,
    private readonly quality: WallQuality = wallQuality('medium'),
    /** The seabed's sand (its paint is blended in where the wall meets the beds above and below it). */
    sand: THREE.MeshStandardNodeMaterial | null = null,
  ) {
    this.group.name = 'reef wall';
    this.rows = wallRows(quality.down);
    const flat = (r: number, g: number, b: number, srgb: boolean) => {
      const t = new THREE.DataTexture(new Uint8Array([r, g, b, 255]), 1, 1, THREE.RGBAFormat);
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      if (srgb) t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
      return t;
    };
    this.placeholders = [flat(121, 121, 121, true), flat(128, 128, 255, false), flat(255, 200, 0, false)];
    // UVs are in metres: one repeat of the set covers its tile.
    const tiled = uv().div(this.tile);
    this.maps = {
      color: texture(this.placeholders[0]!, tiled),
      normal: texture(this.placeholders[1]!, tiled),
      ao: texture(this.placeholders[2]!, tiled),
    };
    this.material = wallMaterial(null, this.maps, sand);
    this.farMaterial = wallMaterial(this.hidden, this.maps, sand);
    // The ring, chunk by chunk with its own edge columns, so that collapsing a chunk the near meshes draw leaves no
    // triangle stretched to its neighbour.
    const ringRows = wallRows(quality.ringDown);
    const pieces = Array.from({ length: CHUNKS }, (_, i) => wallGeometry(i * CHUNK, Math.min(WALL_PERIMETER, (i + 1) * CHUNK), quality.ringAlong, ringRows, true));
    this.far = new THREE.Mesh(mergeGeometries(pieces), this.farMaterial);
    for (const g of pieces) g.dispose();
    this.far.name = 'reef wall ring';
    this.far.frustumCulled = false;
    this.group.add(this.far);
    for (let i = 0; i < quality.near; i++) {
      const m = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
      m.name = `reef wall near ${i}`;
      m.visible = false;
      this.near.push(m);
      this.group.add(m);
    }
  }

  /** Picks the near chunks round the camera at (x, z), and fetches the rock texture once the wall is close. */
  update(x: number, z: number): void {
    if (!this.requested && outsideShelf(x, z) > -LOAD_INSIDE) this.load();
    if (Math.hypot(x - this.last.x, z - this.last.y) < REPICK) return;
    this.last.set(x, z);
    const scored: [number, number][] = [];
    for (let i = 0; i < CHUNKS; i++) {
      const mid = wallPoint((i + 0.5) * CHUNK, 24);
      const d = Math.hypot(mid.x - x, mid.z - z);
      if (d < NEAR_RANGE + CHUNK / 2) scored.push([d, i]);
    }
    scored.sort((a, b) => a[0] - b[0]);
    const want = scored.slice(0, this.near.length).map(([, i]) => i);
    this.nearChunks = want;
    const ids = [-1, -1, -1, -1];
    this.near.forEach((m, k) => {
      const i = want[k];
      if (i === undefined) {
        m.visible = false;
        return;
      }
      ids[k] = i;
      m.geometry = this.chunk(i);
      m.visible = true;
    });
    this.hidden.value.set(ids[0]!, ids[1]!, ids[2]!, ids[3]!);
    // Keep a few spare chunks round the camera; drop the rest.
    if (this.cache.size > this.near.length + 4) {
      for (const [i, g] of this.cache) {
        if (want.includes(i)) continue;
        g.dispose();
        this.cache.delete(i);
        if (this.cache.size <= this.near.length + 4) break;
      }
    }
  }

  private chunk(i: number): THREE.BufferGeometry {
    let g = this.cache.get(i);
    if (!g) {
      g = wallGeometry(i * CHUNK, Math.min(WALL_PERIMETER, (i + 1) * CHUNK), this.quality.along, this.rows);
      this.cache.set(i, g);
    } else {
      // Most recently used last, so the trim drops the oldest.
      this.cache.delete(i);
      this.cache.set(i, g);
    }
    return g;
  }

  private load(): void {
    this.requested = true;
    const assets = this.assets;
    const set = assets?.material('reef-rock');
    if (!assets || !set) return;
    this.tile.value = set.tile;
    const files = assets.setMaps(set, this.quality.near < 4 ? 512 : 1024);
    const swap = (file: string | undefined, srgb: boolean, node: THREE.TextureNode) => {
      if (!file) return;
      void assets.setTexture(file, { srgb, tile: 1, anisotropy: this.quality.near < 4 ? 2 : 8 }).then((t) => {
        if (this.disposed) {
          assets.releaseTexture(t);
          return;
        }
        this.held.push(t);
        node.value = t;
      });
    };
    swap(files.color, true, this.maps.color);
    swap(files.normal, false, this.maps.normal);
    swap(files.orm, false, this.maps.ao);
  }

  /** Triangles drawn now (the ring and the near chunks): for tests. */
  triangles(): number {
    let n = (this.far.geometry.index?.count ?? 0) / 3;
    for (const m of this.near) if (m.visible) n += (m.geometry.index?.count ?? 0) / 3;
    return n;
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.held) this.assets?.releaseTexture(t);
    for (const t of this.placeholders) t.dispose();
    this.far.geometry.dispose();
    for (const g of this.cache.values()) g.dispose();
    this.cache.clear();
    this.material.dispose();
    this.farMaterial.dispose();
    this.group.clear();
  }
}

/** The texture maps the wall samples: placeholders (neutral grey, flat) until the reef-rock set arrives. */
interface WallMaps {
  color: THREE.TextureNode;
  normal: THREE.TextureNode;
  ao: THREE.TextureNode;
}

/**
 * Reef limestone. The reef-rock set gives the relief and detail (eroded layers, cracks, crusting), its colour taken
 * mostly as light and dark under the wall's own tones: pale bands of stone a little different stratum to stratum,
 * algae turf on what faces up, rose coralline and orange and yellow sponge in patches on the cliffs, and the crevices
 * (the vertex shade) dark. `hidden` (the far ring's): chunk ids whose vertices collapse to nothing.
 */
/**
 * How much of the wall at `o` m out is painted as the seabed's sand rather than rock: all of it at the lip, where it
 * meets the plateau's bed, and at the foot, where it meets the deep bed, so neither join shows as a line.
 */
export function sandAt(o: number): number {
  return Math.max(1 - smoothstep01((o - 1) / 5), smoothstep01((o - 54) / 9));
}

function wallMaterial(hidden: THREE.UniformNode<'vec4', THREE.Vector4> | null, maps: WallMaps, sand: THREE.MeshStandardNodeMaterial | null): THREE.MeshStandardNodeMaterial {
  const m = reefRockMaterial({
    color: maps.color.rgb,
    ao: maps.ao.r,
    normal: normalMap(maps.normal, vec2(1.4, 1.4)),
    crevice: attribute<'float'>('shade', 'float'),
    band: attribute<'float'>('band', 'float'),
  });
  m.name = 'reef wall';
  if (sand?.colorNode && sand.emissiveNode && m.colorNode && m.emissiveNode && m.normalNode) {
    const t = attribute<'float'>('sand', 'float');
    const v3 = (n: THREE.Node) => n as THREE.Node<'vec3'>;
    m.colorNode = mix(v3(m.colorNode), v3(sand.colorNode), t);
    m.emissiveNode = mix(v3(m.emissiveNode), v3(sand.emissiveNode), t);
    m.normalNode = mix(v3(m.normalNode), normalView, t);
  }
  // Blackwater Caves' mouths: the wall is cut away inside each, where the caves' own mesh (with its rim) takes over.
  let open: THREE.Node<'bool'> | null = null;
  for (const o of CAVE_OPENINGS) {
    const outside = positionWorld.distance(vec3(o.x, o.y, o.z)).greaterThan(o.r);
    open = open ? open.and(outside) : outside;
  }
  if (open) m.maskNode = open;
  if (hidden) {
    const c = attribute<'float'>('chunk', 'float');
    const h = hidden;
    const gone = c.equal(h.x).or(c.equal(h.y)).or(c.equal(h.z)).or(c.equal(h.w));
    m.positionNode = select(gone, vec3(0, -1e4, 0), positionLocal);
  }
  return m;
}

/** What the reef rock is painted from: the rock set's colour and occlusion as sampled, the shading normal, and per-vertex crevice shade (0..1) and stratum index. */
export interface ReefRockInputs {
  color: THREE.Node<'vec3'>;
  ao: THREE.Node<'float'>;
  normal: THREE.Node;
  crevice: THREE.Node<'float'>;
  band: THREE.Node<'float'>;
}

/** The reef-rock paint (see wallMaterial), shared with the Arches. */
export function reefRockMaterial(input: ReefRockInputs): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const p = positionWorld;
  m.normalNode = input.normal;
  const crevice = input.crevice;
  const band = input.band;
  const tex = input.color;
  const lum = tex.dot(vec3(0.3, 0.55, 0.15));
  const ao = input.ao;
  // Stratum to stratum: a cream, a warmer tan, a grey, picked by the band (and drifting along the wall).
  const bandTone = mx_noise_float(vec3(band.mul(1.7), p.x.mul(0.01), p.z.mul(0.01)));
  const cream = vec3(0.42, 0.39, 0.32);
  const tan = vec3(0.42, 0.34, 0.24);
  const grey = vec3(0.3, 0.3, 0.29);
  const stoneBase = mix(mix(cream, tan, smoothstep(-0.1, 0.45, bandTone)), grey, smoothstep(-0.2, -0.55, bandTone));
  // The texture's light and dark (and a little of its own colour: moss greens read as algae) over the stone.
  const detail = lum.div(0.19).clamp(0.35, 1.8);
  const stone = mix(stoneBase.mul(detail), tex.mul(1.6), 0.2).mul(ao.mul(0.6).add(0.4));
  // What faces up: algae turf, olive to brown, broken by the rock showing through.
  const up = smoothstep(0.5, 0.88, normalWorld.y);
  const turfBreak = smoothstep(-0.1, 0.4, mx_noise_float(p.mul(2.3).add(2)));
  const growth = mix(vec3(0.24, 0.27, 0.13), vec3(0.33, 0.26, 0.16), smoothstep(-0.2, 0.3, mx_noise_float(p.mul(0.7).add(11)))).mul(detail.mul(0.5).add(0.55));
  // On the cliffs: small patches of coralline (rose, mauve) and encrusting sponge (orange, yellow).
  const crust = smoothstep(0.3, 0.45, mx_noise_float(p.mul(1.8).add(5.3)));
  const sponge = smoothstep(0.5, 0.6, mx_noise_float(p.mul(2.6).add(31)));
  const crustColor = mix(vec3(0.58, 0.27, 0.24), vec3(0.52, 0.3, 0.2), smoothstep(-0.3, 0.3, mx_noise_float(p.mul(0.3).add(17))));
  const spongeColor = mix(vec3(0.7, 0.33, 0.07), vec3(0.66, 0.54, 0.1), smoothstep(-0.2, 0.3, mx_noise_float(p.mul(0.5).add(41))));
  const cliff = float(1).sub(up);
  let color = mix(stone, growth, up.mul(turfBreak).mul(0.85));
  color = mix(color, crustColor.mul(detail.mul(0.4).add(0.6)), crust.mul(0.75).mul(cliff.mul(0.7).add(0.3)));
  color = mix(color, spongeColor.mul(detail.mul(0.4).add(0.6)), sponge.mul(0.9).mul(cliff));
  // The light comes down: undersides dark, crevices darker.
  const shade = smoothstep(-0.8, 0.5, normalWorld.y).mul(0.6).add(0.4).mul(float(1).sub(crevice.mul(0.72)));
  const lit = color.mul(shade);
  m.colorNode = throughWater(lit);
  m.emissiveNode = causticLight(1.2).mul(lit).mul(up.mul(0.75).add(0.25)).mul(float(1).sub(crevice));
  return m;
}

/** Metres along the wall between the columns where growth may take hold on a ledge. */
const GROWTH_STEP = 1.3;

/**
 * Sea fans, sea rods and tube sponges along the reef wall's ledges: on the outer edge of each ledge, just back from
 * its lip, where the current sweeps past (fans turned across it, facing out to sea). Seeded, so every client grows the
 * same; drawn by SeabedGrowth with the outcrops' own.
 */
export function wallGrowth(seed = 0x3a11): OutcropGrowth[] {
  const rng = createRng(seed);
  const out: OutcropGrowth[] = [];
  for (let s = 0; s < WALL_PERIMETER; s += GROWTH_STEP * (0.6 + rng.next() * 0.8)) {
    const shape = wallShape(s);
    let lastBand = -1;
    for (let o = 9; o < 46; o += 0.25) {
      const d = wallProfile(shape, o);
      const { f, strength } = strataAt(d, shape);
      const band = Math.floor(d / shape.band + shape.phase);
      // Once per ledge, on its outer edge.
      if (band === lastBand || strength < 0.45 || f < 0.3 || f > LEDGE - 0.04) continue;
      lastBand = band;
      if (rng.next() > 0.65) continue;
      const p = wallPoint(s, o);
      const outward = wallPoint(s, o + 1);
      const facing = Math.atan2(outward.x - p.x, outward.z - p.z);
      const roll = rng.next();
      const kind = roll < 0.45 ? CoralKind.SeaFan : roll < 0.75 ? CoralKind.TubeSponge : CoralKind.SeaRod;
      const scale = kind === CoralKind.SeaFan ? 1.3 + rng.next() * 1.3 : 0.9 + rng.next() * 0.9;
      // Fans turn their face to the open sea (across the current along the wall); the rest any way.
      const yaw = kind === CoralKind.SeaFan ? facing + Math.PI / 2 + (rng.next() - 0.5) * 0.5 : rng.next() * Math.PI * 2;
      const y = deepSeabedY(p.x, p.z) - 0.12;
      // Not buried in the Arches' stone (the spur stands over the wall there).
      if (nearArches(p.x, p.z, 2) && archRockAt(p.x, y, p.z) < 0.3) continue;
      // Nor hanging in a cave's mouth.
      if (CAVE_OPENINGS.some((c) => Math.hypot(p.x - c.x, y - c.y, p.z - c.z) < c.r + 2.5)) continue;
      out.push({ kind, x: p.x, y, z: p.z, yaw, scale });
    }
  }
  return out;
}
