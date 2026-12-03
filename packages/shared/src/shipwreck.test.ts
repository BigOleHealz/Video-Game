import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { Buttons } from './movement';
import { initPhysics } from './physics';
import {
  BRIDGE_TOP,
  BRIDGE_WINDOWS,
  BULKHEAD_HOLE,
  COMPANIONWAY,
  DECK_A_TOP,
  HATCHES,
  HOUSE,
  insideWreck,
  shelteredInWreck,
  MAIN_DECK,
  PLACED_WRECK_BOXES,
  sectionToWorld,
  STAIRWELL,
  TANK_TOP,
  WRECK_BOXES,
  WRECK_REACH,
  WRECK_SECTIONS,
  wreckCeilingY,
  wreckFloorY,
} from './shipwreck';
import { Simulation } from './sim';
import { startSwimming, SWIM_HEIGHT } from './swim';
import { DEEP_WRECK_SITE, deepSeabedY, WATER_LEVEL } from './water';
import { CITY_WITH_BASE } from './world/military';

beforeAll(() => initPhysics());

const [bow, stern] = WRECK_SECTIONS as [(typeof WRECK_SECTIONS)[number], (typeof WRECK_SECTIONS)[number]];
const at = (s: typeof bow, u: number, v: number, y: number) => sectionToWorld(s, u, v, y);

