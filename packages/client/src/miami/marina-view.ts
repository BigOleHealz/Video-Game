import * as THREE from 'three/webgpu';
import { attribute, float, materialColor, positionLocal, sin, texture, time, uniform, uv, vec3 } from 'three/tsl';
import { DECK_THICK, DECK_TOP, deckTriangles, FUEL_HEAD, miamiMoorings, MOORED_MODELS, type MarinaBoat, type MarinaLayout, type MooredModel } from '@game/shared/miami-crossings-code';
import { WATER_LEVEL } from '@game/shared';
import type { AssetLibrary } from '../assets';

/**
 * Miami Beach Marina's client view (#1510, shared world/miami/marina.ts): its concrete docks, fingers, gangways and the
 * piles under them merged into one mesh, the lamps, pumps and fuel sign into another, and the moored boats instanced from the reused speedboat and RIB
 * (each model's parts merged into one vertex-coloured mesh, so a model is one draw), tinted per boat and heaving on the
 * water in the vertex shader. Near boats draw the model's LOD 1, the rest its far LOD; past the tier's reach none.
 * Built with the Miami view (a lazy chunk) and freed with it.
 */

/** How far (m) a boat draws its near model, and how far it draws at all, per tier. */
const REACH: Record<string, { near: number; far: number }> = {
  low: { near: 60, far: 420 },
  medium: { near: 90, far: 900 },
  high: { near: 140, far: 1200 },
};
/** The heave (m) and its angular speed (rad/s): a calm basin's. */
const HEAVE = 0.05;
const HEAVE_RATE = 1.3;
/** Re-pick the near and far sets once the camera has moved this far (m), or this often (s). */
const REPICK_MOVE = 6;
const REPICK_EVERY = 0.75;
/** Piles' radius and sides, and how far under the water they run (they stand on the bed, out of sight). */
const PILE_RADIUS = 0.17;
const PILE_SIDES = 8;
const PILE_FOOT = WATER_LEVEL - 3;

interface BoatSet {
  mesh: THREE.InstancedMesh;
  phase: THREE.InstancedBufferAttribute;
}

/** Merges a model's meshes into one geometry: positions and normals in the scene's frame, each part's colour as vertex colour. */
export function mergeModel(scene: THREE.Object3D): THREE.BufferGeometry {
  scene.updateMatrixWorld(true);
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  const uvs: number[] = [];
  let textured = false;
  const idx: number[] = [];
  const v = new THREE.Vector3();
  const n = new THREE.Vector3();
  const normalMatrix = new THREE.Matrix3();
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry) return;
    const g = mesh.geometry;
    const p = g.getAttribute('position');
    const nn = g.getAttribute('normal');
    const c = g.getAttribute('color');
    const t = g.getAttribute('uv');
    if (t) textured = true;
    const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
    const base = m?.color ?? new THREE.Color(1, 1, 1);
    normalMatrix.getNormalMatrix(mesh.matrixWorld);
    const start = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      // getX and the rest undo a quantised attribute's normalisation; the node's matrix carries its scale.
      v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(mesh.matrixWorld);
      pos.push(v.x, v.y, v.z);
      if (nn) n.set(nn.getX(i), nn.getY(i), nn.getZ(i)).applyMatrix3(normalMatrix).normalize();
      else n.set(0, 1, 0);
      nor.push(n.x, n.y, n.z);
      const [r, gg, b] = c ? [c.getX(i), c.getY(i), c.getZ(i)] : [1, 1, 1];
      col.push(base.r * r, base.g * gg, base.b * b);
      uvs.push(t ? t.getX(i) : 0, t ? t.getY(i) : 0);
    }
    const index = g.getIndex();
    if (index) for (let i = 0; i < index.count; i++) idx.push(start + index.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(start + i);
  });
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  if (textured) out.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  out.setIndex(idx);
  out.computeBoundingSphere();
  return out;
}

