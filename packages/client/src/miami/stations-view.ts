import * as THREE from 'three/webgpu';
import { float, luminance, mix, positionGeometry, step, texture, uniform, vec3, vec4 } from 'three/tsl';
import { miamiGroundY } from '@game/shared';
import { MIAMI_STATIONS, stationWorld, type MiamiStation } from '@game/shared/miami-stations';
import type { AssetLibrary } from '../assets';
import { LIFEGUARD_MODEL } from '../beach-view';

/**
 * South Beach's lifeguard stations (#1447, shared world/miami/stations.ts): the one reused stand (props/beach/
 * lifeguard-tower, the Harbor Key beach's) instanced at all ten stations, each in its own paint. The stand's three
 * timber parts (the hut, the handrails, the deck with its stair and stilts) keep their wood grain as shade and take each
 * station's colour from its instance (luminance of the texture, evened out by its mean, times the paint: weathered
 * paint, not tinted timber). One instanced mesh a part, so all ten cost a draw a part, and only the stations within
 * reach of the camera are in them (about three at a time, ~200 m apart). The 12th Street hut's rainbow is a second
 * hut mesh with six bands.
 *
 * Fetched once the camera first comes near a station; freed with the Miami view (dispose: its own materials and
 * instanced meshes; the model's geometry and textures are the asset library's).
 */

/** The model's parts by node name, and how each is painted. */
type Part = 'hut' | 'rail' | 'frame' | 'glass' | 'flag';
const PARTS: readonly { match: string; part: Part }[] = [
  { match: 'base3', part: 'hut' },
  { match: 'base2', part: 'rail' },
  { match: 'base1', part: 'frame' },
  { match: 'glass', part: 'glass' },
  { match: 'flag', part: 'flag' },
];

/**
 * Each timber texture's mean linear luminance (measured off the source's 1024 px maps): its grain divided by this
 * shades the paint about 1, so a station reads as its record's colour.
 */
const MEAN_LUMINANCE: Record<'hut' | 'rail' | 'frame', number> = { hut: 0.197, rail: 0.225, frame: 0.158 };

/** How far (m) from the camera a station is drawn: Low a little nearer. */
const REACH = { low: 220, other: 380 } as const;
/** The model is fetched once the camera is this much nearer than... the reach plus this (m). */
const FETCH_MARGIN = 120;

interface PartMesh {
  part: Part;
  /** The part's own transform in the model (built models keep a quantisation scale on the node). */
  local: THREE.Matrix4;
  mesh: THREE.InstancedMesh;
  /** Only the 12th Street hut (the striped one). */
  striped: boolean;
}

/** A station's world matrix: its feet on Miami's ground, turned and scaled. */
export function stationMatrix(s: MiamiStation, out = new THREE.Matrix4()): THREE.Matrix4 {
  const w = stationWorld(s);
  const q = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.yaw);
  return out.compose(new THREE.Vector3(w.x, miamiGroundY(w.x, w.z), w.z), q, new THREE.Vector3(s.scale, s.scale, s.scale));
}

