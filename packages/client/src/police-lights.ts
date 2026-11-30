import * as THREE from 'three/webgpu';
import type { CarPose } from './car-fleet';

/** Light bar size (m). It sits on the roof top, centred across the car. */
const BAR = { width: 1.0, depth: 0.26, base: 0.035, lens: 0.075 };
/** One flash cycle (s): red double-flash, then blue, as LED bars run. */
const CYCLE = 0.72;
/** Lens brightness lit and unlit (lit is over 1, so it blooms where the tier has bloom). */
const LIT = 5;
const DIM = 0.12;

/** Red (driver's side) and blue lens brightness at time `t` for a car whose pattern starts at `offset`. Pure, for tests. */
export function flash(t: number, offset = 0): { red: number; blue: number } {
  const phase = ((((t + offset) / CYCLE) % 1) + 1) % 1;
  const on = (a: number) => (phase >= a && phase < a + 0.11) || (phase >= a + 0.19 && phase < a + 0.3);
  return { red: on(0) ? 1 : 0, blue: on(0.5) ? 1 : 0 };
}

/**
 * Light bars for police cars: one instanced set for the bar housings and one per lens colour, so
 * any number of cruisers is three draws. With the siren on the lenses flash; the nearest cruiser
 * also throws real red and blue light (two point lights that always exist, so the scene's light
 * count, and with it every shader, never changes).
 */
export class PoliceLights {
  readonly group = new THREE.Group();
  private housing: THREE.InstancedMesh;
  private red: THREE.InstancedMesh;
  private blue: THREE.InstancedMesh;
  private geometries: THREE.BufferGeometry[] = [];
  private materials: THREE.Material[] = [];
  private lights: THREE.PointLight[] = [];
  private m = new THREE.Matrix4();
  private local = new THREE.Matrix4();
  private c = new THREE.Color();
  private p = new THREE.Vector3();
  private camPos = new THREE.Vector3();
  /** Light bars drawn last frame. */
  drawn = 0;

  constructor(
    readonly capacity: number,
    private bodyMatrix: (car: CarPose, out: THREE.Matrix4) => THREE.Matrix4,
    /** Real light from the nearest cruiser (off on the Low tier). */
    withLights: boolean,
    /** The roof top in the fitted car frame (the fleet measures it once the model loads). */
    private roof: () => { y: number; z: number } = () => ({ y: 1.1, z: 0.12 }),
  ) {
    this.group.name = 'police-lights';
    // A dark base plate on the roof with the two lens domes standing on it, left and right of a small gap.
    const housingGeo = new THREE.BoxGeometry(BAR.width, BAR.base, BAR.depth).translate(0, BAR.base / 2, 0);
    const lensGeo = (side: number) => new THREE.BoxGeometry(BAR.width * 0.46, BAR.lens, BAR.depth * 0.9).translate(side * BAR.width * 0.255, BAR.base + BAR.lens / 2, 0);
    const redGeo = lensGeo(-1);
    const blueGeo = lensGeo(1);
    const housingMat = new THREE.MeshStandardMaterial({ color: 0x15171a, roughness: 0.5, metalness: 0.3 });
    const lensMat = new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false });
    this.geometries.push(housingGeo, redGeo, blueGeo);
    this.materials.push(housingMat, lensMat);
    const make = (geo: THREE.BufferGeometry, mat: THREE.Material, colour: boolean) => {
      const mesh = new THREE.InstancedMesh(geo, mat, capacity);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      if (colour) mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
      mesh.count = 0;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.housing = make(housingGeo, housingMat, false);
    this.red = make(redGeo, lensMat, true);
    this.blue = make(blueGeo, lensMat, true);
    if (withLights) {
      for (const colour of [0xff1a1a, 0x1a4dff]) {
        const light = new THREE.PointLight(colour, 0, 16, 2);
        this.lights.push(light);
        this.group.add(light);
      }
    }
  }

  update(cars: readonly CarPose[], camera: THREE.Camera, time: number): void {
    camera.getWorldPosition(this.camPos);
    // Sunk a centimetre into the roof so no gap shows on its curve.
    const roof = this.roof();
    this.local.makeTranslation(0, roof.y - 0.01, roof.z);
    let n = 0;
    let nearest: { car: CarPose; d: number } | null = null;
    for (const car of cars) {
      if (!car.police || n >= this.capacity) continue;
      this.bodyMatrix(car, this.m).multiply(this.local);
      this.housing.setMatrixAt(n, this.m);
      this.red.setMatrixAt(n, this.m);
      this.blue.setMatrixAt(n, this.m);
      const f = car.siren && !car.wrecked ? flash(time, (car.id * 0.137) % CYCLE) : { red: 0, blue: 0 };
      this.red.setColorAt(n, this.c.setRGB(f.red ? LIT : DIM, f.red ? LIT * 0.06 : DIM * 0.1, f.red ? LIT * 0.04 : DIM * 0.1));
      this.blue.setColorAt(n, this.c.setRGB(f.blue ? LIT * 0.05 : DIM * 0.1, f.blue ? LIT * 0.25 : DIM * 0.2, f.blue ? LIT : DIM));
      if (car.siren && !car.wrecked) {
        const d = Math.hypot(car.x - this.camPos.x, car.z - this.camPos.z);
        if (!nearest || d < nearest.d) nearest = { car, d };
      }
      n++;
    }
    this.drawn = n;
    for (const mesh of [this.housing, this.red, this.blue]) {
      mesh.count = n;
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
    if (this.lights.length) {
      const f = nearest && nearest.d < 60 ? flash(time, (nearest.car.id * 0.137) % CYCLE) : { red: 0, blue: 0 };
      if (nearest) {
        this.bodyMatrix(nearest.car, this.m).multiply(this.local);
        this.p.setFromMatrixPosition(this.m);
      }
      this.lights.forEach((light, i) => {
        light.intensity = (i === 0 ? f.red : f.blue) * 18;
        light.position.copy(this.p).add({ x: 0, y: 0.25, z: 0 } as THREE.Vector3);
      });
    }
  }

  dispose(): void {
    for (const mesh of [this.housing, this.red, this.blue]) mesh.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const l of this.lights) l.dispose();
  }
}
