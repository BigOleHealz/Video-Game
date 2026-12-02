import { createServer, type Server } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { exportJWK, generateKeyPair, SignJWT, type CryptoKey } from 'jose';
import { googleVerifier } from './auth';

/** A stand-in for Google's published signing keys. */
let server: Server | null = null;
afterEach(async () => {
  await new Promise<void>((r) => (server ? server.close(() => r()) : r()));
  server = null;
});

async function fakeGoogleKeys(keys: object[]): Promise<string> {
  server = createServer((_req, res) => res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ keys })));
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const address = server.address();
  return `http://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}/certs`;
}

const CLIENT = '1234-abc.apps.googleusercontent.com';

describe('Google ID token checks', () => {
  it('takes a token Google signed for our client, and nothing else', async () => {
    const { publicKey, privateKey } = await generateKeyPair('RS256');
    const verify = googleVerifier(CLIENT, await fakeGoogleKeys([{ ...(await exportJWK(publicKey)), kid: 'g1', alg: 'RS256', use: 'sig' }]));
    const sign = (claims: Record<string, unknown>, opts: { iss?: string; aud?: string; key?: CryptoKey; exp?: string } = {}) =>
      new SignJWT(claims).setProtectedHeader({ alg: 'RS256', kid: 'g1' }).setSubject('109876543210987654321').setIssuer(opts.iss ?? 'https://accounts.google.com').setAudience(opts.aud ?? CLIENT).setIssuedAt().setExpirationTime(opts.exp ?? '1h').sign(opts.key ?? privateKey);
    expect(await verify(await sign({ email: 'Me@Gmail.com', email_verified: true }))).toEqual({ sub: '109876543210987654321', email: 'me@gmail.com' });
    // An unverified email is not vouched for.
    expect(await verify(await sign({ email: 'me@gmail.com', email_verified: false }))).toEqual({ sub: '109876543210987654321', email: null });
    // Another app's token, another issuer, an expired one, a forged one.
    expect(await verify(await sign({}, { aud: 'someone-else.apps.googleusercontent.com' }))).toBeNull();
    expect(await verify(await sign({}, { iss: 'https://evil.example.com' }))).toBeNull();
    expect(await verify(await sign({}, { exp: '-1m' }))).toBeNull();
    expect(await verify(await sign({}, { key: (await generateKeyPair('RS256')).privateKey }))).toBeNull();
    expect(await verify('not.a.token')).toBeNull();
  });
});
