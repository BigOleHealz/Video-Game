import { describe, expect, it } from 'vitest';
import { CAVE_BOUNDS, CAVE_COLLISION_CELL, CAVE_EDGES, CAVE_FIND_SPOTS, CAVE_MOUTHS, CAVE_NODES, CAVE_OPENINGS, CAVE_POCKETS, caveBore, caveCarryTarget, caveDark, caveDistanceFromMouth, caveFloorAt, caveMesh, cavePocketAt, caveStone, inCave, STASH_SPOT, type CaveNode, type CaveNodeName } from './sea-caves';
import { deepSeabedY, WATER_LEVEL } from './water';

const node = (n: CaveNodeName) => CAVE_NODES[n];
const nearMouth = (x: number, z: number) => CAVE_OPENINGS.some((o) => Math.hypot(x - o.x, z - o.z) < 12);

describe('Blackwater Caves', () => {
  it('is open water along every bore, and under the seabed away from the mouths', () => {
    for (const [a, b] of CAVE_EDGES) {
      for (let t = 0; t <= 1; t += 0.05) {
        const p = { x: node(a).x + (node(b).x - node(a).x) * t, y: node(a).y + (node(b).y - node(a).y) * t, z: node(a).z + (node(b).z - node(a).z) * t };
        expect(caveStone(p.x, p.y, p.z), `${a}-${b} at ${t.toFixed(2)}`).toBeGreaterThan(0.3);
        if (!nearMouth(p.x, p.z)) expect(inCave(p.x, p.y, p.z), `${a}-${b} in cave`).toBe(true);
      }
    }
  });

  it('keeps a roof of plateau stone over every tunnel, except at its mouths', () => {
    for (const [a, b] of CAVE_EDGES) {
      for (let t = 0; t <= 1; t += 0.05) {
        const x = node(a).x + (node(b).x - node(a).x) * t;
        const z = node(a).z + (node(b).z - node(a).z) * t;
        if (nearMouth(x, z)) continue;
        const r = node(a).r + (node(b).r - node(a).r) * t;
        const y = node(a).y + (node(b).y - node(a).y) * t;
        expect(deepSeabedY(x, z) - (y + r), `${a}-${b}`).toBeGreaterThan(3);
      }
    }
  });

  it('opens each mouth in the wall into the open sea', () => {
    for (const m of CAVE_MOUTHS) {
      const n = node(m);
      // Out past the mouth node there's no stone overhead: open sea.
      expect(deepSeabedY(n.x, n.z)).toBeLessThan(n.y - 1);
      expect(caveStone(n.x, n.y + 6, n.z)).toBeGreaterThan(0);
    }
  });

  it('holds a pocket of air under each dome, with stone over it', () => {
    for (const p of CAVE_POCKETS) {
      // The head's room over the water, and stone over the dome.
      expect(caveStone(p.x, p.surface + 1, p.z)).toBeGreaterThan(0);
      expect(caveStone(p.x, p.surface + 5, p.z)).toBeLessThan(0);
      expect(deepSeabedY(p.x, p.z) - (p.surface + 3)).toBeGreaterThan(3);
      expect(cavePocketAt(p.x, p.surface - 1, p.z)).toBe(p);
      expect(cavePocketAt(p.x, p.surface - 6, p.z)).toBe(p);
      expect(cavePocketAt(p.x + 10, p.surface - 1, p.z)).toBeUndefined();
    }
  });

  it('reaches every node from the mouths', () => {
    for (const n of Object.keys(CAVE_NODES) as CaveNodeName[]) expect(caveDistanceFromMouth(n), n).toBeLessThan(200);
    expect(caveDistanceFromMouth('stash')).toBeGreaterThan(90);
  });

  it('carries a breathless diver from anywhere in the cave to air, along the tunnels', () => {
    const air = new Set<CaveNode>(['mouthA', 'mouthB', 'p1', 'p2'].map((n) => node(n as CaveNodeName)));
    for (const start of ['stash', 'd3', 's3', 'l2', 'a5'] as CaveNodeName[]) {
      let p: CaveNode = { ...node(start) };
      let reached = false;
      for (let i = 0; i < 3000 && !reached; i++) {
        const t = caveCarryTarget(p.x, p.y, p.z);
        const d = Math.hypot(t.x - p.x, t.y - p.y, t.z - p.z);
        if (air.has(t) && d < 0.3) reached = true;
        const step = Math.min(d, 0.25);
        if (d > 1e-6) p = { ...p, x: p.x + ((t.x - p.x) / d) * step, y: p.y + ((t.y - p.y) / d) * step, z: p.z + ((t.z - p.z) / d) * step };
      }
      expect(reached, start).toBe(true);
    }
  });

  it('is dark well in and light at the mouths', () => {
    expect(caveDark(node('stash').x, node('stash').y, node('stash').z)).toBe(1);
    expect(caveDark(node('mouthA').x, node('mouthA').y, node('mouthA').z)).toBe(0);
    expect(caveDark(0, -5, 0)).toBe(0);
  });

  it('has a floor for the stash and the finds', () => {
    const y = caveFloorAt(STASH_SPOT.x, STASH_SPOT.z, node('stash').y);
    expect(y).toBeLessThan(node('stash').y);
    expect(y).toBeGreaterThan(node('stash').y - 5);
    for (const f of CAVE_FIND_SPOTS) {
      const fy = caveFloorAt(f.x, f.z, node(f.near).y);
      expect(fy).toBeGreaterThan(node(f.near).y - node(f.near).r - 1.5);
    }
  });

  it('meshes the tunnels with faces looking out of the stone, and keeps the mesh small', () => {
    const mesh = caveMesh(CAVE_COLLISION_CELL);
    const tris = mesh.indices.length / 3;
    expect(tris).toBeGreaterThan(5000);
    expect(tris).toBeLessThan(60000);
    let right = 0;
    let checked = 0;
    const p = mesh.positions;
    for (let t = 0; t < tris; t += 37) {
      const [a, b, c] = [mesh.indices[t * 3]!, mesh.indices[t * 3 + 1]!, mesh.indices[t * 3 + 2]!];
      const ax = p[a * 3]!, ay = p[a * 3 + 1]!, az = p[a * 3 + 2]!;
      const ux = p[b * 3]! - ax, uy = p[b * 3 + 1]! - ay, uz = p[b * 3 + 2]! - az;
      const vx = p[c * 3]! - ax, vy = p[c * 3 + 1]! - ay, vz = p[c * 3 + 2]! - az;
      const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-6) continue;
      const cx = (ax + p[b * 3]! + p[c * 3]!) / 3, cy = (ay + p[b * 3 + 1]! + p[c * 3 + 1]!) / 3, cz = (az + p[b * 3 + 2]! + p[c * 3 + 2]!) / 3;
      const s = 0.3 / len;
      checked++;
      if (caveStone(cx + nx * s, cy + ny * s, cz + nz * s) > caveStone(cx - nx * s, cy - ny * s, cz - nz * s)) right++;
    }
    expect(right / checked).toBeGreaterThan(0.95);
  });

  it('stays inside its bounds', () => {
    for (const n of Object.values(CAVE_NODES)) {
      expect(n.x - n.r).toBeGreaterThan(CAVE_BOUNDS.x0 + 2);
      expect(n.x + n.r).toBeLessThan(CAVE_BOUNDS.x1 - 2);
      expect(n.z - n.r).toBeGreaterThan(CAVE_BOUNDS.z0 + 2);
      expect(n.z + n.r).toBeLessThan(CAVE_BOUNDS.z1 - 2);
      expect(n.y - n.r).toBeGreaterThan(CAVE_BOUNDS.y0 + 2);
    }
    expect(caveBore(CAVE_BOUNDS.x0, WATER_LEVEL - 20, CAVE_BOUNDS.z0)).toBeGreaterThan(3);
  });
});
