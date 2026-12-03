import * as THREE from 'three/webgpu';
import { abs, attribute, color, float, floor, fract, hash, mix, normalWorld, step, uniform, uv, vertexColor } from 'three/tsl';
import type { BlockLayout, DestructibleBuilding, Destruction, Stairwell } from '@game/shared';
import type { AssetLibrary } from '../assets';
import type { QualityProfile } from '../quality';
import { assemble, hexToLinear, type KitPieces, type MergedPart, type PiecePart } from './assemble';
import { buildCaps, chunkPart, compactIndex, cutOut, VERTEX_STRIDE, type Caps, type ChunkedPart, type CutBox } from './chunk-skin';
import { planBuilding, storeys, walkInBase, walkInFloor } from './plan';
import { SHADOW_ONLY_LAYER, shadowProxy } from '../shadow-casters';
import { lodLevel, shellGeometry } from './shell';
import { buildInteriors, fixedOf, NO_MODELS, type Modelled } from './interior';

export const KIT_MODEL = 'kit/building-kit';
/** Interior light strength at full night, in candela. */
const CAFE_CANDELA = 120;
/** Glass casts no shadow (it would black out rooms). */
const NO_SHADOW = new Set(['shopglass', 'glass']);

/** Base settings per kit material; texture sets come from the manifest by the same name. */
/**
 * `lazy`: the surface's textures download only when `Kit.wake` asks (the marina's timber is far from the
 * spawn: its 2 MB of maps stay out of the first download). Until then it draws flat in `base` colour.
 * `shade`: a colour the textures are multiplied by once loaded (darkens a set without re-authoring it).
 */
const SURFACES: Record<string, { tinted?: boolean; metal?: boolean; roughness?: number; offset?: boolean; lazy?: boolean; base?: number; shade?: number }> = {
  stucco: { tinted: true },
  plaster: {},
  concrete: {},
  roof: {},
  tile: { roughness: 0.6 },
  metal: { tinted: true, metal: true, roughness: 0.5 },
  sidewalk: {},
  grass: { roughness: 0.95 },
  // AmbientCG's asphalt read as pale, freshly swept concrete in the sun; shaded toward worn blacktop.
  asphalt: { offset: true, shade: 0x9c9c9c },
  sand: {},
  deck: { tinted: true, roughness: 0.92, lazy: true, base: 0x8c7a66 },
  piling: { tinted: true, roughness: 0.95, lazy: true, base: 0x6f5f50 },
};

/** The loaded kit: piece geometry and one shared material per kit surface. */
export class Kit {
  readonly materials = new Map<string, THREE.Material>();
  /** What shadow-only proxies wear: the shadow pass draws them with its own depth material, so this one is never shaded. */
  readonly shadowCasterMaterial = new THREE.MeshBasicNodeMaterial();
  private textures: THREE.Texture[] = [];
  /** Where the texture-set maps came from (shared there, so given back on dispose). */
  private assets: AssetLibrary | null = null;
  /** Lazy surfaces' texture loads, run once by `wake`. */
  private deferred = new Map<string, () => Promise<void>>();
  private woken = new Map<string, Promise<void>>();
  private disposed = false;
  /** 0 by day, 1 at night: drives the window glow. */
  readonly night = uniform(0);

  private constructor(readonly pieces: KitPieces) {}

