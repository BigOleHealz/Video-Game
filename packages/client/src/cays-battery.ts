import * as THREE from 'three/webgpu';
import { abs, float, min, mix, mx_noise_float, normalWorld, positionLocal, positionView, positionWorld, smoothstep, texture, uv, vec2, vec3 } from 'three/tsl';
import { BATTERY_BASE_Y, BATTERY_HALF, batteryGuns, batteryToWorld, TURTLE_BATTERY } from '@game/shared';
import type { AssetLibrary } from './assets';
import { PROFILES, type QualityTier } from './quality';
import { releaseClone } from './release';

/**
 * Turtle Rocks' coastal battery drawn (shared world/turtle-battery.ts): the scanned Endicott battery (Fort Flagler's
 * Battery Downes, Peter54, CC BY 4.0) and in each gun pit the scanned 3-inch quick-firing gun on its pedestal
 * (Tilbury Fort, artfletch, CC BY 4.0). Both come from tools/assets make-coastal-battery.ts.
 *
 * The battery's scan was taken in a green Pacific Northwest summer: its earth cover is graded to the salt-burnt scrub
 * of a Florida key, the concrete keeps its own weathering. Its magazine doorways open on dark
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

/**
 * The scan's colour with its green cover turned to a key's salt-burnt scrub (grey-olive, patchy), and its skirts
 * blended into the ironshore round it, so its footprint's straight edge doesn't show from above.
 */
function batteryMaterial(src: THREE.MeshStandardMaterial, detail: ((at: THREE.Node) => THREE.TextureNode) | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.9, metalness: 0 });
  const tex = src.map ? texture(src.map, uv()).rgb : vec3(0.45, 0.43, 0.4);
  const lum = tex.dot(vec3(0.3, 0.55, 0.15));
  // How much a texel is plant: the green and straw-yellow grass, moss and ivy (little blue in it), not grey concrete.
  const green = smoothstep(0.03, 0.11, min(tex.r, tex.g).sub(tex.b));
  const n = mx_noise_float(vec2(positionWorld.x.mul(0.35), positionWorld.z.mul(0.35)));
  // Close up the scan's texels are big: a fine grain breaks the blur up.
  const grain = mx_noise_float(positionWorld.mul(3.1)).mul(0.22).add(1);
  const scrub = mix(vec3(0.16, 0.18, 0.11), vec3(0.27, 0.26, 0.17), smoothstep(-0.4, 0.5, n)).mul(lum.mul(1.3).add(0.3)).mul(grain);
  let col = mix(tex, scrub, green.mul(0.9));
  if (detail) {
    // Close by, the scan's texels are tens of centimetres across: a tiled concrete's grain (projected on the world's three
    // planes, by the surface's facing) breaks the blur up on the concrete, faded out with distance so it never tiles.
    const pw = positionWorld.mul(0.42);
    const nw = normalWorld.abs();
    const wsum = nw.x.add(nw.y).add(nw.z);
    const tri = detail(pw.zy).rgb.mul(nw.x).add(detail(pw.xz).rgb.mul(nw.y)).add(detail(pw.xy).rgb.mul(nw.z)).div(wsum);
    const grainLum = tri.dot(vec3(0.3, 0.55, 0.15)).div(0.2).clamp(0.55, 1.6);
    const near = smoothstep(45, 12, positionView.z.negate());
    col = col.mul(mix(float(1), grainLum, near.mul(float(1).sub(green)).mul(0.55)));
  }
  // The last couple of metres to the footprint's edge, low down: the pale grey limestone of the pad.
  const p = positionLocal;
  const edge = min(float(BATTERY_HALF.x).sub(abs(p.x)), float(BATTERY_HALF.z).sub(abs(p.z)));
  const skirt = smoothstep(2.2, 0.2, edge).mul(smoothstep(1.4, 0.5, p.y));
  m.colorNode = mix(col, vec3(0.3, 0.31, 0.31).mul(lum.mul(0.8).add(0.6)), skirt.mul(0.8));
  m.roughnessNode = float(0.92);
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
  /** The concrete set's colour map, for the near grain (Medium and High); a flat grey until it loads. */
  private readonly detail: ((at: THREE.Node) => THREE.TextureNode) | null;
  private readonly detailNodes: THREE.TextureNode[] = [];
  private detailHeld: THREE.Texture | null = null;
  private readonly flat = new THREE.DataTexture(new Uint8Array([124, 124, 124, 255]), 1, 1, THREE.RGBAFormat);

  constructor(
    private readonly assets: AssetLibrary | null,
    private readonly tier: QualityTier,
  ) {
    this.group.name = 'turtle-battery';
    this.flat.colorSpace = THREE.SRGBColorSpace;
    this.flat.needsUpdate = true;
    this.detail =
      tier === 'low'
        ? null
        : (at) => {
            const n = texture(this.detailHeld ?? this.flat, at);
            this.detailNodes.push(n);
            return n;
          };
    this.gunGroup.name = 'turtle-battery-guns';
    this.group.add(this.gunGroup);
  }

  /** Adds the battery to `parent` (the key's near group) and starts loading its coarse LOD and the guns. */
  build(parent: THREE.Group): void {
    parent.add(this.group);
    const a = this.assets;
    if (!a?.has(BATTERY_MODEL)) return;
    const set = this.detail ? a.material('concrete') : null;
    if (set) {
      void a.setTexture(a.setMaps(set, 1024).color, { srgb: true, tile: 1, anisotropy: 8 }).then((t) => {
        if (this.disposed) return a.releaseTexture(t);
        this.detailHeld = t;
        for (const n of this.detailNodes) n.value = t;
      }, () => undefined);
    }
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
      const mat = batteryMaterial(src.material as THREE.MeshStandardMaterial, this.detail);
      const mesh = new THREE.Mesh(src.geometry, mat);
      mesh.applyMatrix4(src.matrixWorld);
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      root.add(mesh);
      this.owned.push(mat);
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
    if (this.detailHeld) this.assets?.releaseTexture(this.detailHeld);
    this.flat.dispose();
  }
}
