import { describe, expect, it } from 'vitest';
import { beachPalmPoses, BEACH_STATICS, CITY, highwayMouth, palmPoses, signalPoses, CLUB_DECK, COURT, HARBOR_BEACH, MAINLAND, SKATE_PARK, VOLLEY_COURT, type BlockLayout } from '@game/shared';
import * as THREE from 'three/webgpu';
import { palmSets } from './props';
import { kerbParts } from './block-view';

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

  // Issue #807: avenue 32's junction with the Isla Larga highway's mouth had a signal standing in the highway lanes and
  // the avenue's kerb running straight across the mouth.
  it('keeps the signals at the highway mouth junction on its corners, off the highway and every street', () => {
    const mouths = (CITY.highways ?? []).map(highwayMouth);
    expect(mouths.length).toBe(1);
    const spans = [...CITY.roads, ...mouths];
    const onSpan = (x: number, z: number) => spans.some((r) => Math.abs((r.axis === 'ns' ? x : z) - r.at) < r.width / 2 && (r.axis === 'ns' ? z : x) > r.from && (r.axis === 'ns' ? z : x) < r.to);
    const signals = signalPoses(CITY);
    for (const s of signals) expect(onSpan(s.x, s.z), `signal at ${s.x}, ${s.z}`).toBe(false);
    const m = mouths[0]!;
    const avenue = CITY.roads.find((r) => r.axis === 'ns' && r.at - r.width / 2 === m.from)!;
    const here = signals.filter((s) => Math.abs(s.x - avenue.at) < avenue.width && Math.abs(s.z - m.at) < m.width / 2 + 2);
    // A four-way junction: north, south, the street west and the highway east, with the east corners outside the highway.
    expect(here).toHaveLength(4);
    for (const s of here.filter((k) => k.x > avenue.at)) expect(Math.abs(s.z - m.at)).toBeGreaterThan(m.width / 2);
  });

  it('drops the avenue kerb across the highway mouth and runs kerbs along the mouth to the seawall', () => {
    const mouths = (CITY.highways ?? []).map(highwayMouth);
    const m = mouths[0]!;
    const bridges = CITY.lands.filter((l) => l.kind === 'bridge');
    const parts = kerbParts([...CITY.roads, ...mouths], bridges);
    const half = m.width / 2;
    let across = 0;
    let along = 0;
    for (const g of parts) {
      const p = g.getAttribute('position');
      for (let i = 0; i < p.count; i++) {
        const [x, z] = [p.getX(i), p.getZ(i)];
        if (Math.abs(x - m.from - 10) < 0.5 && Math.abs(z - m.at) < half - 4) across++;
        if (x > m.from + 13 && x < m.to && Math.abs(Math.abs(z - m.at) - half) < 0.5) along++;
      }
      g.dispose();
    }
    expect(across).toBe(0);
    expect(along).toBeGreaterThan(0);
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

  it('unlimited range with a shadow reach: a close palm out of view only when its shadow could fall into view', () => {
    // The view: everything north of z = 0 (ahead), grown spheres included.
    const view = (p: THREE.Sphere) => p.center.z - p.radius < 0;
    // 10 m behind (its shadow can reach the view), 50 m behind (it can't), 20 m ahead.
    const row = [palm(0, 10), palm(0, 50), palm(0, -20)];
    expect(palmSets(row, new THREE.Vector3(), Infinity, 70, true, view, sets(), Infinity, 25)).toEqual({ near: [0, 2], far: [] });
    expect(palmSets(row, new THREE.Vector3(), Infinity, 70, true, view, sets())).toEqual({ near: [0, 1, 2], far: [] });
  });

  // From Lantern Point's streets Low saw ~60 lighter palms, mostly past 60 m: 145k triangles.
  it('Low: lighter palms past the distant range are the lightest model', () => {
    const out = { near: [] as number[], far: [] as number[], distant: [] as number[] };
    const row = [palm(0, -10), palm(0, -40), palm(0, -90), palm(0, -150)];
    expect(palmSets(row, new THREE.Vector3(), 130, 32, true, ahead, out, 60)).toEqual({ near: [0], far: [1], distant: [2] });
  });
});
