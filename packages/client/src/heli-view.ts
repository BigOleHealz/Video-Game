import * as THREE from 'three/webgpu';
import { HELI_HIT_Y, type HeliSnapshot } from '@game/shared';
import type { AssetLibrary } from './assets';

const MODEL = 'mh-6-little-bird';
/**
 * Fitting the source model (Sketchfab "MH-6 Little Bird [Low Poly]", 2.5 m across, its fuselage at
 * 43° in the ground plane): scale to the real 8.3 m rotor, and turn the nose to -Z.
 */
const SCALE = 3.35;
const NOSE_TURN = -0.755;
/** The main rotor in the source model: triangles wholly above this height, within this radius of the mast (model units). */
const ROTOR_Y = 0.31;
const ROTOR_R = 1.35;
/** Main rotor speed for drawing (rev/s): slower than the real 8, so the five blades read as turning rather than strobing. */
const ROTOR_REV = 4.4;
/** Searchlight: beam half-angle (rad), colour, and the real light's reach (m). */
const BEAM_ANGLE = 0.11;
const BEAM_COLOUR = 0xfff3dc;
const LIGHT_RANGE = 120;
/** The beam comes out under the nose: this far ahead of and below the hit centre (m). */
const LAMP_FORWARD = 1.6;
const LAMP_DROP = 0.9;

export interface RotorSplit {
  body: THREE.BufferGeometry;
  rotor: THREE.BufferGeometry;
  /** The mast's axis in the geometry's frame (x, z). */
  hub: { x: number; z: number };
}

/**
 * Splits a model-space geometry into the main rotor (triangles wholly above `y` and within `radius`
 * of the mast) and the rest. The mast is found as the centre of the rotor triangles, refined twice
 * (five evenly spaced blades centre on it). Pure, for tests.
 */
export function splitRotor(geometry: THREE.BufferGeometry, y = ROTOR_Y, radius = ROTOR_R): RotorSplit {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = g.getAttribute('position');
  const tris = pos.count / 3;
  const high: boolean[] = [];
  for (let t = 0; t < tris; t++) high.push(pos.getY(t * 3) > y && pos.getY(t * 3 + 1) > y && pos.getY(t * 3 + 2) > y);
  let hub = { x: 0, z: 0 };
  for (let pass = 0; pass < 3; pass++) {
    let sx = 0;
    let sz = 0;
    let n = 0;
    for (let t = 0; t < tris; t++) {
      if (!high[t]) continue;
      const cx = (pos.getX(t * 3) + pos.getX(t * 3 + 1) + pos.getX(t * 3 + 2)) / 3;
      const cz = (pos.getZ(t * 3) + pos.getZ(t * 3 + 1) + pos.getZ(t * 3 + 2)) / 3;
      if (pass > 0 && Math.hypot(cx - hub.x, cz - hub.z) > radius) continue;
      sx += cx;
      sz += cz;
      n++;
    }
    if (n) hub = { x: sx / n, z: sz / n };
  }
  const inRotor: boolean[] = [];
  for (let t = 0; t < tris; t++) {
    const cx = (pos.getX(t * 3) + pos.getX(t * 3 + 1) + pos.getX(t * 3 + 2)) / 3;
    const cz = (pos.getZ(t * 3) + pos.getZ(t * 3 + 1) + pos.getZ(t * 3 + 2)) / 3;
    inRotor.push(high[t]! && Math.hypot(cx - hub.x, cz - hub.z) <= radius);
  }
  const pick = (want: boolean) => {
    const out = new THREE.BufferGeometry();
    for (const [name, attr] of Object.entries(g.attributes)) {
      const a = attr as THREE.BufferAttribute;
      const size = a.itemSize;
      const data = new Float32Array(inRotor.filter((r) => r === want).length * 3 * size);
      let o = 0;
      for (let t = 0; t < tris; t++) {
        if (inRotor[t] !== want) continue;
        for (let k = 0; k < 3; k++) for (let c = 0; c < size; c++) data[o++] = component(a, t * 3 + k, c);
      }
      out.setAttribute(name, new THREE.BufferAttribute(data, size));
    }
    return out;
  };
  const body = pick(false);
  const rotor = pick(true);
  if (g !== geometry) g.dispose();
  return { body, rotor, hub };
}

/** One component of a vertex attribute, denormalized (the pipeline quantizes positions and UVs). */
function component(a: THREE.BufferAttribute | THREE.InterleavedBufferAttribute, i: number, c: number): number {
  return c === 0 ? a.getX(i) : c === 1 ? a.getY(i) : c === 2 ? a.getZ(i) : a.getW(i);
}

/**
 * A plain float copy of a geometry (positions, normals, UVs), so it can be transformed and cut:
 * the built models store quantized, normalized attributes that a scale would clip.
 */
