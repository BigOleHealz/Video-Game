import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, float, mix, mx_noise_float, normalWorld, positionWorld, pow, smoothstep, vec2, vec3 } from 'three/tsl';
import type { PalmCayTextures } from './palm-cay-look';
import type { AssetLibrary } from './assets';
import {
  cayNaturalHeight, PALM_CAY, sunbreakProps, type SunbreakPropKind, SUNBREAK_BOUNDS, SUNBREAK_COLLISION_CELL, SUNBREAK_POOLS, SUNBREAK_RIM, sunbreakDark, sunbreakMeshSteps, WATER_LEVEL, type SunbreakMeshes,
} from '@game/shared';

/**
 * The Sunbreak Caves drawn (shared world/sunbreak.ts): the rock (walls, roof, floor and a rim round each opening, the
 * key's own ground drawn with holes there), and the sea water lying in the pools. Built a few slices a frame once the
 * camera comes within BUILD_RANGE, shown with Palm Cay's near ground.
 *
 * The rock is dry limestone (caveRockMaterial): Poly Haven rock and grit sets, calcite streaks, algal crust near the
 * openings, dark and wet down at the pools' waterline. Stalactites, flowstone and fallen blocks (sourced scans, CREDITS.md)
 * stand where world/sunbreak-props.ts puts them, in the same material. The roof casts
 * shadows, so the sun reaches in only through the openings; how far in the camera is dims the daylight
 * (World.setCaveDark, by sunbreakDark).
 */

const BUILD_RANGE = 260;
/** How near the caves (m from their bounds) their props draw. */
const PROPS_RANGE = 70;
const PROP_MODELS: Record<SunbreakPropKind, string> = { stalactite: 'cays/stalactite', flowstone: 'cays/calcite-flowstone', block: 'cays/limestone-boulder' };
const Y_AXIS = new THREE.Vector3(0, 1, 0);
/** Time (ms) a frame may spend building. */
const BUDGET_MS = 3;
const ground = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);

/**
 * The limestone material. Walls and roof: Poly Haven's rock face projected three ways, toned to a sea cave's limestone
 * (cream-grey, white calcite streaking down, dark algal crust round the openings where light reaches); the floor: coral
 * grit and shell; the lip round each opening: the key's own coral rock at the ground's scale, so the join doesn't show.
 * `daylight` (0 at night, 1 by day) drives the warm light bounced in off sunlit rock and sand.
 */
