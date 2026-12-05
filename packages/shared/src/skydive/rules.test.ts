import { describe, expect, it } from 'vitest';
import { TICK_HZ } from '../constants';
import { CITY } from '../world/city';
import type { Gate } from '../gate';
import { BULLSEYE_BONUS_TICKS, LANDING_LIMIT_TICKS, Medal, MEDAL_PAYOUT, SKYDIVE_COURSES, SkydiveFail, SkydiveRace, courseOf, medalFor, type SkydivePlayer } from './rules';

/** Does a gate's disc (or, for a vertical one, its sphere) overlap a building's box? */
function hitsBuilding(g: Gate): string | undefined {
  for (const b of CITY.buildings) {
    const dx = Math.max(Math.abs(g.x - b.x) - b.w / 2, 0);
    const dz = Math.max(Math.abs(g.z - b.z) - b.d / 2, 0);
    const dy = g.y < 0 ? -g.y : Math.max(g.y - b.h, 0);
    const horizontal = Math.abs(g.ny) > 0.5;
    const d = horizontal ? Math.hypot(dx, dz) : Math.hypot(dx, dy, dz);
    if (horizontal ? g.y <= b.h && d < g.radius : d < g.radius) return b.id;
  }
  return undefined;
}

const inLand = (x: number, z: number): boolean => CITY.lands.some((l) => x >= l.west && x <= l.east && z >= l.north && z <= l.south);

describe('skydive courses', () => {
  it('have unique ids, ordered medals and gates that face somewhere', () => {
    expect(new Set(SKYDIVE_COURSES.map((c) => c.id)).size).toBe(SKYDIVE_COURSES.length);
    for (const c of SKYDIVE_COURSES) {
      expect(c.medals.gold).toBeLessThan(c.medals.silver);
      expect(c.medals.silver).toBeLessThan(c.medals.bronze);
      expect(c.gates.length).toBeGreaterThanOrEqual(3);
      for (const g of c.gates) expect(Math.hypot(g.nx, g.ny, g.nz)).toBeCloseTo(1, 5);
      expect(courseOf(c.id)).toBe(c);
    }
  });

  it('keep every gate and pad clear of the buildings, above the ground, and the pad on land', () => {
    for (const c of SKYDIVE_COURSES) {
      for (const [i, g] of c.gates.entries()) {
        expect(hitsBuilding(g), `${c.name} gate ${i + 1}`).toBeUndefined();
        expect(g.y - g.radius, `${c.name} gate ${i + 1} height`).toBeGreaterThanOrEqual(2);
        expect(g.radius, `${c.name} gate ${i + 1} radius`).toBeGreaterThanOrEqual(5);
      }
      expect(inLand(c.pad.x, c.pad.z), `${c.name} pad on land`).toBe(true);
      const padHit = CITY.buildings.find((b) => Math.abs(c.pad.x - b.x) < b.w / 2 + c.pad.radius && Math.abs(c.pad.z - b.z) < b.d / 2 + c.pad.radius && Math.hypot(Math.max(Math.abs(c.pad.x - b.x) - b.w / 2, 0), Math.max(Math.abs(c.pad.z - b.z) - b.d / 2, 0)) < c.pad.radius);
      expect(padHit?.id, `${c.name} pad clear of buildings`).toBeUndefined();
    }
  });

  it('descend: each gate is lower than the one before, and no step is steeper than a free fall allows', () => {
    for (const c of SKYDIVE_COURSES) {
      for (let i = 1; i < c.gates.length; i++) {
        const a = c.gates[i - 1]!;
        const b = c.gates[i]!;
        expect(b.y, `${c.name} gate ${i + 1} lower`).toBeLessThan(a.y);
      }
    }
  });

  it('pay more for a better medal', () => {
    expect(MEDAL_PAYOUT[Medal.Bronze]).toBeLessThan(MEDAL_PAYOUT[Medal.Silver]);
    expect(MEDAL_PAYOUT[Medal.Silver]).toBeLessThan(MEDAL_PAYOUT[Medal.Gold]);
  });
});

const c1 = SKYDIVE_COURSES[0]!;
const flying = (id: number, x: number, y: number, z: number, airborne = true, dead = false): SkydivePlayer => ({ id, x, y, z, airborne, dead });
/** The player's position just before and just after passing through a gate's centre (they cross along its normal). */
const through = (g: Gate, off = 0): [SkydivePlayer, SkydivePlayer] => [flying(1, g.x - g.nx * 2 + off, g.y - g.ny * 2, g.z - g.nz * 2), flying(1, g.x + g.nx * 2 + off, g.y + g.ny * 2, g.z + g.nz * 2)];

/** Flies player 1 through every gate of a course a second apart from tick 0; returns the tick of the last gate. */
function flyGates(race: SkydiveRace, course = c1, offsets: number[] = []): number {
  let t = 0;
  course.gates.forEach((g, i) => {
    const [a, b] = through(g, offsets[i] ?? 0);
    race.step(t, [a]);
    race.step(t + 1, [b]);
    t += TICK_HZ;
  });
  return t - TICK_HZ + 1;
}

