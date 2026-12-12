import * as THREE from 'three/webgpu';
import { float, materialColor, mix, mx_noise_float, positionWorld, vec3 } from 'three/tsl';
import { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import { decodeBlockout, groundFieldOf, type MiamiGroundField, MIAMI_BANK_BOUNDS, MIAMI_CHANNEL, MIAMI_LANDS, MIAMI_SEA, MIAMI_VIEW_MARGIN, seabedY, WATER_LEVEL, type BlockLayout, type MiamiBlockout } from '@game/shared';
import { shoreMaterial } from '../beach-shore';
import { apronCells, LOW_SEA_BOX, type SkyMeshData } from '../skyline-plan';
import { provideCoast } from './coast';
import { miamiTestHill } from '@game/shared/miami-ground';
import { drain, miamiGroundBuild, stepFor } from './miami-ground';
import { MASSING_AO, MiamiBlockoutView } from './miami-blockout-view';
import { MiamiFar } from './miami-far';
import { CrossingsView } from './crossings-view';
import { browserInflate, MiamiTablesClient, type MiamiTableLookup } from './miami-tables';
import { MiamiLampsView } from './miami-lamps-view';
import { readMiamiLamps, readMiamiTrees, type MiamiLampRecords } from '@game/shared/miami-tables';
import { LampColliders, TreeColliders } from '@game/shared/miami-lamp-physics';
import { MiamiTreesView, type MiamiTreesOptions } from './miami-trees-view';

/**
 * Real Miami's client view (docs/MIAMI-ISLAND.md, MI1 and MI3): a lazy chunk, imported and built only once the camera
 * comes within MIAMI_RANGE of Miami's land, and disposed (every geometry and material of its own) when it goes
 * MIAMI_RANGE_SLACK further out. Nothing of it is in the first download or drawn from the city.
 *
 * It draws each land's own polygon (paving, the Atlantic beach's sand and its slope into the water, seawalls along the
 * edges that meet the water: miami-ground.ts), the blockout on it (streets, parks and beaches, every building as plain
 * massing: miami-blockout-view.ts, built a few tiles a frame), and the shallow bed of Biscayne Bay under the water
 * (shared world/miami/bank.ts). The blockout's data is a chunk of its own (loadMiamiBlockout). The kit's materials are
 * shared with the city and not ours to free; the copies made here are.
 */

/** Grid step (m) of the bay's bed: it is smooth and seen through 2 to 4 m of water. */
const BED_STEP = 60;
/** What the view builds a frame (ms): its ground, bed, blockout and far view, a step at a time. */
const BUILD_MS = 3;
/** The bed's tiles (m): each its own mesh, culled on its own. */
const BED_TILE = 1500;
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

/**
 * The blockout's data, imported (its own chunk) and decoded, and what adds its buildings to the prediction world (made
 * here so that code stays in this lazy chunk, out of the first download).
 */
export interface MiamiBlockoutLoaded {
  data: MiamiBlockout;
  colliders: BlockoutColliders;
}

export async function loadMiamiBlockout(): Promise<MiamiBlockoutLoaded> {
  const { MIAMI_BLOCKOUT_DATA } = await import('@game/shared/miami-blockout');
  const data = decodeBlockout(MIAMI_BLOCKOUT_DATA);
  return { data, colliders: new BlockoutColliders(data, groundFieldOf(MIAMI_LANDS)) };
}

/**
 * A material drawn a little nearer in the depth test (negative polygon offset), so flat layers a few centimetres apart
 * don't fight at range: the grass and sand over the ground, the paths over those, the roads over everything. (Never the
 * ground pushed back instead: from the air at a few hundred metres that sank it under the water, 0.9 m below.)
 */
function layered<T extends THREE.Material>(m: T, factor: number, units: number): T {
  Object.assign(m, { polygonOffset: true, polygonOffsetFactor: factor, polygonOffsetUnits: units });
  return m;
}

/**
 * The ground between the streets (lots, yards, plazas: the blockout has no parking or yard data) as the paving's pavers
 * mottled over tens of metres, a little darker and warmer, so it doesn't read as one plaza kilometres wide. The footways
 * use it too, so their wandering OSM outlines leave no seam.
 */
function mottled<T extends THREE.MeshStandardNodeMaterial>(m: T): T {
  const n = mx_noise_float(positionWorld.xz.mul(0.011));
  m.colorNode = materialColor.rgb.mul(mix(vec3(0.84, 0.82, 0.77), vec3(0.98, 0.97, 0.94), n.mul(0.5).add(0.5)));
  m.name = 'miami-ground';
  return m;
}

/** The blockout's massing: vertex-coloured concrete, its sky light cut (MASSING_AO) so it doesn't fade into the haze. */
function massingMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, name: 'miami-massing' });
  m.aoNode = float(MASSING_AO);
  return m;
}

