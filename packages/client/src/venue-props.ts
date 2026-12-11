import * as THREE from 'three';
import { furnitureOwners, venueOf, type Chunk, type DestructibleBuilding, type Furniture } from '@game/shared';
import type { AssetLibrary } from './assets';
import { disposeInstances, instanceModel, type Placement } from './interior-kit';
import { homeModelled, NO_MODELS, type Modelled } from './kit/interior';
import { CARBINE_MODEL, LMG_MODEL, SHOTGUN_MODEL, SMG_MODEL } from './weapons';

/**
 * Real models for the walk-in shops' pieces where boxes look worst (docs/PLAN.md M6c, "assets"): the barber's chairs and
 * the tills on shop counters. Box versions stay in the room soup on any build without the models; with them, the soup
 * leaves those pieces out (`MODELLED`) and this draws instances instead, loaded per building only when the camera comes
 * within the interior range and dropped when it leaves (the gltf stays in the asset cache). Street floors only.
 */

export const BARBER_CHAIR = 'props/shop/barber-chair';
export const CASH_REGISTER = 'props/shop/cash-register';
export const POOL_TABLE = 'props/bar/pool-table';
/** The model's outer size as built (x along the table, z across it), so the plan's footprint stretches it to size. */
export const POOL_MODEL_SIZE = { x: 2.0, z: 1.109 } as const;
export const VENUE_MODELS = [BARBER_CHAIR, CASH_REGISTER, POOL_TABLE] as const;
/** The garage's cars: the traffic sedan (already downloaded for the streets), nose toward the piece's front. */
export const GARAGE_CAR = 'traffic-sedan';
/** The boat yard's inflatable tender (props/yard), nose toward -z, 3.8 m long. */
export const YARD_TENDER = 'props/yard/rib-tender';
const YARD_TENDER_LENGTH = 3.8;
/** Its length (m), from its bounds. */
const GARAGE_CAR_LENGTH = 4.84;

/**
 * The gun store's stock (gun-store.ts sells these): the game's own weapon models, hung on its gun wall and laid in its
 * display cases (not the sniper rifle: its model is 37 meshes, so 37 draws for one gun on a wall). Each is fitted to its real length, turned so its length runs along x, and centred on its middle;
 * `thick` is its half width across, to hang it off the slatwall.
 */
const WALL_GUNS: readonly { id: string; length: number; turn: number; thick: number }[] = [
  { id: CARBINE_MODEL, length: 0.84, turn: 0, thick: 0.04 },
  { id: SHOTGUN_MODEL, length: 1.0, turn: Math.PI / 2, thick: 0.025 },
  { id: LMG_MODEL, length: 1.04, turn: Math.PI / 2, thick: 0.1 },
  { id: SMG_MODEL, length: 0.7, turn: Math.PI / 2, thick: 0.035 },
];
const CASE_GUN = WALL_GUNS.find((g) => g.id === SMG_MODEL)!;
export const GUN_MODELS = WALL_GUNS.map((g) => g.id);
/** The slatwall's face, off the gun wall's middle toward the shop (kit/interior.ts 'gun-wall'), and its two rows. */
const SLAT_FACE = -0.12;
const WALL_ROWS = [1.3, 1.85];
/** The display case's lit floor under the glass (kit/interior.ts 'display-case'). */
const CASE_FLOOR = 0.72;

/**
 * Homes', flats' and lobbies' furniture as real models (Medium and up; `Modelled.homes`): two modern sofas, a
 * mid-century armchair, a concrete-and-oak coffee table, a potted monstera and a double bed. Each model's size as built
 * (x across its front, y, z front to back, after `turn`), so a piece can be fitted to the plan's footprint. CC0 and CC BY
 * (CREDITS.md). Kept to six light models: the flats next to the spawn use them all, so they are part of every Medium
 * first download (perf/slice.spec.ts).
 */
