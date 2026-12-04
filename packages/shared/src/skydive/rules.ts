import { TICK_HZ } from '../constants';
import type { Gate, Point3 } from '../gate';
import { crossGate, gateFacing, isCoreHit } from './crossing';

/**
 * Skydiving ring courses (docs/PLAN.md, "Skydiving, base jumps and ring courses"). A course is an ordered list of
 * gates in the air and a landing pad. Crossing the first gate in the right direction while falling or flying starts the
 * clock, so the climb and the jump are free; the next gates follow in order, and touching down inside the pad after the
 * last one ends the run. Pure and deterministic (the clock is the server tick): the server owns one `SkydiveRace` per
 * room and the tests drive it with plain numbers.
 *
 * Missing a gate adds a time penalty and rules out gold, but never ends the run. A run ends early only if the player
 * dies, lands before the last gate, strays far from the course, or takes too long.
 */

export interface SkydivePad {
  x: number;
  z: number;
  /** Touching down within this of the centre finishes the run. */
  radius: number;
  /** Inside this: a bullseye. */
  bullseye: number;
}

export interface SkydiveCourse {
  id: number;
  name: string;
  /** What kind of start it needs, said on the map. */
  note: string;
  /** Where the map marks it, and where the start board stands (on the ground below the first gate). */
  start: { x: number; z: number };
  gates: readonly Gate[];
  pad: SkydivePad;
  /** Adjusted time (ticks) for each medal. */
  medals: { bronze: number; silver: number; gold: number };
}

const seconds = (s: number): number => Math.round(s * TICK_HZ);
/** Facing straight down: for rings a falling player drops through. */
const hoop = (x: number, y: number, z: number, radius: number): Gate => gateFacing(x, y, z, 0, -1, 0, radius);

/**
 * The launch courses, flown out on the physics (the wingsuit from a standing exit barely glides, so the two rooftop
 * jumps are falls through horizontal hoops, spread suit and canopy to steer; the third is flown from a moving aircraft).
 * Coordinates are world metres, y up; every one is checked against the city's buildings in rules.test.ts.
 */
export const SKYDIVE_COURSES: readonly SkydiveCourse[] = [
  {
    id: 1,
    name: 'Maravela Hop',
    note: 'jump from the Hotel Maravela roof, east edge',
    start: { x: -9, z: -27 },
    // Off the hotel's east edge at a run (about 6 m/s) the fall carries 16 m east in 42 m of drop.
    gates: [hoop(-2, 34, -27, 6), hoop(1, 24, -27, 5.5), hoop(4, 14, -27, 5)],
    pad: { x: 1, z: -27, radius: 6, bullseye: 2.5 },
    medals: { bronze: seconds(9), silver: seconds(7), gold: seconds(5.5) },
  },
  {
    id: 2,
    name: 'Palma Plunge',
    note: 'jump from the Palma de Sal roof, east edge',
    start: { x: -114, z: 44 },
    gates: [hoop(-105, 84, 44, 9), hoop(-98, 65, 44, 9), hoop(-83, 21, 44, 9)],
    pad: { x: -78, z: 44, radius: 10, bullseye: 3.5 },
    medals: { bronze: seconds(24), silver: seconds(17), gold: seconds(12) },
  },
  {
    id: 3,
    name: 'Avenue Drop',
    note: 'jump from a helicopter at 230 m over Lantern Bridge, flying south at 30 m/s or more',
    start: { x: 0, z: -340 },
    // The wingsuit's own neutral glide from a 30 m/s exit (one ring per 50 to 80 m of it), down the long north-south avenue.
    gates: [
      gateFacing(0, 230, -340, 0, 0, 1, 14),
      gateFacing(0, 192, -250, 0, 0, 1, 14),
      gateFacing(0, 158, -200, 0, 0, 1, 14),
      gateFacing(0, 106, -135, 0, 0, 1, 14),
      gateFacing(0, 52, -54, 0, 0, 1, 14),
    ],
    pad: { x: 0, z: 27, radius: 11, bullseye: 4 },
    medals: { bronze: seconds(75), silver: seconds(55), gold: seconds(45) },
  },
];

export const courseOf = (id: number): SkydiveCourse | undefined => SKYDIVE_COURSES.find((c) => c.id === id);

/** A missed gate adds this, and a landing in the pad or on the bullseye takes this off. */
export const MISS_PENALTY_TICKS = seconds(2);
export const PAD_BONUS_TICKS = seconds(0.5);
export const BULLSEYE_BONUS_TICKS = seconds(1);
/** After the last gate, this long to touch down in the pad. */
export const LANDING_LIMIT_TICKS = seconds(60);
/** More than this from the line between the previous and the next gate ends the run (m). */
export const CORRIDOR = 150;
/** The leaderboard shows this many of a course's best times. */
export const SKYDIVE_BOARD_SIZE = 5;

export const Medal = { None: 0, Bronze: 1, Silver: 2, Gold: 3 } as const;
export type Medal = (typeof Medal)[keyof typeof Medal];

