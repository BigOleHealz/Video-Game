/**
 * Player feature requests (docs/FEATURE-REQUESTS.md, O5): the states, tiers and limits both sides agree on, and the
 * JSON shapes of the HTTP API. The server is the judge; the client uses these to label and to count characters.
 */
import type { Role } from './accounts';

export const FR_STATUSES = [
  'submitted',
  'triaging',
  'review',
  'voting',
  'pending_veto',
  'closed',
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
export const FR_TERMINAL: ReadonlySet<FrStatus> = new Set<FrStatus>(['rejected', 'cancelled', 'expired', 'shipped', 'closed']);
/** `failed` can be retried by the owner, so it isn't terminal, but it no longer counts as one of the player's open requests. */
export const FR_CLOSED: ReadonlySet<FrStatus> = new Set<FrStatus>([...FR_TERMINAL, 'failed']);
/**
 * States that don't count against the player's open-request limit: closed ones, and `voting` (a good idea may wait on
 * the board without blocking the player's next request; docs/FEATURE-REQUESTS.md, "The board and its states").
 */
export const FR_NOT_OPEN: ReadonlySet<FrStatus> = new Set<FrStatus>([...FR_CLOSED, 'voting']);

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
  voting: 'On the board',
  pending_veto: 'Won the vote: starting soon',
  closed: 'Closed (not enough votes)',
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
  /** Votes on the board (0 when it never went there). */
  votes: number;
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
  /**
   * What the public board shows instead of the player's words (docs/FEATURE-REQUESTS.md, Part 2): plain language, no
   * player names. Empty in triage results made before the board existed.
   */
  publicTitle: string;
  publicSummary: string;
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
  /** The board's text (null until triage writes it or the owner opens it for voting), votes and reports. */
  publicTitle: string | null;
  publicSummary: string | null;
  votes: number;
  reports: number;
  votingClosesAt: number | null;
  funding: FrFunding | null;
  /** Built from the triage spec without the owner approving it (FR7). */
  auto: boolean;
  vetoUntil: number | null;
  thresholdMetAt: number | null;
  specCheck: FrSpecCheck | null;
  /** Vote clusters and the velocity hold (FR11); null when it has no votes. */
  suspicion: FrSuspicion | null;
  /** On the shared preview now (FR9). */
  preview: FrPreview | null;
  /** Pledges (FR10), with how many were charged and declined once it shipped. */
  pledges: (FrPledgeSummary & { chargedCents: number; failedCents: number }) | null;
}

/** The independent spec check's verdict on an automatic build's spec (FR7). It never sees the player's words. */
export interface FrSpecCheck {
  verdict: 'pass' | 'fail';
  reasons: string[];
  model: string;
  costCents: number;
}

/** The automatic queue as the owner sees it (FR7). */
export interface FrAutoStatus {
  /** FR_AUTO_BUILD on the server. */
  enabled: boolean;
  /** The owner's pause toggle (stored, works without a redeploy). */
  paused: boolean;
  threshold: number;
  activeVoters: number;
  communityBudgetCents: number;
  communitySpentCents: number;
  autoBuildsThisWeek: number;
  autoBuildsPerWeek: number;
  vetoHours: number;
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
  /** Whether the public board is on. */
  board: boolean;
  auto: FrAutoStatus | null;
}

/** Longest public title and summary on the board. */
export const FR_PUBLIC_TITLE_MAX = 80;
export const FR_PUBLIC_SUMMARY_MAX = 600;
export const FR_BOARD_SORTS = ['top', 'new', 'building', 'shipped'] as const;
export type FrBoardSort = (typeof FR_BOARD_SORTS)[number];
export const isFrBoardSort = (value: unknown): value is FrBoardSort => typeof value === 'string' && (FR_BOARD_SORTS as readonly string[]).includes(value);
export const FR_REPORT_REASONS = ['offensive', 'targets_player', 'pay_to_win', 'spam', 'other'] as const;
export type FrReportReason = (typeof FR_REPORT_REASONS)[number];
export const isFrReportReason = (value: unknown): value is FrReportReason => typeof value === 'string' && (FR_REPORT_REASONS as readonly string[]).includes(value);
export const FR_REPORT_LABEL: Readonly<Record<FrReportReason, string>> = {
  offensive: 'Offensive or against the rules',
  targets_player: 'Aimed at a player',
  pay_to_win: 'Pay-to-win or an unfair advantage',
  spam: 'Spam or a duplicate',
  other: 'Something else',
};

