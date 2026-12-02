import { USERNAME_CHANGE_DAYS, type Role } from '@game/shared';
import type { TokenVerifier } from './auth';
import { usernameProblem } from './names';
import type { Account, Progress, Store } from './store';
import { signTicket } from './tickets';

export type AuthMode = 'off' | 'supabase' | 'dev';

/** What the browser may know about how to sign in (GET /api/config). The anon key is public by design. */
export interface PublicAuthConfig {
  auth: AuthMode;
  supabaseUrl?: string;
  supabaseAnonKey?: string;
}

/** The signed-in player's own view of their account (GET /api/me). */
export interface AccountView {
  id: string;
  username: string | null;
  role: Role;
  /** When the username can next be changed (ms since the epoch), or 0 when it can be now. */
  renameAt: number;
  progress: Omit<Progress, 'version'>;
}

export interface AccountServiceOptions {
  store: Store;
  verify: TokenVerifier;
  /** Signs join tickets; every game service shares it. */
  joinSecret: string;
  config: PublicAuthConfig;
  /** OWNER_USER_ID: the one account that is the owner, whatever the database says. */
  ownerId?: string | undefined;
  /** Deletes the Supabase Auth user too (needs the service-role key). Unset in dev and tests. */
  deleteAuthUser?: ((id: string) => Promise<void>) | undefined;
  /** Dev auth only: mints a sign-in token for `id` (POST /api/dev/sign-in), so dev and e2e can sign in with no Google. */
  devSignIn?: ((id: string) => Promise<string>) | undefined;
  now?: () => number;
}

/** What the game server tells the account service about players online (set by startGameServer). */
export interface LiveHooks {
  /** Saved progress of a player who is online, which is fresher than the store's (the live session's). */
  liveProgress?: (id: string) => Progress | null;
  /** Ends the account's live session, without saving (account deletion). */
  endSession?: (id: string) => void;
}

export class AccountError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

const DAY_MS = 86_400_000;

/**
 * Accounts as the HTTP API sees them: sign-in tokens in, accounts, usernames and join tickets out. Nothing here
 * runs in the tick.
 */
export class AccountService {
  private readonly now: () => number;
  /** Set by the game server this service runs in. */
  live: LiveHooks = {};

  constructor(private readonly options: AccountServiceOptions) {
    this.now = options.now ?? Date.now;
  }

  get store(): Store {
    return this.options.store;
  }

  get devSignIn(): ((id: string) => Promise<string>) | undefined {
    return this.options.config.auth === 'dev' ? this.options.devSignIn : undefined;
  }

  get joinSecret(): string {
    return this.options.joinSecret;
  }

  get config(): PublicAuthConfig {
    return this.options.config;
  }

  /** The role that counts: only OWNER_USER_ID is the owner, so a database edit alone can't make one. */
  effectiveRole(account: Account): Role {
    if (account.id === this.options.ownerId) return 'owner';
    return account.role === 'owner' ? 'admin' : account.role;
  }

  /** The account behind a sign-in token, made on first sight. Throws 401 for a bad or expired token. */
  async identify(token: string | null): Promise<Account> {
    const id = token ? await this.options.verify(token) : null;
    if (!id) throw new AccountError(401, 'Sign in again');
    const account = await this.store.ensureAccount(id, this.now());
    if (id === this.options.ownerId && account.role !== 'owner') {
      await this.store.setRole(id, 'owner', 'system', this.now());
      account.role = 'owner';
    }
    return account;
  }

  async view(account: Account): Promise<AccountView> {
    const saved = this.live.liveProgress?.(account.id) ?? (await this.store.progress(account.id));
    const progress = { cash: saved.cash, kills: saved.kills, deaths: saved.deaths, secondsPlayed: saved.secondsPlayed, unlocks: saved.unlocks };
    return { id: account.id, username: account.username, role: this.effectiveRole(account), renameAt: this.renameAt(account), progress };
  }

  /** When `account` may next change its username (0: now). */
  renameAt(account: Account): number {
    if (!account.username || account.usernameChangedAt === null) return 0;
    const at = account.usernameChangedAt + USERNAME_CHANGE_DAYS * DAY_MS;
    return at > this.now() ? at : 0;
  }

  /** Whether `name` could be taken, and if not, why (GET /api/username). */
  async check(name: string, account?: Account): Promise<string | null> {
    const problem = usernameProblem(name);
    if (problem) return problem;
    const holder = await this.store.accountByUsername(name);
    return holder && holder.id !== account?.id ? 'That name is taken' : null;
  }

  async setUsername(account: Account, name: string): Promise<Account> {
    if (account.username === name) return account;
    // Changing only the case of your own name doesn't count as a change.
    const recase = account.username?.toLowerCase() === name.toLowerCase();
    if (!recase && this.renameAt(account) > 0) throw new AccountError(429, `You can change your name once every ${USERNAME_CHANGE_DAYS} days`);
    const problem = await this.check(name, account);
    if (problem) throw new AccountError(problem === 'That name is taken' ? 409 : 400, problem);
    const at = recase && account.usernameChangedAt !== null ? account.usernameChangedAt : this.now();
    if ((await this.store.setUsername(account.id, name, at)) === 'taken') throw new AccountError(409, 'That name is taken');
    return { ...account, username: name, usernameChangedAt: at };
  }

  /** A join ticket for a game server. A signed-in player must have picked a username first. */
  ticket(account: Account): string {
    if (!account.username) throw new AccountError(409, 'Pick a username first');
    return signTicket(this.options.joinSecret, { account: account.id, name: account.username, role: this.effectiveRole(account) }, this.now());
  }

  /** The owner sets someone's role by username (the admin page, O4/O5). Written to the audit log. */
  async setRole(by: Account, username: string, role: Role): Promise<void> {
    if (this.effectiveRole(by) !== 'owner') throw new AccountError(403, 'Only the owner can change roles');
    if (role === 'owner') throw new AccountError(400, 'The owner is set by OWNER_USER_ID');
    const target = await this.store.accountByUsername(username);
    if (!target) throw new AccountError(404, 'No such player');
    if (target.id === by.id) throw new AccountError(400, 'The owner keeps the owner role');
    await this.store.setRole(target.id, role, by.id, this.now());
  }

  /** Deletes the account for good: the live session ends unsaved, the rows go, then the Supabase user. */
  async delete(account: Account): Promise<void> {
    this.live.endSession?.(account.id);
    await this.store.deleteAccount(account.id);
    await this.options.deleteAuthUser?.(account.id);
  }
}

/** Deletes a Supabase Auth user with the service-role key (GoTrue's admin API). */
export function supabaseUserDeleter(url: string, serviceKey: string, fetcher: typeof fetch = fetch): (id: string) => Promise<void> {
  const base = url.replace(/\/+$/, '');
  return async (id) => {
    const res = await fetcher(`${base}/auth/v1/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { apikey: serviceKey, authorization: `Bearer ${serviceKey}` }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok && res.status !== 404) throw new Error(`Supabase refused to delete the user (${res.status})`);
  };
}
