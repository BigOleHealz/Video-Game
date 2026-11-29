import * as THREE from 'three/webgpu';
import { color, mix, uniform, vertexColor } from 'three/tsl';
import { createRng, type BlockLayout } from '@game/shared';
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
          const { west, east, north, south } = layout.bounds;
          if (x < west || x > east || z < north || z > south || inBuilding(layout, x, z, 0.3)) continue;
          // Only where both roads actually reach the crossing.
          if (b.at < a.from || b.at > a.to || a.at < b.from || a.at > b.to) continue;
          const overEw = sx === sz;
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
  for (const road of layout.roads) {
    const crossings = layout.roads.filter((r) => r.axis !== road.axis).map((r) => [r.at - r.width / 2 - 5, r.at + r.width / 2 + 5] as const);
    for (const side of [-1, 1]) {
      const offset = road.at + side * (road.width / 2 + 1.6);
      for (let t = road.from + 20; t <= road.to - 10; t += spacing) {
        if (crossings.some(([a, b]) => t > a && t < b)) continue;
        const x = road.axis === 'ns' ? offset : t;
        const z = road.axis === 'ns' ? t : offset;
        if (inBuilding(layout, x, z, 1.2)) continue;
        out.push({ x, z, yaw: rng.next() * Math.PI * 2, scale: 1.1 + rng.next() * 0.45 });
      }
    }
  }
  return out;
}

export const PALM_MODEL = 'marina-palm';
/** One full signal cycle in seconds: green 12, amber 3, red 15, the other group offset by half. */
const CYCLE = 30;

/**
 * Street props drawn from the kit and our existing palm: traffic signals (merged, one draw call
 * per material, lamps lit by phase) and palms (one instanced mesh per palm sub-mesh).
 */
export class StreetProps {
  readonly group = new THREE.Group();
  private disposables: { dispose(): void }[] = [];
  /** Lamp brightness per group: x = red, y = amber, z = green. */
  private phase = [uniform(new THREE.Vector3()), uniform(new THREE.Vector3())];

  constructor(kit: Kit, layout: BlockLayout, private quality: { palmSpacing: number; propShadows: boolean }) {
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
    const poses = palmPoses(layout, this.quality.palmSpacing);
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
      poses.forEach((p, i) => {
        m.compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.yaw), new THREE.Vector3(p.scale, p.scale, p.scale));
        inst.setMatrixAt(i, m.multiply(src.matrixWorld));
      });
      inst.castShadow = this.quality.propShadows;
      inst.receiveShadow = true;
      inst.computeBoundingSphere();
      this.group.add(inst);
      // Geometry and material belong to the asset library's cache; only the instance buffer is ours.
      this.disposables.push(inst);
    });
  }

  /** Signal phases from shared game time (seconds), so every client shows the same lights. */
  update(seconds: number): void {
    for (const group of [0, 1] as const) {
      const t = (((seconds + group * (CYCLE / 2)) % CYCLE) + CYCLE) % CYCLE;
      this.phase[group]!.value.set(t >= 15 ? 1 : 0, t >= 12 && t < 15 ? 1 : 0, t < 12 ? 1 : 0);
    }
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
