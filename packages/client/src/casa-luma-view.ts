import * as THREE from 'three/webgpu';
import { color, float, mix, sin, smoothstep, time, uniform, uv, vec3 } from 'three/tsl';
import {
  CASA_COURT,
  CASA_CEILING,
  CASA_FIRE,
  CASA_GATE,
  CASA_GROUND,
  CASA_LOT,
  CASA_POOL,
  CASA_ROOF,
  CASA_TERRACE,
  CASA_UPPER,
  CASA_UPPER_CEILING,
  CASA_UPPER_FLOOR,
  LANTERN_AVENUES_X,
  ROAD_WIDTH,
  SIDEWALK,
  casaPoolBands,
  ceilingOwner,
  dressOwner,
  dressPieces,
  houseFurnitureOwners,
  type Box,
  type Destruction,
  type House,
  type HousePart,
  wallPanels,
  type WallRun,
} from '@game/shared';

/** A breakable hedge panel's key: its run (by where it stands) and its place along it. */
const hedgeKey = (run: WallRun, index: number): string => `${run.alongX ? 'x' : 'z'}:${run.line}:${run.from}:${index}`;
import type { AssetLibrary } from './assets';
import { disposeInstances, instanceModel, InteriorMaterials, MergeBuilder, metreBox, metreCylinder, worldUvBox } from './interior-kit';
import { concatRuns, drawnShare, hideFallenInstances, KeyedIndex, type KeyedRuns, pieceKeyAt, pieceSpans } from './keyed-mesh';
import { drawKitchen } from './casa-luma-kitchen';
import type { Kit } from './kit/kit-view';
import { shadowProxy, type CasterPart } from './shadow-casters';
import { FoliageView, type FoliagePiece } from './foliage';

/**
 * Casa Luma (shared/estates/casa-luma.ts) as drawn: vein-cut travertine and floor-to-ceiling glass in slim bronze
 * frames on the ground floor; the upper level clad in dark bronze with vertical fins, a teak soffit under its
 * overhangs and a thin white roof plate; inside, travertine and walnut floors, a backlit onyx fireplace wall, marble
 * worktops and a floating walnut stair. Outside: lawns, the travertine motor court with its reflecting basin and a
 * polished steel ring, the pool terrace, the infinity pool in glass mosaic, the fire lounge's benches and garden
 * lights. The private dock is dock-view.ts's (it is a piled land); the furniture and the safe are estate-houses.ts's.
 *
 * Everything is merged per material (about 20 draws) and one shadow proxy. Textures download only once the camera
 * comes within WAKE metres (the materials draw in their average colour until then), so the island costs nothing at
 * spawn. At night the ceilings' cove lights, the onyx, the pool's underwater lights and the garden lights glow.
 */

/** Texture sets download once the camera is this close to the house (m). */
const WAKE = 260;
/** The furnishings' models download once the camera is this close to the house (m). */
const DRESS = 90;
/**
 * The clipped boxwood (leaf cards, balls, roses) draws only this close to the lot (m); farther out each hedge panel is one
 * green box. The full hedges are about 130k triangles of alpha-tested cards: drawn from the basketball court 146 m away
 * they took the Low tier from 7.7 to 1.4 fps in software rendering, and at that range a card is under a pixel anyway.
 */
const HEDGE_DETAIL = { low: 35, medium: 120, high: 120 } as const;

/** Distance (m) from the camera to a box's footprint on the ground; 0 inside it. */
export const distanceToBounds = (b: { west: number; east: number; north: number; south: number }, x: number, z: number): number =>
  Math.hypot(Math.max(b.west - x, 0, x - b.east), Math.max(b.north - z, 0, z - b.south));

/** Whether the hedges draw as clipped boxwood at this distance from the lot (else as plain boxes). */
export const hedgesInDetail = (tier: 'low' | 'medium' | 'high', distance: number): boolean => distance < HEDGE_DETAIL[tier];

/** Palettes for the bookshelves (spines) and the bar's bottles. */
const SPINES = [0x6b2f2a, 0x2f4a5c, 0xd9ceb5, 0x3d3a2e, 0x9a7a3c, 0x4f6b4a];
const BOTTLES = [0x1f4a2e, 0x8a5a1f, 0xd9d2c0, 0x2a3a52];

/** Colours (sRGB). */
const BRONZE = 0x5a4632;
const SLAB = 0xf1eee7;

export class CasaLumaView {
  readonly group = new THREE.Group();
  private readonly mats: InteriorMaterials;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly extra: THREE.Material[] = [];
  private readonly night = uniform(0);
  private readonly onyx: THREE.MeshStandardNodeMaterial;
  /** The materials the breakable street walls and hedges are drawn in (breakable-walls-view.ts), by surface. */
  private wallMats: Record<string, THREE.Material> = {};
  private readonly instances: THREE.Group[] = [];
  private dressed = false;
  private disposed = false;
  private readonly foliage: FoliageView;
  /** The boxwood of each breakable hedge panel (hedgeKey), hidden while the panel is down. */
  private readonly hedgePieces = new Map<string, FoliagePiece>();
  /** Each hedge panel as a box (hedgeKey to its matrix), drawn instead of the boxwood beyond HEDGE_DETAIL. */
  private readonly farPanels = new Map<string, THREE.Matrix4>();
  private farHedges: THREE.InstancedMesh | null = null;

