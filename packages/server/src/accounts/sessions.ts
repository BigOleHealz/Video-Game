import type { Role } from '@game/shared';
import type { Clock } from '../loop';
import type { Progress, Store } from './store';

/** What the room says a signed-in player has now (Room.savedState). */
export interface RoomSave {
  cash: number;
  unlocks: string[];
  kills: number;
  deaths: number;
  /** The look the player wears now (16 hex characters). */
  look?: string;
}

/** A signed-in player who is in a room on this server. */
export interface LiveSession {
  account: string;
  name: string;
  role: Role;
  room: string;
  player: number;
  /** Progress as loaded (or last saved): this session's tally and time add to it. */
  base: Progress;
  /** Server clock when the session started. */
  since: number;
  /** The latest progress seen (from the room), written by the next save. */
  latest: Progress;
}

/** A save happens this long after the first unsaved change (write-behind), and on leave and shutdown. */
export const SAVE_DEBOUNCE_MS = 10_000;

/**
 * Signed-in players' progress while they play, and the write-behind saver (docs/ONLINE.md, O2: debounced about 10 s
 * after a change, on leave, and on shutdown, async and never inside the tick). One live session per account per
 * server, so cash can't be duplicated across rooms. Saves for one account run one at a time, and a player who leaves
 * and rejoins before their last save lands picks up the progress being saved, not the stale stored copy.
 */
export class Sessions {
  private readonly live = new Map<string, LiveSession>();
  /** Progress of accounts not online whose last save hasn't landed (it failed, or is in flight). */
  private readonly held = new Map<string, Progress>();
  private readonly chains = new Map<string, Promise<void>>();
  private readonly timers = new Map<string, unknown>();
  /** Saves that failed or were refused, for /healthz and tests. */
  failures = 0;

  constructor(
    private readonly store: Store,
    private readonly clock: Clock,
    private readonly wallNow: () => number = Date.now,
    private readonly debounceMs = SAVE_DEBOUNCE_MS,
    private readonly log: (message: string) => void = (m) => console.warn(m),
  ) {}

  get(account: string): LiveSession | undefined {
    return this.live.get(account);
  }

  get size(): number {
    return this.live.size;
  }

  sessions(): IterableIterator<LiveSession> {
    return this.live.values();
  }

  /** The account's progress to start a session from: whatever is being saved for it, else the store's. */
  async load(account: string): Promise<Progress> {
    await this.chains.get(account);
    const held = this.held.get(account);
    if (held) return { ...held, unlocks: [...held.unlocks] };
    return this.store.progress(account);
  }

  /** The live progress of an online account (fresher than the store), or null. */
  progress(account: string): Progress | null {
    return this.live.get(account)?.latest ?? this.held.get(account) ?? null;
  }

  start(session: Omit<LiveSession, 'latest' | 'since'>): LiveSession {
    const live: LiveSession = { ...session, since: this.clock.now(), latest: session.base };
    this.live.set(session.account, live);
    return live;
  }

  /** The room's current numbers for a live session. Schedules a save if anything changed. */
  update(account: string, now: RoomSave): void {
    const s = this.live.get(account);
    if (!s) return;
    const next: Progress = {
      cash: now.cash,
      kills: s.base.kills + now.kills,
      deaths: s.base.deaths + now.deaths,
      // At least one second, so a played account never looks unplayed (store.ts hasPlayed).
      secondsPlayed: s.base.secondsPlayed + Math.max(s.base.secondsPlayed > 0 ? 0 : 1, Math.floor((this.clock.now() - s.since) / 1000)),
      unlocks: [...new Set([...s.base.unlocks, ...now.unlocks])].sort(),
      look: now.look ?? s.latest.look ?? null,
      version: s.latest.version,
    };
    // Time played alone ticks every second; it rides along with the next real change or the leave save.
    const changed = next.cash !== s.latest.cash || next.kills !== s.latest.kills || next.deaths !== s.latest.deaths || next.unlocks.join() !== s.latest.unlocks.join() || (next.look ?? null) !== (s.latest.look ?? null);
    s.latest = next;
    if (changed && !this.timers.has(account)) this.timers.set(account, this.clock.setTimeout(() => { this.timers.delete(account); void this.save(account); }, this.debounceMs));
  }

  /** The player left (or was moved): a last update, then save now. Returns when the save has landed or failed. */
  end(account: string, now?: RoomSave): Promise<void> {
    if (now) this.update(account, now);
    const s = this.live.get(account);
    if (!s) return this.chains.get(account) ?? Promise.resolve();
    this.live.delete(account);
    this.held.set(account, s.latest);
    return this.save(account);
  }

  /** Forgets an account without saving (it is being deleted). */
  drop(account: string): void {
    this.live.delete(account);
    this.held.delete(account);
    this.clearTimer(account);
  }

  /** Saves every live and held account now (shutdown), and waits for all of it. */
  async flushAll(): Promise<void> {
    const accounts = new Set([...this.live.keys(), ...this.held.keys()]);
    await Promise.all([...accounts].map((a) => this.save(a)));
  }

  private clearTimer(account: string): void {
    const t = this.timers.get(account);
    if (t !== undefined) this.clock.clearTimeout(t);
    this.timers.delete(account);
  }

  /** Queues a save of the account's latest progress behind any save already running for it. */
  private save(account: string): Promise<void> {
    this.clearTimer(account);
    const run = async (): Promise<void> => {
      const s = this.live.get(account);
      const progress = s?.latest ?? this.held.get(account);
      if (!progress) return;
      let version: number | null;
      try {
        version = await this.store.saveProgress(account, progress, this.wallNow());
      } catch (error) {
        this.failures++;
        this.log(`save failed for ${account}: ${String(error)}`);
        if (!s) this.held.set(account, progress);
        return;
      }
      if (version === null) {
        // Someone else saved this account (a second server, or a deleted account): don't overwrite theirs.
        this.failures++;
        this.log(`save refused for ${account}: stored version moved on`);
        this.held.delete(account);
        return;
      }
      const live = this.live.get(account);
      if (live) {
        live.latest = { ...live.latest, version };
        live.base = { ...live.base, version };
      }
      // Held progress is done once the save of exactly it lands.
      if (this.held.get(account) === progress) this.held.delete(account);
      else if (this.held.has(account)) this.held.set(account, { ...this.held.get(account)!, version });
    };
    const chain = (this.chains.get(account) ?? Promise.resolve()).then(run);
    this.chains.set(account, chain);
    void chain.finally(() => { if (this.chains.get(account) === chain) this.chains.delete(account); });
    return chain;
  }
}
