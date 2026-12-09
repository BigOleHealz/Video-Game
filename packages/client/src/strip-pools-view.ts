import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { color, uniform } from 'three/tsl';
import { ATLANTIC_AVE_X, STRIP_NORTH, STRIP_POOLS, STRIP_SOUTH, stripPoolBands, STRIP_X } from '@game/shared';
import { obox, tidy, type Rgb } from './glades-works-view';

/**
 * The Strip's hotel pools drawn (shared world/strip-pools.ts lays them out; the paving's hole over each pit is
 * block-view.ts's, the physics' pit and floors physics.ts's): mosaic walls and the stepped floor, a stone coping round
 * the rim, a dark tile lane line down the deep end, and the water, which glows from its underwater lights after dark.
 * Code-built, no download; built the first time the camera nears the Strip and hidden when it's far.
 */

const BUILD_RANGE = 1100;
const SHOW_RANGE = 900;

const TILE: Rgb = [0.5, 0.74, 0.8];
const LANE: Rgb = [0.16, 0.28, 0.42];
const COPING: Rgb = [0.86, 0.82, 0.74];

export class StripPoolsView {
  readonly group = new THREE.Group();
  private built = false;
  private readonly owned: { dispose(): void }[] = [];
  private readonly night = uniform(0);

  constructor() {
    this.group.name = 'strip-pools';
    this.group.visible = false;
  }

  private build(): void {
    if (this.built) return;
    this.built = true;
    const tile: THREE.BufferGeometry[] = [];
    const coping: THREE.BufferGeometry[] = [];
    const water: THREE.BufferGeometry[] = [];
    for (const pool of STRIP_POOLS) {
      const p = pool.pit;
      const [cx, cz, lx, lz] = [(p.west + p.east) / 2, (p.north + p.south) / 2, p.east - p.west, p.south - p.north];
      const bottom = p.floor - 0.05;
      const depth = -bottom;
      // The walls, from the rim down past the deep end's floor (the rim's top is the deck, y 0).
      tile.push(tidy(obox(p.west - 0.05, -depth / 2, cz, 0.1, depth, lz + 0.2), TILE));
      tile.push(tidy(obox(p.east + 0.05, -depth / 2, cz, 0.1, depth, lz + 0.2), TILE));
      tile.push(tidy(obox(cx, -depth / 2, p.north - 0.05, lx, depth, 0.1), TILE));
      tile.push(tidy(obox(cx, -depth / 2, p.south + 0.05, lx, depth, 0.1), TILE));
      // The floor and treads: each band a slab whose top is its floor, its riser the step down to the next.
      for (const b of stripPoolBands(pool)) {
        const h = b.top - bottom;
        tile.push(tidy(obox((b.west + b.east) / 2, bottom + h / 2, cz, b.east - b.west, h, lz), TILE));
        // White nosing on each tread so the steps read from above the water.
        if (b.top > -1) coping.push(tidy(obox(b.west + 0.06, b.top + 0.005, cz, 0.12, 0.012, lz), COPING));
      }
      // A dark lane line down the middle of the deep end's floor.
      const deep = stripPoolBands(pool).at(-1)!;
      tile.push(tidy(obox((deep.west + deep.east) / 2, deep.top + 0.004, cz, Math.max(0.5, deep.east - deep.west - 1.2), 0.008, 0.3), LANE));
      // The coping: a stone kerb round the rim, a step proud of the deck, lapping over the pit's edge.
      const c = 0.45;
      coping.push(tidy(obox(cx, 0.03, p.north - c / 2 + 0.06, lx + 2 * c - 0.12, 0.06, c), COPING));
      coping.push(tidy(obox(cx, 0.03, p.south + c / 2 - 0.06, lx + 2 * c - 0.12, 0.06, c), COPING));
      coping.push(tidy(obox(p.west - c / 2 + 0.06, 0.03, cz, c, 0.06, lz - 0.12), COPING));
      coping.push(tidy(obox(p.east + c / 2 - 0.06, 0.03, cz, c, 0.06, lz - 0.12), COPING));
      water.push(new THREE.PlaneGeometry(lx, lz).rotateX(-Math.PI / 2).translate(cx, pool.surface, cz));
    }
    const tileMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.28, metalness: 0 });
    tileMat.name = 'strip-pool-tile';
    // The underwater lights wash the tiles a little after dark.
    tileMat.emissiveNode = color(0x3fb8d8).mul(this.night).mul(0.35);
    const copingMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8, metalness: 0 });
    copingMat.name = 'strip-pool-coping';
    const waterMat = new THREE.MeshStandardNodeMaterial({ color: 0x1c86a6, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.62, depthWrite: false });
    waterMat.name = 'strip-pool-water';
    waterMat.emissiveNode = color(0x37c4e6).mul(this.night).mul(0.9);
    const add = (list: THREE.BufferGeometry[], mat: THREE.Material, name: string, shadows: boolean) => {
      const g = mergeGeometries(list, false)!;
      for (const piece of list) piece.dispose();
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, mat);
      mesh.name = name;
      mesh.receiveShadow = shadows;
      mesh.matrixAutoUpdate = false;
      this.group.add(mesh);
      this.owned.push(g, mat);
      return mesh;
    };
    add(tile, tileMat, 'strip-pool-tile', true);
    add(coping, copingMat, 'strip-pool-coping', true);
    add(water, waterMat, 'strip-pool-water', false).renderOrder = 1;
  }

  /** Builds now, wherever the camera is (tests and screenshots). */
  buildNow(): void {
    this.build();
  }

  /** 0 by day, 1 at full dark. */
  setNight(night: number): void {
    this.night.value = night;
  }

  update(camX: number, camZ: number): void {
    const d = Math.hypot(Math.max(0, ATLANTIC_AVE_X - camX, camX - STRIP_X.dune), Math.max(0, STRIP_NORTH - camZ, camZ - STRIP_SOUTH));
    if (!this.built && d < BUILD_RANGE) this.build();
    this.group.visible = this.built && d < SHOW_RANGE;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
  }
}
