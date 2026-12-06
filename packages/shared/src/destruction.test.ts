import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from './constants';
import { Destruction, fracture, ownDrawn, RUBBLE_HEIGHT } from './destruction';
import { facadeOutward } from './walk-in';
import { CITY } from './world/city';
import { sides } from './world/kit-plan';
import { initPhysics } from './physics';
import { Predictor } from './prediction';
import { Simulation } from './sim';
import { MAINLAND } from './world/mainland';
import type { InputCommand } from './input';

beforeAll(() => initPhysics());

const cafe = MAINLAND.buildings.find((b) => b.id === 'cafe')!;

describe('fracture', () => {
  it('splits the café into wall panels and roof tiles that stay inside its footprint', () => {
    const chunks = fracture(cafe, 0, MAINLAND);
    // One panel per kit facade module per storey (about 2.5 m), plus the roof tiles.
    expect(chunks.length).toBeGreaterThanOrEqual(50);
    for (const c of chunks) {
      expect(c.x - c.hx).toBeGreaterThanOrEqual(cafe.x - cafe.w / 2 - 1e-9);
      expect(c.x + c.hx).toBeLessThanOrEqual(cafe.x + cafe.w / 2 + 1e-9);
      expect(c.z - c.hz).toBeGreaterThanOrEqual(cafe.z - cafe.d / 2 - 1e-9);
      expect(c.z + c.hz).toBeLessThanOrEqual(cafe.z + cafe.d / 2 + 1e-9);
      expect(c.y + c.hy).toBeLessThanOrEqual(cafe.h + 1e-9);
    }
    // Same input, same chunks: the ids are the network ids.
    expect(fracture(cafe, 0, MAINLAND)).toEqual(chunks);
  });

  it('gives every walk-in building at least one open street door, clear of chunks', () => {
    const d = new Destruction(CITY);
    expect(d.buildings.length).toBeGreaterThanOrEqual(16);
    for (const b of d.buildings.filter((x) => !ownDrawn(x))) {
      expect(b.plan.doors.length, b.id).toBeGreaterThan(0);
      for (const door of b.plan.doors) {
        // A point in the middle of the doorway at waist height is inside no chunk.
        const [x, z] = [(door.x0 + door.x1) / 2, (door.z0 + door.z1) / 2];
        const blocked = d.chunks.filter((c) => c.building === b.id && Math.abs(c.x - x) < c.hx && Math.abs(c.y - 1) < c.hy && Math.abs(c.z - z) < c.hz);
        expect(blocked, `${b.id} door`).toEqual([]);
      }
    }
  });

  it('puts a floor slab under every upper storey and partitions between rooms', () => {
    const d = new Destruction(CITY);
    const deco = d.buildings.find((b) => b.id === 'deco-w1')!;
    const chunks = d.chunks.slice(deco.first, deco.first + deco.count);
    expect(deco.plan.levels.length).toBe(3);
    for (let f = 1; f < deco.plan.levels.length; f++) {
      const slab = chunks.filter((c) => c.kind === 'slab' && c.storey === f);
      const area = slab.reduce((a, c) => a + 4 * c.hx * c.hz, 0);
      const inner = deco.plan.inner;
      // Wall to wall, less the stairwell's opening.
      const hole = deco.plan.stairwell!.hole;
      expect(area).toBeCloseTo((inner.x1 - inner.x0) * (inner.z1 - inner.z0) - (hole.x1 - hole.x0) * (hole.z1 - hole.z0), 3);
      for (const c of slab) expect(Math.abs(c.x - (hole.x0 + hole.x1) / 2) < c.hx + (hole.x1 - hole.x0) / 2 - 0.01 && Math.abs(c.z - (hole.z0 + hole.z1) / 2) < c.hz + (hole.z1 - hole.z0) / 2 - 0.01).toBe(false);
      for (const c of slab) expect(c.y + c.hy).toBeCloseTo(deco.plan.levels[f]!.floor, 6);
    }
    expect(chunks.some((c) => c.kind === 'partition')).toBe(true);
    expect(deco.plan.rooms.filter((r) => r.storey === 1).length).toBeGreaterThan(1);
  });

  it('keeps furniture inside its room, clear of the partitions and off the doorways', () => {
    for (const b of new Destruction(CITY).buildings) {
      const chunks = fracture(b.footprint, 0, CITY, b.plan);
      for (const f of b.plan.furniture) {
        const turned = Math.abs(Math.sin(f.yaw)) > 0.5;
        const hx = (turned ? f.d : f.w) / 2;
        const hz = (turned ? f.w : f.d) / 2;
        const inner = b.plan.inner;
        expect(f.x - hx, `${b.id} ${f.kind}`).toBeGreaterThanOrEqual(inner.x0 - 1e-6);
        expect(f.x + hx, `${b.id} ${f.kind}`).toBeLessThanOrEqual(inner.x1 + 1e-6);
        expect(f.z - hz, `${b.id} ${f.kind}`).toBeGreaterThanOrEqual(inner.z0 - 1e-6);
        expect(f.z + hz, `${b.id} ${f.kind}`).toBeLessThanOrEqual(inner.z1 + 1e-6);
        if (f.kind === 'rug' || f.kind === 'stair-sign' || f.kind.startsWith('floor-') || f.kind === 'lining') continue; // the sign hangs overhead
        const level = b.plan.levels[f.storey]!;
        const hits = chunks.filter((c) => c.kind === 'partition' && c.storey === f.storey && Math.abs(c.x - f.x) < c.hx + hx - 0.01 && Math.abs(c.z - f.z) < c.hz + hz - 0.01 && c.y - c.hy < level.floor + f.h - 1e-6);
        expect(hits, `${b.id} ${f.kind} in a partition`).toEqual([]);
        for (const door of b.plan.doors) {
          // A venue's open bays are its open front: its drink rail and stools stand along them on purpose.
          // Overhead pieces (a venue's string lights, strip lights, the cigarette rack) hang above every door.
          if (f.storey !== 0 || door.bay || f.y - level.floor > 2.1 || f.kind.startsWith('floor-')) continue;
          const clear = !(f.x - hx < door.x1 + 0.5 && f.x + hx > door.x0 - 0.5 && f.z - hz < door.z1 + 0.5 && f.z + hz > door.z0 - 0.5);
          expect(clear, `${b.id} ${f.kind} in a doorway`).toBe(true);
        }
      }
    }
  });
});

