/**
 * MI5 hero facade records (assets/miami/facades/<key>.json, docs/miami/facades.md): each one passes checkFacade against
 * its real footprint in buildings.json (roof within 0.5 m, edges, bays, colours), and the set of records is exactly
 * MIAMI_HEROES. Until the hotel records land the folder may be empty, but any record present must match a hero. The
 * client's copy of the heroes' footprints (hero-footprints.json) matches buildings.json, and each hero's ?at= place
 * looks at it from across the street. Records and hero footprints are packet-local (docs/miami/ARCHITECTURE.md section 3:
 * a Miami move touches neither); buildings.json is world metres, so the records are placed before they meet it.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFacade, placeFacade, placeFootprint, type FacadeRecord } from '../../../packages/shared/src/world/miami/deco-facade';
import { MIAMI_HEROES } from '../../../packages/shared/src/world/miami/hero-list';
import { PLACES } from '../../../packages/shared/src/world/places';
import { loadBuildings, MIAMI_DATA_DIR } from './data';
import { HERO_DATA_FILE, heroDataText, HERO_FOOTPRINTS_COMMAND, HERO_FOOTPRINTS_FILE, heroFootprintsText, type HeroFootprintDoc } from './hero-footprints';

const DIR = join(MIAMI_DATA_DIR, 'facades');
const files = existsSync(DIR) ? readdirSync(DIR).filter((f) => f.endsWith('.json')) : [];
const records = files.map((f) => ({ file: f, record: JSON.parse(readFileSync(join(DIR, f), 'utf8')) as FacadeRecord }));

describe('Miami hero facade records (MI5)', () => {
  it('names each file after its record, and every record is a hero on its own footprint', () => {
    const heroes = new Map(MIAMI_HEROES.map((h) => [h.key, h]));
    for (const { file, record } of records) {
      expect(file).toBe(`${record.key}.json`);
      expect(heroes.get(record.key)?.buildingId, `${record.key} is not in MIAMI_HEROES (or has another footprint)`).toBe(record.buildingId);
    }
  });

  it('builds each record to its footprint (checkFacade, roof within 0.5 m)', () => {
    if (!records.length) return;
    const byId = new Map(loadBuildings().items.map((b) => [b.id, b]));
    for (const { record } of records) {
      const b = byId.get(record.buildingId);
      expect(b, `${record.key}: footprint ${record.buildingId} is not in buildings.json`).toBeDefined();
      expect(checkFacade(placeFacade(record), b!.outline, b!.roofM, 0.5)).toEqual([]);
    }
  });

  it('writes its site and blocks in packet-local metres: placed, each point is on the hero\'s lot', () => {
    // A world coordinate typed into a record (or one left from before a move) lands kilometres away once placed.
    const byId = new Map(loadBuildings().items.map((b) => [b.id, b]));
    for (const { record } of records) {
      const placed = placeFacade(record);
      const pts = [
        ...(placed.volumes ?? []).flatMap((v) => v.outline ?? []),
        ...(placed.site ?? []).flatMap((it) => ('outline' in it ? it.outline : 'points' in it ? it.points : [[it.x, it.z] as [number, number]])),
      ];
      const outline = byId.get(record.buildingId)!.outline;
      for (const [x, z] of pts) expect(distanceTo(outline, x, z), `${record.key}: (${x}, ${z}) is off its lot`).toBeLessThan(40);
    }
  });

  it('keeps one record per hero, and the set is MIAMI_HEROES once complete', () => {
    // The hotel records land one landmark at a time (one builder each), so a partial set (or an empty folder) passes;
    // a stranger or a second record for a hero fails above or here.
    const keys = records.map((r) => r.record.key);
    const ids = records.map((r) => r.record.buildingId);
    expect(new Set(keys).size).toBe(keys.length);
    expect(new Set(ids).size).toBe(ids.length);
    expect(keys.every((k) => MIAMI_HEROES.some((h) => h.key === k))).toBe(true);
    if (keys.length >= MIAMI_HEROES.length) expect([...keys].sort()).toEqual(MIAMI_HEROES.map((h) => h.key).sort());
  });
});

describe('Miami hero footprints (assets/miami/hero-footprints.json)', () => {
  const shipped = readFileSync(HERO_FOOTPRINTS_FILE, 'utf8');
  const doc = JSON.parse(shipped) as HeroFootprintDoc;

  it("is buildings.json's footprint for every hero, unchanged", () => {
    // The client reads this small copy instead of buildings.json: a re-traced outline or roof must not drift from it.
    expect(shipped === heroFootprintsText(), `assets/miami/hero-footprints.json is stale: run \`${HERO_FOOTPRINTS_COMMAND}\``).toBe(true);
    expect(doc.items.map((f) => f.id)).toEqual(MIAMI_HEROES.map((h) => h.buildingId));
  });

  it("is in the heroes' collider data (shared hero-data.ts) with every record, unchanged", () => {
    // The server and the prediction world make the heroes' colliders from this generated copy (issue #1573): a record
    // edited without re-running the tool would draw one hotel and collide with another.
    expect(readFileSync(HERO_DATA_FILE, 'utf8') === heroDataText(), `packages/shared/src/world/miami/hero-data.ts is stale: run \`${HERO_FOOTPRINTS_COMMAND}\``).toBe(true);
  });

  it("puts each hero's ?at= place across the street from it, outside its footprint and facing it", () => {
    const byId = new Map(doc.items.map((f) => [f.id, placeFootprint(f)]));
    for (const h of MIAMI_HEROES) {
      if (!h.place) continue;
      const place = PLACES.find((p) => p.id === h.place);
      expect(place, `${h.key}: no place ${h.place} in PLACES`).toBeDefined();
      const { x, z, look } = place!;
      expect(x !== undefined && z !== undefined && look !== undefined, `${h.place} needs x, z and look`).toBe(true);
      const fp = byId.get(h.buildingId)!;
      expect(inside(fp.outline, x!, z!), `${h.place} stands inside ${h.key}'s footprint`).toBe(false);
      const d = distanceTo(fp.outline, x!, z!);
      expect(d, `${h.place} is ${d.toFixed(1)} m from ${h.key}`).toBeGreaterThan(2);
      expect(d, `${h.place} is ${d.toFixed(1)} m from ${h.key}`).toBeLessThan(60);
      // Looking roughly at it: the look direction within 35 degrees of the footprint's centre, and the look point near it.
      const [cx, cz] = fp.outline.reduce(([a, b], [px, pz]) => [a + px / fp.outline.length, b + pz / fp.outline.length], [0, 0]);
      const off = Math.abs(angleBetween(look!.x - x!, look!.z - z!, cx - x!, cz - z!));
      expect(off, `${h.place} looks ${((off * 180) / Math.PI).toFixed(0)} degrees off ${h.key}`).toBeLessThan((35 * Math.PI) / 180);
      expect(distanceTo(fp.outline, look!.x, look!.z), `${h.place}'s look point is far from ${h.key}`).toBeLessThan(15);
    }
  });
});

function inside(ring: readonly (readonly [number, number])[], x: number, z: number): boolean {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, zi] = ring[i]!;
    const [xj, zj] = ring[j]!;
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}

function distanceTo(ring: readonly (readonly [number, number])[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
}

function angleBetween(ax: number, az: number, bx: number, bz: number): number {
  return Math.atan2(ax * bz - az * bx, ax * bx + az * bz);
}
