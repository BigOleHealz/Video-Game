import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { describe, expect, it } from 'vitest';
import { GitHubBuilds, signCallback } from './github';

const SECRET = 'x'.repeat(40);
const REQUEST = '0b0e3c1e-6a0b-4c7a-9a55-1f2d3c4b5a69';
const JOB = { requestId: REQUEST, number: 7, spec: 'A fishing pier.\n\nWith “quotes” and émojis 🎣', tier: 'medium' as const, capCents: 800, maxTurns: 150, timeoutMinutes: 60, username: 'Player_1' };
const root = resolve(import.meta.dirname, '../../../..');

describe('GitHub builds', () => {
  it('dispatches the build workflow with only the approved spec and the tier’s caps', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const builds = new GitHubBuilds({ token: 'ghp_x', repo: 'Owner/Repo', callbackSecret: SECRET, fetch: (async (url: string, init: RequestInit) => { calls.push({ url, init }); return new Response(null, { status: 204 }); }) as typeof fetch });
    const runKey = await builds.start(JOB);
    expect(runKey).toMatch(/^fr7-[0-9a-f]{8}$/);
    expect(calls[0]!.url).toBe('https://api.github.com/repos/Owner/Repo/actions/workflows/feature-build.yml/dispatches');
    expect((calls[0]!.init.headers as Record<string, string>).authorization).toBe('Bearer ghp_x');
    const body = JSON.parse(String(calls[0]!.init.body)) as { ref: string; inputs: Record<string, string> };
    expect(body.ref).toBe('main');
    expect(body.inputs).toMatchObject({ request_id: REQUEST, run_key: runKey, tier: 'medium', budget_usd: '8.00', max_turns: '150', timeout_minutes: '60', requester: 'Player_1', auto: '0' });
    expect(Buffer.from(body.inputs.spec_b64!, 'base64').toString('utf8')).toBe(JOB.spec);
    expect(Object.keys(body.inputs)).toHaveLength(9);
    expect(builds.prUrl(12)).toBe('https://github.com/Owner/Repo/pull/12');
    await builds.start({ ...JOB, auto: true });
    expect((JSON.parse(String(calls.at(-1)?.init.body)) as { inputs: Record<string, string> }).inputs.auto).toBe('1');
  });

  it('throws when GitHub refuses, so the request stays queued', async () => {
    const builds = new GitHubBuilds({ token: 't', repo: 'o/r', callbackSecret: SECRET, fetch: (async () => new Response('nope', { status: 403 })) as unknown as typeof fetch });
    await expect(builds.start(JOB)).rejects.toThrow('403');
    expect(() => new GitHubBuilds({ token: 't', repo: 'bad', callbackSecret: SECRET })).toThrow();
    expect(() => new GitHubBuilds({ token: 't', repo: 'o/r', callbackSecret: 'short' })).toThrow();
  });

  it('accepts only callbacks signed with the shared secret within ten minutes', () => {
    const builds = new GitHubBuilds({ token: 't', repo: 'o/r', callbackSecret: SECRET });
    const now = 1_800_000_000_000;
    const raw = Buffer.from(JSON.stringify({ request_id: REQUEST, run_key: 'fr7-0011aabb', ok: true, pr_number: 42, cost_usd: 3.141, reason: '' }));
    const ts = String(now / 1000);
    const headers = { 'x-fr-timestamp': ts, 'x-fr-signature': signCallback(SECRET, ts, raw) };
    expect(builds.parseCallback(raw, headers, now)).toEqual({ requestId: REQUEST, runId: 'fr7-0011aabb', ok: true, prNumber: 42, costCents: 315, reason: '', preview: false });
    expect(() => builds.parseCallback(raw, headers, now + 11 * 60_000)).toThrow();
    expect(() => builds.parseCallback(raw, { ...headers, 'x-fr-signature': signCallback('y'.repeat(40), ts, raw) }, now)).toThrow();
    expect(() => builds.parseCallback(Buffer.from(raw.toString().replace('42', '43')), headers, now)).toThrow();
    const failed = Buffer.from(JSON.stringify({ request_id: REQUEST, run_key: 'fr7-0011aabb', ok: true, pr_number: null, cost_usd: 'x', reason: 'Tests failed' }));
    expect(builds.parseCallback(failed, { 'x-fr-timestamp': ts, 'x-fr-signature': signCallback(SECRET, ts, failed) }, now)).toMatchObject({ ok: false, prNumber: null, costCents: 0, reason: 'Tests failed' });
  });

  it('the workflow’s callback script signs exactly what the server checks', async () => {
    const builds = new GitHubBuilds({ token: 't', repo: 'o/r', callbackSecret: SECRET });
    let parsed: ReturnType<GitHubBuilds['parseCallback']> | null = null;
    const server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on('data', (c: Buffer) => chunks.push(c));
      req.on('end', () => {
        parsed = builds.parseCallback(Buffer.concat(chunks), req.headers, Date.now());
        res.writeHead(200).end('{}');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    await promisify(execFile)('node', [resolve(root, '.github/feature-request/callback.mjs')], {
      env: { ...process.env, FR_SERVER_URL: url, FR_CALLBACK_SECRET: SECRET, REQUEST_ID: REQUEST, RUN_KEY: 'fr7-0011aabb', BUILD_OK: 'true', PR_NUMBER: '99', COST_USD: '2.5', REASON: '', PREVIEW: 'true' },
    });
    await new Promise<void>((r) => server.close(() => r()));
    expect(parsed).toEqual({ requestId: REQUEST, runId: 'fr7-0011aabb', ok: true, prNumber: 99, costCents: 250, reason: '', preview: true });
  });

  it('the diff check refuses protected paths and new dependencies, and passes ordinary changes', async () => {
    const { mkdtemp, writeFile, mkdir } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const run = promisify(execFile);
    const script = resolve(root, '.github/feature-request/check-diff.mjs');
    const repo = async () => {
      const dir = await mkdtemp(resolve(tmpdir(), 'fr-diff-'));
      const git = (...args: string[]) => run('git', args, { cwd: dir });
      await git('init', '-q');
      await git('config', 'user.email', 't@t');
      await git('config', 'user.name', 't');
      await mkdir(resolve(dir, 'packages/game/src'), { recursive: true });
      await writeFile(resolve(dir, 'packages/game/package.json'), JSON.stringify({ name: 'g', dependencies: { a: '1' } }));
      await writeFile(resolve(dir, 'packages/game/src/x.ts'), 'export const x = 1;\n');
      await git('add', '-A');
      await git('commit', '-q', '-m', 'base');
      return dir;
    };
    const check = (cwd: string) => run('node', [script], { cwd }).then(() => 'ok', (e: { stdout: string }) => e.stdout.trim());
    const ok = await repo();
    await writeFile(resolve(ok, 'packages/game/src/x.ts'), 'export const x = 2;\n');
    await writeFile(resolve(ok, 'packages/game/src/y.ts'), 'export const y = 1;\n');
    expect(await check(ok)).toBe('ok');
    const bad = await repo();
    await mkdir(resolve(bad, '.github/workflows'), { recursive: true });
    await writeFile(resolve(bad, '.github/workflows/evil.yml'), 'on: push');
    await writeFile(resolve(bad, 'packages/game/package.json'), JSON.stringify({ name: 'g', dependencies: { a: '1', evil: '6.6.6' } }));
    const out = await check(bad);
    expect(out).toContain('protected path: .github/workflows/evil.yml');
    const ui = await repo();
    await mkdir(resolve(ui, 'packages/client/src'), { recursive: true });
    await writeFile(resolve(ui, 'packages/client/src/feature-requests-panel.ts'), 'export {};\n');
    expect(await check(ui)).toContain('protected path: packages/client/src/feature-requests-panel.ts');
    expect(out).toContain('dependency change: packages/game/package.json dependencies');
    expect(await check(await repo())).toContain('no changes');
  });

  it('the workflow keeps credentials away from the agent', async () => {
    const { readFile } = await import('node:fs/promises');
    const yml = await readFile(resolve(root, '.github/workflows/feature-build.yml'), 'utf8');
    const build = yml.slice(yml.indexOf('\n  build:'), yml.indexOf('\n  publish:'));
    const publish = yml.slice(yml.indexOf('\n  publish:'));
    // The agent's job: read-only token, no git credentials, no callback secret, no write token.
    expect(build).toContain('persist-credentials: false');
    expect(build).not.toMatch(/contents: write|FR_CALLBACK_SECRET|github\.token|GH_TOKEN/);
    // The publishing job runs no repo code: only the trusted copies of the scripts, taken before the patch.
    expect(publish).not.toMatch(/pnpm (install|test|typecheck|lint)|npx /);
    expect(publish.indexOf('trusted"')).toBeLessThan(publish.indexOf('git apply'));
    // Inputs reach scripts through env vars only.
    for (const line of yml.split('\n')) if (/\$\{\{\s*inputs\./.test(line)) expect(line).toMatch(/^\s+(\w+: \$\{\{ inputs\.\w+ \}\}|timeout-minutes: \$\{\{ fromJSON\(inputs\.timeout_minutes\) \}\})$/);
    // So do the build job's outputs (the agent can write to GITHUB_OUTPUT): never pasted into a script.
    for (const line of publish.split('\n')) if (line.includes('needs.build.outputs')) expect(line).toMatch(/^\s+[A-Z_]+: \$\{\{/);
    // FR9: the preview push only ever goes to an fr-preview branch named by the repo variable.
    expect(publish).toContain('[[ "$PREVIEW_BRANCH" =~ ^fr-preview(-[a-z0-9]{1,20})?$ ]]');
    const reset = await readFile(resolve(root, '.github/workflows/feature-preview-reset.yml'), 'utf8');
    expect(reset).not.toContain('actions/checkout');
    expect(reset).toContain('[[ "$PREVIEW_BRANCH" =~ ^fr-preview(-[a-z0-9]{1,20})?$ ]]');
    expect(reset).toContain("contains(github.event.pull_request.labels.*.name, 'feature-request')");
  });
});