export class MiamiView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly apron: { dispose(): void } | null;
  /** The blockout over the ground, once attached (attachBlockout: within MIAMI_ZONE_REACH, its data loaded). */
  blockout: MiamiBlockoutView | null = null;
  /** The ground and massing past the far plane (miami-far.ts), with the blockout. Register it as a far layer. */
  far: MiamiFar | null = null;
  private readonly kit: MiamiMaterials;
  /** The ground's build while it runs (update). */
  private job: Generator<void, void> | null;
  /** The causeways and bridges (MI4, crossings-view.ts): built after the ground, before the bay's bed. */
  private readonly crossings: CrossingsView;

  /**
   * Miami's data tables (#1551), fetched by manifest id and dropped with the view. The ground's tiles round the camera
   * are held decoded; nothing draws them yet (the DEM ground goes live with #1338's runtime half).
   */
  readonly tables: MiamiTablesClient | null;

  /** The street lights (#1440, miami-lamps-view.ts), once the `miami/lamps` table is in; and its records (the prediction world's posts). */
  lamps: MiamiLampsView | null = null;
  lampRecords: MiamiLampRecords | null = null;
  /** The posts for the prediction world (lamp-physics.ts), as the server's zone makes them: made here, in the lazy chunk. */
  lampColliders: LampColliders | null = null;
  /** The street trees and palms (#1445, miami-trees-view.ts), once the `miami/trees` table is in, and their solid trunks for the prediction world. */
  trees: MiamiTreesView | null = null;
  treeColliders: TreeColliders | null = null;
  private disposed = false;

  /**
   * `apron` (Low only): adds far sea to the skyline's (Skyline.addApron). Low's far sea stops at its reach round the
   * bay, about 4.6 km north of the bay's middle (just short of the Miami sea); in Miami, past the water's own 1.5 km round the camera, it would end in haze.
   */
  /** The ground heights it's drawn on (world/miami/ground.ts): Miami's own, or the test hill. */
  private readonly field: MiamiGroundField | null;

  /** `fine`: the crossings' close detail (Medium up). `testHill`: draw it on a hill this many metres high (`?groundtest`; the drawing only, the physics stay on Miami's own). `tables`: Miami's data tables by manifest id. */
  constructor(layout: BlockLayout, materials: MiamiMaterials, apron?: (sea: SkyMeshData) => { dispose(): void }, fine = false, testHill?: number, tables?: MiamiTableLookup, lampNear = fine ? 300 : 150, trees?: MiamiTreesOptions) {
    this.field = testHill === undefined ? groundFieldOf(MIAMI_LANDS) : miamiTestHill(testHill);
    this.group.name = 'miami';
    this.tables = tables ? new MiamiTablesClient(tables) : null;
    // The street lights: their table, fetched with the view (a build without it has none).
    this.tables
      ?.load('miami/lamps')
      .then((file) => readMiamiLamps(file, browserInflate))
      .then((records) => {
        if (this.disposed) return;
        this.lampRecords = records;
        this.lampColliders = new LampColliders(records, groundFieldOf(MIAMI_LANDS));
        this.lamps = new MiamiLampsView(records, this.field, { near: lampNear });
        this.lamps.setNight(this.night);
        this.group.add(this.lamps.group);
      })
      .catch((error: unknown) => console.warn('Miami lamps', error));
    // The street trees and palms: their table, then the existing palm and oak models (a build without either has none).
    if (trees) {
      this.tables
        ?.load('miami/trees')
        .then((file) => readMiamiTrees(file, browserInflate))
        .then((records) => {
          if (this.disposed) return;
          this.treeColliders = new TreeColliders(records, groundFieldOf(MIAMI_LANDS));
          this.trees = new MiamiTreesView(records, this.field, trees);
          this.group.add(this.trees.group);
        })
        .catch((error: unknown) => console.warn('Miami trees', error));
    }
    this.kit = materials;
    // The coast's rings and the crossings, if the page hasn't them yet (this chunk carries them: miami/coast.ts).
    const crossings = provideCoast();
    this.crossings = new CrossingsView(crossings, layout.lands, { asphalt: materials.asphalt, concrete: materials.concrete, grass: materials.grass, ...(materials.seawall ? { seawall: materials.seawall } : {}) }, fine);
    this.group.add(this.crossings.group);
    this.job = this.build(layout);
    const m = MIAMI_APRON_MARGIN;
    this.apron = apron ? apron(apronCells({ west: MIAMI_SEA.west - m, east: MIAMI_SEA.east + m, north: MIAMI_SEA.north - m, south: MIAMI_CHANNEL.south }, LOW_SEA_BOX)) : null;
  }

  /** The ground, seawalls and bay bed, a step at a time: about BUILD_MS a frame (update), meshes joining as they're made. */
  private *build(layout: BlockLayout): Generator<void, void> {
    const materials = this.kit;
    const parts = yield* miamiGroundBuild(MIAMI_LANDS, layout.lands, this.field);
    const ground = this.own(mottled(materials.sidewalk.clone() as THREE.MeshStandardNodeMaterial));
    for (const g of parts.paving) this.mesh(g, ground, 'miami-ground');
    const beach = this.own(shoreMaterial(materials.sand));
    for (const g of parts.sand) this.mesh(g, beach, 'miami-beach');
    for (const g of parts.seawall) this.mesh(g, materials.seawall ?? materials.concrete, 'miami-seawall');
    yield;
    yield* this.crossings.build();
    const bed = bedBuild();
    for (let r = bed.next(); !r.done; r = bed.next()) {
      if (r.value) this.mesh(r.value, materials.sand, 'miami-bay-bed');
      yield;
    }
  }

  /** True while the ground and bed are still being built (tests, the debug readout). */
  get building(): boolean {
    return this.job !== null;
  }

  /** Builds the ground, bed, blockout and far view now (tests, the perf check's Miami views). */
  buildAll(): void {
    if (this.job) drain(this.job);
    this.job = null;
    this.blockout?.buildAll();
    this.far?.buildAll();
  }

  private own<T extends THREE.Material>(m: T): T {
    this.materials.push(m);
    return m;
  }

  /** Adds the blockout (streets, parks and beaches, the buildings' massing), built a few tiles a frame from here on. */
  attachBlockout(data: MiamiBlockout): MiamiBlockoutView {
    if (this.blockout) return this.blockout;
    const materials = this.kit;
    this.blockout = new MiamiBlockoutView(data, {
      asphalt: this.own(layered(materials.asphalt.clone(), -2, -4)),
      // Footways and paths in the ground's own mottled paving (both take world-metre uvs): OSM traces where people walk, not
      // kerb lines, so a cleaner tile drew zig-zag seams across plazas (Brickell Key). Kerb-straight sidewalks come with the
      // road graph (#1450).
      paving: this.own(layered(mottled(materials.sidewalk.clone() as THREE.MeshStandardNodeMaterial), -1.5, -3)),
      grass: this.own(layered(materials.grass.clone(), -1, -2)),
      sand: this.own(layered(shoreMaterial(materials.sand), -1, -2)),
      massing: this.own(massingMaterial()),
    }, this.field);
    this.group.add(this.blockout.group);
    this.far = new MiamiFar(data, MIAMI_LANDS, this.field);
    this.group.add(this.far.group);
    return this.blockout;
  }

  private mesh(g: THREE.BufferGeometry, material: THREE.Material, name: string): void {
    this.geometries.push(g);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /**
   * Once a frame: builds on for about BUILD_MS (never all at once: the ground alone took 60-200 ms in one frame, the far
   * view ~250 ms), and picks the far squares to draw.
   */
  update(camera: THREE.PerspectiveCamera): void {
    const start = performance.now();
    if (this.job && stepFor(this.job, BUILD_MS)) this.job = null;
    const left = () => Math.max(0, BUILD_MS - (performance.now() - start));
    // Then the blockout's tiles nearest the camera, then the far view (only seen past the far plane) with what's left.
    // Only the tiles out to the far plane and a margin (past it the far proxy draws Miami): F4 #1572.
    if (!this.job && this.blockout && left() > 0) this.blockout.update(camera.position.x, camera.position.z, left(), camera.far + MIAMI_VIEW_MARGIN);
    if (!this.job && this.far && left() > 0) this.far.step(left());
    this.far?.update(camera);
    this.tables?.update(camera.position.x, camera.position.z);
    this.lamps?.update(camera.position.x, camera.position.z);
    this.trees?.update(camera);
  }

  private night = 0;

  setNight(night: number): void {
    this.night = night;
    this.lamps?.setNight(night);
    this.far?.setNight(night);
    this.crossings.setNight(night);
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    this.lamps?.dispose();
    this.lamps = null;
    this.trees?.dispose();
    this.trees = null;
    this.treeColliders = null;
    this.lampRecords = null;
    this.tables?.dispose();
    this.blockout?.dispose();
    this.blockout = null;
    this.far?.dispose();
    this.far = null;
    this.crossings.dispose();
    this.apron?.dispose();
    for (const g of this.geometries) g.dispose();
    this.geometries.length = 0;
    for (const m of this.materials) m.dispose();
    this.materials.length = 0;
  }
}

