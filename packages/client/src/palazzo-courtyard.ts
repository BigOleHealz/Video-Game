import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, cos, exp, float, length, mix, mx_noise_float, positionWorld, sin, smoothstep, time, uv, vec2, vec3 } from 'three/tsl';
import type { Node } from 'three/webgpu';
import { MARE_COURT, MARE_PARTERRE, MARE_PARTERRE_POTS, MARE_URNS } from '@game/shared';
import type { AssetLibrary } from './assets';
import { FoliageView } from './foliage';
import { Spray, geyserMesh, mirrorWaterMaterial, mistMesh } from './fountain-water';
import { metreBox, type MergeBuilder } from './interior-kit';

/**
 * Palazzo Mare's motor court, dressed to match the house: a carved travertine fountain (a gadrooned lower bowl on a
 * baluster stem, an upper bowl under a marble statue) with water that falls in veils from bowl to bowl and breaks into
 * foam, ripples and spray in the basin; four carved plinths round the court, each with a stone urn holding a clipped
 * boxwood topiary (the casino garden's boxwood, from `FoliageView`). The parterre's urns and plinths merge here too;
 * its boxwood is palazzo-parterre.ts's.
 *
 * The stone merges into the house's travertine draw (see `addCourtyardStone`); the water, the statue and the foliage
 * are this view's own. Collision stays with the shared layout's invisible stand-ins (palazzo-mare.ts).
 */

const C = MARE_COURT;
/** Water heights: the basin, the lower bowl and the upper bowl. */
const BASIN_Y = 0.5;
const LOWER_Y = 1.46;
const UPPER_Y = 2.28;
/** Radii the water fills. */
const BASIN_R = C.fountain - 0.33;
const LOWER_R = 0.98;
const UPPER_R = 0.5;
/** Where each veil falls: the upper bowl's rim onto the lower bowl, and the lower bowl's rim onto the basin. */
const VEIL_UPPER = 0.66;
const VEIL_LOWER = 1.15;
const STATUE_HEIGHT = 1.15;

/** A lathe's metre UVs so the travertine's veining runs round it the way it runs on the boxes. */
function lathe(profile: readonly [number, number][], segments: number, flutes = 0, fluteFrom = 0, fluteTo = 0): THREE.BufferGeometry {
  const g = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const uvs = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let r = Math.hypot(x, z);
    const a = Math.atan2(z, x);
    if (flutes && y >= fluteFrom && y <= fluteTo) {
      // Gadroons: shallow carved lobes round the bowl's belly, fading out at both ends.
      const k = Math.sin(((y - fluteFrom) / (fluteTo - fluteFrom)) * Math.PI);
      const scale = 1 + 0.045 * k * Math.cos(a * flutes);
      pos.setXYZ(i, x * scale, y, z * scale);
      r *= scale;
    }
    uvs.setXY(i, a * Math.max(r, 0.15), y);
  }
  g.computeVertexNormals();
  return g;
}

/** Fountain profile: footing, baluster stem, gadrooned lower bowl, second stem, upper bowl. [radius, height] pairs. */
const FOUNTAIN_PROFILE: [number, number][] = [
  [0.001, 0.1],
  [0.78, 0.1],
  [0.78, 0.2],
  [0.66, 0.3],
  [0.66, 0.42],
  [0.5, 0.52],
  [0.38, 0.66],
  [0.3, 0.84],
  [0.4, 1.0],
  [0.3, 1.14],
  [0.36, 1.22],
  // The lower bowl: a swelling belly, a rolled lip, and a floor under the water.
  [0.62, 1.28],
  [0.98, 1.36],
  [1.12, 1.46],
  [1.15, 1.52],
  [1.1, 1.56],
  [1.04, 1.54],
  [1.0, 1.48],
  [0.9, 1.43],
  [0.34, 1.4],
  // Second stem up to the upper bowl.
  [0.22, 1.42],
  [0.25, 1.58],
  [0.17, 1.8],
  [0.23, 1.98],
  [0.32, 2.1],
  [0.52, 2.17],
  [0.66, 2.28],
  [0.69, 2.34],
  [0.63, 2.37],
  [0.58, 2.31],
  [0.5, 2.25],
  [0.001, 2.22],
];

