import type postgres from 'postgres';
import { FR_CLOSED, FR_NOT_OPEN, isFrStatus, isFrTier, type FrEvent, type FrFunding, type FrInboxKind, type FrReportReason, type FrSpecCheck, type FrStatus, type FrTriage } from '@game/shared';
import type { FeatureRequestStore, FrEventInput, FrInboxRecord, FrFilter, FrPatch, FrPayment, FrPledge, FrRecord, FrReport, FrVote, PledgePatch, PledgeStatus, FrVoteInput, PaymentPatch, PaymentStatus } from './store';

/** Migration 3 (appended to MIGRATIONS in accounts/postgres-store.ts): feature requests, their log, payments, webhook ids. */
export const FEATURE_REQUESTS_MIGRATION = `
  create table feature_requests (
    id uuid primary key default gen_random_uuid(),
    number serial unique,
    account_id uuid references accounts (id) on delete set null,
    title text not null,
    body text not null,
    location text not null default '',
    status text not null,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    triage jsonb,
    spec text,
    tier text,
    price_cents integer,
    free boolean not null default false,
    reject_reason text,
    approved_by text,
    approved_at timestamptz,
    build_run text,
    build_started_at timestamptz,
    build_cost_cents integer,
    pr_number integer,
    shipped_at timestamptz
  );
  create index feature_requests_account on feature_requests (account_id, created_at desc);
  create index feature_requests_status on feature_requests (status, created_at desc);
  create table feature_request_events (
    id bigserial primary key,
    request_id uuid not null references feature_requests (id) on delete cascade,
    at timestamptz not null,
    actor text not null,
    from_status text,
    to_status text not null,
    note text not null default ''
  );
  create index feature_request_events_request on feature_request_events (request_id, id);
  create table feature_payments (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references feature_requests (id),
    account_id uuid references accounts (id) on delete set null,
    provider text not null,
    session_id text unique,
    payment_intent text,
    amount_cents integer not null check (amount_cents > 0),
    currency text not null,
    status text not null,
    terms_version text not null,
    created_at timestamptz not null,
    paid_at timestamptz,
    refunded_at timestamptz,
    refund_id text
  );
  create index feature_payments_request on feature_payments (request_id);
  create index feature_payments_account on feature_payments (account_id, paid_at);
  create table payment_webhook_events (
    event_id text primary key,
    received_at timestamptz not null
  );
  alter table feature_requests enable row level security;
  alter table feature_request_events enable row level security;
  alter table feature_payments enable row level security;
  alter table payment_webhook_events enable row level security;`;

/** Part 2, FR6: the board's columns on requests, votes and reports. Appended to MIGRATIONS after migration 4. */
export const FEATURE_BOARD_MIGRATION = `
  alter table feature_requests
    add column public_title text,
    add column public_summary text,
    add column voting_opened_at timestamptz,
    add column voting_closes_at timestamptz,
    add column vote_count integer not null default 0;
  create table feature_votes (
    request_id uuid not null references feature_requests (id) on delete cascade,
    account_id uuid not null references accounts (id) on delete cascade,
    created_at timestamptz not null,
    ip_hash text,
    install_id text,
    voided_at timestamptz,
    voided_by text,
    primary key (request_id, account_id)
  );
  create index feature_votes_account on feature_votes (account_id);
  create table feature_reports (
    request_id uuid not null references feature_requests (id) on delete cascade,
    account_id uuid not null references accounts (id) on delete cascade,
    reason text not null,
    created_at timestamptz not null,
    primary key (request_id, account_id)
  );
  create index feature_reports_account on feature_reports (account_id);
  alter table feature_votes enable row level security;
  alter table feature_reports enable row level security;`;

/** Part 2, FR7: funding, the veto window, automatic builds and the owner's toggles. Appended after the board's migration. */
export const FEATURE_AUTO_MIGRATION = `
  alter table feature_requests
    add column funding text,
    add column threshold_met_at timestamptz,
    add column veto_until timestamptz,
    add column auto boolean not null default false,
    add column spec_check jsonb;
  create table fr_settings (
    key text primary key,
    value jsonb not null
  );
  alter table fr_settings enable row level security;`;

