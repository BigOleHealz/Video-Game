import * as THREE from 'three/webgpu';
import { birdKey, BirdKind, birdPose, FLOCKS, isWader, liveScare, TICK_HZ, WATER_LEVEL, type BirdPose, type BirdStateMessage } from '@game/shared';
import type { AssetLibrary } from './assets';

/**
 * Sawgrass Island's and Mangrove Key's wading birds (shared/birds.ts egret and heron flocks), posed from the tick like the gulls: one
 * instanced draw of bodies per species, and two of wings for the ones in the air.
 *
 * The bodies are the sourced birds standing at rest (glades/egret, glades/heron; tools/assets/src/make-wading-bird.ts),
 * stood on the bed in the shallows and turned the way the pose stalks. In the air the same body is laid forward, bill
 * ahead and legs trailing, as a heron or egret flies, and broad wings (authored here at the species' real span and
 * colours) beat slow and deep from its shoulders. Nothing loads until the camera is near one of their places.
 */

interface Species {
  kind: BirdKind;
  model: string;
  /** Height of the body's middle over the feet, standing (m): the pivot it's laid forward about in flight. */
  body: number;
  /** One wing's reach and chord (m), its feathers' colour and its hand's (the primaries). */
  span: number;
  chord: number;
  colour: number;
  tips: number;
  /** Wingbeats a second, working hard. */
  beat: number;
}

const SPECIES: readonly Species[] = [
  // Great egret: about 1.4 m across, all white.
  { kind: BirdKind.Egret, model: 'glades/egret', body: 0.6, span: 0.68, chord: 0.26, colour: 0xf1f1ec, tips: 0xe9e9e2, beat: 2.4 },
  // Great blue heron: about 1.8 m across, blue-grey with near-black primaries.
  { kind: BirdKind.Heron, model: 'glades/heron', body: 0.72, span: 0.88, chord: 0.33, colour: 0x7f8b98, tips: 0x2a2e35, beat: 2 },
];

/** How far the body leans forward in flight (rad): bill ahead, legs out behind. */
const FLIGHT_PITCH = -1.35;
/** How close the camera comes to the island before the birds load (m past its box). */
const LOAD_LEAD = 900;
/** Where waders feed: Sawgrass Island and Mangrove Key (shared/world/mangrove-birds.ts), each a box (world x/z). */
const AREAS = [
  { west: 700, east: 2300, north: -3050, south: -950 },
  { west: 1660, east: 1880, north: -560, south: -260 },
];

/** One wing, hinged at the origin (the shoulder) and reaching out along +X: a broad rounded arm, the hand fingered at its tip. */
function wingGeometry(s: Species): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  const L = s.span;
  const C = s.chord;
  // Leading edge out to the wrist and tip, then the trailing edge back with the primaries' fingers.
  shape.moveTo(0, -C * 0.35);
  shape.quadraticCurveTo(L * 0.35, -C * 0.55, L * 0.62, -C * 0.42);
  shape.lineTo(L * 0.95, -C * 0.15);
  for (let k = 0; k < 5; k++) {
    const x = L * (1 - k * 0.07);
    shape.lineTo(x, -C * 0.05 + k * C * 0.1);
    shape.lineTo(x - L * 0.035, C * 0.02 + k * C * 0.1);
  }
  shape.quadraticCurveTo(L * 0.4, C * 0.7, 0, C * 0.45);
  shape.lineTo(0, -C * 0.35);
  const g = new THREE.ShapeGeometry(shape, 6).rotateX(Math.PI / 2);
  const pos = g.attributes.position!;
  const colours = new Float32Array(pos.count * 3);
  const a = new THREE.Color(s.colour);
  const b = new THREE.Color(s.tips);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.copy(a).lerp(b, THREE.MathUtils.smoothstep(pos.getX(i) / L, 0.55, 0.7));
    colours.set([c.r, c.g, c.b], i * 3);
  }
  g.setAttribute('color', new THREE.BufferAttribute(colours, 3));
  return g;
}

interface Kind {
  species: Species;
  max: number;
  bodies: THREE.InstancedMesh | null;
  /** The model's own node transform (its positions are quantized: the node scales them back to metres). */
  src: THREE.Matrix4;
  left: THREE.InstancedMesh;
  right: THREE.InstancedMesh;
  wingGeometry: THREE.BufferGeometry;
}

