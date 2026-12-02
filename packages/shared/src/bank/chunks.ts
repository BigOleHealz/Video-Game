import type { StaticBox } from '../casino/geometry';
import type { Chunk, ChunkFixture, ChunkKind } from '../destruction';
import { ceilingOwner, cutPiece, dressOwner, dressPieces, partBox, type Box } from '../estates/house-chunks';
import { furnitureExtent } from '../estates/houses';
import { BANK_LAYOUT, isUpperVolume } from './building';
import { BACK_WALL_Z, BANK, BANK_BUILDING_ID, BANK_ROOF, GROUND_TOP, VAULT_EAST_X, VAULT_WALL } from './geometry';

/**
 * The bank as a destructible building (owner's rule: the bank comes down, the vault never does). Its parts are already
 * plain boxes (BANK_LAYOUT.parts), cut into chunks the way a mansion's are (cutPiece); everything inside the vault's
 * block (its walls, the outer walls round it, the bore's collar, the deposit-box walls, the carts and the bullion table,
 * the mezzanine over it and the floor slab over that) never falls and stays plain colliders, so the heist works in the
 * rubble of the rest. A part that runs out of the vault's block (the north and west walls) is split where it leaves it.
 *
 * The upper storey is hollow: its walls, windows and roof are chunks, the room inside them empty (it was one closed
 * volume, which a breach would have shown as a solid block).
 *
 * Deterministic: the same chunks in the same order every time (chunk ids are network ids).
 */

/** The vault's block: the vault, its walls, and the outer walls round it, to the floor slab's top. */
export const VAULT_BLOCK: Box = { x0: BANK.west - 0.3, x1: VAULT_EAST_X + VAULT_WALL / 2, y0: -0.1, y1: GROUND_TOP + 0.01, z0: BANK.north - 0.3, z1: BACK_WALL_Z + VAULT_WALL / 2 };

export interface BankChunking {
  chunks: Chunk[];
  /** By index into BANK_LAYOUT.parts: the chunks each solid part was cut into (empty for a part that never falls). */
  parts: number[][];
  /** What never falls: the vault's block. */
  statics: StaticBox[];
}

const inBlock = (b: StaticBox): boolean =>
  b.x - b.hx >= VAULT_BLOCK.x0 - 0.01 && b.x + b.hx <= VAULT_BLOCK.x1 + 0.01 && b.z - b.hz >= VAULT_BLOCK.z0 - 0.01 && b.z + b.hz <= VAULT_BLOCK.z1 + 0.01 && b.y + b.hy <= VAULT_BLOCK.y1 + 0.01;

/** A box split where it leaves the vault's block along x or z: the part inside it (or null) and the rest. */
function splitAtBlock(b: StaticBox): { inside: StaticBox | null; rest: StaticBox[] } {
  if (inBlock(b)) return { inside: b, rest: [] };
  const [x0, x1, z0, z1] = [b.x - b.hx, b.x + b.hx, b.z - b.hz, b.z + b.hz];
  const lowEnough = b.y + b.hy <= VAULT_BLOCK.y1 + 0.01;
  const box = (a0: number, a1: number, c0: number, c1: number): StaticBox => ({ x: (a0 + a1) / 2, y: b.y, z: (c0 + c1) / 2, hx: (a1 - a0) / 2, hy: b.hy, hz: (c1 - c0) / 2 });
  // Along x: inside the block's z range, crossing its east edge.
  if (lowEnough && z0 >= VAULT_BLOCK.z0 - 0.01 && z1 <= VAULT_BLOCK.z1 + 0.01 && x0 < VAULT_BLOCK.x1 - 0.01 && x1 > VAULT_BLOCK.x1 + 0.01) {
    return { inside: box(x0, VAULT_BLOCK.x1, z0, z1), rest: [box(VAULT_BLOCK.x1, x1, z0, z1)] };
  }
  // Along z: inside its x range, crossing its south edge.
  if (lowEnough && x0 >= VAULT_BLOCK.x0 - 0.01 && x1 <= VAULT_BLOCK.x1 + 0.01 && z0 < VAULT_BLOCK.z1 - 0.01 && z1 > VAULT_BLOCK.z1 + 0.01) {
    return { inside: box(x0, x1, z0, VAULT_BLOCK.z1), rest: [box(x0, x1, VAULT_BLOCK.z1, z1)] };
  }
  // The floor slab over the whole bank: the corner over the vault stays, the rest is two boxes (east of it, south of it).
  if (lowEnough && x0 < VAULT_BLOCK.x1 && x1 > VAULT_BLOCK.x1 && z0 < VAULT_BLOCK.z1 && z1 > VAULT_BLOCK.z1 && x0 >= VAULT_BLOCK.x0 - 0.5 && z0 >= VAULT_BLOCK.z0 - 0.5) {
    return { inside: box(x0, VAULT_BLOCK.x1, z0, VAULT_BLOCK.z1), rest: [box(VAULT_BLOCK.x1, x1, z0, VAULT_BLOCK.z1), box(x0, x1, VAULT_BLOCK.z1, z1)] };
  }
  return { inside: null, rest: [b] };
}

