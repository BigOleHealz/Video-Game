import * as THREE from 'three/webgpu';
import { abs, float, floor, fract, fwidth, max, mod, normalMap, sin, smoothstep, texture, uniform, uv, vec2 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetLibrary } from './assets';
import type { KeyedRuns } from './keyed-mesh';

/**
 * Shared pieces for the casino's interiors: PBR materials from the asset build's texture sets (loaded only when a room
 * is built, so they cost nothing at spawn), a builder that merges everything per material into one draw each, and
 * library models drawn as instances. Every UV here is in metres, so a texture set's `tile` is the size of one repeat.
 */

export interface SurfaceOptions {
  /** Multiplies the texture (white keeps it as it is). */
  color?: number;
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  /** How far the normal map bends the light (1 = as authored). */
  normalScale?: number;
  /** Use only the set's relief (normal and roughness), not its colour: a fabric's weave in a colour of our own. */
  reliefOnly?: boolean;
  /** Let the colour map glow too, as backlit stone does (with `emissive` as the light behind it). */
  backlit?: boolean;
  /**
   * Lay the stone as cladding panels this size (m, width by height) in a running bond, each cut from a different part
   * of the slab, with fine joints between. One continuous texture over a whole wall read as plywood, its veins running
   * unbroken for metres.
   */
  panels?: readonly [number, number];
}

/** A panel's pseudo-random 0..1 from its integer cell (the sine hash: TSL's hash barely varies over small integers). */
const cellHash = (c: THREE.Node<'vec2'>, k: number): THREE.Node<'float'> => fract(sin(c.x.mul(127.1 + k).add(c.y.mul(311.7 - k))).mul(43758.5453));

/** Joint width (m) between cladding panels. */
const PANEL_JOINT = 0.006;

/** The colour, normal and joint of a texture set laid as panels (see SurfaceOptions.panels), its UVs in metres. */
function panelled(m: THREE.MeshStandardNodeMaterial, set: TextureSet, tile: number, [pw, ph]: readonly [number, number], normalScale: number): void {
  const at = uv();
  const row = floor(at.y.div(ph));
  // Running bond: every other course shifted half a panel.
  const shifted = vec2(at.x.add(mod(row, 2).mul(pw / 2)), at.y);
  const cell = floor(shifted.div(vec2(pw, ph)));
  // Each panel samples its own patch of the slab (and some are turned end for end, as a mason flips them).
  const flip = cellHash(cell, 3).greaterThan(0.5);
  const local = shifted.sub(cell.mul(vec2(pw, ph)));
  const turned = vec2(flip.select(float(pw).sub(local.x), local.x), local.y);
  const sample = turned.add(vec2(cellHash(cell, 1), cellHash(cell, 2)).mul(tile * 7)).div(tile);
  const toJoint = abs(fract(shifted.div(vec2(pw, ph)).sub(0.5)).sub(0.5)).mul(vec2(pw, ph));
  const fw = max(fwidth(at.x), fwidth(at.y));
  const joint = float(1).sub(smoothstep(PANEL_JOINT, fw.add(PANEL_JOINT), toJoint.x.min(toJoint.y))).mul(smoothstep(0.03, 0.006, fw));
  // A touch of tone per panel, as cut slabs differ.
  const tone = cellHash(cell, 5).sub(0.5).mul(0.08).add(1);
  if (set.map) m.colorNode = texture(set.map, sample).rgb.mul(uniform(m.color)).mul(tone.mul(float(1).sub(joint.mul(0.35))));
  if (set.normal) m.normalNode = normalMap(texture(set.normal, sample), vec2(normalScale, normalScale));
}

interface TextureSet {
  map: THREE.Texture | null;
  /** Null for a set whose normal map is flat (the asset build leaves those out). */
  normal: THREE.Texture | null;
  orm: THREE.Texture | null;
}

/** One room's materials. Texture sets are shared between the materials that use them and freed with the room. */
export class InteriorMaterials {
  private readonly sets = new Map<string, Promise<TextureSet | null>>();
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;

