import * as THREE from 'three/webgpu';
import { abs, attribute, bumpMap, float, min, mix, mx_noise_float, normalWorld, positionLocal, positionWorld, smoothstep, texture, vec2, vec3 } from 'three/tsl';
import { BATTERY_BASE_Y, BATTERY_HALF, batteryGuns, batteryToWorld, TURTLE_BATTERY } from '@game/shared';
import type { AssetLibrary } from './assets';
import { PROFILES, type QualityTier } from './quality';
import { releaseClone } from './release';

/**
 * Turtle Rocks' coastal battery drawn (shared world/turtle-battery.ts): the scanned Endicott battery (Fort Flagler's
 * Battery Downes, Peter54, CC BY 4.0) and in each gun pit the scanned 3-inch quick-firing gun on its pedestal
 * (Tilbury Fort, artfletch, CC BY 4.0). Both come from tools/assets make-coastal-battery.ts.
 *
 * The scan's colour is baked into its vertices (its texture was a blur close up): the walls are painted with the kit's
 * tiled concrete and the earth cover with its grass set dried to a Florida key's salt-burnt scrub, both tinted by it. Its magazine doorways open on dark
 * chambers (the scan has holes where it couldn't see in).
 *
 * Shown and hidden with Turtle Rocks' near ground (cays-view.ts). The near model loads only within NEAR_RANGE; past it
 * the battery's coarse LOD stands in. The guns traverse and elevate (`aim`), for when they're manned.
 */

export const BATTERY_MODEL = 'cays/coastal-battery';
export const GUN_MODEL = 'cays/coastal-gun';
/** Within this far (m) the battery's detailed LOD is drawn (and loaded); past it, its coarse one. */
const NEAR_RANGE = { low: 90, medium: 160, high: 220 } as const;
/** The guns are drawn within this far (m): past it they're a few pixels over the parapet. */
const GUN_RANGE = { low: 160, medium: 320, high: 420 } as const;
/** The battery's magazine doorways (battery frame: centre along its length, width, height, the facade's z, its sill). */
const DOORWAYS: readonly { x: number; w: number }[] = [
  { x: 1.1, w: 1.5 },
  { x: 5.0, w: 1.2 },
  { x: 8.9, w: 1.55 },
];
const DOOR_FACE_Z = 4.0;
const DOOR_SILL = 0.8;
const DOOR_HEIGHT = 1.8;

/** The kit's tiling sets the battery is painted with (cays-view.ts passes the shared ones: no new texture memory). */
export interface BatteryMaterials {
  concrete: THREE.Material | undefined;
  grass: THREE.Material;
}

/** Mean linear luminance of the kit's concrete and grass colour maps: dividing by it keeps the baked colour's level. */
const CONCRETE_MEAN = 0.483;
const GRASS_MEAN = 0.127;

/**
 * The battery painted: its baked colour (COLOR_0 rgb, the scan's stains and weathering, linear) over the kit's tiled
 * concrete on the walls (projected on the world's three planes by the surface's facing, with bump from it) and the
 * grass set graded to a key's salt-burnt scrub on the earth cover (COLOR_0 alpha). The skirts blend into the ironshore
 * round it, so its footprint's straight edge doesn't show from above.
 */
