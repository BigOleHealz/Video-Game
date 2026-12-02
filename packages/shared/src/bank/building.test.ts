import { describe, expect, it } from 'vitest';
import { BANK_LAYOUT, bankStatics } from './building';
import { bankChunks, VAULT_BLOCK } from './chunks';
import { BACK_WALL_Z, VAULT_BORE, VAULT_DOOR } from './geometry';

const covers = (p: { x: number; z: number; w: number; d: number; bottom: number; top: number }, x: number, y: number, z: number) =>
  Math.abs(x - p.x) < p.w / 2 && Math.abs(z - p.z) < p.d / 2 && y > p.bottom && y < p.top;

describe('bank vault doorway', () => {
  it('leaves the whole round bore open in the drawn wall, so the open door shows the vault behind it', () => {
    // The bore's centre and points just inside its rim: no drawn shell part (anything but the `metal` colliders) may sit there.
    const r = VAULT_BORE.radius - 0.05;
    const points = [0, 0.5, 1, 1.5, 2, 2.5, 3].map((a) => [VAULT_DOOR.x + Math.cos(a) * r, VAULT_DOOR.y + Math.sin(a) * r] as const);
    for (const [x, y] of [[VAULT_DOOR.x, VAULT_DOOR.y] as const, ...points]) {
      const drawn = BANK_LAYOUT.parts.filter((p) => p.surface !== 'metal' && covers(p, x, y, BACK_WALL_Z));
      expect(drawn, `wall drawn over the bore at (${x.toFixed(2)}, ${y.toFixed(2)})`).toEqual([]);
    }
  });

  it('keeps the walkable doorway exactly the VAULT_DOOR rectangle, and closes the rest of the bore square', () => {
    const solid = (x: number, y: number) => bankStatics().some((b) => Math.abs(x - b.x) < b.hx && Math.abs(y - b.y) < b.hy && Math.abs(BACK_WALL_Z - b.z) < b.hz);
    expect(solid(VAULT_DOOR.x, 1)).toBe(false);
    expect(solid(VAULT_DOOR.x + VAULT_DOOR.halfWidth - 0.05, 1.9)).toBe(false);
    expect(solid(VAULT_DOOR.x + VAULT_DOOR.halfWidth + 0.05, 1)).toBe(true);
    expect(solid(VAULT_DOOR.x - VAULT_DOOR.halfWidth - 0.05, 1)).toBe(true);
    expect(solid(VAULT_DOOR.x, VAULT_DOOR.height + 0.05)).toBe(true);
    expect(solid(VAULT_DOOR.x + VAULT_BORE.half - 0.05, VAULT_BORE.top - 0.05)).toBe(true);
  });
});

describe('the bank as a destructible building', () => {
  it('chunks everything but the vault: its walls, collar, deposit walls, carts and the slab over it never fall', () => {
    const { chunks, statics } = bankChunks(0);
    expect(chunks.length).toBeGreaterThan(150);
    const inVaultBlock = (c: { x: number; y: number; z: number }) => c.x < VAULT_BLOCK.x1 && c.z < VAULT_BLOCK.z1 && c.y < VAULT_BLOCK.y1;
    expect(chunks.filter(inVaultBlock)).toEqual([]);
    // The vault's own walls, the outer walls round it, and what's in it are colliders that stay.
    for (const s of statics) expect(inVaultBlock(s)).toBe(true);
    expect(statics.length).toBeGreaterThan(10);
    // The upper storey is hollow: nothing solid stands in the middle of it.
    expect(bankStatics().some((b) => Math.abs(b.x + 18.5) < b.hx && Math.abs(b.z + 177.5) < b.hz && Math.abs(b.y - 9) < b.hy)).toBe(false);
    expect(bankChunks(0).chunks.map((c) => [c.x, c.y, c.z])).toEqual(chunks.map((c) => [c.x, c.y, c.z]));
  });
});
