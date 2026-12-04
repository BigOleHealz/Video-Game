import * as THREE from "three/webgpu";
import {
  attribute,
  cameraPosition,
  clamp,
  dot,
  exp,
  float,
  length,
  max,
  min,
  modelWorldMatrix,
  normalize,
  positionWorld,
  smoothstep,
  uv,
  vec3,
  vec4,
} from "three/tsl";
import { SUB_KEEL, SUB_SCALE } from "@game/shared";

/** How far the floodlights' glow reaches ahead of the lamps (m), and how wide it has spread there (radius). */
export const BEAM_LENGTH = 15;
const BEAM_FAR_RADIUS = 2.6;
const BEAM_NEAR_RADIUS = 0.12;
/** Model metres to the hull frame (the waterline mark amidships, bow -Z): SUB_SCALE, the keel SUB_KEEL down. */
const hullPoint = (
  x: number,
  y: number,
  z: number,
): readonly [number, number, number] => [
  x * SUB_SCALE,
  y * SUB_SCALE - SUB_KEEL,
  z * SUB_SCALE,
];
/** The two floodlights low on the sub's bow frame, which throw the beams: their lenses, measured off the model. */
export const SUB_LAMPS: readonly (readonly [number, number, number])[] = [
  hullPoint(-0.76, 1.02, -2.84),
  hullPoint(0.76, 1.02, -2.84),
];
/** Every lit lens on the bow frame (the floods and the pair above them), each with a bloom. */
const LENSES: readonly (readonly [number, number, number])[] = [
  ...SUB_LAMPS,
  hullPoint(-0.78, 1.63, -3.03),
  hullPoint(0.78, 1.63, -3.03),
];
/** Each beam tips this far down (rad), to light the bottom ahead. */
const DROOP = 0.22;
/** The shaft's brightness in the water: added light, before exposure. */
const GLOW = 0.3;
/** How quickly the murk swallows a beam seen from further off (per m from the camera). */
const MURK = 0.035;
/** The bright bloom on each lamp's lens (m across). */
const LENS_SIZE = 0.55;
/** The real light the floods throw on the bottom ahead: one of the light pool's point lights (light-pool.ts). */
const POOL_LIGHT = { intensity: 55, range: 16, ahead: 5, below: 2.2 };

/**
 * The submarine's floodlights under the water (shared/sub.ts): a shaft of light in the murk ahead of each bow lamp,
 * a bloom on each lens, and real light on the seabed ahead.
 *
 * Each shaft is a cone of added light, worked out per pixel rather than drawn as planes: the fragment shader finds
 * where the view ray passes closest to the beam's axis, and lights it by how near it passes (a soft gaussian across,
 * never an edge), how far along the beam that is (bright at the lamp, gone at the end) and how long the ray runs in
 * the light (brighter looking down the beam than across it). The cone mesh only covers the pixels the shaft can
 * reach. The light on the bottom is a plain PointLight, which the light pool picks up as it does any lamp, so the
 * scene's lights and shaders never change (lightKeyChanges stays 0). One geometry and material for every sub; each
 * sub hangs a group of them on its hull. `dispose()` with the boats.
 */
export class SubBeams {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshBasicNodeMaterial;
  readonly lens: THREE.SpriteNodeMaterial;

  constructor() {
    const parts: THREE.BufferGeometry[] = [];
    const aim = new THREE.Matrix4().makeRotationX(-DROOP);
    const axis = new THREE.Vector3(0, 0, -1).applyMatrix4(aim);
    for (const [x, y, z] of SUB_LAMPS) {
      // An open cone a little wider than the light (its gaussian fades out inside it), from the lamp along -z.
      const cone = new THREE.CylinderGeometry(
        BEAM_NEAR_RADIUS * 3,
        BEAM_FAR_RADIUS * 1.5,
        BEAM_LENGTH,
        28,
        1,
        true,
      );
      cone.translate(0, -BEAM_LENGTH / 2, 0);
      cone.rotateX(Math.PI / 2);
      cone.applyMatrix4(aim);
      cone.translate(x, y, z);
      const n = cone.getAttribute("position").count;
      const apex = new Float32Array(n * 3);
      const dir = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) {
        apex.set([x, y, z], i * 3);
        dir.set([axis.x, axis.y, axis.z], i * 3);
      }
      cone.setAttribute("apex", new THREE.BufferAttribute(apex, 3));
      cone.setAttribute("axis", new THREE.BufferAttribute(dir, 3));
      cone.deleteAttribute("uv");
      parts.push(cone);
    }
    this.geometry = merge(parts);
    for (const p of parts) p.dispose();