function batteryMaterial(mats: BatteryMaterials, fallback: THREE.Texture): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const vc = attribute<'vec4'>('color', 'vec4');
  const baked = vc.rgb;
  const bakedLum = baked.dot(vec3(0.3, 0.55, 0.15));
  const concreteMap = (mats.concrete as THREE.MeshStandardNodeMaterial | undefined)?.map ?? fallback;
  const grassMap = (mats.grass as THREE.MeshStandardNodeMaterial).map ?? fallback;
  const pw = positionWorld;
  const n1 = mx_noise_float(vec2(pw.x.mul(0.35), pw.z.mul(0.35)));
  const n2 = mx_noise_float(vec2(pw.x.mul(1.1).add(5), pw.z.mul(1.1)));
  // Concrete: the tiled set's grain at full strength (each plane at its own scale so the three never line up),
  // coloured by the baked stains, so close up the walls are crisp and from afar they're the real battery's.
  const nw = normalWorld.abs();
  const wsum = nw.x.add(nw.y).add(nw.z);
  const cx = texture(concreteMap, pw.zy.div(2.2)).rgb;
  const cy = texture(concreteMap, pw.xz.div(2.6)).rgb;
  const cz = texture(concreteMap, pw.xy.div(2.2)).rgb;
  const tri = cx.mul(nw.x).add(cy.mul(nw.y)).add(cz.mul(nw.z)).div(wsum);
  const triLum = tri.dot(vec3(0.3, 0.55, 0.15));
  const grain = triLum.div(CONCRETE_MEAN).clamp(0.45, 1.7);
  const concrete = mix(baked, vec3(bakedLum), 0.25).mul(grain).mul(1.08);
  // Earth: the grass set dried to olive and straw with bare grey-brown soil between the clumps, lit and shaded by
  // the baked colour's light and dark (the scan's own clumps and hollows).
  const g = texture(grassMap, pw.xz.div(1.6)).rgb;
  const gLum = g.dot(vec3(0.3, 0.55, 0.15));
  const dull = mix(vec3(gLum), g, 0.3);
  const dry = smoothstep(-0.2, 0.6, mx_noise_float(vec2(pw.x.mul(0.08).add(3), pw.z.mul(0.08))));
  // (Salt-burnt and sun-dried: grey-olive and straw, much less green than the lawn set.)
  const greens = mix(dull.mul(vec3(1.15, 0.95, 0.45)), dull.mul(vec3(1.5, 1.15, 0.5)), dry.mul(0.85)).mul(0.85);
  const soil = mix(vec3(0.12, 0.095, 0.065), vec3(0.2, 0.16, 0.11), smoothstep(-0.4, 0.5, n2)).mul(gLum.div(GRASS_MEAN).mul(0.3).add(0.7));
  const scrub = mix(greens, soil, smoothstep(0.1, 0.65, n2.add(n1.mul(0.5))).mul(0.6));
  const shade = bakedLum.div(0.12).clamp(0.6, 1.25);
  const earthCol = scrub.mul(shade);
  // Where cover meets concrete the line wanders (noise), so the edge of the turf isn't the mesh's.
  const earth = smoothstep(0.15, 0.45, vc.a.add(n2.mul(0.12))).mul(smoothstep(0.35, 0.6, normalWorld.y));
  let col = mix(concrete, earthCol, earth);
  // The last few metres to the footprint's edge, low down: the weathered ironshore round it (dark grey-brown, its
  // edge wandering by the noise), so from above the footprint's straight edge doesn't show.
  const p = positionLocal;
  const edge = min(float(BATTERY_HALF.x).sub(abs(p.x)), float(BATTERY_HALF.z).sub(abs(p.z))).add(n1.mul(0.9));
  const skirt = smoothstep(3.2, 0.3, edge).mul(smoothstep(2.0, 0.6, p.y));
  const shore = mix(vec3(0.1, 0.095, 0.085), vec3(0.2, 0.185, 0.16), triLum.div(CONCRETE_MEAN).mul(0.5).clamp(0, 1));
  col = mix(col, shore, skirt.mul(0.85));
  m.colorNode = col;
  m.roughnessNode = mix(float(0.88), float(0.96), earth);
  // Relief: the concrete's pits and form lines, the turf's clumps.
  m.normalNode = bumpMap(mix(triLum, gLum.mul(2), earth), float(0.5));
  m.name = 'coastal-battery';
  return m;
}

