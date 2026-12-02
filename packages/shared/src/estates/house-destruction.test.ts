import { describe, expect, it } from 'vitest';
import { Destruction, ownDrawn } from '../destruction';
import { CITY_WITH_BASE } from '../world/military';
import { MARE_PIECES } from './palazzo-mare';
import { dressPieces, houseChunks, houseFurnitureOwners } from './house-chunks';
import { housesIn } from './houses';

const fresh = () => new Destruction(CITY_WITH_BASE);
const houseOf = (d: Destruction, id: 'palazzo' | 'casa') => d.buildings.find((b) => b.house === id)!;
const mine = (d: Destruction, id: 'palazzo' | 'casa') => {
  const b = houseOf(d, id);
  return d.chunks.slice(b.first, b.first + b.count);
};
/** A rocket's worth: every standing chunk within 2.6 m of the point (combat's blast radius). */
const blast = (d: Destruction, x: number, y: number, z: number) => d.destroy(d.near(x, y, z, 2.6));

/** Palazzo Mare's ground storey knocked out end to end: the portico (z -456), the loggia (z -476), both ends and the rooms. */
function gutPalazzo(d: Destruction): void {
  for (let x = 18; x <= 45; x += 3) for (const z of [-456, -459, -473, -476]) blast(d, x, 1.5, z);
  for (let z = -472; z <= -460; z += 3) {
    blast(d, 17, 1.5, z);
    blast(d, 45, 1.5, z);
  }
  for (let x = 20; x <= 40; x += 4) for (const z of [-470, -466, -462]) blast(d, x, 1.5, z);
}

