import { createHmac } from 'node:crypto';
import { createRemoteJWKSet, jwtVerify, SignJWT, type JWTVerifyGetKey } from 'jose';

/** Who Google says signed in: their stable Google account id, and the email Google vouches for (if verified). */
export interface GoogleIdentity {
  sub: string;
  email: string | null;
}

/** Longer than any real token; refuses junk before any crypto runs. */
const MAX_TOKEN = 8192;
const GOOGLE_ISSUERS = ['https://accounts.google.com', 'accounts.google.com'];
const GOOGLE_KEYS = 'https://www.googleapis.com/oauth2/v3/certs';

/**
 * Checks a Google ID token (what Google's Sign in with Google button hands the page) against Google's published keys
 * (cached by jose): signed by Google, issued for our OAuth client, not expired. The account id comes from Google, never
 * from what the browser says.
 */
export function googleVerifier(clientId: string, keysUrl = GOOGLE_KEYS): (credential: string) => Promise<GoogleIdentity | null> {
  const keys: JWTVerifyGetKey = createRemoteJWKSet(new URL(keysUrl), { cooldownDuration: 30_000, cacheMaxAge: 3_600_000 });
  return async (credential) => {
    if (!credential || credential.length > MAX_TOKEN) return null;
    try {
      const { payload } = await jwtVerify(credential, keys, { issuer: GOOGLE_ISSUERS, audience: clientId });
      if (typeof payload.sub !== 'string' || !/^[0-9]{1,32}$/.test(payload.sub)) return null;
      const email = payload.email_verified === true && typeof payload.email === 'string' ? payload.email.toLowerCase() : null;
      return { sub: payload.sub, email };
    } catch {
      return null;
    }
  };
}

const SESSION_ISSUER = 'game-session';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** How long a sign-in lasts on a device. /api/me hands back a fresh token as it's used, so active players stay in. */
export const SESSION_DAYS = 60;
/** Refreshing stops this long after a real sign-in, so a stolen token can't be kept alive for ever. */
export const MAX_SIGN_IN_DAYS = 180;

/** Separate keys for separate jobs, all from one AUTH_SECRET. */
export const deriveKey = (secret: string, label: string): string => createHmac('sha256', secret).update(label).digest('hex');

/** Our own session tokens: HS256, naming the account id, `SESSION_DAYS` long. Kept by the browser, sent as a Bearer. */
export class SessionTokens {
  private readonly key: Uint8Array;

  constructor(secret: string, private readonly now: () => number = Date.now) {
    this.key = new TextEncoder().encode(secret);
  }

  /** `signedInAt` (ms): when the player last really signed in, carried across refreshes (MAX_SIGN_IN_DAYS). Default now. */
  issue(account: string, signedInAt?: number): Promise<string> {
    const iat = Math.floor(this.now() / 1000);
    const sat = Math.floor((signedInAt ?? this.now()) / 1000);
    return new SignJWT({ sat }).setProtectedHeader({ alg: 'HS256' }).setSubject(account).setIssuer(SESSION_ISSUER).setIssuedAt(iat).setExpirationTime(iat + SESSION_DAYS * 86_400).sign(this.key);
  }

  /** The account id in a valid token, and when it was issued (ms), or null. */
  async check(token: string): Promise<{ account: string; issuedAt: number; signedInAt: number } | null> {
    if (!token || token.length > MAX_TOKEN) return null;
    try {
      const { payload } = await jwtVerify(token, this.key, { issuer: SESSION_ISSUER, algorithms: ['HS256'], currentDate: new Date(this.now()) });
      if (typeof payload.sub !== 'string' || !UUID.test(payload.sub)) return null;
      const issuedAt = (payload.iat ?? 0) * 1000;
      // Tokens from before `sat` existed count from their own issue time.
      const signedInAt = typeof payload.sat === 'number' && Number.isFinite(payload.sat) ? Math.min(payload.sat * 1000, issuedAt) : issuedAt;
      return { account: payload.sub, issuedAt, signedInAt };
    } catch {
      return null;
    }
  }
}
