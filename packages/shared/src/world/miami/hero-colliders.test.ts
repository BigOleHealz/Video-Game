import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { Simulation } from '../../sim';
import { TICK_DT } from '../../constants';
import type { InputCommand } from '../../input';
import { CITY_WITH_BASE } from '../military';
import { PLACES } from '../places';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { BlockoutColliders, heroPartKey, heroPartsOf, partsOf } from './blockout-physics';
import { facadeLayout, insideRing, layoutRing, placeFacade, placeFootprint } from './deco-facade';
import { miamiToWorld as mi } from './frame';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-data';
import { MIAMI_HERO_IDS, MIAMI_HEROES } from './heroes';

/**
 * Real Miami's hero hotels are solid as they are drawn (issue #1573): their own collider parts from their facade
 * records, not MI3's flat prisms, made and freed with the zone, and a player walking in from Ocean Drive is stopped by
 * each front and walks up onto the Brooklyner's pool deck. (The grid of rays against the drawn hotels is
 * client/src/miami/hero-colliders.test.ts.)
 */

beforeAll(() => initPhysics());

const d = decodeBlockout(MIAMI_BLOCKOUT_DATA);
const heroes = { records: MIAMI_HERO_RECORDS, footprints: MIAMI_HERO_FOOTPRINTS };
/** A hero's record and footprint placed in the world (both are packet-local as shipped). */
const record = (key: string) => placeFacade(MIAMI_HERO_RECORDS.find((r) => r.key === key)!);
const footprint = (id: string) => placeFootprint(MIAMI_HERO_FOOTPRINTS.find((f) => f.id === id)!);
/** Round Ocean Drive's hotels (packet-local metres from Ocean Drive and 5th, placed). */
const OCEAN_DRIVE = mi(100, -680);
/** A hero's drawn outline (rounded corners swept). */
const drawnRing = (key: string) => {
  const r = record(key);
  const fp = footprint(r.buildingId);
  return layoutRing(facadeLayout(r, fp.outline), fp.outline);
};
const ringDistance = (ring: readonly (readonly [number, number])[], x: number, z: number) => {
  let best = Infinity;
  for (let i = 0; i < ring.length; i++) {
    const [ax, az] = ring[i]!;
    const [bx, bz] = ring[(i + 1) % ring.length]!;
    const [dx, dz] = [bx - ax, bz - az];
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(ax + dx * t - x, az + dz * t - z));
  }
  return best;
};

describe("Miami's hero colliders as zone parts (issue #1573)", () => {
  it("leaves every hero's prism out of MI3's parts, and makes each hero one part of its own, keyed by its id", () => {
    const heroIndex = new Set([...MIAMI_HERO_IDS].map((id) => d.ids.indexOf(id)));
    expect(heroIndex.has(-1)).toBe(false);
    for (const p of partsOf(d)) {
      expect(p.hero).toBeUndefined();
      for (const b of p.buildings) expect(heroIndex.has(b), d.ids[b]).toBe(false);
      expect(p.key).toBeGreaterThanOrEqual(0);
    }
    // Every other building is still in exactly one part.
    const all = partsOf(d).flatMap((p) => p.buildings);
    expect(new Set(all).size).toBe(all.length);
    expect(all.length).toBe(d.ids.length - MIAMI_HERO_IDS.size);
    const parts = heroPartsOf(heroes);
    expect(parts.map((p) => p.key)).toEqual(MIAMI_HEROES.map((h) => heroPartKey(h.buildingId)));
    expect(new Set(parts.map((p) => p.key)).size).toBe(MIAMI_HEROES.length);
    for (const p of parts) {
      expect(p.key).toBeLessThan(0);
      expect(p.hero!.indices.length).toBeGreaterThan(0);
      // Small enough to make in a tick: a hero is a few hundred to a couple of thousand triangles.
      expect(p.triangles).toBeLessThan(4000);
    }
    // Worked out once a process, whatever room asks.
    expect(heroPartsOf(heroes)).toBe(parts);
    expect(() => new BlockoutColliders(d, { records: MIAMI_HERO_RECORDS.slice(1), footprints: MIAMI_HERO_FOOTPRINTS })).toThrow(/no facade record/);
  });

  it('builds the heroes with the zone, nearest first like any part, and frees them with it', () => {
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    const before = physics.colliderCount;
    const colliders = new BlockoutColliders(d, heroes);
    expect(colliders.meshCount).toBe(partsOf(d).length + MIAMI_HEROES.length);
    physics.openZone('miami');
    // Round Ocean Drive's hotels: every hero part comes with the first fill within `now`.
    colliders.build(physics, [OCEAN_DRIVE], 0, 700);
    for (const h of MIAMI_HEROES) expect(physics.hasZoneMesh('miami', heroPartKey(h.buildingId)), h.key).toBe(true);
    // Not twice.
    const count = physics.zoneMeshCount('miami');
    colliders.build(physics, [OCEAN_DRIVE], 0, 700);
    expect(physics.zoneMeshCount('miami')).toBe(count);
    physics.freeZone('miami');
    for (const h of MIAMI_HEROES) expect(physics.hasZoneMesh('miami', heroPartKey(h.buildingId))).toBe(false);
    expect(physics.colliderCount).toBe(before);
    // And again on the next wake.
    physics.openZone('miami');
    colliders.build(physics, [OCEAN_DRIVE], 0, 700);
    for (const h of MIAMI_HEROES) expect(physics.hasZoneMesh('miami', heroPartKey(h.buildingId))).toBe(true);
    physics.dispose();
  });
});

