import { beforeAll, describe, expect, it } from 'vitest';
import { CROSSING_BOX, initPhysics, PhysicsWorld } from '../../physics';
import { CITY_WITH_BASE } from '../military';
import { PLACES } from '../places';
import { COAST_PIECES } from './coast-data';
import { COAST_LANDINGS, MIAMI_CROSSINGS_DATA } from './crossings-data';
import { decodeCrossings, miamiCrossings } from './crossings';
import { crossingPieces, zoneCrossings } from './crossings-physics';
import { provideMiamiCoast } from './coast-provide';
import { decodeBlockout } from './blockout';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { blockoutColliderParts } from './blockout-physics';
import { miamiToWorld } from './frame';
import { MIAMI_LANDS } from './lands';
import { hqBoxes, MIAMI_STATION_BUILDINGS, MIAMI_STATIONS, OCEAN_RESCUE_HQ, STATION_STAND, stationBoxes, stationPieces, standPoint, stationWorld } from './stations';
import BUILDINGS from '../../../../../assets/miami/buildings.json';
import LANDMARKS from '../../../../../assets/miami/landmarks.json';

/** The OSM stand ways and the landmark rows (tests may read the offline sources; game code reads neither). */
const buildings = (BUILDINGS as unknown as { items: { id: string; outline: [number, number][] }[] }).items;
const landmarks = (LANDMARKS as unknown as { items: { key: string; site: [number, number] | null; colors: string | null; kind: string }[] }).items;

/** A polygon's area-weighted centroid. */
function centroid(o: readonly (readonly [number, number])[]): { x: number; z: number } {
  let [a, cx, cz] = [0, 0, 0];
  for (let i = 0; i < o.length; i++) {
    const [x0, z0] = o[i]!;
    const [x1, z1] = o[(i + 1) % o.length]!;
    const k = x0 * z1 - x1 * z0;
    a += k;
    cx += (x0 + x1) * k;
    cz += (z0 + z1) * k;
  }
  return { x: cx / (3 * a), z: cz / (3 * a) };
}

/** Walks a character through the points at about walking pace (one step a call), as mangrove-key.test does. */
function walk(physics: PhysicsWorld, id: number, pts: readonly { x: number; z: number }[]): { x: number; y: number; z: number } {
  let p = { x: pts[0]!.x, y: 0, z: pts[0]!.z };
  for (let i = 1; i < pts.length; i++) {
    const { x: tx, z: tz } = pts[i]!;
    for (let step = 0; step < 3000 && Math.hypot(tx - p.x, tz - p.z) > 0.25; step++) {
      const d = Math.hypot(tx - p.x, tz - p.z);
      const v = Math.min(0.12, d) / d;
      p = physics.moveCharacter(id, (tx - p.x) * v, (tz - p.z) * v);
    }
  }
  return p;
}

beforeAll(async () => {
  provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);
  await initPhysics();
});