/**
 * The bay's bed over the Miami bank's box, in BED_TILE squares (each its own mesh and bounds, so frustum culling and the
 * far plane leave out what's off screen: one mesh had a 5.4 km bounding sphere and was always drawn). One grid of
 * heights across them all, so the tiles meet without a seam; cells under land are left out (the slabs stand there).
 */
export function bedTiles(step = BED_STEP, tile = BED_TILE): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const job = bedBuild(step, tile);
  for (let r = job.next(); !r.done; r = job.next()) if (r.value) out.push(r.value);
  return out;
}

/** bedTiles a step at a time: each yield a tile's geometry, or nothing between a column of heights. */
export function* bedBuild(step = BED_STEP, tile = BED_TILE): Generator<THREE.BufferGeometry | undefined, void> {
  const b = MIAMI_BANK_BOUNDS;
  const ni = Math.ceil((b.east - b.west) / step) + 1;
  const nj = Math.ceil((b.south - b.north) / step) + 1;
  const at = (i: number) => Math.min(b.east, b.west + i * step);
  const atZ = (j: number) => Math.min(b.south, b.north + j * step);
  const ys = new Float32Array(ni * nj);
  const wet = new Uint8Array(ni * nj);
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      const y = seabedY(MIAMI_LANDS, at(i), atZ(j));
      // Under a slab the bed is let down out of the way (the slab and its seawall stand there).
      ys[i * nj + j] = Math.min(y, WATER_LEVEL - 0.6);
      wet[i * nj + j] = y < WATER_LEVEL - 0.3 ? 1 : 0;
    }
    yield;
  }
  // A sample on land takes the deepest of the water's within two steps: the bed runs on level under the seawall, not up
  // to just under the surface there (on a narrow water, the Miami River's 60 to 110 m, every cell has a land corner, and
  // the bed sloped up to 0.6 m under the water across it: the water drew as the shallows' bright turquoise).
  const under = Float32Array.from(ys);
  for (let i = 0; i < ni; i++) {
    for (let j = 0; j < nj; j++) {
      if (wet[i * nj + j]) continue;
      let deepest = Infinity;
      for (let r = 1; r <= 2 && deepest === Infinity; r++) {
        for (let a = Math.max(0, i - r); a <= Math.min(ni - 1, i + r); a++) {
          for (let b = Math.max(0, j - r); b <= Math.min(nj - 1, j + r); b++) if (wet[a * nj + b]) deepest = Math.min(deepest, ys[a * nj + b]!);
        }
      }
      if (deepest < Infinity) under[i * nj + j] = deepest;
    }
  }
  yield;
  const y = (i: number, j: number) => under[Math.min(ni - 1, Math.max(0, i)) * nj + Math.min(nj - 1, Math.max(0, j))]!;
  const per = Math.max(1, Math.round(tile / step));
  for (let ti = 0; ti < ni - 1; ti += per) {
    for (let tj = 0; tj < nj - 1; tj += per) {
      const [i1, j1] = [Math.min(ni - 1, ti + per), Math.min(nj - 1, tj + per)];
      const [w, h] = [i1 - ti + 1, j1 - tj + 1];
      const index: number[] = [];
      for (let i = ti; i < i1; i++) {
        for (let j = tj; j < j1; j++) {
          if (!wet[i * nj + j] && !wet[(i + 1) * nj + j] && !wet[(i + 1) * nj + j + 1] && !wet[i * nj + j + 1]) continue;
          const a = (i - ti) * h + (j - tj);
          const [bb, c, d] = [a + h, a + h + 1, a + 1];
          index.push(a, d, c, a, c, bb);
        }
      }
      if (!index.length) continue;
      const pos = new Float32Array(w * h * 3);
      const nor = new Float32Array(w * h * 3);
      const uv = new Float32Array(w * h * 2);
      for (let i = ti; i <= i1; i++) {
        for (let j = tj; j <= j1; j++) {
          const k = (i - ti) * h + (j - tj);
          const [x, z] = [at(i), atZ(j)];
          pos.set([x, y(i, j), z], k * 3);
          // The normal from the whole grid's heights (central differences), the same either side of a tile's edge.
          const [dx, dz] = [(y(i + 1, j) - y(i - 1, j)) / (2 * step), (y(i, j + 1) - y(i, j - 1)) / (2 * step)];
          const len = Math.hypot(dx, 1, dz);
          nor.set([-dx / len, 1 / len, -dz / len], k * 3);
          uv.set([x / 8, z / 8], k * 2);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
      g.setIndex(index);
      g.computeBoundingBox();
      g.computeBoundingSphere();
      yield g;
    }
  }
}
