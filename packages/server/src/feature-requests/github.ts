import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import type { BuildJob, BuildResult, BuildRunner } from './builds';

/** How old a build callback's signature may be. */
const CALLBACK_WINDOW_MS = 10 * 60_000;
export const BUILD_WORKFLOW = 'feature-build.yml';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const RUN_KEY = /^fr\d{1,7}-[0-9a-f]{8}$/;

/** The signature a build callback carries: HMAC-SHA256 of `<timestamp>.<raw body>`, hex. */
export function signCallback(secret: string, timestamp: string, raw: Buffer | string): string {
  return createHmac('sha256', secret).update(`${timestamp}.`).update(raw).digest('hex');
}

export interface GitHubBuildsOptions {
  /** A fine-grained token that can only start workflows on the repo (Actions: write). */
  token: string;
  /** owner/name. */
  repo: string;
  /** Shared with the workflow (a GitHub Actions secret), to sign its callback. */
  callbackSecret: string;
  /** The branch the workflow runs from and builds on. */
  ref?: string | undefined;
  /** For tests. */
  fetch?: typeof fetch;
}

/**
 * Builds in GitHub Actions (docs/FEATURE-REQUESTS.md, "Builds"): starts `feature-build.yml` with workflow_dispatch and
 * takes its signed callback. The workflow gets the owner-approved spec and the tier's caps, nothing else.
 */
export class GitHubBuilds implements BuildRunner {
  readonly name = 'github';
  private readonly fetch: typeof fetch;

  constructor(private readonly options: GitHubBuildsOptions) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(options.repo)) throw new Error('FR_GITHUB_REPO should be owner/name');
    if (options.callbackSecret.length < 32) throw new Error('FR_CALLBACK_SECRET should be 32+ random characters');
    this.fetch = options.fetch ?? fetch;
  }

  async start(job: BuildJob): Promise<string> {
    const runKey = `fr${job.number}-${randomBytes(4).toString('hex')}`;
    const inputs = {
      request_id: job.requestId,
      run_key: runKey,
      tier: job.tier,
      budget_usd: (job.capCents / 100).toFixed(2),
      max_turns: String(job.maxTurns),
      timeout_minutes: String(job.timeoutMinutes),
      spec_b64: Buffer.from(job.spec, 'utf8').toString('base64'),
      requester: job.username ?? '',
      auto: job.auto ? '1' : '0',
    };
    const res = await this.fetch(`https://api.github.com/repos/${this.options.repo}/actions/workflows/${BUILD_WORKFLOW}/dispatches`, {
      method: 'POST',
      headers: { authorization: `Bearer ${this.options.token}`, accept: 'application/vnd.github+json', 'x-github-api-version': '2022-11-28', 'content-type': 'application/json', 'user-agent': 'game-feature-requests' },
      body: JSON.stringify({ ref: this.options.ref ?? 'main', inputs }),
    });
    if (res.status !== 204 && res.status !== 200) throw new Error(`GitHub refused the build (${res.status}): ${(await res.text()).slice(0, 200)}`);
    return runKey;
  }

  runUrl(): string | null {
    return `https://github.com/${this.options.repo}/actions/workflows/${BUILD_WORKFLOW}`;
  }

  prUrl(prNumber: number): string | null {
    return `https://github.com/${this.options.repo}/pull/${prNumber}`;
  }

  parseCallback(raw: Buffer, headers: Record<string, string | string[] | undefined>, now: number): BuildResult {
    const one = (h: string | string[] | undefined): string => (Array.isArray(h) ? (h[0] ?? '') : (h ?? ''));
    const timestamp = one(headers['x-fr-timestamp']);
    const signature = one(headers['x-fr-signature']);
    const at = Number(timestamp) * 1000;
    if (!Number.isFinite(at) || Math.abs(now - at) > CALLBACK_WINDOW_MS) throw new Error('stale or missing timestamp');
    const expected = Buffer.from(signCallback(this.options.callbackSecret, timestamp, raw), 'hex');
    const given = Buffer.from(signature, 'hex');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) throw new Error('bad signature');
    const body = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
    if (typeof body.request_id !== 'string' || !UUID.test(body.request_id)) throw new Error('bad request id');
    if (typeof body.run_key !== 'string' || !RUN_KEY.test(body.run_key)) throw new Error('bad run key');
    const pr = Number(body.pr_number);
    const cost = Number(body.cost_usd);
    return {
      requestId: body.request_id.toLowerCase(),
      runId: body.run_key,
      ok: body.ok === true && Number.isInteger(pr) && pr > 0,
      prNumber: Number.isInteger(pr) && pr > 0 ? pr : null,
      costCents: Number.isFinite(cost) && cost > 0 ? Math.ceil(cost * 100) : 0,
      reason: typeof body.reason === 'string' ? body.reason.slice(0, 300) : '',
      preview: body.preview === true,
    };
  }

  dispose(): void {}
}