/** The decks (one box per slab, a gangway pitched by its rise) as one geometry. */
export function deckGeometry(layout: MarinaLayout): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  for (const s of layout.slabs) {
    const len = Math.hypot(s.x1 - s.x0, s.z1 - s.z0);
    if (len < 0.05) continue;
    const long = Math.hypot(len, s.rise);
    const box = new THREE.BoxGeometry(s.width, DECK_THICK, long);
    // Kerb-straight uvs in metres along the deck (the concrete's tiling).
    const uv = box.getAttribute('uv');
    const bp = box.getAttribute('position');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (bp.getX(i) + bp.getY(i)) / 2, bp.getZ(i) / 2);
    e.set(-Math.atan2(s.rise, len), Math.atan2(s.x1 - s.x0, s.z1 - s.z0), 0, 'YXZ');
    q.setFromEuler(e);
    m.compose(new THREE.Vector3((s.x0 + s.x1) / 2, s.top - s.rise / 2 - DECK_THICK / 2, (s.z0 + s.z1) / 2), q, new THREE.Vector3(1, 1, 1));
    box.applyMatrix4(m);
    parts.push(box);
  }
  return mergeAll(parts);
}

/**
 * The pier polygons (Miamarina's, the river's: harbour.ts) as one geometry: each a flat top at DECK_TOP over its water
 * triangles (deckTriangles) and a DECK_THICK fascia round every face over the water. Uvs in metres, as the slabs'.
 */
export function deckPolygonGeometry(layout: MarinaLayout): THREE.BufferGeometry {
  const pos: number[] = [];
  const nrm: number[] = [];
  const uvs: number[] = [];
  const bottom = DECK_TOP - DECK_THICK;
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, u: number, v: number): void => {
    pos.push(x, y, z);
    nrm.push(nx, ny, nz);
    uvs.push(u, v);
  };
  for (const d of layout.decks) {
    const ring = d.ring;
    const tri = deckTriangles(ring);
    for (let k = 0; k < tri.length; k += 3) {
      const a = ring[tri[k]!]!;
      let [b, c] = [ring[tri[k + 1]!]!, ring[tri[k + 2]!]!];
      // Face up (+Y): counter-clockwise seen from above is (b - a) x (c - a) with a negative z-x cross in three's axes.
      if ((b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]) > 0) [b, c] = [c, b];
      for (const p of [a, b, c]) vert(p[0], DECK_TOP, p[1], 0, 1, 0, p[0] / 2, p[1] / 2);
    }
    // The ring's winding: its signed area says which side of each edge is outside.
    let area = 0;
    for (let i = 0; i < ring.length; i++) {
      const [p, q] = [ring[i]!, ring[(i + 1) % ring.length]!];
      area += p[0] * q[1] - q[0] * p[1];
    }
    const sign = area > 0 ? 1 : -1;
    let along = 0;
    for (let i = 0; i < ring.length; i++) {
      const [p, q] = [ring[i]!, ring[(i + 1) % ring.length]!];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < 0.01) continue;
      const [nx, nz] = [(sign * (q[1] - p[1])) / len, (-sign * (q[0] - p[0])) / len];
      const [u0, u1] = [along / 2, (along + len) / 2];
      along += len;
      const quad: [number, number, number, number][] = [
        [p[0], DECK_TOP, p[1], u0],
        [q[0], DECK_TOP, q[1], u1],
        [q[0], bottom, q[1], u1],
        [p[0], bottom, p[1], u0],
      ];
      // Outward normal (nx, 0, nz): order the two triangles so their cross product points along it.
      const [e1x, e1z] = [q[0] - p[0], q[1] - p[1]];
      // (q - p) x (down) = (e1x, 0, e1z) x (0, -1, 0) = (e1z, 0, -e1x)
      const order = e1z * nx - e1x * nz > 0 ? [0, 1, 2, 0, 2, 3] : [0, 2, 1, 0, 3, 2];
      for (const o of order) {
        const [x, y, z, u] = quad[o]!;
        vert(x, y, z, nx, 0, nz, u, (y - bottom) / 2);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(Array.from({ length: pos.length / 3 }, (_, i) => i));
  return g;
}

