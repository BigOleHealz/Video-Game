import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import type { InputCommand } from './input';
import { Buttons } from './movement';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { startSwimming } from './swim';
import { CITY_WITH_BASE } from './world/military';
import { ARCH, ARCH_BOUNDS, ARCH_COLLISION_CELL, archMesh, archRock, archRockAt, BLOWHOLE, TUNNEL } from './sea-arches';
import { ARCH_FLOOR, archToWorld, deepSeabedY, WATER_LEVEL, worldToArch } from './water';

describe('the Arches', () => {
  it('builds a closed-off rock mesh whose faces point out of the stone, small enough for the physics', () => {
    const mesh = archMesh(ARCH_COLLISION_CELL);
    const tris = mesh.indices.length / 3;
    expect(tris).toBeGreaterThan(5000);
    expect(tris).toBeLessThan(60000);
    // Each face's normal agrees with the field's gradient (out of the rock).
    let agree = 0;
    const p = mesh.positions;
    for (let t = 0; t < tris; t++) {
      const [a, b, c] = [mesh.indices[t * 3]!, mesh.indices[t * 3 + 1]!, mesh.indices[t * 3 + 2]!];
      const ex = [p[b * 3]! - p[a * 3]!, p[b * 3 + 1]! - p[a * 3 + 1]!, p[b * 3 + 2]! - p[a * 3 + 2]!];
      const fx = [p[c * 3]! - p[a * 3]!, p[c * 3 + 1]! - p[a * 3 + 1]!, p[c * 3 + 2]! - p[a * 3 + 2]!];
      const n = [ex[1]! * fx[2]! - ex[2]! * fx[1]!, ex[2]! * fx[0]! - ex[0]! * fx[2]!, ex[0]! * fx[1]! - ex[1]! * fx[0]!];
      const cx = (p[a * 3]! + p[b * 3]! + p[c * 3]!) / 3;
      const cy = (p[a * 3 + 1]! + p[b * 3 + 1]! + p[c * 3 + 1]!) / 3;
      const cz = (p[a * 3 + 2]! + p[b * 3 + 2]! + p[c * 3 + 2]!) / 3;
      const len = Math.hypot(n[0]!, n[1]!, n[2]!) || 1;
      const out = { x: cx + (n[0]! / len) * 0.3, y: cy + (n[1]! / len) * 0.3, z: cz + (n[2]! / len) * 0.3 };
      const back = { x: cx - (n[0]! / len) * 0.3, y: cy - (n[1]! / len) * 0.3, z: cz - (n[2]! / len) * 0.3 };
      const at = (q: { x: number; y: number; z: number }) => archRockAt(q.x, q.y, q.z);
      if (at(out) > at(back)) agree++;
    }
    expect(agree / tris).toBeGreaterThan(0.95);
  });

  it('keeps a diver-sized tunnel open all the way from the floor at the nose up and out the back, and a blowhole', () => {
    for (let i = 0; i + 1 < TUNNEL.length; i++) {
      const a = TUNNEL[i]!;
      const b = TUNNEL[i + 1]!;
      for (let t = 0; t <= 1; t += 0.05) {
        const u = a.u + (b.u - a.u) * t;
        const v = a.v + (b.v - a.v) * t;
        const y = a.y + (b.y - a.y) * t;
        // Room for a swimmer (a little over a metre round the line) everywhere along it.
        for (const [du, dy, dv] of [[0, 0, 0], [0, 1, 0], [0, -0.8, 0], [0, 0, 1], [0, 0, -1]] as const) expect(archRock(u + du, y + dy, v + dv), `${u},${y},${v}`).toBeGreaterThan(0);
      }
    }
    // The tunnel is under rock: well inside the spur, there's stone over it.
    const mid = TUNNEL[2]!;
    expect(archRock(mid.u, mid.y + mid.r + 2, mid.v)).toBeLessThan(0);
    // The blowhole is open from the tunnel's roof up through the spur's back.
    for (let y = TUNNEL[2]!.y + 2; y < TUNNEL[2]!.y + 14; y += 1) expect(archRock(BLOWHOLE.u, y, BLOWHOLE.v), `blowhole at ${y}`).toBeGreaterThan(0);
    // The arch has a way through under it.
    expect(archRock(ARCH.u, ARCH_FLOOR + 2.5, ARCH.v)).toBeGreaterThan(0);
    expect(archRock(ARCH.u - Math.sin(ARCH.yaw) * ARCH.span, ARCH_FLOOR + 3, ARCH.v + Math.cos(ARCH.yaw) * ARCH.span)).toBeLessThan(0);
  });

  it('lets the seabed down under the spur, so the tunnel is in open water', () => {
    for (const p of TUNNEL.slice(0, 4)) {
      const w = archToWorld(p.u, p.v);
      expect(deepSeabedY(w.x, w.z)).toBeLessThan(p.y - p.r + 0.6);
    }
    expect(ARCH_BOUNDS.y1).toBeLessThan(WATER_LEVEL - 5);
  });
});

