import * as THREE from 'three/webgpu';
import { instancedDynamicBufferAttribute, texture } from 'three/tsl';
import { CAR_ROOF, createRng, SMOKE_HEALTH, WATER_LEVEL } from '@game/shared';
import { tyreLevel } from './audio/vehicle-sound';

/**
 * Client-only fire and smoke: camera-facing puffs in two instanced draws (flames over
 * smoke), plus one shared flash light and camera shake for explosions. Nothing here is synced.
 * Ported in spirit from the old game's explosion-fx.js (core flash, fire lobes, smoke column,
 * ground skirt) without its pools of separate meshes.
 */

interface Puff {
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  age: number; life: number;
  s0: number; s1: number;
  /** Colour at birth and at death. */
  c0: THREE.Color; c1: THREE.Color;
  alpha: number;
  /** Upward acceleration (buoyancy); drag slows the throw. */
  lift: number;
  drag: number;
  spin: number;
  /** Lowest the puff may sink (smoke stays over the street; blood in the bay doesn't). */
  floor: number;
  /** A flow it is carried on that drag doesn't slow (the bay's current under water). */
  wx: number;
  wz: number;
}

/** A rocket lays a smoke puff every this many metres of its flight (further apart on the low tier). */
const TRAIL_STEP = 0.6;

class PuffLayer {
  readonly mesh: THREE.InstancedMesh;
  private puffs: Puff[] = [];
  private free: Puff[] = [];
  private fade: Float32Array;
  private fadeAttr: THREE.InstancedBufferAttribute;
  private material: THREE.MeshBasicNodeMaterial;
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private roll = new THREE.Quaternion();
  private axis = new THREE.Vector3(0, 0, 1);
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private c = new THREE.Color();

  /** `front` layers draw after the others (flames over smoke). Both blend normally: additive flames vanish against a sunlit street. */
  constructor(geometry: THREE.PlaneGeometry, map: THREE.Texture, readonly capacity: number, front: boolean) {
    this.fade = new Float32Array(capacity);
    this.fadeAttr = new THREE.InstancedBufferAttribute(this.fade, 1);
    this.fadeAttr.setUsage(THREE.DynamicDrawUsage);
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.NormalBlending, fog: true });
    this.material.colorNode = texture(map).rgb;
    this.material.opacityNode = texture(map).a.mul(instancedDynamicBufferAttribute(this.fadeAttr));
    this.mesh = new THREE.InstancedMesh(geometry, this.material, capacity);
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.mesh.count = 0;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = front ? 3 : 2;
  }

  get active(): number {
    return this.puffs.length;
  }

  /** Oldest puffs are recycled when the layer is full, so a big blast never allocates past capacity. */
  spawn(): Puff {
    let puff = this.free.pop();
    if (!puff) {
      if (this.puffs.length >= this.capacity) puff = this.puffs.shift()!;
      else puff = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 0, life: 1, s0: 1, s1: 1, c0: new THREE.Color(), c1: new THREE.Color(), alpha: 1, lift: 0, drag: 0, spin: 0, floor: 0.1, wx: 0, wz: 0 };
    }
    puff.age = 0;
    puff.floor = 0.1;
    puff.wx = 0;
    puff.wz = 0;
    this.puffs.push(puff);
    return puff;
  }

  /** The first renders draw one invisible puff so the material compiles at load, not on the first explosion. */
  private warm = 3;

  update(dt: number, camera: THREE.Camera, tint: number): void {
    let n = 0;
    if (this.warm > 0 && this.puffs.length === 0) {
      this.warm--;
      this.fade[0] = 0;
      this.mesh.setMatrixAt(0, this.m.makeScale(0.001, 0.001, 0.001));
      n = 1;
    }
    for (let i = 0; i < this.puffs.length; i++) {
      const f = this.puffs[i]!;
      f.age += dt;
      if (f.age >= f.life) {
        this.free.push(f);
        this.puffs.splice(i--, 1);
        continue;
      }
      const drag = Math.exp(-f.drag * dt);
      f.vx *= drag;
      f.vz *= drag;
      f.vy = f.vy * drag + f.lift * dt;
      f.x += (f.vx + f.wx) * dt;
      f.y = Math.max(f.floor, f.y + f.vy * dt);
      f.z += (f.vz + f.wz) * dt;
      const t = f.age / f.life;
      // Grow fast then slow, fade in over the first tenth and out over the back half.
      const size = f.s0 + (f.s1 - f.s0) * (1 - (1 - t) * (1 - t));
      this.fade[n] = f.alpha * Math.min(1, t * 10) * Math.min(1, (1 - t) * 2);
      this.roll.setFromAxisAngle(this.axis, f.spin * f.age + i);
      this.q.copy(camera.quaternion).multiply(this.roll);
      this.m.compose(this.p.set(f.x, f.y, f.z), this.q, this.s.setScalar(size));
      this.mesh.setMatrixAt(n, this.m);
      this.c.copy(f.c0).lerp(f.c1, t).multiplyScalar(tint);
      this.mesh.setColorAt(n, this.c);
      n++;
    }
    this.mesh.count = n;
    this.mesh.instanceMatrix.needsUpdate = true;
    if (this.mesh.instanceColor) this.mesh.instanceColor.needsUpdate = true;
    this.fadeAttr.needsUpdate = true;
  }

  dispose(): void {
    this.material.dispose();
    this.mesh.dispose();
  }
}