  /** Resolves null when the asset build has no kit (dev without `pnpm assets`). */
  static async load(assets: AssetLibrary, profile: QualityProfile): Promise<Kit | null> {
    if (!assets.has(KIT_MODEL)) return null;
    const gltf = await assets.gltf(KIT_MODEL);
    gltf.scene.updateMatrixWorld(true);
    const pieces: KitPieces = new Map();
    for (const node of gltf.scene.children) {
      const parts = new Map<string, PiecePart>();
      node.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        parts.set((mesh.material as THREE.Material).name, toFloat(mesh.geometry, mesh.matrixWorld));
      });
      pieces.set(node.name, parts);
    }
    const kit = new Kit(pieces);
    await kit.loadMaterials(assets, profile);
    return kit;
  }

  private async loadMaterials(assets: AssetLibrary, profile: QualityProfile): Promise<void> {
    const size = profile.kitTextureSize;
    this.assets = assets;
    await Promise.all(
      Object.entries(SURFACES).map(async ([name, s]) => {
        const set = assets.material(name);
        const material = new THREE.MeshStandardNodeMaterial({ roughness: s.roughness ?? 1, metalness: s.metal ? 1 : 0, vertexColors: !!s.tinted });
        material.name = name;
        if (s.offset) Object.assign(material, { polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 });
        if (set) {
          const maps = assets.setMaps(set, size);
          const load = async (file: string | undefined, srgb: boolean): Promise<THREE.Texture | null> => {
            if (!file) return null;
            const t = await assets.setTexture(file, { srgb, tile: set.tile, anisotropy: profile.tier === 'low' ? 2 : 8 });
            if (this.disposed) assets.releaseTexture(t);
            else this.textures.push(t);
            return t;
          };
          const apply = async () => {
            const [map, normalMap, orm] = await Promise.all([load(maps.color, true), load(maps.normal, false), load(maps.orm, false)]);
            if (this.disposed) return;
            material.map = map;
            material.normalMap = normalMap;
            material.roughnessMap = orm;
            material.aoMap = orm;
            if (s.metal) material.metalnessMap = orm;
            material.color.set(s.shade ?? 0xffffff);
            material.needsUpdate = true;
          };
          if (s.lazy) {
            if (s.base !== undefined) material.color.set(s.base);
            this.deferred.set(name, apply);
          } else {
            await apply();
          }
        }
        this.materials.set(name, material);
      }),
    );
    // Opaque glass reflects the sky; at night some windows glow (vertex colour red = how bright).
    // The brightness also picks the bulb: mostly warm tungsten, some cool LED or TV light.
    const lit = vertexColor().r;
    const bulb = mix(color(0xffb566), color(0xcfe0ff), fract(lit.mul(13.7)).pow(3));
    const glow = bulb.mul(lit.mul(lit)).mul(this.night).mul(1.1);
    const glass = new THREE.MeshStandardNodeMaterial({ color: 0x55707c, roughness: 0.06, metalness: 0.35 });
    glass.emissiveNode = glow;
    glass.name = 'glass';
    this.materials.set('glass', glass);
    const shop = new THREE.MeshStandardNodeMaterial({ color: 0x9fb6bd, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false });
    shop.emissiveNode = glow.mul(0.35);
    shop.name = 'shopglass';
    this.materials.set('shopglass', shop);
    // Walk-in buildings' furniture: painted, lacquered and upholstered surfaces in vertex colour, with no textures (no
    // texture memory, nothing to download).
    const paint = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 });
    paint.name = 'paint';
    this.materials.set('paint', paint);
  }

  private shell?: THREE.MeshStandardNodeMaterial;

  /**
   * The far-LOD material: stucco tinted per building, with windows, floor lines and a storefront
   * band painted from the shell's per-vertex storeys, and a hashed share of windows lit at night.
   */
  shellMaterial(): THREE.Material {
    if (this.shell) return this.shell;
    const info = attribute<'vec4'>('shell', 'vec4');
    const [ground, floorH, roofH] = [info.x, info.y, info.z];
    const glass = step(float(1), info.w);
    const seed = fract(info.w);
    const t = uv();
    const along = t.x.div(3);
    const level = t.y.sub(ground).div(floorH);
    const upper = step(ground, t.y).mul(step(t.y, roofH));
    // Punched windows take about half a module; curtain walls nearly all of it.
    const halfW = mix(float(0.24), float(0.46), glass);
    const halfH = mix(float(0.25), float(0.38), glass);
    const upperWin = step(abs(fract(along).sub(0.5)), halfW).mul(step(abs(fract(level).sub(0.55)), halfH)).mul(upper);
    // Ground floor: a storefront or lobby band of glass between the bulkhead and the sign band.
    const groundWin = step(abs(fract(along).sub(0.5)), float(0.43)).mul(step(ground.mul(0.11), t.y)).mul(step(t.y, ground.mul(0.71)));
    const win = upperWin.add(groundWin).min(1);
    const roof = step(float(0.5), normalWorld.y);
    const wall = vertexColor().mul(0.74);
    const glassColor = color(0x4d6873);
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.85, metalness: 0 });
    m.colorNode = mix(mix(wall, glassColor, win), color(0x8b8a86), roof);
    m.roughnessNode = mix(float(0.85), float(0.15), win);
    // Same rule as the kit's glass: a share of windows lit, each at its own brightness (0.55 to 1,
    // squared) and mostly warm bulbs with some cool LED or TV light.
    const id = floor(along).add(floor(level).mul(57.3)).add(seed.mul(911));
    const lit = step(hash(id), mix(float(0.4), float(0.55), glass));
    const brightness = hash(id.add(17.1)).mul(0.45).add(0.55);
    const bulb = mix(color(0xffb566), color(0xcfe0ff), hash(id.add(3.7)).pow(3));
    m.emissiveNode = bulb.mul(brightness.mul(brightness)).mul(upperWin).mul(lit).mul(this.night).mul(1.1).mul(float(1).sub(roof));
    m.name = 'shell';
    this.shell = m;
    this.materials.set('shell', m);
    return m;
  }

  /** Starts a lazy surface's texture download (once); resolves when its maps are on the material. */
  wake(name: string): Promise<void> {
    let job = this.woken.get(name);
    if (!job) {
      job = (this.deferred.get(name)?.() ?? Promise.resolve()).catch((e: unknown) => console.warn(`kit surface ${name} failed to load`, e));
      this.woken.set(name, job);
    }
    return job;
  }

  material(name: string): THREE.Material {
    const m = this.materials.get(name);
    if (!m) throw new Error(`no kit material "${name}"`);
    return m;
  }

  /**
   * A kit surface with vertex colours on, for the walk-in interiors' painted walls and wood-toned floors: the same
   * textures (no new texture memory), one more shader. Disposed with the kit.
   */
  roomMaterial(name: 'plaster' | 'tile'): THREE.Material {
    const key = `room-${name}`;
    let m = this.materials.get(key);
    if (!m) {
      m = (this.material(name) as THREE.MeshStandardNodeMaterial).clone();
      m.vertexColors = true;
      m.name = key;
      this.materials.set(key, m);
    }
    return m;
  }

  /** Stucco tinted to a building's colour, for debris and rubble from it. */
  debrisMaterial(tint: number): THREE.Material {
    const base = this.materials.get('stucco') as THREE.MeshStandardNodeMaterial;
    const m = new THREE.MeshStandardNodeMaterial({ map: base.map, normalMap: base.normalMap, roughnessMap: base.roughnessMap, roughness: 1 });
    m.color.setRGB(...hexToLinear(tint), THREE.LinearSRGBColorSpace);
    return m;
  }

  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.textures) this.assets?.releaseTexture(t);
    for (const m of this.materials.values()) m.dispose();
    this.shadowCasterMaterial.dispose();
  }
}

