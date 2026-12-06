/**
 * Owner alerts (docs/FEATURE-REQUESTS.md, Part 2 "Notifications", FR8): an optional Discord or Slack incoming webhook
 * (`FR_OWNER_WEBHOOK_URL`). A message carries only the request number, its public title and what happened: never the
 * player's words or name. Sent outside the tick, in the background, with retries; a failure is logged, never thrown.
 */
export type OwnerAlertKind = 'veto_window' | 'held' | 'suspicious' | 'reported' | 'budget' | 'built' | 'shortfall';

export interface OwnerAlert {
  kind: OwnerAlertKind;
  number: number;
  /** The board's public title (triage-written), or null. */
  publicTitle: string | null;
  /** Extra plain words the server wrote (a gate name, a time), never player text. */
  detail?: string;
}

export interface OwnerAlerts {
  send(alert: OwnerAlert): void;
  /** Resolves once sends in flight are done (tests, shutdown). */
  idle(): Promise<void>;
}

const LABEL: Record<OwnerAlertKind, string> = {
  veto_window: 'entered the veto window',
  held: 'was held for your review',
  suspicious: 'won its vote but was held for suspicious votes',
  reported: 'was hidden from the board after player reports',
  budget: 'won its vote but the community budget is spent',
  built: 'is built and ready for your review',
  shortfall: 'shipped, but more of its pledges were declined than the shortfall allowance',
};

/** The webhook's JSON: `content` for Discord, `text` for Slack (each ignores the other's field). */
export function alertPayload(alert: OwnerAlert, adminUrl: string | null): { content: string; text: string } {
  const title = alert.publicTitle ? ` “${alert.publicTitle.replace(/[\r\n`@<>]/g, ' ').slice(0, 80)}”` : '';
  const detail = alert.detail ? ` (${alert.detail.replace(/[\r\n`@<>]/g, ' ').slice(0, 160)})` : '';
  const link = adminUrl ? ` ${adminUrl}` : '';
  const line = `Feature request #${alert.number}${title} ${LABEL[alert.kind]}${detail}.${link}`;
  return { content: line, text: line };
}

/** Checks the webhook URL: https only. */
export function validWebhookUrl(raw: string): boolean {
  try {
    return new URL(raw).protocol === 'https:';
  } catch {
    return false;
  }
}

export class WebhookAlerts implements OwnerAlerts {
  private readonly pending = new Set<Promise<void>>();
  private readonly fetch: typeof fetch;

  constructor(private readonly options: { url: string; adminUrl?: string | null; log?: (m: string) => void; fetch?: typeof fetch; retryMs?: number }) {
    if (!validWebhookUrl(options.url)) throw new Error('FR_OWNER_WEBHOOK_URL must be an https URL');
    this.fetch = options.fetch ?? fetch;
  }

  send(alert: OwnerAlert): void {
    const p = this.deliver(alertPayload(alert, this.options.adminUrl ?? null));
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p));
  }

  private async deliver(body: object): Promise<void> {
    const retry = this.options.retryMs ?? 2000;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const res = await this.fetch(this.options.url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(10_000) });
        if (res.ok) return;
        // A 4xx other than rate limiting won't get better.
        if (res.status >= 400 && res.status < 500 && res.status !== 429) break;
      } catch {
        // network or timeout: retry
      }
      await new Promise((r) => setTimeout(r, retry * (attempt + 1)));
    }
    this.options.log?.('owner alert webhook failed after retries');
  }

  async idle(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }
}
