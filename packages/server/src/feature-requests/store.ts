import { randomUUID } from 'node:crypto';
import { FR_CLOSED, type FrEvent, type FrStatus, type FrTier, type FrTriage } from '@game/shared';

/** One feature request as stored (docs/FEATURE-REQUESTS.md, "Data model"). `title`, `body` and `location` are the player's words: untrusted. */
export interface FrRecord {
  id: string;
  /** Shown as #12. */
  number: number;
  /** null once the account is deleted. */
  accountId: string | null;
  title: string;
  body: string;
  location: string;
  status: FrStatus;
  createdAt: number;
  updatedAt: number;
  triage: FrTriage | null;
  /** The spec as the owner approved it (or the saved draft before approval). */
  spec: string | null;
  tier: FrTier | null;
  priceCents: number | null;
  free: boolean;
  rejectReason: string | null;
  approvedBy: string | null;
  approvedAt: number | null;
  buildRun: string | null;
  buildStartedAt: number | null;
  buildCostCents: number | null;
  prNumber: number | null;
  shippedAt: number | null;
}

/** Fields an update may change. `status` changes go through the lifecycle check in the service. */
export type FrPatch = Partial<Omit<FrRecord, 'id' | 'number' | 'accountId' | 'title' | 'body' | 'location' | 'createdAt' | 'updatedAt'>>;

export type PaymentStatus = 'open' | 'paid' | 'refunded' | 'disputed' | 'expired';

export interface FrPayment {
  id: string;
  requestId: string;
  accountId: string | null;
  /** 'stripe' or 'fake'. */
  provider: string;
  /** The provider's checkout session id. */
  sessionId: string | null;
  paymentIntent: string | null;
  amountCents: number;
  currency: string;
  status: PaymentStatus;
  termsVersion: string;
  createdAt: number;
  paidAt: number | null;
  refundedAt: number | null;
  refundId: string | null;
}

export type PaymentPatch = Partial<Pick<FrPayment, 'sessionId' | 'paymentIntent' | 'status' | 'paidAt' | 'refundedAt' | 'refundId'>>;

export interface FrEventInput {
  actor: string;
  note: string;
  at: number;
}

export interface FrFilter {
  accountId?: string;
  statuses?: readonly FrStatus[];
  limit?: number;
}

/**
 * Feature requests, their audit log and payments. The memory store and Postgres (postgres-store.ts) keep one contract
 * (store.test.ts). Never called from the tick.
 */
export interface FeatureRequestStore {
  create(input: { accountId: string; title: string; body: string; location: string; now: number }): Promise<FrRecord>;
  get(id: string): Promise<FrRecord | null>;
  /** Newest first. */
  list(filter: FrFilter): Promise<FrRecord[]>;
  /**
   * Applies `patch` only while the request is still in `expected` (compare and set), and logs `event` when given (with
   * the status change, if any). Returns the updated request, or null when it had moved on (nothing is written).
   */
  update(id: string, expected: FrStatus, patch: FrPatch, event: FrEventInput | null): Promise<FrRecord | null>;
  events(id: string): Promise<FrEvent[]>;
  /** Requests the account submitted since `since`. */
  countSubmitted(accountId: string, since: number): Promise<number>;
  /** Free requests the account had approved since `since` (the monthly quota). */
  countFreeApproved(accountId: string, since: number): Promise<number>;
  /** The account's requests that aren't closed yet. */
  countOpen(accountId: string): Promise<number>;
  /** How many requests the account has made and how many were rejected (for the owner's view). */
  history(accountId: string): Promise<{ requests: number; rejected: number }>;
  /** Build cost (cents) of builds started since `since`. */
  buildSpendSince(since: number): Promise<number>;

  createPayment(input: Omit<FrPayment, 'id' | 'paymentIntent' | 'paidAt' | 'refundedAt' | 'refundId'>): Promise<FrPayment>;
  payment(id: string): Promise<FrPayment | null>;
  paymentBySession(sessionId: string): Promise<FrPayment | null>;
  /** The payment a refund or dispute names, however old. */
  paymentByIntent(paymentIntent: string): Promise<FrPayment | null>;
  /** Newest first. */
  paymentsFor(requestId: string): Promise<FrPayment[]>;
  /** Compare and set on status, like update(). */
  updatePayment(id: string, expected: PaymentStatus, patch: PaymentPatch): Promise<FrPayment | null>;
  /** What the account paid since `since` (paid and disputed payments), in cents. */
  spentSince(accountId: string, since: number): Promise<number>;
  /** Records a webhook event id; false when it was seen before (a retry or replay). */
  claimWebhookEvent(eventId: string, now: number): Promise<boolean>;
  /** Forgets a claimed event whose processing failed, so the provider's retry is applied instead of skipped. */
  releaseWebhookEvent(eventId: string): Promise<void>;
}

export class MemoryFeatureRequestStore implements FeatureRequestStore {
  private readonly requests = new Map<string, FrRecord>();
  private readonly log = new Map<string, FrEvent[]>();
  private readonly payments = new Map<string, FrPayment>();
  private readonly webhookEvents = new Set<string>();
  private number = 0;

