import { beforeAll, describe, expect, it } from 'vitest';
import { initPhysics } from './physics';
import { Simulation } from './sim';
import { TICK_DT } from './constants';
import { Buttons, MoveMode } from './movement';
import type { InputCommand } from './input';
import { CITY } from './world/city';
import { GlassMap } from './glass';
import { HOUSES } from './estates/houses';
import { LEDGE_TICKS, LedgeKind } from './ledge';
import { cutPanel, paneHoles, WindowHoles, type PanelBox } from './window-holes';
import { Destruction } from './destruction';

beforeAll(() => initPhysics());

const volume = (b: PanelBox): number => 8 * b.hx * b.hy * b.hz;

describe('cutPanel', () => {
  it('leaves jambs, sill and lintel round a window, and the panel whole without one', () => {
    const wall = { x: 10, y: 1.75, z: 5, hx: 1.5, hy: 1.75, hz: 0.15 };
    expect(cutPanel(wall, [])).toEqual([wall]);
    const hole = { axis: 'x' as const, a0: 9.3, a1: 10.7, y0: 0.9, y1: 2.6 };
    const parts = cutPanel(wall, [hole]);
    expect(parts).toHaveLength(4);
    const open = 1.4 * 1.7 * 0.3;
    expect(parts.reduce((n, b) => n + volume(b), 0)).toBeCloseTo(volume(wall) - open, 6);
    // Nothing left inside the hole.
    for (const b of parts) {
      const inX = Math.abs(b.x - 10) < b.hx && b.hx > 0;
      const inY = 1.75 > b.y - b.hy && 1.75 < b.y + b.hy;
      expect(inX && inY).toBe(false);
    }
    // A hole along the other axis doesn't cut a panel running along x.
    expect(cutPanel(wall, [{ ...hole, axis: 'z', a0: 4.5, a1: 5.5 }])).toEqual([wall]);
  });

  it('a door-height hole leaves no sill', () => {
    const wall = { x: 0, y: 1.75, z: 0, hx: 0.15, hy: 1.75, hz: 1.5 };
    const parts = cutPanel(wall, [{ axis: 'z', a0: -0.9, a1: 0.9, y0: 0, y1: 2.5 }]);
    expect(parts).toHaveLength(3);
    expect(Math.min(...parts.map((b) => b.y - b.hy))).toBeCloseTo(0, 6);
  });
});

/** A walk-in's upper-floor window (a `wall-window`, sill 0.9 m) and where to stand inside it, facing out. */
function upperWindow(sim: Simulation, map: GlassMap) {
  for (const id of map.ids()) {
    const o = map.opening(id);
    const r = map.rect(id);
    if (!o || !r || o.piece !== 'wall-window' || r.y < 3 || r.y > 6 || !paneHoles(map, id).length) continue;
    // A low-rise walk-in's (a tower's street front has its canopy under the first floor's windows).
    if (sim.destruction.buildings.find((b) => b.id === map.buildingOf(id))?.plan.tower) continue;
    // Its wall is a destructible panel.
    if (!sim.setPaneGone(id, true)) continue;
    sim.setPaneGone(id, false);
    const mid = (o.a0 + o.a1) / 2;
    const [cx, cz] = o.axis === 'x' ? [mid, r.z] : [r.x, mid];
    return { id, o, r, cx, cz, floor: r.y };
  }
  throw new Error('no upper-floor window on a walk-in');
}

