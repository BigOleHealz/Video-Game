import { beforeAll, describe, expect, it } from 'vitest';
import { CITY, initPhysics, MAINLAND, VENDOR } from '@game/shared';
import { Room } from './room';

/** Minutes of simulated world in one test: a few seconds here, about twice that on a CI runner. */
const LONG_SIM = 20_000;

beforeAll(() => initPhysics());

type Errand = { errand?: number; route?: number[]; dwellUntil?: number; from: number; to: number; s: number; x: number; z: number; yaw: number; fleeUntil: number };

describe('pedestrian routines', () => {
  it('finds a spot on the sidewalk in front of each shop, café and landmark, facing it', () => {
    const room = new Room(CITY, { peds: 0 });
    const { spots, nodes } = room.peds;
    expect(spots.length).toBeGreaterThan(15);
    // (Lantern Park's spots are stops on its walks, not shopfronts: the next test.)
    for (const spot of spots.filter((s) => !s.building.startsWith('lantern-park-'))) {
      const b = CITY.buildings.find((o) => o.id === spot.building)!;
      const a = nodes[spot.from]!;
      const n = nodes[spot.to]!;
      expect(a.edges.some((e) => e.to === spot.to && e.cross === undefined)).toBe(true);
      const len = Math.hypot(n.x - a.x, n.z - a.z);
      const x = a.x + ((n.x - a.x) / len) * spot.s;
      const z = a.z + ((n.z - a.z) / len) * spot.s;
      // Close to the face, and looking at it (forward is -Z rotated by yaw).
      const gap = Math.hypot(Math.max(0, Math.abs(x - b.x) - b.w / 2), Math.max(0, Math.abs(z - b.z) - b.d / 2));
      expect(gap).toBeLessThan(9);
      const fx = -Math.sin(spot.yaw);
      const fz = -Math.cos(spot.yaw);
      expect(fx * (b.x - x) + fz * (b.z - z)).toBeGreaterThan(0);
    }
  });

  it("walks Lantern Park: stops at its fountain, sculpture, pergola, cart and overlook, and a vendor at the cart", () => {
    const room = new Room(CITY, { peds: 0 });
    room.peds.populate();
    const park = room.peds.spots.filter((s) => s.building.startsWith('lantern-park-'));
    expect(new Set(park.map((s) => s.building))).toEqual(new Set(['lantern-park-fountain', 'lantern-park-sculpture', 'lantern-park-pergola', 'lantern-park-cart', 'lantern-park-overlook']));
    for (const s of park) expect(room.peds.nodes[s.from]!.edges.some((e) => e.to === s.to)).toBe(true);
    const vendor = [...room.peds.peds.values()].find((p) => Math.hypot(p.x - VENDOR.x, p.z - VENDOR.z) < 0.01);
    expect(vendor).toBeDefined();
    room.dispose();
  });

  it('people go on errands: they walk to a shopfront, stop there facing it for a while, then move on', () => {
    const room = new Room(MAINLAND, { peds: 16 });
    const people = () => [...room.peds.peds.values()] as unknown as Errand[];
    const lingered = new Set<number>();
    const stopped = new Map<number, number>();
    let most = 0;
    for (let t = 0; t < 30 * 180; t++) {
      room.step();
      let now = 0;
      for (const p of people()) {
        if (p.dwellUntil === undefined) {
          stopped.delete((p as unknown as { id: number }).id);
          continue;
        }
        now++;
        const id = (p as unknown as { id: number }).id;
        lingered.add(id);
        // Standing still at the spot, facing the shop.
        const spot = room.peds.spots[p.errand!]!;
        expect([p.from, p.to, p.s, p.yaw]).toEqual([spot.from, spot.to, spot.s, spot.yaw]);
        stopped.set(id, (stopped.get(id) ?? 0) + 1);
      }
      most = Math.max(most, now);
    }
    // A good share of the crowd runs errands, a few at a time, and nobody stands there for good (30 s at most).
    expect(lingered.size).toBeGreaterThan(5);
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThan(16);
    for (const ticks of stopped.values()) expect(ticks).toBeLessThanOrEqual(30 * 30);
  }, LONG_SIM);

  it('drops the errand and runs when frightened', () => {
    const room = new Room(MAINLAND, { peds: 16 });
    let shopper: Errand | undefined;
    for (let t = 0; t < 30 * 120 && !shopper; t++) {
      room.step();
      shopper = ([...room.peds.peds.values()] as unknown as Errand[]).find((p) => p.dwellUntil !== undefined);
    }
    expect(shopper).toBeDefined();
    const at = { x: shopper!.x, z: shopper!.z };
    room.peds.alarm(at.x, at.z, 30, room.tick);
    room.step();
    room.step();
    // Someone who freezes with fear stays put until the cower passes, then runs like the rest.
    for (let t = 0; t < 30 * 15 && (shopper as unknown as { cowerUntil?: number }).cowerUntil; t++) room.step();
    room.step();
    expect(shopper!.dwellUntil).toBeUndefined();
    expect(shopper!.errand).toBeUndefined();
    let far = 0;
    for (let t = 0; t < 30 * 4; t++) {
      room.step();
      far = Math.max(far, Math.hypot(shopper!.x - at.x, shopper!.z - at.z));
    }
    expect(far).toBeGreaterThan(5);
  }, LONG_SIM);
});