describe('Destruction', () => {
  it('keeps panels that are still held up from the side', () => {
    const d = new Destruction(MAINLAND);
    const ground = d.chunks.filter((c) => c.building === 'cafe' && c.y - c.hy < 0.01 && c.kind === 'wall' && c.hz < 0.2 && c.hx > 1);
    const fallen = d.destroy([ground[1]!.id]);
    expect(fallen).toEqual([ground[1]!.id]);
  });

  it('drops a run of upper wall and parapet left hanging off one corner pillar (#955)', () => {
    const d = new Destruction(MAINLAND);
    const south = cafe.z + cafe.d / 2;
    const front = d.chunks.filter((c) => c.building === 'cafe' && c.kind === 'wall' && Math.abs(c.z + c.hz - south) < 0.05);
    const street = front.filter((c) => c.y - c.hy < 0.01).sort((a, b) => a.x - b.x);
    const pillar = street[street.length - 1]!;
    // The whole storefront goes except its east corner.
    d.destroy(street.filter((c) => c !== pillar).map((c) => c.id));
    expect(d.isAlive(pillar.id)).toBe(true);
    // What's left of the front is tied in at a corner (the pillar, or the end wall round the corner), at most a panel
    // out: nothing stays up across the middle of the front.
    const left = front.filter((c) => d.isAlive(c.id));
    const [west, east] = [cafe.x - cafe.w / 2, cafe.x + cafe.w / 2];
    for (const c of left) expect(Math.min(c.x - west, east - c.x), `chunk ${c.id} at x ${c.x.toFixed(1)}`).toBeLessThan(4.5);
    expect(left.length).toBeLessThan(front.length / 2);
  });

  it('collapses everything once nothing touches the ground', () => {
    const d = new Destruction(MAINLAND);
    const ground = d.chunks.filter((c) => c.y - c.hy < 0.01).map((c) => c.id);
    const fallen = d.destroy(ground);
    expect(fallen.length).toBe(d.chunks.length);
    expect(d.chunks.every((c) => !d.isAlive(c.id))).toBe(true);
  });

  it('brings an upper floor down with the walls and partitions that held it', () => {
    const d = new Destruction(CITY);
    const deco = d.buildings.find((b) => b.id === 'deco-w1')!;
    const mine = d.chunks.slice(deco.first, deco.first + deco.count);
    // Every street-floor chunk (walls, partitions) goes: everything above loses its support.
    const fallen = d.destroy(mine.filter((c) => c.storey === 0 && c.y - c.hy < 0.01).map((c) => c.id));
    expect(fallen.length).toBe(deco.count);
    // Other buildings are untouched.
    expect(d.chunks.filter((c) => c.building !== 'deco-w1').every((c) => d.isAlive(c.id))).toBe(true);
  });

  it('applies a server list idempotently', () => {
    const d = new Destruction(MAINLAND);
    expect(d.apply([3, 4, 3])).toEqual([3, 4]);
    expect(d.apply([4, 9999])).toEqual([]);
    expect(d.order).toEqual([3, 4]);
  });

  it('restores a building whole and moves log readers to the same place in the shorter log', () => {
    const d = new Destruction(CITY);
    const [a, b] = d.buildings;
    d.apply([a!.first, b!.first, a!.first + 1, b!.first + 1, b!.first + 2]);
    // A reader that had read the first three entries (a, b, a) has read one of b's in the new log.
    const { ids, remap } = d.restore(a!.index);
    expect(ids.sort()).toEqual([a!.first, a!.first + 1]);
    expect(d.order).toEqual([b!.first, b!.first + 1, b!.first + 2]);
    expect(remap(3)).toBe(1);
    expect(remap(5)).toBe(3);
    expect(remap(0)).toBe(0);
    expect(d.isAlive(a!.first)).toBe(true);
    expect(d.isAlive(b!.first)).toBe(false);
  });

  it('finds the same chunks near a point as a scan of every chunk', () => {
    const d = new Destruction(CITY);
    for (const [x, y, z, r] of [[16, 1, 13, 3.2], [-17, 5, -198, 4.5], [15, 1, -253, 2], [0, 0, 0, 3]] as const) {
      const scan = d.chunks.filter((c) => Math.hypot(Math.max(0, Math.abs(x - c.x) - c.hx), Math.max(0, Math.abs(y - c.y) - c.hy), Math.max(0, Math.abs(z - c.z) - c.hz)) <= r).map((c) => c.id);
      expect(d.near(x, y, z, r)).toEqual(scan);
    }
  });
});