export class StationsView {
  readonly group = new THREE.Group();
  private parts: PartMesh[] = [];
  private readonly materials: THREE.Material[] = [];
  private requested = false;
  private disposed = false;
  private readonly reach: number;
  /** Which stations the meshes hold now (indices into MIAMI_STATIONS), to rewrite only on a change. */
  private shown = '';
  /** Stations drawn now (tests, the debug readout). */
  count = 0;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly quality: { propShadows: boolean; tier: string },
    private readonly stations: readonly MiamiStation[] = MIAMI_STATIONS,
  ) {
    this.group.name = 'miami-stations';
    this.reach = quality.tier === 'low' ? REACH.low : REACH.other;
  }

  /** True once the stand is in and the meshes made. */
  get ready(): boolean {
    return this.parts.length > 0;
  }

  private load(): void {
    this.requested = true;
    const assets = this.assets;
    if (!assets?.has(LIFEGUARD_MODEL)) return;
    void assets
      .gltf(LIFEGUARD_MODEL, this.quality.tier === 'low' ? 1 : 0)
      .then((m) => {
        if (!this.disposed) this.build(m.scene);
      })
      .catch((e: unknown) => console.warn('lifeguard stations failed to load', e));
  }

  /** The instanced meshes from the model's parts (each with the part's own transform kept to multiply in). */
  private build(scene: THREE.Object3D): void {
    scene.updateMatrixWorld(true);
    const n = this.stations.length;
    const striped = this.stations.some((s) => s.paint.stripes);
    scene.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      const part = PARTS.find((p) => src.name.includes(p.match))?.part;
      if (!part) return;
      // Low leaves out the hut's window glass and the flag (two draws for little at its reach).
      if (this.quality.tier === 'low' && (part === 'glass' || part === 'flag')) return;
      const variants = part === 'hut' && striped ? [false, true] : [false];
      for (const stripes of variants) {
        const material = part === 'glass' || part === 'flag' ? (src.material as THREE.Material) : this.paintMaterial(src.material as THREE.MeshStandardMaterial, part, stripes ? (this.stations.find((s) => s.paint.stripes)?.paint.stripes ?? null) : null, src.geometry);
        const mesh = new THREE.InstancedMesh(src.geometry, material, n);
        mesh.name = `miami-station-${part}${stripes ? '-stripes' : ''}`;
        mesh.count = 0;
        mesh.castShadow = this.quality.propShadows;
        mesh.receiveShadow = true;
        if (part !== 'glass' && part !== 'flag') mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
        this.group.add(mesh);
        this.parts.push({ part, local: src.matrixWorld.clone(), mesh, striped: stripes });
      }
    });
    this.shown = '';
  }

  /**
   * A timber part in paint: the texture's luminance over its mean (clamped, so knots and weathering show but no plank
   * goes white or black) as the colour, which the instance's paint then multiplies (three's instanceColor). With
   * `stripes`, six horizontal bands of colour up the hut instead (its instance colour is white).
   */
  private paintMaterial(src: THREE.MeshStandardMaterial, part: 'hut' | 'rail' | 'frame', stripes: readonly number[] | null, geometry: THREE.BufferGeometry): THREE.MeshStandardNodeMaterial {
    const m = new THREE.MeshStandardNodeMaterial({
      roughness: src.roughness ?? 0.85,
      metalness: src.metalness ?? 0,
      ...(src.roughnessMap ? { roughnessMap: src.roughnessMap } : {}),
      ...(src.metalnessMap ? { metalnessMap: src.metalnessMap } : {}),
      ...(src.normalMap ? { normalMap: src.normalMap, normalScale: src.normalScale } : {}),
      ...(src.aoMap ? { aoMap: src.aoMap } : {}),
      side: src.side,
    });
    m.name = `miami-station-${part}`;
    const grain = src.map ? luminance(texture(src.map).rgb).div(MEAN_LUMINANCE[part]).clamp(0.55, 1.2) : float(1);
    if (stripes) {
      // Bands by the mesh's own (pre-instance) height: positionLocal is already the instance's by the time the colour
      // is worked out.
      geometry.computeBoundingBox();
      const box = geometry.boundingBox!;
      const lo = uniform(box.min.y);
      const span = uniform(Math.max(1e-4, box.max.y - box.min.y));
      // Band 0 at the hut's foot, the last under and over the roof.
      const band = positionGeometry.y.sub(lo).div(span).mul(stripes.length);
      const c = (i: number) => {
        const k = new THREE.Color(stripes[i]!);
        return vec3(k.r, k.g, k.b);
      };
      let colour: THREE.Node<'vec3'> = c(0);
      for (let i = 1; i < stripes.length; i++) colour = mix(colour, c(i), step(float(i), band));
      m.colorNode = vec4(colour.mul(grain), 1);
    } else {
      m.colorNode = vec4(vec3(grain), 1);
    }
    this.materials.push(m);
    return m;
  }

  /** Once a frame: fetches the stand when a station first comes near, then keeps the stations within reach in the meshes. */
  update(camera: THREE.Vector3): void {
    if (this.disposed) return;
    const near: number[] = [];
    let nearest = Infinity;
    this.stations.forEach((s, i) => {
      const w = stationWorld(s);
      const d = Math.hypot(w.x - camera.x, w.z - camera.z);
      nearest = Math.min(nearest, d);
      if (d < this.reach) near.push(i);
    });
    if (!this.requested && nearest < this.reach + FETCH_MARGIN) this.load();
    if (!this.parts.length) return;
    const key = near.join(',');
    if (key === this.shown) return;
    this.shown = key;
    this.count = near.length;
    const station = new THREE.Matrix4();
    const m = new THREE.Matrix4();
    const colour = new THREE.Color();
    for (const p of this.parts) {
      let k = 0;
      for (const i of near) {
        const s = this.stations[i]!;
        const isStriped = Boolean(s.paint.stripes);
        if (p.part === 'hut' && this.parts.some((q) => q.striped) && isStriped !== p.striped) continue;
        stationMatrix(s, station);
        p.mesh.setMatrixAt(k, m.multiplyMatrices(station, p.local));
        if (p.mesh.instanceColor) {
          const paint = p.striped ? 0xffffff : p.part === 'hut' ? s.paint.hut : p.part === 'rail' ? s.paint.rail : s.paint.frame;
          p.mesh.setColorAt(k, colour.setHex(paint));
        }
        k++;
      }
      p.mesh.count = k;
      p.mesh.instanceMatrix.needsUpdate = true;
      if (p.mesh.instanceColor) p.mesh.instanceColor.needsUpdate = true;
      p.mesh.visible = k > 0;
      if (k > 0) p.mesh.computeBoundingSphere();
    }
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const p of this.parts) p.mesh.dispose();
    this.parts = [];
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
  }
}