/** The piles as one geometry: open cylinders from under the water to the deck's underside. */
export function pileGeometry(layout: MarinaLayout, top: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (const p of layout.piles) {
    const c = new THREE.CylinderGeometry(PILE_RADIUS, PILE_RADIUS, top - PILE_FOOT, PILE_SIDES, 1, true);
    c.translate(p.x, (top + PILE_FOOT) / 2, p.z);
    parts.push(c);
  }
  return mergeAll(parts);
}

function mergeAll(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeParts(parts, ['position', 'normal', 'uv']);
}

/** The fuel sign's canvas (its left quarter plain white, for the fixtures' other parts): the price board, no brand. */
function fuelSignTexture(): THREE.Texture {
  // No page or no 2D canvas (unit tests, a DOM without canvas): a white texel.
  const c = typeof document === 'undefined' ? null : document.createElement('canvas');
  const g = (c?.getContext as ((id: '2d') => CanvasRenderingContext2D | null) | undefined)?.call(c, '2d') ?? null;
  if (!c || !g) {
    const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    t.needsUpdate = true;
    return t;
  }
  c.width = 512;
  c.height = 128;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 128, 128);
  g.fillStyle = '#0d3f5c';
  g.fillRect(128, 0, 384, 128);
  g.fillStyle = '#ffffff';
  g.font = 'bold 44px sans-serif';
  g.textAlign = 'center';
  g.fillText('MARINA FUEL', 320, 52);
  g.font = 'bold 30px sans-serif';
  g.fillStyle = '#ffd34d';
  g.fillText('GAS 5.49   DIESEL 5.19', 320, 102);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The docks' fixtures as one mesh: the bollard lamps' posts and glowing heads, the fuel dock's two pumps and its price
 * sign. Vertex colours, and `glow` (0..1 per vertex) for what lights at night; uvs into the sign's canvas (the white
 * quarter for everything but the sign's face).
 */
export function fixturesGeometry(layout: MarinaLayout): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const add = (w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, color: number, glow: number, face = false): void => {
    const b = new THREE.BoxGeometry(w, h, d);
    const n = b.getAttribute('position').count;
    const col = new THREE.Color(color);
    b.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [col.r, col.g, col.b]).flat(), 3));
    b.setAttribute('glow', new THREE.Float32BufferAttribute(new Array(n).fill(glow), 1));
    const uvs = b.getAttribute('uv');
    // Box faces 4 and 5 are +z and -z: the sign's face takes the canvas's right three quarters, the rest its white corner.
    for (let i = 0; i < n; i++) {
      const onFace = face && (Math.floor(i / 4) === 4 || Math.floor(i / 4) === 5);
      uvs.setXY(i, onFace ? 0.25 + uvs.getX(i) * 0.75 : 0.1, onFace ? uvs.getY(i) : 0.5);
    }
    b.rotateY(yaw);
    b.translate(x, y, z);
    parts.push(b);
  };
  for (const l of layout.lamps) {
    add(0.16, 0.8, 0.16, l.x, DECK_TOP + 0.4, l.z, 0, 0x3b4146, 0);
    add(0.24, 0.16, 0.24, l.x, DECK_TOP + 0.86, l.z, 0, 0xfff1d0, 1);
  }
  const f = layout.fuel;
  if (f) {
    const [nx, nz] = [Math.cos(f.yaw), -Math.sin(f.yaw)];
    for (const k of [-1, 1]) {
      const [x, z] = [f.x + nx * k * 3, f.z + nz * k * 3];
      add(0.9, 1.5, 0.55, x, DECK_TOP + 0.75, z, f.yaw, 0xe8ecee, 0);
      add(0.92, 0.3, 0.57, x, DECK_TOP + 1.35, z, f.yaw, 0xc8302c, 0.25);
    }
    // The price sign on two posts at the head's back edge, facing the water off its end.
    const back = FUEL_HEAD.depth / 2 - 0.3;
    const [sx, sz] = [f.x - Math.sin(f.yaw) * back, f.z - Math.cos(f.yaw) * back];
    for (const k of [-1, 1]) add(0.12, 2.6, 0.12, sx + nx * k * 1.7, DECK_TOP + 1.3, sz + nz * k * 1.7, f.yaw, 0x3b4146, 0);
    add(4, 1, 0.12, sx, DECK_TOP + 2.3, sz, f.yaw, 0xffffff, 0.85, true);
  }
  if (!parts.length) return new THREE.BufferGeometry();
  return mergeParts(parts, ['position', 'normal', 'uv', 'color', 'glow']);
}

