import * as THREE from 'three/webgpu';
import { abs, clamp, float, instancedBufferAttribute, mix, mx_noise_float, pow, smoothstep, time, uv, vec3 } from 'three/tsl';

/** Flame sheets drawn at most (all pools together), in one draw. */
const MAX_SHEETS = 320;
/** Sheets per pool: a few, and more for a wider pool. */
const sheetsFor = (radius: number): number => Math.min(16, 3 + Math.round(radius * 4));

/** A small integer hash to 0..1, so each pool's sheets stand in the same places every frame. */
const hash = (n: number): number => {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
};

/**
 * The flames of burning fuel on the ground: upright sheets standing over each pool, turned to face the camera, each a
 * tongue of fire drawn by noise rising through it (a hot yellow-white root over the fuel, orange up the middle, ragged
 * dark red at the tips), so a pool reads as a sheet of licking fire rather than separate puffs. One instanced draw for
 * every pool; the sparks, glow and smoke stay particles in fx.ts. Unlit (it is the light), no scene lights.
 */
export class FireSheets {
  readonly mesh: THREE.InstancedMesh;
  private geometry = new THREE.PlaneGeometry(1, 1).translate(0, 0.5, 0);
  private material: THREE.MeshBasicNodeMaterial;
  private seed = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHEETS), 1).setUsage(THREE.DynamicDrawUsage);
  private heat = new THREE.InstancedBufferAttribute(new Float32Array(MAX_SHEETS), 1).setUsage(THREE.DynamicDrawUsage);
  private n = 0;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private up = new THREE.Vector3(0, 1, 0);
  private clock = 0;

  constructor() {
    const seed = instancedBufferAttribute(this.seed, 'float' as const) as unknown as ReturnType<typeof float>;
    const heat = instancedBufferAttribute(this.heat, 'float' as const) as unknown as ReturnType<typeof float>;
    const u = uv().x;
    const v = uv().y;
    // Rising noise, stretched upwards, two octaves; it eats into the flame shape from the edges and the top, tearing the
    // tip into separate licks.
    const rise = time.mul(2.6);
    const n1 = mx_noise_float(vec3(u.mul(4.2).add(seed.mul(17)), v.mul(2.8).sub(rise), seed.mul(5))).mul(0.5).add(0.5);
    const n2 = mx_noise_float(vec3(u.mul(10).sub(seed.mul(9)), v.mul(6.5).sub(rise.mul(1.8)), seed.mul(3).add(4))).mul(0.5).add(0.5);
    const noise = n1.mul(0.65).add(n2.mul(0.35));
    // A tongue: full at the root, narrowing up to a point, swaying side to side more the higher it climbs.
    const sway = mx_noise_float(vec3(v.mul(1.4).sub(time.mul(1.3)), seed.mul(11), 0)).mul(0.22).mul(v);
    const x = abs(u.sub(0.5).sub(sway)).mul(2);
    const width = pow(float(1).sub(v), 0.5);
    const body = clamp(float(1).sub(pow(x.div(width.max(0.001)), 1.6)), 0, 1);
    // Noise eats deep into the tongue, so it tears into ragged licks rather than a clean triangle (#946).
    const shape = body.mul(float(1.1).sub(v.mul(0.6))).sub(noise.mul(1.3)).add(0.5);
    // A soft edge: a crisp one read as a flat orange cut-out pasted in a window (#946).
    const mask = smoothstep(0.0, 0.32, shape).mul(smoothstep(0, 0.1, v));
    // How hot this part burns: deep in the flame and low over the fuel hottest, the frayed edges and tips coolest.
    const core = clamp(shape.mul(1.5).add(float(0.2).sub(v.mul(0.45))), 0, 1);
    // AgX washes bright fire toward peach and white, so the inputs are redder and kept low; only the very core goes yellow.
    const red = vec3(0.7, 0.05, 0.0);
    const orange = vec3(1.35, 0.25, 0.0);
    const yellow = vec3(1.7, 0.75, 0.1);
    const colour = mix(mix(red, orange, smoothstep(0.05, 0.3, core)), yellow, smoothstep(0.5, 0.9, core));
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.material.colorNode = colour.mul(heat.mul(0.3).add(0.85));
    // Thinner at the frayed edges, so the flames don't read as cut-out cards.
    this.material.opacityNode = mask.mul(smoothstep(0, 0.45, core).mul(0.5).add(0.5)).mul(clamp(heat.mul(1.4), 0, 1));
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, MAX_SHEETS);
    this.mesh.name = 'fire-sheets';
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 2;
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  }

  /** Starts a frame's sheets. `dt` moves the flicker on. */
  begin(dt: number): void {
    this.n = 0;
    this.clock += dt;
  }

  /** A burning pool `id` of `radius` at (x, y, z), `heat` 0..~1.3, seen from `camera`. */
  add(id: number, x: number, y: number, z: number, radius: number, heat: number, camera: THREE.Camera): void {
    if (radius <= 0.05 || heat <= 0) return;
    const count = sheetsFor(radius);
    const fierce = Math.min(1.3, heat);
    for (let i = 0; i < count && this.n < MAX_SHEETS; i++) {
      const k = id * 37 + i;
      const a = hash(k) * Math.PI * 2;
      const edge = i === 0 ? 0 : Math.sqrt(hash(k + 911)) * 0.88;
      const px = x + Math.cos(a) * radius * edge;
      const pz = z + Math.sin(a) * radius * edge;
      const sd = hash(k + 77);
      // Taller over the middle of the pool, low at its edge, each flickering on its own beat.
      const flicker = 0.86 + 0.14 * Math.sin(this.clock * (6 + sd * 5) + sd * 40);
      const h = (0.9 + hash(k + 5) * 0.9) * (1.15 - edge * 0.55) * (0.55 + 0.45 * Math.min(1, fierce)) * Math.min(1.6, 0.6 + radius * 0.4) * flicker;
      const w = h * (0.42 + hash(k + 13) * 0.2) + 0.2;
      this.q.setFromAxisAngle(this.up, Math.atan2(camera.position.x - px, camera.position.z - pz));
      this.m.compose(this.p.set(px, y + 0.01, pz), this.q, this.s.set(w, h, 1));
      this.mesh.setMatrixAt(this.n, this.m);
      this.seed.setX(this.n, sd);
      this.heat.setX(this.n, fierce);
      this.n++;
    }
  }

  /** Ends the frame: uploads what was added. */
  end(): void {
    this.mesh.count = this.n;
    this.mesh.visible = this.n > 0;
    if (this.n === 0) return;
    this.mesh.instanceMatrix.needsUpdate = true;
    this.seed.needsUpdate = true;
    this.heat.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.mesh.dispose();
    this.geometry.dispose();
    this.material.dispose();
  }
}