describe('South Beach lifeguard stations (#1447)', () => {
  it('stands every station on its OSM stand way, as landmarks.json places it (AC1)', () => {
    expect(MIAMI_STATIONS.length).toBe(10);
    for (const s of MIAMI_STATIONS) {
      const way = buildings.find((b) => b.id === s.buildingId);
      expect(way, s.buildingId).toBeDefined();
      // buildings.json and landmarks.json are packet-local (#1644), like the station table.
      const c = centroid(way!.outline);
      expect(Math.hypot(s.x - c.x, s.z - c.z), s.key).toBeLessThan(0.5);
      const row = landmarks.find((l) => l.key === s.key);
      expect(row?.kind, s.key).toBe('lifeguard-station');
      expect(Math.hypot(s.x - row!.site![0], s.z - row!.site![1]), s.key).toBeLessThan(0.5);
    }
    // Every lifeguard station of the landmark table from 5th to 17th Street is here (South Pointe's are #1436's).
    const keys = landmarks.filter((l) => l.kind === 'lifeguard-station').map((l) => l.key);
    for (const k of MIAMI_STATIONS.map((s) => s.key)) expect(keys).toContain(k);
  });

  it('turns every hut to the sea: front within 10° of the waterline\'s seaward normal over 120 m of shore', () => {
    const sand = MIAMI_LANDS.find((l) => l.name === 'Miami Beach sand')!.outline!;
    // The nearest point of the sand's waterline (its edge east of the point).
    const shore = (qx: number, qz: number) => {
      let b = { d: Infinity, x: 0, z: 0 };
      for (let i = 0; i < sand.length; i++) {
        const [x0, z0] = sand[i]!;
        const [x1, z1] = sand[(i + 1) % sand.length]!;
        const [ex, ez] = [x1 - x0, z1 - z0];
        const l2 = ex * ex + ez * ez;
        if (!l2) continue;
        const t = Math.max(0, Math.min(1, ((qx - x0) * ex + (qz - z0) * ez) / l2));
        const [px, pz] = [x0 + ex * t, z0 + ez * t];
        const d = Math.hypot(px - qx, pz - qz);
        if (px > qx && d < b.d) b = { d, x: px, z: pz };
      }
      return b;
    };
    for (const s of [...MIAMI_STATIONS, OCEAN_RESCUE_HQ]) {
      const w = stationWorld(s);
      const [a, c] = [shore(w.x, w.z - 60), shore(w.x, w.z + 60)];
      // The tangent runs south (a to c); the sea is on its left, east.
      const [tx, tz] = [c.x - a.x, c.z - a.z];
      const seaward = Math.atan2(-tx, tz);
      // The stand's front is its -z: turned by yaw (three's rotation.y) it points (-sin yaw, -cos yaw).
      const front = Math.atan2(-Math.cos(s.yaw), -Math.sin(s.yaw));
      const diff = Math.abs(Math.atan2(Math.sin(front - seaward), Math.cos(front - seaward)));
      expect(diff, s.key).toBeLessThan((10 * Math.PI) / 180);
      // A station on the sand, well short of the water; the headquarters behind the sand (the nearest edge east of it is
      // the sand's landward edge), its seaward wall clear of it.
      expect(shore(w.x, w.z).d, s.key).toBeGreaterThan(s.key === OCEAN_RESCUE_HQ.key ? OCEAN_RESCUE_HQ.depth / 2 + 1 : 15);
    }
  });

  it('paints every station its own way, from the facade record where it gives colours (AC2)', () => {
    const schemes = MIAMI_STATIONS.map((s) => JSON.stringify(s.paint));
    expect(new Set(schemes).size).toBe(MIAMI_STATIONS.length);
    const hex = (n: number) => `#${n.toString(16).padStart(6, '0')}`.toUpperCase();
    for (const s of MIAMI_STATIONS) {
      const colours = landmarks.find((l) => l.key === s.key)?.colors?.split(' ') ?? [];
      expect(s.paintSource, s.key).toBe(colours.length ? 'record' : 'ours');
      const used = [s.paint.hut, s.paint.rail, s.paint.frame, ...(s.paint.stripes ?? [])].map(hex);
      // Every colour a record gives is on its station (12th Street's six as its stripes).
      for (const c of colours) expect(used, s.key).toContain(c.toUpperCase());
    }
    expect(MIAMI_STATIONS.find((s) => s.key === 'lifeguard-12th')!.paint.stripes?.length).toBe(6);
  });

  it('leaves the stands\' OSM ways out of the blockout\'s colliders: the stations stand there instead (AC11)', () => {
    const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
    const inBlockout = MIAMI_STATIONS.filter((s) => d.ids.includes(s.buildingId));
    expect(inBlockout.length).toBe(MIAMI_STATIONS.length);
    for (const part of blockoutColliderParts(d)) for (const b of part.buildings) expect(MIAMI_STATION_BUILDINGS.has(d.ids[b]!)).toBe(false);
  });

  it('rides the zone with the crossings, a piece a tile, every box sane', () => {
    const crossings = miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA));
    const z = zoneCrossings(crossings);
    expect(z.pieces.length).toBe(crossingPieces(crossings).length + stationPieces().length);
    const boxes = stationPieces().reduce((n, p) => n + p.boxes!.length / CROSSING_BOX, 0);
    expect(boxes).toBe(MIAMI_STATIONS.reduce((n, s) => n + stationBoxes(s).length / CROSSING_BOX, 0) + hqBoxes().length / CROSSING_BOX);
    for (const p of stationPieces()) {
      expect(p.tile).toBeDefined();
      for (let k = 0; k < p.boxes!.length; k += CROSSING_BOX) {
        const q = p.boxes!.slice(k + 6, k + 10);
        expect(Math.hypot(...q)).toBeCloseTo(1, 5);
        for (let h = 3; h < 6; h++) expect(p.boxes![k + h]).toBeGreaterThan(0);
      }
    }
  });
});

