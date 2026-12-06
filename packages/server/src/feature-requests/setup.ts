import type { AccountService } from '../accounts/service';
import { FakeBuildRunner, type BuildRunner } from './builds';
import { GitHubBuilds } from './github';
import { FakePayments, type Payments } from './payments';
import { StripePayments } from './stripe';
import { DEFAULT_FR_CONFIG, FeatureRequestService, type FrConfig } from './service';
import { AnthropicTriage, FakeTriage, type Triage } from './triage';
import { WebhookAlerts, type OwnerAlerts } from './alerts';
import { AnthropicSpecCheck, FakeSpecCheck, type SpecCheck } from './spec-check';

/**
 * Feature requests from the environment (main.ts only). Off unless `FEATURE_REQUESTS=1`, and it needs accounts.
 * Each outside service is optional (docs/FEATURE-REQUESTS.md, "Switches"):
 * - Triage: `ANTHROPIC_API_KEY` (model `FR_TRIAGE_MODEL`, default claude-opus-5-5); `FR_TRIAGE=fake` in dev; else off.
 * - Payments: `STRIPE_SECRET_KEY` + `STRIPE_WEBHOOK_SECRET`; `FR_FAKE_PAYMENTS=1` in dev (refused with GOOGLE_CLIENT_ID); else off.
 * - Builds: GitHub Actions (`FR_GITHUB_TOKEN`, `FR_GITHUB_REPO`, `FR_CALLBACK_SECRET`); `FR_FAKE_BUILDS=1` in dev; else manual.
 * - Board and votes (Part 2, FR6): `FR_BOARD=1`. Automatic builds (FR7): `FR_AUTO_BUILD=1` (needs the board); spec check
 *   (owner alerts: `FR_OWNER_WEBHOOK_URL`, a Discord/Slack incoming webhook, with optional `FR_ADMIN_URL`)
 *   `FR_SPEC_CHECK=fake` in dev, else the Anthropic key (`FR_SPEC_CHECK_MODEL`); community budget etc. in `FR_CONFIG`.
 * - `FR_CONFIG`: JSON overriding any of the limits and prices in DEFAULT_FR_CONFIG (cents).
 */