/** A soft round puff with some lumps, generated so there's no texture file to load. */
function puffTexture(): THREE.DataTexture {
  const size = 64;
  const data = new Uint8Array(size * size * 4);
  const rng = createRng(7);
  const lumps = Array.from({ length: 9 }, () => ({ x: (rng.next() - 0.5) * 0.7, y: (rng.next() - 0.5) * 0.7, r: 0.25 + rng.next() * 0.25 }));
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size - 0.5;
      const v = (j + 0.5) / size - 0.5;
      let a = Math.max(0, 1 - Math.hypot(u, v) * 2) ** 0.9;
      for (const l of lumps) a = Math.max(a, 0.8 * Math.max(0, 1 - Math.hypot(u - l.x * 0.5, v - l.y * 0.5) / l.r) ** 1.2);
      a *= Math.max(0, 1 - Math.hypot(u, v) * 2) ** 0.35;
      const k = (j * size + i) * 4;
      data[k] = data[k + 1] = data[k + 2] = 255;
      data[k + 3] = Math.round(Math.min(1, a) * 255);
    }
  }
  const tex = new THREE.DataTexture(data, size, size);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.needsUpdate = true;
  return tex;
}

export interface CarState {
  id: number;
  x: number;
  /** Wheels' height (the street, a bridge's deck, the beach or the seabed); missing is the street. */
  y?: number;
  z: number;
  yaw: number;
  health: number;
  wrecked: boolean;
  /** For tyre smoke and the spray through the shallows: forward and sideways speed (m/s) and driven-wheel spin (0..1). */
  speed?: number;
  lateral?: number;
  wheelspin?: number | undefined;
  /** Tyres shot out (shared tyres.ts Wheel bits). */
  flats?: number | undefined;
  /** A boat: no tyres to smoke and no wheels to throw spray (its wake and bow wave are marine.ts's). */
  boat?: boolean;
}

/** Whether a vehicle gets the wheels' effects: tyre smoke, and white water thrown up as it ploughs through the sea. Not a boat. */
export function wheelEffects(c: Pick<CarState, 'boat'>): boolean {
  return !c.boat;
}

/** Wheel contact points in the car's frame (x right, z back), m, in Wheel bit order: FL, FR, RL, RR. */
const WHEELS = [[-0.86, -1.21], [0.86, -1.21], [-0.86, 1.31], [0.86, 1.31]] as const;
/** Above this road speed (m/s) a rim on the tarmac throws sparks. */
const SPARK_SPEED = 7;

/** The rear wheels' contact patches in the car's frame (x right, z back), m: where a burnout smokes. */
const REAR_WHEELS = [[-0.86, 1.3], [0.86, 1.3]] as const;

/** Burning wrecks keep flames for this long after the blast, then just smoke. */
const WRECK_FIRE = 12;
const WRECK_SMOKE = 40;

export class Effects {
  readonly group = new THREE.Group();
  private geometry = new THREE.PlaneGeometry(1, 1);
  private map = puffTexture();
  private fire: PuffLayer;
  private smoke: PuffLayer;
  private light: THREE.PointLight | null;
  private flash = 0;
  private shake = 0;
  private rng = createRng(1234);
  private emit = new Map<number, number>();
  private wreckAge = new Map<number, number>();
  private lastY = new Map<number, number>();
  private wet = new Map<number, number>();
  private tyreEmit = new Map<number, number>();
  private flatsSeen = new Map<number, number>();
  private sparkEmit = new Map<number, number>();
  /** Told when a car's tyre goes (world position of the wheel), for the bang. */
  onTyrePop?: (x: number, y: number, z: number) => void;
  private time = 0;
  /** Explosions seen, for tests. */
  blasts = 0;

  /** `detail` scales puff counts (low tier fewer); `light` false skips the flash light on the low tier. */
  constructor(private detail: number, withLight: boolean) {
    this.fire = new PuffLayer(this.geometry, this.map, Math.round(160 * detail), true);
    this.smoke = new PuffLayer(this.geometry, this.map, Math.round(220 * detail), false);
    this.group.add(this.smoke.mesh, this.fire.mesh);
    this.group.name = 'fx';
    this.light = withLight ? new THREE.PointLight(0xffa04a, 0.001, 40, 1.6) : null;
    if (this.light) this.group.add(this.light);
  }

  get puffs(): number {
    return this.fire.active + this.smoke.active;
  }

  private r(): number {
    return this.rng.next();
  }

  private count(base: number): number {
    return Math.max(1, Math.round(base * this.detail));
  }

