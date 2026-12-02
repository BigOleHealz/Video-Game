import { createServer, type Server } from 'node:http';
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT } from 'jose';
import { supabaseVerifier } from './auth';

/** A stand-in Supabase Auth: its published keys (empty for a legacy shared-secret project) and /auth/v1/user. */
let server: Server | null = null;
afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
});

async function fakeSupabase(keys: object[], users: Record<string, string>): Promise<string> {
  server = createServer((req, res) => {
    if (req.url === '/auth/v1/.well-known/jwks.json') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys }));
    if (req.url === '/auth/v1/user') {
      const id = users[(req.headers.authorization ?? '').replace('Bearer ', '')];
      if (id && req.headers.apikey === 'anon') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id }));
      return res.writeHead(401).end('{}');
    }
    res.writeHead(404).end();
  });
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const address = server.address();
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
}

describe('Supabase token checks', () => {
  it('checks a token signed with the project\'s published key, locally', async () => {
    const { publicKey, privateKey } = await generateKeyPair('ES256');
    const jwk = { ...(await exportJWK(publicKey)), kid: 'k1', alg: 'ES256', use: 'sig' };
    const url = await fakeSupabase([jwk], {});
    const verify = supabaseVerifier(url, 'anon');
    const id = randomUUID();
    const sign = (claims: { iss?: string; aud?: string; exp?: string }) => new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(id).setIssuer(claims.iss ?? `${url}/auth/v1`).setAudience(claims.aud ?? 'authenticated').setExpirationTime(claims.exp ?? '1h').sign(privateKey);
    expect(await verify(await sign({}))).toBe(id);
    expect(await verify(await sign({ iss: 'https://elsewhere.supabase.co/auth/v1' }))).toBeNull();
    expect(await verify(await sign({ aud: 'anon' }))).toBeNull();
    expect(await verify('not.a.token')).toBeNull();
    // Someone else's key, same kid: refused.
    const other = await generateKeyPair('ES256');
    expect(await verify(await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: 'k1' }).setSubject(id).setIssuer(`${url}/auth/v1`).setAudience('authenticated').setExpirationTime('1h').sign(other.privateKey))).toBeNull();
  });

  it('asks Supabase who a token belongs to when the project publishes no keys (legacy shared secret)', async () => {
    const id = randomUUID();
    const token = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(id).setIssuer('x').setExpirationTime('1h').sign(new TextEncoder().encode('legacy-secret-legacy-secret-1234'));
    const url = await fakeSupabase([], { [token]: id });
    const verify = supabaseVerifier(url, 'anon');
    expect(await verify(token)).toBe(id);
    const stranger = await new SignJWT({}).setProtectedHeader({ alg: 'HS256' }).setSubject(randomUUID()).setExpirationTime('1h').sign(new TextEncoder().encode('legacy-secret-legacy-secret-1234'));
    expect(await verify(stranger)).toBeNull();
  });
});