/** Part 2, FR8: the in-game inbox. Appended after the automatic queue's migration. */
export const FEATURE_INBOX_MIGRATION = `
  create table feature_inbox (
    id bigserial primary key,
    account_id uuid not null references accounts (id) on delete cascade,
    request_id uuid not null references feature_requests (id) on delete cascade,
    kind text not null,
    at timestamptz not null,
    read_at timestamptz
  );
  create index feature_inbox_account on feature_inbox (account_id, id desc);
  alter table feature_inbox enable row level security;`;

/** Part 2, FR9: the shared preview and players' thumbs on it. Appended after the inbox's migration. */
export const FEATURE_PREVIEW_MIGRATION = `
  alter table feature_requests
    add column preview_url text,
    add column preview_at timestamptz;
  create table feature_preview_reactions (
    request_id uuid not null references feature_requests (id) on delete cascade,
    account_id uuid not null references accounts (id) on delete cascade,
    up boolean not null,
    created_at timestamptz not null,
    primary key (request_id, account_id)
  );
  alter table feature_preview_reactions enable row level security;`;

/** Part 2, FR10: pledges. Appended after the preview's migration. */
export const FEATURE_PLEDGES_MIGRATION = `
  create table feature_pledges (
    id uuid primary key default gen_random_uuid(),
    request_id uuid not null references feature_requests (id) on delete cascade,
    account_id uuid references accounts (id) on delete set null,
    provider text not null,
    amount_cents integer not null check (amount_cents > 0),
    currency text not null,
    status text not null,
    terms_version text not null,
    session_id text unique,
    customer_id text,
    payment_method text,
    payment_intent text unique,
    fail_reason text,
    retry_until timestamptz,
    created_at timestamptz not null,
    updated_at timestamptz not null,
    charged_at timestamptz
  );
  create index feature_pledges_request on feature_pledges (request_id);
  create index feature_pledges_account on feature_pledges (account_id);
  alter table feature_pledges enable row level security;`;

interface PledgeRow {
  id: string;
  request_id: string;
  account_id: string | null;
  provider: string;
  amount_cents: number;
  currency: string;
  status: string;
  terms_version: string;
  session_id: string | null;
  customer_id: string | null;
  payment_method: string | null;
  payment_intent: string | null;
  fail_reason: string | null;
  retry_until: Date | null;
  created_at: Date;
  updated_at: Date;
  charged_at: Date | null;
}

interface RequestRow {
  id: string;
  number: number;
  account_id: string | null;
  title: string;
  body: string;
  location: string;
  status: string;
  created_at: Date;
  updated_at: Date;
  triage: FrTriage | null;
  spec: string | null;
  tier: string | null;
  price_cents: number | null;
  free: boolean;
  reject_reason: string | null;
  approved_by: string | null;
  approved_at: Date | null;
  build_run: string | null;
  build_started_at: Date | null;
  build_cost_cents: number | null;
  pr_number: number | null;
  shipped_at: Date | null;
  public_title: string | null;
  public_summary: string | null;
  voting_opened_at: Date | null;
  voting_closes_at: Date | null;
  vote_count: number;
  funding: string | null;
  threshold_met_at: Date | null;
  veto_until: Date | null;
  auto: boolean;
  spec_check: FrSpecCheck | null;
  preview_url: string | null;
  preview_at: Date | null;
}

interface PaymentRow {
  id: string;
  request_id: string;
  account_id: string | null;
  provider: string;
  session_id: string | null;
  payment_intent: string | null;
  amount_cents: number;
  currency: string;
  status: string;
  terms_version: string;
  created_at: Date;
  paid_at: Date | null;
  refunded_at: Date | null;
  refund_id: string | null;
}