  /** Texture loads held back until `wake` (a view drawn from afar that wants its textures only once it's near). */
  private held: (() => void)[] | null;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly size: 512 | 1024,
    private readonly anisotropy: number,
    deferred = false,
  ) {
    this.held = deferred ? [] : null;
  }

  /** Starts the texture loads held back by a deferred palette (once; later surfaces load at once). */
  wake(): void {
    const held = this.held;
    this.held = null;
    for (const load of held ?? []) load();
  }

  /** Runs `load` now, or at `wake` when deferred. */
  private when(load: () => void): void {
    if (this.held) this.held.push(load);
    else load();
  }

  private textures(name: string): Promise<TextureSet | null> {
    let set = this.sets.get(name);
    if (set) return set;
    const entry = this.assets?.material(name);
    if (!entry || !this.assets) {
      set = Promise.resolve(null);
    } else {
      const assets = this.assets;
      const files = assets.setMaps(entry, this.size);
      const load = async (file: string | undefined, srgb: boolean): Promise<THREE.Texture | null> => {
        if (!file) return null;
        const t = await assets.setTexture(file, { srgb, tile: entry.tile, anisotropy: this.anisotropy });
        const give = { dispose: () => assets.releaseTexture(t) };
        if (this.disposed) give.dispose();
        else this.owned.push(give);
        return t;
      };
      set = Promise.all([load(files.color, true), load(files.normal, false), load(files.orm, false)])
        .then(([map, normal, orm]) => ({ map, normal, orm }))
        .catch((e: unknown) => {
          console.warn(`interior material ${name} failed to load`, e);
          return null;
        });
    }
    this.sets.set(name, set);
    return set;
  }

  /**
   * A textured surface. It draws at once in `fallback` (the texture's average colour, tinted) and picks the maps up
   * when they arrive; without the asset build it stays plain.
   */
  surface(name: string, fallback: number, o: SurfaceOptions = {}): THREE.MeshStandardNodeMaterial {
    const m = this.plain(fallback, o);
    this.when(() => this.dress(m, name, o));
    return m;
  }

  /** Gives a material made by `plain` a texture set's maps (as `surface` does), for materials whose download waits until they're near. */
  dress(m: THREE.MeshStandardNodeMaterial, name: string, o: SurfaceOptions = {}): void {
    void this.textures(name).then((set) => {
      if (!set || this.disposed) return;
      m.normalMap = set.normal;
      m.normalScale.setScalar(o.normalScale ?? 1);
      m.roughnessMap = set.orm;
      if ((o.metalness ?? 0) > 0) m.metalnessMap = set.orm;
      if (!o.reliefOnly) {
        m.map = set.map;
        m.aoMap = set.orm;
        m.color.set(o.color ?? 0xffffff);
      }
      if (o.backlit) m.emissiveMap = set.map;
      if (o.panels && !o.reliefOnly) panelled(m, set, this.assets?.material(name)?.tile ?? 1, o.panels, o.normalScale ?? 1);
      m.needsUpdate = true;
    });
  }

  /** A surface with only another set's relief: its normal and roughness under a map of our own (a patterned carpet). */
  relief(name: string, map: THREE.Texture, o: SurfaceOptions = {}): THREE.MeshStandardNodeMaterial {
    const m = this.plain(o.color ?? 0xffffff, o);
    m.map = map;
    this.owned.push(map);
    void this.textures(name).then((set) => {
      if (!set || this.disposed) return;
      m.normalMap = set.normal;
      m.normalScale.setScalar(o.normalScale ?? 1);
      m.roughnessMap = set.orm;
      m.needsUpdate = true;
    });
    return m;
  }

  plain(color: number, o: SurfaceOptions = {}): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({
      color,
      roughness: o.roughness ?? 0.7,
      metalness: o.metalness ?? 0,
      emissive: o.emissive ?? 0x000000,
      emissiveIntensity: o.emissiveIntensity ?? 1,
    });
    this.owned.push(m);
    return m;
  }

  /** Something this room made and must free: a canvas texture, a material made elsewhere. */
  own<T extends { dispose(): void }>(thing: T): T {
    this.owned.push(thing);
    return thing;
  }

  dispose(): void {
    this.disposed = true;
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
  }
}

