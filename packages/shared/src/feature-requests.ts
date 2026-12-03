/**
 * Player feature requests (docs/FEATURE-REQUESTS.md, O5): the states, tiers and limits both sides agree on, and the
 * JSON shapes of the HTTP API. The server is the judge; the client uses these to label and to count characters.
 */
import type { Role } from './accounts';

export const FR_STATUSES = [
  'submitted',
  'triaging',
  'review',
  'rejected',
  'awaiting_payment',
  'cancelled',
  'expired',
  'queued',
  'building',
  'built',
  'shipped',
  'failed',
] as const;
export type FrStatus = (typeof FR_STATUSES)[number];
export const isFrStatus = (value: unknown): value is FrStatus => typeof value === 'string' && (FR_STATUSES as readonly string[]).includes(value);

/** States a request never leaves. */
export const FR_TERMINAL: ReadonlySet<FrStatus> = new Set<FrStatus>(['rejected', 'cancelled', 'expired', 'shipped']);
/** `failed` can be retried by the owner, so it isn't terminal, but it no longer counts as one of the player's open requests. */
export const FR_CLOSED: ReadonlySet<FrStatus> = new Set<FrStatus>([...FR_TERMINAL, 'failed']);

export const FR_TIERS = ['small', 'medium', 'large'] as const;
export type FrTier = (typeof FR_TIERS)[number];
export const isFrTier = (value: unknown): value is FrTier => typeof value === 'string' && (FR_TIERS as readonly string[]).includes(value);

/** Longest title, description and "where in the game", in characters. */
export const FR_TITLE_MAX = 80;
export const FR_BODY_MAX = 2000;
export const FR_LOCATION_MAX = 200;
export const FR_TITLE_MIN = 4;
export const FR_BODY_MIN = 20;
/** Longest approved spec (it goes to the build workflow as an input). */
export const FR_SPEC_MAX = 6000;
/** Longest reject reason shown to the player. */
export const FR_REASON_MAX = 500;

/** The version of the terms of sale a buyer accepts; bump it when terms.html's sale section changes. */
export const FR_TERMS_VERSION = '2026-12-03';

/** What the player sees for each state. */
export const FR_STATUS_LABEL: Readonly<Record<FrStatus, string>> = {
  submitted: 'Submitted',
  triaging: 'Being read',
  review: 'Waiting for review',
  rejected: 'Not accepted',
  awaiting_payment: 'Approved: ready to pay',
  cancelled: 'Cancelled',
  expired: 'Expired (not paid in time)',
  queued: 'Queued to build',
  building: 'Building',
  built: 'Built: in final review',
  shipped: 'Shipped',
  failed: 'Couldn’t be built',
};

/** A request as its player sees it (GET /api/fr). Never carries other players' details. */
export interface FrPlayerView {
  id: string;
  number: number;
  title: string;
  body: string;
  location: string;
  status: FrStatus;
  /** The approved summary once approved (the owner's spec can be long; this is its first paragraph). */
  summary: string | null;
  tier: FrTier | null;
  priceCents: number | null;
  free: boolean;
  rejectReason: string | null;
  /** Whether a paid request has been refunded. */
  refunded: boolean;
  /** Paid and confirmed by the payment provider. */
  paid: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface FrTierPrice {
  tier: FrTier;
  priceCents: number;
}

/** GET /api/fr: the player's requests and what they'd pay. */
export interface FrPlayerList {
  requests: FrPlayerView[];
  /** Free requests left this month, or null for unlimited (owner). 0 when the role has none. */
  freeLeft: number | null;
  freePerMonth: number | null;
  /** Whether paid requests can be paid for now (a payment provider is set up). */
  paid: boolean;
  prices: FrTierPrice[];
  /** Why the player can't submit right now (daily or open-request limit), or null. */
  blocked: string | null;
}

export type FrTriageVerdict = 'ok' | 'policy' | 'pay_to_win' | 'targets_players' | 'out_of_scope' | 'unclear';
export const FR_TRIAGE_VERDICTS: readonly FrTriageVerdict[] = ['ok', 'policy', 'pay_to_win', 'targets_players', 'out_of_scope', 'unclear'];

/** What triage made of a request: advice for the owner, never acted on by itself. */
export interface FrTriage {
  verdict: FrTriageVerdict;
  reasons: string[];
  title: string;
  spec: string;
  tier: FrTier;
  riskNotes: string[];
  /** Which model (or 'fake'), and what the call cost in cents (rounded up). */
  model: string;
  costCents: number;
}

export interface FrEvent {
  at: number;
  actor: string;
  from: FrStatus | null;
  to: FrStatus;
  note: string;
}

/** A request as the owner and admins see it (GET /api/fr/admin). */
export interface FrAdminView extends FrPlayerView {
  account: { id: string | null; username: string | null; role: Role | null; createdAt: number | null; requests: number; rejected: number };
  triage: FrTriage | null;
  spec: string | null;
  buildRun: string | null;
  buildUrl: string | null;
  prNumber: number | null;
  prUrl: string | null;
  buildCostCents: number | null;
  events: FrEvent[];
  payment: { status: string; amountCents: number; sessionId: string | null } | null;
}

export interface FrAdminList {
  requests: FrAdminView[];
  /** Build spend this calendar month and the budget, in cents. */
  monthSpendCents: number;
  monthBudgetCents: number;
  /** Which outside services are on. */
  services: { triage: string; payments: string; builds: string };
  /** Whether the viewer can approve, refund and change roles (the owner). */
  owner: boolean;
}

/** The first paragraph of a spec, for the player's view. */
export function frSummary(spec: string | null): string | null {
  if (!spec) return null;
  const first = spec.trim().split(/\n\s*\n/)[0] ?? '';
  return first.length > 400 ? `${first.slice(0, 397)}…` : first;
}

/** Dollars from cents for labels: "$15", "$7.50". */
export function frPrice(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}