/** Merges indexed geometries with the same attributes into one. */
function mergeParts(parts: THREE.BufferGeometry[], names: readonly string[]): THREE.BufferGeometry {
  let verts = 0;
  let indices = 0;
  for (const g of parts) {
    verts += g.getAttribute('position').count;
    indices += g.getIndex()!.count;
  }
  const out = new THREE.BufferGeometry();
  const arrays = names.map((n) => new Float32Array(verts * parts[0]!.getAttribute(n).itemSize));
  const idx = new Uint32Array(indices);
  let [v, i] = [0, 0];
  for (const g of parts) {
    names.forEach((n, k) => {
      const a = g.getAttribute(n);
      arrays[k]!.set(a.array as Float32Array, v * a.itemSize);
    });
    const gi = g.getIndex()!;
    for (let k = 0; k < gi.count; k++) idx[i + k] = gi.getX(k) + v;
    v += g.getAttribute('position').count;
    i += gi.count;
    g.dispose();
  }
  names.forEach((n, k) => out.setAttribute(n, new THREE.BufferAttribute(arrays[k]!, parts[0]!.getAttribute(n).itemSize)));
  out.setIndex(new THREE.BufferAttribute(idx, 1));
  out.computeBoundingBox();
  out.computeBoundingSphere();
  return out;
}

/** The moored boats' material: vertex colours, tinted per instance, heaving by each boat's own phase. */
/** The anchor light's size (m): a small all-round white lamp on the hull's highest point. */
const ANCHOR_LIGHT = 0.16;

/**
 * A merged hull with its anchor light: a small box on its highest vertex (the masthead, a T-top, a windscreen's
 * top), `glow` 1 there and 0 on the hull, white. Every boat at anchor or moored shows one at night (emissive only).
 */
export function withAnchorLight(hull: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = hull.getAttribute('position');
  let top = 0;
  for (let i = 1; i < p.count; i++) if (p.getY(i) > p.getY(top)) top = i;
  const box = new THREE.BoxGeometry(ANCHOR_LIGHT, ANCHOR_LIGHT, ANCHOR_LIGHT).toNonIndexed();
  box.translate(p.getX(top), p.getY(top) + ANCHOR_LIGHT / 2, p.getZ(top));
  const n = box.getAttribute('position').count;
  box.deleteAttribute('uv');
  box.setAttribute('color', new THREE.Float32BufferAttribute(new Array(n * 3).fill(1), 3));
  if (hull.getAttribute('uv')) box.setAttribute('uv', new THREE.Float32BufferAttribute(new Array(n * 2).fill(0), 2));
  box.setIndex(Array.from({ length: n }, (_, i) => i));
  hull.setAttribute('glow', new THREE.Float32BufferAttribute(new Array(p.count).fill(0), 1));
  box.setAttribute('glow', new THREE.Float32BufferAttribute(new Array(n).fill(1), 1));
  const names = ['position', 'normal', 'color', ...(hull.getAttribute('uv') ? ['uv'] : []), 'glow'];
  return mergeParts([hull, box], names);
}