const ms = (d: Date | null): number | null => (d ? d.getTime() : null);
const date = (n: number | null | undefined): Date | null => (n === null || n === undefined ? null : new Date(n));
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const toRecord = (r: RequestRow): FrRecord => ({
  id: r.id, number: r.number, accountId: r.account_id, title: r.title, body: r.body, location: r.location,
  status: isFrStatus(r.status) ? r.status : 'review', createdAt: r.created_at.getTime(), updatedAt: r.updated_at.getTime(),
  triage: r.triage, spec: r.spec, tier: isFrTier(r.tier) ? r.tier : null, priceCents: r.price_cents, free: r.free,
  rejectReason: r.reject_reason, approvedBy: r.approved_by, approvedAt: ms(r.approved_at), buildRun: r.build_run,
  buildStartedAt: ms(r.build_started_at), buildCostCents: r.build_cost_cents, prNumber: r.pr_number, shippedAt: ms(r.shipped_at),
  publicTitle: r.public_title, publicSummary: r.public_summary, votingOpenedAt: ms(r.voting_opened_at), votingClosesAt: ms(r.voting_closes_at), voteCount: r.vote_count,
  funding: (r.funding as FrFunding | null) ?? null, thresholdMetAt: ms(r.threshold_met_at), vetoUntil: ms(r.veto_until), auto: r.auto, specCheck: r.spec_check,
  previewUrl: r.preview_url, previewAt: ms(r.preview_at),
});

const toPledge = (p: PledgeRow): FrPledge => ({
  id: p.id, requestId: p.request_id, accountId: p.account_id, provider: p.provider, amountCents: p.amount_cents, currency: p.currency,
  status: p.status as PledgeStatus, termsVersion: p.terms_version, sessionId: p.session_id, customerId: p.customer_id, paymentMethod: p.payment_method,
  paymentIntent: p.payment_intent, failReason: p.fail_reason, retryUntil: ms(p.retry_until), createdAt: p.created_at.getTime(), updatedAt: p.updated_at.getTime(), chargedAt: ms(p.charged_at),
});

const toPayment = (p: PaymentRow): FrPayment => ({
  id: p.id, requestId: p.request_id, accountId: p.account_id, provider: p.provider, sessionId: p.session_id, paymentIntent: p.payment_intent,
  amountCents: p.amount_cents, currency: p.currency, status: p.status as PaymentStatus, termsVersion: p.terms_version,
  createdAt: p.created_at.getTime(), paidAt: ms(p.paid_at), refundedAt: ms(p.refunded_at), refundId: p.refund_id,
});

/** Column values for a request patch (only the fields present). */
function requestColumns(patch: FrPatch): Record<string, unknown> {
  const map: Record<keyof FrPatch, [string, (v: never) => unknown]> = {
    status: ['status', (v) => v],
    triage: ['triage', (v) => v],
    spec: ['spec', (v) => v],
    tier: ['tier', (v) => v],
    priceCents: ['price_cents', (v) => v],
    free: ['free', (v) => v],
    rejectReason: ['reject_reason', (v) => v],
    approvedBy: ['approved_by', (v) => v],
    approvedAt: ['approved_at', (v: number | null) => date(v)],
    buildRun: ['build_run', (v) => v],
    buildStartedAt: ['build_started_at', (v: number | null) => date(v)],
    buildCostCents: ['build_cost_cents', (v) => v],
    prNumber: ['pr_number', (v) => v],
    shippedAt: ['shipped_at', (v: number | null) => date(v)],
    publicTitle: ['public_title', (v) => v],
    publicSummary: ['public_summary', (v) => v],
    votingOpenedAt: ['voting_opened_at', (v: number | null) => date(v)],
    votingClosesAt: ['voting_closes_at', (v: number | null) => date(v)],
    funding: ['funding', (v) => v],
    thresholdMetAt: ['threshold_met_at', (v: number | null) => date(v)],
    vetoUntil: ['veto_until', (v: number | null) => date(v)],
    auto: ['auto', (v) => v],
    specCheck: ['spec_check', (v) => v],
    previewUrl: ['preview_url', (v) => v],
    previewAt: ['preview_at', (v: number | null) => date(v)],
  };
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(patch)) {
    const entry = map[key as keyof FrPatch];
    if (entry && value !== undefined) out[entry[0]] = entry[1](value as never);
  }
  return out;
}

