import * as THREE from 'three/webgpu';
import { float, smoothstep, uniform, uv, vec3 } from 'three/tsl';
import type { CarPose } from './car-fleet';

/** The fitted body's extent (car frame, forward -Z): half length, half width, height. CarFleet.extent. */
export interface CarBox {
  length: number;
  width: number;
  height: number;
}

/** Headlamp and tail lamp lenses (m), and how far the beam's glow reaches up the road ahead. */
/** Lens widths are before the per-car stretch across the nose (about 1.4x on a saloon). */
const HEAD = { w: 0.21, h: 0.11 };
const TAIL = { w: 0.19, h: 0.09 };
const BEAM_LENGTH = 16;
const BEAM_NEAR_WIDTH = 2.0;
const BEAM_FAR_WIDTH = 7.5;
/** Lens brightness at full night (over 1, so they bloom where the tier has bloom). */
const HEAD_LIT = 7;
const TAIL_LIT = 3.2;
/** Brightness of the beam's glow on the road at full night: added light, before exposure. */
const BEAM_GLOW = 0.22;
/** The real headlight on High: one spot for the nearest lit car (the player's own when they drive). */
const SPOT_CANDELA = 900;

/** Whether a car's lights are on: someone at the wheel (a player, a traffic driver or a patrol), and not a wreck. */
export const carLit = (car: CarPose): boolean => !car.wrecked && (!!car.driven || (car.occupant ?? 0) > 0 || !!car.police);

/**
 * Headlights and tail lights after dark: emissive lenses on every lit car, and a soft pool of light thrown up the road
 * ahead of it (an additive quad on the ground, no real light), so traffic reads at night on every tier for three draws.
 * High adds one real spot light that follows the nearest lit car; it always exists (intensity 0 by day), so the scene's
 * light count and shaders never change.
 */
export class CarLights {
  readonly group = new THREE.Group();
  private heads: THREE.InstancedMesh;
  private tails: THREE.InstancedMesh;
  private beams: THREE.InstancedMesh;
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private night = uniform(0);
  private spot: THREE.SpotLight | null = null;
  private m = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private scale = new THREE.Matrix4();
  private out = new THREE.Matrix4();
  private ahead = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  /** Cars with their lights drawn last frame. */
  drawn = 0;

