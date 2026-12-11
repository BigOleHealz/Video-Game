/**
 * MI3: the game's Miami coast (packages/shared/src/world/miami/coast-data.ts, written by py/coast.py) against the NOAA
 * CUSP shoreline it comes from (assets/miami/shoreline.json): every coast vertex the game has lies within 2 m of CUSP's
 * line (the spec's tolerance is 5 m, CUSP's own uncertainty), and every vertex of every CUSP piece the game keeps lies
 * within 2 m of the game's coast. The exceptions are what coast.py adds on purpose: the corners where the mainland is
 * filled out to the Miami sea's walls, and the line between Miami Beach's town and its beach (inland, not a coast).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_LANDS } from '../../../packages/shared/src/world/miami/lands';
import { MIAMI_DATA_DIR, MIAMI_ORIGIN, type Pt } from './data';

const TOLERANCE = 2;
const shore = JSON.parse(readFileSync(join(MIAMI_DATA_DIR, 'shoreline.json'), 'utf8')) as { items: { id: string; points: Pt[] }[] };
const cusp = new Map(shore.items.map((it) => [it.id.replace('cusp-20261022-', ''), it.points]));

const segment = ([x, z]: Pt, [ax, az]: Pt, [bx, bz]: Pt): number => {
  const [ex, ez] = [bx - ax, bz - az];
  const len2 = ex * ex + ez * ez;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / len2)) : 0;
  return Math.hypot(x - (ax + ex * t), z - (az + ez * t));
};
const toRing = (p: Pt, ring: readonly Pt[]): number => ring.reduce((best, a, i) => Math.min(best, segment(p, a, ring[(i + 1) % ring.length]!)), Infinity);
const area = (ring: readonly Pt[]): number => Math.abs(ring.reduce((s, [x, z], i) => s + (ring[(i + ring.length - 1) % ring.length]![0] * z - x * ring[(i + ring.length - 1) % ring.length]![1]) / 2, 0));
/** On one of the Miami sea's west, north or south walls (tools/miami/py/frame.py SEA_LOCAL, placed): where coast.py fills the mainland out to them. */
const onWall = ([x, z]: Pt): boolean => x === -8100 + MIAMI_ORIGIN[0] || z === -2200 + MIAMI_ORIGIN[1] || z === 3400 + MIAMI_ORIGIN[1];

describe("Miami's coast as game land (MI3) against NOAA CUSP", () => {
  const rings = MIAMI_LANDS.map((l) => l.outline as readonly Pt[]);
  const sand = MIAMI_LANDS.find((l) => l.kind === 'sand')!;
  const town = MIAMI_LANDS.find((l) => l.name === 'Miami Beach')!;
  const shared = new Set((sand.outline as readonly Pt[]).filter(([x, z]) => (town.outline as readonly Pt[]).some(([a, b]) => a === x && b === z)).map(String));

  it("keeps every CUSP piece it uses: Miami Beach, the mainland's pieces, Brickell Key and the unclipped islands over 2,000 m2", () => {
    const kept = [...cusp].filter(([id, pts]) => !id.startsWith('28613-1-1#') && area(pts) >= 2000);
    expect(kept.length).toBe(MIAMI_LANDS.length - 1);
    for (const [id, pts] of kept) {
      for (const p of pts) {
        const d = Math.min(...rings.map((r) => toRing(p, r)));
        expect(d, `${id} ${p}`).toBeLessThanOrEqual(TOLERANCE);
      }
    }
  });

  it('puts no coast vertex further than 2 m from CUSP but the wall fills and the town-beach line', () => {
    const all = [...cusp].filter(([id]) => !id.startsWith('28613-1-1#')).map(([, pts]) => pts);
    for (const l of MIAMI_LANDS) {
      for (const p of l.outline as readonly Pt[]) {
        if (onWall(p) || shared.has(String(p))) continue;
        const d = Math.min(...all.map((r) => toRing(p, r)));
        expect(d, `${l.name} ${p}`).toBeLessThanOrEqual(TOLERANCE);
      }
    }
  });

  it('is small enough for the first download', () => {
    const bytes = readFileSync(join(MIAMI_DATA_DIR, '../../packages/shared/src/world/miami/coast-data.ts')).length;
    expect(bytes).toBeLessThan(40_000);
  });
});