/** The textured source material of a merged model's first textured mesh, if any (the freighter's). */
function texturedSource(scene: THREE.Object3D): THREE.MeshStandardMaterial | null {
  let found: THREE.MeshStandardMaterial | null = null;
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const m = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as THREE.MeshStandardMaterial | undefined;
    if (!found && mesh.isMesh && m?.map) found = m;
  });
  return found;
}

/** The view's night uniform (0 by day, 1 at night). */
const nightUniform = () => uniform(0);
type Night = ReturnType<typeof nightUniform>;

function boatMaterial(night: Night, src: THREE.MeshStandardMaterial | null = null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: !src, roughness: 0.42, metalness: 0.05, name: 'miami-moored-boat' });
  // A textured hull (the freighter) keeps its own maps; the asset library owns them (not freed here).
  if (src) {
    m.map = src.map;
    m.normalMap = src.normalMap;
    m.roughnessMap = src.roughnessMap;
    m.metalnessMap = src.metalnessMap;
    m.roughness = src.roughness;
    m.metalness = src.metalness;
  }
  // The anchor light glows at night only.
  m.emissiveNode = vec3(1, 0.96, 0.88).mul(attribute('glow', 'float')).mul(night.mul(2.4));
  const phase = attribute('bobPhase', 'float');
  m.positionNode = positionLocal.add(vec3(0, sin(time.mul(HEAVE_RATE).add(phase)).mul(float(HEAVE)), 0));
  return m;
}

export class MarinaView {
  readonly group = new THREE.Group();
  readonly layout: MarinaLayout;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  /** Per model, its near (LOD 1) and far (far LOD) sets, once loaded. */
  private readonly sets = new Map<string, BoatSet>();
  private readonly byModel = new Map<MooredModel, MarinaBoat[]>();
  private readonly reach: { near: number; far: number };
  private lastPick = { x: Infinity, z: Infinity, t: -Infinity };
  private disposed = false;
  /** The fixtures' night glow (0 by day, 1 at night: setNight). */
  private readonly night: Night = nightUniform();
  /** Boats drawn near and far at the last pick (tests, the debug readout). */
  counts = { near: 0, far: 0, boats: 0, slips: 0 };

