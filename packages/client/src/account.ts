import type { Role } from '@game/shared';
import { serverOrigin } from './connection';

/**
 * Signing in (docs/ONLINE.md, O2). The server says how (GET /api/config): not at all (everyone is a guest), with
 * Google through Supabase Auth, or with dev tokens (local dev and e2e). Supabase's library loads only when the server
 * has accounts on, so guests never download it. This lives with the page, not a world session: the sign-in carries
 * from room to room.
 */
export type AuthMode = 'off' | 'supabase' | 'dev';

export interface AccountView {
  id: string;
  username: string | null;
  role: Role;
  /** When the username can next change (ms since the epoch); 0 now. */
  renameAt: number;
  progress: { cash: number; kills: number; deaths: number; secondsPlayed: number; unlocks: string[] };
}

export class AccountRequestError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

interface Provider {
  token(): Promise<string | null>;
  signIn(): Promise<void>;
  signOut(): Promise<void>;
}

/** Where a dev sign-in keeps its token. Dev auth only; never used with Supabase. */
const DEV_TOKEN_KEY = 'dev-auth-token';

function devProvider(): Provider {
  const read = (): string | null => {
    try { return localStorage.getItem(DEV_TOKEN_KEY); } catch { return null; }
  };
  return {
    token: async () => read(),
    async signIn() {
      const res = await fetch(`${serverOrigin()}/api/dev/sign-in`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
      if (!res.ok) throw new AccountRequestError(res.status, 'Dev sign-in failed');
      const { token } = (await res.json()) as { token: string };
      try { localStorage.setItem(DEV_TOKEN_KEY, token); } catch { /* storage off: signed in for this page only */ }
    },
    async signOut() {
      try { localStorage.removeItem(DEV_TOKEN_KEY); } catch { /* storage off */ }
    },
  };
}

async function supabaseProvider(url: string, anonKey: string): Promise<Provider> {
  const { createClient } = await import('@supabase/supabase-js');
  const client = createClient(url, anonKey, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true, autoRefreshToken: true } });
  // Back from Google: the library trades the `?code=` for a session while it starts. Take it out of the address bar.
  const { data } = await client.auth.getSession();
  const params = new URLSearchParams(location.search);
  if (params.has('code') || params.has('error_description')) {
    params.delete('code');
    params.delete('error');
    params.delete('error_code');
    params.delete('error_description');
    const query = params.toString();
    history.replaceState(null, '', `${location.pathname}${query ? `?${query}` : ''}${location.hash}`);
  }
  let cached = data.session?.access_token ?? null;
  client.auth.onAuthStateChange((_event, session) => { cached = session?.access_token ?? null; });
  return {
    async token() {
      // getSession refreshes an expired access token with the refresh token.
      const { data: fresh } = await client.auth.getSession();
      return fresh.session?.access_token ?? cached;
    },
    async signIn() {
      const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: `${location.origin}${location.pathname}` } });
      if (error) throw new AccountRequestError(0, error.message);
    },
    async signOut() {
      await client.auth.signOut();
    },
  };
}

export class AccountClient {
  private constructor(readonly mode: AuthMode, private readonly provider: Provider | null) {}

  /** Asks the server how to sign in and gets ready. Never throws: if anything fails, accounts are off for this page. */
  static async load(): Promise<AccountClient> {
    try {
      const res = await fetch(`${serverOrigin()}/api/config`, { cache: 'no-store' });
      const config = res.ok ? ((await res.json()) as { auth?: string; supabaseUrl?: string; supabaseAnonKey?: string }) : { auth: 'off' };
      if (config.auth === 'supabase' && config.supabaseUrl && config.supabaseAnonKey) return new AccountClient('supabase', await supabaseProvider(config.supabaseUrl, config.supabaseAnonKey));
      if (config.auth === 'dev') return new AccountClient('dev', devProvider());
    } catch (error) {
      console.warn('accounts unavailable', error);
    }
    return new AccountClient('off', null);
  }

  get enabled(): boolean {
    return this.provider !== null;
  }

  async signedIn(): Promise<boolean> {
    return (await this.provider?.token()) != null;
  }

  /** Google's sign-in page (the page navigates away), or a dev sign-in. */
  signIn(): Promise<void> {
    return this.provider ? this.provider.signIn() : Promise.resolve();
  }

  signOut(): Promise<void> {
    return this.provider ? this.provider.signOut() : Promise.resolve();
  }

  /** The signed-in account, or null when signed out (or the sign-in has lapsed). */
  async me(): Promise<AccountView | null> {
    try {
      return await this.request<AccountView>('GET', '/api/me');
    } catch (error) {
      if (error instanceof AccountRequestError && error.status === 401) return null;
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

  async deleteAccount(): Promise<void> {
    await this.request<null>('DELETE', '/api/me');
    await this.signOut();
  }

  /**
   * A join ticket for the next Join, or '' to join as a guest (signed out, accounts off, or the ticket couldn't be
   * had). Each call gets a new one: tickets work once and expire in a minute.
   */
  async ticket(): Promise<string> {
    if (!this.provider || !(await this.signedIn())) return '';
    try {
      return (await this.request<{ ticket: string }>('POST', '/api/ticket')).ticket;
    } catch (error) {
      console.warn('no join ticket: joining as a guest', error);
      return '';
    }
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const token = await this.provider?.token();
    if (!token) throw new AccountRequestError(401, 'Not signed in');
    const res = await fetch(`${serverOrigin()}${path}`, {
      method,
      cache: 'no-store',
      headers: { authorization: `Bearer ${token}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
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

/** A join ticket for the next Join ('' as a guest). Connection calls it as each socket opens. */
export async function joinTicket(): Promise<string> {
  return (await accounts()).ticket();
}