export function toFloat(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const out = new THREE.BufferGeometry();
  for (const name of ['position', 'normal', 'uv']) {
    const a = geometry.getAttribute(name);
    if (!a) continue;
    const data = new Float32Array(a.count * a.itemSize);
    for (let i = 0; i < a.count; i++) for (let c = 0; c < a.itemSize; c++) data[i * a.itemSize + c] = component(a, i, c);
    out.setAttribute(name, new THREE.BufferAttribute(data, a.itemSize));
  }
  if (geometry.index) out.setIndex(Array.from(geometry.index.array));
  return out;
}

interface Parts {
  /** Per source mesh: body geometry, rotor geometry (centred on the mast), material. */
  meshes: { body: THREE.BufferGeometry; rotor: THREE.BufferGeometry; material: THREE.Material; rotorMaterial: THREE.Material }[];
  hub: THREE.Vector3;
  rotorRadius: number;
  /** Lowest point (the skids) in fitted metres, to stand the model on the origin. */
  base: number;
}

interface Drawn {
  root: THREE.Group;
  rotor: THREE.Group;
  beam: THREE.Mesh;
  spin: number;
  built: boolean;
}

/**
 * Police helicopters: the MH-6 model with its main rotor cut out and spun, banking and pitching
 * with the server's attitude, and a searchlight beam on the suspect. One real spot light (on tiers
 * with lights) follows the nearest beam; it always exists, so the scene's light count never changes.
 */
