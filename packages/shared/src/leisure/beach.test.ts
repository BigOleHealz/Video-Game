import { describe, expect, it } from 'vitest';
import { HARBOR_BEACH } from '../world/city';
import { BEACH_SETS, BEACH_STATICS, BEACH_UMBRELLA, loungerAt, LOUNGER } from './beach';
import { CLUB_DECK } from './beach-club';
import { COURT } from './basketball';
import { SKATE_PARK } from './skate-park';
import { VOLLEY_COURT } from './volleyball';

describe('beach sunbeds', () => {
  it('fills both rows, leaving a few gaps', () => {
    expect(BEACH_SETS.length).toBeGreaterThan(20);
    expect(BEACH_SETS.length).toBeLessThan(36);
    expect(BEACH_STATICS).toHaveLength(BEACH_SETS.length * 3);
  });

  it('keeps every lounger and canopy on the sand, off the shore ridge and clear of the courts, club and park', () => {
    // [west, east, north, south] with run-off round each.
    const keepOut = [
      [CLUB_DECK.x - CLUB_DECK.w / 2 - 2, CLUB_DECK.x + CLUB_DECK.w / 2 + 2, CLUB_DECK.z - CLUB_DECK.d / 2 - 2, CLUB_DECK.z + CLUB_DECK.d / 2 + 2],
      [VOLLEY_COURT.x - VOLLEY_COURT.halfWidth - 3, VOLLEY_COURT.x + VOLLEY_COURT.halfWidth + 3, VOLLEY_COURT.z - VOLLEY_COURT.halfLength - 3, VOLLEY_COURT.z + VOLLEY_COURT.halfLength + 3],
      [COURT.x - COURT.width / 2 - 2, COURT.x + COURT.width / 2 + 2, COURT.z - COURT.length / 2 - 2, COURT.z + COURT.length / 2 + 2],
      [SKATE_PARK.west - 2, SKATE_PARK.east + 2, SKATE_PARK.north - 2, SKATE_PARK.south + 2],
    ];
    const r = BEACH_UMBRELLA.radius;
    for (const set of BEACH_SETS) {
      // The canopy stays over the sand, not the ridge (1 m in from the edge).
      expect(set.x + r).toBeLessThan(HARBOR_BEACH.east);
      expect(set.z - r).toBeGreaterThan(HARBOR_BEACH.north + 1);
      expect(set.z + r).toBeLessThan(HARBOR_BEACH.south - 1);
      for (const i of [0, 1]) {
        const l = loungerAt(set, i);
        expect(l.x + LOUNGER.length / 2).toBeLessThan(HARBOR_BEACH.east - 1);
        for (const [w, e, n, s] of keepOut) {
          const inside = l.x + LOUNGER.length / 2 > w! && l.x - LOUNGER.length / 2 < e! && l.z + LOUNGER.width / 2 > n! && l.z - LOUNGER.width / 2 < s!;
          expect(inside).toBe(false);
        }
      }
    }
  });

  it('leaves room to walk between neighbouring sets', () => {
    const loungers = BEACH_SETS.flatMap((s) => [0, 1].map((i) => loungerAt(s, i)));
    for (let a = 0; a < loungers.length; a++) {
      for (let b = a + 1; b < loungers.length; b++) {
        const [p, q] = [loungers[a]!, loungers[b]!];
        const apart = Math.abs(p.x - q.x) > LOUNGER.length + 0.6 || Math.abs(p.z - q.z) > LOUNGER.width + 0.4;
        expect(apart).toBe(true);
      }
    }
  });
});