export function featureRequestsFromEnv(env: NodeJS.ProcessEnv, accounts: AccountService | undefined, log: (message: string) => void = console.log): FeatureRequestService | undefined {
  if (env.FEATURE_REQUESTS !== '1') return undefined;
  if (!accounts) {
    log('Feature requests need accounts (GOOGLE_CLIENT_ID or AUTH_DEV_SECRET): left off');
    return undefined;
  }
  // The fakes take no payment and build nothing: never where real players are (Google sign-in, or the production image).
  const google = Boolean(env.GOOGLE_CLIENT_ID?.trim()) || env.NODE_ENV === 'production';

  let triage: Triage | null = null;
  if (env.FR_TRIAGE === 'fake') triage = new FakeTriage();
  else if (env.ANTHROPIC_API_KEY?.trim()) triage = new AnthropicTriage({ apiKey: env.ANTHROPIC_API_KEY.trim(), model: env.FR_TRIAGE_MODEL?.trim() || undefined });

  // The spec check for automatic builds (FR7): fake in dev, else the triage key with its own prompt; else none (gate fails).
  let specCheck: SpecCheck | null = null;
  if (env.FR_SPEC_CHECK === 'fake') specCheck = new FakeSpecCheck();
  else if (env.ANTHROPIC_API_KEY?.trim()) specCheck = new AnthropicSpecCheck({ apiKey: env.ANTHROPIC_API_KEY.trim(), model: env.FR_SPEC_CHECK_MODEL?.trim() || undefined });

  // Owner alerts (FR8): a Discord or Slack incoming webhook; https only. FR_ADMIN_URL adds a link to the owner page.
  let alerts: OwnerAlerts | null = null;
  const hook = env.FR_OWNER_WEBHOOK_URL?.trim();
  if (hook) alerts = new WebhookAlerts({ url: hook, adminUrl: env.FR_ADMIN_URL?.trim() || null, log });

  let payments: Payments | null = null;
  if (env.FR_FAKE_PAYMENTS === '1') {
    if (google) throw new Error('FR_FAKE_PAYMENTS is for dev and tests only: unset it where GOOGLE_CLIENT_ID is set or NODE_ENV is production');
    payments = new FakePayments();
  }
  const stripeKey = env.STRIPE_SECRET_KEY?.trim();
  const stripeHook = env.STRIPE_WEBHOOK_SECRET?.trim();
  if (stripeKey || stripeHook) {
    if (!stripeKey || !stripeHook) throw new Error('Stripe needs both STRIPE_SECRET_KEY and STRIPE_WEBHOOK_SECRET');
    if (payments) throw new Error('Set either FR_FAKE_PAYMENTS or the Stripe keys, not both');
    if (!/^(sk|rk)_(test|live)_/.test(stripeKey)) throw new Error('STRIPE_SECRET_KEY should start with sk_test_, sk_live_ or a restricted rk_ key');
    payments = new StripePayments({ secretKey: stripeKey, webhookSecret: stripeHook, automaticTax: env.FR_STRIPE_AUTOMATIC_TAX === '1' });
  }

  // The shared preview service (FR9): its public URL. The workflow deploys there only when the repo has FR_PREVIEW_BRANCH.
  const previewUrl = env.FR_PREVIEW_URL?.trim() || null;
  if (previewUrl && !validPreviewUrl(previewUrl)) throw new Error('FR_PREVIEW_URL should be an https:// URL (http://localhost for dev)');

  let builds: BuildRunner | null = null;
  if (env.FR_FAKE_BUILDS === '1') {
    if (google) throw new Error('FR_FAKE_BUILDS is for dev and tests only: unset it where GOOGLE_CLIENT_ID is set or NODE_ENV is production');
    builds = new FakeBuildRunner(Number(env.FR_FAKE_BUILD_MS) || 3000, () => true, previewUrl !== null);
  }
  const ghToken = env.FR_GITHUB_TOKEN?.trim();
  if (ghToken) {
    if (builds) throw new Error('Set either FR_FAKE_BUILDS or FR_GITHUB_TOKEN, not both');
    const repo = env.FR_GITHUB_REPO?.trim();
    const secret = env.FR_CALLBACK_SECRET?.trim();
    if (!repo || !secret) throw new Error('GitHub builds need FR_GITHUB_REPO and FR_CALLBACK_SECRET with FR_GITHUB_TOKEN');
    builds = new GitHubBuilds({ token: ghToken, repo, callbackSecret: secret, ref: env.FR_GITHUB_REF?.trim() || undefined });
  }

  const service = new FeatureRequestService({
    store: accounts.store.featureRequests(),
    accounts: { account: (id) => accounts.store.account(id), progress: (id) => accounts.store.progress(id), activePlayers: (since, min, before) => accounts.store.activePlayers(since, min, before) },
    config: { ...parseConfig(env.FR_CONFIG, log), ...(env.FR_BOARD === '1' ? { board: true } : {}), ...(env.FR_AUTO_BUILD === '1' ? { autoBuild: true } : {}), ...reportHide(env.FR_REPORT_HIDE), ...(env.FR_PLEDGES === '1' ? { pledges: true } : {}) },
    specCheck,
    alerts,
    ...(env.AUTH_SECRET?.trim() || env.AUTH_DEV_SECRET?.trim() ? { hashSalt: `fr-vote|${env.AUTH_SECRET?.trim() || env.AUTH_DEV_SECRET?.trim()}` } : {}),
    triage,
    payments,
    builds,
    previewUrl,
    log,
  });
  if (service.config.pledges && !(payments?.createPledgeSetup && payments.chargePledge)) {
    // Stripe pledges wait for Stripe's written approval of crowdfunding (FR12); only the fake provider takes them now.
    log(`FR_PLEDGES is set but the ${payments?.name ?? 'missing'} payment provider can't take pledges: pledges stay off`);
  }
  accounts.config.featureRequests = service.publicConfig;
  log(`Feature requests on: triage ${triage?.name ?? 'off'}, payments ${payments?.name ?? 'off'}, builds ${builds?.name ?? 'manual'}, board ${service.config.board ? 'on' : 'off'}, preview ${previewUrl ? 'on' : 'off'}, pledges ${service.config.pledges ? 'on' : 'off'}, automatic builds ${service.config.autoBuild ? `on (spec check ${specCheck?.name ?? 'none'})` : 'off'}`);
  return service;
}

/** The preview URL players open: https, or http on localhost for dev. No credentials in it. */
export function validPreviewUrl(value: string): boolean {
  try {
    const u = new URL(value);
    if (u.username || u.password) return false;
    return u.protocol === 'https:' || (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1'));
  } catch {
    return false;
  }
}

/** FR_REPORT_HIDE: reports that hide a board request (0 turns it off); FR_CONFIG's reportHide otherwise. */
function reportHide(value: string | undefined): Partial<FrConfig> {
  const n = value === undefined || value.trim() === '' ? NaN : Number(value);
  return Number.isInteger(n) && n >= 0 ? { reportHide: n } : {};
}

/** FR_CONFIG as a partial FrConfig, keeping only keys that exist with the right shape. */
export function parseConfig(raw: string | undefined, log: (message: string) => void): Partial<FrConfig> {
  if (!raw?.trim()) return {};
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    log('FR_CONFIG is not JSON: using the defaults');
    return {};
  }
  if (!parsed || typeof parsed !== 'object') return {};
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed as Record<string, unknown>)) {
    const def = (DEFAULT_FR_CONFIG as unknown as Record<string, unknown>)[key];
    if (def === undefined) log(`FR_CONFIG: unknown key ${key}`);
    else if (typeof def === 'number' && typeof value === 'number' && value >= 0) out[key] = value;
    else if (typeof def === 'string' && typeof value === 'string') out[key] = value;
    else if (typeof def === 'object' && value && typeof value === 'object') out[key] = { ...(def as object), ...(value as object) };
    else log(`FR_CONFIG: ${key} has the wrong type`);
  }
  return out as Partial<FrConfig>;
}
