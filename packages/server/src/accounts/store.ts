import { randomUUID } from 'node:crypto';
import type { Role } from '@game/shared';
import { MemoryFeatureRequestStore, type FeatureRequestStore } from '../feature-requests/store';

/**
 * Accounts and saved progress (docs/ONLINE.md, O2). The game server is the only writer: the browser never talks to
 * the database. `MemoryStore` keeps `pnpm dev`, unit tests and e2e running with no database; `PostgresStore`
 * (postgres-store.ts) is the same contract over Postgres.
 */
export interface Account {
  /** Our own id (a UUID) for the account: its key everywhere. */
  id: string;
  /** The Google account id it signs in with (dev sign-in uses "dev:" ids). */
  googleSub: string;
  /** null until the player picks one. */
  username: string | null;
  /** When the username was last set (ms since the epoch), for the 30-day rule. */
  usernameChangedAt: number | null;
  role: Role;
  /** Per-account override of the role's monthly free feature requests (O5); null uses the role's default. */
  freeRequestsPerMonth: number | null;
  createdAt: number;
  /** Session tokens issued before this (ms) are refused ("sign out everywhere"). Unset or null: none are. */
  sessionsValidAfter?: number | null;
}

/** What a session saves. Not saved: position, health, heat, weapons (the room resets them). */
export interface Progress {
  cash: number;
  kills: number;
  deaths: number;
  secondsPlayed: number;
  /** Unlock ids (gear owned and the like), sorted. */
  unlocks: string[];
  /** The character's look as 16 hex characters (shared/look.ts), or null until one is chosen. */
  look?: string | null;
  /** Bumped by every save; a save from an older version is refused, so two sessions can't both write. */
  version: number;
}

export const EMPTY_PROGRESS: Readonly<Progress> = Object.freeze({ cash: 0, kills: 0, deaths: 0, secondsPlayed: 0, unlocks: [], version: 0 });

/**
 * Whether the account has played in a room. A save from the home screen (only the look, `/api/look`) bumps the version
 * without playing, and such an account must still start with the starting cash like any new player. A room session
 * always records at least a second played.
 */
export const hasPlayed = (p: Readonly<Progress>): boolean =>
  p.version > 0 && (p.secondsPlayed > 0 || p.kills > 0 || p.deaths > 0 || p.cash > 0 || p.unlocks.length > 0);

export interface RoleChange {
  by: string;
  account: string;
  from: Role;
  to: Role;
  at: number;
}

/** One friendship or friend request, from one account's side. */
export interface FriendLink {
  /** The other account. */
  account: string;
  username: string | null;
  /** `friends` once accepted; else who asked: `incoming` (they asked us) or `outgoing` (we asked them). */
  state: 'friends' | 'incoming' | 'outgoing';
  /** When the request was sent, or accepted for friends (ms since the epoch). */
  at: number;
}

export interface BlockedAccount {
  account: string;
  username: string | null;
}

/** What befriend() did: sent a request, accepted theirs (they had asked us), or nothing (already friends or asked). */
export type BefriendResult = 'requested' | 'friends' | 'already';

export interface Store {
  /** The account, or null if this user has never signed in (or deleted it). */
  account(id: string): Promise<Account | null>;
  /** The account that signs in with this Google account id, made on first sign-in (role player, no username). */
  accountForGoogle(sub: string, now: number): Promise<Account>;
  /** The account holding `username`, ignoring case. */
  accountByUsername(username: string): Promise<Account | null>;
  /** Sets the username, or says it's taken (ignoring case). */
  setUsername(id: string, username: string, now: number): Promise<'ok' | 'taken'>;
  /** Changes a role and writes the audit log. `by` is the account making the change ('system' for the owner pin). */
  setRole(id: string, role: Role, by: string, now: number): Promise<void>;
  /** Saved progress; an account that has never saved gets `EMPTY_PROGRESS`. */
  progress(id: string): Promise<Progress>;
  /**
   * Saves `progress` if the stored version is still `progress.version`, and returns the new version, or null when
   * another save got there first (nothing is written then).
   */
  saveProgress(id: string, progress: Progress, now: number): Promise<number | null>;
  /** Refuses every session token issued before `at` (ms): signs the account out on every device. */
  endSessions(id: string, at: number): Promise<void>;
  /** Removes the account, its progress, its username, friends and blocks for good. The audit log keeps only ids. */
  deleteAccount(id: string): Promise<void>;
  /** Every friend and pending request involving `id`, with the other account's username. */
  friendLinks(id: string): Promise<FriendLink[]>;
  /**
   * `from` asks `to` to be friends. When `to` had already asked `from`, this accepts instead (both asking is
   * agreement). One link per pair, whoever asked.
   */
  befriend(from: string, to: string, now: number): Promise<BefriendResult>;
  /** Ends a friendship or a request between the two, whichever way it went (remove, decline, cancel). */
  unfriend(a: string, b: string): Promise<void>;
  /** `by` blocks `target`: any link between them goes, and `target` can't ask `by` again. */
  block(by: string, target: string, now: number): Promise<void>;
  unblock(by: string, target: string): Promise<void>;
  /** Whom `id` has blocked. */
  blocked(id: string): Promise<BlockedAccount[]>;
  /** Whether either of the two has blocked the other. */
  blockedEither(a: string, b: string): Promise<boolean>;
  /**
   * Accounts that saved progress since `since`, with at least `minSeconds` played and created by `createdBefore`: the
   * active voters an automatic-build threshold scales with (docs/FEATURE-REQUESTS.md, Part 2 "Voting rules").
   */
  activePlayers(since: number, minSeconds: number, createdBefore: number): Promise<number>;
  /** Player feature requests and payments (O5), in the same database. */
  featureRequests(): FeatureRequestStore;
  close(): Promise<void>;
}

