import { lookFromHex, lookToHex, USERNAME_CHANGE_DAYS, type Role } from '@game/shared';
import { MAX_SIGN_IN_DAYS, type GoogleIdentity, type SessionTokens } from './auth';
import { usernameProblem } from './names';
import type { Account, Progress, Store } from './store';
import { signTicket } from './tickets';
import { AccountError } from './errors';
import { Friends, type PresenceRoom } from './friends';

export type AuthMode = 'off' | 'google' | 'dev';

/** What the browser may know about how to sign in (GET /api/config). A Google client id is public by design. */
export interface PublicAuthConfig {
  auth: AuthMode;
  googleClientId?: string;
  /** Present when player feature requests are on (O5); `paid` when payments are set up. */
  featureRequests?: { paid: boolean; board: boolean };
}

/** The signed-in player's own view of their account (GET /api/me). */
export interface AccountView {
  id: string;
  username: string | null;
  role: Role;
  /** When the username can next be changed (ms since the epoch), or 0 when it can be now. */
  renameAt: number;
  progress: Omit<Progress, 'version'>;
  /** A fresh session token when the one sent is more than a day old, so an active player never gets signed out. */
  token?: string;
}

export interface AccountServiceOptions {
  store: Store;
  sessions: SessionTokens;
  /** Checks a Google ID token from Sign in with Google (null when Google sign-in is off). */
  verifyGoogle?: ((credential: string) => Promise<GoogleIdentity | null>) | undefined;
  /** Signs join tickets; every game service shares it. */
  joinSecret: string;
  config: PublicAuthConfig;
  /** OWNER_EMAIL: the Google account (verified email) that is the owner. Checked as it signs in. */
  ownerEmail?: string | undefined;
  now?: () => number;
}

/** What the game server tells the account service about players online (set by startGameServer). */
export interface LiveHooks {
  /** Saved progress of a player who is online, which is fresher than the store's (the live session's). */
  liveProgress?: (id: string) => Progress | null;
  /** Ends the account's live session, without saving (account deletion). */
  endSession?: (id: string) => void;
  /** The room the account is playing in on this server, for friends' presence. */
  where?: (id: string) => PresenceRoom | null;
}

export { AccountError };

const DAY_MS = 86_400_000;

/**
 * Accounts as the HTTP API sees them: a Google sign-in in, our own session token out; then accounts, usernames and
 * join tickets. Nothing here runs in the tick.
 */
export class AccountService {
  private readonly now: () => number;
  private hooks: LiveHooks = {};
  readonly friends: Friends;

  constructor(private readonly options: AccountServiceOptions) {
    this.now = options.now ?? Date.now;
    this.friends = new Friends(options.store, this.now);
  }

  /** Set by the game server this service runs in. */
  get live(): LiveHooks {
    return this.hooks;
  }

  set live(hooks: LiveHooks) {
    this.hooks = hooks;
    this.friends.where = hooks.where ?? (() => null);
  }

  get store(): Store {
    return this.options.store;
  }

  get joinSecret(): string {
    return this.options.joinSecret;
  }

  get config(): PublicAuthConfig {
    return this.options.config;
  }

  /** Signs in with a Google ID token: the account (made on first sign-in) and a session token for this device. */
  async signInWithGoogle(credential: string): Promise<{ token: string; account: Account }> {
    const who = this.options.verifyGoogle ? await this.options.verifyGoogle(credential) : null;
    if (!who) throw new AccountError(401, 'Google sign-in didn’t go through. Try again.');
    return this.signIn(who.sub, who.email);
  }

  /** Dev auth only: signs in as a made-up Google account (`dev:<id>`), so dev and e2e need no Google. */
  /** Dev auth only. `owner`: make this account the owner (dev sign-in can already be anyone, so this grants nothing new). */
  async devSignIn(id: string, owner = false): Promise<{ token: string; account: Account }> {
    if (this.options.config.auth !== 'dev') throw new AccountError(404, 'Not found');
    const result = await this.signIn(`dev:${id}`, null);
    if (owner && result.account.role !== 'owner') {
      await this.store.setRole(result.account.id, 'owner', 'system', this.now());
      result.account.role = 'owner';
    }
    return result;
  }