/** One request on the public board (GET /api/fr/board). Never the player's words or name: the triage-written public text. */
export interface FrBoardItem {
  id: string;
  number: number;
  title: string;
  summary: string;
  tier: FrTier | null;
  status: FrStatus;
  votes: number;
  /** Whether the viewer has voted for it / wrote it / reported it. */
  voted: boolean;
  mine: boolean;
  reported: boolean;
  /** When it went on the board and when voting closes (ms since the epoch). */
  openedAt: number | null;
  closesAt: number | null;
  /** How it's paid for once it wins (FR7): a sponsor paid, the community budget, or null (not yet). */
  funding: FrFunding | null;
  /** While it waits out the owner's veto window: when the build may start. */
  vetoUntil: number | null;
  /** What a single sponsor would pay to fund it now, or null when sponsoring isn't open. */
  sponsorCents: number | null;
  /** The playable preview while this request's build is on it (FR9), with players' thumbs; null otherwise. */
  preview: FrPreview | null;
  /** Pledges toward its price (FR10); null when pledges are off or it has no price yet. */
  pledges: FrPledgeSummary | null;
}

/** Pledges on one request (FR10): saved cards, charged only if it ships. */
export interface FrPledgeSummary {
  goalCents: number;
  pledgedCents: number;
  backers: number;
  /** Whether a new pledge can be made now (on the board, not yet funded otherwise, under the goal). */
  open: boolean;
  /** The smallest pledge, and the most a new one may be (what's left of the goal). */
  minCents: number;
  maxCents: number;
  /** The viewer's own live pledge. */
  mine: { id: string; amountCents: number; status: 'setup' | 'active' | 'charging' | 'charged' | 'failed'; retryUntil: number | null } | null;
}

/** A request's build on the shared preview service (FR9). Thumbs are advice for the owner, not a gate. */
export interface FrPreview {
  url: string;
  at: number;
  up: number;
  down: number;
  /** The viewer's thumb: up, down, or none. */
  mine: boolean | null;
}

/** Who pays for a request's build (docs/FEATURE-REQUESTS.md, Part 2 "Who pays"). */
export type FrFunding = 'sponsor' | 'community' | 'pledge' | 'free';

/** GET /api/fr/board. */
export interface FrBoard {
  sort: FrBoardSort;
  items: FrBoardItem[];
  /** Whether the viewer may vote, and why not (shown on the board). Guests: 'Sign in to vote'. */
  canVote: boolean;
  whyNot: string | null;
  /** Open votes the viewer has left, and the most they can hold. */
  votesLeft: number;
  votesPerAccount: number;
  signedIn: boolean;
  /** Votes a request needs to build automatically, or null when automatic builds are off (votes only rank). */
  threshold: number | null;
}

/** One voter on a request (owner page). */
export interface FrVoter {
  accountId: string;
  username: string | null;
  createdAt: number | null;
  secondsPlayed: number;
  votedAt: number;
  voided: boolean;
  /** Short labels of the hashed-IP and install-id clusters this vote belongs to (FR11), null when it's in none. */
  ipCluster: string | null;
  installCluster: string | null;
}

/** Accounts that voted from one hashed IP or one install (FR11), for the owner's one-click void. */
export interface FrVoteCluster {
  kind: 'ip' | 'install';
  /** A short label (a hash prefix), never the IP or the install id itself. */
  key: string;
  accounts: number;
}

/** What the owner page shows about a request's votes (FR11). */
export interface FrSuspicion {
  live: number;
  /** Live votes from accounts younger than freshAccountDays when they voted. */
  fresh: number;
  /** The most live votes inside one burst window. */
  burst: number;
  /** Why an automatic build would be held, or null. */
  hold: string | null;
  clusters: FrVoteCluster[];
}

/** What an inbox message is about (FR8). */
export const FR_INBOX_KINDS = ['on_board', 'threshold_met', 'vetoed', 'building', 'ready', 'shipped', 'failed', 'closed', 'rejected', 'pledge_charged', 'pledge_failed', 'pledge_released'] as const;
export type FrInboxKind = (typeof FR_INBOX_KINDS)[number];

/** One inbox message (GET /api/fr/inbox): written by the server from the request's state, never from player text. */
export interface FrInboxItem {
  id: number;
  requestId: string;
  number: number;
  kind: FrInboxKind;
  text: string;
  at: number;
  read: boolean;
  /** The player sent this request (open it in their own requests, not on the board). */
  mine: boolean;
}

export interface FrInbox {
  items: FrInboxItem[];
  unread: number;
}

/** What an inbox message is about (FR8). */
export const FR_INBOX_KINDS = ['on_board', 'threshold_met', 'vetoed', 'building', 'ready', 'shipped', 'failed', 'closed', 'rejected'] as const;
export type FrInboxKind = (typeof FR_INBOX_KINDS)[number];

/** One inbox message (GET /api/fr/inbox): written by the server from the request's state, never from player text. */
export interface FrInboxItem {
  id: number;
  requestId: string;
  number: number;
  kind: FrInboxKind;
  text: string;
  at: number;
  read: boolean;
  /** The player sent this request (open it in their own requests, not on the board). */
  mine: boolean;
}

export interface FrInbox {
  items: FrInboxItem[];
  unread: number;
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