  /** A vehicle explosion: white core, fire lobes, a smoke column, a ground skirt of dust, flash and shake. */
  blast(x: number, y: number, z: number, camera: THREE.Camera): void {
    this.blasts++;
    const core = this.fire.spawn();
    Object.assign(core, { x, y: y + 0.8, z, vx: 0, vy: 0, vz: 0, life: 0.2, s0: 1.5, s1: 4.5, alpha: 0.9, lift: 0, drag: 0, spin: 0 });
    core.c0.set(0xfff0c0);
    core.c1.set(0xffa040);
    for (let i = 0, n = this.count(16); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const up = 0.3 + this.r() * 0.9;
      const speed = 3 + this.r() * 4.5;
      const f = this.fire.spawn();
      Object.assign(f, { x, y: y + 0.6, z, vx: Math.cos(a) * speed, vy: up * speed, vz: Math.sin(a) * speed, life: 0.8 + this.r() * 0.7, s0: 1.4, s1: 3.4 + this.r() * 2.2, alpha: 1, lift: 2.5, drag: 2.2, spin: (this.r() - 0.5) * 2 });
      f.c0.set(i % 3 ? 0xff7a1a : 0xffb040);
      f.c1.set(0x24140c);
    }
    for (let i = 0, n = this.count(14); i < n; i++) {
      const jx = this.r() - 0.5;
      const jz = this.r() - 0.5;
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + jx * 1.5, y: y + 0.6, z: z + jz * 1.5, vx: jx * 1.6, vy: 1.4 + this.r() * 2.2, vz: jz * 1.6, life: 4 + this.r() * 4, s0: 1.8, s1: 6 + this.r() * 4, alpha: 0.75, lift: 0.5, drag: 0.6, spin: (this.r() - 0.5) * 0.6 });
      s.c0.set(i % 2 ? 0x2f2c2a : 0x4a4642);
      s.c1.set(0x8b867e);
    }
    // The ground skirt of dust, unless it went off in the air.
    for (let i = 0, n = y < 2.5 ? this.count(14) : 0; i < n; i++) {
      const a = ((i + this.r() * 0.6) / n) * Math.PI * 2;
      const speed = 7 + this.r() * 4;
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + Math.cos(a) * 0.6, y: 0.3, z: z + Math.sin(a) * 0.6, vx: Math.cos(a) * speed, vy: 0.3, vz: Math.sin(a) * speed, life: 1.4 + this.r(), s0: 0.6, s1: 2.6 + this.r() * 1.2, alpha: 0.55, lift: 0, drag: 2.4, spin: 0 });
      s.c0.set(0x7d776f);
      s.c1.set(0xaba59b);
    }
    this.flash = 1;
    const d = camera.position.distanceTo(new THREE.Vector3(x, y, z));
    this.shake = Math.min(1, Math.max(this.shake, 12 / (d * d * 0.06 + d + 4)));
    if (this.light) this.light.position.set(x, y + 3, z);
  }

  /**
   * A rocket's exhaust along its flight from (x0, y0, z0) to (x1, y1, z1) this frame: a white-hot flame at the motor and
   * a trail of grey smoke puffs laid every TRAIL_STEP metres, which swell, drift up and thin out behind it.
   */
  rocketTrail(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, dx: number, dy: number, dz: number): void {
    const flame = this.fire.spawn();
    Object.assign(flame, { x: x1 - dx * 0.35, y: y1 - dy * 0.35, z: z1 - dz * 0.35, vx: -dx * 4, vy: -dy * 4, vz: -dz * 4, life: 0.07, s0: 0.5, s1: 0.25, alpha: 1, lift: 0, drag: 0, spin: 3 });
    flame.c0.set(0xfff4d0);
    flame.c1.set(0xff9a30);
    flame.floor = -30;
    const length = Math.hypot(x1 - x0, y1 - y0, z1 - z0);
    const step = TRAIL_STEP / Math.min(1, this.detail);
    for (let d = length; d > 0; d -= step) {
      const k = d / (length || 1);
      const s = this.smoke.spawn();
      Object.assign(s, { x: x0 + (x1 - x0) * k - dx * 0.5 + (this.r() - 0.5) * 0.08, y: y0 + (y1 - y0) * k - dy * 0.5 + (this.r() - 0.5) * 0.08, z: z0 + (z1 - z0) * k - dz * 0.5 + (this.r() - 0.5) * 0.08, vx: (this.r() - 0.5) * 0.5, vy: 0.15 + this.r() * 0.3, vz: (this.r() - 0.5) * 0.5, life: 1.6 + this.r() * 1.4, s0: 0.25, s1: 1.3 + this.r() * 0.8, alpha: 0.55, lift: 0.2, drag: 1.2, spin: (this.r() - 0.5) * 0.8 });
      s.c0.set(0xd8d4cc);
      s.c1.set(0xb4afa6);
      s.floor = -30;
    }
  }

  /**
   * A rocket leaving the tube at (x, y, z) along (dx, dy, dz): a flash and a puff at the muzzle, and the backblast out
   * of the back of the tube `tube` metres behind, a cone of flame and a cloud of grey smoke and dust.
   */
  launch(x: number, y: number, z: number, dx: number, dy: number, dz: number, tube: number): void {
    const bx = x - dx * tube;
    const by = y - dy * tube;
    const bz = z - dz * tube;
    for (let i = 0, n = this.count(6); i < n; i++) {
      const f = this.fire.spawn();
      const speed = 6 + this.r() * 6;
      Object.assign(f, { x: bx, y: by, z: bz, vx: -dx * speed + (this.r() - 0.5) * 2, vy: -dy * speed + (this.r() - 0.5) * 2, vz: -dz * speed + (this.r() - 0.5) * 2, life: 0.12 + this.r() * 0.1, s0: 0.5, s1: 1.4, alpha: 1, lift: 0, drag: 4, spin: (this.r() - 0.5) * 4 });
      f.c0.set(0xffe0a0);
      f.c1.set(0xff7020);
      f.floor = -30;
    }
    for (let i = 0, n = this.count(14); i < n; i++) {
      const s = this.smoke.spawn();
      const speed = 3 + this.r() * 7;
      Object.assign(s, { x: bx, y: by, z: bz, vx: -dx * speed + (this.r() - 0.5) * 3, vy: -dy * speed + this.r() * 1.2, vz: -dz * speed + (this.r() - 0.5) * 3, life: 1.8 + this.r() * 1.6, s0: 0.5, s1: 2.2 + this.r() * 1.6, alpha: 0.6, lift: 0.3, drag: 2.2, spin: (this.r() - 0.5) * 0.8 });
      s.c0.set(i % 2 ? 0xa9a39a : 0x8f8a82);
      s.c1.set(0xc9c4bb);
      s.floor = -30;
    }
    const m = this.fire.spawn();
    Object.assign(m, { x, y, z, vx: dx * 3, vy: dy * 3, vz: dz * 3, life: 0.08, s0: 0.6, s1: 1.1, alpha: 1, lift: 0, drag: 0, spin: 0 });
    m.c0.set(0xfff0c0);
    m.c1.set(0xffa040);
    m.floor = -30;
    for (let i = 0, n = this.count(4); i < n; i++) {
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * 2 + (this.r() - 0.5), vy: dy * 2 + this.r() * 0.5, vz: dz * 2 + (this.r() - 0.5), life: 1.2 + this.r(), s0: 0.3, s1: 1.2, alpha: 0.5, lift: 0.3, drag: 2, spin: 0 });
      s.c0.set(0xc4bfb6);
      s.c1.set(0xd2cdc4);
      s.floor = -30;
    }
  }

  /**
   * The tank's main gun at the muzzle (x, y, z) firing along (dx, dy, dz): a big flash with fire lobes out of the
   * muzzle brake, a ring of smoke blown forward and sideways off it, and a shake for anyone close.
   */
  cannon(x: number, y: number, z: number, dx: number, dy: number, dz: number, camera?: THREE.Camera): void {
    const core = this.fire.spawn();
    Object.assign(core, { x, y, z, vx: dx * 8, vy: dy * 8, vz: dz * 8, life: 0.09, s0: 1.6, s1: 3, alpha: 1, lift: 0, drag: 0, spin: 0 });
    core.c0.set(0xfff4d0);
    core.c1.set(0xffa040);
    core.floor = -30;
    for (let i = 0, n = this.count(8); i < n; i++) {
      const speed = 10 + this.r() * 10;
      const f = this.fire.spawn();
      Object.assign(f, { x, y, z, vx: dx * speed + (this.r() - 0.5) * 4, vy: dy * speed + (this.r() - 0.5) * 3, vz: dz * speed + (this.r() - 0.5) * 4, life: 0.1 + this.r() * 0.1, s0: 0.8, s1: 1.8, alpha: 1, lift: 0, drag: 6, spin: (this.r() - 0.5) * 4 });
      f.c0.set(0xffe2a0);
      f.c1.set(0xff6a1a);
      f.floor = -30;
    }
    // The muzzle brake throws the gas out sideways as much as ahead.
    const sx = -dz;
    const sz = dx;
    for (let i = 0, n = this.count(18); i < n; i++) {
      const side = i % 3 === 0 ? 0 : i % 3 === 1 ? 1 : -1;
      const speed = 4 + this.r() * 8;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * speed * (side ? 0.4 : 1) + sx * side * speed + (this.r() - 0.5) * 2, vy: dy * speed + this.r() * 1.5, vz: dz * speed * (side ? 0.4 : 1) + sz * side * speed + (this.r() - 0.5) * 2, life: 2.5 + this.r() * 2.5, s0: 0.8, s1: 3.6 + this.r() * 2.4, alpha: 0.6, lift: 0.35, drag: 2, spin: (this.r() - 0.5) * 0.6 });
      s.c0.set(i % 2 ? 0x9d978e : 0x857f77);
      s.c1.set(0xc6c1b8);
      s.floor = -30;
    }
    this.flash = Math.max(this.flash, 0.6);
    if (camera) {
      const d = camera.position.distanceTo(new THREE.Vector3(x, y, z));
      this.shake = Math.min(1, Math.max(this.shake, 6 / (d * d * 0.08 + d + 4)));
    }
    if (this.light) this.light.position.set(x, y, z);
  }

  /** A tank shell's tracer between where it was drawn last frame and now: a short white-hot streak, no smoke. */
  shellTrail(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    for (let k = 0; k < 3; k++) {
      const t = k / 3;
      const f = this.fire.spawn();
      Object.assign(f, { x: x1 + (x0 - x1) * t, y: y1 + (y0 - y1) * t, z: z1 + (z0 - z1) * t, vx: 0, vy: 0, vz: 0, life: 0.05, s0: 0.35 - t * 0.15, s1: 0.1, alpha: 1 - t * 0.4, lift: 0, drag: 0, spin: 0 });
      f.c0.set(0xfff6dc);
      f.c1.set(0xffb050);
      f.floor = -30;
    }
  }

  /**
   * Blood in the water from a shark bite: a dark red cloud that spreads, drifts up a little and
   * thins out. `amount` 1 is a bite; a kill is bigger. `drift` is a current that carries the cloud along (m/s).
   */
  blood(x: number, y: number, z: number, amount = 1, drift?: { x: number; z: number }): void {
    for (let i = 0, n = this.count(10 * amount); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const speed = 0.4 + this.r() * 1.2;
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + (this.r() - 0.5) * 0.5, y: y + (this.r() - 0.5) * 0.4, z: z + (this.r() - 0.5) * 0.5, vx: Math.cos(a) * speed, vy: 0.1 + this.r() * 0.3, vz: Math.sin(a) * speed, life: 4 + this.r() * 4, s0: 0.5, s1: (2 + this.r() * 2) * Math.sqrt(amount), alpha: 0.7, lift: 0, drag: 0.8, spin: (this.r() - 0.5) * 0.4, floor: -30 });
      s.c0.set(i % 2 ? 0x5a0608 : 0x7a0c0c);
      s.c1.set(0x3a1612);
      if (drift) {
        s.wx = drift.x;
        s.wz = drift.z;
      }
    }
  }

  /**
   * A bullet hitting someone: a burst of dark droplets thrown on along the shot (`dx`, `dz`, unit) that falls and
   * splashes out at the ground. `amount` 1 is a body hit; a headshot is bigger.
   */
  spray(x: number, y: number, z: number, dx: number, dz: number, amount = 1): void {
    for (let i = 0, n = this.count(8 * amount); i < n; i++) {
      const speed = 1.5 + this.r() * 3;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * speed + (this.r() - 0.5) * 1.6, vy: 0.4 + this.r() * 1.6, vz: dz * speed + (this.r() - 0.5) * 1.6, life: 0.35 + this.r() * 0.35, s0: 0.05 + this.r() * 0.06, s1: 0.12 + this.r() * 0.12, alpha: 0.95, lift: -9.8, drag: 1.5, spin: 0, floor: y - 1.3 });
      s.c0.set(0x6a0508);
      s.c1.set(0x3a0204);
    }
    // A fine mist that hangs a moment where the round came out.
    for (let i = 0, n = this.count(3 * amount); i < n; i++) {
      const s = this.smoke.spawn();
      Object.assign(s, { x: x + dx * 0.15, y, z: z + dz * 0.15, vx: dx * (0.6 + this.r()), vy: (this.r() - 0.3) * 0.4, vz: dz * (0.6 + this.r()), life: 0.4 + this.r() * 0.3, s0: 0.12, s1: 0.45 * Math.sqrt(amount), alpha: 0.55, lift: -0.5, drag: 3, spin: (this.r() - 0.5) * 2, floor: y - 1.3 });
      s.c0.set(0x7a0a0c);
      s.c1.set(0x4a1210);
    }
  }

  /**
   * Blood pumping from a stump (an arterial spurt) along (dx, dy, dz) (unit): a narrow jet of drops that arcs down to
   * `floor`. `amount` 1 is a strong beat; it weakens as they bleed out.
   */
  gush(x: number, y: number, z: number, dx: number, dy: number, dz: number, amount = 1, floor = y - 1.3): void {
    for (let i = 0, n = this.count(7 * amount); i < n; i++) {
      const speed = (1.6 + this.r() * 2.2) * Math.sqrt(amount);
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * speed + (this.r() - 0.5) * 0.5, vy: dy * speed + (this.r() - 0.2) * 0.6, vz: dz * speed + (this.r() - 0.5) * 0.5, life: 0.45 + this.r() * 0.4, s0: 0.03 + this.r() * 0.04, s1: 0.07 + this.r() * 0.08, alpha: 0.97, lift: -9.8, drag: 0.8, spin: 0, floor });
      s.c0.set(i % 3 ? 0x5e0407 : 0x7a0609);
      s.c1.set(0x350204);
    }
  }

  /**
   * A head blown apart: a wide burst of drops thrown on along the shot (dx, dz, unit) and up, and a red mist that
   * hangs a moment and drifts down. The bone and brain chunks are the dismemberment system's.
   */
  burst(x: number, y: number, z: number, dx: number, dz: number, amount = 1, floor = y - 1.7): void {
    for (let i = 0, n = this.count(46 * amount); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const spread = 1 + this.r() * 3.2;
      const on = 1.5 + this.r() * 5.5;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: dx * on + Math.cos(a) * spread, vy: 0.6 + this.r() * 3.8, vz: dz * on + Math.sin(a) * spread, life: 0.5 + this.r() * 0.6, s0: 0.04 + this.r() * 0.06, s1: 0.1 + this.r() * 0.16, alpha: 0.97, lift: -9.8, drag: 1.1, spin: 0, floor });
      s.c0.set(i % 4 ? 0x5e0407 : 0x7e0a0c);
      s.c1.set(0x320204);
    }
    for (let i = 0, n = this.count(12 * amount); i < n; i++) {
      const s = this.smoke.spawn();
      const k = this.r();
      Object.assign(s, { x: x + dx * 0.25 * k, y: y + (this.r() - 0.4) * 0.2, z: z + dz * 0.25 * k, vx: dx * (0.8 + this.r() * 1.6) + (this.r() - 0.5), vy: (this.r() - 0.2) * 0.8, vz: dz * (0.8 + this.r() * 1.6) + (this.r() - 0.5), life: 0.9 + this.r() * 0.9, s0: 0.2, s1: 0.8 + this.r() * 0.7, alpha: 0.6, lift: -0.8, drag: 2.4, spin: (this.r() - 0.5) * 2, floor });
      s.c0.set(i % 3 ? 0x7a0a0c : 0x8a3a38);
      s.c1.set(0x4a1210);
    }
  }

  /** A bird hit in the air: a small red mist that drops and thins out in a second (the feathers are the birds' own). */
  spatter(x: number, y: number, z: number): void {
    for (let i = 0, n = this.count(6); i < n; i++) {
      const a = this.r() * Math.PI * 2;
      const speed = 0.6 + this.r() * 1.4;
      const s = this.smoke.spawn();
      Object.assign(s, { x, y, z, vx: Math.cos(a) * speed, vy: (this.r() - 0.3) * 1.2, vz: Math.sin(a) * speed, life: 0.7 + this.r() * 0.6, s0: 0.12, s1: 0.45 + this.r() * 0.3, alpha: 0.75, lift: -3, drag: 2.5, spin: (this.r() - 0.5) * 2, floor: -30 });
      s.c0.set(i % 2 ? 0x7a0a0c : 0x6a0508);
      s.c1.set(0x4a1210);
    }
  }

  /** Per frame for every visible car: tyre smoke in a burnout or slide, engine smoke when hurt, flames when burning, a smouldering wreck, and the sea. */
  car(c: CarState, dt: number): void {
    const wheels = wheelEffects(c);
    if (wheels) this.sea(c, dt);
    // Under the water there's no smoke or fire.
    if ((c.y ?? 0) + CAR_ROOF < WATER_LEVEL) return;
    if (wheels) {
      this.tyres(c, dt);
      this.rims(c, dt);
    }
    const burning = c.health <= 0 && !c.wrecked;
    let age = 0;
    if (c.wrecked) {
      age = (this.wreckAge.get(c.id) ?? 0) + dt;
      this.wreckAge.set(c.id, age);
      if (age > WRECK_SMOKE) return;
    } else this.wreckAge.delete(c.id);
    if (!c.wrecked && c.health >= SMOKE_HEALTH) return;
    // The engine sits in the rear of the Cheetah (mid-engine): +Z in the car's frame.
    const back = c.wrecked ? 0 : 1.2;
    const ex = c.x + Math.sin(c.yaw) * back;
    const ez = c.z + Math.cos(c.yaw) * back;
    const hurt = c.wrecked ? 1 : 1 - c.health / SMOKE_HEALTH;
    const flames = burning || (c.wrecked && age < WRECK_FIRE);
    const rate = (flames ? 26 : 4 + hurt * 10) * this.detail;
    let acc = (this.emit.get(c.id) ?? 0) + rate * dt;
    while (acc >= 1) {
      acc -= 1;
      const s = this.smoke.spawn();
      const dark = flames || hurt > 0.5;
      Object.assign(s, { x: ex + (this.r() - 0.5) * 0.6, y: (c.y ?? 0) + 1.1, z: ez + (this.r() - 0.5) * 0.6, vx: (this.r() - 0.5) * 0.5, vy: 1.6 + this.r(), vz: (this.r() - 0.5) * 0.5, life: 2.5 + this.r() * 2, s0: 0.5, s1: 2.4 + hurt * 2.5, alpha: dark ? 0.7 : 0.45, lift: 0.4, drag: 0.5, spin: (this.r() - 0.5) * 0.8 });
      s.c0.set(dark ? 0x262422 : 0x8a8781);
      s.c1.set(dark ? 0x5a5650 : 0xb4b0a8);
      if (flames && this.r() < 0.8) {
        const f = this.fire.spawn();
        Object.assign(f, { x: ex + (this.r() - 0.5) * 1.2, y: (c.y ?? 0) + 0.7 + this.r() * 0.4, z: ez + (this.r() - 0.5) * 1.6, vx: 0, vy: 1.8 + this.r() * 1.5, vz: 0, life: 0.45 + this.r() * 0.35, s0: 0.9, s1: 0.3, alpha: 0.9, lift: 1.5, drag: 1, spin: (this.r() - 0.5) * 3 });
        f.c0.set(this.r() < 0.5 ? 0xffb347 : 0xff8a2a);
        f.c1.set(0x6a1e05);
      }
    }
    this.emit.set(c.id, acc);
  }

  /**
   * A car in the sea: white water thrown up as it ploughs through the shallows (more the faster it goes), a burst
   * as it goes in deep, and bubbles streaming up from it while it sinks.
   */
  private sea(c: CarState, dt: number): void {
    const y = c.y ?? 0;
    const was = this.lastY.get(c.id);
    this.lastY.set(c.id, y);
    if (y >= WATER_LEVEL + 0.05) {
      this.wet.delete(c.id);
      return;
    }
    const speed = Math.abs(c.speed ?? 0);
    const [fx, fz] = [-Math.sin(c.yaw), -Math.cos(c.yaw)];
    const throw_ = (n: number, up: number, out: number, size: number) => {
      for (let i = 0; i < n; i++) {
        const side = this.r() < 0.5 ? -1 : 1;
        const a = this.r() * Math.PI * 2;
        const s = this.smoke.spawn();
        Object.assign(s, {
          x: c.x + fx * 1.6 * (this.r() * 2 - 0.5) + fz * side * 0.9, y: WATER_LEVEL + 0.05, z: c.z + fz * 1.6 * (this.r() * 2 - 0.5) - fx * side * 0.9,
          vx: Math.cos(a) * out + fx * speed * 0.3, vy: up * (0.6 + this.r() * 0.6), vz: Math.sin(a) * out + fz * speed * 0.3,
          life: 0.5 + this.r() * 0.5, s0: size * 0.4, s1: size, alpha: 0.85, lift: -9.8, drag: 1.2, spin: (this.r() - 0.5) * 2, floor: WATER_LEVEL - 0.1,
        });
        s.c0.set(0xf2f6f8);
        s.c1.set(0xd8e4ea);
      }
    };
    // In deep, fast: one big burst.
    if (was !== undefined && was > WATER_LEVEL - 0.6 && y <= WATER_LEVEL - 0.6 && speed > 3) throw_(this.count(18 + speed), 3 + speed * 0.25, 1.5, 1.4);
    // Ploughing on with the wheels under: spray from the wheels, with the speed.
    if (speed > 1.5 && y > WATER_LEVEL - CAR_ROOF) {
      let acc = (this.wet.get(c.id) ?? 0) + Math.min(40, speed * 3) * this.detail * dt;
      const n = Math.floor(acc);
      acc -= n;
      this.wet.set(c.id, acc);
      throw_(n, 1 + speed * 0.12, 0.8, 0.7);
    }
    // Going down: bubbles from the cabin, up to the surface.
    if (was !== undefined && y < was - 1e-4) {
      let acc = (this.wet.get(-c.id - 1) ?? 0) + 18 * this.detail * dt;
      const n = Math.floor(acc);
      acc -= n;
      this.wet.set(-c.id - 1, acc);
      for (let i = 0; i < n; i++) {
        const s = this.smoke.spawn();
        const from = Math.min(WATER_LEVEL - 0.1, y + 0.8);
        Object.assign(s, {
          x: c.x + (this.r() - 0.5) * 1.6, y: from, z: c.z + (this.r() - 0.5) * 1.6, vx: 0, vy: 0.8 + this.r() * 0.8, vz: 0,
          life: Math.max(0.2, (WATER_LEVEL - from) / 1.2), s0: 0.08, s1: 0.22, alpha: 0.7, lift: 0.6, drag: 0.6, spin: 0, floor: -30,
        });
        s.c0.set(0xe8f2f6);
        s.c1.set(0xffffff);
      }
    }
  }

  /** Air let go by a sinking hull at (x, y, z), spread across `width`: bubbles that rise to the surface. */
  bubbles(x: number, y: number, z: number, n: number, width: number): void {
    for (let i = 0, m = this.count(n); i < m; i++) {
      const from = Math.min(WATER_LEVEL - 0.1, y + 0.4 + this.r() * 1.2);
      if (WATER_LEVEL - from < 0.05) continue;
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: x + (this.r() - 0.5) * width * 2, y: from, z: z + (this.r() - 0.5) * width * 2, vx: 0, vy: 0.8 + this.r() * 0.8, vz: 0,
        life: Math.max(0.2, (WATER_LEVEL - from) / 1.2), s0: 0.08, s1: 0.24, alpha: 0.7, lift: 0.6, drag: 0.6, spin: 0, floor: -30,
      });
      s.c0.set(0xe8f2f6);
      s.c1.set(0xffffff);
    }
  }

  /** Pale smoke rolling off the rear tyres while they spin or slide, thickest in a standing burnout. */
  private tyres(c: CarState, dt: number): void {
    const level = c.wrecked ? 0 : tyreLevel(c.lateral ?? 0, c.speed ?? 0, c.wheelspin);
    if (level < 0.15) {
      this.tyreEmit.delete(c.id);
      return;
    }
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    // Forward is (-sin, -cos); the smoke is left behind the car and spreads out.
    const fx = -sin * (c.speed ?? 0) + cos * (c.lateral ?? 0);
    const fz = -cos * (c.speed ?? 0) - sin * (c.lateral ?? 0);
    let acc = (this.tyreEmit.get(c.id) ?? 0) + 34 * level * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      const [wx, wz] = REAR_WHEELS[this.r() < 0.5 ? 0 : 1];
      const s = this.smoke.spawn();
      Object.assign(s, {
        x: c.x + cos * wx + sin * wz + (this.r() - 0.5) * 0.3,
        y: (c.y ?? 0) + 0.25,
        z: c.z - sin * wx + cos * wz + (this.r() - 0.5) * 0.3,
        vx: fx * 0.15 + (this.r() - 0.5) * 1.2,
        vy: 0.35 + this.r() * 0.5,
        vz: fz * 0.15 + (this.r() - 0.5) * 1.2,
        life: 1.4 + this.r() * 1.4,
        s0: 0.35,
        s1: 1.6 + level * 1.8,
        alpha: 0.32 + 0.25 * level,
        lift: 0.15,
        drag: 1.4,
        spin: (this.r() - 0.5) * 0.8,
      });
      s.c0.set(0xd8d6d2);
      s.c1.set(0xeceae6);
    }
    this.tyreEmit.set(c.id, acc);
  }

  /** Where wheel `k` (0..3, Wheel bit order) touches the road. */
  private wheelAt(c: CarState, k: number): [number, number] {
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    const [wx, wz] = WHEELS[k]!;
    return [c.x + cos * wx + sin * wz, c.z - sin * wx + cos * wz];
  }

  /** A tyre that has just gone puffs out rubber dust; a rim on the road at speed throws sparks behind it. */
  private rims(c: CarState, dt: number): void {
    const flats = c.wrecked ? 0 : (c.flats ?? 0);
    const before = this.flatsSeen.get(c.id);
    this.flatsSeen.set(c.id, flats);
    const y = c.y ?? 0;
    // A car first seen already on its rims didn't just lose them.
    const fresh = before === undefined ? 0 : flats & ~before;
    for (let k = 0; k < 4; k++) {
      if (!(fresh & (1 << k))) continue;
      const [x, z] = this.wheelAt(c, k);
      this.onTyrePop?.(x, y + 0.3, z);
      for (let i = 0; i < this.count(10); i++) {
        const a = this.r() * Math.PI * 2;
        const s = this.smoke.spawn();
        Object.assign(s, { x, y: y + 0.3, z, vx: Math.cos(a) * 2.2, vy: 0.6 + this.r() * 0.8, vz: Math.sin(a) * 2.2, life: 0.6 + this.r() * 0.5, s0: 0.25, s1: 0.9, alpha: 0.55, lift: 0.1, drag: 3, spin: (this.r() - 0.5) * 2 });
        s.c0.set(0x3a3734);
        s.c1.set(0x8a8580);
      }
    }
    const speed = Math.abs(c.speed ?? 0);
    if (!flats || speed < SPARK_SPEED) {
      this.sparkEmit.delete(c.id);
      return;
    }
    const sin = Math.sin(c.yaw);
    const cos = Math.cos(c.yaw);
    const back = Math.sign(c.speed ?? 0);
    let acc = (this.sparkEmit.get(c.id) ?? 0) + Math.min(60, speed * 2.5) * this.detail * dt;
    while (acc >= 1) {
      acc -= 1;
      let k = Math.floor(this.r() * 4);
      while (!(flats & (1 << k))) k = (k + 1) % 4;
      const [x, z] = this.wheelAt(c, k);
      const spread = (this.r() - 0.5) * 2;
      const f = this.fire.spawn();
      // Thrown back off the rim, low and fast, and falling.
      Object.assign(f, {
        x, y: y + 0.05, z,
        vx: sin * back * (2 + this.r() * 3) + cos * spread, vy: 0.6 + this.r() * 1.4, vz: cos * back * (2 + this.r() * 3) - sin * spread,
        life: 0.15 + this.r() * 0.2, s0: 0.09, s1: 0.03, alpha: 1, lift: -9.8, drag: 0.5, spin: 0, floor: y + 0.02,
      });
      f.c0.set(0xffe08a);
      f.c1.set(0xff7a1a);
    }
    this.sparkEmit.set(c.id, acc);
  }

  /** Forget a car that is gone (or respawned somewhere else). */
  forget(id: number): void {
    this.flatsSeen.delete(id);
    this.sparkEmit.delete(id);
    this.emit.delete(id);
    this.tyreEmit.delete(id);
    this.wreckAge.delete(id);
    this.lastY.delete(id);
    this.wet.delete(id);
    this.wet.delete(-id - 1);
  }

  /** `tint` darkens unlit smoke at night (0..1). */
  update(dt: number, camera: THREE.Camera, tint: number): void {
    this.time += dt;
    // Flames are HDR-bright so they read against a sunlit street and catch the bloom.
    this.fire.update(dt, camera, 1.7);
    this.smoke.update(dt, camera, tint);
    this.flash = Math.max(0, this.flash - dt * 2.6);
    // Never exactly zero: a light dropping out of the lighting setup recompiles every lit material.
    if (this.light) this.light.intensity = Math.max(0.001, 260 * this.flash * this.flash);
  }

  /** A short camera jolt (0..1) for a knock the player feels, like their car hitting someone. */
  jolt(amount: number): void {
    this.shake = Math.min(1, Math.max(this.shake, amount));
  }

  /** Nudges the camera for an explosion's shake. Call after the camera is placed, before rendering. */
  shakeCamera(camera: THREE.Camera, dt: number): void {
    if (this.shake <= 0.001) return;
    const a = this.shake * 0.35;
    camera.position.x += Math.sin(this.time * 61) * a;
    camera.position.y += Math.sin(this.time * 47 + 1) * a * 0.7;
    camera.position.z += Math.sin(this.time * 53 + 2) * a;
    this.shake = Math.max(0, this.shake - dt * 1.8);
  }

  dispose(): void {
    this.fire.dispose();
    this.smoke.dispose();
    this.geometry.dispose();
    this.map.dispose();
    this.light?.dispose();
  }
}