describe('walk-in buildings', () => {
  it('lets a player walk in through a street door', () => {
    const sim = new Simulation(CITY);
    const b = sim.destruction.buildings.find((x) => x.id === 'house-1')!;
    const door = b.plan.doors[0]!;
    const side = sides(b.footprint, CITY)[door.side]!;
    const [nx, nz] = facadeOutward(side);
    const [x, z] = [(door.x0 + door.x1) / 2, (door.z0 + door.z1) / 2];
    // Start 3 m out from the door, facing in.
    const yaw = Math.atan2(nx, nz);
    sim.setPlayer(1, { x: x + nx * 3, y: 0, z: z + nz * 3, vx: 0, vz: 0, yaw, vehicle: 0 });
    for (let seq = 1; seq <= 60; seq++) sim.applyInput(1, { seq, moveX: 0, moveZ: -1, yaw, buttons: 0 }, TICK_DT);
    const p = sim.players.get(1)!;
    const f = b.footprint;
    expect(Math.abs(p.x - f.x) < f.w / 2 - 0.5 && Math.abs(p.z - f.z) < f.d / 2 - 0.5, `ended at ${p.x.toFixed(2)}, ${p.z.toFixed(2)}`).toBe(true);
  });

  it('rebuilds collision: walls stand, rubble and furniture come back with the building', () => {
    const sim = new Simulation(CITY);
    const b = sim.destruction.buildings.find((x) => x.id === 'deco-e2')!;
    const all = Array.from({ length: b.count }, (_, i) => b.first + i);
    sim.breakChunks(all);
    expect(sim.destruction.downIn(b)).toBe(b.count);
    const { ids } = sim.restoreBuilding(b.index);
    expect(ids.length).toBe(b.count);
    expect(sim.destruction.downIn(b)).toBe(0);
    // A wall panel's collider is back: a ray at it hits it.
    const wall = sim.destruction.chunks.find((c) => c.building === b.id && c.kind === 'wall' && c.storey === 1 && c.hz < 0.2)!;
    const from = wall.z < b.footprint.z ? -1 : 1;
    const hit = sim.physics.raycast(wall.x, wall.y, wall.z + from * 1.5, 0, 0, -from, 3);
    expect(hit?.chunk).toBe(wall.id);
  });
});

