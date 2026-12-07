import { randomUUID } from 'node:crypto';
import { FR_CLOSED, FR_NOT_OPEN, type FrEvent, type FrFunding, type FrInboxKind, type FrReportReason, type FrSpecCheck, type FrStatus, type FrTier, type FrTriage } from '@game/shared';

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
  /** The board's text (triage-written or the owner's edit); null until there is one. Shown to every player. */
  publicTitle: string | null;
  publicSummary: string | null;
  votingOpenedAt: number | null;
  votingClosesAt: number | null;
  /** Cached count of votes not voided; the votes themselves are the truth. Kept by the store. */
  voteCount: number;
  /** Automatic queue (FR7): who pays, when it won, when the veto window ends, whether it builds unapproved, the check. */
  funding: FrFunding | null;
  thresholdMetAt: number | null;
  vetoUntil: number | null;
  auto: boolean;
  specCheck: FrSpecCheck | null;
  /** The shared preview service's URL while this request's branch is on it (FR9), and when it went there. */
  previewUrl: string | null;
  previewAt: number | null;
}

/** Fields an update may change. `status` changes go through the lifecycle check in the service. */
export type FrPatch = Partial<Omit<FrRecord, 'id' | 'number' | 'accountId' | 'title' | 'body' | 'location' | 'createdAt' | 'updatedAt' | 'voteCount'>>;

/** One inbox message as stored: who it's for, which request, what happened. The text is written when it's read. */
export interface FrInboxRecord {
  id: number;
  accountId: string;
  requestId: string;
  kind: FrInboxKind;
  at: number;
  readAt: number | null;
}

/** One account's vote on one request (docs/FEATURE-REQUESTS.md, Part 2 "Data model"). */
export interface FrVote {
  requestId: string;
  accountId: string;
  createdAt: number;
  /** Hashed IP and the browser's install id at vote time, for spotting clusters (FR11). */
  ipHash: string | null;
  installId: string | null;
  voidedAt: number | null;
  voidedBy: string | null;
}

export interface FrReport {
  requestId: string;
  accountId: string;
  reason: FrReportReason;
  at: number;
}

export interface FrVoteInput {
  requestId: string;
  accountId: string;
  now: number;
  ipHash: string | null;
  installId: string | null;
}

export type PaymentStatus = 'open' | 'paid' | 'refunded' | 'disputed' | 'expired';

/** A pledge's life (FR10): card being saved, saved and waiting, being charged, charged, declined, released (never charged). */
export type PledgeStatus = 'setup' | 'active' | 'charging' | 'charged' | 'failed' | 'released';

/** One player's pledge toward a request's price (docs/FEATURE-REQUESTS.md, Part 2 "Who pays"). Charged only if it ships. */
export interface FrPledge {
  id: string;
  requestId: string;
  accountId: string | null;
  provider: string;
  amountCents: number;
  currency: string;
  status: PledgeStatus;
  termsVersion: string;
  sessionId: string | null;
  customerId: string | null;
  paymentMethod: string | null;
  paymentIntent: string | null;
  failReason: string | null;
  /** A declined charge's retry link works until then. */
  retryUntil: number | null;
  createdAt: number;
  updatedAt: number;
  chargedAt: number | null;
}