/** Scales a geometry's UVs per face so they run in metres along each face (BoxGeometry's are 0..1 per face). */
export function metreBox(w: number, h: number, d: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  // Faces in order +x, -x, +y, -y, +z, -z, four vertices each.
  const spans: [number, number][] = [
    [d, h],
    [d, h],
    [w, d],
    [w, d],
    [w, h],
    [w, h],
  ];
  for (let f = 0; f < 6; f++) {
    const [su, sv] = spans[f]!;
    for (let i = 0; i < 4; i++) {
      const k = f * 4 + i;
      uv.setXY(k, uv.getX(k) * su, uv.getY(k) * sv);
    }
  }
  return g;
}

/**
 * A box from (x0, y0, z0) to (x1, y1, z1) with UVs in world metres on every face, so boxes cut from one long wall (a
 * destructible house's panels) carry its texture across their seams.
 */
export function worldUvBox(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let k = 0; k < pos.count; k++) {
    const f = Math.floor(k / 4);
    const [x, y, z] = [pos.getX(k), pos.getY(k), pos.getZ(k)];
    if (f < 2) uv.setXY(k, f === 0 ? -z : z, y);
    else if (f < 4) uv.setXY(k, x, f === 2 ? -z : z);
    else uv.setXY(k, f === 4 ? x : -x, y);
  }
  return g;
}

/** Cylinder UVs in metres: around the circumference and up the height. */
export function metreCylinder(r0: number, r1: number, h: number, segments: number, open = false): THREE.BufferGeometry {
  const g = new THREE.CylinderGeometry(r0, r1, h, segments, 1, open);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const r = Math.max(r0, r1);
  for (let i = 0; i < uv.count; i++) {
    // Caps keep a planar mapping from x and z; the side wraps.
    if (Math.abs(Math.abs(pos.getY(i)) - h / 2) < 1e-5 && (Math.hypot(pos.getX(i), pos.getZ(i)) < r - 1e-4 || uv.getY(i) % 1 !== 0)) {
      uv.setXY(i, pos.getX(i), pos.getZ(i));
    } else {
      uv.setXY(i, uv.getX(i) * Math.PI * 2 * r, uv.getY(i) * h);
    }
  }
  return g;
}

/**
 * Collects geometry per material and merges each material's pieces into one mesh: a room of hundreds of parts draws
 * in as many calls as it has materials. Geometries are transformed as they're added, so callers place pieces in room
 * space.
 */
