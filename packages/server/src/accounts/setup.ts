import { deriveKey, googleVerifier, SessionTokens } from './auth';
import { PostgresStore } from './postgres-store';
import { AccountService } from './service';
import { MemoryStore, type Store } from './store';

/**
 * Accounts from the environment (main.ts only; everything else takes the service as a parameter):
 * - `GOOGLE_CLIENT_ID`: Sign in with Google (an OAuth web client id; public).
 * - `AUTH_SECRET`: signs session tokens and join tickets (32+ characters). Required with Google: it must survive
 *   deploys, or every deploy signs everyone out.
 * - `DATABASE_URL`: Postgres (Render's internal connection string). Without it accounts live in memory and every
 *   restart forgets them (a warning says so).
 * - `OWNER_EMAIL`: the Google account that is the owner (its verified email, checked as it signs in).
 * - `AUTH_DEV_SECRET`: dev and e2e sign-in with no Google. Refused alongside GOOGLE_CLIENT_ID and in production (NODE_ENV).
 * Neither GOOGLE_CLIENT_ID nor AUTH_DEV_SECRET: accounts are off and everyone plays as a guest.
 */
export async function accountsFromEnv(env: NodeJS.ProcessEnv, log: (message: string) => void = console.log): Promise<AccountService | undefined> {
  const clientId = env.GOOGLE_CLIENT_ID?.trim();
  const dev = env.AUTH_DEV_SECRET?.trim();
  if (clientId && dev) throw new Error('AUTH_DEV_SECRET is for dev and tests only: unset it where GOOGLE_CLIENT_ID is set');
  // Dev sign-in hands out any account, the owner included, to whoever asks: never in the production image.
  if (dev && env.NODE_ENV === 'production') throw new Error('AUTH_DEV_SECRET is for dev and tests only: unset it in production');
  if (!clientId && !dev) {
    log('Accounts off (no GOOGLE_CLIENT_ID): everyone plays as a guest');
    return undefined;
  }
  const secret = clientId ? env.AUTH_SECRET?.trim() : dev;
  if (!secret || secret.length < (clientId ? 32 : 16)) throw new Error(clientId ? 'GOOGLE_CLIENT_ID needs AUTH_SECRET (a random string of 32+ characters)' : 'AUTH_DEV_SECRET must be at least 16 characters');
  let store: Store;
  if (env.DATABASE_URL) {
    store = await PostgresStore.connect(env.DATABASE_URL);
    log('Accounts: saved in Postgres');
  } else {
    store = new MemoryStore();
    log('Accounts: no DATABASE_URL, so accounts and saves are kept in memory and lost on restart');
  }
  // JOIN_SECRET only when game services that don't share AUTH_SECRET must accept each other's tickets (O4).
  const joinSecret = env.JOIN_SECRET?.trim() || deriveKey(secret, 'join-tickets');
  return new AccountService({
    store,
    sessions: new SessionTokens(deriveKey(secret, 'sessions')),
    verifyGoogle: clientId ? googleVerifier(clientId) : undefined,
    joinSecret,
    config: clientId ? { auth: 'google', googleClientId: clientId } : { auth: 'dev' },
    ownerEmail: env.OWNER_EMAIL?.trim() || undefined,
  });
}