  private async signIn(sub: string, email: string | null): Promise<{ token: string; account: Account }> {
    const account = await this.store.accountForGoogle(sub, this.now());
    const owner = this.options.ownerEmail?.toLowerCase();
    if (owner && email === owner && account.role !== 'owner') {
      await this.store.setRole(account.id, 'owner', 'system', this.now());
      account.role = 'owner';
    }
    return { token: await this.options.sessions.issue(account.id), account };
  }

  /** The account behind a session token. Throws 401 for a bad or expired token, or a deleted account. */
  async identify(token: string | null): Promise<Account> {
    return (await this.identifySession(token)).account;
  }

  /** As identify, plus a fresh token when this one is more than a day old. */
  async identifySession(token: string | null): Promise<{ account: Account; refreshed?: string }> {
    const session = token ? await this.options.sessions.check(token) : null;
    const account = session ? await this.store.account(session.account) : null;
    if (!session || !account) throw new AccountError(401, 'Sign in again');
    // Signed out everywhere after this token was issued. Tokens carry whole seconds, so compare on seconds.
    if (account.sessionsValidAfter && session.issuedAt < Math.floor(account.sessionsValidAfter / 1000) * 1000) throw new AccountError(401, 'Sign in again');
    const refresh = this.now() - session.issuedAt > DAY_MS && this.now() - session.signedInAt < MAX_SIGN_IN_DAYS * DAY_MS;
    return refresh ? { account, refreshed: await this.options.sessions.issue(account.id, session.signedInAt) } : { account };
  }

  /** Signs the account out on every device, this one included: every token issued until now is refused. */
  async signOutEverywhere(account: Account): Promise<void> {
    await this.store.endSessions(account.id, this.now());
  }

  effectiveRole(account: Account): Role {
    return account.role;
  }

  async view(account: Account, token?: string): Promise<AccountView> {
    const saved = this.live.liveProgress?.(account.id) ?? (await this.store.progress(account.id));
    const progress = { cash: saved.cash, kills: saved.kills, deaths: saved.deaths, secondsPlayed: saved.secondsPlayed, unlocks: saved.unlocks, look: saved.look ?? null };
    return { id: account.id, username: account.username, role: this.effectiveRole(account), renameAt: this.renameAt(account), progress, ...(token ? { token } : {}) };
  }

  /**
   * Saves the character's look from the home screen (16 hex characters, normalized). A player in a room saves theirs
   * through the room instead, so this is refused while they play.
   */
  async saveLook(account: Account, hex: unknown): Promise<string> {
    const look = typeof hex === 'string' ? lookFromHex(hex) : null;
    if (!look) throw new AccountError(400, 'That look isn’t valid');
    if (this.live.liveProgress?.(account.id)) throw new AccountError(409, 'Change your look from the home screen once you leave the room');
    const normalized = lookToHex(look);
    for (let attempt = 0; attempt < 3; attempt++) {
      const saved = await this.store.progress(account.id);
      if ((saved.look ?? null) === normalized) return normalized;
      if ((await this.store.saveProgress(account.id, { ...saved, look: normalized }, this.now())) !== null) return normalized;
    }
    throw new AccountError(409, 'Your progress is being saved; try again');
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
    if (role === 'owner') throw new AccountError(400, 'The owner is set by OWNER_EMAIL');
    const target = await this.store.accountByUsername(username);
    if (!target) throw new AccountError(404, 'No such player');
    if (target.id === by.id) throw new AccountError(400, 'The owner keeps the owner role');
    await this.store.setRole(target.id, role, by.id, this.now());
  }

  /**
   * Deletes the account for good: the live session ends unsaved and the rows go. Every session token for it stops
   * working (identify finds no account). Signing in with the same Google account later makes a new, empty account.
   */
  async delete(account: Account): Promise<void> {
    this.live.endSession?.(account.id);
    await this.store.deleteAccount(account.id);
    this.friends.forget(account.id);
  }
}