export const HOME_MODELS = {
  sofa: ['props/home/sofa-grey', 'props/home/sofa-corner'],
  armchair: 'props/home/armchair',
  coffee: 'props/home/coffee-table',
  plant: 'props/home/plant-monstera',
  bed: 'props/home/bed-velvet',
} as const;
const HOME_SIZE: Record<string, { x: number; y: number; z: number; turn?: number }> = {
  'props/home/sofa-grey': { x: 2.1, y: 0.74, z: 0.87 },
  'props/home/sofa-corner': { x: 2.3, y: 0.81, z: 0.89 },
  'props/home/armchair': { x: 0.82, y: 1.02, z: 0.99 },
  'props/home/coffee-table': { x: 1.2, y: 0.39, z: 0.6, turn: Math.PI / 2 },
  'props/home/plant-monstera': { x: 0.87, y: 1.36, z: 0.79 },
  'props/home/bed-velvet': { x: 1.67, y: 1.66, z: 2.15 },
};
export const HOME_MODEL_IDS = Object.keys(HOME_SIZE);
/** How near a building's walls (metres, flat) the camera comes before its home furniture models load: inside or at the door. */
export const HOME_RANGE = 3;

/**
 * Whether a camera at (x, y, z) wants building `b`'s home models, whose lowest piece stands at `floor`: a house's from
 * its door (level with them), a tower's (lobby and flats) only inside its walls, since the spawn stands at a tower's
 * door. `held`: they are loaded (a little slack so they don't flicker at the edge).
 */
export function homeNear(b: Pick<DestructibleBuilding, 'footprint'> & { plan: Pick<DestructibleBuilding['plan'], 'tower' | 'inner'> }, floor: number, x: number, y: number, z: number, held: boolean): boolean {
  if (b.plan.tower) {
    const r = b.plan.inner;
    const out = Math.hypot(Math.max(0, r.x0 - x, x - r.x1), Math.max(0, r.z0 - z, z - r.z1));
    return out <= (held ? 2 : 0);
  }
  const f = b.footprint;
  const flat = Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2));
  if (flat >= HOME_RANGE + (held ? 3 : 0)) return false;
  return flat <= 0 || y > floor - 1.5;
}
const FITS: Record<string, { length?: number; turn?: number; centre?: 'middle' }> = {
  ...Object.fromEntries(WALL_GUNS.map((g) => [g.id, { length: g.length, turn: g.turn, centre: 'middle' as const }])),
  [GARAGE_CAR]: { turn: Math.PI },
  [YARD_TENDER]: { turn: Math.PI },
  ...Object.fromEntries(Object.entries(HOME_SIZE).filter(([, n]) => n.turn).map(([id, n]) => [id, { turn: n.turn ?? 0 }])),
};

/** A placement and the chunk it stands on (or hangs from), so it goes when that chunk falls (-1: fixed). */
type Placed = Placement & { owner?: number };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Which home model a piece is, and how it's fitted to the plan's footprint (null: it stays a box). */
function homePlacement(f: Furniture, pick: number): [string, Placement] | null {
  if (!homeModelled(f)) return null;
  const at = { x: f.x, y: f.y, z: f.z, yaw: f.yaw };
  const size = (id: string) => HOME_SIZE[id]!;
  switch (f.kind) {
    case 'sofa': {
      const id = HOME_MODELS.sofa[pick % 2]!;
      return [id, { ...at, scale: clamp(f.w / size(id).x, 0.85, 1.1) }];
    }
    case 'armchair':
      return [HOME_MODELS.armchair, { ...at, scale: clamp(f.w / size(HOME_MODELS.armchair).x, 0.9, 1.2) }];
    case 'coffee-table': {
      const n = size(HOME_MODELS.coffee);
      return [HOME_MODELS.coffee, { ...at, stretch: { x: f.w / n.x, z: f.d / n.z }, scale: clamp(f.h / n.y, 0.9, 1.15) }];
    }
    case 'plant':
      return [HOME_MODELS.plant, { ...at, scale: clamp(f.h / size(HOME_MODELS.plant).y, 0.8, 1.3) }];
    case 'bed': {
      const n = size(HOME_MODELS.bed);
      return [HOME_MODELS.bed, { ...at, stretch: { x: f.w / n.x, z: f.d / n.z } }];
    }
    default:
      return null;
  }
}

