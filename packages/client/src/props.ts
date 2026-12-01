import * as THREE from 'three/webgpu';
import { color, mix, uniform, vertexColor } from 'three/tsl';
import { bridgesOf, CASINO_GARDEN, createRng, HARBOR_BEACH, MARE_PALMS, onBase, onLand, overBridge, signalLight, type BlockLayout } from '@game/shared';
import { groundPalmPoses } from './ground-zones';
import type { AssetLibrary } from './assets';
import { assemble } from './kit/assemble';
import type { Kit } from './kit/kit-view';
import type { Placement } from './kit/plan';

export interface PropPose {
  x: number;
  z: number;
  yaw: number;
}

/** True when a point is inside (or within `margin` of) any building footprint. */
function inBuilding(layout: BlockLayout, x: number, z: number, margin: number): boolean {
  return layout.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 + margin && Math.abs(z - b.z) < b.d / 2 + margin);
}

export interface SignalPose extends PropPose {
  /** 0 controls traffic on north-south roads, 1 on east-west roads. */
  group: 0 | 1;
}

/**
 * A mast-arm signal on each corner of every intersection, arm over the road. Corners (+x,+z)
 * and (-x,-z) reach over the east-west road and face its traffic; the other two over the
 * north-south road. Derived from the roads, so any layout gets them.
 */
export function signalPoses(layout: BlockLayout): SignalPose[] {
  const out: SignalPose[] = [];
  const ns = layout.roads.filter((r) => r.axis === 'ns');
  const ew = layout.roads.filter((r) => r.axis === 'ew');
  for (const a of ns) {
    for (const b of ew) {
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          const x = a.at + sx * (a.width / 2 + 0.7);
          const z = b.at + sz * (b.width / 2 + 0.7);
          if (!onLand(layout, x, z) || inBuilding(layout, x, z, 0.3)) continue;
          // Only where both roads actually reach the crossing.
          if (b.at < a.from || b.at > a.to || a.at < b.from || a.at > b.to) continue;
          // Which arms the junction has: a road that ends at the other's far kerb has none past it (a T or a corner).
          const arms = { n: a.from < b.at - b.width / 2 - 0.01, s: a.to > b.at + b.width / 2 + 0.01, w: b.from < a.at - a.width / 2 - 0.01, e: b.to > a.at + a.width / 2 + 0.01 };
          // A bend (two arms) needs no signals.
          if (+arms.n + +arms.s + +arms.w + +arms.e < 3) continue;
          const overEw = sx === sz;
          // The mast's arm reaches over the road on this corner's side; not where that road doesn't carry on.
          if (overEw ? !(sx < 0 ? arms.w : arms.e) : !(sz < 0 ? arms.n : arms.s)) continue;
          // Arm direction (local +x): towards the road it spans.
          const dx = overEw ? 0 : -sx;
          const dz = overEw ? -sz : 0;
          out.push({ x, z, yaw: Math.atan2(-dz, dx), group: overEw ? 1 : 0 });
        }
      }
    }
  }
  return out;
}

/** Palms along the curbs, halfway between street lamps, clear of intersections, signals and buildings. */
export function palmPoses(layout: BlockLayout, spacing = 20): (PropPose & { scale: number })[] {
  const out: (PropPose & { scale: number })[] = [];
  const rng = createRng(0x9a1e);
  const bridges = bridgesOf(layout.lands);
  for (const road of layout.roads) {
    const crossings = layout.roads.filter((r) => r.axis !== road.axis).map((r) => [r.at - r.width / 2 - 5, r.at + r.width / 2 + 5] as const);
    for (const side of [-1, 1]) {
      const offset = road.at + side * (road.width / 2 + 1.6);
      for (let t = road.from + 20; t <= road.to - 10; t += spacing) {
        if (crossings.some(([a, b]) => t > a && t < b)) continue;
        const x = road.axis === 'ns' ? offset : t;
        const z = road.axis === 'ns' ? t : offset;
        if (inBuilding(layout, x, z, 1.2)) continue;
        const yaw = rng.next() * Math.PI * 2;
        const scale = 1.1 + rng.next() * 0.45;
        // No palms on a bridge's deck (drawn after the dice, so every other palm keeps its looks).
        // Nor on the military island, which base-view.ts dresses.
        if (bridges.some((b) => overBridge(b, x, z)) || onBase(x, z)) continue;
        out.push({ x, z, yaw, scale });
      }
    }
  }
  // The casino gardens' palms, along both long edges of the block (fixed poses: they don't disturb the dice above).
  for (let i = 0; i < GARDEN_PALM_X.length; i++) {
    for (const z of [CASINO_GARDEN.north + 0.7, CASINO_GARDEN.south - 0.7]) out.push({ x: GARDEN_PALM_X[i]!, z, yaw: (i * 1.7 + z) % (Math.PI * 2), scale: 1.05 + (i % 3) * 0.1 });
  }
  return out;
}

