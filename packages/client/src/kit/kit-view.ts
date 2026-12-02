import * as THREE from 'three/webgpu';
import { abs, attribute, color, float, floor, fract, hash, mix, normalWorld, step, uniform, uv, vertexColor } from 'three/tsl';
import type { BlockLayout, Destruction } from '@game/shared';
import type { AssetLibrary } from '../assets';
import type { QualityProfile } from '../quality';
import { assemble, hexToLinear, type KitPieces, type MergedPart, type PiecePart } from './assemble';
import { buildCaps, chunkPart, compactIndex, VERTEX_STRIDE, type Caps, type ChunkedPart } from './chunk-skin';
import { planBuilding, storeys } from './plan';
import { shadowProxy } from '../shadow-casters';
import { lodLevel, shellGeometry } from './shell';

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
export function buildCity(kit: Kit, layout: BlockLayout, lod: { distance: number } = { distance: Infinity }): { group: THREE.Group; triangles: number; dispose(): void; update(distance: number): void } {
  const group = new THREE.Group();
  group.name = 'kit-city';
  // Walk-in buildings (Lantern Point's mansions) and bespoke ones draw themselves.
  const buildings = layout.buildings.filter((b) => !b.destructible && !b.open && !b.bespoke);
  const placements = buildings.flatMap((b) => planBuilding(b, layout));
  const parts = assemble(kit.pieces, placements);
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
  const sg = shellGeometry(layout, buildings);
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
}

/**
 * The destructible buildings drawn from kit pieces, cut along their destruction chunks.
 * When chunks fall, their triangles drop out of the index buffer and cut faces get a concrete core.
 */
export class ChunkSkin {
  readonly group = new THREE.Group();
  private parts: SkinPart[] = [];
  private caps: Caps;
  private capPart: SkinPart;
  private geometries: THREE.BufferGeometry[] = [];
  readonly debris: THREE.Material;
  readonly rubble: THREE.Material;
  /** A warm light inside each destructible building at night; it dims as the building comes down. */
  private lights: { light: THREE.PointLight; chunks: number[] }[] = [];
  private night = 0;

  constructor(kit: Kit, layout: BlockLayout, private destruction: Destruction) {
    this.group.name = 'kit-destructible';
    const buildings = layout.buildings.filter((b) => b.destructible);
    const placements = buildings.flatMap((b) => planBuilding(b, layout));
    const shell = assemble(kit.pieces, placements.filter((p) => !p.interior));
    const chunks = destruction.chunks;
    for (const [name, merged] of shell) this.parts.push(this.add(kit.material(name), chunkPart(merged, chunks), name));
    // Interior dressing never falls.
    const inside = assemble(kit.pieces, placements.filter((p) => p.interior));
    meshes(this.group, kit, inside, this.geometries);
    this.caps = buildCaps(chunks);
    // Only faces that are real cuts (something touches across them) need a core cap.
    const keep = this.caps.part.keys.map((k) => (this.caps.across.get(k)?.length ?? 0) > 0);
    const filtered: ChunkedPart = { vertices: this.caps.part.vertices, keys: [], start: [], count: [] };
    keep.forEach((ok, i) => {
      if (!ok) return;
      filtered.keys.push(this.caps.part.keys[i]!);
      filtered.start.push(this.caps.part.start[i]!);
      filtered.count.push(this.caps.part.count[i]!);
    });
    this.capPart = this.add(kit.material('concrete'), filtered, 'cap');
    const tint = buildings[0] ? planBuilding(buildings[0], layout)[0]?.tint ?? 0xffffff : 0xffffff;
    this.debris = kit.debrisMaterial(tint);
    this.rubble = kit.material('concrete');
    for (const b of buildings) {
      const light = new THREE.PointLight(0xffc690, 0, Math.max(b.w, b.d) * 1.2, 2);
      light.position.set(b.x, storeys(b.h).roof - 1.3, b.z);
      // Always in the scene so the light count (and so every shader) never changes; only intensity moves.
      this.group.add(light);
      this.lights.push({ light, chunks: destruction.chunks.filter((c) => c.building === b.id).map((c) => c.id) });
    }
    this.refresh();
  }

  private add(material: THREE.Material, part: ChunkedPart, name: string): SkinPart {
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
    mesh.castShadow = name !== 'shopglass' && name !== 'glass';
    mesh.receiveShadow = true;
    if (name === 'shopglass') mesh.renderOrder = 1;
    this.group.add(mesh);
    return { part, geometry, index };
  }

  setNight(night: number): void {
    if (Math.abs(night - this.night) < 0.01) return;
    this.night = night;
    this.updateLights();
  }

  private updateLights(): void {
    for (const { light, chunks } of this.lights) {
      const standing = chunks.filter((id) => this.destruction.isAlive(id)).length / Math.max(1, chunks.length);
      light.intensity = CAFE_CANDELA * this.night * Math.max(0, standing * 2 - 1);
    }
  }

  /** Re-derives what is drawn from the destruction state. Call after chunks fall. */
  refresh(): void {
    this.updateLights();
    const alive = (id: number) => this.destruction.isAlive(id);
    for (const p of this.parts) this.write(p, alive);
    this.write(this.capPart, (key) => alive(Math.floor(key / 6)) && (this.caps.across.get(key) ?? []).every((o) => !alive(o)));
  }

  private write(p: SkinPart, visible: (key: number) => boolean): void {
    const n = compactIndex(p.part, visible, p.index.array as Uint32Array);
    p.index.needsUpdate = true;
    p.geometry.setDrawRange(0, n);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.debris.dispose();
  }
}