function paymentColumns(patch: PaymentPatch): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  if (patch.sessionId !== undefined) out.session_id = patch.sessionId;
  if (patch.paymentIntent !== undefined) out.payment_intent = patch.paymentIntent;
  if (patch.status !== undefined) out.status = patch.status;
  if (patch.paidAt !== undefined) out.paid_at = date(patch.paidAt);
  if (patch.refundedAt !== undefined) out.refunded_at = date(patch.refundedAt);
  if (patch.refundId !== undefined) out.refund_id = patch.refundId;
  return out;
}

/** The feature-request store over the accounts database's connection. */
export class PostgresFeatureRequestStore implements FeatureRequestStore {
  constructor(private readonly sql: postgres.Sql) {}

  async create(input: { accountId: string; title: string; body: string; location: string; now: number }): Promise<FrRecord> {
    const at = new Date(input.now);
    return this.sql.begin(async (tx) => {
      const [row] = await tx<RequestRow[]>`
        insert into feature_requests (account_id, title, body, location, status, created_at, updated_at)
        values (${input.accountId}, ${input.title}, ${input.body}, ${input.location}, 'submitted', ${at}, ${at}) returning *`;
      await tx`insert into feature_request_events (request_id, at, actor, from_status, to_status) values (${row!.id}, ${at}, ${input.accountId}, null, 'submitted')`;
      return toRecord(row!);
    }) as Promise<FrRecord>;
  }

  async get(id: string): Promise<FrRecord | null> {
    if (!UUID.test(id)) return null;
    const [row] = await this.sql<RequestRow[]>`select * from feature_requests where id = ${id}`;
    return row ? toRecord(row) : null;
  }

  async list(filter: FrFilter): Promise<FrRecord[]> {
    const limit = filter.limit ?? 200;
    const statuses = filter.statuses ? [...filter.statuses] : null;
    const rows = await this.sql<RequestRow[]>`
      select * from feature_requests
      where (${filter.accountId ?? null}::uuid is null or account_id = ${filter.accountId ?? null}::uuid)
        and (${statuses}::text[] is null or status = any(${statuses}::text[]))
      order by created_at desc, number desc limit ${limit}`;
    return rows.map(toRecord);
  }

  async update(id: string, expected: FrStatus, patch: FrPatch, event: FrEventInput | null): Promise<FrRecord | null> {
    if (!UUID.test(id)) return null;
    const columns = requestColumns(patch);
    if (event) columns.updated_at = new Date(event.at);
    return this.sql.begin(async (tx) => {
      const keys = Object.keys(columns);
      const [row] = keys.length
        ? await tx<RequestRow[]>`update feature_requests set ${tx(columns, ...keys)} where id = ${id} and status = ${expected} returning *`
        : await tx<RequestRow[]>`select * from feature_requests where id = ${id} and status = ${expected} for update`;
      if (!row) return null;
      if (event) await tx`insert into feature_request_events (request_id, at, actor, from_status, to_status, note) values (${id}, ${new Date(event.at)}, ${event.actor}, ${expected}, ${row.status}, ${event.note})`;
      return toRecord(row);
    }) as Promise<FrRecord | null>;
  }

  async events(id: string): Promise<FrEvent[]> {
    if (!UUID.test(id)) return [];
    const rows = await this.sql<{ at: Date; actor: string; from_status: string | null; to_status: string; note: string }[]>`
      select at, actor, from_status, to_status, note from feature_request_events where request_id = ${id} order by id`;
    return rows.map((r) => ({ at: r.at.getTime(), actor: r.actor, from: isFrStatus(r.from_status) ? r.from_status : null, to: isFrStatus(r.to_status) ? r.to_status : 'review', note: r.note }));
  }

  async countSubmitted(accountId: string, since: number): Promise<number> {
    const [row] = await this.sql<{ n: number }[]>`select count(*)::int as n from feature_requests where account_id = ${accountId} and created_at >= ${new Date(since)}`;
    return row?.n ?? 0;
  }