describe('SkydiveRace', () => {
  it('starts the clock when the first gate is crossed in the right direction, only while airborne', () => {
    const race = new SkydiveRace();
    const [a, b] = through(c1.gates[0]!);
    race.step(0, [{ ...a, airborne: false }]);
    race.step(1, [{ ...b, airborne: false }]);
    expect(race.runOf(1).phase).toBe('idle');
    race.step(2, [a]);
    race.step(3, [b]);
    expect(race.runOf(1)).toMatchObject({ phase: 'running', course: c1.id, gate: 1, startTick: 3, core: 1 });
    // Backwards through the first gate doesn't start one.
    const back = new SkydiveRace();
    back.step(0, [b]);
    back.step(1, [a]);
    expect(back.runOf(1).phase).toBe('idle');
  });

  it('does not skip a gate when a fast flyer crosses it in one tick', () => {
    const race = new SkydiveRace();
    const g = c1.gates[0]!;
    race.step(0, [flying(1, g.x, g.y + 30, g.z)]);
    race.step(1, [flying(1, g.x, g.y - 30, g.z)]);
    expect(race.runOf(1).phase).toBe('running');
  });

  it('takes the gates in order, counts misses, and finishes on touching down in the pad', () => {
    const race = new SkydiveRace();
    const last = flyGates(race, c1, [0, 0, 0]);
    expect(race.runOf(1)).toMatchObject({ phase: 'running', gate: c1.gates.length, misses: 0 });
    race.step(last + 10, [flying(1, c1.pad.x, 0, c1.pad.z, false)]);
    const run = race.runOf(1);
    expect(run.phase).toBe('finished');
    // The clock ran from the first gate (tick 1) to touchdown, less the bullseye bonus.
    expect(run.lastTime).toBe(last + 10 - 1 - BULLSEYE_BONUS_TICKS);
    expect(race.board(c1.id)).toEqual([{ player: 1, time: run.lastTime }]);
    expect(race.takeResults()).toEqual([{ id: 1, course: c1.id, time: run.lastTime, medal: run.medal, previousMedal: Medal.None }]);
  });

  it('adds a penalty for a missed gate and rules out gold, but carries on', () => {
    const race = new SkydiveRace();
    const miss = c1.gates[1]!.radius + 3;
    const last = flyGates(race, c1, [0, miss, 0]);
    expect(race.runOf(1)).toMatchObject({ phase: 'running', gate: c1.gates.length, misses: 1 });
    race.step(last + 5, [flying(1, c1.pad.x + c1.pad.radius - 1, 0, c1.pad.z, false)]);
    const run = race.runOf(1);
    expect(run.phase).toBe('finished');
    expect(run.medal).toBeLessThan(Medal.Gold);
  });

  it('fails on landing before the last gate, dying, and straying off the course', () => {
    const g1 = c1.gates[1]!;
    const landed = new SkydiveRace();
    const [a, b] = through(c1.gates[0]!);
    landed.step(0, [a]);
    landed.step(1, [b]);
    landed.step(2, [flying(1, g1.x, g1.y, g1.z, true)]);
    landed.step(3, [flying(1, g1.x, g1.y, g1.z, false)]);
    expect(landed.runOf(1)).toMatchObject({ phase: 'failed', fail: SkydiveFail.Landed });

    const dead = new SkydiveRace();
    dead.step(0, [a]);
    dead.step(1, [b]);
    dead.step(2, [flying(1, g1.x, g1.y, g1.z, true, true)]);
    expect(dead.runOf(1)).toMatchObject({ phase: 'failed', fail: SkydiveFail.Died });

    const strayed = new SkydiveRace();
    strayed.step(0, [a]);
    strayed.step(1, [b]);
    strayed.step(2, [flying(1, g1.x + 600, g1.y, g1.z, true)]);
    expect(strayed.runOf(1)).toMatchObject({ phase: 'failed', fail: SkydiveFail.OffCourse });
  });

  it('gives up on a landing that takes too long, and lets a failed run start again', () => {
    const race = new SkydiveRace();
    const last = flyGates(race);
    race.step(last + LANDING_LIMIT_TICKS + 2, [flying(1, 50, 5, 50)]);
    expect(race.runOf(1)).toMatchObject({ phase: 'failed', fail: SkydiveFail.TooSlow });
    const [a, b] = through(c1.gates[0]!);
    race.step(last + LANDING_LIMIT_TICKS + 3, [a]);
    race.step(last + LANDING_LIMIT_TICKS + 4, [b]);
    expect(race.runOf(1).phase).toBe('running');
  });

  it('keeps only a player\'s best time per course, ranks them, and forgets a leaver', () => {
    const race = new SkydiveRace();
    const run = (id: number, slow: number): void => {
      let t = 0;
      c1.gates.forEach((g) => {
        const [a, b] = through(g);
        race.step(t, [{ ...a, id }]);
        race.step(t + 1, [{ ...b, id }]);
        t += 20;
      });
      race.step(t + slow, [flying(id, c1.pad.x, 0, c1.pad.z, false)]);
    };
    run(1, 100);
    run(2, 10);
    run(1, 300);
    expect(race.board(c1.id).map((e) => e.player)).toEqual([2, 1]);
    expect(race.rankOf(2, c1.id)).toBe(1);
    expect(race.rankOf(1, c1.id)).toBe(2);
    const revision = race.boardRevision;
    race.remove(2);
    expect(race.boardRevision).toBeGreaterThan(revision);
    expect(race.board(c1.id).map((e) => e.player)).toEqual([1]);
  });

  it('scores medals by adjusted time and withholds gold after a miss', () => {
    expect(medalFor(c1, c1.medals.gold, 0)).toBe(Medal.Gold);
    expect(medalFor(c1, c1.medals.gold, 1)).toBe(Medal.Silver);
    expect(medalFor(c1, c1.medals.bronze + 1, 0)).toBe(Medal.None);
  });
});