  constructor(assets: AssetLibrary | null, concrete: THREE.Material, tier: string) {
    this.group.name = 'miami-marina';
    this.layout = miamiMoorings();
    this.reach = REACH[tier] ?? REACH.medium!;
    // The decks and the piles under them in one concrete mesh: one draw.
    const deck = mergeAll([deckGeometry(this.layout), deckPolygonGeometry(this.layout), pileGeometry(this.layout, DECK_TOP - DECK_THICK)]);
    this.geometries.push(deck);
    const deckMesh = new THREE.Mesh(deck, concrete);
    deckMesh.name = 'miami-marina-docks';
    deckMesh.receiveShadow = true;
    deckMesh.castShadow = tier !== 'low';
    this.group.add(deckMesh);
    // The lamps, pumps and fuel sign: one draw. Emissive only (no lights join the scene: lightKeyChanges stays 0).
    const fixtures = fixturesGeometry(this.layout);
    this.geometries.push(fixtures);
    const sign = fuelSignTexture();
    this.textures.push(sign);
    const fm = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.1, name: 'miami-marina-fixtures' });
    const face = texture(sign, uv());
    fm.colorNode = materialColor.mul(face);
    // The sign's face reads a little by day too; the lamp heads glow only at night.
    fm.emissiveNode = materialColor.mul(face).mul(attribute('glow', 'float')).mul(this.night.mul(1.6).add(0.08));
    this.materials.push(fm);
    const fixtureMesh = new THREE.Mesh(fixtures, fm);
    fixtureMesh.name = 'miami-marina-fixtures';
    this.group.add(fixtureMesh);
    for (const b of this.layout.boats) {
      let list = this.byModel.get(b.model);
      if (!list) this.byModel.set(b.model, (list = []));
      list.push(b);
    }
    this.counts.boats = this.layout.boats.length;
    this.counts.slips = this.layout.slips.length;
    if (assets) void this.load(assets);
  }

  private async load(assets: AssetLibrary): Promise<void> {
    for (const model of MOORED_MODELS) {
      if (!assets.has(model)) continue;
      const boats = this.byModel.get(model) ?? [];
      if (!boats.length) continue;
      const top = assets.lods(model) - 1;
      for (const [key, lod] of [['near', Math.min(1, top)], ['far', top]] as const) {
        const gltf = await assets.gltf(model, lod).catch(() => null);
        if (this.disposed || !gltf) return;
        const geometry = withAnchorLight(mergeModel(gltf.scene));
        const phase = new THREE.InstancedBufferAttribute(new Float32Array(boats.length), 1);
        geometry.setAttribute('bobPhase', phase);
        this.geometries.push(geometry);
        const material = boatMaterial(this.night, texturedSource(gltf.scene));
        this.materials.push(material);
        const mesh = new THREE.InstancedMesh(geometry, material, boats.length);
        mesh.name = `miami-marina-${model}-${key}`;
        mesh.count = 0;
        mesh.frustumCulled = false;
        mesh.castShadow = key === 'near';
        mesh.receiveShadow = true;
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(boats.length * 3), 3);
        this.sets.set(`${model}:${key}`, { mesh, phase });
        this.group.add(mesh);
      }
    }
    this.lastPick.t = -Infinity;
  }

  /** Once a frame: re-picks which boats draw near and far as the camera moves. */
  update(camera: THREE.Camera, now = performance.now() / 1000): void {
    const p = camera.position;
    const moved = Math.hypot(p.x - this.lastPick.x, p.z - this.lastPick.z);
    if (moved < REPICK_MOVE && now - this.lastPick.t < REPICK_EVERY) return;
    if (moved < 0.5 && Number.isFinite(this.lastPick.t)) {
      this.lastPick.t = now;
      return;
    }
    this.lastPick = { x: p.x, z: p.z, t: now };
    this.pick(p.x, p.z);
  }

  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly c = new THREE.Color();
  private readonly up = new THREE.Vector3(0, 1, 0);

  /** Puts each boat in its model's near or far set by distance from (x, z). */
  pick(x: number, z: number): void {
    let [near, far] = [0, 0];
    for (const [model, boats] of this.byModel) {
      const ns = this.sets.get(`${model}:near`);
      const fs = this.sets.get(`${model}:far`);
      if (!ns || !fs) continue;
      let [n, f] = [0, 0];
      for (const b of boats) {
        const d = Math.hypot(b.x - x, b.z - z);
        if (d > this.reach.far) continue;
        const set: BoatSet = d <= this.reach.near ? ns : fs;
        const k = set === ns ? n++ : f++;
        this.q.setFromAxisAngle(this.up, b.yaw);
        this.m.compose(new THREE.Vector3(b.x, b.y, b.z), this.q, new THREE.Vector3(b.scale, b.scale, b.scale));
        set.mesh.setMatrixAt(k, this.m);
        set.mesh.setColorAt(k, this.c.setHex(b.tint));
        set.phase.setX(k, b.phase);
      }
      const counted: [BoatSet, number][] = [[ns, n], [fs, f]];
      for (const [s, count] of counted) {
        s.mesh.count = count;
        s.mesh.instanceMatrix.needsUpdate = true;
        if (s.mesh.instanceColor) s.mesh.instanceColor.needsUpdate = true;
        s.phase.needsUpdate = true;
      }
      near += n;
      far += f;
    }
    this.counts.near = near;
    this.counts.far = far;
  }

  /** 0 by day to 1 at night: the lamps and the sign glow. */
  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.textures) t.dispose();
    this.textures.length = 0;
    this.group.removeFromParent();
    for (const { mesh } of this.sets.values()) mesh.dispose();
    this.sets.clear();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
  }
}