const pairKey = (a: string, b: string): string => (a < b ? `${a}|${b}` : `${b}|${a}`);

/** The in-memory store: everything is lost on restart. For dev, tests and e2e. */
export class MemoryStore implements Store {
  private readonly accounts = new Map<string, Account>();
  private readonly saves = new Map<string, Progress>();
  /** When each account last saved (ms since the epoch). */
  private readonly savedAt = new Map<string, number>();
  /** Friend links keyed by the pair (sorted ids joined): who asked, and when it was accepted. */
  private readonly links = new Map<string, { from: string; to: string; at: number; acceptedAt: number | null }>();
  /** Blocks as "by|target". */
  private readonly blocks = new Set<string>();
  readonly audit: RoleChange[] = [];
  private readonly requests = new MemoryFeatureRequestStore();

  featureRequests(): FeatureRequestStore {
    return this.requests;
  }

  async account(id: string): Promise<Account | null> {
    const a = this.accounts.get(id);
    return a ? { ...a } : null;
  }

  async accountForGoogle(sub: string, now: number): Promise<Account> {
    let a = [...this.accounts.values()].find((x) => x.googleSub === sub);
    if (!a) {
      a = { id: randomUUID(), googleSub: sub, username: null, usernameChangedAt: null, role: 'player', freeRequestsPerMonth: null, createdAt: now };
      this.accounts.set(a.id, a);
    }
    return { ...a };
  }

  async accountByUsername(username: string): Promise<Account | null> {
    const key = username.toLowerCase();
    for (const a of this.accounts.values()) if (a.username?.toLowerCase() === key) return { ...a };
    return null;
  }

  async setUsername(id: string, username: string, now: number): Promise<'ok' | 'taken'> {
    const holder = await this.accountByUsername(username);
    if (holder && holder.id !== id) return 'taken';
    const a = this.accounts.get(id);
    if (!a) throw new Error('no such account');
    a.username = username;
    a.usernameChangedAt = now;
    return 'ok';
  }

  async setRole(id: string, role: Role, by: string, now: number): Promise<void> {
    const a = this.accounts.get(id);
    if (!a || a.role === role) return;
    this.audit.push({ by, account: id, from: a.role, to: role, at: now });
    a.role = role;
  }

  async progress(id: string): Promise<Progress> {
    const p = this.saves.get(id) ?? EMPTY_PROGRESS;
    return { ...p, unlocks: [...p.unlocks] };
  }

  async saveProgress(id: string, progress: Progress, now = Date.now()): Promise<number | null> {
    if (!this.accounts.has(id)) return null;
    const stored = this.saves.get(id)?.version ?? 0;
    if (stored !== progress.version) return null;
    const version = stored + 1;
    this.saves.set(id, { ...progress, unlocks: [...progress.unlocks].sort(), version });
    this.savedAt.set(id, now);
    return version;
  }

  async activePlayers(since: number, minSeconds: number, createdBefore: number): Promise<number> {
    let n = 0;
    for (const [id, at] of this.savedAt) {
      const a = this.accounts.get(id);
      if (a && at >= since && a.createdAt <= createdBefore && (this.saves.get(id)?.secondsPlayed ?? 0) >= minSeconds) n++;
    }
    return n;
  }

  async endSessions(id: string, at: number): Promise<void> {
    const account = this.accounts.get(id);
    if (account) account.sessionsValidAfter = at;
  }

  async deleteAccount(id: string): Promise<void> {
    this.accounts.delete(id);
    this.saves.delete(id);
    this.savedAt.delete(id);
    this.requests.forgetAccount(id);
    for (const [key, link] of this.links) if (link.from === id || link.to === id) this.links.delete(key);
    for (const key of this.blocks) if (key.split('|').includes(id)) this.blocks.delete(key);
  }

  async friendLinks(id: string): Promise<FriendLink[]> {
    const out: FriendLink[] = [];
    for (const link of this.links.values()) {
      if (link.from !== id && link.to !== id) continue;
      const other = link.from === id ? link.to : link.from;
      const state = link.acceptedAt !== null ? 'friends' : link.from === id ? 'outgoing' : 'incoming';
      out.push({ account: other, username: this.accounts.get(other)?.username ?? null, state, at: link.acceptedAt ?? link.at });
    }
    return out;
  }

  async befriend(from: string, to: string, now: number): Promise<BefriendResult> {
    if (from === to || !this.accounts.has(from) || !this.accounts.has(to)) throw new Error('no such account');
    const key = pairKey(from, to);
    const link = this.links.get(key);
    if (!link) {
      this.links.set(key, { from, to, at: now, acceptedAt: null });
      return 'requested';
    }
    if (link.acceptedAt !== null || link.from === from) return 'already';
    link.acceptedAt = now;
    return 'friends';
  }

  async unfriend(a: string, b: string): Promise<void> {
    this.links.delete(pairKey(a, b));
  }

  async block(by: string, target: string): Promise<void> {
    if (by === target || !this.accounts.has(target)) return;
    this.links.delete(pairKey(by, target));
    this.blocks.add(`${by}|${target}`);
  }

  async unblock(by: string, target: string): Promise<void> {
    this.blocks.delete(`${by}|${target}`);
  }

  async blocked(id: string): Promise<BlockedAccount[]> {
    const out: BlockedAccount[] = [];
    for (const key of this.blocks) {
      const [by, target] = key.split('|') as [string, string];
      if (by === id) out.push({ account: target, username: this.accounts.get(target)?.username ?? null });
    }
    return out;
  }

  async blockedEither(a: string, b: string): Promise<boolean> {
    return this.blocks.has(`${a}|${b}`) || this.blocks.has(`${b}|${a}`);
  }

  async close(): Promise<void> {}
}