/** First-clear payouts by medal tier ($); repeats pay REPEAT_PAYOUT, at most once per REPEAT_COOLDOWN_TICKS per course. */
export const MEDAL_PAYOUT: Readonly<Record<Medal, number>> = { 0: 0, 1: 500, 2: 1500, 3: 4000 };
export const REPEAT_PAYOUT = 100;
export const REPEAT_COOLDOWN_TICKS = 5 * 60 * TICK_HZ;

export type SkydivePhase = 'idle' | 'running' | 'finished' | 'failed';
export const SKYDIVE_PHASES: readonly SkydivePhase[] = ['idle', 'running', 'finished', 'failed'];

export const SkydiveFail = { None: 0, Died: 1, Landed: 2, OffCourse: 3, TooSlow: 4 } as const;
export type SkydiveFail = (typeof SkydiveFail)[keyof typeof SkydiveFail];

/** One player as the race sees them each tick. */
export interface SkydivePlayer {
  id: number;
  x: number;
  y: number;
  z: number;
  /** In MoveMode.Fall: free fall, wingsuit, canopy or jetpack. */
  airborne: boolean;
  dead: boolean;
}

export interface SkydiveRun {
  phase: SkydivePhase;
  course: number;
  /** The next gate to take (1..gates), 0 when not running. After the last gate: gates.length (the landing). */
  gate: number;
  startTick: number;
  misses: number;
  /** Gates taken through their inner third. */
  core: number;
  /** The adjusted time of the run that just finished, in ticks (0 if none yet). */
  lastTime: number;
  medal: Medal;
  fail: SkydiveFail;
}

export interface SkydiveEntry {
  player: number;
  time: number;
}

/** A finished run, for the server to pay out. */
export interface SkydiveResult {
  id: number;
  course: number;
  time: number;
  medal: Medal;
  /** The best medal tier this player had on this course before this run. */
  previousMedal: Medal;
}

const idleRun = (course = 0): SkydiveRun => ({ phase: 'idle', course, gate: 0, startTick: 0, misses: 0, core: 0, lastTime: 0, medal: 0, fail: 0 });

export function medalFor(course: SkydiveCourse, time: number, misses: number): Medal {
  if (time <= course.medals.gold && misses === 0) return Medal.Gold;
  if (time <= course.medals.silver) return Medal.Silver;
  if (time <= course.medals.bronze) return Medal.Bronze;
  return Medal.None;
}

/** The segment from the player's last position to this one against the line between two gate centres: how far off the course they are. */
function offCourse(a: Gate, b: Gate, p: Point3): number {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const abz = b.z - a.z;
  const len2 = abx * abx + aby * aby + abz * abz || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * abx + (p.y - a.y) * aby + (p.z - a.z) * abz) / len2));
  return Math.hypot(p.x - (a.x + abx * t), p.y - (a.y + aby * t), p.z - (a.z + abz * t));
}

export class SkydiveRace {
  /** Bumps whenever any leaderboard changes. */
  boardRevision = 0;
  private readonly runs = new Map<number, SkydiveRun>();
  private readonly last = new Map<number, Point3>();
  private readonly lastCourse = new Map<number, number>();
  private readonly lastGateTick = new Map<number, number>();
  private readonly best = new Map<number, Map<number, number>>();
  private readonly medals = new Map<number, Map<number, Medal>>();
  /** The course whose board changed last: what a player who hasn't flown one is shown. */
  latestCourse = 0;
  private changed = new Set<number>();
  private results: SkydiveResult[] = [];

  runOf(id: number): SkydiveRun {
    return this.runs.get(id) ?? idleRun(this.lastCourse.get(id) ?? 0);
  }

  bestOf(id: number, course: number): number {
    return this.best.get(course)?.get(id) ?? 0;
  }

  medalOf(id: number, course: number): Medal {
    return this.medals.get(course)?.get(id) ?? Medal.None;
  }

  /** A course's best times, fastest first, one per player. */
  board(course: number): SkydiveEntry[] {
    const times = this.best.get(course);
    if (!times) return [];
    return [...times].map(([player, time]) => ({ player, time })).sort((a, b) => a.time - b.time || a.player - b.player).slice(0, SKYDIVE_BOARD_SIZE);
  }

  /** 1-based place on the course's board, 0 if the player has no time yet or is off it. */
  rankOf(id: number, course: number): number {
    return this.board(course).findIndex((e) => e.player === id) + 1;
  }

  takeChanged(): Set<number> {
    const out = this.changed;
    // Nothing changed (nearly every tick): hand back the same empty set, allocate nothing.
    if (out.size > 0) this.changed = new Set();
    return out;
  }

  takeResults(): SkydiveResult[] {
    const out = this.results;
    if (out.length > 0) this.results = [];
    return out;
  }