  async create(input: { accountId: string; title: string; body: string; location: string; now: number }): Promise<FrRecord> {
    const r: FrRecord = {
      id: randomUUID(), number: ++this.number, accountId: input.accountId, title: input.title, body: input.body, location: input.location,
      status: 'submitted', createdAt: input.now, updatedAt: input.now, triage: null, spec: null, tier: null, priceCents: null, free: false,
      rejectReason: null, approvedBy: null, approvedAt: null, buildRun: null, buildStartedAt: null, buildCostCents: null, prNumber: null, shippedAt: null,
    };
    this.requests.set(r.id, r);
    this.log.set(r.id, [{ at: input.now, actor: input.accountId, from: null, to: 'submitted', note: '' }]);
    return structuredClone(r);
  }

  async get(id: string): Promise<FrRecord | null> {
    const r = this.requests.get(id);
    return r ? structuredClone(r) : null;
  }

  async list(filter: FrFilter): Promise<FrRecord[]> {
    const out = [...this.requests.values()]
      .filter((r) => (filter.accountId === undefined || r.accountId === filter.accountId) && (!filter.statuses || filter.statuses.includes(r.status)))
      .sort((a, b) => b.createdAt - a.createdAt || b.number - a.number);
    return structuredClone(out.slice(0, filter.limit ?? 200));
  }

  async update(id: string, expected: FrStatus, patch: FrPatch, event: FrEventInput | null): Promise<FrRecord | null> {
    const r = this.requests.get(id);
    if (!r || r.status !== expected) return null;
    Object.assign(r, structuredClone(patch), { updatedAt: event?.at ?? r.updatedAt });
    if (event) this.log.get(id)!.push({ at: event.at, actor: event.actor, from: expected, to: r.status, note: event.note });
    return structuredClone(r);
  }

  async events(id: string): Promise<FrEvent[]> {
    return structuredClone(this.log.get(id) ?? []);
  }

  async countSubmitted(accountId: string, since: number): Promise<number> {
    return [...this.requests.values()].filter((r) => r.accountId === accountId && r.createdAt >= since).length;
  }

  async countFreeApproved(accountId: string, since: number): Promise<number> {
    return [...this.requests.values()].filter((r) => r.accountId === accountId && r.free && r.approvedAt !== null && r.approvedAt >= since).length;
  }

  async countOpen(accountId: string): Promise<number> {
    return [...this.requests.values()].filter((r) => r.accountId === accountId && !FR_CLOSED.has(r.status)).length;
  }

  async history(accountId: string): Promise<{ requests: number; rejected: number }> {
    const mine = [...this.requests.values()].filter((r) => r.accountId === accountId);
    return { requests: mine.length, rejected: mine.filter((r) => r.status === 'rejected').length };
  }

  async buildSpendSince(since: number): Promise<number> {
    let sum = 0;
    for (const r of this.requests.values()) if (r.buildStartedAt !== null && r.buildStartedAt >= since) sum += r.buildCostCents ?? 0;
    return sum;
  }

  async createPayment(input: Omit<FrPayment, 'id' | 'paymentIntent' | 'paidAt' | 'refundedAt' | 'refundId'>): Promise<FrPayment> {
    const p: FrPayment = { ...input, id: randomUUID(), paymentIntent: null, paidAt: null, refundedAt: null, refundId: null };
    this.payments.set(p.id, p);
    return { ...p };
  }

  async payment(id: string): Promise<FrPayment | null> {
    const p = this.payments.get(id);
    return p ? { ...p } : null;
  }

  async paymentBySession(sessionId: string): Promise<FrPayment | null> {
    for (const p of this.payments.values()) if (p.sessionId === sessionId) return { ...p };
    return null;
  }

  async paymentByIntent(paymentIntent: string): Promise<FrPayment | null> {
    for (const p of this.payments.values()) if (p.paymentIntent === paymentIntent) return { ...p };
    return null;
  }

  async paymentsFor(requestId: string): Promise<FrPayment[]> {
    return [...this.payments.values()].filter((p) => p.requestId === requestId).sort((a, b) => b.createdAt - a.createdAt).map((p) => ({ ...p }));
  }

  async updatePayment(id: string, expected: PaymentStatus, patch: PaymentPatch): Promise<FrPayment | null> {
    const p = this.payments.get(id);
    if (!p || p.status !== expected) return null;
    Object.assign(p, patch);
    return { ...p };
  }

  async spentSince(accountId: string, since: number): Promise<number> {
    let sum = 0;
    for (const p of this.payments.values()) if (p.accountId === accountId && (p.status === 'paid' || p.status === 'disputed') && (p.paidAt ?? 0) >= since) sum += p.amountCents;
    return sum;
  }

  async claimWebhookEvent(eventId: string): Promise<boolean> {
    if (this.webhookEvents.has(eventId)) return false;
    this.webhookEvents.add(eventId);
    return true;
  }

  async releaseWebhookEvent(eventId: string): Promise<void> {
    this.webhookEvents.delete(eventId);
  }

  /** An account was deleted: its requests and payments stay (accounting, refunds) without the link to it. */
  forgetAccount(accountId: string): void {
    for (const r of this.requests.values()) if (r.accountId === accountId) r.accountId = null;
    for (const p of this.payments.values()) if (p.accountId === accountId) p.accountId = null;
  }
}