export type PledgePatch = Partial<Pick<FrPledge, 'status' | 'sessionId' | 'customerId' | 'paymentMethod' | 'paymentIntent' | 'failReason' | 'retryUntil' | 'chargedAt'>>;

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

  /** Adds a vote and bumps the cached count; false when the account had already voted for it (voided votes count as voted). */
  castVote(input: FrVoteInput): Promise<boolean>;
  /** Withdraws a vote that isn't voided; false when there was none. */
  removeVote(requestId: string, accountId: string): Promise<boolean>;
  /** Every vote on a request, oldest first, voided ones included. */
  votesFor(requestId: string): Promise<FrVote[]>;
  /** Requests the account has a live (not voided) vote on. */
  votedBy(accountId: string): Promise<string[]>;
  /** The account's live votes on requests that aren't closed: what counts against its vote budget. */
  openVotes(accountId: string): Promise<number>;
  /** Records a report; false when the account had already reported it. */
  report(requestId: string, accountId: string, reason: FrReportReason, now: number): Promise<boolean>;
  reportCount(requestId: string): Promise<number>;
  /** Requests the account has reported. */
  reportedBy(accountId: string): Promise<string[]>;
  /** Every report on a request, oldest first (FR11: report auto-hide counts the ones since it last opened). */
  reportsFor(requestId: string): Promise<FrReport[]>;
  /** Voids the given accounts' live votes on a request and recounts; how many it voided (FR11). */
  voidVotes(requestId: string, accountIds: string[], by: string, now: number): Promise<number>;
  createPledge(input: Pick<FrPledge, 'requestId' | 'accountId' | 'provider' | 'amountCents' | 'currency' | 'termsVersion'> & { now: number }): Promise<FrPledge>;
  pledge(id: string): Promise<FrPledge | null>;
  pledgeBySession(sessionId: string): Promise<FrPledge | null>;
  pledgeByIntent(paymentIntent: string): Promise<FrPledge | null>;
  /** Oldest first. */
  pledgesFor(requestId: string): Promise<FrPledge[]>;
  /** Newest first. */
  pledgesBy(accountId: string): Promise<FrPledge[]>;
  /** Compare and set on status, like update(). */
  updatePledge(id: string, expected: PledgeStatus, patch: PledgePatch, now: number): Promise<FrPledge | null>;
  /** A player's thumbs up (true), down (false) or neither (null) on a request's preview (FR9). */
  setReaction(requestId: string, accountId: string, up: boolean | null, now: number): Promise<void>;
  reactions(requestId: string): Promise<{ up: number; down: number }>;
  reactionOf(requestId: string, accountId: string): Promise<boolean | null>;
  /** Voids an account's live votes on every request that isn't closed (a ban or mute, O4); the requests it touched. */
  voidAccountVotes(accountId: string, by: string, now: number): Promise<string[]>;

  /** Inbox messages (FR8): adds one per account, newest-first reads, marks read up to an id (all when null). */
  addInbox(entries: Omit<FrInboxRecord, 'id' | 'readAt'>[]): Promise<void>;
  inbox(accountId: string, limit: number): Promise<FrInboxRecord[]>;
  unreadInbox(accountId: string): Promise<number>;
  markInboxRead(accountId: string, upTo: number | null, now: number): Promise<void>;
  /** Owner toggles that work without a redeploy (`fr_settings`): null when never set. */
  setting(key: string): Promise<unknown>;
  setSetting(key: string, value: unknown): Promise<void>;
  /** Forgets a claimed event whose processing failed, so the provider's retry is applied instead of skipped. */
  releaseWebhookEvent(eventId: string): Promise<void>;
}

export class MemoryFeatureRequestStore implements FeatureRequestStore {
  private readonly requests = new Map<string, FrRecord>();
  private readonly log = new Map<string, FrEvent[]>();
  private readonly payments = new Map<string, FrPayment>();
  private readonly webhookEvents = new Set<string>();
  /** Votes and reports keyed "requestId|accountId". */
  private readonly votes = new Map<string, FrVote>();
  private readonly previewReactions = new Map<string, boolean>();
  private readonly pledges = new Map<string, FrPledge>();
  private readonly reports = new Map<string, { requestId: string; accountId: string; reason: FrReportReason; at: number }>();
  private readonly settings = new Map<string, unknown>();
  private readonly inboxRows: FrInboxRecord[] = [];
  private inboxId = 0;
  private number = 0;