  async countFreeApproved(accountId: string, since: number): Promise<number> {
    const [row] = await this.sql<{ n: number }[]>`select count(*)::int as n from feature_requests where account_id = ${accountId} and free and approved_at >= ${new Date(since)}`;
    return row?.n ?? 0;
  }

  async countOpen(accountId: string): Promise<number> {
    const [row] = await this.sql<{ n: number }[]>`
      select count(*)::int as n from feature_requests where account_id = ${accountId} and status <> all(${[...FR_NOT_OPEN]}::text[])`;
    return row?.n ?? 0;
  }

  async history(accountId: string): Promise<{ requests: number; rejected: number }> {
    const [row] = await this.sql<{ n: number; rejected: number }[]>`
      select count(*)::int as n, count(*) filter (where status = 'rejected')::int as rejected from feature_requests where account_id = ${accountId}`;
    return { requests: row?.n ?? 0, rejected: row?.rejected ?? 0 };
  }

  async buildSpendSince(since: number): Promise<number> {
    const [row] = await this.sql<{ n: number }[]>`select coalesce(sum(build_cost_cents), 0)::int as n from feature_requests where build_started_at >= ${new Date(since)}`;
    return row?.n ?? 0;
  }

  async createPayment(input: Omit<FrPayment, 'id' | 'paymentIntent' | 'paidAt' | 'refundedAt' | 'refundId'>): Promise<FrPayment> {
    const [row] = await this.sql<PaymentRow[]>`
      insert into feature_payments (request_id, account_id, provider, session_id, amount_cents, currency, status, terms_version, created_at)
      values (${input.requestId}, ${input.accountId}, ${input.provider}, ${input.sessionId}, ${input.amountCents}, ${input.currency}, ${input.status}, ${input.termsVersion}, ${new Date(input.createdAt)})
      returning *`;
    return toPayment(row!);
  }

  async payment(id: string): Promise<FrPayment | null> {
    if (!UUID.test(id)) return null;
    const [row] = await this.sql<PaymentRow[]>`select * from feature_payments where id = ${id}`;
    return row ? toPayment(row) : null;
  }

  async paymentBySession(sessionId: string): Promise<FrPayment | null> {
    const [row] = await this.sql<PaymentRow[]>`select * from feature_payments where session_id = ${sessionId}`;
    return row ? toPayment(row) : null;
  }

  async paymentByIntent(paymentIntent: string): Promise<FrPayment | null> {
    const [row] = await this.sql<PaymentRow[]>`select * from feature_payments where payment_intent = ${paymentIntent} order by created_at desc limit 1`;
    return row ? toPayment(row) : null;
  }

  async paymentsFor(requestId: string): Promise<FrPayment[]> {
    if (!UUID.test(requestId)) return [];
    const rows = await this.sql<PaymentRow[]>`select * from feature_payments where request_id = ${requestId} order by created_at desc`;
    return rows.map(toPayment);
  }

  async updatePayment(id: string, expected: PaymentStatus, patch: PaymentPatch): Promise<FrPayment | null> {
    if (!UUID.test(id)) return null;
    const columns = paymentColumns(patch);
    const keys = Object.keys(columns);
    const [row] = keys.length
      ? await this.sql<PaymentRow[]>`update feature_payments set ${this.sql(columns, ...keys)} where id = ${id} and status = ${expected} returning *`
      : await this.sql<PaymentRow[]>`select * from feature_payments where id = ${id} and status = ${expected}`;
    return row ? toPayment(row) : null;
  }

  async spentSince(accountId: string, since: number): Promise<number> {
    const [row] = await this.sql<{ n: number }[]>`
      select coalesce(sum(amount_cents), 0)::int as n from feature_payments where account_id = ${accountId} and status in ('paid', 'disputed') and paid_at >= ${new Date(since)}`;
    return row?.n ?? 0;
  }

  async claimWebhookEvent(eventId: string, now: number): Promise<boolean> {
    const rows = await this.sql`insert into payment_webhook_events (event_id, received_at) values (${eventId}, ${new Date(now)}) on conflict do nothing returning event_id`;
    return rows.length === 1;
  }

