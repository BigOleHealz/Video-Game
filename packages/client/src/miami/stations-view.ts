import * as THREE from 'three/webgpu';
import { attribute, float, instancedDynamicBufferAttribute, luminance, mix, positionGeometry, step, texture, uv, vec3, vec4 } from 'three/tsl';
import { miamiGroundY } from '@game/shared';
import { MIAMI_STATIONS, stationWorld, type MiamiStation } from '@game/shared/miami-stations';
import type { AssetLibrary } from '../assets';
import { LIFEGUARD_MODEL } from '../beach-view';

/**
 * South Beach's lifeguard stations (#1447, shared world/miami/stations.ts): the one reused stand (props/beach/
 * lifeguard-tower, the Harbor Key beach's) instanced at all ten stations, each in its own paint.
 *
 * The stand's three timber parts (the hut, the handrails, the deck with its stair and stilts) are merged into one
 * geometry with a part number a vertex, drawn by one material that samples each part's own maps: so all ten stands'
 * timber is one draw (the ticket's "one extra draw for all ten"). Each part keeps its wood grain as shade (the texture's
 * luminance over its mean) and takes its colour from the instance's paint (three colours an instance, and a flag for
 * the 12th Street rainbow: six bands up the hut). Medium up adds the window glass (a second draw: it's transparent);
 * the flag is left out (a third draw for a few pixels).
 *
 * Only the stations within reach of the camera are in the mesh (about three at a time, ~200 m apart). Fetched once the
 * camera first comes near a station; freed with the Miami view (dispose: its merged geometry, its material, the
 * instanced meshes; the model's own geometry, textures and glass material are the asset library's).
 */

/** The model's timber parts by node name, in part-number order. */
const TIMBER = ['base3', 'base2', 'base1'] as const;
/** part 0 hut, 1 rails, 2 frame. */
type Part = 0 | 1 | 2;

/**
 * Each timber texture's mean linear luminance (measured off the source's 1024 px maps): its grain divided by this
 * shades the paint about 1, so a station reads as its record's colour.
 */
const MEAN_LUMINANCE = [0.197, 0.225, 0.158] as const;

/** How far (m) from the camera a station is drawn: Low a little nearer. */
const REACH = { low: 220, other: 380 } as const;
/** The model is fetched once the camera is within the reach plus this (m) of a station. */
const FETCH_MARGIN = 120;
/** Numbers an instance's paint takes: hut, rails and frame (rgb each), then the stripes flag. */
const PAINT_STRIDE = 10;

/** A station's world matrix: its feet on Miami's ground, turned and scaled. */
export function stationMatrix(s: MiamiStation, out = new THREE.Matrix4()): THREE.Matrix4 {
  const w = stationWorld(s);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
  return out.compose(new THREE.Vector3(w.x, miamiGroundY(w.x, w.z), w.z), q, new THREE.Vector3(s.scale, s.scale, s.scale));
}

/**
 * The timber parts as one float geometry in the model's frame (each part's node transform and its map's uv transform
 * baked in: built models keep positions quantised with the scale on the node), with `part` (0..2) a vertex, and the
 * hut's height range there (for the rainbow's bands).
 */