  async create(input: { accountId: string; title: string; body: string; location: string; now: number }): Promise<FrRecord> {
    const r: FrRecord = {
      id: randomUUID(), number: ++this.number, accountId: input.accountId, title: input.title, body: input.body, location: input.location,
      status: 'submitted', createdAt: input.now, updatedAt: input.now, triage: null, spec: null, tier: null, priceCents: null, free: false,
      rejectReason: null, approvedBy: null, approvedAt: null, buildRun: null, buildStartedAt: null, buildCostCents: null, prNumber: null, shippedAt: null,
      publicTitle: null, publicSummary: null, votingOpenedAt: null, votingClosesAt: null, voteCount: 0,
      funding: null, thresholdMetAt: null, vetoUntil: null, auto: false, specCheck: null, previewUrl: null, previewAt: null,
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
    return [...this.requests.values()].filter((r) => r.accountId === accountId && !FR_NOT_OPEN.has(r.status)).length;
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

  async castVote(input: FrVoteInput): Promise<boolean> {
    const key = `${input.requestId}|${input.accountId}`;
    const r = this.requests.get(input.requestId);
    if (!r || this.votes.has(key)) return false;
    this.votes.set(key, { requestId: input.requestId, accountId: input.accountId, createdAt: input.now, ipHash: input.ipHash, installId: input.installId, voidedAt: null, voidedBy: null });
    r.voteCount = this.liveVotes(r.id);
    return true;
  }

  async removeVote(requestId: string, accountId: string): Promise<boolean> {
    const key = `${requestId}|${accountId}`;
    const v = this.votes.get(key);
    if (!v || v.voidedAt !== null) return false;
    this.votes.delete(key);
    const r = this.requests.get(requestId);
    if (r) r.voteCount = this.liveVotes(requestId);
    return true;
  }

  private liveVotes(requestId: string): number {
    let n = 0;
    for (const v of this.votes.values()) if (v.requestId === requestId && v.voidedAt === null) n++;
    return n;
  }

  async votesFor(requestId: string): Promise<FrVote[]> {
    return [...this.votes.values()].filter((v) => v.requestId === requestId).sort((a, b) => a.createdAt - b.createdAt).map((v) => ({ ...v }));
  }

  async votedBy(accountId: string): Promise<string[]> {
    return [...this.votes.values()].filter((v) => v.accountId === accountId && v.voidedAt === null).map((v) => v.requestId);
  }

  async openVotes(accountId: string): Promise<number> {
    let n = 0;
    for (const v of this.votes.values()) {
      const r = this.requests.get(v.requestId);
      if (v.accountId === accountId && v.voidedAt === null && r && !FR_CLOSED.has(r.status)) n++;
    }
    return n;
  }

  async report(requestId: string, accountId: string, reason: FrReportReason, now: number): Promise<boolean> {
    const key = `${requestId}|${accountId}`;
    if (!this.requests.has(requestId) || this.reports.has(key)) return false;
    this.reports.set(key, { requestId, accountId, reason, at: now });
    return true;
  }

  async reportCount(requestId: string): Promise<number> {
    let n = 0;
    for (const r of this.reports.values()) if (r.requestId === requestId) n++;
    return n;
  }

  async reportedBy(accountId: string): Promise<string[]> {
    return [...this.reports.values()].filter((r) => r.accountId === accountId).map((r) => r.requestId);
  }

  async reportsFor(requestId: string): Promise<FrReport[]> {
    return [...this.reports.values()].filter((r) => r.requestId === requestId).sort((a, b) => a.at - b.at).map((r) => ({ ...r }));
  }

  async voidVotes(requestId: string, accountIds: string[], by: string, now: number): Promise<number> {
    let n = 0;
    for (const id of new Set(accountIds)) {
      const v = this.votes.get(`${requestId}|${id}`);
      if (v && v.voidedAt === null) { v.voidedAt = now; v.voidedBy = by; n++; }
    }
    const r = this.requests.get(requestId);
    if (r && n) r.voteCount = this.liveVotes(requestId);
    return n;
  }

  async createPledge(input: Pick<FrPledge, 'requestId' | 'accountId' | 'provider' | 'amountCents' | 'currency' | 'termsVersion'> & { now: number }): Promise<FrPledge> {
    if (!this.requests.has(input.requestId)) throw new Error('no such request');
    const p: FrPledge = {
      id: randomUUID(), requestId: input.requestId, accountId: input.accountId, provider: input.provider, amountCents: input.amountCents, currency: input.currency,
      status: 'setup', termsVersion: input.termsVersion, sessionId: null, customerId: null, paymentMethod: null, paymentIntent: null, failReason: null, retryUntil: null,
      createdAt: input.now, updatedAt: input.now, chargedAt: null,
    };
    this.pledges.set(p.id, p);
    return { ...p };
  }

  async pledge(id: string): Promise<FrPledge | null> {
    const p = this.pledges.get(id);
    return p ? { ...p } : null;
  }

  async pledgeBySession(sessionId: string): Promise<FrPledge | null> {
    for (const p of this.pledges.values()) if (p.sessionId === sessionId) return { ...p };
    return null;
  }

  async pledgeByIntent(paymentIntent: string): Promise<FrPledge | null> {
    for (const p of this.pledges.values()) if (p.paymentIntent === paymentIntent) return { ...p };
    return null;
  }

  async pledgesFor(requestId: string): Promise<FrPledge[]> {
    return [...this.pledges.values()].filter((p) => p.requestId === requestId).sort((a, b) => a.createdAt - b.createdAt).map((p) => ({ ...p }));
  }

  async pledgesBy(accountId: string): Promise<FrPledge[]> {
    return [...this.pledges.values()].filter((p) => p.accountId === accountId).sort((a, b) => b.createdAt - a.createdAt).map((p) => ({ ...p }));
  }

  async updatePledge(id: string, expected: PledgeStatus, patch: PledgePatch, now: number): Promise<FrPledge | null> {
    const p = this.pledges.get(id);
    if (!p || p.status !== expected) return null;
    for (const [k, v] of Object.entries(patch)) if (v !== undefined) (p as unknown as Record<string, unknown>)[k] = v;
    p.updatedAt = now;
    return { ...p };
  }

  async setReaction(requestId: string, accountId: string, up: boolean | null): Promise<void> {
    const key = `${requestId}|${accountId}`;
    if (up === null) this.previewReactions.delete(key);
    else if (this.requests.has(requestId)) this.previewReactions.set(key, up);
  }

  async reactions(requestId: string): Promise<{ up: number; down: number }> {
    const out = { up: 0, down: 0 };
    for (const [key, up] of this.previewReactions) if (key.startsWith(`${requestId}|`)) out[up ? 'up' : 'down']++;
    return out;
  }

  async reactionOf(requestId: string, accountId: string): Promise<boolean | null> {
    return this.previewReactions.get(`${requestId}|${accountId}`) ?? null;
  }

  async voidAccountVotes(accountId: string, by: string, now: number): Promise<string[]> {
    const touched: string[] = [];
    for (const v of this.votes.values()) {
      const r = this.requests.get(v.requestId);
      if (v.accountId !== accountId || v.voidedAt !== null || !r || FR_CLOSED.has(r.status)) continue;
      v.voidedAt = now;
      v.voidedBy = by;
      r.voteCount = this.liveVotes(v.requestId);
      touched.push(v.requestId);
    }
    return touched;
  }

  async addInbox(entries: Omit<FrInboxRecord, 'id' | 'readAt'>[]): Promise<void> {
    for (const e of entries) this.inboxRows.push({ ...e, id: ++this.inboxId, readAt: null });
  }

  async inbox(accountId: string, limit: number): Promise<FrInboxRecord[]> {
    return this.inboxRows.filter((e) => e.accountId === accountId).sort((a, b) => b.id - a.id).slice(0, limit).map((e) => ({ ...e }));
  }

  async unreadInbox(accountId: string): Promise<number> {
    return this.inboxRows.filter((e) => e.accountId === accountId && e.readAt === null).length;
  }

  async markInboxRead(accountId: string, upTo: number | null, now: number): Promise<void> {
    for (const e of this.inboxRows) if (e.accountId === accountId && e.readAt === null && (upTo === null || e.id <= upTo)) e.readAt = now;
  }

  async setting(key: string): Promise<unknown> {
    return this.settings.has(key) ? structuredClone(this.settings.get(key)) : null;
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    this.settings.set(key, structuredClone(value));
  }

  async releaseWebhookEvent(eventId: string): Promise<void> {
    this.webhookEvents.delete(eventId);
  }

  /** An account was deleted: its requests and payments stay (accounting, refunds) without the link to it. */
  forgetAccount(accountId: string): void {
    for (const r of this.requests.values()) if (r.accountId === accountId) r.accountId = null;
    for (const p of this.payments.values()) if (p.accountId === accountId) p.accountId = null;
    // Its votes and reports go (the counts with them): nothing about the account is kept.
    for (const [key, v] of this.votes) if (v.accountId === accountId) { this.votes.delete(key); const r = this.requests.get(v.requestId); if (r) r.voteCount = this.liveVotes(r.id); }
    for (const [key, r] of this.reports) if (r.accountId === accountId) this.reports.delete(key);
    for (const key of [...this.previewReactions.keys()]) if (key.endsWith(`|${accountId}`)) this.previewReactions.delete(key);
    // Its pledges lose the link; any not yet charged are released, never charged.
    for (const p of this.pledges.values()) if (p.accountId === accountId) { p.accountId = null; if (p.status === 'setup' || p.status === 'active' || p.status === 'failed') p.status = 'released'; }
    for (let i = this.inboxRows.length - 1; i >= 0; i--) if (this.inboxRows[i]!.accountId === accountId) this.inboxRows.splice(i, 1);
  }
}