const GARDEN_PALM_X = [-71, -61, -51] as const;

/**
 * Palms on Harbor Key's beach, in loose groups: along the inland side of the sunbed rows, at the north end
 * behind the basketball court and round the skate park's seaward side. Clear of the courts, the club deck and the rows.
 */
const BEACH_PALMS: readonly [x: number, z: number][] = [
  [64.6, -268.5], [66.1, -263.2], [63.9, -247.4], [65.4, -244.8], [64.4, -215.6], [63.6, -190.4], [66.0, -185.1],
  [63.9, -170.2], [65.7, -164.6], [44.2, -275.4], [51.3, -276.6], [57.8, -171.0], [60.4, -158.8],
];

export function beachPalmPoses(layout: BlockLayout): (PropPose & { scale: number })[] {
  if (!layout.lands.some((l) => l.name === HARBOR_BEACH.name)) return [];
  const rng = createRng(0xb7a1);
  return BEACH_PALMS.map(([x, z]) => ({ x, z, yaw: rng.next() * Math.PI * 2, scale: 1.2 + rng.next() * 0.5 }));
}

/** Palazzo Mare's royal palms (shared MARE_PALMS), where the layout has the estate. */
export function palazzoPalmPoses(layout: BlockLayout): (PropPose & { scale: number })[] {
  if (!layout.buildings.some((b) => b.id === 'estate-palazzo-mare')) return [];
  return MARE_PALMS.map(([x, z, scale], i) => ({ x, z, yaw: (i * 2.39996) % (Math.PI * 2), scale }));
}

export const PALM_MODEL = 'marina-palm';

/** Indices of the palms (bounding spheres) within `range` (m, on the ground plane) of `eye` that `inView` accepts, in order. */
export function visiblePalms(at: readonly THREE.Sphere[], eye: THREE.Vector3, range: number, inView: (palm: THREE.Sphere) => boolean): number[] {
  const out: number[] = [];
  for (let i = 0; i < at.length; i++) {
    const c = at[i]!.center;
    if (Math.hypot(c.x - eye.x, c.z - eye.z) <= range && inView(at[i]!)) out.push(i);
  }
  return out;
}

/**
 * Street props drawn from the kit and our existing palm: traffic signals (merged, one draw call
 * per material, lamps lit by phase) and palms (one instanced mesh per palm sub-mesh).
 */
export class StreetProps {
  readonly group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  /** Lamp brightness per group: x = red, y = amber, z = green. */
  private phase = [uniform(new THREE.Vector3()), uniform(new THREE.Vector3())];

  /** Palm trunks' positions and, per palm sub-mesh, every palm's matrix (for culling by {@link cullPalms}). */
  private palms: { at: THREE.Sphere[]; parts: { mesh: THREE.InstancedMesh; matrices: THREE.Matrix4[] }[] } = { at: [], parts: [] };
  private frustum = new THREE.Frustum();
  private viewProj = new THREE.Matrix4();
  private eye = new THREE.Vector3();