  remove(id: number): void {
    this.runs.delete(id);
    this.last.delete(id);
    this.lastCourse.delete(id);
    this.lastGateTick.delete(id);
    let had = false;
    for (const times of this.best.values()) had = times.delete(id) || had;
    for (const m of this.medals.values()) m.delete(id);
    if (had) this.boardRevision++;
  }

  step(tick: number, players: Iterable<SkydivePlayer>): void {
    for (const p of players) {
      // Each player's last position is one object, updated in place: nothing is allocated for someone not on a course.
      let prev = this.last.get(p.id);
      const had = prev !== undefined;
      if (prev) {
        // tryStart and stepRun need where they were, so keep a copy only while they might use it.
        const run = this.runs.get(p.id);
        if (run?.phase === 'running') this.stepRun(tick, p, { x: p.x, y: p.y, z: p.z }, { x: prev.x, y: prev.y, z: prev.z }, run);
        else if (p.airborne && !p.dead) this.tryStart(tick, p, { x: p.x, y: p.y, z: p.z }, prev);
      } else prev = { x: p.x, y: p.y, z: p.z };
      prev.x = p.x;
      prev.y = p.y;
      prev.z = p.z;
      if (!had) this.last.set(p.id, prev);
    }
  }

  private tryStart(tick: number, p: SkydivePlayer, here: Point3, prev: Point3): void {
    for (const course of SKYDIVE_COURSES) {
      const first = course.gates[0]!;
      const r = crossGate(prev, here, first);
      if (r.crossing !== 'pass') continue;
      this.lastCourse.set(p.id, course.id);
      this.lastGateTick.set(p.id, tick);
      this.set(p.id, { phase: 'running', course: course.id, gate: 1, startTick: tick, misses: 0, core: isCoreHit(r.dist, first) ? 1 : 0, lastTime: 0, medal: 0, fail: 0 });
      return;
    }
  }

  private stepRun(tick: number, p: SkydivePlayer, here: Point3, prev: Point3, run: SkydiveRun): void {
    const course = courseOf(run.course)!;
    const gates = course.gates;
    if (p.dead) return this.fail(p.id, run, SkydiveFail.Died);
    const limit = run.gate >= gates.length ? LANDING_LIMIT_TICKS : 5 * 60 * TICK_HZ;
    const since = run.gate >= gates.length ? (this.lastGateTick.get(p.id) ?? run.startTick) : run.startTick;
    if (tick - since > limit) return this.fail(p.id, run, SkydiveFail.TooSlow);
    if (run.gate < gates.length) {
      const next = gates[run.gate]!;
      if (offCourse(gates[Math.max(0, run.gate - 1)]!, next, here) > CORRIDOR + next.radius) return this.fail(p.id, run, SkydiveFail.OffCourse);
      const r = crossGate(prev, here, next);
      if (r.crossing === 'pass') {
        this.lastGateTick.set(p.id, tick);
        this.set(p.id, { ...run, gate: run.gate + 1, core: run.core + (isCoreHit(r.dist, next) ? 1 : 0) });
        return;
      }
      if (r.crossing === 'miss') {
        this.lastGateTick.set(p.id, tick);
        this.set(p.id, { ...run, gate: run.gate + 1, misses: run.misses + 1 });
        return;
      }
      // On the ground before the last gate: the run is over.
      if (!p.airborne) this.fail(p.id, run, SkydiveFail.Landed);
      return;
    }
    // Past the last gate: touch down in the pad.
    if (p.airborne) return;
    const d = Math.hypot(p.x - course.pad.x, p.z - course.pad.z);
    if (d <= course.pad.radius) this.finish(tick, p.id, run, course, d);
  }

  private finish(tick: number, id: number, run: SkydiveRun, course: SkydiveCourse, d: number): void {
    const bonus = d <= course.pad.bullseye ? BULLSEYE_BONUS_TICKS : PAD_BONUS_TICKS;
    const time = Math.max(1, tick - run.startTick + run.misses * MISS_PENALTY_TICKS - bonus);
    const medal = medalFor(course, time, run.misses);
    const previousMedal = this.medalOf(id, course.id);
    this.set(id, { ...run, phase: 'finished', gate: 0, startTick: 0, lastTime: time, medal, fail: 0 });
    let times = this.best.get(course.id);
    if (!times) this.best.set(course.id, (times = new Map()));
    const old = times.get(id);
    if (old === undefined || time < old) {
      times.set(id, time);
      this.latestCourse = course.id;
      this.boardRevision++;
    }
    if (medal > previousMedal) {
      let m = this.medals.get(course.id);
      if (!m) this.medals.set(course.id, (m = new Map()));
      m.set(id, medal);
    }
    this.results.push({ id, course: course.id, time, medal, previousMedal });
  }

  private fail(id: number, run: SkydiveRun, why: SkydiveFail): void {
    this.set(id, { ...idleRun(run.course), phase: 'failed', fail: why });
  }

  private set(id: number, run: SkydiveRun): void {
    this.runs.set(id, run);
    this.changed.add(id);
  }
}
