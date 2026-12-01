import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CASINO_GARDEN, GARDEN_BEDS, GARDEN_POOL, GARDEN_STATUES } from '@game/shared';
import type { AssetLibrary } from './assets';
import { streaks } from './casino-forecourt';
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
/** The garden's date palms, along both long edges of the block (a taller photographed date palm, not the street palm). */
const PALMS: readonly { x: number; z: number; yaw: number; height: number }[] = [-71, -61, -51].flatMap((x, i) =>
  [CASINO_GARDEN.north + 0.7, CASINO_GARDEN.south - 0.7].map((z) => ({ x, z, yaw: (i * 1.7 + z) % (Math.PI * 2), height: 7.4 + (i % 3) * 0.6 })),
);
const TOPIARY: readonly { x: number; z: number }[] = [
  { x: -68, z: 37.3 }, { x: -54, z: 37.3 }, { x: -68, z: 50.7 }, { x: -54, z: 50.7 }, { x: -61, z: 37.3 }, { x: -61, z: 50.7 },
];

/**
 * The casino gardens: the old arcade's block, east of the forecourt, as a formal garden. Cream travertine with gold inlay,
 * white marble walks either side of a long reflecting pool with arching jets, boxwood parterres edged in roses,
 * brass lamps, and (from the asset library, once loaded) two marble statues, and garden urns.
 * Palms are added to the street palms' instanced draw (props.ts). Primitives merge per material into nine draws.
 */
export class CasinoGardenView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly water = streaks();
  private props: THREE.Object3D[] = [];
  private readonly foliage: FoliageView;
  private disposed = false;

  constructor(shadows: boolean, assets: AssetLibrary | null = null, lod = 0) {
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
    const pools: THREE.BufferGeometry[] = [];
    const basin: THREE.BufferGeometry[] = [];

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

    // The reflecting pool: a marble coping all round, a gold lip, a dark basin and the water. Lights run under the coping.
    const cope = 0.5;
    marble.push(
      box(P.hx * 2 + 0.8 + cope, 0.4, cope, P.x, 0.2, P.z - P.hz - 0.4 - cope / 2 + 0.05),
      box(P.hx * 2 + 0.8 + cope, 0.4, cope, P.x, 0.2, P.z + P.hz + 0.4 + cope / 2 - 0.05),
      box(cope, 0.4, P.hz * 2 + 0.8, P.x - P.hx - 0.4 - cope / 2 + 0.05, 0.2, P.z),
      box(cope, 0.4, P.hz * 2 + 0.8, P.x + P.hx + 0.4 + cope / 2 - 0.05, 0.2, P.z),
    );
    for (const dz of [-1, 1]) gold.push(box(P.hx * 2 + 0.6, 0.02, 0.1, P.x, 0.41, P.z + dz * (P.hz + 0.25)));
    for (const dx of [-1, 1]) gold.push(box(0.1, 0.02, P.hz * 2 + 0.6, P.x + dx * (P.hx + 0.25), 0.41, P.z));
    basin.push(box(P.hx * 2 + 0.3, 0.2, P.hz * 2 + 0.3, P.x, 0.1, P.z));
    lamps.push(box(P.hx * 2 + 1.5, 0.05, 0.07, P.x, 0.43, P.z - P.hz - 0.55), box(P.hx * 2 + 1.5, 0.05, 0.07, P.x, 0.43, P.z + P.hz + 0.55));
    pools.push(new THREE.PlaneGeometry(P.hx * 2, P.hz * 2).rotateX(-Math.PI / 2).translate(P.x, 0.3, P.z));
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
      [basin, std(0x147f8c, 0.25, 0.1)],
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

    // The water, and arching jets that fall into it.
    const waterMat = new THREE.MeshStandardNodeMaterial({ map: this.water, color: 0x9fe3f2, emissive: 0x2a9cc8, emissiveIntensity: 0.55, roughness: 0.1, transparent: true, opacity: 0.7 });
    this.group.add(new THREE.Mesh(mergeGeometries(pools, false)!, waterMat));
    for (const g of pools) g.dispose();
    const jets: THREE.BufferGeometry[] = [];
    for (const jx of [-6, 0, 6]) {
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * Math.PI * 2;
        const r = (k: number, y: number) => new THREE.Vector3(P.x + jx + Math.cos(a) * k, y, P.z + Math.sin(a) * k * 0.7);
        jets.push(new THREE.TubeGeometry(new THREE.QuadraticBezierCurve3(r(0.1, 0.35), r(0.8, 2.6), r(1.7, 0.32)), 12, 0.035, 5, false));
      }
      jets.push(new THREE.TubeGeometry(new THREE.LineCurve3(new THREE.Vector3(P.x + jx, 0.3, P.z), new THREE.Vector3(P.x + jx, 3.0, P.z)), 2, 0.05, 5, false));
    }
    this.group.add(new THREE.Mesh(mergeGeometries(jets, false)!, waterMat));
    for (const j of jets) j.dispose();
    this.materials.push(waterMat);

    foliage.build();
    this.group.add(foliage.group);

    if (assets) this.dress(assets, shadows, lod);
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
    for (const p of PALMS) place('props/garden/palm-date', [p], p.height, 0);
  }

  update(dt: number): void {
    this.water.offset.y -= dt * 1.2;
  }

  dispose(): void {
    this.disposed = true;
    this.foliage.dispose();
    // The library's models share their geometry and textures with it: leave those to the library.
    for (const p of this.props) this.group.remove(p);
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    this.water.dispose();
    this.group.removeFromParent();
  }
}
