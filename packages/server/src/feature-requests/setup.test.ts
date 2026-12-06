import { describe, expect, it } from 'vitest';
import { SessionTokens } from '../accounts/auth';
import { AccountService } from '../accounts/service';
import { MemoryStore } from '../accounts/store';
import { featureRequestsFromEnv, parseConfig } from './setup';

const accounts = () => new AccountService({ store: new MemoryStore(), sessions: new SessionTokens('k'), joinSecret: 'j', config: { auth: 'dev' } });
const quiet = () => {};

describe('feature request switches', () => {
  it('is off unless FEATURE_REQUESTS=1, and needs accounts', () => {
    expect(featureRequestsFromEnv({}, accounts(), quiet)).toBeUndefined();
    expect(featureRequestsFromEnv({ FEATURE_REQUESTS: '1' }, undefined, quiet)).toBeUndefined();
  });

  it('turns each outside service on separately and tells the home screen', () => {
    const a = accounts();
    const bare = featureRequestsFromEnv({ FEATURE_REQUESTS: '1' }, a, quiet)!;
    expect([bare.triage, bare.payments, bare.builds]).toEqual([null, null, null]);
    expect(a.config.featureRequests).toEqual({ paid: false, board: false });
    const b = accounts();
    featureRequestsFromEnv({ FEATURE_REQUESTS: '1', FR_BOARD: '1' }, b, quiet);
    expect(b.config.featureRequests).toEqual({ paid: false, board: true });
    const dev = featureRequestsFromEnv({ FEATURE_REQUESTS: '1', FR_TRIAGE: 'fake', FR_FAKE_PAYMENTS: '1', FR_FAKE_BUILDS: '1' }, accounts(), quiet)!;
    expect([dev.triage?.name, dev.payments?.name, dev.builds?.name]).toEqual(['fake', 'fake', 'fake']);
    expect(featureRequestsFromEnv({ FEATURE_REQUESTS: '1', ANTHROPIC_API_KEY: 'sk-test' }, accounts(), quiet)!.triage?.name).toContain('claude-opus-5-5');
    dev.builds?.dispose();
  });

  it('refuses the fake payments and builds where real Google sign-in is on', () => {
    expect(() => featureRequestsFromEnv({ FEATURE_REQUESTS: '1', GOOGLE_CLIENT_ID: 'x', FR_FAKE_PAYMENTS: '1' }, accounts(), quiet)).toThrow();
    expect(() => featureRequestsFromEnv({ FEATURE_REQUESTS: '1', GOOGLE_CLIENT_ID: 'x', FR_FAKE_BUILDS: '1' }, accounts(), quiet)).toThrow();
  });

  it('refuses the fake payments and builds in the production image even without Google sign-in', () => {
    expect(() => featureRequestsFromEnv({ FEATURE_REQUESTS: '1', NODE_ENV: 'production', FR_FAKE_PAYMENTS: '1' }, accounts(), quiet)).toThrow('production');
    expect(() => featureRequestsFromEnv({ FEATURE_REQUESTS: '1', NODE_ENV: 'production', FR_FAKE_BUILDS: '1' }, accounts(), quiet)).toThrow('production');
  });

  it('takes Stripe only with both keys, and not alongside the fake', () => {
    const stripe = featureRequestsFromEnv({ FEATURE_REQUESTS: '1', STRIPE_SECRET_KEY: 'sk_test_abc', STRIPE_WEBHOOK_SECRET: 'whsec_abc' }, accounts(), quiet)!;
    expect(stripe.payments?.name).toBe('stripe (test)');
    expect(() => featureRequestsFromEnv({ FEATURE_REQUESTS: '1', STRIPE_SECRET_KEY: 'sk_test_abc' }, accounts(), quiet)).toThrow('both');
    expect(() => featureRequestsFromEnv({ FEATURE_REQUESTS: '1', STRIPE_SECRET_KEY: 'pk_test_abc', STRIPE_WEBHOOK_SECRET: 'whsec_abc' }, accounts(), quiet)).toThrow('sk_test_');
    expect(() => featureRequestsFromEnv({ FEATURE_REQUESTS: '1', FR_FAKE_PAYMENTS: '1', STRIPE_SECRET_KEY: 'sk_test_abc', STRIPE_WEBHOOK_SECRET: 'whsec_abc' }, accounts(), quiet)).toThrow('not both');
  });

  it('takes GitHub builds only with the repo and callback secret', () => {
    const gh = featureRequestsFromEnv({ FEATURE_REQUESTS: '1', FR_GITHUB_TOKEN: 'github_pat_x', FR_GITHUB_REPO: 'o/r', FR_CALLBACK_SECRET: 's'.repeat(32) }, accounts(), quiet)!;
    expect(gh.builds?.name).toBe('github');
    expect(() => featureRequestsFromEnv({ FEATURE_REQUESTS: '1', FR_GITHUB_TOKEN: 'github_pat_x' }, accounts(), quiet)).toThrow('FR_GITHUB_REPO');
  });

  it('reads FR_CONFIG, keeping known keys of the right type', () => {
    const logs: string[] = [];
    const config = parseConfig(JSON.stringify({ maxOpen: 5, prices: { small: 700 }, bogus: 1, currency: 3 }), (m) => logs.push(m));
    expect(config.maxOpen).toBe(5);
    expect(config.prices).toEqual({ small: 700, medium: 1500, large: 4000 });
    expect('bogus' in config).toBe(false);
    expect(logs).toHaveLength(2);
    expect(parseConfig('{nope', quiet)).toEqual({});
  });
});