export class MergeBuilder {
  private readonly buckets = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly keys = new Map<THREE.Material, number[]>();
  /**
   * What the next pieces belong to (a destructible chunk's id; -1: nothing that falls). Once any piece has a key, each
   * merged mesh is laid out in key order and `runs` says where each key's triangles are (keyed-mesh.ts hides them).
   */
  key = -1;
  /** Picks the key of a piece added with no key of its own (`key` -1), from its bounds. */
  autoKey: ((box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }) => number) | null = null;
  /**
   * Cuts an unturned box into pieces with their keys (where destructible chunks meet), when set: each piece is added on
   * its own, so a long trim goes piece by piece with the walls it is on.
   */
  cut: ((box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }) => { box: { x0: number; x1: number; y0: number; y1: number; z0: number; z1: number }; owner: number }[]) | null = null;
  private keyed = false;
  /** Each built geometry's key runs (when keyed). */
  readonly runs = new Map<THREE.BufferGeometry, KeyedRuns>();
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly p = new THREE.Vector3();

  add(material: THREE.Material, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, yaw = 0, pitch = 0, roll = 0): void {
    // Merging needs matching attributes: keep position, normal and uv only.
    const geometry = g;
    if (yaw || pitch || roll || x || y || z) {
      this.e.set(pitch, yaw, roll, 'YXZ');
      this.m.compose(this.p.set(x, y, z), this.q.setFromEuler(this.e), this.s);
      geometry.applyMatrix4(this.m);
    }
    for (const name of Object.keys(geometry.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') geometry.deleteAttribute(name);
    if (!geometry.getAttribute('uv')) geometry.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(geometry.getAttribute('position').count * 2), 2));
    const list = this.buckets.get(material) ?? [];
    list.push(geometry);
    this.buckets.set(material, list);
    let key = this.key;
    if (key === -1 && this.autoKey) {
      geometry.computeBoundingBox();
      const b = geometry.boundingBox!;
      key = this.autoKey({ x0: b.min.x, x1: b.max.x, y0: b.min.y, y1: b.max.y, z0: b.min.z, z1: b.max.z });
    }
    const keys = this.keys.get(material) ?? [];
    keys.push(key);
    this.keys.set(material, keys);
    if (key !== -1 || this.autoKey) this.keyed = true;
  }

  /** A box centred at (x, y, z), turned `yaw` about its centre. */
  box(material: THREE.Material, w: number, h: number, d: number, x: number, y: number, z: number, yaw = 0): void {
    if (this.cut && !yaw && this.key === -1) {
      for (const { box: b, owner } of this.cut({ x0: x - w / 2, x1: x + w / 2, y0: y - h / 2, y1: y + h / 2, z0: z - d / 2, z1: z + d / 2 })) {
        this.key = owner;
        this.add(material, metreBox(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0), (b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
      }
      this.key = -1;
      this.keyed = true;
      return;
    }
    this.add(material, metreBox(w, h, d), x, y, z, yaw);
  }

  /** A box from y0 up to y1 (easier for walls and trims). */
  slab(material: THREE.Material, w: number, y0: number, y1: number, d: number, x: number, z: number, yaw = 0): void {
    this.box(material, w, y1 - y0, d, x, (y0 + y1) / 2, z, yaw);
  }

  /** A cylinder standing on y. */
  cyl(material: THREE.Material, r0: number, r1: number, h: number, x: number, y: number, z: number, segments = 16): void {
    this.add(material, metreCylinder(r0, r1, h, segments), x, y + h / 2, z);
  }

  /** Builds one mesh per material into `group`; returns the merged geometries for the owner to free. */
  build(group: THREE.Group): THREE.BufferGeometry[] {
    const out: THREE.BufferGeometry[] = [];
    for (const [material, unsorted] of this.buckets) {
      const keys = this.keys.get(material)!;
      // Keyed: in key order, all indexed, so each key's triangles are one run of the index.
      const order = unsorted.map((_, i) => i);
      if (this.keyed) order.sort((a, b) => keys[a]! - keys[b]! || a - b);
      const list = order.map((i) => unsorted[i]!);
      if (this.keyed) for (const g of list) if (!g.index) g.setIndex([...Array(g.getAttribute('position').count).keys()]);
      // mergeGeometries needs all indexed or none.
      const parts = list.every((g) => g.index) ? list : list.map((g) => (g.index ? g.toNonIndexed() : g));
      const merged = mergeGeometries(parts, false);
      if (merged && this.keyed) {
        const k: number[] = [];
        const start: number[] = [];
        const count: number[] = [];
        let at = 0;
        list.forEach((g, i) => {
          const key = keys[order[i]!]!;
          const n = g.index!.count;
          if (k.length && k[k.length - 1] === key) count[count.length - 1]! += n;
          else {
            k.push(key);
            start.push(at);
            count.push(n);
          }
          at += n;
        });
        this.runs.set(merged, { keys: Int32Array.from(k), start: Uint32Array.from(start), count: Uint32Array.from(count) });
      }
      for (const g of list) g.dispose();
      for (const g of parts) g.dispose();
      if (!merged) continue;
      const mesh = new THREE.Mesh(merged, material);
      mesh.name = material.name || 'interior';
      group.add(mesh);
      out.push(merged);
    }
    this.buckets.clear();
    this.keys.clear();
    return out;
  }
}

const Y_AXIS = new THREE.Vector3(0, 1, 0);
const X_AXIS = new THREE.Vector3(1, 0, 0);

export interface Placement {
  x: number;
  y?: number;
  z: number;
  /** Turn about +Y, radians. */
  yaw?: number;
  /** Extra uniform scale on top of the fitted size. */
  scale?: number;
  /** Stretch along the model's own x and z (before the yaw), height unchanged: a longer, wider table at the same height. */
  stretch?: { x: number; z: number };
  /** Turn about the fitted model's own x axis (before the yaw), radians: a gun laid on its side in a display case. */
  roll?: number;
}

/**
 * Draws a library model at many places as instances: one draw per primitive however many copies. The model is fitted
 * once (its height or its longest side scaled to `fit`, its footprint centred and its base on y = 0) and turned by
 * `turn` so its front faces +Z before each placement's yaw. Geometry and materials stay the library's: freeing the
 * returned group frees only the instance buffers.
 */
export async function instanceModel(
  assets: AssetLibrary,
  id: string,
  placements: readonly Placement[],
  fit: { height?: number; length?: number; turn?: number; centre?: 'base' | 'middle' },
  lod = 0,
): Promise<THREE.Group | null> {
  if (!assets.has(id) || placements.length === 0) return null;
  const gltf = await assets.gltf(id, lod);
  const root = gltf.scene;
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  const size = box.getSize(new THREE.Vector3());
  const k = fit.height ? fit.height / size.y : fit.length ? fit.length / Math.max(size.x, size.z) : 1;
  const centre = box.getCenter(new THREE.Vector3());
  const base = new THREE.Matrix4()
    .makeRotationY(fit.turn ?? 0)
    .multiply(new THREE.Matrix4().makeScale(k, k, k))
    .multiply(new THREE.Matrix4().makeTranslation(-centre.x, fit.centre === 'middle' ? -centre.y : -box.min.y, -centre.z));
  const group = new THREE.Group();
  group.name = `instances:${id}`;
  const place = new THREE.Matrix4();
  const tmp = new THREE.Matrix4();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const inst = new THREE.InstancedMesh(mesh.geometry, mesh.material, placements.length);
    placements.forEach((p, i) => {
      const s = p.scale ?? 1;
      const turn = new THREE.Quaternion().setFromAxisAngle(Y_AXIS, p.yaw ?? 0);
      if (p.roll) turn.multiply(new THREE.Quaternion().setFromAxisAngle(X_AXIS, p.roll));
      place.compose(new THREE.Vector3(p.x, p.y ?? 0, p.z), turn, new THREE.Vector3(s * (p.stretch?.x ?? 1), s, s * (p.stretch?.z ?? 1)));
      tmp.copy(place).multiply(base).multiply(mesh.matrixWorld);
      inst.setMatrixAt(i, tmp);
    });
    inst.instanceMatrix.needsUpdate = true;
    // Bounded by every placement as built: hiding fallen ones zeroes matrices (keyed-mesh.ts), which only shrinks it, so
    // three's own frustum culling holds. Unculled, a park's beds and a house's chandeliers drew behind the camera.
    inst.computeBoundingSphere();
    group.add(inst);
  });
  return group;
}