describe('mansions are destructible', () => {
  it('both houses are chunked, after every kit building, the same way every time', () => {
    const d = fresh();
    const houses = d.buildings.filter((b) => b.house);
    expect(houses.map((b) => b.house).sort()).toEqual(['casa', 'palazzo']);
    const kit = d.buildings.filter((b) => !ownDrawn(b));
    const lastKit = Math.max(...kit.map((b) => b.first + b.count));
    for (const b of houses) {
      expect(b.first).toBeGreaterThanOrEqual(lastKit);
      expect(b.count).toBeGreaterThan(100);
    }
    const again = fresh();
    expect(again.chunks.map((c) => [c.id, c.x, c.y, c.z])).toEqual(d.chunks.map((c) => [c.id, c.x, c.y, c.z]));
  });

  it('low pieces on the ground (steps, kerbs, coping) never fall, and chunks standing on them count as grounded', () => {
    for (const house of housesIn(CITY_WITH_BASE.buildings)) {
      const { chunks, statics } = houseChunks(house, 0);
      expect(statics.length).toBeGreaterThan(0);
      for (const s of statics) expect(s.y + s.hy).toBeLessThanOrEqual(0.5 + 1e-9);
      for (const c of chunks) if (c.footed) expect(c.y - c.hy).toBeLessThanOrEqual(0.75 + 1e-9);
    }
  });

  it('one blast makes a hole in the facade, not a collapse', () => {
    for (const [id, x, y, z] of [['palazzo', 31, 1.5, -456], ['palazzo', 24, 5.5, -456], ['palazzo', 45, 1.5, -466], ['casa', -44, 1.5, -412.7]] as const) {
      const d = fresh();
      const b = houseOf(d, id);
      const near = d.near(x, y, z, 2.6).length;
      const down = blast(d, x, y, z).length;
      expect(near, `${id} ${x},${z}`).toBeGreaterThan(0);
      // What the blast hit, and a little that hung from it: never a wing, let alone the house.
      expect(down, `${id} ${x},${z}`).toBeLessThan(Math.max(near * 2.5, near + 12));
      expect(down, `${id} ${x},${z}`).toBeLessThan(b.count * 0.08);
    }
  });

  it('a single panel knocked out drops nothing else anywhere on either house', () => {
    const d = fresh();
    for (const id of ['palazzo', 'casa'] as const) {
      const chunks = mine(d, id);
      // A sample through the house: every 7th chunk, each on its own copy of the house (a rebuild in between).
      const b = houseOf(d, id);
      let worst = 0;
      for (let i = 0; i < chunks.length; i += 7) {
        const down = d.destroy([chunks[i]!.id]).length;
        worst = Math.max(worst, down);
        d.restore(b.index);
      }
      // A column under an entablature, a wall under a short lintel: a few pieces at most hang from one.
      expect(worst, id).toBeLessThanOrEqual(12);
    }
  });

  it('knocking out the ground storey brings down the upper floor and the roof over it', () => {
    const d = fresh();
    gutPalazzo(d);
    const chunks = mine(d, 'palazzo');
    const heavy = chunks.filter((c) => 4 * c.hx * c.hz > 30);
    expect(heavy.length).toBeGreaterThan(0);
    expect(heavy.filter((c) => d.isAlive(c.id)).map((c) => c.id)).toEqual([]);
    // Nothing of the main block (x 16-46, z -476 to -456) is left standing above the ground floor.
    const upper = chunks.filter((c) => c.x > 18 && c.x < 44 && c.z > -474 && c.z < -458 && c.y - c.hy > 4.5);
    expect(upper.length).toBeGreaterThan(20);
    expect(upper.filter((c) => d.isAlive(c.id)).length).toBeLessThanOrEqual(upper.length * 0.05);
  });

  it("the main roof's chunks lie under its drawn hip, so the roof can't outlast the house", () => {
    const d = fresh();
    const hip = MARE_PIECES.find((p) => p.mat === 'roof' && p.shape === 'hip' && p.w > 20)!;
    const under = mine(d, 'palazzo').filter((c) => Math.abs(c.x - hip.x) < hip.w / 2 && Math.abs(c.z - hip.z) < hip.d / 2 && c.y - c.hy >= hip.bottom - 0.2 && c.hy > 0.5);
    expect(under.length).toBeGreaterThan(3);
    gutPalazzo(d);
    expect(under.filter((c) => d.isAlive(c.id)).length).toBe(0);
  });

  it('upstairs furniture goes with the slab it stands on; downstairs it is buried with the ceiling over it', () => {
    const d = fresh();
    for (const id of ['palazzo', 'casa'] as const) {
      const b = houseOf(d, id);
      expect(b.fixtures.some((f) => f.owner === -1), `${id}: outdoors`).toBe(true);
      const downstairs = b.fixtures.filter((f) => f.y - f.hy < 0.5 && f.owner >= 0);
      expect(downstairs.length, id).toBeGreaterThan(0);
      for (const f of downstairs) expect(d.chunks[f.owner]!.y - d.chunks[f.owner]!.hy, `${id} ${f.x},${f.z}`).toBeGreaterThan(f.y + f.hy);
      const upstairs = b.fixtures.filter((f) => f.y - f.hy > 2);
      expect(upstairs.length, id).toBeGreaterThan(0);
      for (const f of upstairs) {
        expect(f.owner, `${id} ${f.x},${f.z}`).toBeGreaterThanOrEqual(b.first);
        const c = d.chunks[f.owner]!;
        expect(c.y + c.hy, `${id} ${f.x},${f.z}`).toBeLessThanOrEqual(f.y - f.hy + 0.2);
      }
    }
  });

  it('a rebuild stands the whole house back up', () => {
    const d = fresh();
    gutPalazzo(d);
    const b = houseOf(d, 'palazzo');
    expect(d.downIn(b)).toBeGreaterThan(b.count / 3);
    d.restore(b.index);
    expect(d.downIn(b)).toBe(0);
  });
});