  constructor(
    private readonly house: House,
    kit: Kit | null,
    private readonly assets: AssetLibrary | null,
    private readonly opts: { tier: 'low' | 'medium' | 'high'; destruction?: Destruction },
  ) {
    this.group.name = 'casa-luma';
    const low = opts.tier === 'low';
    const foliage = (this.foliage = new FoliageView('casa-luma-foliage', { shadows: !low, lod: opts.tier === 'high' ? 0 : 1, assets }, 31));
    let seed = 0x1ac5;
    const rand = (): number => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const m = (this.mats = new InteriorMaterials(assets, low ? 512 : 1024, low ? 2 : 8, true));
    const night = this.night;
    const glowing = (base: number, glow: number, strength: number, roughness = 0.5): THREE.MeshStandardNodeMaterial => {
      const mat = m.plain(base, { roughness });
      mat.emissiveNode = color(glow).mul(night).mul(strength);
      return mat;
    };
    const M = {
      travertine: m.surface('travertine', 0xcdbfa4, { roughness: 0.6, color: 0xeadfca, panels: [1.2, 0.6] }),
      floor: m.surface('travertine', 0xe0d6c2, { roughness: 0.22, panels: [0.9, 0.9] }),
      paving: m.surface('travertine', 0xb9ab92, { roughness: 0.8, color: 0xc8b9a0, panels: [1.2, 0.6] }),
      bronze: m.surface('metal', BRONZE, { reliefOnly: true, color: BRONZE, metalness: 0.6, roughness: 0.42 }),
      hedge: m.surface('grass', 0x335c2c, { color: 0x5d8a4c, roughness: 0.95 }),
      teak: m.surface('teak', 0x8a5c3a, { roughness: 0.55, color: 0xe9bc86 }),
      walnut: m.surface('walnut', 0x4a3020, { roughness: 0.4, color: 0xe8c49c }),
      marble: m.surface('marble-white', 0xf1e8d9, { roughness: 0.2, color: 0xfff4e4 }),
      slab: m.surface('plaster', SLAB, { roughness: 0.8, color: SLAB }),
      poolTile: m.surface('pool-tile', 0x2d7f98, { roughness: 0.25, color: 0x7fb4c2 }),
      linen: m.plain(0xe9e1d2, { roughness: 0.95 }),
      leather: m.plain(0x6a4a33, { roughness: 0.55 }),
      steel: m.plain(0xd9dcdf, { metalness: 1, roughness: 0.08 }),
      frame: m.plain(0x231c16, { metalness: 0.7, roughness: 0.4 }),
      fire: m.plain(0x1a1210, { emissive: 0xff6a1a, emissiveIntensity: 2.4 }),
      rugEdge: m.plain(0x5e554a, { roughness: 1 }),
      rug: m.plain(0x9b8f7e, { roughness: 1 }),
      rugInset: m.plain(0x7d7263, { roughness: 1 }),
      firebox: m.plain(0x090706, { metalness: 0.5, roughness: 0.3 }),
      cove: glowing(0xf4efe6, 0xffd7a8, 1.8, 0.9),
      lamp: glowing(0x2a2622, 0xffe0b0, 3.0, 0.4),
      brass: m.plain(0xc9a15a, { metalness: 1, roughness: 0.3 }),
      brushed: m.plain(0xa9a196, { metalness: 0.8, roughness: 0.45 }),
      bottle: m.plain(0x23402a, { roughness: 0.2, metalness: 0.2 }),
      fruit: m.plain(0xe0891f, { roughness: 0.5 }),
      warm: m.plain(0xd9a35c, { roughness: 0.6, emissive: 0xff9f40, emissiveIntensity: 1.1 }),
      soil: m.plain(0x3d2c1f, { roughness: 0.95 }),
      // The far hedges' boxes: the boxwood's own green (foliage.ts body colour), so the swap at HEDGE_DETAIL doesn't flash.
      farHedge: m.plain(0x5f7a4a, { roughness: 0.9 }),
      lawn: kit?.materials.get('grass') ?? m.plain(0x6c8f4a, { roughness: 0.95 }),
    };
    this.wallMats = { travertine: M.travertine, hedge: M.hedge, bronze: M.bronze };
    this.onyx = m.surface('onyx', 0xe0b070, { color: 0xffe2b8, roughness: 0.15, emissive: 0xffa850, emissiveIntensity: 0.35, backlit: true });
    const glass = m.plain(0x7d9396, { roughness: 0.02, metalness: 0.55 });
    Object.assign(glass, { transparent: true, opacity: 0.36, depthWrite: false });
    glass.emissiveNode = color(0xffcf96).mul(night).mul(0.05);
    const water = m.plain(0x1c86a6, { roughness: 0.03 });
    Object.assign(water, { transparent: true, opacity: 0.62, depthWrite: false });
    water.emissiveNode = color(0x37c4e6).mul(night).mul(0.9);
    const basinWater = m.plain(0x203a40, { roughness: 0.02, metalness: 0.4 });

    const b = new MergeBuilder();
    // Destructible: every piece's triangles go with the chunk they are or stand on (keyed-mesh.ts hides fallen ones).
    // Walls and slabs cut into chunks are drawn cut the same way; anything else goes with the chunk under most of it,
    // and what stands on the ground floor stays.
    const building = opts.destruction?.buildings.find((x) => x.house === 'casa');
    const chunks = building ? opts.destruction!.chunks.slice(building.first, building.first + building.count) : [];
    this.destruction = building ? opts.destruction! : null;
    // Dressing up off the floor goes with the chunk it's on or by (failing that the nearest within 3 m: books on a
    // shelf, string lights over the roof terrace, so nothing hangs in the air over a fallen house). On the ground floor
    // (the kitchen, lamps) it is buried with the ceiling over it; the floor's own finish and anything outdoors stays.
    if (building) {
      b.autoKey = (box) => {
        if (box.y0 >= 0.3) {
          const on = dressOwner(chunks, box);
          return on >= 0 ? on : dressOwner(chunks, box, 3);
        }
        return box.y1 < 0.1 ? -1 : ceilingOwner(chunks, (box.x0 + box.x1) / 2, box.y1, (box.z0 + box.z1) / 2, 6);
      };
    }
    /** A box, cut where the chunks it covers meet (each piece drawn with world UVs so the texture runs on). */
    const cutBox = (mat: THREE.Material, pieces: readonly { box: Box; owner: number }[]): void => {
      const main = b.key;
      for (const { box: q, owner } of pieces) {
        b.key = owner;
        b.add(mat, worldUvBox(q.x0, q.y0, q.z0, q.x1, q.y1, q.z1));
      }
      b.key = main;
    };
    const boxOf = (x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): Box => ({ x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0, y1, z0: Math.min(z0, z1), z1: Math.max(z0, z1) });
    const slabBox = (mat: THREE.Material, x0: number, x1: number, z0: number, z1: number, y0: number, y1: number) => {
      const pieces = building && y0 >= 0.3 ? dressPieces(chunks, boxOf(x0, x1, z0, z1, y0, y1)) : [];
      if (pieces.length > 1) cutBox(mat, pieces);
      else b.slab(mat, Math.abs(x1 - x0), y0, y1, Math.abs(z1 - z0), (x0 + x1) / 2, (z0 + z1) / 2);
    };
    let pieces: { box: Box; owner: number }[] = [];
    const partBox = (mat: THREE.Material, p: HousePart) => {
      if (pieces.length > 1) cutBox(mat, pieces);
      else b.slab(mat, p.w, p.bottom, p.top, p.d, p.x, p.z);
    };

    // ---- The parts, by surface ----------------------------------------------------------------------------------
    for (const [i, p] of house.parts.entries()) {
      if (building) {
        const box = boxOf(p.x - p.w / 2, p.x + p.w / 2, p.z - p.d / 2, p.z + p.d / 2, p.bottom, p.top);
        const ids = p.solid ? building.houseParts![i]! : null;
        pieces = ids
          ? ids.map((id) => {
              const c = chunks[id - building.first]!;
              return { box: { ...box, x0: Math.max(box.x0, c.x - c.hx), x1: Math.min(box.x1, c.x + c.hx), z0: Math.max(box.z0, c.z - c.hz), z1: Math.min(box.z1, c.z + c.hz) }, owner: id };
            })
          : dressPieces(chunks, box);
        if (!pieces.length) pieces = [{ box, owner: -1 }];
        // Up off the ground and touching no chunk (a pergola's slats, a shelf off its wall): the nearest chunk, so it
        // never hangs in the air over a house that fell.
        if (p.bottom >= 0.5 && pieces.every((q) => q.owner < 0)) pieces = [{ box, owner: dressOwner(chunks, box, 3) }];
        // Not a collider, on the ground floor, indoors (the onyx bar, the island): buried with the ceiling over it.
        else if (!p.solid && p.top - p.bottom > 0.05 && pieces.every((q) => q.owner < 0)) pieces = [{ box, owner: ceilingOwner(chunks, p.x, p.top, p.z, 6) }];
        // Its trim (fins, mullions) goes with the chunk holding most of it.
        b.key = pieces.reduce((a, q) => ((q.box.x1 - q.box.x0) * (q.box.z1 - q.box.z0) > (a.box.x1 - a.box.x0) * (a.box.z1 - a.box.z0) ? q : a)).owner;
        // A static part stays put even when trim is near a chunk.
        if (b.key === -1 && building) b.key = -2;
      }
      switch (p.surface) {
        case 'travertine':
          // Floors (thin, at the ground or the upper floor) are polished; walls and benches honed.
          partBox(p.top - p.bottom < 0.05 ? M.floor : M.travertine, p);
          break;
        case 'bronze':
          partBox(M.bronze, p);
          if (p.face && p.top - p.bottom > 2) this.fins(b, M.bronze, p, pieces);
          break;
        case 'pane':
          partBox(glass, p);
          if (p.face) this.mullions(b, M.frame, p, pieces);
          break;
        case 'walnut':
        case 'stair':
          if (p.surface === 'stair') {
            // A floating tread: a walnut plank at the block's top, cantilevered from the wall; the block below is air.
            slabBox(M.walnut, p.x - p.w / 2 - 0.01, p.x + p.w / 2 + 0.01, p.z - p.d / 2, p.z + p.d / 2, p.top - 0.07, p.top);
          } else partBox(M.walnut, p);
          break;
        case 'marble':
          partBox(M.marble, p);
          break;
        case 'onyx':
          b.slab(this.onyx, p.w, p.bottom, p.top, p.d, p.x, p.z);
          break;
        case 'steel':
          partBox(M.steel, p);
          break;
        case 'teak':
          partBox(M.teak, p);
          break;
        case 'linen':
          partBox(M.linen, p);
          break;
        case 'leather':
          partBox(M.leather, p);
          break;
        case 'slab':
        case 'roof':
          partBox(M.slab, p);
          break;
        case 'coping':
          partBox(M.travertine, p);
          break;
        case 'weir':
          partBox(M.poolTile, p);
          break;
        case 'water':
          partBox(water, p);
          break;
        case 'basin':
          break;
        default:
          partBox(M.travertine, p);
      }
    }
    b.key = -1;
    pieces = [];

    // ---- The kitchen's counters, appliances, shelves, pendants and stools -------------------------------------------------
    drawKitchen(b, { walnut: M.walnut, marble: M.marble, frame: M.frame, linen: M.linen, leather: M.leather, hedge: M.hedge, glass, brass: M.brass, steel: M.brushed, bottle: M.bottle, fruit: M.fruit, warm: M.warm }, CASA_CEILING);

    // ---- Lights in the ceilings: cove strips that glow at night, seen through the glass ---------------------------
    const G = CASA_GROUND;
    const U = CASA_UPPER;
    for (const [x0, x1] of [[-61, -51], [-49, -39], [-30.4, -25.8]] as const) {
      slabBox(M.cove, x0, x1, G.north + 1.2, G.north + 1.45, CASA_CEILING - 0.03, CASA_CEILING - 0.01);
      slabBox(M.cove, x0, x1, G.south - 1.45, G.south - 1.2, CASA_CEILING - 0.03, CASA_CEILING - 0.01);
    }
    slabBox(M.cove, U.west + 1, U.east - 1, U.north + 1.4, U.north + 1.6, CASA_UPPER_CEILING - 0.03, CASA_UPPER_CEILING - 0.01);
    slabBox(M.cove, U.west + 1, U.east - 1, U.south - 1.6, U.south - 1.4, CASA_UPPER_CEILING - 0.03, CASA_UPPER_CEILING - 0.01);
    slabBox(M.cove, U.west + 1.2, U.west + 1.4, -398, -386, CASA_UPPER_CEILING - 0.03, CASA_UPPER_CEILING - 0.01);
    slabBox(M.cove, U.east - 1.4, U.east - 1.2, -398, -386, CASA_UPPER_CEILING - 0.03, CASA_UPPER_CEILING - 0.01);
    // Downlights in the teak soffits over the court and the pool.
    for (let x = U.west + 1.5; x < U.east - 1; x += 3) {
      for (let z = U.north + 1.5; z < G.north - 0.5; z += 2.5) b.cyl(M.lamp, 0.09, 0.09, 0.02, x, CASA_CEILING - 0.06, z, 10);
      for (let z = G.south + 1.5; z < U.south - 0.5; z += 2.5) b.cyl(M.lamp, 0.09, 0.09, 0.02, x, CASA_CEILING - 0.06, z, 10);
    }
    // The upper level's roof plate: a dark shadow gap under its edge, so it floats.
    slabBox(M.frame, U.west - 0.05, U.east + 0.05, U.north - 0.05, U.south + 0.05, CASA_UPPER_CEILING - 0.02, CASA_UPPER_CEILING + 0.08);
    // A planted sedum roof on the plate, inside a travertine margin, with two framed skylights over the suite and lounge:
    // what the house shows the towers and the drone camera instead of a bare white lid.
    const R = CASA_ROOF;
    slabBox(M.paving, U.west - 0.4, U.east + 0.4, U.north - 0.4, U.south + 0.4, R, R + 0.03);
    slabBox(M.hedge, U.west + 0.6, U.east - 0.6, U.north + 0.6, U.south - 0.6, R + 0.03, R + 0.12);
    for (const [z0, z1] of [[-416, -404], [-396, -388]] as const) {
      slabBox(M.frame, -33.6, -30.4, z0, z1, R + 0.03, R + 0.2);
      slabBox(glass, -33.45, -30.55, z0 + 0.15, z1 - 0.15, R + 0.2, R + 0.22);
    }
    // The ground floor's roof terrace: a teak deck right out to the planters (the furnishing is decor, below).
    const UF = CASA_UPPER_FLOOR;
    slabBox(M.teak, G.west + 0.7, U.west - 0.3, G.north + 0.7, G.south - 0.7, UF + 0.02, UF + 0.05);
    this.decorate(b, M, glass);

    // ---- The grounds -----------------------------------------------------------------------------------------------
    const L = CASA_LOT;
    const C = CASA_COURT;
    const T = CASA_TERRACE;
    const P = CASA_POOL;
    const LAWN = 0.012;
    const PAVE = 0.022;
    // Lawns round the house, inside the promenade along the seawalls (4 m) and the walls on the street sides.
    const lawns: [number, number, number, number][] = [
      [L.west + 4, L.north + 0.5, CASA_GATE.x - 3, U.north - 0.5],
      [L.west + 4, U.north - 0.5, G.west, T.north],
      [L.west + 4, T.north, T.west, -404.2],
      [L.west + 4, -400.3, T.west, L.south - 4],
      [T.west, T.south, -30, L.south - 4],
      [T.east, -404, L.east - 0.5, L.south - 4],
      [-34, L.south - 4, L.east - 0.5, -370.3],
    ];
    for (const [w, n, e, s] of lawns) if (e - w > 0.5 && s - n > 0.5) slabBox(M.lawn, w, e, n, s, LAWN - 0.01, LAWN);
    // The drive from the gate and the motor court, in large travertine pavers.
    slabBox(M.paving, CASA_GATE.x - CASA_GATE.half, CASA_GATE.x + CASA_GATE.half, L.north + 0.5, U.north - 0.5, PAVE - 0.01, PAVE);
    slabBox(M.paving, G.east, L.east - 0.5, U.north - 0.5, -404, PAVE - 0.01, PAVE);
    slabBox(M.paving, U.west, G.east, U.north - 0.5, G.north, PAVE - 0.01, PAVE);
    // The public pavement along the lot (the middle street's south side, avenue 0's west side) in the same travertine as
    // the drive, so the sidewalk reads as part of the estate. Between the street paving (0.01) and the asphalt (0.02),
    // so it adds no draw call (the paving batch) and no kerb or corner fill is covered.
    const WALK_TOP = 0.0155;
    const roadEdge = ROAD_WIDTH / 2;
    slabBox(M.paving, LANTERN_AVENUES_X[0]! - roadEdge, -roadEdge, L.north - SIDEWALK, L.north, WALK_TOP - 0.01, WALK_TOP);
    slabBox(M.paving, L.east, -roadEdge, L.north, L.south, WALK_TOP - 0.01, WALK_TOP);
    // A path from the west doors to the dock.
    slabBox(M.paving, L.west, G.west, -404.2, -400.3, PAVE - 0.01, PAVE);
    // The terrace round the pool (four strips, leaving the pool's opening).
    slabBox(M.paving, T.west, T.east, T.north, P.north - 0.5, PAVE - 0.01, PAVE);
    slabBox(M.paving, T.west, T.east, P.south + 0.35, T.south, PAVE - 0.01, PAVE);
    slabBox(M.paving, T.west, P.west - 0.5, P.north - 0.5, P.south + 0.35, PAVE - 0.01, PAVE);
    slabBox(M.paving, P.east + 0.5, T.east, P.north - 0.5, P.south + 0.35, PAVE - 0.01, PAVE);
    // The pool: glass mosaic walls and the stepped floor, under the water.
    const deepest = Math.min(...casaPoolBands().map((band) => band.top));
    slabBox(M.poolTile, P.west - 0.02, P.west, P.north, P.south, deepest, 0);
    slabBox(M.poolTile, P.east, P.east + 0.02, P.north, P.south, deepest, 0);
    slabBox(M.poolTile, P.west, P.east, P.north - 0.02, P.north, deepest, 0);
    slabBox(M.poolTile, P.west, P.east, P.south, P.south + 0.02, deepest, -0.18);
    for (const band of casaPoolBands()) slabBox(M.poolTile, band.west, band.east, P.north, P.south, band.top - 0.05, band.top);
    // Underwater lights along the north wall.
    for (let x = P.west + 3; x < P.east - 1; x += 5) slabBox(M.lamp, x - 0.15, x + 0.15, P.north + 0.005, P.north + 0.02, -0.55, -0.4);
    // The reflecting basin: a travertine rim, dark still water, and the polished steel ring standing in it.
    const rim = metreCylinder(C.basin, C.basin, 0.55, 48);
    b.add(M.travertine, rim, C.x, 0.275, C.z);
    b.add(basinWater, metreCylinder(C.basin - 0.25, C.basin - 0.25, 0.02, 48), C.x, 0.48, C.z);
    b.add(M.travertine, metreBox(0.9, 0.3, 0.5), C.x, 0.62, C.z);
    const ring = new THREE.TorusGeometry(1.25, 0.11, 20, 72);
    b.add(M.steel, ring, C.x, 2.0, C.z, Math.PI / 4);
    // The fire lounge's cushions on its benches.
    const F = CASA_FIRE;
    slabBox(M.linen, F.x - 3.7, F.x + 3.7, F.z - 4.25, F.z - 3.65, 0.42, 0.52);
    slabBox(M.linen, F.x - 3.75, F.x - 3.15, F.z - 3.6, F.z + 3.35, 0.42, 0.52);
    slabBox(M.linen, F.x + 3.15, F.x + 3.75, F.z - 3.6, F.z + 3.35, 0.42, 0.52);
    // The great room's rug under the lounge, a border and an inset line.
    slabBox(M.rugEdge, -47.2, -40.8, -410.2, -404.8, 0.002, 0.016);
    slabBox(M.rug, -47.05, -40.95, -410.05, -404.95, 0.016, 0.022);
    slabBox(M.rugInset, -46.85, -41.15, -409.85, -405.15, 0.022, 0.026);
    slabBox(M.rug, -46.8, -41.2, -409.8, -405.2, 0.026, 0.03);
    // The fireplace's black steel frame (the firebox recessed behind it, the flames and the TV are added below).
    const WALL = G.north + 0.42;
    for (const [x0, x1, y0, y1] of [
      [-45.8, -42.2, 0.57, 0.63],
      [-45.8, -42.2, 1.17, 1.23],
      [-45.8, -45.74, 0.63, 1.17],
      [-42.26, -42.2, 0.63, 1.17],
    ] as const) slabBox(M.frame, x0, x1, WALL, WALL + 0.14, y0, y1);
    slabBox(M.firebox, -45.74, -42.26, WALL, WALL + 0.02, 0.63, 1.17);
    // The TV: a thin black panel with a narrow bezel, hung on the wall above the fire.
    slabBox(M.frame, -45.2, -42.8, WALL, WALL + 0.035, 1.55, 2.87);
    // The gate: two bronze leaves slid back behind the wall either side, and bronze letters on the east pier.
    for (const s of [-1, 1]) slabBox(M.bronze, CASA_GATE.x + s * (CASA_GATE.half + 0.9) - 1.4, CASA_GATE.x + s * (CASA_GATE.half + 0.9) + 1.4, L.north + 0.55, L.north + 0.62, 0, 2.2);
    // Garden lights: low bronze bollards along the drive, the terrace and the dock path, glowing at night.
    const bollard = (x: number, z: number) => {
      b.add(M.bronze, metreBox(0.14, 0.7, 0.14), x, 0.35, z);
      b.add(M.lamp, metreBox(0.15, 0.08, 0.15), x, 0.62, z);
    };
    for (let z = L.north + 2; z < U.north - 1; z += 3) for (const s of [-1, 1]) bollard(CASA_GATE.x + s * (CASA_GATE.half + 0.4), z);
    for (let x = L.west + 5; x < G.west - 0.5; x += 3) for (const z of [-404.6, -399.9]) bollard(x, z);
    for (let x = T.west + 1; x < T.east; x += 4) bollard(x, T.south - 0.4);
    // The street walls and their coping are breakable (shared CASA_WALLS), drawn by breakable-walls-view.ts. The hedges
    // behind them are breakable too, but drawn here as boxwood, a piece per panel so a breach can take one out.
    for (const run of house.walls) if (run.surface === 'hedge') this.plantHedgeRun(foliage, b, M.soil, run, rand);

    foliage.build();
    const casters: CasterPart[] = [];
    const casterRuns: { runs: KeyedRuns | undefined; indices: number }[] = [];
    const built = b.build(this.group);
    this.geometries.push(...built);
    // Only the merged meshes cast through the proxy: their positions are in the world already. The fire table's quads,
    // added before them and placed by their own transform, went in untransformed and put four quads at the world origin
    // (the mainland spawn): the proxy's bounds reached from there to the house, so its 35k triangles drew into the sun's
    // shadow map from anywhere between, Palazzo Mare's south street among them (#1125).
    const merged = new Set<THREE.BufferGeometry>(built);
    if (building) for (const g of built) {
      const runs = b.runs.get(g);
      if (runs) this.keyed.push(new KeyedIndex(g, runs));
    }
    for (const child of this.group.children) {
      const mesh = child as THREE.Mesh;
      const mat = mesh.material as THREE.Material;
      const g = mesh.geometry;
      const thin = mat === glass || mat === water || mat === M.lawn || mat === M.paving || mat === M.cove || mat === M.lamp || mat === M.rug || mat === M.rugEdge || mat === M.rugInset || mat === M.warm || mat === M.fruit || mat === M.bottle || mat === M.brass || this.flat.has(mat);
      // The glass's name lets glass-view find its panes and take out the ones that are shot.
      mesh.name = mat === glass ? 'casa-luma:glass' : 'casa-luma';
      mesh.receiveShadow = mat !== glass && mat !== water;
      mesh.castShadow = false;
      if (mat === glass || mat === water) mesh.renderOrder = 1;
      if (!thin && merged.has(g)) {
        casters.push({ position: g.getAttribute('position').array as Float32Array, index: g.index ? (g.index.array as Uint32Array) : [...Array(g.getAttribute('position').count).keys()] });
        casterRuns.push({ runs: b.runs.get(g), indices: g.index ? g.index.count : g.getAttribute('position').count });
      }
    }
    this.group.add(foliage.group);
    if (this.farPanels.size) {
      const far = (this.farHedges = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), M.farHedge, this.farPanels.size));
      far.name = 'casa-luma-hedges-far';
      far.receiveShadow = true;
      [...this.farPanels.values()].forEach((m4, i) => far.setMatrixAt(i, m4));
      this.group.add(far);
    }
    // Far until the first update says otherwise.
    foliage.group.visible = false;
    this.addFire(WALL);
    if (kit) {
      const proxy = shadowProxy(casters, kit.shadowCasterMaterial);
      this.geometries.push(proxy.geometry);
      this.group.add(proxy);
      if (building) this.keyed.push(new KeyedIndex(proxy.geometry, concatRuns(casterRuns)));
    } else {
      for (const c of this.group.children) (c as THREE.Mesh).castShadow = true;
    }
  }

  /** The merged meshes (and the shadow proxy) whose triangles go with the house's chunks, when it is destructible. */
  private readonly keyed: KeyedIndex[] = [];

  /** The share of the house's own meshes still drawn (1 whole; debug and e2e). */
  get drawn(): number {
    return drawnShare(this.keyed);
  }
  private readonly destruction: Destruction | null;
  private readonly alive = (id: number): boolean => this.destruction?.isAlive(id) ?? true;

  /** The house's chunks changed: hide the fallen ones' triangles and the furnishings that went with them. */
  refresh(): void {
    if (!this.destruction) return;
    for (const k of this.keyed) k.write(this.alive);
    for (const inst of this.instances) hideFallenInstances(inst, this.alive);
  }

  /** Rugs and other flat things: no shadows cast. */
  private readonly flat = new Set<THREE.Material>();
  private readonly colours = new Map<number, THREE.Material>();

  private colour(hex: number, flat: boolean): THREE.Material {
    const key = hex * 2 + (flat ? 1 : 0);
    let mat = this.colours.get(key);
    if (!mat) {
      mat = this.mats.plain(hex, { roughness: flat ? 0.98 : 0.8 });
      this.colours.set(key, mat);
      if (flat) this.flat.add(mat);
    }
    return mat;
  }

  /**
   * The furnishing the parts and models don't cover (shared/estates/casa-luma-upstairs.ts): rugs, cushions, art,
   * mirrors, lamps and lanterns, books and bottles, the string lights and the parasol. All merged per material.
   */
  private decorate(
    b: MergeBuilder,
    M: Record<string, THREE.Material>,
    glass: THREE.Material,
  ): void {
    const decor = this.house.decor;
    if (!decor) return;
    const night = this.night;
    const m = this.mats;
    const shade = m.plain(0xf1e6cf, { roughness: 0.85 });
    shade.emissiveNode = color(0xffd9a0).mul(night).mul(2.4);
    const bulb = m.plain(0xfff1d6, { roughness: 0.4 });
    bulb.emissiveNode = color(0xffd9a0).mul(night).mul(4);
    const mirror = m.plain(0x8fa4ad, { metalness: 1, roughness: 0.04 });
    for (const x of decor.boxes) b.box(this.colour(x.color, x.h < 0.02), x.w, x.h, x.d, x.x, x.y + x.h / 2, x.z, x.yaw ?? 0);
    for (const x of decor.mirrors) b.box(mirror, x.w, x.h, x.d, x.x, x.y + x.h / 2, x.z);
    for (const l of decor.lamps) {
      if (l.stem > 0) {
        b.cyl(M.bronze!, 0.018, 0.018, l.stem, l.x, l.y, l.z, 8);
        b.cyl(M.bronze!, 0.14, 0.14, 0.02, l.x, l.y, l.z, 14);
        // A drum shade: wider at its foot.
        b.add(shade, metreCylinder(l.radius * 0.8, l.radius, l.height, 16), l.x, l.y + l.stem + l.height / 2, l.z);
      } else {
        // A lantern: a bronze foot and cap round a glowing glass.
        b.cyl(M.bronze!, l.radius + 0.02, l.radius + 0.02, 0.03, l.x, l.y, l.z, 10);
        b.add(shade, metreCylinder(l.radius, l.radius, l.height - 0.06, 12), l.x, l.y + 0.03 + (l.height - 0.06) / 2, l.z);
        b.cyl(M.bronze!, l.radius * 0.3, l.radius + 0.025, 0.03, l.x, l.y + l.height - 0.03, l.z, 10);
      }
    }
    // Books and bottles: a run of narrow blocks along the longer side, heights and colours varied.
    decor.books.forEach((r, ri) => {
      const alongX = r.x1 - r.x0 > r.z1 - r.z0;
      const len = alongX ? r.x1 - r.x0 : r.z1 - r.z0;
      const depth = alongX ? r.z1 - r.z0 : r.x1 - r.x0;
      const bottles = depth < 0.2;
      let at = 0;
      for (let i = 0; at < len - 0.1; i++) {
        const n = Math.sin((ri + 1) * 91.7 + i * 12.9898) * 43758.5453;
        const k = n - Math.floor(n);
        const w = bottles ? 0.1 : 0.03 + k * 0.045;
        const h = bottles ? r.h * (0.7 + k * 0.3) : r.h * (0.72 + k * 0.28);
        const gap = !bottles && k > 0.93 ? 0.2 : 0;
        const c = (alongX ? r.x0 : r.z0) + at + w / 2;
        if (bottles) b.cyl(this.colour(BOTTLES[i % BOTTLES.length]!, false), 0.032, 0.032, h, c, r.y, (r.z0 + r.z1) / 2, 8);
        else {
          const mat = this.colour(SPINES[Math.floor(k * 97) % SPINES.length]!, false);
          if (alongX) b.slab(mat, w, r.y, r.y + h, depth, c, (r.z0 + r.z1) / 2);
          else b.slab(mat, depth, r.y, r.y + h, w, (r.x0 + r.x1) / 2, c);
        }
        at += w + (bottles ? 0.04 : 0.002) + gap;
      }
    });
    // String lights under the pergola's slats.
    const D = CASA_UPPER_FLOOR + 0.05;
    for (const z of [-404.1, -402.65, -401.2]) {
      for (let x = -46.7; x < -38.5; x += 0.5) {
        const sag = 0.12 * Math.sin(((x + 46.7) / 8.2) * Math.PI * 4);
        b.box(bulb, 0.045, 0.045, 0.045, x, D + 2.28 - Math.abs(sag), z - 0.0);
        b.box(M.frame!, 0.52, 0.008, 0.008, x + 0.25, D + 2.36 - Math.abs(sag) * 0.8, z);
      }
    }
    // The parasol over the daybeds: a bronze pole, a linen canopy with a darker band.
    b.cyl(M.bronze!, 0.03, 0.03, 2.3, -59.45, D + 0.4, -406.7, 8);
    b.add(M.linen!, metreCylinder(0.05, 2.6, 0.62, 28), -59.45, D + 2.3 + 0.31, -406.7);
    b.add(this.colour(0xb8a37a, false), metreCylinder(2.62, 2.62, 0.05, 28), -59.45, D + 2.3 + 0.03, -406.7);
    this.addFireTable(D);
    void glass;
  }

  /**
   * A boundary hedge (a breakable run: shared CASA_WALLS) as hand-clipped boxwood: a lump per panel at slightly different
   * heights, each a foliage piece that goes when its panel is smashed, with boxwood balls riding the crown here and there,
   * and balls and roses at its foot on the garden side, in a strip of dark soil.
   */
  private plantHedgeRun(foliage: FoliageView, b: MergeBuilder, soil: THREE.Material, run: WallRun, rand: () => number): void {
    const panels = wallPanels([run]);
    panels.forEach((p, i) => {
      foliage.beginPiece();
      const top = run.height + (rand() - 0.4) * 0.3;
      // A little past the panel's ends, so neighbouring lumps knit into one hedge.
      const grow = 0.2;
      const [hx, hz] = run.alongX ? [p.hx + grow, p.hz] : [p.hx, p.hz + grow];
      foliage.hedge(p.x, p.z, hx, hz, 0, top);
      if (rand() < 0.4) {
        const r = 0.34 + rand() * 0.14;
        const off = (rand() - 0.5) * (p.to - p.from) * 0.5;
        if (run.alongX) foliage.ball(p.x + off, top + r * 0.55, p.z, r * 1.1, r * 0.8, r);
        else foliage.ball(p.x, top + r * 0.55, p.z + off, r, r * 0.8, r * 1.1);
      }
      this.hedgePieces.set(hedgeKey(run, i), foliage.endPiece());
      this.farPanels.set(hedgeKey(run, i), new THREE.Matrix4().compose(new THREE.Vector3(p.x, top / 2, p.z), new THREE.Quaternion(), new THREE.Vector3(hx * 2, top, hz * 2)));
    });
    // The garden side is toward the lot's middle: south of the north hedges, west of the east ones.
    const side = 1;
    const half = run.thick / 2;
    const len = run.to - run.from;
    const mid = (run.from + run.to) / 2;
    const [x, z] = run.alongX ? [mid, run.line] : [run.line, mid];
    const sx = run.alongX ? 0 : -side, sz = run.alongX ? side : 0;
    const bed = 0.9;
    if (run.alongX) b.slab(soil, len, 0, 0.05, bed, x, z + half + bed / 2);
    else b.slab(soil, bed, 0, 0.05, len, x - half - bed / 2, z);
    for (let u = -len / 2 + 0.5; u < len / 2 - 0.3; u += 0.8 + rand() * 0.9) {
      const dist = 0.25 + rand() * 0.45;
      const px = run.alongX ? x + u : x + sx * (half + dist);
      const pz = run.alongX ? z + sz * (half + dist) : z + u;
      if (rand() < 0.55) foliage.rose(px, 0.04, pz, 0.7 + rand() * 0.5);
      else {
        const r = 0.28 + rand() * 0.22;
        foliage.ball(px, r * 0.7, pz, r * 1.2, r * 0.8, r * 1.2);
      }
    }
  }

  /** Whether this view draws a breakable run itself (the boxwood hedges) rather than breakable-walls-view.ts. */
  drawsWall(run: WallRun): boolean {
    return run.surface === 'hedge' && this.hedgePieces.has(hedgeKey(run, 0));
  }

  /** A hedge panel (the `index`th of its run) smashed or grown back: its boxwood goes or comes back. */
  setWallStanding(run: WallRun, index: number, standing: boolean): void {
    const piece = this.hedgePieces.get(hedgeKey(run, index));
    if (piece) this.foliage.setHidden(piece, !standing);
    const key = hedgeKey(run, index);
    const far = this.farHedges;
    if (far && this.farPanels.has(key)) {
      far.setMatrixAt([...this.farPanels.keys()].indexOf(key), standing ? this.farPanels.get(key)! : new THREE.Matrix4().makeScale(0, 0, 0));
      far.instanceMatrix.needsUpdate = true;
    }
  }

  /**
   * The terrace fire table: a bed of black fire glass with glowing cracks, and low gas flames that flicker, in the steel
   * trough sunk in the travertine. Crossed quads with an unlit shader, a soft additive glow above the stone: no light, no shadow.
   */
  private addFireTable(D: number): void {
    const cx = -52.5;
    const cz = -406;
    const top = D + 0.6;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, y: number, yaw = 0, order = 0) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(cx, y, cz);
      mesh.rotation.y = yaw;
      mesh.name = 'casa-luma';
      mesh.renderOrder = order;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.geometries.push(geo);
      this.extra.push(mat);
    };
    // The bed: black glass chips, a hot orange seen in the gaps under the flame, brighter at night.
    const bu = uv();
    const cells = bu.mul(vec3(61, 27, 0).xy);
    const glint = sin(cells.x.mul(2.7).add(cells.y.mul(1.9))).mul(sin(cells.x.mul(1.3).sub(cells.y.mul(3.1)))).mul(sin(cells.x.mul(0.7).add(cells.y.mul(2.3)))).abs();
    const heat = float(0.55).add(sin(time.mul(2.3).add(bu.x.mul(14))).mul(0.25));
    const bed = new THREE.MeshBasicNodeMaterial();
    bed.colorNode = vec3(0.018, 0.016, 0.016).add(vec3(1.0, 0.32, 0.05).mul(float(1).sub(glint).pow(14).mul(heat).mul(0.8)));
    const bedGeo = new THREE.PlaneGeometry(1.4, 0.5);
    bedGeo.rotateX(-Math.PI / 2);
    add(bedGeo, bed, top + 0.004);
    // Flames: a row of tongues (wide, narrow, wide), a blue base to an orange tip, on three crossed quads.
    const u = uv();
    const x = u.x.mul(2.4);
    const peak = (f: number, speed: number, phase: number, amp: number) => float(1).sub(sin(x.mul(f).add(time.mul(speed)).add(phase)).abs()).mul(amp);
    const height = float(0.32).add(peak(6, 2.6, 0, 0.3)).add(peak(11, -3.7, 1.3, 0.16)).add(peak(19, 5.1, 2.1, 0.07));
    const edge = float(1).sub(u.x.sub(0.5).abs().mul(2).pow(3));
    const h = height.mul(edge);
    const body = float(1).sub(smoothstep(h.mul(0.5), h, u.y));
    const core = float(1).sub(smoothstep(0.0, h.mul(0.75), u.y));
    const blue = float(1).sub(smoothstep(0.0, 0.12, u.y));
    const flameCol = mix(vec3(1.0, 0.28, 0.03), vec3(1.0, 0.78, 0.3), core).add(vec3(0.1, 0.25, 0.9).mul(blue.mul(0.5)));
    const flames = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    flames.colorNode = flameCol.mul(body);
    flames.opacityNode = body;
    const fg = new THREE.PlaneGeometry(1.3, 0.45);
    fg.translate(0, 0.225, 0);
    add(fg, flames, top + 0.01, 0, 2);
    add(fg, flames, top + 0.01, Math.PI / 2 - 0.0, 2);
    // A soft warm glow lifting off the stone round the burner.
    const gl = uv();
    const rad = float(1).sub(gl.sub(0.5).length().mul(2).min(1)).pow(2);
    const glow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    glow.colorNode = vec3(1.0, 0.45, 0.12).mul(rad.mul(float(0.12).add(this.night.mul(0.1)).add(sin(time.mul(3.3)).mul(0.015))));
    const glowGeo = new THREE.PlaneGeometry(2.2, 2.2);
    glowGeo.rotateX(-Math.PI / 2);
    add(glowGeo, glow, D + 0.552, 0, 3);
  }

  /** Animated flames behind a glass front, a faint warm glow on the wall and hearth, and the TV's screen. All cheap unlit shaders: no light, no shadow. */
  private addFire(wall: number): void {
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, order = 0) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.name = 'casa-luma';
      mesh.renderOrder = order;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      this.group.add(mesh);
      this.geometries.push(geo);
      this.extra.push(mat);
    };
    // Flames: tongues of varying height, orange at the tips to a white-yellow core, over a bed of embers.
    const u = uv();
    const x = u.x.mul(3.4);
    const peak = (f: number, speed: number, phase: number, amp: number) => float(1).sub(sin(x.mul(f).add(time.mul(speed)).add(phase)).abs()).mul(amp);
    const height = float(0.3).add(peak(7, 2.1, 0, 0.26)).add(peak(13, -3.3, 1.3, 0.12)).add(peak(23, 4.7, 2.1, 0.06));
    const fy = u.y;
    const body = float(1).sub(smoothstep(height.mul(0.55), height, fy));
    const core = float(1).sub(smoothstep(0.0, height.mul(0.7), fy));
    const flame = mix(vec3(0.85, 0.12, 0.01), vec3(1.0, 0.55, 0.08), core).add(vec3(0.5, 0.35, 0.1).mul(core.pow(3)));
    const embers = float(1).sub(smoothstep(0.0, 0.1, fy)).mul(float(0.6).add(sin(x.mul(23).add(time.mul(1.7))).mul(0.4)));
    const back = vec3(0.025, 0.012, 0.008).add(vec3(1.0, 0.25, 0.04).mul(embers.mul(0.9)));
    const flames = new THREE.MeshBasicNodeMaterial();
    flames.colorNode = mix(back, flame, body);
    add(new THREE.PlaneGeometry(3.4, 0.54), flames, -44, 0.9, wall + 0.03);
    // The glass front: faintly dark and reflective, with a thin polished edge.
    const glass = new THREE.MeshStandardNodeMaterial({ color: 0x050403, roughness: 0.02, metalness: 0.6, transparent: true, opacity: 0.18, depthWrite: false });
    add(new THREE.PlaneGeometry(3.48, 0.54), glass, -44, 0.9, wall + 0.12, 2);
    // The warm glow on the wall above the fire and on the hearth's top: additive, soft, flickering a little.
    const gl = uv();
    const fall = float(1).sub(gl.y).pow(2.2).mul(float(1).sub(gl.x.sub(0.5).abs().mul(1.6).min(1)));
    const wallGlow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    wallGlow.colorNode = vec3(1.0, 0.42, 0.1).mul(fall.mul(float(0.2).add(sin(time.mul(3.1)).mul(0.03))));
    add(new THREE.PlaneGeometry(4.6, 0.42), wallGlow, -44, 1.43, wall + 0.012, 3);
    const hearthGlow = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
    hearthGlow.colorNode = vec3(1.0, 0.45, 0.12).mul(float(1).sub(gl.y).pow(1.5).mul(float(1).sub(gl.x.sub(0.5).abs().mul(1.9).min(1))).mul(0.16));
    const hg = new THREE.PlaneGeometry(4.4, 0.55);
    hg.rotateX(-Math.PI / 2);
    add(hg, hearthGlow, -44, 0.455, wall + 0.3, 3);
    // The TV: switched off. Unlit near-black glass with a faint diagonal sheen, so it stays black in any light and costs no shading.
    const sheen = float(1).sub(u.x.add(u.y.mul(0.6)).sub(0.55).abs().mul(5).min(1)).pow(2).mul(0.025);
    const screen = new THREE.MeshBasicNodeMaterial();
    screen.colorNode = vec3(0.008, 0.008, 0.011).add(vec3(0.6, 0.65, 0.8).mul(sheen));
    add(new THREE.PlaneGeometry(2.3, 1.29), screen, -44, 2.21, wall + 0.045);
  }

  /** Vertical bronze fins over a bronze wall run, 0.6 m apart, standing out from its face. */
  private fins(b: MergeBuilder, mat: THREE.Material, p: HousePart, pieces: readonly { box: Box; owner: number }[]): void {
    const f = p.face!;
    const along = f.alongX ? p.w : p.d;
    const n = Math.floor(along / 0.6);
    const out = (f.alongX ? p.d : p.w) / 2 + 0.07;
    const main = b.key;
    for (let i = 1; i < n; i++) {
      const u = -along / 2 + (i * along) / n;
      const [x, z] = f.alongX ? [p.x + u, p.z + f.side * out] : [p.x + f.side * out, p.z + u];
      const [w, d] = f.alongX ? [0.05, 0.14] : [0.14, 0.05];
      if (this.destruction) b.key = pieceKeyAt(pieces, f.alongX ? x : p.x, f.alongX ? p.z : z, b.key);
      b.slab(mat, w, p.bottom + 0.05, p.top - 0.05, d, x, z);
    }
    b.key = main;
  }

  /** Slim frames round a glass run: posts every 1.5 m or so, and a head and sill rail, each keyed to the panel it frames. */
  private mullions(b: MergeBuilder, mat: THREE.Material, p: HousePart, pieces: readonly { box: Box; owner: number }[]): void {
    const f = p.face!;
    const along = f.alongX ? p.w : p.d;
    if (along < 0.5 || p.top - p.bottom < 0.4) return;
    const main = b.key;
    // Balustrades get rails only; walls of glass get posts too.
    const n = p.top - p.bottom < 1.5 ? 0 : Math.max(1, Math.round(along / 1.6));
    const posts = (u: number) => {
      const [x, z] = f.alongX ? [p.x + u, p.z] : [p.x, p.z + u];
      const [w, d] = f.alongX ? [0.05, 0.1] : [0.1, 0.05];
      if (this.destruction) b.key = pieceKeyAt(pieces, x, z, b.key);
      b.slab(mat, w, p.bottom, p.top, d, x, z);
    };
    for (let i = 0; i <= n && n > 0; i++) posts(-along / 2 + (i * along) / n);
    // Rails: one length per chunk panel along the run.
    const lo = f.alongX ? p.x - p.w / 2 : p.z - p.d / 2;
    const hi = lo + along;
    const spans = this.destruction ? pieceSpans(pieces, f.alongX, lo, hi, main) : [{ a: lo, b: hi, owner: main }];
    for (const y of [p.bottom, p.top - 0.05]) {
      for (const sp of spans) {
        b.key = sp.owner;
        const len = sp.b - sp.a;
        const mid = (sp.a + sp.b) / 2;
        if (f.alongX) b.slab(mat, len, y, y + 0.05, 0.1, mid, p.z);
        else b.slab(mat, 0.1, y, y + 0.05, len, p.x, mid);
      }
    }
    b.key = main;
  }

  /** A breakable wall's material by surface (shared CASA_WALLS): the same travertine and hedge as the rest of the grounds. */
  wallMaterial(surface: string): THREE.Material | undefined {
    return this.wallMats[surface];
  }

  /** Each frame: starts the texture downloads once the camera comes near, and swaps the hedges' detail by distance. */
  update(camera: { x: number; z: number }): void {
    const d = distanceToBounds(this.house.bounds, camera.x, camera.z);
    if (d < WAKE) this.mats.wake();
    if (d < DRESS) this.dress();
    const near = hedgesInDetail(this.opts.tier, d);
    this.foliage.group.visible = near;
    if (this.farHedges) this.farHedges.visible = !near;
  }

  /** Instances the furnishings' models (those flagged `view`): one draw per primitive however many copies. */
  private dress(): void {
    if (this.dressed || !this.assets) return;
    this.dressed = true;
    const low = this.opts.tier === 'low';
    const groups = new Map<string, { id: string; h: number; at: { x: number; y: number; z: number; yaw: number }[]; owners: number[] }>();
    const building = this.destruction?.buildings.find((x) => x.house === 'casa');
    const owners = building ? houseFurnitureOwners(this.house, this.destruction!.chunks.slice(building.first, building.first + building.count)) : [];
    let thinning = 0;
    for (const [i, f] of this.house.furniture.entries()) {
      if (!f.view) continue;
      // Low keeps every other shrub in the planters.
      if (low && f.kind === 'park/ixora' && thinning++ % 2) continue;
      const key = `${f.kind}|${f.h}`;
      const g = groups.get(key) ?? { id: `props/${f.kind}`, h: f.h, at: [], owners: [] };
      g.at.push({ x: f.x, y: f.y, z: f.z, yaw: f.yaw });
      g.owners.push(owners[i] ?? -1);
      groups.set(key, g);
    }
    for (const g of groups.values()) {
      void instanceModel(this.assets, g.id, g.at, { height: g.h }, low ? 1 : 0)
        .then((inst) => {
          if (!inst) return;
          if (this.disposed) {
            disposeInstances(inst);
            return;
          }
          inst.traverse((o) => {
            o.castShadow = this.opts.tier === 'high';
            o.receiveShadow = true;
            if ((o as THREE.InstancedMesh).isInstancedMesh) o.userData.owners = g.owners;
          });
          this.group.add(inst);
          this.instances.push(inst);
          if (this.destruction) hideFallenInstances(inst, this.alive);
        })
        .catch((e: unknown) => console.warn(`${g.id} failed to load`, e));
    }
  }

  /** 0 by day, 1 at night. */
  setNight(night: number): void {
    this.night.value = night;
    this.onyx.emissiveIntensity = 0.35 + night * 1.4;
  }

  dispose(): void {
    this.disposed = true;
    for (const inst of this.instances) {
      inst.removeFromParent();
      disposeInstances(inst);
    }
    this.foliage.dispose();
    if (this.farHedges) {
      this.farHedges.geometry.dispose();
      this.farHedges.dispose();
    }
    for (const g of this.geometries) g.dispose();
    for (const m of this.extra) m.dispose();
    this.mats.dispose();
    this.group.removeFromParent();
  }
}
