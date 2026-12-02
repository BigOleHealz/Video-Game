import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTVerifyGetKey } from 'jose';

/** Checks a sign-in token from the browser and says whose it is (the Supabase user id), or null. */
export type TokenVerifier = (token: string) => Promise<string | null>;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Longer than any real access token; refuses junk before any crypto runs. */
const MAX_TOKEN = 8192;

/**
 * Supabase Auth's access tokens. Projects on Supabase's asymmetric signing keys are checked locally against the
 * project's published keys (cached by jose). Projects still on the legacy shared secret publish no keys, so those
 * tokens are checked by asking Supabase who they belong to (`/auth/v1/user`), cached briefly. Either way the user id
 * comes from Supabase, never from what the browser says.
 */
export function supabaseVerifier(url: string, anonKey: string, fetcher: typeof fetch = fetch): TokenVerifier {
  const base = url.replace(/\/+$/, '');
  const issuer = `${base}/auth/v1`;
  const keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(`${issuer}/.well-known/jwks.json`), { cooldownDuration: 60_000, cacheMaxAge: 3_600_000 });
  const asked = new Map<string, { id: string | null; until: number }>();
  const askSupabase = async (token: string): Promise<string | null> => {
    const now = Date.now();
    const hit = asked.get(token);
    if (hit && hit.until > now) return hit.id;
    let id: string | null = null;
    try {
      const res = await fetcher(`${issuer}/user`, { headers: { apikey: anonKey, authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(5000) });
      if (res.ok) {
        const body = (await res.json()) as { id?: unknown };
        id = typeof body.id === 'string' && UUID.test(body.id) ? body.id : null;
      }
    } catch {
      return null;
    }
    if (asked.size > 1000) asked.clear();
    asked.set(token, { id, until: now + 60_000 });
    return id;
  };
  return async (token) => {
    if (!token || token.length > MAX_TOKEN) return null;
    try {
      const { payload } = await jwtVerify(token, keys, { issuer, audience: 'authenticated' });
      return typeof payload.sub === 'string' && UUID.test(payload.sub) ? payload.sub : null;
    } catch (error) {
      const code = (error as { code?: string }).code;
      // No published key for this token (a legacy shared-secret project), or the key set couldn't be fetched.
      if (code === 'ERR_JWKS_NO_MATCHING_KEY' || code === 'ERR_JWKS_INVALID' || code === 'ERR_JOSE_NOT_SUPPORTED' || code === 'ERR_JWKS_TIMEOUT' || code === 'ERR_JOSE_GENERIC') return askSupabase(token);
      return null;
    }
  };
}

const DEV_ISSUER = 'game-dev-auth';

/**
 * Dev and test sign-in (AUTH_DEV_SECRET): HS256 tokens signed with a secret the e2e server and the test share. Never
 * set in production; with it unset this verifier doesn't exist.
 */
export function devVerifier(secret: string): TokenVerifier {
  const key = new TextEncoder().encode(secret);
  return async (token) => {
    if (!token || token.length > MAX_TOKEN) return null;
    try {
      const { payload } = await jwtVerify(token, key, { issuer: DEV_ISSUER, audience: 'authenticated', algorithms: ['HS256'] });
      return typeof payload.sub === 'string' && UUID.test(payload.sub) ? payload.sub : null;
    } catch {
      return null;
    }
  };
}

/** A dev token for `userId` (tests and the e2e sign-in). */
export async function devToken(secret: string, userId: string, ttlSeconds = 3600): Promise<string> {
  return new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(userId).setIssuer(DEV_ISSUER).setAudience('authenticated').setIssuedAt().setExpirationTime(`${ttlSeconds}s`).sign(new TextEncoder().encode(secret));
}
