import { BOUNTY_CLAIM_DELAY_S, BOUNTY_REPEAT_S, BOUNTY_STATE_TYPE, BOUNTY_STREAK_START, BountyKind, TICK_HZ, bountyAt, toCell, wireName, type BountyStateMessage } from '@game/shared';

export interface BountyHooks {
  /** Bounties run only where this says so (a Free Roam room with enough humans in it). */
  enabled(): boolean;
  /** Pays the claimer. */
  give(id: number, amount: number, reason: string): void;
  /** Is this id a human in the room (an NPC, zombie or nobody can't claim or earn a streak). */
  human(id: number): boolean;
  /** Where a player is now, for the map pin. */
  at(id: number): { x: number; z: number } | undefined;
  /** Two accounts that are friends: a kill between them neither counts nor pays. Optional. */
  friends?: ((a: number, b: number) => boolean) | undefined;
}

/** How often (s) the public bounty's amount and position go out while it is live. */
const UPDATE_S = 3;

/**
 * Player bounties (docs/PLAN.md "Player bounties", shared/bounty.ts for the numbers). A streak of player kills puts a
 * bounty on the killer; the biggest one is public (one target, one marker); whoever kills the target is paid by the
 * server. Per room; session-only. Cash goes out through `give` (the wallet), nothing is saved here.
 */
export class Bounties {
  /** Player kills since each player last died. */
  private readonly streak = new Map<number, number>();
  /** Players carrying a bounty, with the tick it was placed. */
  private readonly board = new Map<number, number>();
  /** `attacker:victim` → tick of the last counted kill, for the repeat-kill cooldown. */
  private readonly lastKill = new Map<string, number>();
  /** The public target now, 0 for none. */
  private top = 0;
  private lastSent = -Infinity;
  private readonly outbox: BountyStateMessage[] = [];
  private readonly fresh = new Set<number>();

  constructor(private readonly hooks: BountyHooks) {}

  /** A newcomer or a reconnecting client needs the picture. */
  join(id: number): void {
    this.fresh.add(id);
  }

  /** What `target` is worth now (0 if they carry none). */
  amount(target: number, tick: number): number {
    const placed = this.board.get(target);
    if (placed === undefined) return 0;
    return bountyAt(this.streak.get(target) ?? 0, (tick - placed) / TICK_HZ);
  }

  /** The public target (0 for none). */
  get target(): number {
    return this.top;
  }

  streakOf(id: number): number {
    return this.streak.get(id) ?? 0;
  }

  /** A player died. `attacker` is whoever the combat code credited (0 for nobody). */
  killed(victim: number, attacker: number, tick: number): void {
    if (!this.hooks.enabled()) return;
    const placed = this.board.get(victim);
    const wasBounty = placed !== undefined;
    const worth = this.amount(victim, tick);
    const credited = attacker !== victim && this.hooks.human(attacker);
    this.streak.delete(victim);
    this.board.delete(victim);
    const payable = wasBounty && credited && worth > 0 && !this.hooks.friends?.(attacker, victim) && tick - placed >= BOUNTY_CLAIM_DELAY_S * TICK_HZ;
    if (payable) {
      this.hooks.give(attacker, worth, 'bounty');
      this.emit(BountyKind.Claimed, victim, attacker, worth);
    } else if (wasBounty && victim === this.top) {
      this.emit(BountyKind.Cleared, victim, 0, 0);
    }
    if (credited && !this.hooks.friends?.(attacker, victim)) {
      const key = `${attacker}:${victim}`;
      const last = this.lastKill.get(key);
      if (last === undefined || tick - last >= BOUNTY_REPEAT_S * TICK_HZ) {
        this.lastKill.set(key, tick);
        const next = this.streakOf(attacker) + 1;
        this.streak.set(attacker, next);
        if (next >= BOUNTY_STREAK_START && !this.board.has(attacker)) this.board.set(attacker, tick);
      }
    }
    this.reselect(tick, wasBounty);
  }

  /** A player left the room: their bounty ends with no payout. */
  left(id: number, tick: number): void {
    const was = this.board.has(id);
    this.streak.delete(id);
    this.board.delete(id);
    this.fresh.delete(id);
    for (const key of [...this.lastKill.keys()]) {
      const [a, v] = key.split(':');
      if (Number(a) === id || Number(v) === id) this.lastKill.delete(key);
    }
    if (was && id === this.top) this.emit(BountyKind.Cleared, id, 0, 0);
    this.reselect(tick, was);
  }

  /** Once a tick: costs nothing but a modulo until a second has passed. */
  step(tick: number): void {
    if (tick % TICK_HZ !== 0) return;
    if (!this.hooks.enabled()) {
      if (this.top) {
        this.emit(BountyKind.Cleared, this.top, 0, 0);
        this.board.clear();
        this.streak.clear();
        this.top = 0;
        this.send(tick);
      }
      return;
    }
    this.reselect(tick, false);
    if (this.top && tick - this.lastSent >= UPDATE_S * TICK_HZ) this.send(tick);
  }

  /** Picks the public target: the biggest bounty, the lowest id on a tie. Announces a change. */
  private reselect(tick: number, changed: boolean): void {
    let best = 0;
    let bestAmount = 0;
    for (const id of this.board.keys()) {
      const a = this.amount(id, tick);
      if (a > bestAmount || (a === bestAmount && a > 0 && id < best)) {
        best = id;
        bestAmount = a;
      }
    }
    if (best !== this.top || (changed && best)) {
      this.top = best;
      this.send(tick);
    }
  }

  private emit(kind: number, target: number, killer: number, amount: number): void {
    this.outbox.push({ type: BOUNTY_STATE_TYPE, kind, target, killer, amount, cx: 0, cz: 0, targetName: '', killerName: '' });
  }

  /** Queues the public state for everyone. */
  private send(tick: number): void {
    this.outbox.push(this.state(tick));
    this.lastSent = tick;
  }

  private state(tick: number): BountyStateMessage {
    const at = this.top ? this.hooks.at(this.top) : undefined;
    const amount = this.top ? this.amount(this.top, tick) : 0;
    return { type: BOUNTY_STATE_TYPE, kind: BountyKind.State, target: this.top, killer: 0, amount, cx: at ? toCell(at.x) : 0, cz: at ? toCell(at.z) : 0, targetName: '', killerName: '' };
  }

  /** Sends the queued events to the room, and the baseline to anyone who just joined. */
  flush(players: Iterable<number>, send: (id: number, message: BountyStateMessage) => void, tick: number, nameOf: (id: number) => string = () => ''): void {
    const events = this.outbox.splice(0);
    for (const m of events) {
      m.targetName = wireName(nameOf(m.target));
      m.killerName = wireName(nameOf(m.killer));
    }
    const newcomers = this.fresh.size ? [...this.fresh] : [];
    this.fresh.clear();
    if (!events.length && !newcomers.length) return;
    const all = [...players];
    for (const id of all) {
      if (newcomers.includes(id)) continue;
      for (const m of events) send(id, m);
    }
    if (newcomers.length && this.top) {
      const state = this.state(tick);
      state.targetName = wireName(nameOf(state.target));
      for (const id of newcomers) send(id, state);
    }
  }
}