/** A car already moving at `speed` toward the café's east wall, driven by player 1. */
function carAtCafe(sim: Simulation, speed: number): void {
  sim.spawnVehicles();
  const v = sim.vehicles.get(1)!;
  sim.setVehicle({ ...v, x: cafe.x + cafe.w / 2 + 3, z: cafe.z, yaw: Math.PI / 2, speed, driver: 1 });
  sim.setPlayer(1, { x: v.x, y: 0, z: v.z, vx: 0, vz: 0, yaw: 0, vehicle: 1 });
}
const throttle = (seq: number): InputCommand => ({ seq, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 });

describe('cars and buildings', () => {
  it('a fast car smashes the front wall but is slowed to a crawl by it', () => {
    const sim = new Simulation(MAINLAND);
    carAtCafe(sim, 25);
    for (let seq = 1; seq <= 20; seq++) sim.applyInput(1, throttle(seq), TICK_DT);
    const v = sim.vehicles.get(1)!;
    expect(sim.destruction.destroyedCount).toBeGreaterThanOrEqual(2);
    // Through the east wall's outer face, into the café, but nearly stopped: it can't reach the back without another run.
    expect(v.speed).toBeLessThan(8);
  });

  it('a slow nudge breaks nothing', () => {
    const sim = new Simulation(MAINLAND);
    carAtCafe(sim, 3);
    for (let seq = 1; seq <= 40; seq++) sim.applyInput(1, { ...throttle(seq), moveZ: 0 }, TICK_DT);
    expect(sim.destruction.destroyedCount).toBe(0);
  });

  it('the client predicts the crash in step with the server', () => {
    const server = new Simulation(MAINLAND);
    const client = new Simulation(MAINLAND);
    carAtCafe(server, 15);
    const predictor = new Predictor(client, 1);
    let sent = 0;
    const sync = (ack: number) => {
      // The server streams chunk losses before the snapshot's state, as the client applies them.
      client.applyDestroyed(server.destruction.order.slice(sent));
      sent = server.destruction.order.length;
      predictor.reconcile({ ...server.players.get(1)! }, [...server.vehicles.values()].map((v) => ({ ...v })), ack);
    };
    sync(0);
    // 26 ticks: through the east wall and across the café, stopping short of its west wall (that
    // second crash would land in the last unacknowledged ticks, which the next snapshot corrects).
    for (let seq = 1; seq <= 26; seq++) {
      predictor.apply(throttle(seq));
      if (seq > 4) {
        server.applyInput(1, throttle(seq - 4), TICK_DT);
        sync(seq - 4);
      }
    }
    for (let seq = 23; seq <= 26; seq++) server.applyInput(1, throttle(seq), TICK_DT);
    expect(client.destruction.order.slice().sort()).toEqual(server.destruction.order.slice().sort());
    const s = server.vehicles.get(1)!;
    const c = client.vehicles.get(1)!;
    expect(Math.hypot(s.x - c.x, s.z - c.z)).toBeLessThan(1e-4);
  });
});