describe('diving the Arches', () => {
  beforeAll(() => initPhysics());

  function diver(u: number, v: number, y: number) {
    const sim = new Simulation(CITY_WITH_BASE);
    const { x, z } = archToWorld(u, v);
    sim.setPlayer(1, { x, y: WATER_LEVEL, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
    const p = sim.players.get(1)!;
    startSwimming(p, x, z);
    p.scuba = true;
    p.y = y;
    let seq = 0;
    const run = (input: Omit<InputCommand, 'seq'>, ticks: number, each?: (q: typeof p) => void) => {
      for (let i = 0; i < ticks; i++) {
        sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
        each?.(sim.players.get(1)!);
      }
      return sim.players.get(1)!;
    };
    return { sim, run };
  }
  const body = (q: { x: number; y: number; z: number }) => Math.min(archRockAt(q.x, q.y + 0.3, q.z), archRockAt(q.x, q.y + 0.9, q.z), archRockAt(q.x, q.y + 1.5, q.z));

  it('swims in at the nose and along the tunnel without passing into the stone', () => {
    const a = TUNNEL[0]!;
    const { sim, run } = diver(a.u + 1, a.v, a.y - 0.6);
    // In: east (toward the plateau, u falling), holding depth.
    const p = run({ moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }, 30 * 6, (q) => expect(body(q), `in the rock at ${q.x.toFixed(1)},${q.y.toFixed(1)},${q.z.toFixed(1)}`).toBeGreaterThan(-0.25));
    const { u } = worldToArch(p.x, p.z);
    expect(u).toBeLessThan(a.u - 8);
    sim.dispose();
  });

  it('holds a diver rising under the tunnel roof below it, and lets them up the blowhole', () => {
    const mid = TUNNEL[1]!;
    const { sim, run } = diver(mid.u, mid.v, mid.y - 0.8);
    let p = run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Rise }, 30 * 3);
    expect(p.y + 1.84).toBeLessThan(mid.y + mid.r + 0.3);
    sim.dispose();
    const up = diver(BLOWHOLE.u, BLOWHOLE.v, TUNNEL[2]!.y - 0.5);
    p = up.run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Rise }, 30 * 8, (q) => expect(body(q)).toBeGreaterThan(-0.25));
    expect(p.y).toBeGreaterThan(TUNNEL[2]!.y + 12);
    up.sim.dispose();
  });

  it('settles a diver coming down onto the back of the spur', () => {
    const { sim, run } = diver(26, 0, WATER_LEVEL - 4);
    const p = run({ moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Dive }, 30 * 10);
    expect(archRockAt(p.x, p.y - 0.4, p.z)).toBeLessThan(0.2);
    expect(body(p)).toBeGreaterThan(-0.25);
    expect(p.y).toBeGreaterThan(ARCH_FLOOR + 10);
    sim.dispose();
  });
});
