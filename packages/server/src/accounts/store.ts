import { randomUUID } from 'node:crypto';
import type { Role } from '@game/shared';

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
}

/** What a session saves. Not saved: position, health, heat, weapons (the room resets them). */
export interface Progress {
  cash: number;
  kills: number;
  deaths: number;
  secondsPlayed: number;
  /** Unlock ids (gear owned and the like), sorted. */
  unlocks: string[];
  /** Bumped by every save; a save from an older version is refused, so two sessions can't both write. */
  version: number;
}

export const EMPTY_PROGRESS: Readonly<Progress> = Object.freeze({ cash: 0, kills: 0, deaths: 0, secondsPlayed: 0, unlocks: [], version: 0 });

export interface RoleChange {
  by: string;
  account: string;
  from: Role;
  to: Role;
  at: number;
}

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
  /** Removes the account, its progress and its username for good. The audit log keeps only ids. */
  deleteAccount(id: string): Promise<void>;
  close(): Promise<void>;
}

/** The in-memory store: everything is lost on restart. For dev, tests and e2e. */
export class MemoryStore implements Store {
  private readonly accounts = new Map<string, Account>();
  private readonly saves = new Map<string, Progress>();
  readonly audit: RoleChange[] = [];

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

  async saveProgress(id: string, progress: Progress): Promise<number | null> {
    if (!this.accounts.has(id)) return null;
    const stored = this.saves.get(id)?.version ?? 0;
    if (stored !== progress.version) return null;
    const version = stored + 1;
    this.saves.set(id, { ...progress, unlocks: [...progress.unlocks].sort(), version });
    return version;
  }

  async deleteAccount(id: string): Promise<void> {
    this.accounts.delete(id);
    this.saves.delete(id);
  }

  async close(): Promise<void> {}
}
