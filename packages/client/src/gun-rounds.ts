import * as THREE from 'three/webgpu';

const MAX = 64;
/** Speed a drawn round flies at (m/s): slower than a real 30 mm so the eye can follow it down the range. */
const SPEED = 650;
/** Streak length (m) and its minimum width (m). The width grows with distance so a far round is still a bright mark. */
const LENGTH = 20;
const MIN_WIDTH = 0.35;

/**
 * Where a round's streak is along its path `age` seconds after it left: the head flies at SPEED and stops where the
 * round lands, the tail follows LENGTH behind it and keeps going until it reaches the landing point too, so the streak
 * shrinks into the impact and is gone. `done` once the tail is there. Pure, for tests.
 */
export function roundSpan(age: number, dist: number): { head: number; tail: number; done: boolean } {
  const flown = Math.max(0, age) * SPEED;
  const head = Math.min(dist, flown);
  const tail = Math.min(dist, Math.max(0, flown - LENGTH));
  return { head, tail, done: age >= 0 && flown - LENGTH >= dist };
}

interface Round {
  from: THREE.Vector3;
  dir: THREE.Vector3;
  dist: number;
  /** Seconds since it left (negative while it waits its turn in the burst). */
  age: number;
  live: boolean;
  fired: boolean;
}

/** Aircraft gun tracers: glowing streaks that fly from the muzzle to where the round lands, in one instanced draw. */
export class GunRounds {
  readonly mesh: THREE.InstancedMesh;
  /** Called once when a round reaches the end of its path. */
  onLand?: (x: number, y: number, z: number, dx: number, dy: number, dz: number) => void;
  private rounds: Round[] = [];
  private next = 0;
  private texture: THREE.CanvasTexture;
  private material: THREE.MeshBasicNodeMaterial;
  private m = new THREE.Matrix4();
  private a = new THREE.Vector3();
  private b = new THREE.Vector3();
  private c = new THREE.Vector3();
  private n = new THREE.Vector3();
  private zero = new THREE.Matrix4().makeScale(0, 0, 0);

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 8;
    canvas.height = 64;
    const g = canvas.getContext('2d')!;
    // Bright white-hot head at the top, a long orange tail that fades to nothing; soft at the sides.
    const grad = g.createLinearGradient(0, 0, 0, 64);
    grad.addColorStop(0, 'rgba(255,250,225,1)');
    grad.addColorStop(0.12, 'rgba(255,215,120,0.95)');
    grad.addColorStop(0.55, 'rgba(255,140,40,0.45)');
    grad.addColorStop(1, 'rgba(255,90,20,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 8, 64);
    const side = g.createLinearGradient(0, 0, 8, 0);
    side.addColorStop(0, 'rgba(0,0,0,1)');
    side.addColorStop(0.5, 'rgba(0,0,0,0)');
    side.addColorStop(1, 'rgba(0,0,0,1)');
    g.globalCompositeOperation = 'destination-out';
    g.fillStyle = side;
    g.fillRect(0, 0, 8, 64);
    this.texture = new THREE.CanvasTexture(canvas);
    this.texture.colorSpace = THREE.SRGBColorSpace;
    this.material = new THREE.MeshBasicNodeMaterial({ map: this.texture, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false, fog: false });
    this.mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1), this.material, MAX);
    this.mesh.frustumCulled = false;
    this.mesh.name = 'gun-rounds';
    this.mesh.renderOrder = 6;
    for (let i = 0; i < MAX; i++) {
      this.mesh.setMatrixAt(i, this.zero);
      this.rounds.push({ from: new THREE.Vector3(), dir: new THREE.Vector3(), dist: 0, age: 0, live: false, fired: false });
    }
  }

  /** A round from `from` to `to`, leaving `delay` seconds from now. */
  add(from: readonly number[], to: readonly number[], delay = 0): void {
    const i = this.next;
    const r = this.rounds[i]!;
    this.next = (this.next + 1) % MAX;
    r.from.set(from[0]!, from[1]!, from[2]!);
    r.dir.set(to[0]! - from[0]!, to[1]! - from[1]!, to[2]! - from[2]!);
    r.dist = r.dir.length();
    // Too short to draw (or not a number): nothing flies. The slot's old round, if any, is over too.
    if (!(r.dist >= 0.5) || !Number.isFinite(r.dist)) {
      r.live = false;
      this.mesh.setMatrixAt(i, this.zero);
      this.mesh.instanceMatrix.needsUpdate = true;
      return;
    }
    r.dir.divideScalar(r.dist);
    r.age = -delay;
    r.live = true;
    r.fired = false;
  }

  get active(): number {
    let n = 0;
    for (const r of this.rounds) if (r.live) n++;
    return n;
  }

  update(dt: number, camera: THREE.Camera): void {
    for (let i = 0; i < MAX; i++) {
      const r = this.rounds[i]!;
      if (!r.live) continue;
      r.age += dt;
      const { head, tail, done } = roundSpan(r.age, r.dist);
      if (!r.fired && r.age >= 0 && head >= r.dist) {
        r.fired = true;
        this.onLand?.(r.from.x + r.dir.x * r.dist, r.from.y + r.dir.y * r.dist, r.from.z + r.dir.z * r.dist, r.dir.x, r.dir.y, r.dir.z);
      }
      // Still waiting its turn in the burst, or all of it has reached where it landed: nothing to draw.
      if (r.age < 0 || done) {
        if (done) r.live = false;
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      const len = Math.max(0.01, head - tail);
      this.c.copy(r.from).addScaledVector(r.dir, (head + tail) / 2);
      this.a.copy(camera.position).sub(this.c);
      const d = this.a.length() || 1;
      this.a.divideScalar(d);
      this.b.crossVectors(r.dir, this.a);
      const bl = this.b.length();
      if (bl < 1e-3) {
        this.mesh.setMatrixAt(i, this.zero);
        continue;
      }
      this.b.multiplyScalar(Math.max(MIN_WIDTH, d * 0.008) / bl);
      // x: sideways (the camera-facing width), y: along the flight (head at +y), z: toward the camera.
      this.n.copy(this.a);
      this.a.set(r.dir.x * len, r.dir.y * len, r.dir.z * len);
      this.m.makeBasis(this.b, this.a, this.n);
      this.m.setPosition(this.c);
      this.mesh.setMatrixAt(i, this.m);
    }
    this.mesh.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
    this.texture.dispose();
    this.mesh.dispose();
  }
}