/** Frees the instance buffers in a group made by `instanceModel`, leaving the library's geometry and materials. */
export function disposeInstances(group: THREE.Object3D): void {
  group.traverse((o) => {
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
  });
  group.removeFromParent();
}

/**
 * The casino's own carpet: a woven medallion pattern on a deep ground, drawn once on a canvas. Real casino carpets are
 * bespoke prints, so there is no texture set to borrow; the pile comes from the carpet set's normal map.
 */
/** The fractional part, for the carpet's hash noise. */
const fract1 = (v: number): number => v - Math.floor(v);

export function carpetTexture(palette: { ground: string; field: string; accent: string; line: string; dot: string }, repeatMetres: number, anisotropy: number): THREE.CanvasTexture {
  const S = 512;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d')!;
  g.fillStyle = palette.ground;
  g.fillRect(0, 0, S, S);
  // A lattice of ogee diamonds.
  g.strokeStyle = palette.line;
  g.lineWidth = 6;
  for (const [ox, oy] of [
    [0, 0],
    [S, 0],
    [0, S],
    [S, S],
    [S / 2, S / 2],
  ] as const) {
    g.beginPath();
    g.moveTo(ox, oy - S / 2);
    g.bezierCurveTo(ox + S * 0.18, oy - S * 0.32, ox + S * 0.32, oy - S * 0.18, ox + S / 2, oy);
    g.bezierCurveTo(ox + S * 0.32, oy + S * 0.18, ox + S * 0.18, oy + S * 0.32, ox, oy + S / 2);
    g.bezierCurveTo(ox - S * 0.18, oy + S * 0.32, ox - S * 0.32, oy + S * 0.18, ox - S / 2, oy);
    g.bezierCurveTo(ox - S * 0.32, oy - S * 0.18, ox - S * 0.18, oy - S * 0.32, ox, oy - S / 2);
    g.stroke();
  }
  // Medallions: a rosette at each lattice centre and corner.
  const rosette = (cx: number, cy: number, r: number): void => {
    g.fillStyle = palette.field;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = palette.accent;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * r * 0.55, cy + Math.sin(a) * r * 0.55, r * 0.34, r * 0.14, a, 0, Math.PI * 2);
      g.fill();
    }
    g.strokeStyle = palette.line;
    g.lineWidth = 4;
    g.beginPath();
    g.arc(cx, cy, r, 0, Math.PI * 2);
    g.stroke();
    g.fillStyle = palette.dot;
    g.beginPath();
    g.arc(cx, cy, r * 0.22, 0, Math.PI * 2);
    g.fill();
  };
  for (const [cx, cy] of [
    [0, 0],
    [S, 0],
    [0, S],
    [S, S],
  ] as const)
    rosette(cx, cy, S * 0.16);
  rosette(S / 2, S / 2, S * 0.16);
  // Small leaves on the lattice's sides.
  g.fillStyle = palette.accent;
  for (const [cx, cy] of [
    [S / 4, S / 4],
    [(3 * S) / 4, S / 4],
    [S / 4, (3 * S) / 4],
    [(3 * S) / 4, (3 * S) / 4],
  ] as const) {
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      g.beginPath();
      g.ellipse(cx + Math.cos(a) * 14, cy + Math.sin(a) * 14, 14, 6, a, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = palette.dot;
    g.beginPath();
    g.arc(cx, cy, 6, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = palette.accent;
  }
  // Real hotel carpet is never flat colour: a busy filler of small scrolls and flecks fills the ground between the big
  // motifs, and the whole is woven, so every tuft is a touch lighter or darker than its neighbours, in rows. Without these
  // the pattern read as vector stickers on a flat floor.
  g.strokeStyle = palette.line;
  g.lineWidth = 2.5;
  g.globalAlpha = 0.55;
  for (let i = 0; i < 64; i++) {
    const h = (k: number): number => fract1(Math.sin(i * 12.9898 + k * 78.233) * 43758.5453);
    const cx = h(1) * S;
    const cy = h(2) * S;
    // Keep the filler off the rosettes.
    const nearRosette = [[0, 0], [S, 0], [0, S], [S, S], [S / 2, S / 2]].some(([x, y]) => Math.hypot(cx - x!, cy - y!) < S * 0.2);
    if (nearRosette) continue;
    const a = h(3) * Math.PI * 2;
    g.beginPath();
    g.arc(cx, cy, 7 + h(4) * 6, a, a + Math.PI * 1.3);
    g.stroke();
  }
  g.globalAlpha = 1;
  const img = g.getImageData(0, 0, S, S);
  const d = img.data;
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      // Tufts: per-pixel grain, plus faint weave rows two pixels apart.
      const grain = fract1(Math.sin(x * 127.1 + y * 311.7) * 43758.5453) - 0.5;
      const weave = ((x + (y >> 1)) & 3) === 0 ? -0.05 : 0;
      const f = 1 + grain * 0.22 + weave;
      d[i] = Math.min(255, d[i]! * f);
      d[i + 1] = Math.min(255, d[i + 1]! * f);
      d[i + 2] = Math.min(255, d[i + 2]! * f);
    }
  }
  g.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.setScalar(1 / repeatMetres);
  tex.anisotropy = anisotropy;
  return tex;
}

/** Gold leaf lettering in a serif face on a transparent ground, for signs that should look carved, not printed. */
export function goldLettering(text: string, width: number, height: number, size: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.font = `500 ${size}px "Didot", "Bodoni 72", "Playfair Display", Georgia, "Times New Roman", serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const spaced = text.split('').join(' ');
  const grad = g.createLinearGradient(0, height * 0.2, 0, height * 0.8);
  grad.addColorStop(0, '#fff1c4');
  grad.addColorStop(0.45, '#e2b45c');
  grad.addColorStop(0.55, '#b07d2a');
  grad.addColorStop(1, '#f2d283');
  g.shadowColor = 'rgba(0,0,0,0.55)';
  g.shadowBlur = size * 0.08;
  g.shadowOffsetY = size * 0.04;
  g.fillStyle = grad;
  g.fillText(spaced, width / 2, height / 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}
