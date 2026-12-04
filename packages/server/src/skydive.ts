import { Medal, MEDAL_PAYOUT, MessageType, REPEAT_COOLDOWN_TICKS, REPEAT_PAYOUT, SKYDIVE_PHASES, SkydiveRace, MoveMode, isDead, type Simulation, type SkydivePlayer, type SkydiveStateMessage, type Wallet } from '@game/shared';

type Send = (id: number, message: SkydiveStateMessage) => void;

/**
 * Skydiving ring courses on the server: one race per room (rules in shared/skydive). It watches where each flying
 * player is, so there is nothing to ask the client; it sends a player their own run when it changes, and everyone on
 * the same course the board when that changes. One swept ray-disc test per running player per tick, nothing for
 * anyone else. Payouts go through the wallet: a medal tier pays once, repeats pay a little on a timer.
 */
export class Skydive {
  readonly race = new SkydiveRace();
  private sentBoard = -1;
  private readonly dirty = new Set<number>();
  private readonly joined = new Set<number>();
  /** Per player and course: the tick a repeat payout was last made. */
  private readonly lastRepeat = new Map<string, number>();

  constructor(
    private readonly sim: Simulation,
    private readonly wallet?: Wallet,
  ) {}

  join(id: number): void {
    this.joined.add(id);
    this.dirty.add(id);
  }

  remove(id: number): void {
    this.joined.delete(id);
    this.dirty.delete(id);
    for (const key of [...this.lastRepeat.keys()]) if (key.startsWith(`${id}:`)) this.lastRepeat.delete(key);
    this.race.remove(id);
  }

  /** Once per server tick, after movement. */
  step(tick: number): void {
    this.race.step(tick, this.players());
    for (const id of this.race.takeChanged()) this.dirty.add(id);
    for (const r of this.race.takeResults()) this.pay(tick, r.id, r.course, r.medal, r.previousMedal);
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

  stateFor(id: number): SkydiveStateMessage {
    const run = this.race.runOf(id);
    const phase = SKYDIVE_PHASES.includes(run.phase) ? run.phase : 'idle';
    const boardCourse = run.course || this.race.latestCourse;
    return {
      type: MessageType.SkydiveState,
      boardCourse,
      board: this.race.board(boardCourse),
      you: { phase, course: run.course, gate: run.gate, startTick: run.startTick, misses: run.misses, core: run.core, lastTime: run.lastTime, medal: run.medal, fail: run.fail, best: this.race.bestOf(id, run.course), rank: this.race.rankOf(id, run.course) },
    };
  }

  private pay(tick: number, id: number, course: number, medal: Medal, previous: Medal): void {
    if (!this.wallet || medal === Medal.None) return;
    if (medal > previous) {
      this.wallet.give(id, MEDAL_PAYOUT[medal], 'skydive medal');
      return;
    }
    const key = `${id}:${course}`;
    const last = this.lastRepeat.get(key);
    if (last !== undefined && tick - last < REPEAT_COOLDOWN_TICKS) return;
    this.lastRepeat.set(key, tick);
    this.wallet.give(id, REPEAT_PAYOUT, 'skydive repeat');
  }

  /** One scratch object, refilled for each player (the race reads it at once and keeps nothing), so a tick allocates nothing per player. */
  private readonly scratch: SkydivePlayer = { id: 0, x: 0, y: 0, z: 0, airborne: false, dead: false };

  private *players(): Iterable<SkydivePlayer> {
    const out = this.scratch;
    for (const [id, p] of this.sim.players) {
      if (!this.joined.has(id)) continue;
      out.id = id;
      out.x = p.x;
      out.y = p.y;
      out.z = p.z;
      out.airborne = p.mode === MoveMode.Fall;
      out.dead = isDead(p);
      yield out;
    }
  }
}