const near = (a: StaticBox, b: StaticBox, gap: number): boolean => Math.abs(a.x - b.x) <= a.hx + b.hx + gap && Math.abs(a.z - b.z) <= a.hz + b.hz + gap;

export function bankChunks(firstId: number): BankChunking {
  const chunks: Chunk[] = [];
  const statics: StaticBox[] = [];
  const add = (kind: ChunkKind, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): number => {
    const id = firstId + chunks.length;
    chunks.push({ id, building: BANK_BUILDING_ID, x: (x0 + x1) / 2, y: (y0 + y1) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 - y0) / 2, hz: (z1 - z0) / 2, kind, storey: y0 >= GROUND_TOP - 0.35 ? 1 : 0 });
    return id;
  };
  const parts = BANK_LAYOUT.parts.map((p, i): number[] => {
    if (!p.solid || isUpperVolume(i)) return [];
    const { inside, rest } = splitAtBlock(partBox(p));
    if (inside) statics.push(inside);
    return rest.flatMap((b) => cutPiece(b, false, add));
  });
  // Standing on the vault's block counts as standing on the ground (the upper walls over it, the slab's edge).
  for (const c of chunks) {
    const foot = c.y - c.hy;
    if (foot > 0.35 && statics.some((s) => Math.abs(s.y + s.hy - foot) < 0.05 && near(c, s, 0.05))) c.footed = true;
  }
  return { chunks, parts, statics };
}

/**
 * The chunk a drawn piece of the bank goes with: the wall, slab or column it is on or against; indoors, failing that,
 * the ceiling over it (the hall's furniture is buried when it comes down); outside on the ground, or in the vault's
 * block, nothing (-1).
 */
export function bankOwner(chunks: readonly Chunk[], box: Box): number {
  const x = (box.x0 + box.x1) / 2;
  const z = (box.z0 + box.z1) / 2;
  if (inVaultBlock(box)) return -1;
  const on = dressOwner(chunks, box);
  if (on >= 0) return on;
  // Up on the roof (the attics' upper steps): what it rests on, however far down.
  if (box.y0 > BANK_ROOF - 0.5) {
    let best = -1;
    let top = -Infinity;
    for (const c of chunks) {
      const t = c.y + c.hy;
      if (t > box.y0 + 0.05 || t <= top || Math.abs(x - c.x) > c.hx + 0.05 || Math.abs(z - c.z) > c.hz + 0.05) continue;
      top = t;
      best = c.id;
    }
    if (best >= 0) return best;
  }
  const inside = x > BANK.west && x < BANK.east && z > BANK.north && z < BANK.south;
  return inside && box.y1 > 0.3 ? ceilingOwner(chunks, x, Math.min(box.y1, GROUND_TOP - 0.4), z, 7) : -1;
}

/** The bank's solid furniture as fixtures, each going with its chunk (bankOwner). */
export function bankFixtures(chunks: readonly Chunk[]): ChunkFixture[] {
  const out: ChunkFixture[] = [];
  for (const f of BANK_LAYOUT.furniture) {
    if (!f.solid) continue;
    const { hx, hz } = furnitureExtent(f);
    const owner = bankOwner(chunks, { x0: f.x - hx, x1: f.x + hx, y0: f.y, y1: f.y + f.h, z0: f.z - hz, z1: f.z + hz });
    out.push({ owner, building: BANK_BUILDING_ID, x: f.x, y: f.y + f.h / 2, z: f.z, hx, hy: f.h / 2, hz });
  }
  return out;
}

/** Whether a drawn box is part of the vault's block (its middle in it, its top no higher than the slab over it). */
function inVaultBlock(box: Box): boolean {
  const x = (box.x0 + box.x1) / 2;
  const z = (box.z0 + box.z1) / 2;
  return x > VAULT_BLOCK.x0 && x < VAULT_BLOCK.x1 && z > VAULT_BLOCK.z0 && z < VAULT_BLOCK.z1 && box.y1 <= VAULT_BLOCK.y1 + 0.05;
}

/** A drawn box of the bank cut where its chunks meet, each piece with its chunk (bankOwner; -1 in the vault's block). */
export function bankPieces(chunks: readonly Chunk[], box: Box): { box: Box; owner: number }[] {
  if (inVaultBlock(box) && box.x1 <= VAULT_BLOCK.x1 + 0.05 && box.z1 <= VAULT_BLOCK.z1 + 0.05) return [{ box, owner: -1 }];
  return dressPieces(chunks, box).map((p) => ({ box: p.box, owner: inVaultBlock(p.box) ? -1 : p.owner >= 0 ? p.owner : bankOwner(chunks, p.box) }));
}