/** A stone urn on a foot with a gadrooned belly, flared neck and rolled lip, about 0.72 m tall. */
const URN_PROFILE: [number, number][] = [
  [0.001, 0],
  [0.17, 0],
  [0.17, 0.04],
  [0.12, 0.09],
  [0.1, 0.15],
  [0.15, 0.2],
  [0.27, 0.3],
  [0.31, 0.4],
  [0.27, 0.52],
  [0.2, 0.6],
  [0.2, 0.64],
  [0.29, 0.69],
  [0.31, 0.73],
  [0.27, 0.74],
  [0.23, 0.7],
  [0.001, 0.64],
];

const PLINTH_TOP = 0.75;
/** The urn profile is drawn 0.74 m tall; it stands this much larger so it carries the topiary. */
const URN_SCALE = 1.25;

/** Adds the fountain's stone, the four carved plinths with their urns, to the house's merged travertine. */
export function addCourtyardStone(merge: MergeBuilder, stone: THREE.Material, lean = false): void {
  // Lean (Low): fewer segments round the turned stone (the fountain, the urns), about half its triangles.
  // The fountain.
  const f = lathe(FOUNTAIN_PROFILE, lean ? 32 : 56, 16, 1.28, 1.5);
  merge.add(stone, f, C.x, 0, C.z);
  // A raised rosette round the basin floor, and a carved rim step inside the ring's top.
  merge.add(stone, new THREE.CylinderGeometry(1.2, 1.2, 0.06, 40, 1), C.x, 0.08, C.z);
  // Eight carved spouts (small masks) under the lower bowl's lip: stone brackets.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + Math.PI / 8;
    merge.add(stone, metreBox(0.1, 0.16, 0.12), C.x + Math.cos(a) * 1.0, 1.36, C.z + Math.sin(a) * 1.0, -a + Math.PI / 2);
  }
  // The statue's plinth on the upper bowl.
  merge.add(stone, new THREE.CylinderGeometry(0.2, 0.26, 0.18, 24, 1), C.x, 2.31, C.z);

  // Urn plinths: a stepped base, a panelled dado, a cornice and a cap, each with an urn on top.
  const urn = lathe(URN_PROFILE.map(([r, y]) => [r * URN_SCALE, y * URN_SCALE] as [number, number]), lean ? 24 : 32, 12, 0.18 * URN_SCALE, 0.62 * URN_SCALE);
  const spots = [...MARE_URNS];
  for (const { x, z } of spots) {
    merge.add(stone, metreBox(0.84, 0.12, 0.84), x, 0.06, z);
    merge.add(stone, metreBox(0.64, 0.52, 0.64), x, 0.38, z);
    for (const [dx, dz, yaw] of [[0.325, 0, Math.PI / 2], [-0.325, 0, Math.PI / 2], [0, 0.325, 0], [0, -0.325, 0]] as const) {
      merge.add(stone, metreBox(0.4, 0.34, 0.03), x + dx, 0.39, z + dz, yaw);
    }
    merge.add(stone, metreBox(0.74, 0.07, 0.74), x, 0.675, z);
    merge.add(stone, metreBox(0.8, 0.05, 0.8), x, 0.725, z);
    merge.add(stone, urn.clone(), x, PLINTH_TOP, z);
  }
  urn.dispose();

  // The parterre: a smaller urn on a low square plinth at the centre of each bed, its lip at MARE_PARTERRE.urnTop.
  const base = 0.26;
  const k = (MARE_PARTERRE.urnTop - base) / 0.74;
  const small = lathe(URN_PROFILE.map(([r, y]) => [r * k, y * k] as [number, number]), lean ? 24 : 28, 12, 0.18 * k, 0.62 * k);
  for (const { x, z } of MARE_PARTERRE_POTS) {
    merge.add(stone, metreBox(0.56, 0.06, 0.56), x, 0.03, z);
    merge.add(stone, metreBox(0.46, 0.15, 0.46), x, 0.135, z);
    merge.add(stone, metreBox(0.52, 0.05, 0.52), x, 0.235, z);
    merge.add(stone, small.clone(), x, base, z);
  }
  small.dispose();
}