describe('shot-out windows', () => {
  it('a gone upper-floor window is vaulted from inside, out into a real fall; whole, the wall stops the grab', () => {
    const sim = new Simulation(CITY);
    const map = new GlassMap(CITY);
    sim.useGlass(map);
    const w = upperWindow(sim, map);
    // Inside, 0.75 m back from the facade line, facing out.
    const yaw = Math.atan2(-w.r.nx, -w.r.nz);
    const [x, z] = [w.cx - w.r.nx * 0.75, w.cz - w.r.nz * 0.75];
    let seq = 0;
    const run = (input: Omit<InputCommand, 'seq'>, ticks = 1) => {
      for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, ...input }, TICK_DT);
      return sim.players.get(1)!;
    };
    const stand = () => {
      sim.setPlayer(1, { x, y: w.floor, z, vx: 0, vz: 0, yaw, vehicle: 0 });
      return run({ moveX: 0, moveZ: 0, yaw, buttons: 0 }, 40);
    };
    let p = stand();
    expect(p.y).toBeGreaterThan(w.floor - 0.2);
    expect(p.y).toBeLessThan(w.floor + 0.3);
    p = run({ moveX: 0, moveZ: 0, yaw, buttons: Buttons.Jump });
    expect(p.mode).not.toBe(MoveMode.Ledge);

    sim.setPaneGone(w.id, true);
    p = stand();
    const floor = p.y;
    p = run({ moveX: 0, moveZ: 0, yaw, buttons: Buttons.Jump });
    expect(p.mode).toBe(MoveMode.Ledge);
    expect(p.side).toBe(LedgeKind.Over);
    expect(p.ledge!.top).toBeCloseTo(w.o.y0 + 0.1, 1);
    run({ moveX: 0, moveZ: 0, yaw, buttons: 0 }, LEDGE_TICKS[LedgeKind.Over]);
    // Outside the facade and dropping to the street.
    const out = (p.x - w.cx) * w.r.nx + (p.z - w.cz) * w.r.nz;
    expect(out).toBeGreaterThan(0.4);
    run({ moveX: 0, moveZ: 0, yaw, buttons: 0 }, 60);
    expect(p.y).toBeLessThan(floor - 2);

    // Mended: solid again.
    sim.setPaneGone(w.id, false);
    stand();
    p = run({ moveX: 0, moveZ: 0, yaw, buttons: Buttons.Jump });
    expect(p.mode).not.toBe(MoveMode.Ledge);
  });

  it('and climbed back in from outside, standing on something at the sill', () => {
    const sim = new Simulation(CITY);
    const map = new GlassMap(CITY);
    sim.useGlass(map);
    const w = upperWindow(sim, map);
    sim.setPaneGone(w.id, true);
    // A crate outside under the window, 0.9 m below the sill (as on a balcony or a ledge).
    const [x, z] = [w.cx + w.r.nx * 0.75, w.cz + w.r.nz * 0.75];
    const top = w.o.y0 - 0.9;
    sim.physics.addProp(9001, [{ x: w.cx + w.r.nx * 1.3, y: top - 0.5, z: w.cz + w.r.nz * 1.3, hx: 1, hy: 0.5, hz: 1, yaw: 0 }]);
    const yaw = Math.atan2(w.r.nx, w.r.nz);
    let seq = 0;
    const run = (buttons: number, ticks = 1) => {
      for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ: 0, yaw, buttons }, TICK_DT);
      return sim.players.get(1)!;
    };
    sim.setPlayer(1, { x, y: top, z, vx: 0, vz: 0, yaw, vehicle: 0 });
    let p = run(0, 40);
    expect(p.y).toBeCloseTo(top, 1);
    p = run(Buttons.Jump);
    expect(p.mode).toBe(MoveMode.Ledge);
    run(0, LEDGE_TICKS[LedgeKind.Over] + 30);
    const inside = (w.cx - p.x) * w.r.nx + (w.cz - p.z) * w.r.nz;
    expect(inside).toBeGreaterThan(0.4);
    expect(p.y).toBeCloseTo(w.floor, 0);
  });
});

describe('balconies', () => {
  it('walk-ins with balconies get a slab and rails, each hung off a wall panel', () => {
    const sim = new Simulation(CITY);
    const all = sim.destruction.buildings.flatMap((b) => b.balconies ?? []).filter((f) => f.hy < 0.1 && f.hx * f.hz > 1);
    expect(all.length).toBeGreaterThan(0);
    for (const f of all) expect(sim.destruction.chunks[f.owner]!.kind).toBe('wall');
    // Standable: a ray down onto the slab meets it at its top.
    const s = all[0]!;
    const hit = sim.physics.surfaceRay(s.x, s.y + 2, s.z, 0, -1, 0, 3);
    expect(hit).not.toBeNull();
    expect(s.y + 2 - hit!.t).toBeCloseTo(s.y + s.hy, 2);
  });

  it('out through the shot-out balcony door onto the balcony, then over the rail for a real fall', () => {
    const sim = new Simulation(CITY);
    const map = new GlassMap(CITY);
    sim.useGlass(map);
    // A balcony and the door glass behind it (the pane whose hole cuts the wall panel it hangs off).
    let found: { slab: (typeof sim.destruction.buildings)[number]['fixtures'][number]; pane: number } | null = null;
    for (const b of sim.destruction.buildings) {
      for (const slab of (b.balconies ?? []).filter((f) => f.hy < 0.1)) {
        const pane = map.ids().find((id) => map.opening(id)?.piece === 'wall-balcony' && map.buildingOf(id) === b.id && sim.setPaneGone(id, true) && (sim.setPaneGone(id, false), true) && Math.hypot(paneMid(map, id).x - slab.x, paneMid(map, id).z - slab.z) < 1.5);
        if (pane !== undefined) found = { slab, pane };
        if (found) break;
      }
      if (found) break;
    }
    expect(found).not.toBeNull();
    const { slab, pane } = found!;
    const r = map.rect(pane)!;
    const top = slab.y + slab.hy;
    const floor = r.y;
    sim.setPaneGone(pane, true);
    // Inside, 1.5 m in from the door, facing out.
    const mid = paneMid(map, pane);
    const yaw = Math.atan2(-r.nx, -r.nz);
    sim.setPlayer(1, { x: mid.x - r.nx * 1.5, y: floor, z: mid.z - r.nz * 1.5, vx: 0, vz: 0, yaw, vehicle: 0 });
    let seq = 0;
    const run = (moveZ: number, buttons: number, ticks = 1) => {
      for (let i = 0; i < ticks; i++) sim.applyInput(1, { seq: ++seq, moveX: 0, moveZ, yaw, buttons }, TICK_DT);
      return sim.players.get(1)!;
    };
    // Walks out the door: stands on the balcony, stopped at its rail.
    let p = run(-1, 0, 60);
    const out = (p.x - mid.x) * r.nx + (p.z - mid.z) * r.nz;
    expect(out).toBeGreaterThan(0.5);
    expect(out).toBeLessThan(1.3);
    expect(p.y).toBeCloseTo(top, 1);
    // Over the rail and down.
    p = run(-1, Buttons.Jump);
    expect(p.mode).toBe(MoveMode.Ledge);
    expect(p.side).toBe(LedgeKind.Over);
    run(0, 0, LEDGE_TICKS[LedgeKind.Over] + 45);
    expect(p.y).toBeLessThan(top - 2);
  });
});