export function caveRockMaterial(tex: PalmCayTextures, daylight: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const w = pow(abs(normalWorld), vec3(4));
  const weights = w.div(w.x.add(w.y).add(w.z));
  const p = positionWorld.div(2.5);
  const tri = tex.node('cave-rock', p.zy).rgb.mul(weights.x).add(tex.node('cave-rock', p.xz).rgb.mul(weights.y)).add(tex.node('cave-rock', p.xy).rgb.mul(weights.z));
  const lum = tri.dot(vec3(0.3, 0.55, 0.15));
  const at = positionWorld;
  // Limestone: the rock face's light and shade over cream-grey, a little of its own colour kept.
  const tone = mx_noise_float(vec3(at.x.mul(0.3), at.y.mul(0.08), at.z.mul(0.3)));
  const base = mix(vec3(0.17, 0.15, 0.12), vec3(0.66, 0.6, 0.5), lum.mul(1.35).clamp(0, 1));
  let rock = mix(base, base.mul(tri.div(lum.max(0.05))), 0.3);
  rock = rock.mul(mix(vec3(1.04, 1.0, 0.92), vec3(0.93, 0.94, 0.95), smoothstep(-0.3, 0.4, tone)));
  // Calcite: pale streaks running down the walls (noise stretched along y), whiter than the rock.
  const streak = smoothstep(0.3, 0.7, mx_noise_float(vec3(at.x.mul(2.6), at.y.mul(0.12), at.z.mul(2.6)).add(9)));
  rock = mix(rock, vec3(0.72, 0.69, 0.62).mul(lum.mul(0.5).add(0.75)), streak.mul(0.28));
  const cave = attribute<'vec2'>('sky', 'vec2');
  // Dark algal crust (phytokarst) where the light from an opening reaches, patchy.
  const crust = cave.x.mul(smoothstep(0.1, 0.6, mx_noise_float(at.mul(0.55).add(4)))).mul(float(1).sub(cave.y));
  rock = mix(rock, vec3(0.1, 0.105, 0.09).mul(lum.add(0.6)), crust.mul(0.55));
  // The floor: coral grit and shell, warmer, and a slope's worth of it lying on any ledge.
  const floor = smoothstep(0.55, 0.85, normalWorld.y);
  const gritTex = tex.node('coral-grit', at.xz.div(2)).rgb;
  const gritLum = gritTex.dot(vec3(0.3, 0.55, 0.15));
  const grit = mix(vec3(gritLum), gritTex, 0.6).mul(vec3(1.06, 1.0, 0.9)).mul(mx_noise_float(at.xz.mul(0.4)).mul(0.1).add(0.95));
  let color = mix(rock, grit, floor.mul(0.9));
  // The lip round each opening is the key's top, drawn as the key's own coral rock (palm-cay-ground.ts, same scale).
  // (Flat or steep: the bluff's face round the sea notch's arch is the key's ground too.)
  const top = cave.y;
  // As palm-cay-ground.ts blends it (two scales by the same noise), so the rim matches the ground round it.
  const ln1 = mx_noise_float(vec2(at.x.mul(0.21), at.z.mul(0.21)));
  const ln3 = mx_noise_float(vec2(at.x.mul(0.055).add(11), at.z.mul(0.055)));
  const lipTex = mix(tex.node('ironshore', at.xz.div(3)).rgb, tex.node('ironshore', vec2(at.z, at.x.negate()).div(7.3)).rgb, smoothstep(-0.35, 0.35, ln3.add(ln1.mul(0.5))));
  color = mix(color, lipTex.mul(vec3(0.82, 0.8, 0.76)), top);
  // Dark and wet just over the pools' water.
  const wet = smoothstep(WATER_LEVEL + 0.25, WATER_LEVEL + 0.02, at.y);
  color = color.mul(float(1).sub(wet.mul(0.45)));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.92, metalness: 0 });
  m.colorNode = color;
  m.roughnessNode = float(0.92).sub(wet.mul(0.35));
  const bumpLum = mix(mix(lum, gritTex.dot(vec3(0.3, 0.55, 0.15)), floor), lipTex.dot(vec3(0.3, 0.55, 0.15)), top);
  m.normalNode = bumpMap(bumpLum, float(0.7));
  // The sky lights only what it can see ('sky'.x per vertex: 1 at the openings, down to 0 deep in), and a floor under
  // the roof sees even less of the blue dome than the walls do.
  const sky = cave.x;
  const under = floor.mul(float(1).sub(cave.y));
  m.aoNode = mix(mix(float(0.06), float(1), sky), sky.mul(sky).mul(0.45).add(0.06), under);
  // By day, sunlight that came in through an opening bounces off the sunlit floor and walls: warm, falling off with the
  // distance from the light (the blue sky fill above is all the dome gives).
  const bounce = sky.mul(float(1).sub(cave.y)).mul(daylight);
  m.emissiveNode = color.mul(vec3(1.0, 0.86, 0.66)).mul(bounce.mul(0.4));
  m.name = 'sunbreak rock';
  return m;
}

export class SunbreakView {
  readonly group = new THREE.Group();
  private build: Generator<void, SunbreakMeshes> | null = null;
  private mesh: THREE.Mesh | null = null;
  private readonly pools: THREE.Mesh;
  /** Stalactites, flowstone and fallen blocks (shared world/sunbreak-props.ts), one instanced draw per kind. */
  private readonly props = new THREE.Group();
  private propsRequested = false;
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;

  constructor(
    private readonly rock: THREE.Material,
    poolMaterial: THREE.Material,
    private readonly cell: number,
    /** How far round each opening the key's top is drawn (cays-view.ts caveRim). */
    private readonly rim: number,
    private readonly assets: AssetLibrary | null = null,
    private readonly low = false,
  ) {
    this.group.name = 'sunbreak caves';
    this.props.name = 'sunbreak props';
    this.props.visible = false;
    this.group.add(this.props);
    const discs = SUNBREAK_POOLS.map((p) => new THREE.CircleGeometry(p.r * 1.05, 28).rotateX(-Math.PI / 2).translate(p.x, WATER_LEVEL + 0.12, p.z));
    const merged = new THREE.BufferGeometry();
    // Each disc as its own mesh would be a draw apiece: two discs, merged by hand (position and normal only).
    const pos: number[] = [];
    const nor: number[] = [];
    for (const d of discs) {
      const g = d.toNonIndexed();
      pos.push(...(g.getAttribute('position').array as Float32Array));
      nor.push(...(g.getAttribute('normal').array as Float32Array));
      g.dispose();
      d.dispose();
    }
    merged.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    merged.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    this.owned.push(merged);
    this.pools = new THREE.Mesh(merged, poolMaterial);
    this.pools.name = 'sunbreak pools';
    this.pools.renderOrder = 1;
    this.group.add(this.pools);
  }

  get ready(): boolean {
    return !!this.mesh;
  }

  get triangles(): number {
    return this.mesh ? this.mesh.geometry.index!.count / 3 : 0;
  }