  constructor(
    readonly capacity: number,
    private bodyMatrix: (car: CarPose, out: THREE.Matrix4) => THREE.Matrix4,
    /** The fitted body's extent for this car's style. */
    private boxOf: (car: CarPose) => CarBox,
    withSpot: boolean,
  ) {
    this.group.name = 'car-lights';
    // A pair of lenses at x = -0.5 and +0.5, stretched across each car's nose or tail from its box (seen from both sides).
    const pair = (w: number, h: number): THREE.BufferGeometry => {
      const left = new THREE.PlaneGeometry(w, h).translate(-0.5, 0, 0);
      const right = new THREE.PlaneGeometry(w, h).translate(0.5, 0, 0);
      const g = new THREE.BufferGeometry();
      const positions = [...left.attributes.position!.array, ...right.attributes.position!.array];
      g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      g.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
      left.dispose();
      right.dispose();
      return g;
    };
    const headGeo = pair(HEAD.w, HEAD.h);
    const tailGeo = pair(TAIL.w, TAIL.h);
    // The beam: a flat trapezoid on the road from the bumper forward, uv.y running 0 at the car to 1 at the far end.
    const beamGeo = new THREE.BufferGeometry();
    const nw = BEAM_NEAR_WIDTH / 2;
    const fw = BEAM_FAR_WIDTH / 2;
    beamGeo.setAttribute('position', new THREE.Float32BufferAttribute([-nw, 0, 0, nw, 0, 0, -fw, 0, -BEAM_LENGTH, fw, 0, -BEAM_LENGTH], 3));
    beamGeo.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 1, 1], 2));
    beamGeo.setIndex([0, 1, 2, 1, 3, 2]);
    this.geometries.push(headGeo, tailGeo, beamGeo);

    const lensMat = (color: THREE.Color, lit: number): THREE.MeshBasicNodeMaterial => {
      const m = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
      m.colorNode = vec3(color.r, color.g, color.b).mul(this.night.mul(lit));
      m.toneMapped = true;
      this.materials.push(m);
      return m;
    };
    const headMat = lensMat(new THREE.Color(1.0, 0.94, 0.82), HEAD_LIT);
    const tailMat = lensMat(new THREE.Color(1.0, 0.04, 0.02), TAIL_LIT);
    const beamMat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    // Brightest a few metres ahead, fading to nothing at the far end and soft at the sides.
    const along = uv().y;
    const across = uv().x.sub(0.5).abs().mul(2);
    const falloff = smoothstep(0.0, 0.12, along).mul(smoothstep(1.0, 0.25, along)).mul(smoothstep(1.0, 0.35, across));
    beamMat.colorNode = vec3(1.0, 0.9, 0.72).mul(falloff.mul(falloff)).mul(this.night.mul(BEAM_GLOW));
    beamMat.opacityNode = float(1);
    beamMat.polygonOffset = true;
    beamMat.polygonOffsetFactor = -2;
    beamMat.polygonOffsetUnits = -2;
    this.materials.push(beamMat);

    const make = (geo: THREE.BufferGeometry, mat: THREE.Material): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(geo, mat, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      return mesh;
    };
    this.heads = make(headGeo, headMat);
    this.tails = make(tailGeo, tailMat);
    this.beams = make(beamGeo, beamMat);
    this.beams.renderOrder = 1;

    if (withSpot) {
      this.spot = new THREE.SpotLight(0xfff0d8, 0, 40, 0.55, 0.6, 1.6);
      this.spot.castShadow = false;
      this.group.add(this.spot, this.spot.target);
    }
  }

  /** 0 by day, 1 at full dark. */
  setNight(night: number): void {
    this.night.value = night;
    // Only the lamp meshes hide by day: the spot light stays in the scene (at intensity 0), as a light leaving or joining
    // the scene changes every lit shader's key and blacks the world out while they rebuild.
    const lit = night > 0.01;
    this.heads.visible = this.tails.visible = this.beams.visible = lit;
  }

  update(cars: readonly CarPose[], camera: THREE.Camera): void {
    if (!this.heads.visible) {
      this.drawn = 0;
      if (this.spot) this.spot.intensity = 0;
      return;
    }
    camera.getWorldPosition(this.camPos);
    let n = 0;
    let nearest: { car: CarPose; d: number; own: boolean } | null = null;
    for (const car of cars) {
      if (n >= this.capacity) break;
      if (!carLit(car)) continue;
      const box = this.boxOf(car);
      this.bodyMatrix(car, this.m);
      // Lenses: a pair across the nose at about 45% of the body's height, set in from its sides; the tails a little higher.
      const lensY = Math.max(0.45, box.height * 0.5);
      this.scale.makeScale(box.width * 0.72 * 2, 1, 1);
      this.local.makeTranslation(0, lensY, -box.length + 0.03).multiply(this.scale);
      this.heads.setMatrixAt(n, this.out.copy(this.m).multiply(this.local));
      this.local.makeTranslation(0, lensY + 0.08, box.length - 0.03).multiply(this.scale);
      this.tails.setMatrixAt(n, this.out.copy(this.m).multiply(this.local));
      // The beam lies on the road under the nose, a few cm up (it rides the body's pitch, near enough on a flat road).
      this.local.makeTranslation(0, 0.04, -box.length + 0.2);
      this.beams.setMatrixAt(n, this.out.copy(this.m).multiply(this.local));
      const d = Math.hypot(car.x - this.camPos.x, car.z - this.camPos.z);
      const own = !!car.driven;
      if (!nearest || (own && !nearest.own) || (own === nearest.own && d < nearest.d)) nearest = { car, d, own };
      n++;
    }
    this.drawn = n;
    for (const mesh of [this.heads, this.tails, this.beams]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
    }
    if (this.spot) {
      const on = nearest && nearest.d < 70;
      this.spot.intensity = on ? SPOT_CANDELA * this.night.value : 0;
      if (on && nearest) {
        const box = this.boxOf(nearest.car);
        this.bodyMatrix(nearest.car, this.m);
        this.spot.position.set(0, Math.max(0.45, box.height * 0.5), -box.length).applyMatrix4(this.m);
        this.spot.target.position.copy(this.ahead.set(0, 0, -box.length - 14).applyMatrix4(this.m));
      }
    }
  }

  dispose(): void {
    for (const mesh of [this.heads, this.tails, this.beams]) mesh.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.spot?.dispose();
  }
}
