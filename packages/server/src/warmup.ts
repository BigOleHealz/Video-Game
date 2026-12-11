import { Buttons, MAINLAND, MAX_HEAT, physicsStepProbe, type InputCommand } from '@game/shared';
import { setFlagsFromString } from 'node:v8';
import type { MiamiPolyModule } from './miami-zone';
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
 * Ticks of the second warm-up room, played after the first is disposed. A real room's callbacks are new closures, and a
 * call site that had only ever seen the warm-up room's was optimised for that one function: the first real room
 * deoptimised it ("wrong call target", 13 of the 91 deopts in a replayed perf run after a one-room warm-up). A second
 * room makes those call sites closure-agnostic: they deoptimise here and are optimised again before anyone joins.
 * The two rooms used to be stepped side by side for all 600 ticks; one after the other, the second needs only long
 * enough to be re-optimised, and the server never holds two warm-up rooms at once (2026-12-10: a tick replay right
 * after the warm-up read the same, and the warm-up takes two thirds of the time).
 */
export const WARM_UP_RECHECK_TICKS = 200;

/** Players in the warm-up room: one driving, the rest walking laps, some sprinting and some firing. */
const WALKERS = 9;

/**
 * Plays a throwaway room through what a busy room does, so V8 has compiled the tick's code before anyone joins: people
 * walking, sprinting and shooting, a car driven round, a building blown open, and a five-star chase (cruisers,
 * officers on foot, the helicopter). Without it the first chase on a fresh server ran in V8's interpreter and baseline
 * tiers for 10 s and more: about a third over the warm cost per tick, on a server that runs for hours after it.
 *
 * `makeRoom` makes a room as the server's own are made, with these options on top: the police on for everyone and
 * every player kept at five stars. Each room is disposed afterwards. `miamiPoly`: the polygon buildings' module, when
 * Miami's buildings can be destroyed, for the first room's made-up first hit (miami-zone.ts primePoly).
 */
export function warmUp(makeRoom: (extra: { policeOn: boolean; startingHeat: number; k9s: boolean }) => Room, ticks = WARM_UP_TICKS, recheckTicks = WARM_UP_RECHECK_TICKS, miamiPoly?: MiamiPolyModule): WarmUpReport {
  tierUpSooner();
  const extra = { policeOn: true, startingHeat: MAX_HEAT, k9s: false };
  const first = play(makeRoom(extra), ticks);
  for (let t = 1; t <= ticks; t++) first.step(t);
  const report = first.report();
  // Real Miami's ground and seawalls, worked out and made once (miami-zone.ts prime): its first wake is then a tick like
  // any. With the polygon module, a made-up building's first hit too (primePoly), so a real one's isn't V8's first.
  first.room.miami.prime(miamiPoly);
  first.room.dispose();
  if (recheckTicks > 0) {
    const second = play(makeRoom(extra), recheckTicks);
    for (let t = 1; t <= recheckTicks; t++) second.step(t);
    second.room.dispose();
  }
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

/** Steps a timed batch of physicsStepProbe takes. */
const PRIME_BATCH = 200;
/** Steps that use up V8's tiering budget for Rapier's step (about 150 ms unoptimised; V8 queues the compile within a few hundred). */
const PRIME_STEPS = 3000;
/** The batch is optimised once it runs in this share of its unoptimised time (it runs in about a third). */
const PRIME_FASTER = 0.6;
/** Give up waiting after this long (ms) and go on as before: the compile then just lands during the warm-up room. */
export const PRIME_TIMEOUT_MS = 12_000;

export interface PrimeReport {
  ms: number;
  /** The step was seen running optimised before the timeout. */
  optimised: boolean;
}

/**
 * Gets V8 to optimise Rapier's pipeline step (physicsStepProbe) before the first room is built. The compile of that one
 * function takes about 180 MB of scratch memory on a background thread; left to happen on its own, it came mid warm-up,
 * on top of the warm-up rooms, and took the server to its 512 MB limit on Render (OOM-killed in 2 of 5 starts measured
 * at 0.5 CPU, 2026-12-10). Here the process is about 110 MB. It steps a small world until V8 queues the compile, then
 * idles (so the compile has the CPU) and re-times a batch every 100 ms until it runs at optimised speed. The same code
 * runs afterwards either way: only when the compile happens moves.
 */
export async function primePhysicsStep(now: () => number = () => performance.now(), timeoutMs = PRIME_TIMEOUT_MS): Promise<PrimeReport> {
  const start = now();
  const probe = physicsStepProbe();
  try {
    // The fastest of three batches: a batch can only be slowed (preemption, the CPU quota), never sped up, by the host.
    const batch = (): number => {
      let best = Infinity;
      for (let r = 0; r < 3; r++) {
        const t = now();
        for (let i = 0; i < PRIME_BATCH; i++) probe.step();
        best = Math.min(best, now() - t);
      }
      return best;
    };
    // Timed unoptimised first (a few hundred steps in, compiled by V8's baseline tier), then run on until V8 queues the compile.
    for (let i = 0; i < PRIME_BATCH; i++) probe.step();
    const slow = batch();
    for (let i = 0; i < PRIME_STEPS; i++) probe.step();
    while (now() - start < timeoutMs) {
      await new Promise((resolve) => setTimeout(resolve, 100));
      if (batch() < slow * PRIME_FASTER) return { ms: Math.round(now() - start), optimised: true };
    }
    return { ms: Math.round(now() - start), optimised: false };
  } finally {
    probe.free();
  }
}
