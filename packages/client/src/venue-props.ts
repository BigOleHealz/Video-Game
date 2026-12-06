import * as THREE from 'three';
import { venueOf, type DestructibleBuilding, type Furniture } from '@game/shared';
import type { AssetLibrary } from './assets';
import { disposeInstances, instanceModel, type Placement } from './interior-kit';
import { NO_MODELS, type Modelled } from './kit/interior';
import { CARBINE_MODEL, LMG_MODEL, SHOTGUN_MODEL, SMG_MODEL, SNIPER_MODEL } from './weapons';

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

/**
 * The gun store's stock (gun-store.ts sells these): the game's own weapon models, hung on its gun wall and laid in its
 * display cases. Each is fitted to its real length, turned so its length runs along x, and centred on its middle;
 * `thick` is its half width across, to hang it off the slatwall.
 */
const WALL_GUNS: readonly { id: string; length: number; turn: number; thick: number }[] = [
  { id: CARBINE_MODEL, length: 0.84, turn: 0, thick: 0.04 },
  { id: SHOTGUN_MODEL, length: 1.0, turn: Math.PI / 2, thick: 0.025 },
  { id: SNIPER_MODEL, length: 1.17, turn: Math.PI / 2, thick: 0.05 },
  { id: LMG_MODEL, length: 1.04, turn: Math.PI / 2, thick: 0.1 },
  { id: SMG_MODEL, length: 0.7, turn: Math.PI / 2, thick: 0.035 },
];
const CASE_GUN = WALL_GUNS.find((g) => g.id === SMG_MODEL)!;
export const GUN_MODELS = WALL_GUNS.map((g) => g.id);
const FITS: Record<string, { length: number; turn: number; centre: 'middle' }> = Object.fromEntries(WALL_GUNS.map((g) => [g.id, { length: g.length, turn: g.turn, centre: 'middle' as const }]));
/** The slatwall's face, off the gun wall's middle toward the shop (kit/interior.ts 'gun-wall'), and its two rows. */
const SLAT_FACE = -0.12;
const WALL_ROWS = [1.3, 1.85];
/** The display case's lit floor under the glass (kit/interior.ts 'display-case'). */
const CASE_FLOOR = 0.72;

/** Where each model stands in a building, from its plan: the chairs where the box chairs were, a till on each shop counter. */
export function venueModelPlacements(b: Pick<DestructibleBuilding, 'id' | 'plan'>, models: Modelled = { chairs: true, tills: true, pool: true }): Map<string, Placement[]> {
  const out = new Map<string, Placement[]>();
  const add = (id: string, p: Placement) => (out.get(id) ?? out.set(id, []).get(id)!).push(p);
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
  for (const f of b.plan.furniture) {
    if (f.storey !== 0) continue;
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
  private readonly sites: { b: DestructibleBuilding; places: Map<string, Placement[]>; shown: THREE.Group | null; loading: boolean }[] = [];
  private readonly hidden = new Set<string>();
  private disposed = false;

  constructor(private readonly assets: AssetLibrary, buildings: readonly DestructibleBuilding[], private readonly range: number, private readonly lod: number, models: Modelled) {
    this.group.name = 'venue-props';
    for (const b of buildings) {
      const places = venueModelPlacements(b, models);
      if (places.size) this.sites.push({ b, places, shown: null, loading: false });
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
   * real chairs (about 10k triangles even at LOD 1) would take Low over its triangle budget (perf/slice.spec.ts).
   */
  static models(assets: AssetLibrary, tier: string): Modelled {
    if (!VenueProps.available(assets)) return NO_MODELS;
    // Low keeps the gun store's box guns too: a wall of real ones is tens of thousands of triangles.
    return { chairs: tier !== 'low', tills: true, pool: true, guns: tier !== 'low' && VenueProps.gunsAvailable(assets) };
  }

  /** Loads the props of the buildings near the camera and drops the ones it has left. */
  view(x: number, z: number): void {
    for (const site of this.sites) {
      const f = site.b.footprint;
      const flat = Math.hypot(Math.max(0, Math.abs(x - f.x) - f.w / 2), Math.max(0, Math.abs(z - f.z) - f.d / 2));
      const near = flat < this.range + (site.shown ? 4 : 0);
      if (near && !site.shown && !site.loading) void this.load(site);
      else if (!near && site.shown) {
        disposeInstances(site.shown);
        site.shown = null;
      }
    }
  }

  /** A damaged building's street floor is rubble or open sky: its props go with it, back with the rebuild. */
  setHidden(id: string, hidden: boolean): void {
    if (hidden) this.hidden.add(id);
    else this.hidden.delete(id);
    for (const s of this.sites) if (s.b.id === id && s.shown) s.shown.visible = !hidden;
  }

  private async load(site: VenueProps['sites'][number]): Promise<void> {
    site.loading = true;
    const group = new THREE.Group();
    group.name = `venue-props:${site.b.id}`;
    for (const [id, places] of site.places) {
      const g = await instanceModel(this.assets, id, places, FITS[id] ?? {}, this.lod).catch(() => null);
      if (g) {
        g.traverse((o) => {
          o.castShadow = this.lod === 0;
          o.receiveShadow = true;
        });
        group.add(g);
      }
    }
    site.loading = false;
    if (this.disposed) return disposeInstances(group);
    site.shown = group;
    group.visible = !this.hidden.has(site.b.id);
    this.group.add(group);
  }

  dispose(): void {
    this.disposed = true;
    for (const s of this.sites) if (s.shown) disposeInstances(s.shown);
    this.group.removeFromParent();
  }
}