describe('walking into the hero hotels from Ocean Drive (issue #1573)', () => {
  const sim = new Simulation(CITY_WITH_BASE);
  let seq = 0;
  beforeAll(() => {
    sim.physics.buildZone('miami');
    new BlockoutColliders(d, heroes).build(sim.physics, [mi(120, -680)], 0, 800);
  });
  const put = (x: number, z: number, y = 0) => sim.setPlayer(1, { x, y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  const me = () => sim.players.get(1)!;
  /** Walks heading `yaw` (0 north, -pi/2 east) for `seconds`. */
  const walk = (yaw: number, seconds: number) => {
    for (let i = 0; i < seconds / TICK_DT; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons: 0 } satisfies InputCommand, TICK_DT);
  };
  const toward = (x: number, z: number) => Math.atan2(-(x - me().x), -(z - me().z));

  for (const h of MIAMI_HEROES.filter((x) => x.place)) {
    it(`${h.place}: walks across the street and is stopped at the ${h.key}'s front, outside it`, () => {
      const place = PLACES.find((p) => p.id === h.place)!;
      put(place.x!, place.z!);
      const ring = drawnRing(h.key);
      // Straight at the hotel's front (its ?at= look point), up any porch steps on the way, for long enough to cross.
      const yaw = toward(place.look!.x, place.look!.z);
      walk(yaw, 14);
      const at = { x: me().x, z: me().z };
      walk(yaw, 1);
      // Stopped (no further along the heading: it may slide along an oblique wall), outside the drawn walls, at the wall
      // or its porch rail, not short of the hotel by an invisible one.
      const ahead = (me().x - at.x) * -Math.sin(yaw) + (me().z - at.z) * -Math.cos(yaw);
      expect(ahead, `${h.key} still moving`).toBeLessThan(0.05);
      expect(insideRing(ring, me().x, me().z), `${h.key}: walked into it`).toBe(false);
      const gap = ringDistance(ring, me().x, me().z);
      if (h.key === 'clevelander') {
        // The Brooklyner's front on Ocean Drive is its pool deck: the deck's low wall stops a walker (steps at its gaps).
        const walls = record(h.key).site!.flatMap((it) => (it.type === 'wall' ? [it.points] : []));
        const wallGap = Math.min(...walls.flatMap((pts) => pts.slice(1).map((b, i) => ringDistance([pts[i]!, b], me().x, me().z))));
        expect(wallGap, `${h.key}: stopped ${wallGap.toFixed(2)} m from its deck's wall`).toBeLessThan(0.6);
      } else {
        // At the wall: the body's radius (0.3 m) and a proud bay's depth (up to 0.3 m) from the drawn face.
        expect(gap, `${h.key}: stopped ${gap.toFixed(2)} m from its wall`).toBeLessThan(0.7);
        expect(me().y, `${h.key}: up its porch steps`).toBeGreaterThan(0.4);
      }
    });
  }

  it("climbs the Brooklyner's deck steps from Ocean Drive's sidewalk and stands on the pool deck", () => {
    const deck = record('clevelander').site!.find((s) => s.type === 'deck')!;
    const h = deck.type === 'deck' ? deck.h! : 0;
    // On the sidewalk east of the deck's Ocean Drive steps, walking west through the gap in its wall.
    const sidewalk = mi(124, -661);
    put(sidewalk.x, sidewalk.z);
    walk(Math.PI / 2 + 0.2, 3);
    expect(me().x).toBeLessThan(mi(117, 0).x);
    expect(deck.type === 'deck' && insideRing(deck.outline, me().x, me().z)).toBe(true);
    expect(me().y).toBeCloseTo(h, 1);
    // And north across the deck, down into the pool (a step deep) and out up the far side.
    const poolside = mi(105.3, -663.5);
    put(poolside.x, poolside.z, h);
    walk(0, 1.2);
    const pool = record('clevelander').site!.find((s) => s.type === 'pool')!;
    let lowest = Infinity;
    for (let i = 0; i < 40; i++) {
      walk(-0.2, 0.1);
      if (pool.type === 'pool' && insideRing(pool.outline, me().x, me().z)) lowest = Math.min(lowest, me().y);
    }
    expect(lowest).toBeLessThan(h - 0.15);
    expect(lowest).toBeGreaterThan(0);
    expect(pool.type === 'pool' && insideRing(pool.outline, me().x, me().z)).toBe(false);
    expect(me().y).toBeCloseTo(h, 1);
    expect(me().z).toBeLessThan(mi(0, -674.5).z);
  });
});