export class WadersView {
  readonly group = new THREE.Group();
  private readonly wingMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  private readonly kinds: Kind[];
  private readonly owned: THREE.Material[] = [];
  private readonly pose: BirdPose = { x: 0, y: 0, z: 0, yaw: 0, bank: 0, flap: 0, perched: false };
  private readonly m = new THREE.Matrix4();
  private readonly w = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly e = new THREE.Euler();
  private readonly p = new THREE.Vector3();
  private readonly p2 = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);
  private loading = false;
  private disposed = false;
  /** Birds drawn last frame, and the tick they were drawn at (tests, the debug hook). */
  drawn = 0;
  tick = 0;

  /** `range`: how far out they're drawn (m); `lod`: which of the models' levels; `shadows` on Medium and up. */
  constructor(private readonly assets: AssetLibrary | null, private readonly range: number, private readonly lod: number, private readonly shadows: boolean) {
    this.group.name = 'waders';
    this.kinds = SPECIES.map((species) => {
      const max = FLOCKS.reduce((n, f) => n + (f.kind === species.kind ? f.count : 0), 0);
      const wings = wingGeometry(species);
      const mesh = (g: THREE.BufferGeometry, m: THREE.Material) => {
        const im = new THREE.InstancedMesh(g, m, Math.max(1, max));
        im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
        im.count = 0;
        im.frustumCulled = false;
        im.castShadow = shadows;
        return im;
      };
      const kind: Kind = { species, max, bodies: null, src: new THREE.Matrix4(), left: mesh(wings, this.wingMaterial), right: mesh(wings, this.wingMaterial), wingGeometry: wings };
      this.group.add(kind.left, kind.right);
      return kind;
    });
  }

  private async load(): Promise<void> {
    const a = this.assets;
    if (!a) return;
    for (const k of this.kinds) {
      if (!a.has(k.species.model)) continue;
      const gltf = await a.gltf(k.species.model, Math.min(this.lod, Math.max(0, a.lods(k.species.model) - 1))).catch(() => null);
      if (!gltf || this.disposed) return;
      gltf.scene.updateMatrixWorld(true);
      let src: THREE.Mesh | null = null;
      gltf.scene.traverse((o) => {
        if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh;
      });
      if (!src) continue;
      const from = (src as THREE.Mesh).material as THREE.MeshStandardMaterial;
      const material = new THREE.MeshStandardNodeMaterial({ map: from.map, normalMap: from.normalMap, vertexColors: !from.map, roughness: 0.85, metalness: 0 });
      this.owned.push(material);
      const im = new THREE.InstancedMesh((src as THREE.Mesh).geometry, material, Math.max(1, k.max));
      im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      im.count = 0;
      im.frustumCulled = false;
      im.castShadow = this.shadows;
      im.name = `wader-${k.species.model}`;
      k.src.copy((src as THREE.Mesh).matrixWorld);
      k.bodies = im;
      this.group.add(im);
    }
  }

  /** Each frame: the waders at `tick` near `eye`, given the server's birds (scares, who's down). */
  frame(tick: number, eye: THREE.Vector3, state: BirdStateMessage | null): void {
    this.tick = tick;
    let away = Infinity;
    for (const a of AREAS) away = Math.min(away, Math.hypot(Math.max(a.west - eye.x, 0, eye.x - a.east), Math.max(a.north - eye.z, 0, eye.z - a.south)));
    if (!this.loading && away < this.range + LOAD_LEAD) {
      this.loading = true;
      void this.load();
    }
    let drawn = 0;
    for (const k of this.kinds) {
      let n = 0;
      let wings = 0;
      if (k.bodies && away < this.range) {
        const seconds = tick / TICK_HZ;
        for (let f = 0; f < FLOCKS.length; f++) {
          const flock = FLOCKS[f]!;
          if (flock.kind !== k.species.kind || Math.hypot(flock.x - eye.x, flock.z - eye.z) > this.range + 80) continue;
          const scare = liveScare(state?.scares[f], tick, flock);
          for (let i = 0; i < flock.count; i++) {
            const key = birdKey(f, i);
            const down = state?.down.find((d) => d.key === key);
            if (down && tick >= down.at && tick < down.until) continue;
            const b = birdPose(flock, i, seconds, scare, this.pose);
            if (Math.hypot(b.x - eye.x, b.y - eye.y, b.z - eye.z) > this.range) continue;
            this.place(k, n++, b);
            if (!b.perched) {
              this.wing(k.left, wings, b, seconds, i, -1, k.species);
              this.wing(k.right, wings, b, seconds, i, 1, k.species);
              wings++;
            }
          }
        }
      }
      if (k.bodies) {
        k.bodies.count = n;
        k.bodies.instanceMatrix.needsUpdate = true;
      }
      for (const mesh of [k.left, k.right]) {
        mesh.count = wings;
        mesh.instanceMatrix.needsUpdate = true;
      }
      drawn += n;
    }
    this.drawn = drawn;
  }

  /** A body: standing on the bed, or laid forward about its middle in the air (this.m keeps the flying frame for the wings). */
  private place(k: Kind, n: number, b: BirdPose): void {
    const s = k.species;
    if (b.perched) {
      this.e.set(0, b.yaw, 0, 'YXZ');
      this.q.setFromEuler(this.e);
      this.m.compose(this.p.set(b.x, b.y, b.z), this.q, this.one);
      k.bodies!.setMatrixAt(n, this.m2.multiplyMatrices(this.m, k.src));
      return;
    }
    // The flying frame: at the body's middle, turned, banked, then the standing model laid forward under it, more as it
    // climbs off the water (it springs up standing and levels out in its first metre or so).
    const level = THREE.MathUtils.smoothstep(b.y, WATER_LEVEL - 0.2, WATER_LEVEL + 1.4);
    this.e.set(0, b.yaw, b.bank * level, 'YXZ');
    this.q.setFromEuler(this.e);
    this.m.compose(this.p.set(b.x, b.y + s.body, b.z), this.q, this.one);
    this.e.set(FLIGHT_PITCH * level, 0, 0, 'YXZ');
    this.q.setFromEuler(this.e);
    this.w.compose(this.p2.set(0, 0, 0), this.q, this.one);
    this.w.multiply(this.m2.makeTranslation(0, -s.body, 0)).multiply(k.src);
    k.bodies!.setMatrixAt(n, this.m2.multiplyMatrices(this.m, this.w));
  }

  /** A wing at the flying frame's shoulder: deep slow beats, a glide's slight droop. */
  private wing(mesh: THREE.InstancedMesh, n: number, b: BirdPose, seconds: number, index: number, side: -1 | 1, s: Species): void {
    const beat = Math.sin(seconds * Math.PI * 2 * s.beat + index * 1.7);
    const lift = -0.05 + b.flap * 0.8 * beat;
    this.e.set(0, 0, side * lift, 'YXZ');
    this.q.setFromEuler(this.e);
    this.w.compose(this.p.set(side * 0.05, 0.05, -0.02), this.q, this.p2.set(side, 1, 1));
    mesh.setMatrixAt(n, this.m2.multiplyMatrices(this.m, this.w));
  }

  /** The nearest live wader to (x, z) at `tick` (in the air only, if `flying`), for tests and the debug hook. */
  nearest(tick: number, x: number, z: number, state: BirdStateMessage | null, flying = false): BirdPose | null {
    let best: BirdPose | null = null;
    let bestD = Infinity;
    for (let f = 0; f < FLOCKS.length; f++) {
      const flock = FLOCKS[f]!;
      if (!isWader(flock.kind)) continue;
      const scare = liveScare(state?.scares[f], tick, flock);
      for (let i = 0; i < flock.count; i++) {
        const down = state?.down.find((d) => d.key === birdKey(f, i));
        if (down && tick >= down.at && tick < down.until) continue;
        const b = birdPose(flock, i, tick / TICK_HZ, scare);
        if (flying && b.perched) continue;
        const d = Math.hypot(b.x - x, b.z - z);
        if (d < bestD) {
          bestD = d;
          best = b;
        }
      }
    }
    return best;
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const k of this.kinds) {
      k.bodies?.dispose();
      k.left.dispose();
      k.right.dispose();
      k.wingGeometry.dispose();
    }
    for (const m of this.owned) m.dispose();
    this.wingMaterial.dispose();
  }
}

/** Whether flock `f` is one of the waders (the gulls' view leaves them to WadersView). */
export const waderFlock = (f: number): boolean => isWader(FLOCKS[f]!.kind);
