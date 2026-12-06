import type postgres from 'postgres';
import { isFrStatus, isFrTier, type FrEvent, type FrStatus, type FrTriage } from '@game/shared';
import type { FeatureRequestStore, FrEventInput, FrFilter, FrPatch, FrPayment, FrRecord, PaymentPatch, PaymentStatus } from './store';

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
      select count(*)::int as n from feature_requests where account_id = ${accountId} and status not in ('rejected', 'cancelled', 'expired', 'shipped', 'failed')`;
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

  async releaseWebhookEvent(eventId: string): Promise<void> {
    await this.sql`delete from payment_webhook_events where event_id = ${eventId}`;
  }
}