/** Mirror-water slope, foam and light fields for the fountain's three pools, from the world position. */
function waterFields(): { slope: Node<'vec2'>; foam: Node<'float'>; uplight: Node<'float'>; wall: Node<'float'>; geysers: readonly { x: number; z: number }[] } {
  const p = positionWorld.xz;
  const centre = vec2(C.x, C.z);
  const d = p.sub(centre);
  const r = length(d).add(0.001);
  const dir = d.div(r);
  // Wind ripples, plus rings spreading out from where each veil lands and from each bubbler.
  let slope: Node<'vec2'> = vec2(
    cos(p.x.mul(3.1).add(p.y.mul(1.3)).add(time.mul(1.2))).mul(0.02),
    cos(p.y.mul(3.7).sub(p.x.mul(0.9)).add(time.mul(1.5))).mul(0.02),
  );
  const landing = r.sub(VEIL_LOWER);
  slope = slope.add(dir.mul(sin(abs(landing).mul(14).sub(time.mul(5))).mul(exp(abs(landing).mul(-2.6))).mul(0.11)));
  const upperLanding = r.sub(VEIL_UPPER);
  slope = slope.add(dir.mul(sin(abs(upperLanding).mul(16).sub(time.mul(5.5))).mul(exp(abs(upperLanding).mul(-3.4))).mul(0.1)));
  const churn = mx_noise_float(vec3(d.mul(9), time.mul(2.4))).mul(0.5).add(0.5);
  let foam: Node<'float'> = smoothstep(0.2, 0.0, abs(landing)).mul(churn.mul(0.6).add(0.4)).mul(0.95)
    .add(smoothstep(0.16, 0.0, abs(upperLanding)).mul(churn.mul(0.6).add(0.4)).mul(0.9));
  let uplight: Node<'float'> = exp(r.mul(r).mul(-1.1)).mul(0.7);
  const geysers: { x: number; z: number }[] = [];
  const n = 8;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const g = { x: C.x + Math.cos(a) * 1.45, z: C.z + Math.sin(a) * 1.45 };
    geysers.push(g);
    const gd = p.sub(vec2(g.x, g.z));
    const gr = length(gd).add(0.001);
    slope = slope.add(gd.div(gr).mul(sin(gr.mul(13).sub(time.mul(5))).mul(exp(gr.mul(-2.6))).mul(0.08)));
    foam = foam.add(smoothstep(0.2, 0.03, gr).mul(churn.mul(0.5).add(0.5)));
    uplight = uplight.add(exp(gr.mul(gr).mul(-6)).mul(0.5));
  }
  const wall = smoothstep(0.55, 0.0, float(BASIN_R).sub(r));
  return { slope, foam, uplight, wall, geysers };
}

/** A falling sheet of water: an open tube whose streaks run down it, thin at the lip, frothing where it lands. */
function veilMesh(radius: number, top: number, bottom: number, spread: number, night: Node<'float'>): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(radius, radius + spread, top - bottom, 72, 6, true).translate(C.x, (top + bottom) / 2, C.z);
  const along = uv().y; // 1 at the lip, 0 where it lands
  const around = uv().x;
  const streak = mx_noise_float(vec3(around.mul(150), along.mul(2.4).add(time.mul(2.6)), float(0))).mul(0.5).add(0.5);
  const fine = mx_noise_float(vec3(around.mul(380), along.mul(5).add(time.mul(4.6)), float(3))).mul(0.5).add(0.5);
  const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  mat.colorNode = mix(vec3(0.86, 0.94, 0.98), vec3(1.0, 0.86, 0.62), night).mul(mix(float(0.82), float(1.15), streak));
  // Clear glassy sheet with brighter running streaks; a thick lip at the top and white froth at the foot.
  const lip = smoothstep(0.78, 1.0, along);
  const foot = smoothstep(0.18, 0.0, along);
  mat.opacityNode = mix(float(0.32), float(0.78), smoothstep(0.35, 0.8, streak)).mul(mix(float(0.7), float(1.2), fine)).add(lip.mul(0.25)).add(foot.mul(0.35)).min(0.9);
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 3;
  return mesh;
}