  constructor(kit: Kit, layout: BlockLayout, private quality: { palmSpacing: number; propShadows: boolean; palmRange: number }) {
    this.group.name = 'street-props';
    const signals = signalPoses(layout);
    const placements: Placement[] = signals.map((s) => ({ piece: 'traffic-signal', x: s.x, y: 0, z: s.z, yaw: s.yaw, sx: 1, sy: 1, sz: 1, u: 0, v: 0, tint: 0xffffff, accent: 0x2b2d2f, lit: s.group }));
    if (placements.length) {
      const lamp: Record<string, [number, 'x' | 'y' | 'z']> = { 'signal-red': [0xff2a12, 'x'], 'signal-amber': [0xffa21a, 'y'], 'signal-green': [0x2bff8a, 'z'] };
      for (const [name, part] of assemble(kit.pieces, placements)) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(part.position, 3));
        g.setAttribute('normal', new THREE.BufferAttribute(part.normal, 3));
        g.setAttribute('uv', new THREE.BufferAttribute(part.uv, 2));
        g.setAttribute('color', new THREE.BufferAttribute(part.color, 3));
        g.setIndex(new THREE.BufferAttribute(part.index, 1));
        this.disposables.push(g);
        let material: THREE.Material;
        const spec = lamp[name];
        if (spec) {
          const m = new THREE.MeshStandardNodeMaterial({ color: 0x111111, roughness: 0.2 });
          // Vertex colour red is the signal's group; pick that group's lamp state.
          const on = mix(this.phase[0]![spec[1]], this.phase[1]![spec[1]], vertexColor().r);
          m.emissiveNode = color(spec[0]).mul(on).mul(4);
          this.disposables.push(m);
          material = m;
        } else {
          material = kit.material(name);
        }
        const mesh = new THREE.Mesh(g, material);
        mesh.name = `signals:${name}`;
        mesh.castShadow = !spec && quality.propShadows;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
  }

  /** Adds palms once the palm model has loaded. */
  async addPalms(assets: AssetLibrary, layout: BlockLayout): Promise<void> {
    if (!assets.has(PALM_MODEL)) return;
    const poses = [...palmPoses(layout, this.quality.palmSpacing), ...beachPalmPoses(layout), ...palazzoPalmPoses(layout), ...groundPalmPoses(layout, (14 * this.quality.palmSpacing) / 20)];
    if (!poses.length) return;
    const gltf = await assets.gltf(PALM_MODEL);
    gltf.scene.updateMatrixWorld(true);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    gltf.scene.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      const inst = new THREE.InstancedMesh(src.geometry, src.material, poses.length);
      inst.name = 'palms';
      const matrices: THREE.Matrix4[] = [];
      poses.forEach((p, i) => {
        m.compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale));
        inst.setMatrixAt(i, m.multiply(src.matrixWorld));
        matrices.push(m.clone());
      });
      this.palms.parts.push({ mesh: inst, matrices });
      inst.castShadow = this.quality.propShadows;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      this.group.add(inst);
      // Geometry and material belong to the asset library's cache; only the instance buffer is ours.
      this.disposables.push(inst);
    });
    // The palm's bounds, placed and scaled like each palm (yaw only turns it about its trunk, so the sphere holds).
    const bounds = new THREE.Box3().setFromObject(gltf.scene).getBoundingSphere(new THREE.Sphere());
    this.palms.at = poses.map((p) => new THREE.Sphere(new THREE.Vector3(p.x, bounds.center.y * p.scale, p.z), (bounds.radius + Math.hypot(bounds.center.x, bounds.center.z)) * p.scale));
  }

  /**
   * Draws only the palms within the tier's `palmRange` of `camera` and in its view (Low): every palm
   * on the map is otherwise drawn every frame, most of them far behind the camera. Call once a frame.
   */
  cullPalms(camera: THREE.Camera): void {
    const range = this.quality.palmRange;
    if (!Number.isFinite(range) || !this.palms.parts.length) return;
    camera.updateMatrixWorld();
    this.frustum.setFromProjectionMatrix(this.viewProj.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
    const shown = visiblePalms(this.palms.at, camera.getWorldPosition(this.eye), range, (palm) => this.frustum.intersectsSphere(palm));
    for (const { mesh, matrices } of this.palms.parts) {
      shown.forEach((index, i) => mesh.setMatrixAt(i, matrices[index]!));
      mesh.count = shown.length;
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** Signal phases from shared game time (seconds), so every client shows the same lights. */
  update(seconds: number): void {
    for (const group of [0, 1] as const) {
      // The same lights the server's traffic obeys.
      const light = signalLight(group, seconds);
      this.phase[group]!.value.set(light === 'red' ? 1 : 0, light === 'amber' ? 1 : 0, light === 'green' ? 1 : 0);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