/** Where each model stands in a building, from its plan: the chairs where the box chairs were, a till on each shop counter. */
export function venueModelPlacements(b: Pick<DestructibleBuilding, 'id' | 'plan'>, models: Modelled = { chairs: true, tills: true, pool: true }, owners?: readonly number[]): Map<string, Placed[]> {
  const out = new Map<string, Placed[]>();
  const add = (id: string, p: Placed) => (out.get(id) ?? out.set(id, []).get(id)!).push(p);
  // A shop's counter has its till: venues (lobbies keep their reception desks bare).
  const shop = !!venueOf(b.id);
  const on = (f: Furniture, lx: number, y: number): Placement => {
    // A point lx along the piece's own x (see interior.ts Frame), turned to face its back (the clerk's side).
    const c = Math.cos(f.yaw);
    const s = Math.sin(f.yaw);
    return { x: f.x + lx * c, y, z: f.z - lx * s, yaw: f.yaw + Math.PI };
  };
  // A point (lx along the piece, lz out of it toward its front) in the world, from the piece's frame.
  const local = (f: Furniture, lx: number, lz: number): { x: number; z: number } => {
    const c = Math.cos(f.yaw);
    const s = Math.sin(f.yaw);
    return { x: f.x + lx * c + lz * s, z: f.z - lx * s + lz * c };
  };
  let h = 0;
  for (let i = 0; i < b.id.length; i++) h = (h * 31 + b.id.charCodeAt(i)) >>> 0;
  for (const [i, f] of b.plan.furniture.entries()) {
    if (models.homes) {
      // One sofa style per flat (storey), alternating up the building.
      const home = homePlacement(f, h + f.storey);
      if (home) {
        add(home[0], { ...home[1], owner: owners?.[i] ?? -1 });
        continue;
      }
    }
    if (f.storey !== 0) continue;
    if (models.cars && shop && (f.kind === 'car-shell' || f.kind === 'car-lift')) {
      // Up on the lift its sills sit on the arms (1.75 m up); in the bay it stands on the floor. Fitted to the bay.
      const lift = f.kind === 'car-lift';
      add(GARAGE_CAR, { x: f.x, y: f.y + (lift ? 1.5 : 0), z: f.z, yaw: f.yaw, scale: Math.min(1, (lift ? f.d - 0.2 : f.d) / GARAGE_CAR_LENGTH) });
      continue;
    }
    if (models.boats && shop && f.kind === 'rib-boat') {
      // Up on the cradle's keel blocks (0.6 m), bow first like the piece, fitted to the bay.
      add(YARD_TENDER, { x: f.x, y: f.y + 0.58, z: f.z, yaw: f.yaw, scale: Math.min(1.05, (f.d - 0.2) / YARD_TENDER_LENGTH) });
      continue;
    }
    if (models.guns && shop && f.kind === 'gun-wall') {
      // Two rows of long guns along the slatwall, side on to the shop, the kinds taking turns and muzzles alternating.
      WALL_ROWS.forEach((y, row) => {
        let lx = -f.w / 2 + 0.35;
        for (let n = row * 2; ; n++) {
          const g = WALL_GUNS[n % WALL_GUNS.length]!;
          if (lx + g.length > f.w / 2 - 0.3) break;
          const at = local(f, lx + g.length / 2, SLAT_FACE + g.thick + 0.015);
          add(g.id, { x: at.x, y: f.y + y, z: at.z, yaw: f.yaw + (n % 2 ? Math.PI : 0) });
          lx += g.length + 0.16;
        }
      });
      continue;
    }
    if (models.guns && shop && f.kind === 'display-case') {
      // Laid on their sides on the lit floor under the glass, slightly angled, as a shop displays them.
      for (const [k, lx] of [-0.55, 0.15].entries()) {
        const at = local(f, lx, 0.02 - k * 0.04);
        add(CASE_GUN.id, { x: at.x, y: f.y + CASE_FLOOR + CASE_GUN.thick, z: at.z, yaw: f.yaw + (k ? -0.22 : 0.18), roll: Math.PI / 2 });
      }
      continue;
    }
    if (f.kind === 'barber-chair' && models.chairs) add(BARBER_CHAIR, { x: f.x, y: f.y, z: f.z, yaw: f.yaw });
    else if (f.kind === 'pool-table' && shop) {
      if (models.pool) add(POOL_TABLE, { x: f.x, y: f.y, z: f.z, yaw: f.yaw, stretch: { x: f.w / POOL_MODEL_SIZE.x, z: f.d / POOL_MODEL_SIZE.z } });
    }
    else if (!models.tills) continue;
    else if (f.kind === 'counter-cage') add(CASH_REGISTER, on(f, 0, f.y + 1.0));
    else if (f.kind === 'counter' && shop) add(CASH_REGISTER, on(f, -f.w / 2 + 0.5, f.y + f.h));
  }
  return out;
}

