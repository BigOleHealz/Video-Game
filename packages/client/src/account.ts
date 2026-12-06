import type { Role } from '@game/shared';
import { serverOrigin } from './server-origin';

/**
 * Signing in (docs/ONLINE.md, O2). The server says how (GET /api/config): not at all (everyone is a guest), with
 * Google (Google's own Sign in with Google button, whose ID token the server checks and trades for our session token),
 * or with dev sign-in (local dev and e2e). Google's script loads only when the server has Google sign-in on, so guests
 * on a server without it never download it. This lives with the page, not a world session: the sign-in carries from
 * room to room.
 */
export type AuthMode = 'off' | 'google' | 'dev';

export interface AccountView {
  id: string;
  username: string | null;
  role: Role;
  /** When the username can next change (ms since the epoch); 0 now. */
  renameAt: number;
  progress: { cash: number; kills: number; deaths: number; secondsPlayed: number; unlocks: string[]; look?: string | null };
  /** A new session token (on sign-in, and as an old one is refreshed). */
  token?: string;
}

export class AccountRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Where this browser keeps its session token (our own, not Google's). */
const TOKEN_KEY = 'session-token';
let memoryToken: string | null = null;

const readToken = (): string | null => {
  try { return localStorage.getItem(TOKEN_KEY) ?? memoryToken; } catch { return memoryToken; }
};
const writeToken = (token: string | null): void => {
  memoryToken = token;
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage off: signed in for this page only */ }
};

interface GoogleId {
  initialize(options: { client_id: string; callback: (response: { credential: string }) => void; auto_select?: boolean; ux_mode?: 'popup'; itp_support?: boolean; use_fedcm_for_button?: boolean }): void;
  renderButton(parent: HTMLElement, options: Record<string, unknown>): void;
  disableAutoSelect(): void;
}

let googleScript: Promise<GoogleId> | null = null;