describe('dressing cut along the chunks', () => {
  it('covers each part exactly, in few pieces (a floor over many walls was once drawn as thousands of boxes)', () => {
    const d = fresh();
    for (const house of housesIn(CITY_WITH_BASE.buildings)) {
      const b = d.buildings.find((x) => x.house === house.id)!;
      const chunks = d.chunks.slice(b.first, b.first + b.count);
      let pieces = 0;
      for (const p of house.parts) {
        const box = { x0: p.x - p.w / 2, x1: p.x + p.w / 2, y0: p.bottom, y1: p.top, z0: p.z - p.d / 2, z1: p.z + p.d / 2 };
        const out = dressPieces(chunks, box);
        const area = out.reduce((s, q) => s + (q.box.x1 - q.box.x0) * (q.box.z1 - q.box.z0), 0);
        expect(area, `${house.id} ${p.x},${p.z}`).toBeCloseTo((box.x1 - box.x0) * (box.z1 - box.z0), 4);
        pieces += out.length;
      }
      // About one piece per owner it lies on: thousands here meant every chunk edge nearby cut it into a grid.
      expect(pieces, house.id).toBeLessThan(house.parts.length * 5);
    }
  });
});

describe('hanging lamps', () => {
  it("go with the ceiling they hang from, on the ground floor too (a kitchen's lanterns once floated over the rubble)", () => {
    const d = fresh();
    for (const house of housesIn(CITY_WITH_BASE.buildings)) {
      const b = d.buildings.find((x) => x.house === house.id)!;
      const owners = houseFurnitureOwners(house, d.chunks.slice(b.first, b.first + b.count));
      const lamps = house.furniture.map((f, i) => ({ f, owner: owners[i]! })).filter(({ f }) => !f.solid && /pendant|lantern|chandelier/.test(f.kind));
      expect(lamps.length, house.id).toBeGreaterThan(0);
      for (const { f, owner } of lamps) {
        expect(owner, `${house.id} ${f.kind} ${f.x},${f.z}`).toBeGreaterThanOrEqual(0);
        const c = d.chunks[owner]!;
        expect(c.kind).toBe('slab');
        expect(c.y - c.hy).toBeGreaterThan(f.y + f.h - 0.2);
      }
    }
  });

  it('no wall or pane is left hanging in the air after salvos (regression: glass floating over a blown-up Casa Luma)', () => {
    // Two HIMARS salvos from different angles: 6 warheads each, on the roof and through the two storeys below.
    const pattern = [[0, 0], [3.5, 1.5], [-3.5, 1.5], [2, -3.5], [-2, -3.5], [0, 4]] as const;
    for (const id of ['casa', 'palazzo'] as const) {
      const d = fresh();
      const [cx, cz] = id === 'casa' ? [-45, -400] : [31, -466];
      for (const [dx, dz, bearing] of [[-5, 0, 1], [10, 2, 2.3]] as const) {
        for (const [a, l] of pattern) {
          const x = cx + dx + Math.cos(bearing) * a - Math.sin(bearing) * l;
          const z = cz + dz - Math.sin(bearing) * a - Math.cos(bearing) * l;
          for (const y of [8.7, 5.3, 1.9]) d.destroy(d.near(x, y, z, 4.48));
        }
      }
      const stand = mine(d, id).filter((c) => d.isAlive(c.id));
      expect(stand.length, id).toBeGreaterThan(0);
      const under = (c: (typeof stand)[number]) => stand.some((o) => o !== c && Math.abs(o.y + o.hy - (c.y - c.hy)) < 0.35 && Math.abs(o.x - c.x) < o.hx + c.hx + 0.15 && Math.abs(o.z - c.z) < o.hz + c.hz + 0.15);
      // A wall that stood on something when whole needs something under it now (lintels over doorways stood on nothing).
      const hanging = stand.filter((c) => c.kind === 'wall' && !c.footed && c.y - c.hy > 0.6 && !under(c) && d.chunks.some((o) => o !== c && o.y < c.y - c.hy + 0.01 && Math.abs(o.y + o.hy - (c.y - c.hy)) < 0.35 && Math.abs(o.x - c.x) < o.hx + c.hx + 0.15 && Math.abs(o.z - c.z) < o.hz + c.hz + 0.15));
      expect(hanging.map((c) => `${c.x.toFixed(1)},${(c.y - c.hy).toFixed(1)},${c.z.toFixed(1)}`), id).toEqual([]);
    }
  });
});
