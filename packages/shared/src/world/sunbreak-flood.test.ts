import { beforeAll, describe, expect, it } from 'vitest';
import { checkFall, stepFall } from '../fall';
import type { InputCommand } from '../input';
import { Buttons, createPlayerState, MoveMode } from '../movement';
import { initPhysics, PhysicsWorld } from '../physics';
import { startSwimming, stepSwim, SWIM_DRAFT, SWIM_REST_Y, wadeIntoSwim, type SwimWorld } from '../swim';
import { WATER_LEVEL } from '../water';
import { cayInland, cayNaturalHeight, PALM_CAY } from './cays';
import { CITY } from './city';
import { sunbreakStone, sunbreakWadeFloor } from './sunbreak';
import {
  FLOOD_FLOOR, FLOOD_ROOF, inSunbreakFlood, sunbreakFlood, sunbreakFloodCarry, sunbreakFloodDark, sunbreakFloodPocketAt, sunbreakSumpDip,
} from './sunbreak-flood';

beforeAll(() => initPhysics());

const ground = (x: number, z: number) => cayNaturalHeight(PALM_CAY, x, z);
const TICK = 1 / 30;

/** The graph as adjacency lists. */
function graphOf(): Map<number, number[]> {
  const g = new Map<number, number[]>();
  for (const [a, b] of sunbreakFlood().edges) {
    (g.get(a) ?? g.set(a, []).get(a)!).push(b);
    (g.get(b) ?? g.set(b, []).get(b)!).push(a);
  }
  return g;
}

function path(from: number, to: number): number[] {
  const g = graphOf();
  const prev = new Map<number, number>([[from, -1]]);
  const queue = [from];
  for (let q = 0; q < queue.length && !prev.has(to); q++) {
    for (const m of g.get(queue[q]!) ?? []) {
      if (prev.has(m)) continue;
      prev.set(m, queue[q]!);
      queue.push(m);
    }
  }
  const out = [to];
  while (prev.get(out[0]!)! >= 0) out.unshift(prev.get(out[0]!)!);
  return out;
}

