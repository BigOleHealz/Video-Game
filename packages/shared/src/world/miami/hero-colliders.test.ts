import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics, PhysicsWorld } from '../../physics';
import { Simulation } from '../../sim';
import { TICK_DT } from '../../constants';
import type { InputCommand } from '../../input';
import { Buttons } from '../../movement';
import { CITY_WITH_BASE } from '../military';
import { PLACES } from '../places';
import { MIAMI_BLOCKOUT_DATA } from './blockout-data';
import { decodeBlockout } from './blockout';
import { BlockoutColliders, blockoutColliderParts as partsOf } from './blockout-physics';
import { heroPartKey, heroPartsOf } from './hero-solids';
import { facadeLayout, heroColliders, insideRing, layoutRing, placeFacade, placeFootprint, ringDistance as ringGap } from './deco-facade';
import { miamiToWorld as mi } from './frame';
import { MIAMI_HERO_FOOTPRINTS, MIAMI_HERO_RECORDS } from './hero-data';
import { MIAMI_HEROES } from './hero-list';
import { MIAMI_HERO_IDS } from './heroes';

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
      expect('hero' in p).toBe(false);
      for (const b of p.buildings) expect(heroIndex.has(b), d.ids[b]).toBe(false);
      expect(p.key).toBeGreaterThanOrEqual(0);
    }
    // Every other building is still in a part (a big one split between its blocks: F4 #1572).
    const all = new Set(partsOf(d).flatMap((p) => p.buildings));
    expect(all.size).toBe(d.ids.length - MIAMI_HERO_IDS.size);
    // The barrel's ids (heroes.ts, in the first download) are the table's (hero-list.ts, lazy).
    expect([...MIAMI_HERO_IDS]).toEqual(MIAMI_HEROES.map((h) => h.buildingId));
    const parts = heroPartsOf(heroes);
    // Each hero's parts are keyed by its id and their number, in order, and no key repeats.
    for (const h of MIAMI_HEROES) {
      const own = parts.filter((p) => p.heroId === h.buildingId);
      expect(own.length, h.key).toBeGreaterThan(0);
      expect(own.map((p) => p.key)).toEqual(own.map((_, n) => heroPartKey(h.buildingId, n)));
    }
    expect(new Set(parts.map((p) => p.key)).size).toBe(parts.length);
    for (const p of parts) {
      expect(p.key).toBeLessThan(0);
      expect(p.hero!.indices.length).toBeGreaterThan(0);
      expect(p.hero!.indices.length / 3).toBe(p.triangles);
      // Small enough to make in a tick, like the blockout's (one solid over the 200 is a part of its own).
      expect(p.triangles).toBeLessThan(320);
    }
    // The pool deck, its low walls and the steps are raised floors (a jump can't end inside them); the hotel isn't.
    const floors = parts.filter((p) => p.heroId === MIAMI_HEROES.find((h) => h.key === 'clevelander')!.buildingId).flatMap((p) => p.hero!.floors ?? []);
    expect(floors.some((f) => Math.abs(f.top - 0.45) < 0.01)).toBe(true);
    expect(floors.every((f) => f.top <= 1.5)).toBe(true);
    // Worked out once a process, whatever room asks.
    expect(heroPartsOf(heroes)).toBe(parts);
    expect(() => heroPartsOf({ records: MIAMI_HERO_RECORDS.slice(1), footprints: MIAMI_HERO_FOOTPRINTS })).toThrow(/no facade record/);
    // And the colliders refuse to go without a hero's part (its prism being left out of the blockout's).
    expect(() => new BlockoutColliders(d, parts.filter((p) => p.heroId !== MIAMI_HEROES[0]!.buildingId))).toThrow(/needs its collider parts/);
  });

  it('builds the heroes with the zone, nearest first like any part, and frees them with it', () => {
    const physics = new PhysicsWorld(CITY_WITH_BASE);
    const before = physics.colliderCount;
    const colliders = new BlockoutColliders(d, heroPartsOf(heroes));
    expect(colliders.meshCount).toBe(partsOf(d).length + heroPartsOf(heroes).length);
    physics.openZone('miami');
    // Round Ocean Drive's hotels: every hero part comes with the first fill within `now`.
    colliders.build(physics, [OCEAN_DRIVE], 0, 700);
    for (const p of heroPartsOf(heroes)) expect(physics.hasZoneMesh('miami', p.key), `${p.heroId} ${p.key}`).toBe(true);
    // Not twice.
    const count = physics.zoneMeshCount('miami');
    colliders.build(physics, [OCEAN_DRIVE], 0, 700);
    expect(physics.zoneMeshCount('miami')).toBe(count);
    physics.freeZone('miami');
    for (const p of heroPartsOf(heroes)) expect(physics.hasZoneMesh('miami', p.key)).toBe(false);
    expect(physics.colliderCount).toBe(before);
    // And again on the next wake.
    physics.openZone('miami');
    colliders.build(physics, [OCEAN_DRIVE], 0, 700);
    for (const p of heroPartsOf(heroes)) expect(physics.hasZoneMesh('miami', p.key)).toBe(true);
    physics.dispose();
  });
});

