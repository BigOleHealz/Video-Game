import * as THREE from 'three/webgpu';
import { MIAMI_BANK_BOUNDS, MIAMI_CHANNEL, MIAMI_LANDS, MIAMI_SEA, seabedY, WATER_LEVEL, type BlockLayout } from '@game/shared';
import { buildStreets } from '../block-view';
import { apronCells, LOW_SEA_BOX, type SkyMeshData } from '../skyline-plan';
import { crossingBoxesFor, crossingsFor, CrossingsView } from './crossings-view';

export { crossingBoxesFor, crossingsFor };

/**
 * Real Miami's client view (docs/MIAMI-ISLAND.md, MI1): a lazy chunk, imported and built only once the camera comes
 * within MIAMI_RANGE of Miami's land, and disposed (every geometry it made) when it goes MIAMI_RANGE_SLACK further out.
 * Nothing of it is in the first download or drawn from the city.
 *
 * MI4 adds the causeways and bridges (crossings-view.ts). MI1 draws the ground's placeholder slabs (paving, the beach strip and the seawalls, through the city's own street
 * builder) and the shallow bed of Biscayne Bay under the water (shared world/miami/bank.ts). The kit's materials are
 * shared with the city and not ours to free.
 */

/** Grid step (m) of the bay's bed: it is smooth and seen through 2 to 4 m of water. */
const BED_STEP = 60;
/** How far past the Miami sea's walls (m) Low's added far sea runs. */
const MIAMI_APRON_MARGIN = 3000;

export interface MiamiMaterials {
  asphalt: THREE.Material;
  sidewalk: THREE.Material;
  concrete: THREE.Material;
  sand: THREE.Material;
  grass: THREE.Material;
  seawall?: THREE.Material;
}

export class MiamiView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly streets: { group: THREE.Group; dispose(): void };

  private readonly apron: { dispose(): void } | null;

  /**
   * `apron` (Low only): adds far sea to the skyline's (Skyline.addApron). Low's far sea stops at its reach round the
   * bay, about 4.4 km south of the spawn; in Miami, past the water's own 1.5 km round the camera, it would end in haze.
   */
  /** The causeways and bridges (MI4, crossings-view.ts). */
  private readonly crossings: CrossingsView;

  constructor(layout: BlockLayout, materials: MiamiMaterials, apron?: (sea: SkyMeshData) => { dispose(): void }, fine = false) {
    this.group.name = 'miami';
    // The slabs as the city's ground is drawn: paving, sand sloping into the water, seawalls with their coping.
    this.streets = buildStreets({ ...layout, lands: [...MIAMI_LANDS], roads: [], buildings: [], highways: [], viaducts: [], ramps: [] }, materials, { rects: [], edges: [] });
    this.streets.group.name = 'miami-ground';
    this.group.add(this.streets.group);
    const bed = new THREE.Mesh(bedGeometry(), materials.sand);
    bed.name = 'miami-bay-bed';
    bed.receiveShadow = true;
    this.geometries.push(bed.geometry);
    this.group.add(bed);
    this.crossings = new CrossingsView(layout.lands, { asphalt: materials.asphalt, concrete: materials.concrete, grass: materials.grass, ...(materials.seawall ? { seawall: materials.seawall } : {}) }, fine);
    this.group.add(this.crossings.group);
    const m = MIAMI_APRON_MARGIN;
    this.apron = apron ? apron(apronCells({ west: MIAMI_SEA.west - m, east: MIAMI_SEA.east + m, north: MIAMI_CHANNEL.north, south: MIAMI_SEA.south + m }, LOW_SEA_BOX)) : null;
  }

  /** Night (0 day .. 1 night): the crossings' lamp heads glow. */
  setNight(night: number): void {
    this.crossings.setNight(night);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.streets.dispose();
    this.crossings.dispose();
    this.apron?.dispose();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
  }
}

/** The bay's bed over the Miami bank's box: one grid, its cells under land left out (the slabs stand there). */
export function bedGeometry(step = BED_STEP): THREE.BufferGeometry {
  const b = MIAMI_BANK_BOUNDS;
  const ni = Math.ceil((b.east - b.west) / step) + 1;
  const nj = Math.ceil((b.south - b.north) / step) + 1;
  const pos = new Float32Array(ni * nj * 3);
  const uv = new Float32Array(ni * nj * 2);
  const wet = new Uint8Array(ni * nj);
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const x = Math.min(b.east, b.west + i * step);
      const z = Math.min(b.south, b.north + j * step);
      const k = i * nj + j;
      const y = seabedY(MIAMI_LANDS, x, z);
      pos[k * 3] = x;
      // Under a slab the bed is let down out of the way (the slab and its seawall stand there).
      pos[k * 3 + 1] = Math.min(y, WATER_LEVEL - 0.6);
      pos[k * 3 + 2] = z;
      uv[k * 2] = x / 8;
      uv[k * 2 + 1] = z / 8;
      wet[k] = y < WATER_LEVEL - 0.3 ? 1 : 0;
    }
  }
  const index: number[] = [];
  for (let i = 0; i + 1 < ni; i++) {
    for (let j = 0; j + 1 < nj; j++) {
      const a = i * nj + j;
      const bb = (i + 1) * nj + j;
      const c = (i + 1) * nj + j + 1;
      const d = i * nj + j + 1;
      if (!wet[a] && !wet[bb] && !wet[c] && !wet[d]) continue;
      index.push(a, d, c, a, c, bb);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}
