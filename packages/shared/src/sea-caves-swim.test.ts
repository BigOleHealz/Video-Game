import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { BREATH, SWIM_DRAFT, swimDepth } from './swim';
import { CAVE_NODES, CAVE_OPENINGS, CAVE_POCKETS, cavePocketAt, inCave, type CaveNodeName } from './sea-caves';
import { deepSeabedY } from './water';
import { CITY } from './world/city';

beforeAll(async () => {
  await initPhysics();
});

function diver(at: { x: number; y: number; z: number }, extra: Record<string, unknown> = {}) {
  const sim = new Simulation(CITY);
  sim.setPlayer(1, { x: at.x, y: at.y - SWIM_DRAFT, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, mode: MoveMode.Swim, ...extra });
  let seq = 0;
  const run = (input: (p: ReturnType<typeof get>) => Omit<InputCommand, 'seq'>, ticks: number) => {
    for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input(get()) }, TICK_DT);
    return get();
  };
  const get = () => sim.players.get(1)!;
  return { sim, run, get };
}

/** Stick input that swims toward (x, y, z): faces it, forward, pitched up or down at it. */
const toward = (t: { x: number; y: number; z: number }, sign: number) => (p: { x: number; y: number; z: number }): Omit<InputCommand, 'seq'> => {
  const dx = t.x - p.x;
  const dz = t.z - p.z;
  const dy = t.y - (p.y + SWIM_DRAFT);
  return { moveX: 0, moveZ: -1, yaw: Math.atan2(-dx, -dz), pitch: sign * Math.atan2(dy, Math.hypot(dx, dz)), buttons: 0 };
};

describe('swimming in Blackwater Caves', () => {
  it('swims in through the mouth and along the main passage, under the plateau', () => {
    const route: CaveNodeName[] = ['a1', 'a2', 'a3', 'a4'];
    // Which way pitch goes: try both, keep the one that gets deeper in.
    let best = { z: -Infinity, inside: false, under: 0 };
    for (const sign of [1, -1]) {
      const { sim, run, get } = diver(CAVE_NODES.mouthA, { scuba: true });
      for (const n of route) {
        const t = CAVE_NODES[n];
        for (let i = 0; i < 400; i++) {
          run(toward(t, sign), 1);
          const p = get();
          if (Math.hypot(t.x - p.x, t.y - p.y - SWIM_DRAFT, t.z - p.z) < 1.5) break;
        }
      }
      const p = get();
      if (p.z > best.z) best = { z: p.z, inside: inCave(p.x, p.y + SWIM_DRAFT, p.z), under: deepSeabedY(p.x, p.z) - (p.y + SWIM_DRAFT) };
      sim.dispose();
    }
    expect(best.z).toBeGreaterThan(CAVE_NODES.a4.z - 3);
    expect(best.inside).toBe(true);
    expect(best.under).toBeGreaterThan(10);
  });

  it("can't swim through the tunnel's wall", () => {
    const a = CAVE_NODES.a3;
    const { sim, run } = diver(a, { scuba: true });
    // Hard west from the middle of the passage, for five seconds: stopped by the stone.
    const p = run(() => ({ moveX: -1, moveZ: 0, yaw: 0, buttons: 0 }), 150);
    expect(a.x - p.x).toBeLessThan(a.r + 1);
    expect(inCave(p.x, p.y + SWIM_DRAFT, p.z, 1)).toBe(true);
    sim.dispose();
  });

  it('comes up into an air pocket, floats at its surface and breathes', () => {
    const pocket = CAVE_POCKETS[0]!;
    const { sim, run } = diver({ ...CAVE_NODES.a4, x: pocket.x, z: pocket.z }, { air: 6 });
    let p = run(() => ({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0x0 }), 1);
    // Rise (and keep rising): up the shaft to the pocket's water.
    p = run(() => ({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Rise }), 150);
    expect(cavePocketAt(p.x, p.y + SWIM_DRAFT, p.z)).toBe(pocket);
    expect(Math.abs(p.y - (pocket.surface - SWIM_DRAFT))).toBeLessThan(0.05);
    expect(swimDepth(p)).toBeLessThan(0.1);
    p = run(() => ({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }), 150);
    expect(p.air ?? BREATH).toBe(BREATH);
    sim.dispose();
  });

  it('carries a diver who runs out of breath deep in the cave to air, not into the roof', () => {
    const s = CAVE_NODES.stash;
    const { sim, run } = diver(s, { air: 0.5 });
    const p = run(() => ({ moveX: 0, moveZ: 0, yaw: 0, buttons: 0 }), 60 * 30);
    const pocket = cavePocketAt(p.x, p.y + SWIM_DRAFT, p.z);
    const outside = CAVE_OPENINGS.some((o) => p.z < o.z - 2);
    expect(pocket !== undefined || outside).toBe(true);
    expect(p.air ?? BREATH).toBeGreaterThan(BREATH * 0.5);
    sim.dispose();
  });
});