describe("the Sunbreak Caves' flooded level", () => {
  it('has big caverns, sumps down from the labyrinth, air pockets, dead ends and loops, all joined up', () => {
    const f = sunbreakFlood();
    expect(f.caverns.length).toBeGreaterThanOrEqual(4);
    for (const c of f.caverns) {
      const main = f.lobes.find((l) => l.node === c)!;
      expect(main.rx).toBeGreaterThanOrEqual(9);
      // From its silt floor to the top of its roof.
      expect(main.y + main.ry - main.floor).toBeGreaterThan(9);
    }
    expect(f.sumps.length).toBeGreaterThanOrEqual(3);
    expect(f.pockets.length).toBe(2);
    expect(f.deadEnds.length).toBeGreaterThanOrEqual(4);
    // One piece, with loops.
    const g = graphOf();
    const seen = new Set([0]);
    const queue = [0];
    for (let q = 0; q < queue.length; q++) for (const m of g.get(queue[q]!) ?? []) if (!seen.has(m) && seen.add(m)) queue.push(m);
    expect(seen.size).toBe(f.nodes.length);
    expect(f.edges.length).toBeGreaterThan(f.nodes.length - 1);
  });

  it('is open water along every tunnel and in every cavern, with rock over it under the labyrinth and inside the coast', () => {
    const f = sunbreakFlood();
    const shafts = new Set(f.sumps.flatMap((s) => [s.footNode - 1, s.footNode]));
    for (const [a, b] of f.edges) {
      const [na, nb] = [f.nodes[a]!, f.nodes[b]!];
      for (let t = 0; t <= 1; t += 0.05) {
        const [x, y, z] = [na.x + (nb.x - na.x) * t, na.y + (nb.y - na.y) * t, na.z + (nb.z - na.z) * t];
        const at = `${a}-${b} at ${t.toFixed(2)}`;
        expect(sunbreakStone(x, y, z, ground(x, z)), at).toBeGreaterThan(0.3);
        if (y < WATER_LEVEL - 1.5) expect(inSunbreakFlood(x, y, z), at).toBe(true);
        expect(y, at).toBeGreaterThan(FLOOD_FLOOR);
        if (shafts.has(a) && shafts.has(b)) continue;
        const r = na.r + (nb.r - na.r) * t;
        expect(y + r, at).toBeLessThan(FLOOD_ROOF + 0.05);
        expect(cayInland(PALM_CAY, x, z), at).toBeGreaterThan(r + 4);
      }
    }
    // The rock right over a cavern's roof is stone, and so is the ground's underside far over it.
    for (const c of f.caverns) {
      const l = f.lobes.find((q) => q.node === c)!;
      expect(sunbreakStone(l.x + 3, FLOOD_ROOF + 1.2, l.z + 3, ground(l.x + 3, l.z + 3)), `over cavern ${c}`).toBeLessThan(0);
      expect(sunbreakStone(l.x, l.floor + 2, l.z, ground(l.x, l.z)), `in cavern ${c}`).toBeGreaterThan(0.5);
    }
  });

  it('carries a diver out of breath from anywhere to air, holds air under the pockets, and is dark but by the sumps', () => {
    const f = sunbreakFlood();
    const air = new Set([...f.sumps.map((s) => s.footNode - 1), ...f.pockets.map((p) => p.node)].map((n) => f.nodes[n]!));
    for (const [i, start] of f.nodes.entries()) {
      let p = { ...start };
      let reached = air.has(start);
      for (let k = 0; k < 6000 && !reached; k++) {
        const t = sunbreakFloodCarry(p.x, p.y, p.z);
        const d = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z);
        if (air.has(t) && d < 0.4) reached = true;
        const step = Math.min(d, 0.3);
        if (d > 1e-6) p = { ...p, x: p.x + ((t.x - p.x) / d) * step, y: p.y + ((t.y - p.y) / d) * step, z: p.z + ((t.z - p.z) / d) * step };
      }
      expect(reached, `node ${i}`).toBe(true);
    }
    for (const p of f.pockets) {
      expect(sunbreakFloodPocketAt(p.x, p.surface + 0.5, p.z)).toBe(p);
      expect(sunbreakStone(p.x, p.surface + 0.8, p.z, ground(p.x, p.z)), 'air over the pocket').toBeGreaterThan(0.3);
    }
    const deep = f.nodes[f.caverns[0]!]!;
    expect(sunbreakFloodDark(deep.x, deep.y, deep.z)).toBe(1);
    expect(sunbreakFloodDark(0, -5, 0)).toBe(0);
    // Just under a sump's surface the gallery's light still reaches (the whole world mustn't black out at its lip).
    const s = f.sumps[0]!;
    expect(sunbreakFloodDark(s.x, WATER_LEVEL - 0.4, s.z)).toBeLessThan(0.1);
  });

  it('lets a walker wade down a sump into the water, and dive it to a cavern and back up out of it', () => {
    const f = sunbreakFlood();
    const physics = new PhysicsWorld(CITY);
    const world: SwimWorld = { physics, lands: CITY.lands, ladders: [], hulls: () => [] };
    const s = f.sumps[0]!;
    // The funnel: a walker's floor dips under swimming depth before the shaft.
    const inner = sunbreakWadeFloor(s.x + s.shaft + 0.1, s.z)!;
    expect(sunbreakSumpDip(s.x + s.rim - 0.1, s.z)).toBeGreaterThan(SWIM_REST_Y);
    expect(sunbreakWadeFloor(s.x, s.z)!).toBeLessThan(s.foot);
    const p = createPlayerState(s.x + s.shaft + 0.1, s.z);
    p.y = Math.min(inner, SWIM_REST_Y - 0.05);
    physics.addCharacter(1, p.x, p.y, p.z);
    expect(wadeIntoSwim(p, CITY.lands)).toBe(true);
    expect(p.mode).toBe(MoveMode.Swim);
    // One who steps off into the shaft meets the water and swims too.
    const q = createPlayerState(s.x, s.z);
    q.y = s.lip;
    physics.addCharacter(2, q.x, q.y, q.z);
    let swam = false;
    expect(checkFall(2, q, physics)).toBe(true);
    for (let k = 0; k < 90 && !swam; k++) {
      stepFall(2, q, physics, TICK);
      swam = q.mode === MoveMode.Swim;
    }
    expect(swam).toBe(true);

    // Down the shaft and along the tunnels to the nearest cavern, steering at each node in turn.
    const diver = createPlayerState(s.x, s.z);
    diver.scuba = true;
    startSwimming(diver, s.x, s.z);
    physics.addCharacter(3, diver.x, diver.y, diver.z);
    const cavern = f.caverns.map((c) => ({ c, d: path(s.footNode, c).length })).sort((a, b) => a.d - b.d)[0]!.c;
    const route = [s.footNode - 1, ...path(s.footNode, cavern)];
    const swimTo = (nodes: number[]) => {
      for (const n of nodes) {
        const t = f.nodes[n]!;
        let k = 0;
        for (; k < 900; k++) {
          const [dx, dy, dz] = [t.x - diver.x, t.y - (diver.y + SWIM_DRAFT), t.z - diver.z];
          const flat = Math.hypot(dx, dz);
          if (Math.hypot(flat, dy) < Math.max(1.2, t.r * 0.6)) break;
          const input: InputCommand = { seq: k, moveX: 0, moveZ: flat > 0.6 ? -1 : -0.3, yaw: Math.atan2(-dx, -dz), pitch: Math.max(-1.4, Math.min(1.4, Math.atan2(dy, flat))), buttons: flat <= 0.6 ? (dy < 0 ? Buttons.Dive : Buttons.Rise) : 0 };
          stepSwim(3, diver, input, world, TICK);
        }
        expect(k, `reached node ${n} (${t.x.toFixed(1)}, ${t.y.toFixed(1)}, ${t.z.toFixed(1)}) from (${diver.x.toFixed(1)}, ${diver.y.toFixed(1)}, ${diver.z.toFixed(1)})`).toBeLessThan(900);
      }
    };
    swimTo(route);
    expect(diver.y).toBeLessThan(FLOOD_ROOF - 2);
    // And back up the way they came, to the sump's surface.
    swimTo([...route].reverse());
    expect(diver.mode).toBe(MoveMode.Swim);
  }, 60_000);
});