  /** Builds a slice of the rock while the camera is within range. */
  update(x: number, z: number): void {
    if (this.disposed) return;
    const b = SUNBREAK_BOUNDS;
    const dx = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0;
    const dz = z < b.z0 ? b.z0 - z : z > b.z1 ? z - b.z1 : 0;
    const d = Math.hypot(dx, dz);
    // The stalactites, flowstone and fallen blocks only show from inside or close by (they're most of the triangles).
    this.props.visible = d < PROPS_RANGE;
    if (this.mesh) return;
    if (d > BUILD_RANGE) return;
    this.build ??= this.steps();
    const end = performance.now() + BUDGET_MS;
    while (performance.now() < end) {
      const step = this.build.next();
      if (!step.done) continue;
      this.place(step.value);
      return;
    }
  }

  /** Builds the rest now (tests and screenshots). */
  finish(): void {
    if (this.mesh || this.disposed) return;
    this.build ??= this.steps();
    for (;;) {
      const step = this.build.next();
      if (step.done) {
        this.place(step.value);
        return;
      }
    }
  }

  private *steps(): Generator<void, SunbreakMeshes> {
    // The physics' mesh first when the drawn one is finer: it's the one walkers will need as they come in.
    if (this.cell !== SUNBREAK_COLLISION_CELL || this.rim !== SUNBREAK_RIM) yield* sunbreakMeshSteps(SUNBREAK_COLLISION_CELL, ground);
    return yield* sunbreakMeshSteps(this.cell, ground, this.rim);
  }

  private place(m: SunbreakMeshes): void {
    this.build = null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(m.drawn.positions, 3));
    g.setIndex(new THREE.BufferAttribute(m.drawn.indices, 1));
    g.computeVertexNormals();
    // How much sky each vertex sees: looked up a little way out from the rock into the cave (along its normal), so a
    // wall or the roof under the rock reads the cave, not the key's top.
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    // And (second) whether it's the key's top, the lip round an opening, drawn as the key's own limestone.
    const sky = new Float32Array(pos.count * 2);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i) + nor.getX(i) * 0.7;
      const z = pos.getZ(i) + nor.getZ(i) * 0.7;
      sky[i * 2] = 1 - sunbreakDark(x, z, ground);
      sky[i * 2 + 1] = pos.getY(i) > ground(pos.getX(i), pos.getZ(i)) - 0.25 ? 1 : 0;
    }
    g.setAttribute('sky', new THREE.BufferAttribute(sky, 2));
    g.computeBoundingSphere();
    this.owned.push(g);
    this.mesh = new THREE.Mesh(g, this.rock);
    this.mesh.name = 'sunbreak rock';
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = true;
    this.group.add(this.mesh);
    this.loadProps();
  }

  /** Fetches the three prop models and stands every prop of the caves, drawn in the rock's own material. */
  private loadProps(): void {
    if (this.propsRequested || !this.assets) return;
    this.propsRequested = true;
    const assets = this.assets;
    const all = sunbreakProps(ground);
    for (const kind of Object.keys(PROP_MODELS) as SunbreakPropKind[]) {
      const id = PROP_MODELS[kind];
      if (!assets.has(id)) continue;
      // Low thins the stalactites and flowstone and takes the lighter LOD.
      const list = all.filter((p, i) => p.kind === kind && (!this.low || kind === 'block' || i % 2 === 0));
      void assets.gltf(id, this.low ? 1 : 0).then((gltf) => {
        if (this.disposed || list.length === 0) return;
        gltf.scene.updateMatrixWorld(true);
        let src: THREE.Mesh | undefined;
        gltf.scene.traverse((o) => { if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh; });
        if (!src) return;
        const g = new THREE.BufferGeometry();
        const from = src.geometry.clone().applyMatrix4(src.matrixWorld);
        g.setAttribute('position', from.getAttribute('position'));
        g.setIndex(from.getIndex());
        from.dispose();
        g.computeVertexNormals();
        g.computeBoundingBox();
        // A stalactite hangs from its top: the origin at its base.
        if (kind === 'stalactite') g.translate(0, -g.boundingBox!.max.y, 0);
        const sky = new Float32Array(list.length * 2);
        const mesh = new THREE.InstancedMesh(g, this.rock, list.length);
        const q = new THREE.Quaternion();
        const m = new THREE.Matrix4();
        list.forEach((p, i) => {
          q.setFromAxisAngle(Y_AXIS, p.yaw);
          m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.scale, p.scale * p.stretch, p.scale));
          mesh.setMatrixAt(i, m);
          sky[i * 2] = 1 - sunbreakDark(p.x, p.z, ground);
        });
        g.setAttribute('sky', new THREE.InstancedBufferAttribute(sky, 2));
        mesh.computeBoundingSphere();
        mesh.name = `sunbreak ${kind}`;
        mesh.castShadow = false;
        mesh.receiveShadow = true;
        this.owned.push(g);
        this.props.add(mesh);
      }, () => undefined);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}