export function mergeTimber(parts: readonly { mesh: THREE.Mesh; part: Part }[]): { geometry: THREE.BufferGeometry; hutY: [number, number] } {
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const part: number[] = [];
  const idx: number[] = [];
  let hutLo = Infinity;
  let hutHi = -Infinity;
  const v = new THREE.Vector3();
  const t = new THREE.Vector2();
  const identity = new THREE.Matrix3();
  for (const { mesh, part: k } of parts) {
    const g = mesh.geometry;
    const m = mesh.matrixWorld;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const u = g.getAttribute('uv');
    const map = (mesh.material as THREE.MeshStandardMaterial).map;
    map?.updateMatrix();
    const transformUv = map && !map.matrix.equals(identity) ? map.matrix : null;
    const base = pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      v.set(p.getX(i), p.getY(i), p.getZ(i)).applyMatrix4(m);
      pos.push(v.x, v.y, v.z);
      if (k === 0) [hutLo, hutHi] = [Math.min(hutLo, v.y), Math.max(hutHi, v.y)];
      if (n) {
        v.set(n.getX(i), n.getY(i), n.getZ(i)).applyMatrix3(nm).normalize();
        nor.push(v.x, v.y, v.z);
      } else nor.push(0, 1, 0);
      if (u) {
        t.set(u.getX(i), u.getY(i));
        if (transformUv) t.applyMatrix3(transformUv);
        uvs.push(t.x, t.y);
      } else uvs.push(0, 0);
      part.push(k);
    }
    const index = g.getIndex();
    if (index) for (let i = 0; i < index.count; i++) idx.push(base + index.getX(i));
    else for (let i = 0; i < p.count; i++) idx.push(base + i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute('part', new THREE.Float32BufferAttribute(part, 1));
  geometry.setIndex(idx);
  return { geometry, hutY: [hutLo, hutHi] };
}

export class StationsView {
  readonly group = new THREE.Group();
  private timber: THREE.InstancedMesh | null = null;
  private glass: { mesh: THREE.InstancedMesh; local: THREE.Matrix4 } | null = null;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  /** Each instance's paint (PAINT_STRIDE numbers), one buffer the material reads per instance. */
  private paint: THREE.InstancedInterleavedBuffer | null = null;
  private requested = false;
  private disposed = false;
  private readonly reach: number;
  /** The stations' world centres (worked out once). */
  private readonly at: readonly { x: number; z: number }[];
  /** Which stations the meshes hold now (a bit each), to rewrite only on a change. */
  private shown = -1;
  /** Stations drawn now (tests, the debug readout). */
  count = 0;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly quality: { propShadows: boolean; tier: string },
    private readonly stations: readonly MiamiStation[] = MIAMI_STATIONS,
  ) {
    this.group.name = 'miami-stations';
    this.reach = quality.tier === 'low' ? REACH.low : REACH.other;
    this.at = stations.map((s) => stationWorld(s));
  }

  /** True once the stand is in and the meshes made. */
  get ready(): boolean {
    return this.timber !== null;
  }

  /** Draw calls the stations make a pass (the debug readout). */
  get draws(): number {
    return (this.timber?.visible ? 1 : 0) + (this.glass?.mesh.visible ? 1 : 0);
  }

  private load(): void {
    this.requested = true;
    const assets = this.assets;
    if (!assets?.has(LIFEGUARD_MODEL)) return;
    // The full model on every tier: the Harbor Key beach loads it too (beach-view.ts), and its LOD 1 is nearly as big.
    void assets
      .gltf(LIFEGUARD_MODEL)
      .then((m) => {
        if (!this.disposed) this.build(m.scene);
      })
      .catch((e: unknown) => console.warn('lifeguard stations failed to load', e));
  }

  private build(scene: THREE.Object3D): void {
    scene.updateMatrixWorld(true);
    const n = this.stations.length;
    const parts: { mesh: THREE.Mesh; part: Part }[] = [];
    let glass: THREE.Mesh | null = null;
    scene.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const k = TIMBER.findIndex((name) => mesh.name.includes(name));
      if (k >= 0) parts.push({ mesh, part: k as Part });
      else if (mesh.name.includes('glass')) glass = mesh;
    });
    parts.sort((a, b) => a.part - b.part);
    if (parts.length !== TIMBER.length) {
      console.warn('lifeguard stations: the stand model is missing a timber part');
      return;
    }
    const { geometry, hutY } = mergeTimber(parts);
    this.geometries.push(geometry);
    this.paint = new THREE.InstancedInterleavedBuffer(new Float32Array(n * PAINT_STRIDE), PAINT_STRIDE);
    const material = this.timberMaterial(parts.map((p) => p.mesh.material as THREE.MeshStandardMaterial), hutY);
    const timber = new THREE.InstancedMesh(geometry, material, n);
    timber.name = 'miami-stations-timber';
    timber.count = 0;
    timber.castShadow = this.quality.propShadows;
    timber.receiveShadow = true;
    this.group.add(timber);
    this.timber = timber;
    const g = glass as THREE.Mesh | null;
    if (g && this.quality.tier !== 'low') {
      const mesh = new THREE.InstancedMesh(g.geometry, g.material, n);
      mesh.name = 'miami-stations-glass';
      mesh.count = 0;
      this.group.add(mesh);
      this.glass = { mesh, local: g.matrixWorld.clone() };
    }
    this.shown = -1;
  }

  /**
   * The timber material: each part's own colour map (by the vertex's part), its luminance over the map's mean (clamped,
   * so knots and weathering show but no plank goes white or black) times the instance's paint for that part; on a
   * striped instance the hut takes six bands of colour up its height instead. Roughness and metalness from each part's
   * own map too.
   */
  private timberMaterial(src: readonly THREE.MeshStandardMaterial[], hutY: [number, number]): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({ name: 'miami-stations-timber', side: src[0]!.side });
    const p = attribute('part', 'float') as unknown as THREE.Node<'float'>;
    // Masks: 1 on its part, 0 elsewhere (the part number is exact, so the steps are clean).
    const isRail = step(0.5, p).mul(step(p, 1.5));
    const isFrame = step(1.5, p);
    const byPart = (a: THREE.Node<'vec3'> | THREE.Node<'float'>, b: typeof a, c: typeof a) => mix(mix(a, b, isRail), c, isFrame);
    const uvs = uv();
    const grain = src.map((s, k) => (s.map ? luminance(texture(s.map, uvs).rgb).div(MEAN_LUMINANCE[k]!).clamp(0.55, 1.2) : float(1)));
    const buf = this.paint!;
    const paintOf = (k: number) => instancedDynamicBufferAttribute(buf, 'vec3', PAINT_STRIDE, k * 3) as unknown as THREE.Node<'vec3'>;
    const striped = instancedDynamicBufferAttribute(buf, 'float', PAINT_STRIDE, 9) as unknown as THREE.Node<'float'>;
    // The rainbow: six bands from the hut's foot to its roof (by the merged geometry's own heights).
    const stripes = this.stations.find((s) => s.paint.stripes)?.paint.stripes ?? [];
    let hut: THREE.Node<'vec3'> = paintOf(0);
    if (stripes.length) {
      const band = positionGeometry.y.sub(hutY[0]).div(Math.max(1e-4, hutY[1] - hutY[0])).mul(stripes.length);
      const c = (i: number) => {
        const k = new THREE.Color(stripes[i]!);
        return vec3(k.r, k.g, k.b);
      };
      let bands: THREE.Node<'vec3'> = c(0);
      for (let i = 1; i < stripes.length; i++) bands = mix(bands, c(i), step(float(i), band));
      hut = mix(hut, bands, striped);
    }
    const colour = byPart(hut.mul(grain[0]!), paintOf(1).mul(grain[1]!), paintOf(2).mul(grain[2]!));
    m.colorNode = vec4(colour, 1);
    const orm = src.map((s) => s.metalnessMap ?? s.roughnessMap ?? null);
    if (orm.every((t) => t !== null)) {
      const at = orm.map((t) => texture(t!, uvs));
      m.roughnessNode = byPart(at[0]!.g.mul(src[0]!.roughness), at[1]!.g.mul(src[1]!.roughness), at[2]!.g.mul(src[2]!.roughness));
      m.metalnessNode = byPart(at[0]!.b.mul(src[0]!.metalness), at[1]!.b.mul(src[1]!.metalness), at[2]!.b.mul(src[2]!.metalness));
    } else {
      m.roughness = 0.85;
      m.metalness = 0;
    }
    this.materials.push(m);
    return m;
  }

  /** Once a frame: fetches the stand when a station first comes near, then keeps the stations within reach in the mesh. */
  update(camera: THREE.Vector3): void {
    if (this.disposed) return;
    let near = 0;
    let nearest = Infinity;
    for (let i = 0; i < this.at.length; i++) {
      const d = Math.hypot(this.at[i]!.x - camera.x, this.at[i]!.z - camera.z);
      nearest = Math.min(nearest, d);
      if (d < this.reach) near |= 1 << i;
    }
    if (!this.requested && nearest < this.reach + FETCH_MARGIN) this.load();
    const timber = this.timber;
    if (!timber || near === this.shown) return;
    this.shown = near;
    const station = new THREE.Matrix4();
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    const paint = this.paint!;
    let k = 0;
    for (let i = 0; i < this.stations.length; i++) {
      if (!(near & (1 << i))) continue;
      const s = this.stations[i]!;
      stationMatrix(s, station);
      timber.setMatrixAt(k, station);
      if (this.glass) this.glass.mesh.setMatrixAt(k, m.multiplyMatrices(station, this.glass.local));
      [s.paint.hut, s.paint.rail, s.paint.frame].forEach((hex, j) => {
        c.setHex(hex);
        paint.array.set([c.r, c.g, c.b], k * PAINT_STRIDE + j * 3);
      });
      paint.array[k * PAINT_STRIDE + 9] = s.paint.stripes ? 1 : 0;
      k++;
    }
    this.count = k;
    paint.needsUpdate = true;
    for (const mesh of [timber, this.glass?.mesh]) {
      if (!mesh) continue;
      mesh.count = k;
      mesh.instanceMatrix.needsUpdate = true;
      mesh.visible = k > 0;
      if (k > 0) mesh.computeBoundingSphere();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    this.timber?.dispose();
    this.glass?.mesh.dispose();
    this.timber = null;
    this.glass = null;
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
  }
}
