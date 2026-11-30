import { TICK_HZ } from '../constants';

/**
 * Marina Sprint: a five-gate driving time trial round the Brickell grid with a session leaderboard. Pure and
 * deterministic (the clock is the server tick), so the server owns one `SprintRace` per room and tests drive it
 * with plain numbers.
 *
 * Roll through gate 1 in a vehicle to start the clock, take gates 2 to 5 in order, and the time you cross the
 * last one is your result. Getting out, or taking longer than the limit, ends the run.
 */

export interface SprintGate {
  x: number;
  z: number;
}

/** The course: out of the Mangle Café corner east, up the east avenue, west along the next street, and back down. */
export const SPRINT_GATES: readonly SprintGate[] = [
  { x: 0, z: 27 },
  { x: 32, z: 27 },
  { x: 32, z: -9 },
  { x: -38, z: -9 },
  { x: -38, z: 27 },
];
/** A gate counts when a vehicle is this close to its centre (a street is 10 m wide). */
export const SPRINT_GATE_RADIUS = 6.5;
/** A run that takes longer than this is abandoned. */
export const SPRINT_LIMIT_TICKS = 3 * 60 * TICK_HZ;
/** The leaderboard shows this many of the room's best times. */
export const SPRINT_BOARD_SIZE = 5;

export type SprintPhase = 'idle' | 'running' | 'finished' | 'abandoned';
export const SPRINT_PHASES: readonly SprintPhase[] = ['idle', 'running', 'finished', 'abandoned'];

/** One player as the race sees them each tick. */
export interface SprintPlayer {
  id: number;
  x: number;
  z: number;
  inVehicle: boolean;
}

export interface SprintRun {
  phase: SprintPhase;
  /** The next gate to take (1..gates), 0 when not running. */
  gate: number;
  startTick: number;
  /** The time of the run that just finished, in ticks (0 if none yet). */
  lastTime: number;
}

export interface SprintEntry {
  player: number;
  time: number;
}

const near = (g: SprintGate, p: SprintPlayer): boolean => Math.hypot(p.x - g.x, p.z - g.z) <= SPRINT_GATE_RADIUS;

export class SprintRace {
  /** Bumps whenever the leaderboard changes. */
  boardRevision = 0;
  private readonly runs = new Map<number, SprintRun>();
  private readonly best = new Map<number, number>();
  /** Players standing in the start gate, so passing through it once starts one run, not many. */
  private readonly inStart = new Set<number>();
  private changed = new Set<number>();

  runOf(id: number): SprintRun {
    return this.runs.get(id) ?? { phase: 'idle', gate: 0, startTick: 0, lastTime: 0 };
  }

  bestOf(id: number): number {
    return this.best.get(id) ?? 0;
  }

  /** The room's best times, fastest first, one per player. */
  board(): SprintEntry[] {
    return [...this.best].map(([player, time]) => ({ player, time })).sort((a, b) => a.time - b.time || a.player - b.player).slice(0, SPRINT_BOARD_SIZE);
  }

  /** 1-based place on the board, 0 if the player has no time yet or is off it. */
  rankOf(id: number): number {
    return this.board().findIndex((e) => e.player === id) + 1;
  }

  /** Players whose own run changed since the last call. */
  takeChanged(): Set<number> {
    const out = this.changed;
    this.changed = new Set();
    return out;
  }

  remove(id: number): void {
    const had = this.best.delete(id);
    this.runs.delete(id);
    this.inStart.delete(id);
    if (had) this.boardRevision++;
  }

  step(tick: number, players: Iterable<SprintPlayer>): void {
    for (const p of players) {
      const run = this.runOf(p.id);
      const inGate0 = p.inVehicle && near(SPRINT_GATES[0]!, p);
      if (run.phase === 'running') {
        if (!p.inVehicle || tick - run.startTick > SPRINT_LIMIT_TICKS) {
          this.set(p.id, { phase: 'abandoned', gate: 0, startTick: 0, lastTime: 0 });
        } else if (near(SPRINT_GATES[run.gate]!, p)) {
          if (run.gate === SPRINT_GATES.length - 1) this.finish(p.id, tick - run.startTick);
          else this.set(p.id, { ...run, gate: run.gate + 1 });
        }
      } else if (inGate0 && !this.inStart.has(p.id)) {
        this.set(p.id, { phase: 'running', gate: 1, startTick: tick, lastTime: run.phase === 'finished' ? run.lastTime : 0 });
      }
      if (inGate0) this.inStart.add(p.id);
      else if (!near(SPRINT_GATES[0]!, p)) this.inStart.delete(p.id);
    }
  }

  private finish(id: number, time: number): void {
    this.set(id, { phase: 'finished', gate: 0, startTick: 0, lastTime: time });
    const previous = this.best.get(id);
    if (previous === undefined || time < previous) {
      this.best.set(id, time);
      this.boardRevision++;
    }
  }

  private set(id: number, run: SprintRun): void {
    this.runs.set(id, run);
    this.changed.add(id);
  }
}
