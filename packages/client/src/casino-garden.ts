import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CASINO_GARDEN, GARDEN_BEDS, GARDEN_POOL, GARDEN_STATUES } from '@game/shared';
import type { AssetLibrary } from './assets';
import { GardenFountainView, gardenPoolStone } from './casino-garden-fountain';
import { FoliageView } from './foliage';

const std = (color: number, roughness: number, metalness = 0, emissive = 0x000000, emissiveIntensity = 1): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, emissive, emissiveIntensity });
const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Plinth height under each statue, metres. */
const PLINTH = 0.9;
/** Where the garden's urns, topiaries and rose arches stand. */
const URNS: readonly { x: number; z: number }[] = [
  { x: -74.6, z: 40.1 }, { x: -74.6, z: 47.9 }, { x: -47.4, z: 40.1 }, { x: -47.4, z: 47.9 },
];
const TOPIARY: readonly { x: number; z: number }[] = [
  { x: -68, z: 37.3 }, { x: -54, z: 37.3 }, { x: -68, z: 50.7 }, { x: -54, z: 50.7 }, { x: -61, z: 37.3 }, { x: -61, z: 50.7 },
];

/** Metres round the garden's bounds that count as in view, so its statues are in before it is. */
const DRESS_MARGIN = 6;
/** Within this of its bounds (m) the garden's statues load whether it's in view or not. */
const DRESS_NEAR = 30;

const G0 = CASINO_GARDEN;
const GARDEN_BOUNDS = new THREE.Sphere(new THREE.Vector3((G0.west + G0.east) / 2, 1.5, (G0.north + G0.south) / 2), Math.hypot(G0.east - G0.west, G0.south - G0.north) / 2 + DRESS_MARGIN);
const seenFrustum = new THREE.Frustum();
const seenMatrix = new THREE.Matrix4();
const seenEye = new THREE.Vector3();

/** Whether the garden is in `camera`'s view or near it: when its library props are fetched. */
export function gardenSeen(camera: THREE.Camera): boolean {
  const eye = camera.getWorldPosition(seenEye);
  if (eye.distanceTo(GARDEN_BOUNDS.center) < GARDEN_BOUNDS.radius + DRESS_NEAR) return true;
  camera.updateMatrixWorld();
  seenFrustum.setFromProjectionMatrix(seenMatrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse), camera.coordinateSystem);
  return seenFrustum.intersectsSphere(GARDEN_BOUNDS);
}

/**
 * The casino gardens: the old arcade's block, east of the forecourt, as a formal garden. Cream travertine with gold inlay,
 * white marble walks either side of a long reflecting pool with geysers and laminar arcs (casino-garden-fountain.ts), boxwood parterres edged in roses,
 * brass lamps, and (from the asset library, once loaded) two marble statues, and garden urns.
 * Palms are added to the street palms' instanced draw (props.ts). Primitives merge per material into six draws, plus the fountain's.
 */