/** A scuba diver dropped at (x, y, z) in a city room, steered by `to`: swim toward a point, rising or diving to its height. */
function diver(x: number, y: number, z: number) {
  const sim = new Simulation(CITY_WITH_BASE);
  sim.setPlayer(1, { x, y: WATER_LEVEL, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
  const p = sim.players.get(1)!;
  startSwimming(p, x, z);
  p.scuba = true;
  p.y = y;
  let seq = 0;
  /** Every tick the body (a few points through the capsule) must be clear of the steel. */
  const clear = () => {
    const q = sim.players.get(1)!;
    for (const h of [0.1, 0.9, 1.7]) {
      for (const [dx, dz] of [[0, 0], [0.2, 0], [-0.2, 0], [0, 0.2], [0, -0.2]] as const) {
        expect(insideWreck(q.x + dx, q.y + h, q.z + dz), `body in the wreck at ${q.x.toFixed(2)},${(q.y + h).toFixed(2)},${q.z.toFixed(2)}`).toBe(false);
      }
    }
  };
  const to = (target: { x: number; y?: number; z: number }, ticks: number, buttons = 0) => {
    for (let i = 0; i < ticks; i++) {
      const q = sim.players.get(1)!;
      const dx = target.x - q.x;
      const dz = target.z - q.z;
      const d = Math.hypot(dx, dz);
      const move = d > 0.15 ? Math.min(1, d) : 0;
      let b = buttons;
      if (target.y !== undefined) b |= q.y < target.y - 0.1 ? Buttons.Rise : q.y > target.y + 0.1 ? Buttons.Dive : 0;
      sim.applyInput(1, { seq: ++seq, moveX: d > 0 ? (dx / d) * move : 0, moveZ: d > 0 ? (dz / d) * move : 0, yaw: 0, buttons: b }, TICK_DT);
      clear();
    }
    return sim.players.get(1)!;
  };
  return { sim, to };
}

describe('the shipwreck', () => {
  it('lies inside its reserved spot, settled into the sand and well under the boats', () => {
    expect(Math.hypot(WRECK_REACH.x - DEEP_WRECK_SITE.x, WRECK_REACH.z - DEEP_WRECK_SITE.z)).toBeLessThan(1e-9);
    expect(WRECK_REACH.radius).toBeLessThan(DEEP_WRECK_SITE.radius);
    for (const b of PLACED_WRECK_BOXES) expect(b.top).toBeLessThan(WATER_LEVEL - 25);
    for (const s of WRECK_SECTIONS) {
      const mid = at(s, (s.from + s.to) / 2, 0, 0);
      const sand = deepSeabedY(mid.x, mid.z);
      // The keel under the sand, the holds' floor about level with it.
      expect(s.y).toBeLessThan(sand - 1);
      expect(s.y + TANK_TOP).toBeGreaterThan(sand - 0.4);
      expect(s.y + TANK_TOP).toBeLessThan(sand + 0.4);
    }
  });

  it('has doorways and openings a diver fits through', () => {
    const fits = SWIM_HEIGHT + 0.25;
    expect(BULKHEAD_HOLE.y1 - BULKHEAD_HOLE.y0).toBeGreaterThan(fits);
    expect(DECK_A_TOP - 0.3 - MAIN_DECK).toBeGreaterThan(fits);
    expect(BRIDGE_TOP - 0.3 - DECK_A_TOP).toBeGreaterThan(fits);
    for (const h of [...HATCHES, COMPANIONWAY, STAIRWELL]) expect(Math.min(h.u1 - h.u0, h.v1 - h.v0)).toBeGreaterThan(1.5);
    expect(WRECK_BOXES.every((b) => b.u1 > b.u0 && b.v1 > b.v0 && b.y1 > b.y0)).toBe(true);
  });

  it('finds floors and deckheads only at the wreck', () => {
    const hold = at(bow, 0, 4, TANK_TOP + 1);
    expect(wreckFloorY(hold.x, hold.z, hold.y)).toBeCloseTo(bow.y + TANK_TOP, 5);
    expect(wreckCeilingY(hold.x, hold.z, hold.y)).toBeCloseTo(bow.y + MAIN_DECK - 0.3, 5);
    // Under the aft hatch there's nothing overhead.
    const hatch = at(bow, -1, 0, TANK_TOP + 1);
    expect(wreckCeilingY(hatch.x, hatch.z, hatch.y)).toBe(Infinity);
    expect(wreckFloorY(DEEP_WRECK_SITE.x + 80, DEEP_WRECK_SITE.z, 0)).toBe(-Infinity);
    expect(wreckCeilingY(DEEP_WRECK_SITE.x + 80, DEEP_WRECK_SITE.z, -100)).toBe(Infinity);
  });

  it('lets a diver swim in through the break, through the torn bulkhead, and up out of the forward hatch', () => {
    const start = at(bow, -10, 0, TANK_TOP + 0.3);
    const { sim, to } = diver(start.x, start.y, start.z);
    // In through the open end of the aft hold, low along its floor.
    let p = to(at(bow, -2, 0, TANK_TOP + 0.1), 30 * 6);
    // Feet on the tank top.
    expect(p.y).toBeGreaterThan(bow.y + TANK_TOP);
    expect(p.y).toBeLessThan(bow.y + TANK_TOP + 0.2);
    // Through the hole in the bulkhead into the forward hold, and over under its hatch.
    to(at(bow, 2.5, 0, TANK_TOP + 0.1), 30 * 4);
    p = to(at(bow, 9, 0, TANK_TOP + 0.1), 30 * 5);
    const inHold = at(bow, 9, 0, 0);
    expect(Math.hypot(p.x - inHold.x, p.z - inHold.z)).toBeLessThan(0.5);
    // Up through the hatch, clear of the deck.
    p = to(at(bow, 9, 0, MAIN_DECK + 3), 30 * 6);
    expect(p.y).toBeGreaterThan(bow.y + MAIN_DECK + 2);
    sim.dispose();
  });

  it('keeps a diver out of the hull sides and under the deck', () => {
    // Low alongside, swimming straight in at the side: stopped by the shell.
    const side = at(bow, 0, -9, TANK_TOP + 1);
    const { sim, to } = diver(side.x, side.y, side.z);
    let p = to(at(bow, 0, 0, TANK_TOP + 1), 30 * 6);
    const centre = at(bow, 0, 0, 0);
    expect(Math.hypot(p.x - centre.x, p.z - centre.z)).toBeGreaterThan(5);
    // Inside the aft hold under the deck (not the hatch): rising stops with the head under it.
    sim.players.get(1)!.y = bow.y + TANK_TOP + 0.1;
    const under = at(bow, -5.2, -4, 0);
    Object.assign(sim.players.get(1)!, { x: under.x, z: under.z });
    sim.physics.placeCharacter(1, under.x, bow.y + TANK_TOP + 0.1, under.z);
    p = to({ x: under.x, z: under.z, y: bow.y + MAIN_DECK + 4 }, 30 * 5);
    expect(p.y + SWIM_HEIGHT).toBeLessThan(bow.y + MAIN_DECK - 0.3);
    expect(p.y + SWIM_HEIGHT).toBeGreaterThan(bow.y + MAIN_DECK - 0.5);
    sim.dispose();
  });

  it('lets a diver go from the engine room up through the deckhouse to the bridge and out of its door', () => {
    const start = at(stern, -4, 2.2, TANK_TOP + 0.3);
    const { sim, to } = diver(start.x, start.y, start.z);
    // In through the break, along the starboard side of the engine, under the companionway.
    to(at(stern, -10, 2.2, TANK_TOP + 0.3), 30 * 4);
    to(at(stern, (COMPANIONWAY.u0 + COMPANIONWAY.u1) / 2, (COMPANIONWAY.v0 + COMPANIONWAY.v1) / 2, TANK_TOP + 0.3), 30 * 4);
    // Up into deck A.
    let p = to(at(stern, (COMPANIONWAY.u0 + COMPANIONWAY.u1) / 2, (COMPANIONWAY.v0 + COMPANIONWAY.v1) / 2, MAIN_DECK + 0.1), 30 * 4);
    expect(p.y).toBeGreaterThan(stern.y + MAIN_DECK);
    expect(p.y).toBeLessThan(stern.y + MAIN_DECK + 0.2);
    // Across to the stairwell and up to the bridge.
    to(at(stern, -19, 0, MAIN_DECK + 0.1), 30 * 3);
    to(at(stern, (STAIRWELL.u0 + STAIRWELL.u1) / 2, (STAIRWELL.v0 + STAIRWELL.v1) / 2, MAIN_DECK + 0.1), 30 * 3);
    p = to(at(stern, (STAIRWELL.u0 + STAIRWELL.u1) / 2, (STAIRWELL.v0 + STAIRWELL.v1) / 2, DECK_A_TOP + 0.1), 30 * 3);
    expect(p.y).toBeGreaterThan(stern.y + DECK_A_TOP);
    // Out through the port door onto the open water beside the bridge.
    to(at(stern, -16.4, -2.5, DECK_A_TOP + 0.1), 30 * 3);
    p = to(at(stern, -16.4, -8, DECK_A_TOP + 0.1), 30 * 3);
    const outside = at(stern, -16.4, -8, 0);
    expect(Math.hypot(p.x - outside.x, p.z - outside.z)).toBeLessThan(0.5);
    expect(HOUSE.v0).toBeGreaterThan(-8);
    sim.dispose();
  });
  it('lets a diver swim out of the bridge through its open front windows and back in, and not through the console bay', () => {
    for (const w of BRIDGE_WINDOWS) {
      const v = (w.v0 + w.v1) / 2;
      const start = at(stern, -16.5, v, DECK_A_TOP + 0.1);
      const { sim, to } = diver(start.x, start.y, start.z);
      // On the bridge, under its roof: sheltered from sharks.
      expect(shelteredInWreck(start.x, start.y, start.z)).toBe(true);
      // Forward, over the sill and out through the window over the foredeck.
      let p = to(at(stern, -11, v, DECK_A_TOP + 0.4), 30 * 5);
      const out = at(stern, -11, v, 0);
      expect(Math.hypot(p.x - out.x, p.z - out.z)).toBeLessThan(0.5);
      // And back in.
      p = to(at(stern, -16.5, v, DECK_A_TOP + 0.4), 30 * 5);
      expect(Math.hypot(p.x - start.x, p.z - start.z)).toBeLessThan(0.5);
      sim.dispose();
    }
    // The middle window, over the console, is still too low to get through.
    const mid = at(stern, -16.5, 0.3, DECK_A_TOP + 0.1);
    const { sim, to } = diver(mid.x, mid.y, mid.z);
    const p = to(at(stern, -11, 0.3, DECK_A_TOP + 0.4), 30 * 5);
    const { u } = (() => {
      const dx = p.x - stern.x;
      const dz = p.z - stern.z;
      return { u: dx * Math.cos(stern.yaw) - dz * Math.sin(stern.yaw) };
    })();
    expect(u).toBeLessThan(HOUSE.u1);
    sim.dispose();
  });
});