function paneMid(map: GlassMap, id: number): { x: number; z: number } {
  const o = map.opening(id)!;
  const r = map.rect(id)!;
  const m = (o.a0 + o.a1) / 2;
  return o.axis === 'x' ? { x: m, z: r.z } : { x: r.x, z: m };
}

describe('WindowHoles', () => {
  it("cuts a gone pane's hole only through its own facade's panels (regression: the wall across the building got the same hole)", () => {
    const destruction = new Destruction(CITY);
    const map = new GlassMap(CITY);
    const holes = new WindowHoles(map, destruction.chunks);
    let checked = 0;
    for (const id of map.ids()) {
      const r = map.rect(id);
      if (!r || !paneHoles(map, id).length) continue;
      for (const c of holes.set(id, true)) {
        const k = destruction.chunks[c]!;
        // The panel's plane is the pane's, give or take the wall's thickness.
        expect(Math.abs(r.nx) > 0.5 ? Math.abs(k.x - r.x) : Math.abs(k.z - r.z), `pane ${id} chunk ${c}`).toBeLessThan(1);
        checked++;
      }
    }
    expect(checked).toBeGreaterThan(500);
  });
});

describe('hand-placed glass walls', () => {
  it('a gone mansion glass pane is open to the body: a ray through its middle hits the wall when whole, and no wall chunk when gone', () => {
    const map = new GlassMap(CITY);
    const sim = new Simulation(CITY);
    sim.useGlass(map);
    let tested = 0;
    for (const id of map.ids()) {
      if (!map.exact(id) || !HOUSES.some((h) => h.buildings[0] === map.buildingOf(id))) continue;
      if (!paneHoles(map, id).length) continue;
      const r = map.rect(id)!;
      const mid = { x: r.x + r.dx * r.width / 2, z: r.z + r.dz * r.width / 2 };
      const y = r.y + r.height / 2;
      const ray = () => sim.physics.raycast(mid.x - r.nx * 1.5, y, mid.z - r.nz * 1.5, r.nx, 0, r.nz, 3);
      sim.setPaneGone(id, false);
      const at = (h: ReturnType<typeof ray>): boolean => h?.chunk !== undefined && Math.abs(h.t - 1.5) < 0.3;
      if (!at(ray())) continue;
      sim.setPaneGone(id, true);
      const hit = ray();
      // (Something else standing in the opening, a safe or a prop, isn't the pane's wall.)
      expect(at(hit), `pane ${id} still solid`).toBe(false);
      sim.setPaneGone(id, false);
      tested++;
    }
    expect(tested).toBeGreaterThan(50);
  });
});

describe('walking out through a shot-out mansion window', () => {
  it('a ground-floor glass wall stops a player, and once shot out they jump over its sill and out', () => {
    const map = new GlassMap(CITY);
    const sim = new Simulation(CITY);
    sim.useGlass(map);
    const id = [...map.ids()].find((p) => map.exact(p) && map.buildingOf(p) === 'estate-palazzo-mare' && map.rect(p)!.y < 1 && map.rect(p)!.height > 2 && paneHoles(map, p).length)!;
    const r = map.rect(id)!;
    const mid = { x: r.x + r.dx * r.width / 2, z: r.z + r.dz * r.width / 2 };
    const yaw = Math.atan2(-r.nx, -r.nz);
    const walk = (): number => {
      sim.setPlayer(1, { x: mid.x - r.nx * 1.2, y: 0, z: mid.z - r.nz * 1.2, vx: 0, vz: 0, yaw, vehicle: 0 });
      let jumped = false;
      for (let i = 0; i < 120; i++) {
        const p = sim.players.get(1)!;
        const jump: boolean = !jumped && (p.x - mid.x) * r.nx + (p.z - mid.z) * r.nz > -0.9;
        jumped ||= jump;
        sim.applyInput(1, { seq: i + 1, moveX: 0, moveZ: -1, yaw, buttons: jump ? Buttons.Jump : 0 }, TICK_DT);
      }
      const p = sim.players.get(1)!;
      return (p.x - mid.x) * r.nx + (p.z - mid.z) * r.nz;
    };
    expect(walk()).toBeLessThan(0);
    sim.setPaneGone(id, true);
    expect(walk()).toBeGreaterThan(1);
  });
});