export interface CourtyardOptions {
  /** Lit by, and casting, the sun's shadows (Medium and High). */
  shadows: boolean;
  /** 0 on High, 1 on Medium and Low (as the casino views take it). */
  lod: number;
  /** Low tier: a plainer fountain (no spray or mist). */
  lean: boolean;
  assets: AssetLibrary | null;
  night: Node<'float'>;
}

/** The fountain's water and statue, the topiary and the boxwood balls: what the merged stone doesn't draw. */
export class PalazzoCourtyardView {
  readonly group = new THREE.Group();
  private readonly foliage: FoliageView;
  private readonly owned: { dispose(): void }[] = [];
  private statue: THREE.Object3D | null = null;
  private statueAssets: AssetLibrary | null = null;
  private disposed = false;

  constructor(private readonly o: CourtyardOptions) {
    this.group.name = 'palazzo-courtyard';
    const { lean, night } = o;
    const add = (mesh: THREE.Mesh, order = 0): THREE.Mesh => {
      mesh.renderOrder = order;
      this.group.add(mesh);
      this.owned.push(mesh.geometry, mesh.material as THREE.Material);
      return mesh;
    };

    // Water: the three pools in one draw, a clear turquoise mirror over the pale stone.
    const fields = waterFields();
    const pools = mergeGeometries([
      new THREE.CircleGeometry(BASIN_R, 64).rotateX(-Math.PI / 2).translate(C.x, BASIN_Y, C.z),
      new THREE.CircleGeometry(LOWER_R, 48).rotateX(-Math.PI / 2).translate(C.x, LOWER_Y, C.z),
      new THREE.CircleGeometry(UPPER_R, 32).rotateX(-Math.PI / 2).translate(C.x, UPPER_Y, C.z),
    ], false)!;
    const water = mirrorWaterMaterial({ slope: fields.slope, foam: fields.foam, uplight: fields.uplight, wall: fields.wall, night, deep: [0.1, 0.46, 0.5] });
    add(new THREE.Mesh(pools, water), 1);

    // The falling veils, bowl to bowl and bowl to basin.
    add(veilMesh(VEIL_UPPER, 2.34, LOWER_Y, 0.04, night));
    add(veilMesh(VEIL_LOWER, 1.52, BASIN_Y, 0.07, night));

    // Eight bubblers ringing the basin, breathing at different rates.
    const geysers = fields.geysers.map((g, i) => ({ x: g.x, y: BASIN_Y, z: g.z, h: 0.55 + (i % 2) * 0.35, r: 0.05, phase: i / 8, breathe: 0.2 }));
    add(geyserMesh(geysers, lean, night), 2);

    if (!lean) {
      // Spray: crowns on the bubblers and a splash where each veil lands.
      const spray = new Spray();
      let seed = 41;
      const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (const g of geysers) spray.crown(g, rnd, BASIN_Y);
      for (let k = 0; k < 56; k++) {
        const a = (k / 56) * Math.PI * 2;
        const out = 0.25 + rnd() * 0.5;
        const vy = 0.8 + rnd() * 1.1;
        const flight = (2 * vy) / 9.8;
        spray.bead([C.x + Math.cos(a) * VEIL_LOWER, BASIN_Y, C.z + Math.sin(a) * VEIL_LOWER, flight], [Math.cos(a) * out, vy, Math.sin(a) * out, rnd()], 0.007 + rnd() * 0.005);
      }
      for (let k = 0; k < 28; k++) {
        const a = (k / 28) * Math.PI * 2;
        const vy = 0.7 + rnd();
        spray.bead([C.x + Math.cos(a) * VEIL_UPPER, LOWER_Y, C.z + Math.sin(a) * VEIL_UPPER, (2 * vy) / 9.8], [Math.cos(a) * 0.3, vy, Math.sin(a) * 0.3, rnd()], 0.006 + rnd() * 0.004);
      }
      add(spray.build(night), 3);
      // Mist rising where the lower veil lands.
      const spots: [number, number, number, number][] = [];
      for (let k = 0; k < 8; k++) {
        const a = (k / 8) * Math.PI * 2;
        spots.push([C.x + Math.cos(a) * (VEIL_LOWER + 0.1), BASIN_Y + 0.1, C.z + Math.sin(a) * (VEIL_LOWER + 0.1), 0.55]);
      }
      add(mistMesh(spots, night), 4);
    }

    // Boxwood: a three-ball topiary on a short stem in each urn.
    this.foliage = new FoliageView('palazzo-courtyard-foliage', { shadows: o.shadows, lod: o.lod, assets: o.assets }, 57);
    const stems: THREE.BufferGeometry[] = [];
    const soil: THREE.BufferGeometry[] = [];
    for (const { x, z } of MARE_URNS) {
      const top = PLINTH_TOP + 0.74 * URN_SCALE;
      soil.push(new THREE.CylinderGeometry(0.22 * URN_SCALE, 0.22 * URN_SCALE, 0.02, 20).translate(x, PLINTH_TOP + 0.66 * URN_SCALE, z));
      stems.push(new THREE.CylinderGeometry(0.03, 0.04, 0.5, 8).translate(x, top + 0.1, z));
      for (const [r, y] of [[0.4, 0.62], [0.29, 1.12], [0.2, 1.46]] as const) this.foliage.ball(x, PLINTH_TOP + y + 0.32 + 0.16, z, r, r * 0.92, r);
    }
    this.foliage.build();
    this.group.add(this.foliage.group);
    const dirt = new THREE.MeshStandardNodeMaterial({ color: 0x4b3524, roughness: 0.95 });
    const bark = new THREE.MeshStandardNodeMaterial({ color: 0x5a4430, roughness: 0.8 });
    const woody = mergeGeometries([...stems], false)!;
    const earth = mergeGeometries([...soil], false)!;
    for (const g of [...stems, ...soil]) g.dispose();
    this.group.add(new THREE.Mesh(woody, bark), new THREE.Mesh(earth, dirt));
    this.owned.push(woody, earth, dirt, bark);
    if (o.assets?.has('props/casino/statue-marble-amphora')) this.statueAssets = o.assets;
    else this.finial();
  }