describe('climbing a station (#1447 AC3, AC4)', () => {
  let physics: PhysicsWorld;
  beforeAll(() => {
    physics = new PhysicsWorld(CITY_WITH_BASE);
    physics.buildZone('miami', zoneCrossings(miamiCrossings(decodeCrossings(MIAMI_CROSSINGS_DATA))));
  }, 120_000);

  for (const key of ['lifeguard-8th', 'lifeguard-10th']) {
    it(`walks up the ${key} stair from the sand onto the deck, round the hut, and can't walk off the front`, () => {
      const s = MIAMI_STATIONS.find((t) => t.key === key)!;
      const S = STATION_STAND.stair;
      const D = STATION_STAND.deck;
      const k = s.scale;
      const stairZ = (S.z0 + S.z1) / 2;
      const deckY = D.top * k;
      // On the sand a couple of metres past the stair's foot, then up the stair to its head, onto the landing, and
      // in onto the deck behind the hut.
      const start = standPoint(s, S.footX + 2.5, stairZ);
      physics.addCharacter(7, start.x, 0.1, start.z);
      const sand = walk(physics, 7, [start, standPoint(s, S.footX + 1.5, stairZ)]);
      expect(Math.abs(sand.y)).toBeLessThan(0.15);
      const head = walk(physics, 7, [sand, standPoint(s, S.footX - 0.3, stairZ), standPoint(s, S.topX - 0.3, stairZ), standPoint(s, (D.x0 + S.topX) / 2, D.z1 - 0.5)]);
      expect(head.y, `${key} at the stair head`).toBeGreaterThan(deckY - 0.35);
      // Round the hut on the deck (its east end), to the front rail.
      const front = walk(physics, 7, [head, standPoint(s, D.x1 - 0.45, D.z1 - 0.45), standPoint(s, D.x1 - 0.45, D.z0 + 0.45)]);
      expect(Math.abs(front.y - deckY), `${key} on the deck`).toBeLessThan(0.2);
      const f = standPoint(s, D.x1 - 0.45, D.z0 + 0.45);
      expect(Math.hypot(front.x - f.x, front.z - f.z), `${key} reached the deck's front corner`).toBeLessThan(0.6);
      // Pressing on out to sea: the rail holds them on the deck.
      const pressed = walk(physics, 7, [front, standPoint(s, D.x1 - 0.45, D.z0 - 3)]);
      expect(Math.abs(pressed.y - deckY), `${key} still on the deck`).toBeLessThan(0.2);
      physics.removeCharacter(7);
    });
  }

  it('stops a walker at the headquarters\' walls', () => {
    const Q = OCEAN_RESCUE_HQ;
    const from = standPoint(Q, 0, -Q.depth / 2 - 4);
    physics.addCharacter(8, from.x, 0.1, from.z);
    const p = walk(physics, 8, [from, standPoint(Q, 0, 0)]);
    const local = miamiToWorld(Q.x, Q.z);
    // Still outside: at least the half depth from the middle, less a capsule's give.
    expect(Math.hypot(p.x - local.x, p.z - local.z)).toBeGreaterThan(Q.depth / 2 - 0.2);
    physics.removeCharacter(8);
  });
});

describe('place links', () => {
  it('starts the lifeguard and Ocean Rescue links on the sand', () => {
    for (const id of ['lifeguards', 'ocean-rescue']) expect(PLACES.some((p) => p.id === id)).toBe(true);
  });
});
