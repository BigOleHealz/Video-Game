import { Buttons, MAINLAND, MAX_HEAT, type InputCommand } from '@game/shared';
import { setFlagsFromString } from 'node:v8';
import type { Room } from './room';

/**
 * Game ticks of the warm-up room main.ts runs before the server takes players: 20 s of game time, about 2 s on CI's
 * cores and 12 to 15 s on Render's half CPU (its logs, 2026-12-03), most of it V8 compiling on that half CPU.
 */
export const WARM_UP_TICKS = 600;
/** What the warm-up room went through, at its end: a test checks it still covers a chase. */
export interface WarmUpReport {
  ticks: number;
  /** The driver is still in the car. */
  driving: boolean;
  /** Building chunks down. */
  chunks: number;
  /** Of them, a mansion's (its own support code). */
  mansionChunks: number;
  /** Police cars and officers on foot chasing. */
  cruisers: number;
  officers: number;
}

/**
 * Warm-up rooms played side by side. A real room's callbacks are new closures, and a call site that had only ever seen
 * the warm-up room's was optimised for that one function: the first real room deoptimised it ("wrong call target", 13
 * of the 91 deopts in a replayed perf run after a one-room warm-up). Two rooms make those call sites closure-agnostic.
 */
export const WARM_UP_ROOMS = 2;

/** Players in the warm-up room: one driving, the rest walking laps, some sprinting and some firing. */
const WALKERS = 9;

/**
 * Plays a throwaway room through what a busy room does, so V8 has compiled the tick's code before anyone joins: people
 * walking, sprinting and shooting, a car driven round, a building blown open, and a five-star chase (cruisers,
 * officers on foot, the helicopter). Without it the first chase on a fresh server ran in V8's interpreter and baseline
 * tiers for 10 s and more: about a third over the warm cost per tick, on a server that runs for hours after it.
 *
 * `makeRoom` makes a room as the server's own are made, with these options on top: the police on for everyone and
 * every player kept at five stars. The room is disposed afterwards.
 */
export function warmUp(makeRoom: (extra: { policeOn: boolean; startingHeat: number; k9s: boolean }) => Room, ticks = WARM_UP_TICKS, rooms = WARM_UP_ROOMS): WarmUpReport {
  tierUpSooner();
  const plays = Array.from({ length: Math.max(1, rooms) }, () => play(makeRoom({ policeOn: true, startingHeat: MAX_HEAT, k9s: false }), ticks));
  // Step the rooms in turn, so every call site in the tick sees each room's own callbacks (closures) before V8 optimises it.
  for (let t = 1; t <= ticks; t++) for (const p of plays) p.step(t);
  const report = plays[0]!.report();
  for (const p of plays) p.room.dispose();
  return report;
}

/**
 * V8 optimises a function with TurboFan once it has run about `invocation-count-for-turbofan` (3000) times its own
 * length. The tick's top-level systems run once a tick, so on the default they stayed in the baseline tier for 3000
 * ticks (100 s of play) after a deploy: the warm-up's 600 ticks left room.step, police.step and the rest unoptimised,
 * and the perf gate measured them there (11 to 15% of the tick, 2026-12-06). A lower count gets them optimised inside
 * the warm-up. It is process-wide and only moves tiering earlier: the code that runs, and what it computes, are the same.
 */
export const TURBOFAN_INVOCATIONS = 400;

/**
 * TurboFan's inlining budget (bytecode bytes): one inlined call and the total per optimised function, about 1.5 times
 * and twice V8's defaults (460, 920). The tick's hot paths are long chains of small methods (a traffic car's step into
 * steerLane, advance, ahead and the physics queries) that ran out of budget partway; a tick-replay A/B read 1 to 2%
 * faster with these (2026-12-10, #1157), and a budget of 2000/6000 read slower again. Same code, same results.
 */
export const INLINE_BYTECODE = 700;
export const INLINE_BYTECODE_CUMULATIVE = 2000;

function tierUpSooner(): void {
  setFlagsFromString(`--invocation-count-for-turbofan=${TURBOFAN_INVOCATIONS}`);
  setFlagsFromString(`--max-inlined-bytecode-size=${INLINE_BYTECODE}`);
  setFlagsFromString(`--max-inlined-bytecode-size-cumulative=${INLINE_BYTECODE_CUMULATIVE}`);
}

/** One warm-up room's script: the driver, the walkers and the blasts. */
function play(room: Room, ticks: number): { room: Room; step(t: number): void; report(): WarmUpReport } {
  const car = MAINLAND.vehicles[0]!;
  const cafe = MAINLAND.buildings.find((b) => b.id === 'cafe');
  const palazzo = room.sim.layout.buildings.find((b) => b.id === 'estate-palazzo-mare');
  const driver = room.addPlayer({ x: car.x + 2.5, z: car.z, yaw: car.yaw }).id;
  const walkers = Array.from({ length: WALKERS }, () => room.addPlayer().id);
  return {
    room,
    step(t: number): void {
      const seq = t;
      // Into the car at once, then round in wide circles, hitting what it hits.
      const drive: InputCommand = t < 15
        ? { seq, moveX: 0, moveZ: 0, yaw: car.yaw, buttons: t === 2 ? Buttons.Use : 0 }
        : { seq, moveX: Math.sin(t / 90) * 0.6, moveZ: -1, yaw: 0, buttons: 0 };
      room.receiveInputs(driver, [drive]);
      walkers.forEach((id, i) => {
        const buttons = (i % 3 === 0 ? Buttons.Sprint : 0) | (i % 4 === 1 && t % 40 < 8 ? Buttons.Fire : 0);
        room.receiveInputs(id, [{ seq, moveX: 0.3, moveZ: -1, yaw: i * 0.7 + (t / 30) * 0.4, buttons }]);
      });
      // A building blown open: destruction, the collapse and its crush, rubble and glass. On its north face, away from
      // the car's circles (they once ran through the first hole into the second blast and killed the driver).
      if (cafe && (t === Math.floor(ticks / 3) || t === Math.floor(ticks / 2))) room.combat.blast(cafe.x, 1.2, cafe.z - cafe.d / 2, room.tick, 0, 0, 3);
      // A mansion's first damage runs its own support code (house-chunks, the reach rule): about 20 ms cold, 10 warm.
      if (palazzo && t === Math.floor((ticks * 2) / 3)) room.combat.blast(palazzo.x, 1.5, palazzo.z + palazzo.d / 2, room.tick, 0, 0, 3);
      room.step();
    },
    report: () => ({
      ticks,
      driving: !!room.sim.players.get(driver)?.vehicle,
      chunks: room.sim.destruction.destroyedCount,
      mansionChunks: mansionDown(room),
      cruisers: room.pursuit.cruisers.size,
      officers: room.police.targets().length,
    }),
  };
}

function mansionDown(room: Room): number {
  const d = room.sim.destruction;
  const b = d.buildings.find((x) => x.id === 'estate-palazzo-mare');
  return b ? d.downIn(b) : 0;
}
