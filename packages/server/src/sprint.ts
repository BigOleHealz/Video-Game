import { MessageType, SPRINT_PHASES, SprintRace, type Simulation, type SprintStateMessage } from '@game/shared';

type Send = (id: number, message: SprintStateMessage) => void;

/**
 * Marina Sprint on the server: one race per room (rules in shared/sprint). It watches where each player is and
 * whether they are in a vehicle, so there is nothing to ask the client; it sends a player their own run when it
 * changes, and everyone the leaderboard when that changes. Costs a few comparisons per player per tick.
 */
export class Sprint {
  readonly race = new SprintRace();
  private sentBoard = -1;
  private readonly dirty = new Set<number>();
  private readonly joined = new Set<number>();

  constructor(private readonly sim: Simulation) {}

  join(id: number): void {
    this.joined.add(id);
    // A newcomer gets the board once.
    this.dirty.add(id);
  }

  remove(id: number): void {
    this.joined.delete(id);
    this.dirty.delete(id);
    // If they were on the board, flush() sees the revision move and tells the rest.
    this.race.remove(id);
  }

  /** Once per server tick, after movement. */
  step(tick: number): void {
    this.race.step(tick, this.players());
    for (const id of this.race.takeChanged()) this.dirty.add(id);
  }

  /** Sends a player their run when it changed, and everyone the board when it changed. */
  flush(ids: Iterable<number>, send: Send): void {
    const boardChanged = this.race.boardRevision !== this.sentBoard;
    this.sentBoard = this.race.boardRevision;
    for (const id of ids) {
      if (!boardChanged && !this.dirty.has(id)) continue;
      send(id, this.stateFor(id));
    }
    this.dirty.clear();
  }

  stateFor(id: number): SprintStateMessage {
    const run = this.race.runOf(id);
    return {
      type: MessageType.SprintState,
      board: this.race.board(),
      you: { phase: SPRINT_PHASES.includes(run.phase) ? run.phase : 'idle', gate: run.gate, startTick: run.startTick, lastTime: run.lastTime, best: this.race.bestOf(id), rank: this.race.rankOf(id) },
    };
  }

  private *players(): Iterable<{ id: number; x: number; z: number; inVehicle: boolean }> {
    for (const [id, p] of this.sim.players) if (this.joined.has(id)) yield { id, x: p.x, z: p.z, inVehicle: p.vehicle !== 0 };
  }
}