export class VenueProps {
  readonly group = new THREE.Group();
  private readonly sites: {
    b: DestructibleBuilding;
    places: Map<string, Placed[]>;
    /** The shop's own props (hidden whole when its street floor is damaged). */
    shown: THREE.Group | null;
    loading: boolean;
    /** The home furniture (each piece goes with its chunk): loaded only round a camera inside or at the door. */
    homes: THREE.Group | null;
    homesLoading: boolean;
    /** The lowest home piece's floor (Infinity: none). */
    homeFloor: number;
    /** The placements left out because their chunk is down, as a key, to notice when that changes. */
    down: string;
  }[] = [];
  private readonly hidden = new Set<string>();
  private disposed = false;
  /** The buildings (layout ids) whose home models are in place: the room skins hide those pieces' boxes (ChunkSkin.setHomeModels). */
  readonly homesShown = new Set<string>();
  /**
   * While on, no home furniture is shown and any in place is dropped (the perf soak's readings: which flat's door the walk
   * happens to stand at when it counts moved the GPU totals by a room's furniture, 9 geometries and 27 textures).
   */
  holdHomes = false;

  /**
   * `chunks` and `standing` (the room's Destruction) let home furniture go with the floor it stands on; without them it
   * is held by nothing and never goes.
   */
  constructor(private readonly assets: AssetLibrary, buildings: readonly DestructibleBuilding[], private readonly range: number, private readonly lod: number, models: Modelled, chunks: readonly Chunk[] = [], private readonly standing: (id: number) => boolean = () => true) {
    this.group.name = 'venue-props';
    for (const b of buildings) {
      const owners = models.homes && chunks.length ? furnitureOwners(b.plan, chunks.slice(b.first, b.first + b.count)) : undefined;
      const places = venueModelPlacements(b, models, owners);
      if (places.size) this.sites.push({ b, places, shown: null, loading: false, homes: null, homesLoading: false, homeFloor: Math.min(...HOME_MODEL_IDS.flatMap((id) => (places.get(id) ?? []).map((p) => p.y ?? 0))), down: '' });
    }
  }

  /** Whether this build has the models (the room soup leaves the box versions out only then). */
  static available(assets: AssetLibrary): boolean {
    return VENUE_MODELS.every((id) => assets.has(id));
  }

  /** Whether this build has every gun the store displays. */
  static gunsAvailable(assets: AssetLibrary): boolean {
    return GUN_MODELS.every((id) => assets.has(id));
  }

  /**
   * Which pieces are models on this tier. Low keeps the barber's box chairs: Sal's Cuts is in view of the spawn, and three
   * real chairs (about 10k triangles even at LOD 1) would take Low over its triangle budget (perf/slice.spec.ts). Low keeps
   * the homes' box furniture too, for the same reason (rooms in view of the spawn).
   */
  static models(assets: AssetLibrary, tier: string): Modelled {
    if (!VenueProps.available(assets)) return NO_MODELS;
    // Low keeps the gun store's box guns too: a wall of real ones is tens of thousands of triangles.
    return { chairs: tier !== 'low', tills: true, pool: true, guns: tier !== 'low' && VenueProps.gunsAvailable(assets), cars: tier !== 'low' && assets.has(GARAGE_CAR), boats: tier !== 'low' && assets.has(YARD_TENDER), homes: tier !== 'low' && HOME_MODEL_IDS.every((id) => assets.has(id)) };
  }

