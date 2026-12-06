import { describe, expect, it } from 'vitest';
import { accountsFromEnv } from './setup';

const quiet = () => {};
const DEV = 'dev-secret-at-least-16';

describe('accounts from the environment', () => {
  it('is off with neither Google nor dev sign-in', async () => {
    expect(await accountsFromEnv({}, quiet)).toBeUndefined();
  });

  it('allows dev sign-in for local play and e2e', async () => {
    const service = await accountsFromEnv({ AUTH_DEV_SECRET: DEV }, quiet);
    expect(service?.config.auth).toBe('dev');
  });

  it('refuses dev sign-in in production, where it would hand anyone the owner account', async () => {
    await expect(accountsFromEnv({ AUTH_DEV_SECRET: DEV, NODE_ENV: 'production' }, quiet)).rejects.toThrow('production');
  });

  it('refuses dev sign-in alongside Google', async () => {
    await expect(accountsFromEnv({ AUTH_DEV_SECRET: DEV, GOOGLE_CLIENT_ID: 'x', AUTH_SECRET: 'y'.repeat(32) }, quiet)).rejects.toThrow('GOOGLE_CLIENT_ID');
  });
});
