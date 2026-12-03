import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { MARE_PARTERRE, MARE_PARTERRE_BEDS } from '@game/shared';
import type { AssetLibrary } from './assets';
import { FoliageView } from './foliage';

/**
 * Palazzo Mare's parterre along the marina, planted like a clipped Riviera garden: each bed is edged in hand-clipped
 * boxwood with soft, rounded shoulders (the casino garden's leaf-card boxwood, `FoliageView`), a clipped ball on each
 * corner, a raised bed of dark mulch planted with four roses (small boxwood balls on Low), and a boxwood standard on a
 * bare stem in a carved stone urn at its centre (the urn and its plinth merge into the house's travertine: see
 * `addCourtyardStone`).
 *
 * The boxwood is a few thousand alpha-tested cards, so it builds the first time the camera comes within DETAIL metres
 * and draws only that close; farther out each hedge is one plain box in the boxwood's green (as Casa Luma's hedges).
 * Collision is the shared plan's (MARE_PARTERRE in palazzo-mare.ts).
 */

/** The boxwood draws (and first builds) this close to the parterre (m); beyond it the hedges are plain boxes. */
const DETAIL = { low: 35, other: 120 } as const;
/** Where the bed's mulch stands (its top), over the 4 cm travertine walk. */
const MULCH_TOP = 0.08;
/** The standard: its bare stem from the urn's soil, and its clipped head. */
const STEM_FROM = MARE_PARTERRE.urnTop - 0.08;
const HEAD = { y: MARE_PARTERRE.urnTop + 0.52, r: 0.36, ry: 0.33 } as const;

/** Distance (m) from x, z to the parterre's footprint; 0 inside it. */
export const parterreDistance = (x: number, z: number): number => {
  const P = MARE_PARTERRE;
  return Math.hypot(Math.max(P.west - x, 0, x - P.east), Math.max(P.north - z, 0, z - P.south));
};

/** Whether the parterre's boxwood draws in full at this distance (else as plain boxes). */
export const parterreInDetail = (low: boolean, distance: number): boolean => distance < (low ? DETAIL.low : DETAIL.other);

/** The hedges as boxes: [centre x, centre z, half x, half z] for each side of each bed. */
export function parterreHedges(): [number, number, number, number][] {
  const t = MARE_PARTERRE.hedge;
  const out: [number, number, number, number][] = [];
  for (const { x0, x1, z0, z1 } of MARE_PARTERRE_BEDS) {
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    out.push([cx, z0 + t / 2, (x1 - x0) / 2, t / 2], [cx, z1 - t / 2, (x1 - x0) / 2, t / 2]);
    // The short sides run in between, a little into the long ones so the corners knit.
    const hz = (z1 - z0) / 2 - t + 0.08;
    out.push([x0 + t / 2, cz, t / 2, hz], [x1 - t / 2, cz, t / 2, hz]);
  }
  return out;
}

export interface ParterreOptions {
  /** Lit by, and casting, the sun's shadows (Medium and High); false on Low. */
  shadows: boolean;
  /** 0 on High, 1 on Medium and Low. */
  lod: number;
  /** Low tier: boxwood balls in the beds instead of roses (two fewer draws). */
  lean: boolean;
  assets: AssetLibrary | null;
}

export class PalazzoParterreView {
  readonly group = new THREE.Group();
  private foliage: FoliageView | null = null;
  private readonly far: THREE.InstancedMesh;
  private readonly owned: { dispose(): void }[] = [];
  private near = false;

  constructor(private readonly o: ParterreOptions) {
    this.group.name = 'palazzo-parterre';
    const H = MARE_PARTERRE.hedgeH;
    const t = MARE_PARTERRE.hedge;

    // The beds' mulch and the standards' stems: one draw, coloured per vertex.
    const parts: THREE.BufferGeometry[] = [];
    const paint = (g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry => {
      const c = new THREE.Color(hex);
      const n = g.getAttribute('position').count;
      const col = new Float32Array(n * 3);
      for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
      g.setAttribute('color', new THREE.BufferAttribute(col, 3));
      return g.index ? g.toNonIndexed() : g;
    };
    for (const { x0, x1, z0, z1 } of MARE_PARTERRE_BEDS) {
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      parts.push(paint(new THREE.BoxGeometry(x1 - x0 - t * 2 + 0.1, MULCH_TOP, z1 - z0 - t * 2 + 0.1).translate(cx, MULCH_TOP / 2, cz), 0x3a2a1d));
      parts.push(paint(new THREE.CylinderGeometry(0.035, 0.05, HEAD.y - STEM_FROM, 8, 1, true).translate(cx, (HEAD.y + STEM_FROM) / 2, cz), 0x5a4430));
      // The urn's soil, round the stem.
      parts.push(paint(new THREE.CircleGeometry(0.22, 18).rotateX(-Math.PI / 2).translate(cx, MARE_PARTERRE.urnTop - 0.05, cz), 0x34261a));
    }
    const merged = mergeGeometries(parts, false)!;
    for (const g of parts) g.dispose();
    const ground = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.97 });
    const beds = new THREE.Mesh(merged, ground);
    beds.name = 'palazzo-parterre:beds';
    beds.receiveShadow = true;
    beds.castShadow = o.shadows;
    this.group.add(beds);
    this.owned.push(merged, ground);

