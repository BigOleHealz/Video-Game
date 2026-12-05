import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, float, mix, mx_noise_float, normalWorld, positionWorld, pow, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import {
  cayNaturalHeight, PALM_CAY, SUNBREAK_BOUNDS, SUNBREAK_COLLISION_CELL, SUNBREAK_POOLS, SUNBREAK_RIM, sunbreakDark, sunbreakMeshSteps, WATER_LEVEL, type SunbreakMeshes,
} from '@game/shared';

/**
 * The Sunbreak Caves drawn (shared world/sunbreak.ts): the rock (walls, roof, floor and a rim round each opening, the
 * key's own ground drawn with holes there), and the sea water lying in the pools. Built a few slices a frame once the
 * camera comes within BUILD_RANGE, shown with Palm Cay's near ground.
 *
 * The rock is dry limestone: the reef-rock set's detail projected three ways over a pale cream-grey, flowstone streaks
 * down the walls, the floor a little lighter and gritty, and dark and wet down at the pools' waterline. The roof casts
 * shadows, so the sun reaches in only through the openings; how far in the camera is dims the daylight
 * (World.setCaveDark, by sunbreakDark).
 */

const BUILD_RANGE = 260;
/** Time (ms) a frame may spend building. */
const BUDGET_MS = 3;
const ground = (x: number, z: number): number => cayNaturalHeight(PALM_CAY, x, z);

/** The limestone material, with the texture nodes the rock set fills in once it loads. */
export function caveRockMaterial(placeholder: THREE.Texture): { material: THREE.MeshStandardNodeMaterial; maps: THREE.TextureNode[] } {
  const w = pow(abs(normalWorld), vec3(4));
  const weights = w.div(w.x.add(w.y).add(w.z));
  const p = positionWorld.div(2.2);
  const maps = [texture(placeholder, p.zy), texture(placeholder, p.xz), texture(placeholder, p.xy)];
  const tex = maps[0]!.rgb.mul(weights.x).add(maps[1]!.rgb.mul(weights.y)).add(maps[2]!.rgb.mul(weights.z));
  const lum = tex.dot(vec3(0.3, 0.55, 0.15));
  const at = positionWorld;
  // Grey-cream limestone, as the keys' own rock (cays-view.ts), with darker flowstone streaks running down the walls
  // (noise stretched along y) and broad patches a little warmer or greyer.
  const tone = mx_noise_float(vec3(at.x.mul(0.3), at.y.mul(0.08), at.z.mul(0.3)));
  const rock = mix(vec3(0.11, 0.105, 0.095), vec3(0.38, 0.35, 0.3), lum.mul(1.5).clamp(0, 1));
  const warm = mix(vec3(1.04, 1.0, 0.92), vec3(0.92, 0.93, 0.95), smoothstep(-0.3, 0.4, tone));
  const streak = smoothstep(0.2, 0.6, mx_noise_float(vec3(at.x.mul(1.3), at.y.mul(0.12), at.z.mul(1.3)).add(9)));
  let color = rock.mul(warm).mul(float(1).sub(streak.mul(0.3)));
  // The floor: grit, broken shell and wind-blown sand, warmer, its own fine speckle (the reef-rock detail seen from
  // above reads as rippled water, so the floor only keeps a trace of it).
  const floor = smoothstep(0.55, 0.85, normalWorld.y);
  const grit = mx_noise_float(at.mul(7.5)).mul(0.5).add(mx_noise_float(at.mul(1.6).add(3)).mul(0.5));
  const sand = mix(vec3(0.24, 0.205, 0.16), vec3(0.4, 0.35, 0.27), grit.add(0.5).clamp(0, 1)).mul(lum.mul(0.8).add(0.75));
  color = mix(color, sand, floor.mul(0.85));
  // The lip round each opening is the key's top: drawn as the ground's limestone (cays-view.ts groundMaterial, whose
  // cover turns to bare rock round the openings), so the cut's edge doesn't show where one mesh meets the other.
  const cave = attribute<'vec2'>('sky', 'vec2');
  const top = cave.y.mul(smoothstep(0.5, 0.8, normalWorld.y));
  const lipMap = texture(placeholder, at.xz.div(2.6));
  maps.push(lipMap);
  const lipLum = lipMap.rgb.dot(vec3(0.3, 0.55, 0.15));
  const lip = mix(vec3(0.12, 0.115, 0.1), vec3(0.4, 0.37, 0.31), lipLum.mul(1.5).clamp(0, 1))
    .mul(mx_noise_float(vec2(at.x.mul(0.21), at.z.mul(0.21))).mul(0.12).add(1));
  color = mix(color, lip, top);
  // Dark and wet just over the pools' water.
  const wet = smoothstep(WATER_LEVEL + 0.2, WATER_LEVEL + 0.02, at.y);
  color = color.mul(float(1).sub(wet.mul(0.4)));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.93, metalness: 0 });
  // Under the roof the fill that's left is light bounced off sunlit rock and sand, not the sky's blue: warm the albedo
  // against the sky's tint there (more on the floor, which would otherwise read as dark water).
  const shade = float(1).sub(cave.y).mul(mix(float(0.5), float(1), floor));
  m.colorNode = color.mul(mix(vec3(1), vec3(1.3, 1.06, 0.72), shade));
  m.roughnessNode = float(0.93).sub(wet.mul(0.3));
  m.normalNode = bumpMap(mix(mix(lum, grit.mul(0.3), floor), lipLum.mul(0.6), top), float(0.6));
  // The sky lights only what it can see: under the roof the sky's fill fades with how far in the rock is ('sky', per
  // vertex: 1 at the openings, down to 0 deep in).
  // The floor under the roof sees even less of the sky than the walls (only the bounce off them), so it gets no blue fill.
  // A floor sees the sky only through the opening over it (a fraction of the dome even right under the skylight), so
  // under the roof it gets far less of the sky's blue fill than the walls; the top is out under the open sky.
  const sky = cave.x;
  const under = floor.mul(float(1).sub(cave.y));
  m.aoNode = mix(mix(float(0.08), float(1), sky), sky.mul(sky).mul(0.5).add(0.1), under);
  m.name = 'sunbreak rock';
  return { material: m, maps };
}

export class SunbreakView {
  readonly group = new THREE.Group();
  private build: Generator<void, SunbreakMeshes> | null = null;
  private mesh: THREE.Mesh | null = null;
  private readonly pools: THREE.Mesh;
  private readonly owned: { dispose(): void }[] = [];
  private disposed = false;

  constructor(
    private readonly rock: THREE.Material,
    poolMaterial: THREE.Material,
    private readonly cell: number,
    /** How far round each opening the key's top is drawn (cays-view.ts caveRim). */
    private readonly rim: number,
  ) {
    this.group.name = 'sunbreak caves';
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
    if (this.mesh || this.disposed) return;
    const b = SUNBREAK_BOUNDS;
    const dx = x < b.x0 ? b.x0 - x : x > b.x1 ? x - b.x1 : 0;
    const dz = z < b.z0 ? b.z0 - z : z > b.z1 ? z - b.z1 : 0;
    if (Math.hypot(dx, dz) > BUILD_RANGE) return;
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
  }

  dispose(): void {
    this.disposed = true;
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}