describe('walking into the hero hotels from Ocean Drive (issue #1573)', () => {
  const sim = new Simulation(CITY_WITH_BASE);
  let seq = 0;
  beforeAll(() => {
    sim.physics.buildZone('miami');
    new BlockoutColliders(d, heroPartsOf(heroes)).build(sim.physics, [mi(120, -680)], 0, 800);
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

  /** Every mass (main block and wings) of a hero as its colliders have them. */
  const masses = (key: string) => {
    const r = record(key);
    return heroColliders(r, footprint(r.buildingId)).filter((s) => s.kind === 'mass').map((s) => s.rings[0]!);
  };
  /** The Brooklyner's pool deck (seated), with its top. */
  const deck = () => {
    const r = record('clevelander');
    const d = heroColliders(r, footprint(r.buildingId)).find((s) => s.kind === 'deck')!;
    return { ring: d.rings[0]!, holes: d.rings.slice(1), top: d.y1 };
  };
  /** Feet below the deck's top over its plan (off the pool): inside its hollow shell. */
  const inDeck = (dk: ReturnType<typeof deck>) => insideRing(dk.ring, me().x, me().z) && !dk.holes.some((h) => insideRing(h, me().x, me().z)) && me().y < dk.top - 0.02;
  /** Heads `yaw` with Space tapped every `every` ticks (0: never), sprinting or not. */
  const hop = (yaw: number, seconds: number, every: number, sprint = false) => {
    for (let i = 0; i < seconds / TICK_DT; i++) {
      const buttons = (sprint ? Buttons.Sprint : 0) | (every && i % every === 0 ? Buttons.Jump : 0);
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw, buttons } satisfies InputCommand, TICK_DT);
    }
  };
  /** Hopping at a wall from (x, z): straight on, then veering either way, as a player does pushing into a corner. */
  const hopAt = (x: number, z: number, yaw: number, sprint: boolean) => {
    put(x, z, 1.5);
    hop(yaw, 0.6, 0);
    hop(yaw, 0.4, 0, sprint);
    hop(yaw, 2.5, 11, sprint);
    hop(yaw + 0.6, 1, 7, sprint);
    hop(yaw - 0.6, 1, 9, sprint);
    hop(yaw, 1, 5, sprint);
  };

  it("can't be squeezed into the Brooklyner by jumping over its deck's low wall from 10th Street (the headless player)", () => {
    // The user's jump: from the 10th Street sidewalk, north-west over the deck's low wall into its corner with the west
    // wing. With the deck and wall stopping short of the wing, the slot between them put the player through the wing's
    // wall into its hollow inside, where the hotel's walls hid all but their legs.
    const inside = masses('clevelander');
    const start = mi(92, -649);
    hopAt(start.x, start.z, Math.PI / 4, false);
    expect(inside.some((m) => insideRing(m, me().x, me().z)), `inside the hotel at ${me().x.toFixed(2)}, ${me().z.toFixed(2)}`).toBe(false);
    expect(inDeck(deck()), `inside the deck at ${me().x.toFixed(2)}, ${me().y.toFixed(2)}, ${me().z.toFixed(2)}`).toBe(false);
  });

  it('lands a jump onto the pool deck from the sidewalk on top of it, never inside it (a jump comes down at its take-off height)', () => {
    // The deck's north side, which has no low wall: hopping south off the sidewalk, over its 0.45 m edge, then on.
    // (Short of the edge, or into its face low, the jump just stops at it: the ledge and autostep don't take 0.45 m.)
    const dk = deck();
    const start = mi(105, -683.3);
    put(start.x, start.z);
    let under = '';
    for (let i = 0; i < 2.5 / TICK_DT; i++) {
      sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: -1, yaw: Math.PI, buttons: Buttons.Sprint | (i === 5 ? Buttons.Jump : 0) } satisfies InputCommand, TICK_DT);
      if (!under && inDeck(dk) && (sim.players.get(1)!.move ?? 0) === 0) under = `${me().x.toFixed(2)}, ${me().y.toFixed(2)}, ${me().z.toFixed(2)}`;
    }
    expect(under, 'stood inside the deck').toBe('');
    expect(insideRing(dk.ring, me().x, me().z), `got onto the deck: ${me().x - 4500}, ${me().y}, ${me().z + 8188}`).toBe(true);
    expect(me().y).toBeCloseTo(dk.top, 2);
  });

  it("finds no way into the Brooklyner hopping round either end of its deck's west side", () => {
    const inside = masses('clevelander');
    const dk = deck();
    const ends: string[] = [];
    // Both ends of the slot that was there: the 10th Street corner and the notch under the north building.
    for (const [cx, cz] of [[88.5, -651], [94, -679]] as const) {
      for (let dx = -2.5; dx <= 2.5; dx += 1) {
        for (let dz = -2.5; dz <= 2.5; dz += 1) {
          const at = mi(cx + dx, cz + dz);
          // Starting clear of the walls (a body put down overlapping one is past it already).
          if (inside.some((m) => insideRing(m, at.x, at.z) || ringGap(m, at.x, at.z) < 0.5)) continue;
          for (let k = 0; k < 8; k++) {
            hopAt(at.x, at.z, (k / 8) * Math.PI * 2, k % 2 === 1);
            if (inside.some((m) => insideRing(m, me().x, me().z)) || inDeck(dk)) ends.push(`from ${at.x.toFixed(1)}, ${at.z.toFixed(1)} heading ${k}: ${me().x.toFixed(2)}, ${me().z.toFixed(2)}`);
          }
        }
      }
    }
    expect(ends).toEqual([]);
  });

  it("climbs the Brooklyner's deck steps from Ocean Drive's sidewalk and stands on the pool deck", () => {
    const deck = record('clevelander').site!.find((s) => s.type === 'deck')!;
    const h = deck.type === 'deck' ? deck.h! : 0;
    // On the sidewalk east of the deck's Ocean Drive steps, walking straight up them (square to the gap in its wall:
    // the gap is 3.6 m wide, and a heading across it walks into the wall's end instead).
    const flight = record('clevelander').site!.find((s) => s.type === 'steps')!;
    const [[ax, az], [bx, bz]] = flight.type === 'steps' ? flight.points : [[0, 0], [0, 0]];
    const [cx, cz] = [(ax + bx) / 2, (az + bz) / 2];
    const len = Math.hypot(bx - ax, bz - az);
    // The gap's normal toward the street (east, +x).
    const [nx, nz] = ((bz - az) / len > 0 ? [(bz - az) / len, -(bx - ax) / len] : [-(bz - az) / len, (bx - ax) / len]) as [number, number];
    put(cx + nx * 6, cz + nz * 6);
    walk(toward(cx - nx * 3, cz - nz * 3), 3);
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
