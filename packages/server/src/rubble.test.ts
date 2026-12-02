import { beforeAll, describe, expect, it } from 'vitest';
import { chunkLumps, CITY_WITH_BASE, initPhysics, isDead, LUMP_GRAVITY, LUMP_LETHAL_SPEED, lumpCrushes, lumpLandTime, MAX_HEALTH, TICK_HZ, type Chunk } from '@game/shared';
import { FallingRubble, type RubbleTarget } from './rubble';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A wall panel 3 m wide and 3 m tall, its bottom `base` m up. */
const panel = (id: number, base: number): Chunk => ({ id, building: 'test', x: 0, y: base + 1.5, z: 0, hx: 1.5, hy: 1.5, hz: 0.15, kind: 'wall', storey: 1 });

const person = (id: number, x: number, z: number, y = 0): RubbleTarget => ({ id, x, y, z, height: 1.8, radius: 0.3 });

/** Where a lump's middle is `t` s after it starts. */
const at = (l: { x: number; y: number; z: number; vx: number; vy: number; vz: number }, t: number) => ({ x: l.x + l.vx * t, y: l.y + l.vy * t - 0.5 * LUMP_GRAVITY * t * t, z: l.z + l.vz * t });

/** Runs `rubble` from tick 0 to `ticks` with `people` standing still; who it crushed, and on which tick. */
function run(rubble: FallingRubble, people: RubbleTarget[], ticks = 90): Map<number, number> {
  const out = new Map<number, number>();
  for (let tick = 0; tick <= ticks; tick++) rubble.step(tick, () => people.filter((p) => !out.has(p.id)), (id) => { if (!out.has(id)) out.set(id, tick); });
  return out;
}

describe('falling rubble', () => {
  it('breaks a chunk into the same lumps every time, the ones the clients draw', () => {
    const c = panel(77, 4);
    expect(chunkLumps(c)).toEqual(chunkLumps(c));
    expect(chunkLumps(c).length).toBeGreaterThanOrEqual(4);
    expect(chunkLumps(panel(78, 4))).not.toEqual(chunkLumps(c));
  });

  it('kills someone a lump comes down on, when it gets there, and nobody standing clear', () => {
    const c = panel(5, 4);
    const lump = chunkLumps(c)[0]!;
    const r = Math.max(lump.hx, lump.hy, lump.hz);
    // Where that lump is when its bottom is at head height: someone standing right there.
    const t = lumpLandTime(lump, 1.8, r);
    const p = at(lump, t);
    const rubble = new FallingRubble();
    rubble.add([c], [], 0, 0);
    const crushed = run(rubble, [person(1, p.x, p.z), person(2, 6, 6), person(3, -4, 0)]);
    expect([...crushed.keys()]).toEqual([1]);
    // Not at once: when the piece arrives (a tick or two either side of its fall).
    expect(crushed.get(1)!).toBeGreaterThan(t * TICK_HZ - 3);
    expect(crushed.get(1)!).toBeLessThan(t * TICK_HZ + 3);
  });

  it('a piece from low down lands too softly to kill, and rubble already down kills nobody', () => {
    // A low wall, waist high: its pieces drop under a metre, never fast enough.
    const low = { ...panel(9, 0), y: 0.5, hy: 0.5 };
    const rubble = new FallingRubble();
    rubble.add([low], [], 0, 0);
    const near = chunkLumps(low).map((l, i) => person(10 + i, l.x, l.z + 0.2));
    expect(run(rubble, near).size).toBe(0);
    // Walking in under the pieces of a high panel after they have all landed.
    const high = panel(12, 6);
    const late = new FallingRubble();
    late.add([high], [], 0, 0);
    for (let tick = 0; tick < 90; tick++) late.step(tick, () => [], () => {});
    expect(late.lumps).toBe(0);
    const under = chunkLumps(high).map((l, i) => person(40 + i, l.x, l.z));
    let hits = 0;
    for (let tick = 90; tick < 120; tick++) late.step(tick, () => under, () => hits++);
    expect(hits).toBe(0);
  });

  it('only a lump still falling fast, meeting the body above the shins, crushes', () => {
    const p = person(1, 0, 0);
    expect(lumpCrushes(0, 1.5, 0, 0.4, -LUMP_LETHAL_SPEED - 1, p)).toBe(true);
    expect(lumpCrushes(0, 1.5, 0, 0.4, -LUMP_LETHAL_SPEED + 1, p)).toBe(false);
    // Beside them, not over them.
    expect(lumpCrushes(1.2, 1.5, 0, 0.4, -10, p)).toBe(false);
    // Down at the feet: a lump rolling into an ankle.
    expect(lumpCrushes(0, 0.1, 0, 0.3, -10, p)).toBe(false);
  });

  it('crushes each person once, however many pieces land on them', () => {
    const c = { ...panel(21, 8), hx: 3, hz: 3, kind: 'slab' as const };
    const rubble = new FallingRubble();
    rubble.add([c], [], 0, 0);
    let calls = 0;
    for (let tick = 0; tick < 90; tick++) rubble.step(tick, () => [person(1, 0, 0)], () => calls++);
    expect(calls).toBe(1);
  });

  it('kills a player outside a building who gets hit by its falling facade, and not one across the street (the owner\'s bug)', () => {
    const room = new Room(CITY_WITH_BASE, { police: false, cruisers: false, drawbridges: false, rebuildAfter: 1e9 });
    const victim = room.addPlayer();
    const clear = room.addPlayer();
    const b = room.sim.destruction.buildings.find((x) => x.id === 'deco-w1')!;
    // The second-storey wall over the street: where one of its lumps lands outside the wall, the victim stands.
    const wall = room.sim.destruction.chunks.find((c) => c.building === b.id && c.kind === 'wall' && c.storey >= 1)!;
    const lumps = chunkLumps(wall);
    const out = lumps.map((l) => ({ l, p: at(l, lumpLandTime(l, 1.2, Math.max(l.hx, l.hy, l.hz))) }))
      .sort((a, b2) => Math.hypot(b2.p.x - wall.x, b2.p.z - wall.z) - Math.hypot(a.p.x - wall.x, a.p.z - wall.z))[0]!;
    room.sim.setPlayer(victim.id, { x: out.p.x, y: 0, z: out.p.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.setPlayer(clear.id, { x: b.footprint.x + b.footprint.w / 2 + 12, y: 0, z: b.footprint.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    room.sim.breakChunks([wall.id]);
    for (let t = 0; t < 60; t++) room.step();
    expect(isDead(room.sim.players.get(victim.id)!)).toBe(true);
    expect(room.sim.players.get(clear.id)!.health).toBe(MAX_HEALTH);
    // And everyone hears about it, for the gore.
    expect(room.combat.takeSquashed()).toContain(victim.id);
  });
});