  /**
   * Loads the props of the buildings near the camera and drops the ones it has left. Home furniture loads only with the
   * camera inside the building or at its door (HOME_RANGE): from further out the rooms keep their box versions, so the
   * models cost no download until someone walks in (the spawn stands beside a block of flats).
   */
  view(x: number, y: number, z: number): void {
    for (const site of this.sites) {
      const f = site.b.footprint;
      const flat = Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2));
      const near = flat < this.range + (site.shown ? 4 : 0);
      if (near && !site.shown && !site.loading && this.has(site, false)) void this.load(site);
      else if (!near && site.shown) this.drop(site);
      const home = !this.holdHomes && site.homeFloor < Infinity && homeNear(site.b, site.homeFloor, x, y, z, !!site.homes);
      if (home && !site.homes && !site.homesLoading) void this.loadHomes(site);
      else if (!home && site.homes) this.dropHomes(site);
    }
  }

  private has(site: VenueProps['sites'][number], homes: boolean): boolean {
    for (const id of site.places.keys()) if (HOME_MODEL_IDS.includes(id) === homes) return true;
    return false;
  }

  /** A damaged building's street floor is rubble or open sky: its props go with it, back with the rebuild. */
  setHidden(id: string, hidden: boolean): void {
    if (hidden) this.hidden.add(id);
    else this.hidden.delete(id);
    for (const s of this.sites) if (s.b.id === id && s.shown) s.shown.visible = !hidden;
  }

  /** After chunks fall or are rebuilt: home furniture whose floor has gone is left out (its building's props reload). */
  refresh(): void {
    for (const site of this.sites) {
      const down = this.downKey(site);
      if (down === site.down) continue;
      site.down = down;
      if (site.homes) {
        this.dropHomes(site);
        void this.loadHomes(site);
      }
    }
  }

  private downKey(site: VenueProps['sites'][number]): string {
    const out: string[] = [];
    for (const [id, places] of site.places) places.forEach((p, i) => { if (p.owner !== undefined && p.owner >= 0 && !this.standing(p.owner)) out.push(`${id}:${i}`); });
    return out.join(',');
  }

  private drop(site: VenueProps['sites'][number]): void {
    if (!site.shown) return;
    disposeInstances(site.shown);
    site.shown = null;
  }

  private dropHomes(site: VenueProps['sites'][number]): void {
    if (!site.homes) return;
    disposeInstances(site.homes);
    site.homes = null;
    this.homesShown.delete(site.b.id);
  }

  private async build(site: VenueProps['sites'][number], homes: boolean): Promise<THREE.Group> {
    const out = new THREE.Group();
    out.name = `${homes ? 'home' : 'venue'}-props:${site.b.id}`;
    for (const [id, all] of site.places) {
      if (HOME_MODEL_IDS.includes(id) !== homes) continue;
      const places = homes ? all.filter((p) => p.owner === undefined || p.owner < 0 || this.standing(p.owner)) : all;
      // The garage's sedans use the LOD the street's traffic has already downloaded (its LOD 0 is another 170 KB).
      const g = await instanceModel(this.assets, id, places, FITS[id] ?? {}, id === GARAGE_CAR ? 1 : this.lod).catch(() => null);
      if (!g) continue;
      g.traverse((o) => {
        // Rooms' furniture only catches sun through a window: it casts no shadow (the shadow pass would draw it again).
        o.castShadow = this.lod === 0 && !homes;
        o.receiveShadow = true;
      });
      out.add(g);
    }
    return out;
  }

  private async load(site: VenueProps['sites'][number]): Promise<void> {
    site.loading = true;
    const shop = await this.build(site, false);
    site.loading = false;
    if (this.disposed) return disposeInstances(shop);
    site.shown = shop;
    shop.visible = !this.hidden.has(site.b.id);
    this.group.add(shop);
  }

  private async loadHomes(site: VenueProps['sites'][number]): Promise<void> {
    site.homesLoading = true;
    site.down = this.downKey(site);
    const homes = await this.build(site, true);
    site.homesLoading = false;
    if (this.disposed) return disposeInstances(homes);
    // Something fell while it loaded: load again with the new set.
    if (this.downKey(site) !== site.down) {
      disposeInstances(homes);
      return this.loadHomes(site);
    }
    site.homes = homes;
    this.group.add(homes);
    this.homesShown.add(site.b.id);
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.sites) {
      this.drop(s);
      this.dropHomes(s);
    }
    this.group.removeFromParent();
  }
}
