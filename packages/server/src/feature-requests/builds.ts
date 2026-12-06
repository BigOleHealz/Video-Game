import type { FrTier } from '@game/shared';

/** One build to run: only the owner-approved spec, never the player's text. */
export interface BuildJob {
  requestId: string;
  number: number;
  spec: string;
  tier: FrTier;
  /** Compute cap in cents, turns and minutes for this tier. */
  capCents: number;
  maxTurns: number;
  timeoutMinutes: number;
  /** For the PR's credit line. */
  username: string | null;
  /** Built from the triage spec after a community vote, without the owner approving it (FR7): the prompt and PR say so. */
  auto?: boolean;
}

/** What a finished build reported (the signed callback, or the fake's timer). */
export interface BuildResult {
  requestId: string;
  runId: string;
  ok: boolean;
  prNumber: number | null;
  costCents: number;
  reason: string;
  /** The workflow put the branch on the shared preview service (FR9). */
  preview?: boolean;
}

/** Runs builds somewhere other than the game server (docs/FEATURE-REQUESTS.md, "Builds"). */
export interface BuildRunner {
  readonly name: string;
  /** Starts a build; its run id. Throws when it couldn't start (it stays queued and is tried again). */
  start(job: BuildJob): Promise<string>;
  /** Links for the admin page. */
  runUrl(runId: string): string | null;
  prUrl(prNumber: number): string | null;
  /** Checks a callback's signature and reads it (runners that call back over HTTP). Throws when it doesn't check out. */
  parseCallback?(raw: Buffer, headers: Record<string, string | string[] | undefined>, now: number): BuildResult;
  dispose(): void;
}

/** Dev and tests (FR_FAKE_BUILDS=1): every build "succeeds" after a moment with a made-up PR number. */
export class FakeBuildRunner implements BuildRunner {
  readonly name = 'fake';
  private readonly timers = new Set<NodeJS.Timeout>();
  private runs = 0;
  /** Set by the service. */
  onResult: (result: BuildResult) => void = () => {};

  /** `preview`: pretend the workflow also deployed the branch to the shared preview (FR9). */
  constructor(private readonly delayMs = 3000, private readonly succeed: (job: BuildJob) => boolean = () => true, private readonly preview = false) {}

  async start(job: BuildJob): Promise<string> {
    const runId = `fake-run-${++this.runs}`;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      const ok = this.succeed(job);
      this.onResult({ requestId: job.requestId, runId, ok, prNumber: ok ? 9000 + job.number : null, costCents: Math.round(job.capCents / 3), reason: ok ? '' : 'Tests failed', preview: ok && this.preview });
    }, this.delayMs);
    this.timers.add(timer);
    return runId;
  }

  runUrl(): string | null {
    return null;
  }

  prUrl(): string | null {
    return null;
  }

  dispose(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }
}