  async castVote(input: FrVoteInput): Promise<boolean> {
    if (!UUID.test(input.requestId) || !UUID.test(input.accountId)) return false;
    return this.sql.begin(async (tx) => {
      const rows = await tx`
        insert into feature_votes (request_id, account_id, created_at, ip_hash, install_id)
        select ${input.requestId}, ${input.accountId}, ${new Date(input.now)}, ${input.ipHash}, ${input.installId}
        where exists (select 1 from feature_requests where id = ${input.requestId})
        on conflict do nothing returning request_id`;
      if (rows.length !== 1) return false;
      await this.recount(tx, input.requestId);
      return true;
    }) as Promise<boolean>;
  }

  async removeVote(requestId: string, accountId: string): Promise<boolean> {
    if (!UUID.test(requestId) || !UUID.test(accountId)) return false;
    return this.sql.begin(async (tx) => {
      const rows = await tx`delete from feature_votes where request_id = ${requestId} and account_id = ${accountId} and voided_at is null returning request_id`;
      if (rows.length !== 1) return false;
      await this.recount(tx, requestId);
      return true;
    }) as Promise<boolean>;
  }

  private async recount(tx: postgres.TransactionSql, requestId: string): Promise<void> {
    await tx`update feature_requests set vote_count = (select count(*) from feature_votes where request_id = ${requestId} and voided_at is null) where id = ${requestId}`;
  }

  async votesFor(requestId: string): Promise<FrVote[]> {
    if (!UUID.test(requestId)) return [];
    const rows = await this.sql<{ account_id: string; created_at: Date; ip_hash: string | null; install_id: string | null; voided_at: Date | null; voided_by: string | null }[]>`
      select account_id, created_at, ip_hash, install_id, voided_at, voided_by from feature_votes where request_id = ${requestId} order by created_at`;
    return rows.map((r) => ({ requestId, accountId: r.account_id, createdAt: r.created_at.getTime(), ipHash: r.ip_hash, installId: r.install_id, voidedAt: ms(r.voided_at), voidedBy: r.voided_by }));
  }

  async votedBy(accountId: string): Promise<string[]> {
    if (!UUID.test(accountId)) return [];
    return (await this.sql<{ request_id: string }[]>`select request_id from feature_votes where account_id = ${accountId} and voided_at is null`).map((r) => r.request_id);
  }

  async openVotes(accountId: string): Promise<number> {
    if (!UUID.test(accountId)) return 0;
    const [row] = await this.sql<{ n: number }[]>`
      select count(*)::int as n from feature_votes v join feature_requests f on f.id = v.request_id
      where v.account_id = ${accountId} and v.voided_at is null and f.status <> all(${[...FR_CLOSED]}::text[])`;
    return row?.n ?? 0;
  }

  async report(requestId: string, accountId: string, reason: FrReportReason, now: number): Promise<boolean> {
    if (!UUID.test(requestId) || !UUID.test(accountId)) return false;
    const rows = await this.sql`
      insert into feature_reports (request_id, account_id, reason, created_at)
      select ${requestId}, ${accountId}, ${reason}, ${new Date(now)} where exists (select 1 from feature_requests where id = ${requestId})
      on conflict do nothing returning request_id`;
    return rows.length === 1;
  }

  async reportCount(requestId: string): Promise<number> {
    if (!UUID.test(requestId)) return 0;
    const [row] = await this.sql<{ n: number }[]>`select count(*)::int as n from feature_reports where request_id = ${requestId}`;
    return row?.n ?? 0;
  }

  async reportedBy(accountId: string): Promise<string[]> {
    if (!UUID.test(accountId)) return [];
    return (await this.sql<{ request_id: string }[]>`select request_id from feature_reports where account_id = ${accountId}`).map((r) => r.request_id);
  }

  async reportsFor(requestId: string): Promise<FrReport[]> {
    if (!UUID.test(requestId)) return [];
    const rows = await this.sql<{ account_id: string; reason: FrReportReason; created_at: Date }[]>`
      select account_id, reason, created_at from feature_reports where request_id = ${requestId} order by created_at`;
    return rows.map((r) => ({ requestId, accountId: r.account_id, reason: r.reason, at: r.created_at.getTime() }));
  }