/** Kit glTF geometry is quantized by meshopt; bake its node transform into plain float arrays. */
function toFloat(geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): PiecePart {
  const pos = geometry.getAttribute('position');
  const nrm = geometry.getAttribute('normal');
  const uv = geometry.getAttribute('uv');
  const normalMatrix = new THREE.Matrix3().getNormalMatrix(matrix);
  const v = new THREE.Vector3();
  const position = new Float32Array(pos.count * 3);
  const normal = new Float32Array(pos.count * 3);
  const uvs = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i).applyMatrix4(matrix).toArray(position, i * 3);
    v.fromBufferAttribute(nrm, i).applyMatrix3(normalMatrix).normalize().toArray(normal, i * 3);
    uvs[i * 2] = uv.getX(i);
    uvs[i * 2 + 1] = uv.getY(i);
  }
  const index = geometry.index ? Array.from(geometry.index.array) : Array.from({ length: pos.count }, (_, i) => i);
  return { position, normal, uv: uvs, index };
}

function geometryFrom(part: MergedPart): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(part.color, 3));
  g.setIndex(new THREE.BufferAttribute(part.index, 1));
  g.computeBoundingSphere();
  return g;
}

function meshes(group: THREE.Group, kit: Kit, parts: Map<string, MergedPart>, geometries: THREE.BufferGeometry[]): void {
  for (const [name, part] of parts) {
    const g = geometryFrom(part);
    geometries.push(g);
    const mesh = new THREE.Mesh(g, kit.material(name));
    mesh.name = `kit:${name}`;
    // Glass casts no shadow (it would black out rooms), and transparent shop glass draws last.
    mesh.castShadow = !NO_SHADOW.has(name);
    mesh.receiveShadow = true;
    if (name === 'shopglass') mesh.renderOrder = 1;
    group.add(mesh);
  }
}

/**
 * Every non-destructible building in the layout, merged into one mesh per kit material
 * (about ten draw calls for the whole block, plus shadows).
 */