export class CayBattery {
  readonly group = new THREE.Group();
  private readonly owned: { dispose(): void }[] = [];
  private readonly clones: THREE.Object3D[] = [];
  private near: THREE.Object3D | null = null;
  private far: THREE.Object3D | null = null;
  private nearLoading = false;
  private disposed = false;
  /** Each gun: what traverses (its whole mount) and what elevates (barrel and cradle). */
  readonly guns: ({ mount: THREE.Object3D; barrel: THREE.Object3D | null } | undefined)[] = [];
  private readonly gunGroup = new THREE.Group();
  private readonly flat = new THREE.DataTexture(new Uint8Array([124, 124, 124, 255]), 1, 1, THREE.RGBAFormat);
  private material: THREE.MeshStandardNodeMaterial | null = null;

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: QualityTier,
    private readonly mats: BatteryMaterials,
  ) {
    this.group.name = 'turtle-battery';
    this.flat.colorSpace = THREE.SRGBColorSpace;
    this.flat.needsUpdate = true;
    this.gunGroup.name = 'turtle-battery-guns';
    this.group.add(this.gunGroup);
  }

  /** Adds the battery to `parent` (the key's near group) and starts loading its coarse LOD and the guns. */
  build(parent: THREE.Group): void {
    parent.add(this.group);
    const a = this.assets;
    if (!a?.has(BATTERY_MODEL)) return;
    // The coarsest LOD (sloppy-lod.ts FAR_LODS: the scan stalls the regular ones at half its triangles).
    this.load(9).then((o) => {
      if (!o) return;
      this.far = o;
      this.group.add(o);
    }, () => undefined);
    // The plugs behind the doorways: dark chambers, lit only by what comes in through the door.
    const dark = new THREE.MeshStandardNodeMaterial({ color: 0x1b1a18, roughness: 1 });
    const box = new THREE.BoxGeometry(1, 1, 1);
    this.owned.push(dark, box);
    for (const d of DOORWAYS) {
      const w = batteryToWorld(d.x, DOOR_FACE_Z - 1.2);
      const plug = new THREE.Mesh(box, dark);
      plug.name = 'turtle-battery-chamber';
      plug.scale.set(d.w + 0.4, DOOR_HEIGHT + 0.3, 2);
      plug.position.set(w.x, BATTERY_BASE_Y + DOOR_SILL + DOOR_HEIGHT / 2, w.z);
      plug.rotation.y = TURTLE_BATTERY.yaw;
      this.group.add(plug);
    }
    if (!a.has(GUN_MODEL)) return;
    const shadows = PROFILES[this.tier].propShadows;
    const lod = this.tier === 'low' ? 1 : 0;
    batteryGuns().forEach((g, i) => {
      void a
        .instantiate(GUN_MODEL, lod)
        .then((o) => {
          if (this.disposed) return releaseClone(o);
          o.name = 'turtle-battery-gun';
          o.position.set(g.x, g.y, g.z);
          o.rotation.y = g.yaw;
          o.traverse((m) => {
            if ((m as THREE.Mesh).isMesh) {
              m.castShadow = shadows;
              m.receiveShadow = true;
            }
          });
          this.gunGroup.add(o);
          this.clones.push(o);
          this.guns[i] = { mount: o, barrel: o.getObjectByName('Barrel') ?? null };
        })
        .catch(() => undefined);
    });
  }

  /** Loads one LOD of the battery with its graded material; null if disposed meanwhile. */
  private async load(lod: number): Promise<THREE.Object3D | null> {
    const g = await this.assets!.gltf(BATTERY_MODEL, lod);
    if (this.disposed) return null;
    const root = new THREE.Group();
    root.name = `turtle-battery-lod${lod}`;
    root.position.set(TURTLE_BATTERY.x, BATTERY_BASE_Y, TURTLE_BATTERY.z);
    root.rotation.y = TURTLE_BATTERY.yaw;
    const shadows = PROFILES[this.tier].propShadows;
    g.scene.updateMatrixWorld(true);
    g.scene.traverse((o) => {
      const src = o as THREE.Mesh;
      if (!src.isMesh) return;
      if (!this.material) {
        this.material = batteryMaterial(this.mats, this.flat);
        this.owned.push(this.material);
      }
      const mat = this.material;
      const mesh = new THREE.Mesh(src.geometry, mat);
      mesh.applyMatrix4(src.matrixWorld);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      root.add(mesh);
      // The geometry is the asset library's (shared): the renderer must forget this mesh when it's dropped.
      this.clones.push(mesh);
    });
    return root;
  }

  /** Once a frame while the key is near: the detailed LOD close by (loaded on first approach), the guns within sight. */
  update(camera: THREE.Camera): void {
    const dx = camera.position.x - TURTLE_BATTERY.x;
    const dz = camera.position.z - TURTLE_BATTERY.z;
    const d = Math.hypot(dx, dz);
    const close = d < NEAR_RANGE[this.tier];
    if (close && !this.near && !this.nearLoading && this.assets?.has(BATTERY_MODEL)) {
      this.nearLoading = true;
      this.load(this.tier === 'low' ? 1 : 0).then((o) => {
        if (!o) return;
        this.near = o;
        this.group.add(o);
      }, () => undefined);
    }
    if (this.near) this.near.visible = close;
    if (this.far) this.far.visible = !(close && this.near);
    this.gunGroup.visible = d < GUN_RANGE[this.tier];
  }

  /** Points gun `i`: its traverse from the parapet's line (positive to port, as yaw) and its barrel's elevation (rad). */
  aim(i: number, traverse: number, elevation: number): void {
    const g = this.guns[i];
    if (!g) return;
    g.mount.rotation.y = TURTLE_BATTERY.yaw + traverse;
    if (g.barrel) g.barrel.rotation.x = elevation;
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const c of this.clones) {
      c.removeFromParent();
      releaseClone(c);
    }
    this.clones.length = 0;
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.flat.dispose();
  }
}