  /**
   * Fetches the marble statue (~0.45 MB) once the estate wakes (the camera comes within its wake distance), not with
   * the first download: Palazzo Mare is 500 m from the spawn.
   */
  wake(): void {
    const assets = this.statueAssets;
    this.statueAssets = null;
    if (assets) void this.loadStatue(assets);
  }

  /** The marble statue (the casino garden's, credited in CREDITS.md) on the upper bowl, facing the gate. */
  private async loadStatue(assets: AssetLibrary): Promise<void> {
    try {
      const model = await assets.instantiate('props/casino/statue-marble-amphora', this.o.lod);
      if (this.disposed) return;
      // The model looks down its own -z; a yaw of pi/2 sends it toward +x, so pi turns it south to the gate.
      model.rotation.y = Math.PI;
      model.updateMatrixWorld(true);
      const bounds = new THREE.Box3().setFromObject(model);
      const centre = bounds.getCenter(new THREE.Vector3());
      const k = STATUE_HEIGHT / (bounds.max.y - bounds.min.y);
      model.scale.setScalar(k);
      model.position.set(C.x - centre.x * k, 2.4 - bounds.min.y * k, C.z - centre.z * k);
      model.traverse((m) => {
        m.castShadow = this.o.shadows;
        m.receiveShadow = true;
      });
      this.group.add(model);
      this.statue = model;
    } catch (e) {
      console.warn('fountain statue failed to load', e);
      this.finial();
    }
  }

  /** Without the asset build: a gilt finial in place of the statue. */
  private finial(): void {
    const geo = mergeGeometries([new THREE.SphereGeometry(0.13, 16, 12).translate(0, 0.35, 0), new THREE.ConeGeometry(0.1, 0.5, 16).translate(0, 0.1, 0)], false)!.translate(C.x, 2.45, C.z);
    const mat = new THREE.MeshStandardNodeMaterial({ color: 0xd9b45e, roughness: 0.25, metalness: 1 });
    this.owned.push(geo, mat);
    this.group.add(new THREE.Mesh(geo, mat));
  }

  dispose(): void {
    this.disposed = true;
    this.foliage.dispose();
    // The statue's geometry and textures belong to the asset library.
    if (this.statue) this.group.remove(this.statue);
    for (const o of this.owned) o.dispose();
    this.group.removeFromParent();
  }
}