  async voidVotes(requestId: string, accountIds: string[], by: string, now: number): Promise<number> {
    const ids = [...new Set(accountIds)].filter((id) => UUID.test(id));
    if (!UUID.test(requestId) || !ids.length) return 0;
    return this.sql.begin(async (tx) => {
      const rows = await tx`update feature_votes set voided_at = ${new Date(now)}, voided_by = ${by}
        where request_id = ${requestId} and account_id = any(${ids}::uuid[]) and voided_at is null returning account_id`;
      if (rows.length) await this.recount(tx, requestId);
      return rows.length;
    }) as Promise<number>;
  }

  async createPledge(input: Pick<FrPledge, 'requestId' | 'accountId' | 'provider' | 'amountCents' | 'currency' | 'termsVersion'> & { now: number }): Promise<FrPledge> {
    const at = new Date(input.now);
    const [row] = await this.sql<PledgeRow[]>`
      insert into feature_pledges (request_id, account_id, provider, amount_cents, currency, status, terms_version, created_at, updated_at)
      values (${input.requestId}, ${input.accountId}, ${input.provider}, ${input.amountCents}, ${input.currency}, 'setup', ${input.termsVersion}, ${at}, ${at}) returning *`;
    return toPledge(row!);
  }

  async pledge(id: string): Promise<FrPledge | null> {
    if (!UUID.test(id)) return null;
    const [row] = await this.sql<PledgeRow[]>`select * from feature_pledges where id = ${id}`;
    return row ? toPledge(row) : null;
  }

  async pledgeBySession(sessionId: string): Promise<FrPledge | null> {
    const [row] = await this.sql<PledgeRow[]>`select * from feature_pledges where session_id = ${sessionId}`;
    return row ? toPledge(row) : null;
  }

  async pledgeByIntent(paymentIntent: string): Promise<FrPledge | null> {
    const [row] = await this.sql<PledgeRow[]>`select * from feature_pledges where payment_intent = ${paymentIntent}`;
    return row ? toPledge(row) : null;
  }

  async pledgesFor(requestId: string): Promise<FrPledge[]> {
    if (!UUID.test(requestId)) return [];
    return (await this.sql<PledgeRow[]>`select * from feature_pledges where request_id = ${requestId} order by created_at, id`).map(toPledge);
  }

  async pledgesBy(accountId: string): Promise<FrPledge[]> {
    if (!UUID.test(accountId)) return [];
    return (await this.sql<PledgeRow[]>`select * from feature_pledges where account_id = ${accountId} order by created_at desc, id`).map(toPledge);
  }

  async updatePledge(id: string, expected: PledgeStatus, patch: PledgePatch, now: number): Promise<FrPledge | null> {
    if (!UUID.test(id)) return null;
    const cols: Record<string, unknown> = { updated_at: new Date(now) };
    const map: Record<keyof PledgePatch, string> = { status: 'status', sessionId: 'session_id', customerId: 'customer_id', paymentMethod: 'payment_method', paymentIntent: 'payment_intent', failReason: 'fail_reason', retryUntil: 'retry_until', chargedAt: 'charged_at' };
    for (const [k, v] of Object.entries(patch)) {
      if (v === undefined) continue;
      cols[map[k as keyof PledgePatch]] = k === 'retryUntil' || k === 'chargedAt' ? date(v as number | null) : v;
    }
    const [row] = await this.sql<PledgeRow[]>`update feature_pledges set ${this.sql(cols, ...Object.keys(cols))} where id = ${id} and status = ${expected} returning *`;
    return row ? toPledge(row) : null;
  }

  async setReaction(requestId: string, accountId: string, up: boolean | null, now: number): Promise<void> {
    if (!UUID.test(requestId) || !UUID.test(accountId)) return;
    if (up === null) await this.sql`delete from feature_preview_reactions where request_id = ${requestId} and account_id = ${accountId}`;
    else await this.sql`insert into feature_preview_reactions (request_id, account_id, up, created_at)
      select ${requestId}, ${accountId}, ${up}, ${new Date(now)} where exists (select 1 from feature_requests where id = ${requestId})
      on conflict (request_id, account_id) do update set up = excluded.up, created_at = excluded.created_at`;
  }