    // Far: each hedge one box in the boxwood's own green (foliage.ts body colour), so the swap doesn't flash.
    const hedges = parterreHedges();
    const box = new THREE.BoxGeometry(1, 1, 1);
    const farMat = new THREE.MeshStandardNodeMaterial({ color: 0x5f7a4a, roughness: 0.9 });
    this.far = new THREE.InstancedMesh(box, farMat, hedges.length);
    this.far.name = 'palazzo-parterre:far';
    this.far.receiveShadow = true;
    const m = new THREE.Matrix4();
    hedges.forEach(([x, z, hx, hz], i) => this.far.setMatrixAt(i, m.compose(new THREE.Vector3(x, H / 2, z), new THREE.Quaternion(), new THREE.Vector3(hx * 2, H, hz * 2))));
    this.far.instanceMatrix.needsUpdate = true;
    this.far.computeBoundingSphere();
    this.group.add(this.far);
    this.owned.push(box, farMat, this.far);
  }

  /** The boxwood, built the first time it's needed. */
  private plant(): FoliageView {
    const { shadows, lod, lean, assets } = this.o;
    const f = new FoliageView('palazzo-parterre-foliage', { shadows, lod, assets, fine: true }, 83);
    const H = MARE_PARTERRE.hedgeH;
    const t = MARE_PARTERRE.hedge;
    // A little inside the colliders: the leaf cards' fuzz makes up the difference, and the walks between beds stay open.
    const IN = 0.035;
    for (const [x, z, hx, hz] of parterreHedges()) f.hedge(x, z, hx > hz ? hx : hx - IN, hz > hx ? hz : hz - IN, 0, H - IN);
    MARE_PARTERRE_BEDS.forEach(({ x0, x1, z0, z1 }, bed) => {
      const cx = (x0 + x1) / 2;
      const cz = (z0 + z1) / 2;
      // A clipped ball on each corner, sitting into the hedge's shoulders.
      for (const x of [x0 + t / 2, x1 - t / 2]) for (const z of [z0 + t / 2, z1 - t / 2]) f.ball(x, H + 0.1, z, 0.26, 0.23, 0.26);
      // The standard's head.
      f.ball(cx, HEAD.y, cz, HEAD.r, HEAD.ry, HEAD.r);
      // Four roses round the urn (or small balls), a little off the grid so the beds aren't stamped copies.
      const k = bed * 0.37;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const x = cx + sx * (0.58 + 0.04 * Math.sin(k + sz));
        const z = cz + sz * (0.82 + 0.05 * Math.cos(k + sx));
        if (lean) f.ball(x, MULCH_TOP + 0.2, z, 0.26, 0.22, 0.26);
        else f.rose(x, MULCH_TOP, z, 0.78 + 0.08 * Math.sin(k * 3 + sx + sz * 2));
      }
    });
    f.build();
    this.group.add(f.group);
    return f;
  }

  /** Each frame: full boxwood near the parterre, plain boxes beyond. */
  update(camera: { x: number; z: number }): void {
    const near = parterreInDetail(!this.o.shadows, parterreDistance(camera.x, camera.z));
    if (near && !this.foliage) this.foliage = this.plant();
    if (near === this.near && this.foliage) return;
    this.near = near;
    if (this.foliage) this.foliage.group.visible = near;
    this.far.visible = !near;
  }

  /** Leaf cards planned (0 until first built), for tests. */
  get cards(): number {
    return this.foliage?.cards ?? 0;
  }

  dispose(): void {
    this.foliage?.dispose();
    this.foliage = null;
    for (const o of this.owned) o.dispose();
    this.group.removeFromParent();
  }
}