export class CasinoGardenView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly fountain: GardenFountainView;
  private props: THREE.Object3D[] = [];
  private readonly foliage: FoliageView;
  private disposed = false;
  private pending: (() => void) | null = null;

  constructor(shadows: boolean, assets: AssetLibrary | null = null, lod = 0, lean = !shadows) {
    this.group.name = 'palma-garden';
    const G = CASINO_GARDEN;
    const cx = (G.west + G.east) / 2, cz = (G.north + G.south) / 2;
    const hx = (G.east - G.west) / 2, hz = (G.south - G.north) / 2;
    const stone: THREE.BufferGeometry[] = [];
    const marble: THREE.BufferGeometry[] = [];
    const gold: THREE.BufferGeometry[] = [];
    const lamps: THREE.BufferGeometry[] = [];
    const soil: THREE.BufferGeometry[] = [];
    const foliage = new FoliageView('palma-garden-foliage', { shadows, lod, assets }, 23);
    this.foliage = foliage;

    // Paving: a travertine slab over the whole block, cut by gold lines every 3 m and framed in gold.
    stone.push(box(hx * 2, 0.02, hz * 2, cx, 0.04, cz));
    for (let x = G.west + 3; x < G.east - 0.5; x += 3) gold.push(box(0.06, 0.008, hz * 2 - 0.8, x, 0.052, cz));
    for (let z = G.north + 3; z < G.south - 0.5; z += 3) gold.push(box(hx * 2 - 0.8, 0.008, 0.06, cx, 0.052, z));
    for (const dz of [-1, 1]) gold.push(box(hx * 2 - 0.4, 0.012, 0.14, cx, 0.056, cz + dz * (hz - 0.3)));
    for (const dx of [-1, 1]) gold.push(box(0.14, 0.012, hz * 2 - 0.4, cx + dx * (hx - 0.3), 0.056, cz));
    // Marble walks either side of the pool, with a gold inlay down each.
    const P = GARDEN_POOL;
    for (const dz of [-1, 1]) {
      const wz = P.z + dz * (P.hz + 0.4 + 1.6);
      marble.push(box(P.hx * 2 + 6, 0.02, 2.8, P.x, 0.062, wz));
      gold.push(box(P.hx * 2 + 6, 0.01, 0.06, P.x, 0.075, wz - 1.4), box(P.hx * 2 + 6, 0.01, 0.06, P.x, 0.075, wz + 1.4));
    }

    // The reflecting pool's coping, gold and light strips merge into the garden's draws; its water is its own view.
    gardenPoolStone(marble, gold, lamps);
    // Statue plinths at the pool's ends.
    for (const s of GARDEN_STATUES) {
      marble.push(box(1.4, PLINTH, 1.4, s.x, PLINTH / 2, s.z));
      gold.push(box(1.55, 0.08, 1.55, s.x, PLINTH, s.z), box(1.5, 0.08, 1.5, s.x, 0.04, s.z));
    }
    // Parterre beds: a marble kerb, a boxwood hedge with a scalloped top, and roses along it.
    for (const b of GARDEN_BEDS) {
      marble.push(box(b.hx * 2 + 0.3, 0.3, b.hz * 2 + 0.3, b.x, 0.15, b.z));
      // The bed is a solid, hand-clipped boxwood hedge as high as its collision box, with a boxwood ball on its crown every
      // few metres and a row of roses at the foot of its outer side, in a strip of dark soil.
      foliage.hedge(b.x, b.z, b.hx, b.hz, 0.3, b.hy * 2);
      const balls = Math.round((b.hx * 2) / 4);
      for (let i = 0; i < balls; i++) foliage.ball(b.x - b.hx + ((i + 0.5) * b.hx * 2) / balls, b.hy * 2 + 0.34, b.z, 0.56, 0.5, 0.56);
      const side = b.z < cz ? 1 : -1;
      soil.push(box(b.hx * 2 + 0.3, 0.06, 0.9, b.x, 0.33, b.z + side * (b.hz + 0.45)));
      for (let k = -b.hx + 0.7; k < b.hx; k += 1.1) foliage.rose(b.x + k, 0.34, b.z + side * (b.hz + 0.42), 0.85 + ((Math.round(k * 7) % 3) + 3) % 3 * 0.1);
    }
    // Topiary: three clipped spheres stacked on a short stem, standing on the hedge.
    for (const t of TOPIARY) {
      gold.push(new THREE.CylinderGeometry(0.05, 0.07, 0.6, 8).translate(t.x, 1.3, t.z));
      for (const [r, y] of [[0.6, 1.75], [0.44, 2.4], [0.3, 2.85]] as const) foliage.ball(t.x, y, t.z, r, r * 0.9, r);
    }
    // Marble benches along both walks, facing the pool.
    for (const dz of [-1, 1]) {
      const bz = P.z + dz * (P.hz + 0.4 + 2.5);
      for (const bx of [-67, -55]) {
        marble.push(box(2.4, 0.12, 0.6, bx, 0.5, bz), box(0.25, 0.5, 0.55, bx - 1, 0.25, bz), box(0.25, 0.5, 0.55, bx + 1, 0.25, bz));
        gold.push(box(2.5, 0.03, 0.65, bx, 0.58, bz));
      }
    }
    // Brass lamp posts along the walks, with glowing globes, and low path lights along the paving's gold frame.
    for (const x of [-72, -64, -58, -50]) {
      for (const z of [G.north + 1.4, G.south - 1.4]) {
        gold.push(new THREE.CylinderGeometry(0.07, 0.11, 3.2, 8).translate(x, 1.6, z));
        gold.push(new THREE.SphereGeometry(0.17, 8, 6).translate(x, 3.25, z));
        lamps.push(new THREE.SphereGeometry(0.3, 12, 10).translate(x, 3.5, z));
      }
    }

    const parts: [THREE.BufferGeometry[], THREE.Material][] = [
      [stone, std(0xe2d3b4, 0.55, 0.05)],
      [marble, std(0xf3ecd9, 0.22)],
      [gold, std(0xd6b256, 0.3, 0.85)],
      [lamps, std(0xffd58a, 0.4, 0, 0xffb84a, 2.4)],
      [soil, std(0x4f3624, 0.95)],
    ];
    for (const [geos, mat] of parts) {
      const merged = mergeGeometries(geos, false)!;
      for (const g of geos) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows && mat !== parts[0]![1];
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.materials.push(mat);
    }

    this.fountain = new GardenFountainView(lean);
    this.group.add(this.fountain.group);

    foliage.build();
    this.group.add(foliage.group);

    if (assets) this.pending = () => this.dress(assets, shadows, lod);
  }

  /**
   * Fetches the statues and urns (~0.7 MB) once the garden is in view or near, not with the first download: from the
   * spawn it lies behind the buildings to the west. Call once a frame; free once they're asked for.
   */
  see(camera: THREE.Camera): void {
    if (!this.pending || !gardenSeen(camera)) return;
    const dress = this.pending;
    this.pending = null;
    dress();
  }

  /** Whether the library props are still waiting for the garden to come into view (tests). */
  get waiting(): boolean {
    return this.pending !== null;
  }

  /** The library props, placed once they load. */
  private dress(assets: AssetLibrary, shadows: boolean, lod: number): void {
    const place = (id: string, spots: readonly { x: number; z: number; yaw?: number }[], height: number, lift: number, yawOf?: (p: { x: number; z: number }) => number): void => {
      if (!assets.has(id)) return;
      for (const p of spots) {
        void assets
          .instantiate(id, lod)
          .then((model) => {
            if (this.disposed) return;
            model.rotation.y = p.yaw ?? yawOf?.(p) ?? 0;
            model.updateMatrixWorld(true);
            const bounds = new THREE.Box3().setFromObject(model);
            const centre = bounds.getCenter(new THREE.Vector3());
            const k = height / (bounds.max.y - bounds.min.y);
            model.scale.setScalar(k);
            model.position.set(p.x - centre.x * k, lift - bounds.min.y * k, p.z - centre.z * k);
            model.traverse((o) => {
              o.castShadow = shadows;
              o.receiveShadow = true;
            });
            this.group.add(model);
            this.props.push(model);
          })
          .catch((e: unknown) => console.warn(`${id} failed to load`, e));
      }
    };
    place('props/casino/statue-marble-amphora', GARDEN_STATUES, 2.3, PLINTH + 0.08);
    place('props/casino/urn-garden', URNS, 1.2, 0);
  }

  /** 0 by day to 1 at night. */
  setNight(night: number): void {
    this.fountain.setNight(night);
  }

  dispose(): void {
    this.disposed = true;
    this.pending = null;
    this.foliage.dispose();
    // The library's models share their geometry and textures with it: leave those to the library.
    for (const p of this.props) this.group.remove(p);
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    this.fountain.dispose();
    this.group.removeFromParent();
  }
}