    const m = new THREE.MeshBasicNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.FrontSide,
      fog: false,
    });
    const a = modelWorldMatrix.mul(vec4(attribute("apex", "vec3"), 1)).xyz;
    const d = normalize(
      modelWorldMatrix.mul(vec4(attribute("axis", "vec3"), 0)).xyz,
    );
    const ro = cameraPosition;
    const rd = normalize(positionWorld.sub(ro));
    const w = ro.sub(a);
    const b = dot(rd, d);
    const dw = dot(rd, w);
    const e = dot(d, w);
    const sin2 = max(float(1).sub(b.mul(b)), 1e-4);
    // Along the axis to the point nearest the view ray, kept on the beam; then the ray's point nearest that.
    const s = clamp(e.sub(b.mul(dw)).div(sin2), 0, BEAM_LENGTH);
    const q = a.add(d.mul(s));
    const t = max(dot(q.sub(ro), rd), 0);
    const miss = length(ro.add(rd.mul(t)).sub(q));
    const along = s.div(BEAM_LENGTH);
    const radius = along
      .mul(BEAM_FAR_RADIUS - BEAM_NEAR_RADIUS)
      .add(BEAM_NEAR_RADIUS);
    const across = miss.div(radius);
    const core = exp(across.mul(across).mul(-2.2));
    const fade = smoothstep(0, 0.04, along).mul(float(1).sub(along).pow(1.6));
    // A ray down the beam runs through more of it (1/sin of the angle to the axis), capped where it would blow out.
    const path = min(float(1).div(sin2.sqrt()), 3.5);
    const murk = exp(t.mul(-MURK));
    m.colorNode = vec3(0.72, 0.86, 1.0).mul(
      core.mul(fade).mul(path).mul(murk).mul(GLOW),
    );
    m.opacityNode = float(1);
    this.material = m;

    // The lens: a round soft bloom, brightest in the middle.
    const lens = new THREE.SpriteNodeMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      fog: false,
    });
    const r = length(uv().sub(0.5)).mul(2);
    const bloom = exp(r.mul(r).mul(-7)).mul(float(1).sub(r).max(0));
    lens.colorNode = vec3(0.85, 0.94, 1.0).mul(bloom.mul(1.4));
    lens.opacityNode = float(1);
    this.lens = lens;
  }

  /** The beams, lenses and seabed light for one sub, to hang on its hull's frame; shown only while it's manned under the water. */
  mesh(): THREE.Group {
    const group = new THREE.Group();
    group.name = "sub beams";
    group.visible = false;
    const shafts = new THREE.Mesh(this.geometry, this.material);
    shafts.renderOrder = 2;
    shafts.castShadow = false;
    shafts.receiveShadow = false;
    shafts.frustumCulled = false;
    group.add(shafts);
    for (const [x, y, z] of LENSES) {
      const lens = new THREE.Sprite(this.lens);
      lens.position.set(x, y, z - 0.05);
      lens.scale.setScalar(LENS_SIZE);
      lens.renderOrder = 2;
      group.add(lens);
    }
    const light = new THREE.PointLight(
      0xdcecff,
      POOL_LIGHT.intensity,
      POOL_LIGHT.range,
      2,
    );
    light.name = "sub floodlight";
    light.position.set(
      0,
      SUB_LAMPS[0]![1] - POOL_LIGHT.below,
      SUB_LAMPS[0]![2] - POOL_LIGHT.ahead,
    );
    light.castShadow = false;
    group.add(light);
    return group;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.lens.dispose();
  }
}

/** Joins indexed geometries with the same attributes into one. */
function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const names = Object.keys(parts[0]!.attributes);
  const out = new THREE.BufferGeometry();
  let vertices = 0;
  for (const p of parts) {
    vertices += p.getAttribute("position").count;
  }
  for (const name of names) {
    const size = parts[0]!.getAttribute(name).itemSize;
    const data = new Float32Array(vertices * size);
    let o = 0;
    for (const p of parts) {
      const attr = p.getAttribute(name);
      data.set(attr.array as Float32Array, o);
      o += attr.count * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  const index: number[] = [];
  let base = 0;
  for (const p of parts) {
    const ix = p.getIndex()!;
    for (let i = 0; i < ix.count; i++) index.push(ix.getX(i) + base);
    base += p.getAttribute("position").count;
  }
  out.setIndex(index);
  out.computeBoundingSphere();
  return out;
}
