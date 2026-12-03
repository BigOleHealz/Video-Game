import { describe, expect, it } from 'vitest';
import { beachPalmPoses, BEACH_STATICS, CITY, palmPoses, signalPoses, CLUB_DECK, COURT, HARBOR_BEACH, MAINLAND, SKATE_PARK, VOLLEY_COURT, type BlockLayout } from '@game/shared';
import * as THREE from 'three/webgpu';
import { palmSets } from './props';

const inside = (l: BlockLayout, x: number, z: number) => l.buildings.some((b) => Math.abs(x - b.x) < b.w / 2 && Math.abs(z - b.z) < b.d / 2);
const onRoad = (l: BlockLayout, x: number, z: number) => l.roads.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) < r.width / 2);

describe('street props', () => {
  it('puts a signal on each corner of a crossroads and three at a T, with the arm over a road that is there', () => {
    const signals = signalPoses(MAINLAND);
    const ns = MAINLAND.roads.filter((r) => r.axis === 'ns');
    const ew = MAINLAND.roads.filter((r) => r.axis === 'ew');
    let expected = 0;
    for (const a of ns) {
      for (const b of ew) {
        if (b.at < a.from || b.at > a.to || a.at < b.from || a.at > b.to) continue;
        const arms = +(a.from < b.at - b.width / 2 - 0.01) + +(a.to > b.at + b.width / 2 + 0.01) + +(b.from < a.at - a.width / 2 - 0.01) + +(b.to > a.at + a.width / 2 + 0.01);
        expected += arms === 4 ? 4 : arms === 3 ? 3 : 0;
      }
    }
    expect(expected).toBeGreaterThan(20);
    expect(signals.length).toBe(expected);
    // On a road's actual span, not just its line.
    const onRealRoad = (x: number, z: number) => MAINLAND.roads.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) < r.width / 2 && (r.axis === 'ns' ? z : x) > r.from && (r.axis === 'ns' ? z : x) < r.to);
    for (const s of signals) {
      expect(inside(MAINLAND, s.x, s.z)).toBe(false);
      expect(onRealRoad(s.x, s.z)).toBe(false);
      // 4 m along the arm is over the road.
      expect(onRealRoad(s.x + Math.cos(s.yaw) * 4, s.z - Math.sin(s.yaw) * 4)).toBe(true);
    }
    // Both phase groups are present, so cross traffic never shows green together.
    expect(new Set(signals.map((s) => s.group))).toEqual(new Set([0, 1]));
  });

  it('lines the curbs with palms clear of roads, buildings and intersections, deterministically', () => {
    const palms = palmPoses(MAINLAND);
    expect(palms.length).toBeGreaterThan(20);
    for (const p of palms) {
      expect(inside(MAINLAND, p.x, p.z)).toBe(false);
      expect(onRoad(MAINLAND, p.x, p.z)).toBe(false);
    }
    expect(palmPoses(MAINLAND)).toEqual(palms);
    expect(palmPoses(MAINLAND, 40).length).toBeLessThan(palms.length);
  });
});

describe('beach palms', () => {
  it('stand on the sand, clear of the courts, the club deck, the skate park and the sunbeds', () => {
    const poses = beachPalmPoses(CITY);
    expect(poses.length).toBeGreaterThan(8);
    const clear = (x: number, z: number, w: number, e: number, n: number, s: number) => x < w || x > e || z < n || z > s;
    for (const p of poses) {
      expect(p.x > HARBOR_BEACH.west + 1 && p.x < HARBOR_BEACH.east - 2 && p.z > HARBOR_BEACH.north + 2 && p.z < HARBOR_BEACH.south - 2).toBe(true);
      expect(clear(p.x, p.z, CLUB_DECK.x - CLUB_DECK.w / 2 - 1, CLUB_DECK.x + CLUB_DECK.w / 2 + 1, CLUB_DECK.z - CLUB_DECK.d / 2 - 1, CLUB_DECK.z + CLUB_DECK.d / 2 + 1)).toBe(true);
      expect(clear(p.x, p.z, VOLLEY_COURT.x - VOLLEY_COURT.halfWidth - 3, VOLLEY_COURT.x + VOLLEY_COURT.halfWidth + 3, VOLLEY_COURT.z - VOLLEY_COURT.halfLength - 3, VOLLEY_COURT.z + VOLLEY_COURT.halfLength + 3)).toBe(true);
      expect(clear(p.x, p.z, COURT.x - COURT.width / 2 - 1, COURT.x + COURT.width / 2 + 1, COURT.z - COURT.length / 2 - 1, COURT.z + COURT.length / 2 + 1)).toBe(true);
      expect(clear(p.x, p.z, SKATE_PARK.west - 1, SKATE_PARK.east + 1, SKATE_PARK.north - 1, SKATE_PARK.south + 1)).toBe(true);
      for (const s of BEACH_STATICS) expect(Math.hypot(p.x - s.x, p.z - s.z)).toBeGreaterThan(1.2);
    }
    expect(beachPalmPoses(MAINLAND)).toHaveLength(0);
  });
});

describe('palmSets', () => {
  const palm = (x: number, z: number) => new THREE.Sphere(new THREE.Vector3(x, 4, z), 6);
  // Near behind, near ahead, far behind, far ahead, out of range ahead.
  const palms = [palm(0, 10), palm(0, -10), palm(0, 120), palm(30, -120), palm(0, -500)];
  const ahead = (p: THREE.Sphere) => p.center.z < 0;
  const sets = () => ({ near: [] as number[], far: [] as number[] });

  it('Low: only palms in range and in view, full close up and lighter further out', () => {
    expect(palmSets(palms, new THREE.Vector3(), 180, 45, true, ahead, sets())).toEqual({ near: [1], far: [3] });
  });

  it('unlimited range: every close palm (its shadow can fall into view), but lighter palms only in view (they cast none)', () => {
    expect(palmSets(palms, new THREE.Vector3(), Infinity, 70, true, ahead, sets())).toEqual({ near: [0, 1], far: [3, 4] });
  });

  it('without the lighter model, every palm is the full one', () => {
    expect(palmSets(palms, new THREE.Vector3(), Infinity, 70, false, ahead, sets())).toEqual({ near: [0, 1, 2, 3, 4], far: [] });
  });

  // From Lantern Point's streets Low saw ~60 lighter palms, mostly past 60 m: 145k triangles.
  it('Low: lighter palms past the distant range are the lightest model', () => {
    const out = { near: [] as number[], far: [] as number[], distant: [] as number[] };
    const row = [palm(0, -10), palm(0, -40), palm(0, -90), palm(0, -150)];
    expect(palmSets(row, new THREE.Vector3(), 130, 32, true, ahead, out, 60)).toEqual({ near: [0], far: [1], distant: [2] });
  });
});