describe('rubble', () => {
  /** The ground-row panel in the middle of the café's east wall. */
  const eastPanel = (sim: Simulation) =>
    sim.destruction.chunks.find((c) => c.hx < c.hz && c.x > cafe.x && c.y - c.hy < 0.1 && Math.abs(c.z - cafe.z) <= c.hz + 1e-6)!;
  const walkWest = (seq: number): InputCommand => ({ seq, moveX: 0, moveZ: -1, yaw: Math.PI / 2, buttons: 0 });

  it('a player walks up onto the rubble a fallen wall leaves', () => {
    const sim = new Simulation(MAINLAND);
    const panel = eastPanel(sim);
    // The panel and the one above it, as a car's impact breaks them: the gap is then full height.
    const above = sim.destruction.chunks.find((c) => c.x === panel.x && c.z === panel.z && c.y > panel.y)!;
    sim.breakChunks([panel.id, above.id]);
    sim.setPlayer(1, { x: panel.x + 4, y: 0, z: panel.z, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 0 });
    let peak = 0;
    for (let seq = 1; seq <= 75; seq++) {
      sim.applyInput(1, walkWest(seq), TICK_DT);
      peak = Math.max(peak, sim.players.get(1)!.y);
    }
    const p = sim.players.get(1)!;
    expect(peak).toBeCloseTo(RUBBLE_HEIGHT, 1);
    // Through the gap and into the café.
    expect(p.x).toBeLessThan(panel.x - 1);
  });

  it('a standing wall still blocks, so the rubble is what lets the player through', () => {
    const sim = new Simulation(MAINLAND);
    const panel = eastPanel(sim);
    sim.setPlayer(1, { x: panel.x + 4, y: 0, z: panel.z, vx: 0, vz: 0, yaw: Math.PI / 2, vehicle: 0 });
    for (let seq = 1; seq <= 75; seq++) sim.applyInput(1, walkWest(seq), TICK_DT);
    expect(sim.players.get(1)!.x).toBeGreaterThan(panel.x);
  });

  it('cars roll over rubble without stopping', () => {
    const sim = new Simulation(MAINLAND);
    carAtCafe(sim, 25);
    for (let seq = 1; seq <= 20; seq++) sim.applyInput(1, throttle(seq), TICK_DT);
    // Back out east over the rubble the crash left, then drive in again: rubble never stops the car.
    const v = sim.vehicles.get(1)!;
    // Teleported, so the body is settled and the car isn't still turning from the crash.
    sim.setVehicle({ ...v, x: cafe.x + cafe.w / 2 + 3, z: cafe.z, yaw: Math.PI / 2, speed: 4, lateral: 0, spin: 0, pitch: 0, pitchRate: 0, roll: 0, rollRate: 0 });
    // The car never slows on the way in (traction-limited launch, so a second longer than a wall-free sprint test).
    let slowest = Infinity;
    for (let seq = 21; seq <= 50; seq++) {
      sim.applyInput(1, throttle(seq), TICK_DT);
      slowest = Math.min(slowest, sim.vehicles.get(1)!.speed);
    }
    expect(slowest).toBeGreaterThan(4);
    expect(sim.vehicles.get(1)!.x).toBeLessThan(cafe.x + cafe.w / 2 - 2);
  });
});