export function buildCity(kit: Kit, layout: BlockLayout, lod: { distance: number } = { distance: Infinity }, lower: ReadonlySet<string> = new Set(), stairs: ReadonlyMap<string, Stairwell> = new Map()): { group: THREE.Group; triangles: number; dispose(): void; update(distance: number): void } {
  const group = new THREE.Group();
  group.name = 'kit-city';
  // Walk-in buildings (Lantern Point's mansions) and bespoke ones draw themselves. An intact tower is drawn whole here,
  // like any other building; a damaged one only up to its destructible floors (`lower`), which a ChunkSkin draws.
  const buildings = layout.buildings.filter((b) => (!b.destructible || walkInBase(b) > 0) && !b.open && !b.bespoke);
  const slices = new Map<string, readonly [number, number]>();
  for (const b of buildings) if (lower.has(b.id)) slices.set(b.id, [0, walkInFloor(b)]);
  // An intact tower's stair comes out on its roof: its roof units keep clear of the bulkhead (as its ChunkSkin's do when
  // it is damaged), and the opening is cut out of the kit's roof deck. The bulkhead itself is drawn with its rooms.
  const holes: CutBox[] = [];
  const placements = buildings.flatMap((b) => {
    const w = stairs.get(b.id);
    const all = planBuilding(b, layout, w ? [w.shaft] : []);
    const cut = slices.get(b.id);
    if (w?.roof && !cut) {
      const roof = storeys(b.h).roof;
      holes.push({ x0: w.hole.x0, x1: w.hole.x1, y0: roof - 0.35, y1: roof + 0.03, z0: w.hole.z0, z1: w.hole.z1 });
    }
    return cut ? all.filter((p) => p.y < cut[1] - 0.01) : all;
  });
  const parts = new Map([...assemble(kit.pieces, placements)].map(([name, part]) => [name, cutOut(part, holes)] as const));
  const geometries: THREE.BufferGeometry[] = [];
  const full = new THREE.Group();
  full.name = 'kit-city:full';
  meshes(full, kit, parts, geometries);
  // The shadow pass ignores materials: one merged proxy casts for every kit surface in the cell.
  for (const m of full.children) (m as THREE.Mesh).castShadow = false;
  const proxy = shadowProxy([...parts].filter(([name]) => !NO_SHADOW.has(name)).map(([, p]) => p), kit.shadowCasterMaterial);
  geometries.push(proxy.geometry);
  full.add(proxy);
  group.add(full);
  let triangles = 0;
  for (const p of parts.values()) triangles += p.index.length / 3;
  // The far level: one box per building, built up front (it is tiny) and swapped in by distance.
  const sg = shellGeometry(layout, buildings, slices);
  // A cell with no such building has no far level: an empty mesh would still count as a geometry once drawn, and whether
  // it was drawn at a given moment made the streaming memory check's reloads differ by one per empty cell.
  let shell: THREE.Mesh | null = null;
  if (sg.index.length > 0) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(sg.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(sg.normal, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(sg.uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(sg.color, 3));
    g.setAttribute('shell', new THREE.BufferAttribute(sg.shell, 4));
    g.setIndex(new THREE.BufferAttribute(sg.index, 1));
    g.computeBoundingSphere();
    geometries.push(g);
    shell = new THREE.Mesh(g, kit.shellMaterial());
    shell.name = 'kit-city:shell';
    shell.castShadow = true;
    shell.receiveShadow = true;
    shell.visible = false;
    group.add(shell);
  }
  let level: 0 | 1 = 0;
  return {
    group,
    triangles,
    dispose: () => geometries.forEach((x) => x.dispose()),
    update(distance: number) {
      level = lodLevel(level, distance, lod.distance);
      full.visible = level === 0;
      if (shell) shell.visible = level === 1;
    },
  };
}

interface SkinPart {
  part: ChunkedPart;
  geometry: THREE.BufferGeometry;
  index: THREE.BufferAttribute;
  mesh: THREE.Mesh;
}

/** How near (m, from the camera to a building's footprint) each tier draws a walk-in building's rooms. */
export const INTERIOR_RANGE = { low: 28, medium: 48, high: 72 } as const;

/**
 * Walk-in, destructible buildings drawn from kit pieces cut along their destruction chunks, with their rooms inside
 * (kit/interior.ts): one per streaming cell, holding that cell's destructible buildings. An intact tower is drawn whole
 * by the kit city; here it has only its rooms, drawn one storey round the camera's when the camera is inside it, and its
 * lobby when the camera is near (`chunked` lists the buildings whose walls are cut here). When chunks fall, their
 * triangles drop out of the index buffers (the shell's, the floors, ceilings, partitions and furniture they hold), and
 * cut faces get a concrete core.
 *
 * Far away (the cell's LOD), an intact building is one shell box like the kit city's; a damaged one keeps drawing its
 * chunks so its breach shows from afar. Rooms draw only within INTERIOR_RANGE of the camera.
 */
export class ChunkSkin {
  readonly group = new THREE.Group();
  private parts: SkinPart[] = [];
  private interior: SkinPart[] = [];
  private caps: Caps;
  private capPart: SkinPart;
  private geometries: THREE.BufferGeometry[] = [];
  /** The sun's shadow draw for every casting part at once (see buildShadowSkin). */
  private shadow: { geometry: THREE.BufferGeometry; index: THREE.BufferAttribute; mesh: THREE.Mesh; casters: { part: SkinPart; base: number }[] } | null = null;
  private shell: { mesh: THREE.Mesh; index: THREE.BufferAttribute; full: Uint32Array } | null = null;
  /** The buildings drawn here, by their index among the layout's destructible buildings. */
  readonly buildings: readonly DestructibleBuilding[];
  private ids: Set<number>;
  /** A warm light inside each building at night; it dims as the building comes down. */
  private lights: { light: THREE.PointLight; building: DestructibleBuilding }[] = [];
  private night = 0;
  private level: 0 | 1 = 0;
  /** Buildings whose rooms are drawn (near the camera), by index. */
  private inside = new Set<number>();
  /** Buildings with chunks down, by index (worked out on refresh). */
  private damaged = new Set<number>();
  /** The buildings with a far-level box (street walk-ins), in the box order. */
  private shelled: readonly DestructibleBuilding[] = [];
  /** Buildings whose walls are cut into chunks here (street walk-ins and damaged towers), by index. */
  private chunked: Set<number>;
  /** The storey the camera is in, by building index, for the buildings it is inside (or -1: near, outside). */
  private storeyOf = new Map<number, number>();

  constructor(kit: Kit, layout: BlockLayout, private destruction: Destruction, buildings: readonly DestructibleBuilding[], private lod: { distance: number } = { distance: Infinity }, private interiorRange = Infinity, chunked: (b: DestructibleBuilding) => boolean = () => true, furnitureShadows = true, modelled: Modelled = NO_MODELS) {
    this.group.name = 'kit-destructible';
    this.buildings = buildings;
    this.ids = new Set(buildings.map((b) => b.index));
    const cut = buildings.filter(chunked);
    this.chunked = new Set(cut.map((b) => b.index));
    // A tower's upper floors only: its storeys below them are drawn whole with the kit city (buildCity's `lower`).
    const placements = cut.flatMap((b) => planBuilding(b.footprint, layout, b.plan.stairwell ? [b.plan.stairwell.shaft] : []).filter((p) => p.y >= b.ground - 0.01));
    const chunks = buildings.flatMap((b) => destruction.chunks.slice(b.first, b.first + b.count));
    // The kit's triangles belong to the exterior walls, the parapet and the roof; floors and partitions are drawn by
    // the interior builder.
    const outer = chunks.filter((c) => (c.kind === 'wall' || c.kind === 'roof') && this.chunked.has(destruction.buildingOf(c.id).index));
    const shell = assemble(kit.pieces, placements.filter((p) => !p.interior));
    // The kit's roof deck is whole; the stairwell's opening through it is cut out of the drawing (as the chunks leave it out).
    const roofHoles = cut.flatMap((b) => (b.plan.stairwell?.roof ? [{ hole: b.plan.stairwell.hole, roof: b.plan.storeys.roof }] : []));
    const inHole = (x: number, y: number, z: number): boolean => roofHoles.some((r) => x > r.hole.x0 && x < r.hole.x1 && z > r.hole.z0 && z < r.hole.z1 && y > r.roof - 0.32 && y < r.roof + 0.02);
    for (const [name, merged] of shell) this.parts.push(this.add(kit.material(name), chunkPart(merged, outer, inHole), name, true));
    // Fixed dressing (the café's counter and tables) never falls.
    const inside = assemble(kit.pieces, placements.filter((p) => p.interior));
    meshes(this.group, kit, inside, this.geometries);
    // Furniture and floors (everything but the plaster walls and ceilings) cast shadows only on Medium and up: on Low the
    // sun's shadow pass would draw every room's furniture a second time, for shadows that only fall through windows.
    for (const [name, part] of buildInteriors(buildings, chunks, { ...modelled, lean: !furnitureShadows })) this.interior.push(this.add(name === 'plaster' || name === 'tile' ? kit.roomMaterial(name) : kit.material(name), part, `room-${name}`, furnitureShadows || name === 'plaster'));
    this.caps = buildCaps(chunks.filter((c) => c.kind !== 'partition' && this.chunked.has(destruction.buildingOf(c.id).index)));
    // Only faces that are real cuts (something touches across them) need a core cap.
    const keep = this.caps.part.keys.map((k) => (this.caps.across.get(k)?.length ?? 0) > 0);
    const filtered: ChunkedPart = { vertices: this.caps.part.vertices, keys: [], start: [], count: [] };
    keep.forEach((ok, i) => {
      if (!ok) return;
      filtered.keys.push(this.caps.part.keys[i]!);
      filtered.start.push(this.caps.part.start[i]!);
      filtered.count.push(this.caps.part.count[i]!);
    });
    this.capPart = this.add(kit.material('concrete'), filtered, 'cap', true);
    this.group.userData.realRooms = true;
    for (const b of buildings) {
      const light = new THREE.PointLight(0xffc690, 0, Math.max(b.footprint.w, b.footprint.d) * 1.2, 2);
      // In a damaged tower, on its first destructible floor; otherwise in the street floor (a tower's lobby).
      light.position.set(b.footprint.x, b.ground > 0 && this.chunked.has(b.index) ? b.ground + 2.2 : storeys(b.footprint.h).ground - 1.3, b.footprint.z);
      // Point lights may come and go freely: the scene's light pool (light-pool.ts) only ever draws its fixed slots.
      this.group.add(light);
      this.lights.push({ light, building: b });
    }
    // The far level: a shell box per building, drawn only for the intact ones. (A tower drawn here is damaged: an intact
    // one is the kit city's.)
    this.shelled = cut.filter((b) => b.ground === 0);
    if (Number.isFinite(lod.distance) && this.shelled.length) {
      const sg = shellGeometry(layout, this.shelled.map((b) => b.footprint));
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(sg.position, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(sg.normal, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(sg.uv, 2));
      g.setAttribute('color', new THREE.BufferAttribute(sg.color, 3));
      g.setAttribute('shell', new THREE.BufferAttribute(sg.shell, 4));
      const index = new THREE.BufferAttribute(new Uint32Array(sg.index.length), 1);
      g.setIndex(index);
      g.computeBoundingSphere();
      this.geometries.push(g);
      const mesh = new THREE.Mesh(g, kit.shellMaterial());
      mesh.name = 'kit-destructible:shell';
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.visible = false;
      this.group.add(mesh);
      this.shell = { mesh, index, full: sg.index };
    }
    this.buildShadowSkin(kit);
    this.refresh();
  }

  /**
   * Every part that casts a sun shadow (walls, roof, floors, caps) is a draw in the shadow pass, a dozen materials a
   * cell. The shadow pass uses one depth material, so one position-only mesh on the shadow-only layer casts for all of
   * them, and the parts stop casting. Its index is rebuilt from the parts' own after each write, so a fallen chunk
   * leaves its shadow with it.
   */
  private buildShadowSkin(kit: Kit): void {
    const casters = [...this.parts, ...this.interior, this.capPart].filter((p) => p.mesh.castShadow);
    if (!casters.length) return;
    let vertices = 0;
    for (const c of casters) vertices += c.part.vertices.length / VERTEX_STRIDE;
    const position = new Float32Array(vertices * 3);
    const entries: { part: SkinPart; base: number }[] = [];
    let base = 0;
    for (const c of casters) {
      const v = c.part.vertices;
      for (let i = 0, n = v.length / VERTEX_STRIDE; i < n; i++) {
        position[(base + i) * 3] = v[i * VERTEX_STRIDE]!;
        position[(base + i) * 3 + 1] = v[i * VERTEX_STRIDE + 1]!;
        position[(base + i) * 3 + 2] = v[i * VERTEX_STRIDE + 2]!;
      }
      entries.push({ part: c, base });
      base += v.length / VERTEX_STRIDE;
      c.mesh.castShadow = false;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    const index = new THREE.BufferAttribute(new Uint32Array(vertices), 1);
    geometry.setIndex(index);
    geometry.setDrawRange(0, 0);
    // The sphere of every vertex, which the standing ones never leave: the shadow camera culls the cell like any mesh.
    geometry.computeBoundingSphere();
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, kit.shadowCasterMaterial);
    mesh.name = 'kit-chunks:shadow';
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    mesh.layers.set(SHADOW_ONLY_LAYER);
    this.group.add(mesh);
    this.shadow = { geometry, index, mesh, casters: entries };
  }

  /** Re-packs the shadow mesh's index from what each casting part draws now. Call after the parts are written. */
  private writeShadow(): void {
    const s = this.shadow;
    if (!s) return;
    const out = s.index.array as Uint32Array;
    let o = 0;
    for (const { part, base } of s.casters) {
      const n = part.geometry.drawRange.count;
      if (!Number.isFinite(n) || n <= 0 || !part.mesh.visible) continue;
      const from = part.index.array as Uint32Array;
      for (let i = 0; i < n; i++) out[o++] = from[i]! + base;
    }
    s.index.needsUpdate = true;
    s.geometry.setDrawRange(0, o);
    s.mesh.visible = o > 0;
  }

  private add(material: THREE.Material, part: ChunkedPart, name: string, shadow: boolean): SkinPart {
    const geometry = new THREE.BufferGeometry();
    const buffer = new THREE.InterleavedBuffer(part.vertices, VERTEX_STRIDE);
    geometry.setAttribute('position', new THREE.InterleavedBufferAttribute(buffer, 3, 0));
    geometry.setAttribute('normal', new THREE.InterleavedBufferAttribute(buffer, 3, 3));
    geometry.setAttribute('uv', new THREE.InterleavedBufferAttribute(buffer, 2, 6));
    geometry.setAttribute('color', new THREE.InterleavedBufferAttribute(buffer, 3, 8));
    const index = new THREE.BufferAttribute(new Uint32Array(part.vertices.length / VERTEX_STRIDE), 1);
    geometry.setIndex(index);
    // Three vertices a triangle, in order: the index only picks which triangles draw (glass-view reads this).
    geometry.userData.soup = true;
    geometry.computeBoundingSphere();
    this.geometries.push(geometry);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.name = `kit-chunks:${name}`;
    mesh.castShadow = shadow && name !== 'shopglass' && name !== 'glass';
    mesh.receiveShadow = true;
    if (name === 'shopglass') mesh.renderOrder = 1;
    this.group.add(mesh);
    return { part, geometry, index, mesh };
  }

  /** Whether this skin draws a building (by its index among the destructible buildings). */
  has(index: number): boolean {
    return this.ids.has(index);
  }

  setNight(night: number): void {
    if (Math.abs(night - this.night) < 0.01) return;
    this.night = night;
    this.updateLights();
  }

  private updateLights(): void {
    for (const { light, building } of this.lights) {
      const standing = 1 - this.destruction.downIn(building) / Math.max(1, building.count);
      light.intensity = this.level === 0 ? CAFE_CANDELA * this.night * Math.max(0, standing * 2 - 1) : 0;
    }
  }

  /** Picks the level of detail from the camera's distance to the cell (the streamer calls this). */
  update(distance: number): void {
    const level = lodLevel(this.level, distance, this.lod.distance);
    if (level === this.level) return;
    this.level = level;
    this.refresh();
  }

  /** Draws the rooms of the buildings near the camera. Cheap when nothing changes; call every frame or so. */
  view(x: number, y: number, z: number): void {
    const near = new Set<number>();
    const storeyOf = new Map<number, number>();
    if (this.level === 0) {
      for (const b of this.buildings) {
        const f = b.footprint;
        const flat = Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2));
        const range = this.interiorRange + (this.inside.has(b.index) || this.storeyOf.has(b.index) ? 4 : 0);
        if (b.ground > 0) {
          // A tower: its lobby when near, and the storeys round the camera's when the camera is inside.
          const r = b.plan.inner;
          const lv = b.plan.levels;
          // Up on the roof (the camera over the bulkhead too) counts as the top storey, whose stair comes up through it.
          const top = b.plan.stairwell?.roof ? b.plan.stairwell.bulkheadTop + 4 : b.plan.storeys.roof;
          if (x > r.x0 - 0.2 && x < r.x1 + 0.2 && z > r.z0 - 0.2 && z < r.z1 + 0.2 && y > -1 && y < top) {
            let storey = 0;
            while (storey + 1 < lv.length && y >= lv[storey + 1]!.floor) storey++;
            storeyOf.set(b.index, storey);
          } else if (flat < range && y < lv[1]!.floor + 6) storeyOf.set(b.index, -1);
          // A damaged tower's cut upper floors show their rooms through the breach: how far the camera is from them, height included.
          if (!this.chunked.has(b.index)) continue;
        }
        const dy = b.ground > 0 ? Math.max(0, b.ground - y, y - f.h) : 0;
        if (Math.hypot(flat, dy) < range) near.add(b.index);
      }
    }
    const sameNear = near.size === this.inside.size && [...near].every((i) => this.inside.has(i));
    const sameStoreys = storeyOf.size === this.storeyOf.size && [...storeyOf].every(([i, s]) => this.storeyOf.get(i) === s);
    if (sameNear && sameStoreys) return;
    this.inside = near;
    this.storeyOf = storeyOf;
    this.writeInterior();
  }

  /** The buildings (layout ids) whose street-floor rooms are drawn now: their storefronts' painted rooms hide. */
  nearIds(out: Set<string>): void {
    for (const b of this.buildings) if (b.ground === 0 ? this.inside.has(b.index) : this.storeyShows(b.index, 0)) out.add(b.id);
  }

  /** Whether storey `storey` of a tower shows: round the camera's storey when it is inside, the lobby when it is near. */
  private storeyShows(index: number, storey: number): boolean {
    const at = this.storeyOf.get(index);
    if (at === undefined) return false;
    return at < 0 ? storey === 0 : Math.abs(storey - at) <= 1;
  }

  /** Re-derives what is drawn from the destruction state. Call after chunks fall or a building is restored. */
  refresh(): void {
    this.damaged.clear();
    for (const b of this.buildings) if (this.destruction.downIn(b) > 0) this.damaged.add(b.index);
    this.updateLights();
    const d = this.destruction;
    const near = this.level === 0;
    const alive = (id: number) => d.isAlive(id) && (near || this.damaged.has(d.buildingOf(id).index));
    for (const p of this.parts) this.write(p, alive);
    this.write(this.capPart, (key) => alive(Math.floor(key / 6)) && (this.caps.across.get(key) ?? []).every((o) => !d.isAlive(o)));
    this.writeInterior();
    if (this.shell) {
      this.shell.mesh.visible = !near;
      // Each building's box is 30 indices, in order.
      const out = this.shell.index.array as Uint32Array;
      let n = 0;
      this.shelled.forEach((b, i) => {
        if (this.damaged.has(b.index)) return;
        out.set(this.shell!.full.subarray(i * 30, i * 30 + 30), n);
        n += 30;
      });
      this.shell.index.needsUpdate = true;
      this.shell.mesh.geometry.setDrawRange(0, n);
    }
  }

  private writeInterior(): void {
    const d = this.destruction;
    const buried = new Map<number, boolean>();
    const isBuried = (index: number): boolean => {
      let b = buried.get(index);
      if (b === undefined) buried.set(index, (b = d.mound(d.buildings[index]!) !== null));
      return b;
    };
    const visible = (key: number) => {
      if (key < 0) {
        // A storey that never falls (fixedKey): a low-rise building's street floor, or a tower's fixed storeys.
        const { building: index, storey } = fixedOf(key);
        const b = d.buildings[index]!;
        if (b.ground === 0) return this.inside.has(index) && !isBuried(index);
        // A tower's floor under its destructible part is buried under its collapse mound once the floors above have
        // come down on it, and shows from anywhere while they are cut here (the kit block below it has no top).
        if (storey === b.plan.base) {
          if (isBuried(index)) return false;
          if (this.chunked.has(index) && (this.inside.has(index) || this.damaged.has(index))) return true;
        }
        return this.storeyShows(index, storey);
      }
      // Otherwise the chunk the surface belongs to.
      if (!d.isAlive(key)) return false;
      const index = d.buildingOf(key).index;
      if (this.inside.has(index)) return true;
      const b = d.buildings[index]!;
      if (b.ground === 0) return false;
      // An intact tower's roof bulkhead stands out on its roof, over the kit city's: it shows whenever the cell is near.
      const c = d.chunks[key]!;
      if (this.level === 0 && c.kind === 'partition' && c.y - c.hy >= b.plan.storeys.roof - 0.01) return true;
      // Its upper rooms (behind the kit city's walls): only round the camera inside it.
      return this.storeyShows(index, c.storey);
    };
    for (const p of this.interior) this.write(p, visible);
    this.writeShadow();
  }

  private write(p: SkinPart, visible: (key: number) => boolean): void {
    const n = compactIndex(p.part, visible, p.index.array as Uint32Array);
    p.index.needsUpdate = true;
    p.geometry.setDrawRange(0, n);
    p.mesh.visible = n > 0;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
  }
}