  async reactions(requestId: string): Promise<{ up: number; down: number }> {
    if (!UUID.test(requestId)) return { up: 0, down: 0 };
    const [row] = await this.sql<{ up: number; down: number }[]>`
      select count(*) filter (where up)::int as up, count(*) filter (where not up)::int as down from feature_preview_reactions where request_id = ${requestId}`;
    return { up: row?.up ?? 0, down: row?.down ?? 0 };
  }

  async reactionOf(requestId: string, accountId: string): Promise<boolean | null> {
    if (!UUID.test(requestId) || !UUID.test(accountId)) return null;
    const [row] = await this.sql<{ up: boolean }[]>`select up from feature_preview_reactions where request_id = ${requestId} and account_id = ${accountId}`;
    return row ? row.up : null;
  }

  async voidAccountVotes(accountId: string, by: string, now: number): Promise<string[]> {
    if (!UUID.test(accountId)) return [];
    return this.sql.begin(async (tx) => {
      const rows = await tx<{ request_id: string }[]>`update feature_votes v set voided_at = ${new Date(now)}, voided_by = ${by}
        from feature_requests f
        where v.request_id = f.id and v.account_id = ${accountId} and v.voided_at is null and f.status <> all(${[...FR_CLOSED]}::text[])
        returning v.request_id`;
      for (const r of rows) await this.recount(tx, r.request_id);
      return rows.map((r) => r.request_id);
    }) as Promise<string[]>;
  }

  async setting(key: string): Promise<unknown> {
    const [row] = await this.sql<{ value: unknown }[]>`select value from fr_settings where key = ${key}`;
    return row ? row.value : null;
  }

  async setSetting(key: string, value: unknown): Promise<void> {
    await this.sql`insert into fr_settings (key, value) values (${key}, ${this.sql.json(value as postgres.JSONValue)}) on conflict (key) do update set value = excluded.value`;
  }

  async addInbox(entries: Omit<FrInboxRecord, 'id' | 'readAt'>[]): Promise<void> {
    const rows = entries.filter((e) => UUID.test(e.accountId) && UUID.test(e.requestId)).map((e) => ({ account_id: e.accountId, request_id: e.requestId, kind: e.kind, at: new Date(e.at) }));
    if (rows.length) await this.sql`insert into feature_inbox ${this.sql(rows, 'account_id', 'request_id', 'kind', 'at')}`;
  }

  async inbox(accountId: string, limit: number): Promise<FrInboxRecord[]> {
    if (!UUID.test(accountId)) return [];
    const rows = await this.sql<{ id: string; request_id: string; kind: string; at: Date; read_at: Date | null }[]>`
      select id, request_id, kind, at, read_at from feature_inbox where account_id = ${accountId} order by id desc limit ${limit}`;
    return rows.map((r) => ({ id: Number(r.id), accountId, requestId: r.request_id, kind: r.kind as FrInboxKind, at: r.at.getTime(), readAt: ms(r.read_at) }));
  }

  async unreadInbox(accountId: string): Promise<number> {
    if (!UUID.test(accountId)) return 0;
    const [row] = await this.sql<{ n: number }[]>`select count(*)::int as n from feature_inbox where account_id = ${accountId} and read_at is null`;
    return row?.n ?? 0;
  }

  async markInboxRead(accountId: string, upTo: number | null, now: number): Promise<void> {
    if (!UUID.test(accountId)) return;
    await this.sql`update feature_inbox set read_at = ${new Date(now)} where account_id = ${accountId} and read_at is null and (${upTo}::bigint is null or id <= ${upTo}::bigint)`;
  }

  async releaseWebhookEvent(eventId: string): Promise<void> {
    await this.sql`delete from payment_webhook_events where event_id = ${eventId}`;
  }
}