export class HeliView {
  readonly group = new THREE.Group();
  private drawn = new Map<number, Drawn>();
  private parts: Parts | null = null;
  private loading = false;
  private beamGeo = new THREE.ConeGeometry(Math.tan(BEAM_ANGLE), 1, 20, 1, true).translate(0, -0.5, 0);
  private beamMat = new THREE.MeshBasicMaterial({ color: BEAM_COLOUR, transparent: true, opacity: 0.09, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  private placeholderGeo = new THREE.BoxGeometry(1.6, 1.8, 6).translate(0, 1.4, 0.6);
  private discGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2);
  private discMat = new THREE.MeshBasicMaterial({ color: 0x111111, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide });
  private spot: THREE.SpotLight | null = null;
  private v = new THREE.Vector3();
  private w = new THREE.Vector3();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler(0, 0, 0, 'YXZ');

  constructor(
    private assets: AssetLibrary | null,
    private placeholderMaterial: THREE.Material,
    withLight: boolean,
    private lod = 0,
  ) {
    this.group.name = 'helis';
    if (withLight) {
      this.spot = new THREE.SpotLight(BEAM_COLOUR, 0, LIGHT_RANGE, BEAM_ANGLE * 1.6, 0.45, 1.2);
      this.group.add(this.spot, this.spot.target);
    }
  }

  /** Helicopters drawn (for tests). */
  get count(): number {
    return this.drawn.size;
  }

  /** `helis` interpolated; `at(id)` is where a suspect is drawn (the searchlight's target). */
  update(helis: readonly HeliSnapshot[], dt: number, at: (id: number) => { x: number; y: number; z: number } | null, camera: THREE.Camera): void {
    if (helis.length && !this.parts && !this.loading) void this.load();
    const keep = new Set(helis.map((h) => h.id));
    for (const [id, d] of this.drawn) if (!keep.has(id)) this.remove(id, d);
    let nearest: { beam: THREE.Vector3; to: THREE.Vector3; d: number } | null = null;
    camera.getWorldPosition(this.w);
    for (const h of helis) {
      let d = this.drawn.get(h.id);
      if (!d) d = this.create(h.id);
      if (!d.built && this.parts) this.build(d);
      d.root.position.set(h.x, h.y, h.z);
      // Yaw, then pitch (nose down positive) and roll (roof right positive) in the body frame.
      d.root.quaternion.setFromEuler(this.e.set(-h.pitch, h.yaw, -h.roll, 'YXZ'));
      // The rotor winds down once it's shot down, and stops on the ground.
      const rate = h.down ? (h.y > 0.5 ? 0.5 : 0) : 1;
      d.spin = (d.spin + dt * ROTOR_REV * Math.PI * 2 * rate) % (Math.PI * 2);
      d.rotor.rotation.y = d.spin;
      const target = h.light ? at(h.light) : null;
      d.beam.visible = !!target && !h.down;
      if (target && !h.down) {
        // From the lamp under the nose to the suspect.
        const lamp = this.v.set(0, HELI_HIT_Y - LAMP_DROP, -LAMP_FORWARD).applyQuaternion(d.root.quaternion).add(d.root.position);
        const to = new THREE.Vector3(target.x, target.y, target.z);
        const len = lamp.distanceTo(to) + 2;
        d.beam.position.copy(lamp);
        d.beam.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), to.clone().sub(lamp).normalize());
        d.beam.scale.set(len, len, len);
        const camD = lamp.distanceTo(this.w);
        if (!nearest || camD < nearest.d) nearest = { beam: lamp.clone(), to, d: camD };
      }
    }
    if (this.spot) {
      this.spot.intensity = nearest ? 900 : 0;
      if (nearest) {
        this.spot.position.copy(nearest.beam);
        this.spot.target.position.copy(nearest.to);
        this.spot.target.updateMatrixWorld();
      }
    }
  }

  private create(id: number): Drawn {
    const root = new THREE.Group();
    root.name = `heli-${id}`;
    const rotor = new THREE.Group();
    const beam = new THREE.Mesh(this.beamGeo, this.beamMat);
    beam.frustumCulled = false;
    beam.visible = false;
    const d: Drawn = { root, rotor, beam, spin: (id % 7) * 0.9, built: false };
    if (!this.assets?.has(MODEL)) {
      root.add(new THREE.Mesh(this.placeholderGeo, this.placeholderMaterial));
      d.built = true;
    }
    this.group.add(root, beam);
    this.drawn.set(id, d);
    return d;
  }

  private build(d: Drawn): void {
    const parts = this.parts!;
    const fit = new THREE.Group();
    fit.rotation.y = NOSE_TURN;
    fit.scale.setScalar(SCALE);
    fit.position.y = -parts.base;
    for (const m of parts.meshes) {
      const body = new THREE.Mesh(m.body, m.material);
      body.castShadow = true;
      fit.add(body);
    }
    d.rotor.position.copy(parts.hub);
    for (const m of parts.meshes) if (m.rotor.getAttribute('position').count) d.rotor.add(new THREE.Mesh(m.rotor, m.rotorMaterial));
    const disc = new THREE.Mesh(this.discGeo, this.discMat);
    disc.scale.setScalar(parts.rotorRadius);
    disc.position.y = 0.01;
    d.rotor.add(disc);
    fit.add(d.rotor);
    d.root.add(fit);
    d.built = true;
  }

  private async load(): Promise<void> {
    if (!this.assets?.has(MODEL)) return;
    this.loading = true;
    try {
      const gltf = await this.assets.gltf(MODEL, this.lod);
      gltf.scene.updateMatrixWorld(true);
      const meshes: Parts['meshes'] = [];
      let hub: { x: number; z: number } | null = null;
      let rotorY = 0;
      const box = new THREE.Box3();
      gltf.scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        const geo = toFloat(mesh.geometry).applyMatrix4(mesh.matrixWorld);
        geo.computeBoundingBox();
        box.union(geo.boundingBox!);
        const split = splitRotor(geo);
        geo.dispose();
        if (split.rotor.getAttribute('position').count && !hub) hub = split.hub;
        const material = mesh.material as THREE.Material;
        const rotorMaterial = material.clone();
        rotorMaterial.transparent = true;
        rotorMaterial.opacity = 0.7;
        meshes.push({ body: split.body, rotor: split.rotor, material, rotorMaterial });
      });
      const h = (hub ?? { x: 0, z: 0 }) as { x: number; z: number };
      let reach = 0;
      for (const m of meshes) {
        // Centre each rotor on the mast so the group spins about it.
        m.rotor.translate(-h.x, 0, -h.z);
        m.rotor.computeBoundingBox();
        const bb = m.rotor.boundingBox!;
        if (!bb.isEmpty()) {
          rotorY = Math.max(rotorY, bb.min.y);
          reach = Math.max(reach, -bb.min.x, bb.max.x, -bb.min.z, bb.max.z);
          m.rotor.translate(0, -bb.min.y, 0);
        }
      }
      this.parts = { meshes, hub: new THREE.Vector3(h.x, rotorY, h.z), rotorRadius: reach, base: box.min.y * SCALE };
    } catch (e) {
      console.warn('helicopter failed to load', e);
    } finally {
      this.loading = false;
    }
  }

  private remove(id: number, d: Drawn): void {
    this.group.remove(d.root, d.beam);
    this.drawn.delete(id);
  }

  dispose(): void {
    for (const [id, d] of [...this.drawn]) this.remove(id, d);
    if (this.parts) {
      for (const m of this.parts.meshes) {
        m.body.dispose();
        m.rotor.dispose();
        m.rotorMaterial.dispose();
      }
      this.parts = null;
    }
    this.beamGeo.dispose();
    this.beamMat.dispose();
    this.placeholderGeo.dispose();
    this.discGeo.dispose();
    this.discMat.dispose();
    this.spot?.dispose();
  }
}