/** Google Identity Services, loaded once on first need. */
function loadGoogle(): Promise<GoogleId> {
  googleScript ??= new Promise<GoogleId>((resolve, reject) => {
    const found = (window as unknown as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id;
    if (found) return resolve(found);
    const script = document.createElement('script');
    script.src = 'https://accounts.google.com/gsi/client';
    script.async = true;
    script.onload = () => {
      const id = (window as unknown as { google?: { accounts?: { id?: GoogleId } } }).google?.accounts?.id;
      if (id) resolve(id);
      else reject(new Error('Google sign-in did not load'));
    };
    script.onerror = () => { googleScript = null; reject(new Error('Google sign-in could not load')); };
    document.head.append(script);
  });
  return googleScript;
}

export class AccountClient {
  private constructor(readonly mode: AuthMode, private readonly googleClientId = '', readonly featureRequests: { paid: boolean; board: boolean } | null = null) {}

  /** Asks the server how to sign in and gets ready. Never throws: if anything fails, accounts are off for this page. */
  static async load(): Promise<AccountClient> {
    try {
      const res = await fetch(`${serverOrigin()}/api/config`, { cache: 'no-store' });
      const config = res.ok ? ((await res.json()) as { auth?: string; googleClientId?: string; featureRequests?: { paid?: unknown; board?: unknown } }) : { auth: 'off' };
      // Player feature requests (O5) and their public board (FR6): on when the server says so.
      const fr = config.featureRequests ? { paid: config.featureRequests.paid === true, board: config.featureRequests.board === true } : null;
      if (config.auth === 'google' && config.googleClientId) return new AccountClient('google', config.googleClientId, fr);
      if (config.auth === 'dev') return new AccountClient('dev', '', fr);
    } catch (error) {
      console.warn('accounts unavailable', error);
    }
    return new AccountClient('off');
  }

  get enabled(): boolean {
    return this.mode !== 'off';
  }

  signedIn(): boolean {
    return this.enabled && readToken() !== null;
  }

  /**
   * Puts the sign-in button in `parent`: Google's own (it signs in in a popup, and the page stays put), or a plain one
   * for dev sign-in. `onSignedIn` gets the account; `onError` a message for the player.
   */
  async renderSignIn(parent: HTMLElement, onSignedIn: (account: AccountView) => void, onError: (message: string) => void): Promise<void> {
    const signedIn = (account: AccountView): void => {
      if (account.token) writeToken(account.token);
      onSignedIn(account);
    };
    if (this.mode === 'dev') {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'acct-dev';
      button.textContent = 'Sign in (dev)';
      button.addEventListener('click', () => {
        button.disabled = true;
        this.post<AccountView>('/api/dev/sign-in', {}).then(signedIn, (error: unknown) => {
          button.disabled = false;
          onError(error instanceof Error ? error.message : 'Sign-in failed');
        });
      });
      parent.replaceChildren(button);
      return;
    }
    if (this.mode !== 'google') return;
    const google = await loadGoogle();
    google.initialize({
      client_id: this.googleClientId,
      ux_mode: 'popup',
      use_fedcm_for_button: true,
      callback: ({ credential }) => { this.post<AccountView>('/api/auth/google', { credential }).then(signedIn, (error: unknown) => onError(error instanceof Error ? error.message : 'Sign-in failed')); },
    });
    parent.replaceChildren();
    google.renderButton(parent, { type: 'standard', theme: 'outline', size: 'large', text: 'signin_with', shape: 'pill', logo_alignment: 'left' });
  }

  async signOut(): Promise<void> {
    writeToken(null);
    if (this.mode === 'google') void loadGoogle().then((g) => g.disableAutoSelect(), () => {});
  }

  /** Ends every session of this account on every device (a lost phone, a shared computer), this one included. */
  async signOutEverywhere(): Promise<void> {
    await this.request<null>('POST', '/api/me/sign-out-everywhere');
    await this.signOut();
  }

  /** The signed-in account, or null when signed out (or the sign-in has lapsed). */
  async me(): Promise<AccountView | null> {
    if (!this.signedIn()) return null;
    try {
      const account = await this.request<AccountView>('GET', '/api/me');
      if (account.token) writeToken(account.token);
      return account;
    } catch (error) {
      // Expired, or the account was deleted elsewhere: signed out.
      if (error instanceof AccountRequestError && error.status === 401) {
        writeToken(null);
        return null;
      }
      throw error;
    }
  }

  async checkName(name: string): Promise<string | null> {
    const res = await this.request<{ available: boolean; problem: string | null }>('GET', `/api/username?name=${encodeURIComponent(name)}`);
    return res.problem;
  }

  setName(username: string): Promise<AccountView> {
    return this.request<AccountView>('POST', '/api/username', { username });
  }

  /** The friends panel's data (O3). `seen`: this is the home screen's poll, which shows us as in the menu. */
  friends(seen = true): Promise<unknown> {
    return this.request<unknown>('GET', `/api/friends${seen ? '' : '?seen=0'}`);
  }

  /** Sends a friend request by username (or accepts theirs): 'requested', 'friends' or 'already'. */
  async addFriend(username: string): Promise<string> {
    return (await this.request<{ result: string }>('POST', '/api/friends', { username })).result;
  }

  /** accept, remove (also decline and cancel), block or unblock another account. */
  async friendAction(action: 'accept' | 'remove' | 'block' | 'unblock', id: string): Promise<void> {
    await this.request<unknown>('POST', `/api/friends/${action}`, { id });
  }

  /** Invites a friend to the room we're playing in. */
  async invite(id: string): Promise<void> {
    await this.request<unknown>('POST', '/api/invite', { id });
  }

  async dismissInvite(from: string): Promise<void> {
    await this.request<unknown>('POST', '/api/invite/dismiss', { id: from });
  }

  /** Saves the character's look (16 hex characters) to the account; returns it as the server normalized it. */
  async saveLook(look: string): Promise<string> {
    return (await this.request<{ look: string }>('POST', '/api/look', { look })).look;
  }

  async deleteAccount(): Promise<void> {
    await this.request<null>('DELETE', '/api/me');
    await this.signOut();
  }

  /**
   * A join ticket for the next Join, or '' to join as a guest (signed out, accounts off, or the ticket couldn't be
   * had). Each call gets a new one: tickets work once and expire in a minute.
   */
  async ticket(): Promise<string> {
    if (!this.signedIn()) return '';
    try {
      return (await this.request<{ ticket: string }>('POST', '/api/ticket')).ticket;
    } catch (error) {
      console.warn('no join ticket: joining as a guest', error);
      return '';
    }
  }

  /** A signed request to any account-backed API (feature requests use it). Throws AccountRequestError. */
  api<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
    return this.request<T>(method, path, body);
  }

  /** A request that works signed out too (the public board): signed when there's a session. */
  publicApi<T>(path: string): Promise<T> {
    return this.request<T>('GET', path, undefined, readToken() !== null);
  }

  private post<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>('POST', path, body, false);
  }

  private async request<T>(method: string, path: string, body?: unknown, signed = true): Promise<T> {
    const token = readToken();
    if (signed && !token) throw new AccountRequestError(401, 'Not signed in');
    const res = await fetch(`${serverOrigin()}${path}`, {
      method,
      cache: 'no-store',
      headers: { ...(signed ? { authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    if (res.status === 204) return null as T;
    const json = (await res.json().catch(() => ({}))) as { error?: string };
    if (!res.ok) throw new AccountRequestError(res.status, json.error ?? `Request failed (${res.status})`);
    return json as T;
  }
}

let shared: Promise<AccountClient> | null = null;

/** The page's one account client, loaded on first use. */
export function accounts(): Promise<AccountClient> {
  shared ??= AccountClient.load();
  return shared;
}

/** A ticket fetched as the player picks a room is used for the first Join if it is younger than this (server TTL 5 min). */
const EARLY_TICKET_MS = 4 * 60_000;
let early: { ticket: Promise<string>; at: number } | null = null;

/** A ticket now ('' as a guest, with no network at all when this browser holds no sign-in). */
async function freshTicket(): Promise<string> {
  if (!readToken()) return '';
  return (await accounts()).ticket();
}

/**
 * Fetches the first Join's ticket as the player picks a room, before the world starts downloading: once it is, every
 * connection to the server is busy with models and textures, and a request queued behind them could outlast the
 * server's wait for the Join.
 */
export function prefetchTicket(): void {
  early = { ticket: freshTicket().catch(() => ''), at: Date.now() };
}

/** A join ticket for the next Join ('' as a guest). Connection calls it as each socket opens. */
export async function joinTicket(): Promise<string> {
  const e = early;
  early = null;
  if (e && Date.now() - e.at < EARLY_TICKET_MS) return e.ticket;
  return freshTicket();
}
