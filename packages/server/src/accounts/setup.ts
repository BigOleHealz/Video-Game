import { randomBytes } from 'node:crypto';
import { devToken, devVerifier, supabaseVerifier } from './auth';
import { PostgresStore } from './postgres-store';
import { AccountService, supabaseUserDeleter } from './service';
import { MemoryStore, type Store } from './store';

/**
 * Accounts from the environment (main.ts only; everything else takes the service as a parameter):
 * - `SUPABASE_URL` + `SUPABASE_ANON_KEY`: Google sign-in through Supabase Auth.
 * - `DATABASE_URL`: Supabase Postgres (the pooled connection string). Without it, accounts live in memory and every
 *   restart forgets them (a warning says so).
 * - `SUPABASE_SERVICE_ROLE_KEY`: lets "delete my account" remove the Supabase user too.
 * - `JOIN_SECRET`: signs join tickets; shared by every game service. Without it, a random one per process (fine
 *   while the directory is the only game service).
 * - `OWNER_USER_ID`: the owner's Supabase user id.
 * - `AUTH_DEV_SECRET`: dev and e2e sign-in with locally signed tokens. Refused alongside SUPABASE_URL.
 * Neither SUPABASE_URL nor AUTH_DEV_SECRET: accounts are off and everyone plays as a guest.
 */
export async function accountsFromEnv(env: NodeJS.ProcessEnv, log: (message: string) => void = console.log): Promise<AccountService | undefined> {
  const url = env.SUPABASE_URL?.trim();
  const anonKey = env.SUPABASE_ANON_KEY?.trim();
  const dev = env.AUTH_DEV_SECRET?.trim();
  if (url && dev) throw new Error('AUTH_DEV_SECRET is for dev and tests only: unset it where SUPABASE_URL is set');
  if (url && !anonKey) throw new Error('SUPABASE_URL needs SUPABASE_ANON_KEY (the project\'s public anon or publishable key)');
  if (!url && !dev) {
    log('Accounts off (no SUPABASE_URL): everyone plays as a guest');
    return undefined;
  }
  if (dev && dev.length < 16) throw new Error('AUTH_DEV_SECRET must be at least 16 characters');
  let store: Store;
  if (env.DATABASE_URL) {
    store = await PostgresStore.connect(env.DATABASE_URL);
    log('Accounts: saved in Postgres');
  } else {
    store = new MemoryStore();
    log('Accounts: no DATABASE_URL, so accounts and saves are kept in memory and lost on restart');
  }
  const joinSecret = env.JOIN_SECRET?.trim() || randomBytes(32).toString('hex');
  if (!env.JOIN_SECRET && url) log('JOIN_SECRET not set: using a random one for this process');
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (url && !serviceKey) log('SUPABASE_SERVICE_ROLE_KEY not set: deleting an account leaves its Supabase sign-in record behind');
  return new AccountService({
    store,
    verify: url ? supabaseVerifier(url, anonKey!) : devVerifier(dev!),
    joinSecret,
    config: url ? { auth: 'supabase', supabaseUrl: url, supabaseAnonKey: anonKey! } : { auth: 'dev' },
    ownerId: env.OWNER_USER_ID?.trim() || undefined,
    deleteAuthUser: url && serviceKey ? supabaseUserDeleter(url, serviceKey) : undefined,
    devSignIn: dev ? (id) => devToken(dev, id) : undefined,
  });
}
