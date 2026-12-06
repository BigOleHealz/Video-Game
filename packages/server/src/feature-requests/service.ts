import { createHash, randomBytes } from 'node:crypto';
import {
  FR_BODY_MAX, FR_BODY_MIN, FR_CLOSED, FR_LOCATION_MAX, FR_PUBLIC_SUMMARY_MAX, FR_PUBLIC_TITLE_MAX, FR_REASON_MAX, FR_SPEC_MAX, FR_TERMS_VERSION, FR_TIERS,
  FR_TITLE_MAX, FR_TITLE_MIN, frSummary, isFrBoardSort, isFrReportReason, isFrStatus, isFrTier, type FrAdminList, type FrAdminView, type FrBoard,
  type FrBoardItem, type FrBoardSort, type FrPlayerList, type FrPlayerView, type FrStatus, type FrTier, type FrVoter, type Role,
} from '@game/shared';
import type { Account } from '../accounts/store';
import { AccountError } from '../accounts/errors';
import type { BuildResult, BuildRunner } from './builds';
import type { PaymentEvent, Payments } from './payments';
import { nextState, type FrAction } from './state';
import type { FeatureRequestStore, FrPayment, FrRecord } from './store';
import type { Triage } from './triage';

const DAY_MS = 86_400_000;
const HOUR_MS = 3_600_000;
/** Checkouts one request may start in an hour. */
export const MAX_CHECKOUTS_PER_HOUR = 5;

/** Tunable limits and prices (docs/FEATURE-REQUESTS.md, "Caps and quotas"). Money is integer cents. */
export interface FrConfig {
  prices: Record<FrTier, number>;
  /** Build compute cap per tier, cents. */
  buildCaps: Record<FrTier, number>;
  maxTurns: Record<FrTier, number>;
  timeoutMinutes: Record<FrTier, number>;
  maxPriceCents: number;
  /** Free requests a month per role; null is unlimited. */
  freePerMonth: Record<Role, number | null>;
  submissionsPerDay: number;
  maxOpen: number;
  /** What one account may pay in 30 days. */
  spendCap30dCents: number;
  triagePerDay: number;
  monthlyBuildBudgetCents: number;
  maxConcurrentBuilds: number;
  /** How long an approved request waits for payment. */
  payWindowMs: number;
  currency: string;
  /** The public board and votes (Part 2, FR6; `FR_BOARD=1`). */
  board: boolean;
  /** Who may vote: play time (seconds) and account age (days). */
  voteMinPlaySeconds: number;
  voteMinAccountDays: number;
  /** Live votes one account may hold on requests that aren't closed. */
  votesPerAccount: number;
  /** How long a request stays on the board before it closes. */
  votingDays: number;
}

export const DEFAULT_FR_CONFIG: Readonly<FrConfig> = Object.freeze({
  prices: { small: 500, medium: 1500, large: 4000 },
  buildCaps: { small: 300, medium: 800, large: 2000 },
  maxTurns: { small: 60, medium: 150, large: 300 },
  timeoutMinutes: { small: 30, medium: 60, large: 120 },
  maxPriceCents: 20_000,
  freePerMonth: { player: 0, tester: 5, admin: 10, owner: null },
  submissionsPerDay: 3,
  maxOpen: 3,
  spendCap30dCents: 10_000,
  triagePerDay: 50,
  monthlyBuildBudgetCents: 20_000,
  maxConcurrentBuilds: 1,
  payWindowMs: 7 * DAY_MS,
  currency: 'usd',
  board: false,
  voteMinPlaySeconds: 2 * 3600,
  voteMinAccountDays: 7,
  votesPerAccount: 10,
  votingDays: 60,
});

/** How the service reaches accounts (the account service in production). */
export interface FrAccounts {
  account(id: string): Promise<Account | null>;
  /** Saved play time, for vote eligibility. Without it nobody passes a play-time rule above zero. */
  progress?(id: string): Promise<{ secondsPlayed: number }>;
}

/** Where a vote came from, for spotting clusters later (FR11). Stored hashed and as given. */
export interface VoteOrigin {
  ip: string;
  installId: unknown;
}

export interface FeatureRequestServiceOptions {
  store: FeatureRequestStore;
  accounts: FrAccounts;
  config?: Partial<FrConfig> | undefined;
  /** null: requests go to review with no draft and the owner writes the spec. */
  triage?: Triage | null;
  /** null: only free (role) requests can go ahead; paid ones wait. */
  payments?: Payments | null;
  /** null: manual builds (the owner builds from the spec and marks it built). */
  builds?: BuildRunner | null;
  now?: () => number;
  log?: (message: string) => void;
  /** Secret mixed into the IP hash at vote time (AUTH_SECRET in production); random per process when unset. */
  hashSalt?: string;
}

/** One HTTP request's context the service needs for checkout URLs. */
export interface CheckoutContext {
  /** Where to send the payer back (the client's origin, already checked). */
  returnTo: string;
  /** This server's own base URL. */
  serverBase: string;
}

const isStaff = (role: Role): boolean => role === 'owner' || role === 'admin';
/** Control characters other than tab and newline. */
const isControl = (c: string): boolean => { const n = c.charCodeAt(0); return (n < 32 && n !== 9 && n !== 10) || n === 127; };
const clean = (s: unknown, max: number): string => (typeof s === 'string' ? [...s.replace(/\r\n?/g, '\n')].filter((c) => !isControl(c)).join('').trim().slice(0, max) : '');

/** Start of the calendar month (UTC) containing `now`. */
export function monthStart(now: number): number {
  const d = new Date(now);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), 1);
}

/**
 * Player feature requests (docs/FEATURE-REQUESTS.md): submit, triage, owner review, payment, builds, refunds. Runs on
 * the HTTP side and on its own timer, never in the tick. Every state change goes through the lifecycle check
 * (state.ts) and is logged.
 */
export class FeatureRequestService {
  readonly config: FrConfig;
  private readonly store: FeatureRequestStore;
  private readonly accounts: FrAccounts;
  readonly triage: Triage | null;
  readonly payments: Payments | null;
  readonly builds: BuildRunner | null;
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private readonly pending = new Set<Promise<unknown>>();
  private timer: NodeJS.Timeout | undefined;
  private triageDay = { day: -1, count: 0 };
  private sweeping = false;
  private readonly hashSalt: string;
  private dispatching: Promise<void> | null = null;
  private dispatchAgain = false;

  constructor(options: FeatureRequestServiceOptions) {
    this.config = { ...DEFAULT_FR_CONFIG, ...options.config };
    this.store = options.store;
    this.accounts = options.accounts;
    this.triage = options.triage ?? null;
    this.payments = options.payments ?? null;
    this.builds = options.builds ?? null;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((m) => console.log(m));
    this.hashSalt = options.hashSalt ?? randomBytes(16).toString('hex');
    const fake = this.builds as { onResult?: (r: BuildResult) => void } | null;
    if (fake && 'onResult' in fake) fake.onResult = (r) => void this.track(this.applyBuildResult(r).catch((e: unknown) => this.log(`feature request build result failed: ${String(e)}`)));
  }

  /** What /api/config tells the home screen. */
  get publicConfig(): { paid: boolean; board: boolean } {
    return { paid: this.payments !== null, board: this.config.board };
  }

  /** Starts the sweep timer (expiry, dispatch, build timeouts). */
  start(intervalMs = 30_000): void {
    this.stop();
    this.timer = setInterval(() => void this.track(this.sweep()), intervalMs);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async dispose(): Promise<void> {
    this.stop();
    this.builds?.dispose();
    await this.idle();
  }

  /** Resolves once background work (triage, dispatch) has finished. For tests and shutdown. */
  async idle(): Promise<void> {
    while (this.pending.size) await Promise.allSettled([...this.pending]);
  }

  private track<T>(p: Promise<T>): Promise<T> {
    this.pending.add(p);
    void p.finally(() => this.pending.delete(p)).catch(() => {});
    return p;
  }

  // ---------- players ----------

  private freePerMonth(account: Account): number | null {
    return account.freeRequestsPerMonth ?? this.config.freePerMonth[account.role];
  }

  /** Free requests left this month (null: unlimited). */
  private async freeLeft(account: Account): Promise<number | null> {
    const quota = this.freePerMonth(account);
    if (quota === null) return null;
    return Math.max(0, quota - (await this.store.countFreeApproved(account.id, monthStart(this.now()))));
  }

  private async blocked(account: Account): Promise<string | null> {
    if (!account.username) return 'Pick a username first';
    if ((await this.store.countSubmitted(account.id, this.now() - DAY_MS)) >= this.config.submissionsPerDay) return `You can send ${this.config.submissionsPerDay} requests a day. Try again tomorrow.`;
    if ((await this.store.countOpen(account.id)) >= this.config.maxOpen) return `You have ${this.config.maxOpen} requests open. Wait for one to finish first.`;
    return null;
  }

  private async playerView(r: FrRecord, payments?: FrPayment[]): Promise<FrPlayerView> {
    const pays = payments ?? (await this.store.paymentsFor(r.id));
    const approved = !['submitted', 'triaging', 'review', 'rejected', 'voting', 'closed'].includes(r.status) || (r.status === 'rejected' && r.approvedAt !== null);
    const board = r.status === 'voting' || r.status === 'closed';
    return {
      id: r.id, number: r.number, title: r.title, body: r.body, location: r.location, status: r.status,
      summary: approved ? frSummary(r.spec) : board ? r.publicSummary : null, tier: approved || board ? r.tier : null, priceCents: approved ? r.priceCents : null, free: r.free,
      votes: r.voteCount,
      rejectReason: r.rejectReason, refunded: pays.some((p) => p.status === 'refunded'), paid: pays.some((p) => p.status === 'paid' || p.status === 'refunded' || p.status === 'disputed'),
      createdAt: r.createdAt, updatedAt: r.updatedAt,
    };
  }

  async list(account: Account): Promise<FrPlayerList> {
    const records = await this.store.list({ accountId: account.id, limit: 50 });
    return {
      requests: await Promise.all(records.map((r) => this.playerView(r))),
      freeLeft: await this.freeLeft(account),
      freePerMonth: this.freePerMonth(account),
      paid: this.payments !== null,
      prices: FR_TIERS.map((tier) => ({ tier, priceCents: this.config.prices[tier] })),
      blocked: await this.blocked(account),
    };
  }

  async submit(account: Account, input: { title?: unknown; body?: unknown; location?: unknown }): Promise<FrPlayerView> {
    const title = clean(input.title, FR_TITLE_MAX + 1).replace(/\s+/g, ' ');
    const body = clean(input.body, FR_BODY_MAX + 1);
    const location = clean(input.location, FR_LOCATION_MAX + 1).replace(/\s+/g, ' ');
    if (title.length < FR_TITLE_MIN || title.length > FR_TITLE_MAX) throw new AccountError(400, `Give it a title of ${FR_TITLE_MIN} to ${FR_TITLE_MAX} characters`);
    if (body.length < FR_BODY_MIN || body.length > FR_BODY_MAX) throw new AccountError(400, `Describe it in ${FR_BODY_MIN} to ${FR_BODY_MAX} characters`);
    if (location.length > FR_LOCATION_MAX) throw new AccountError(400, `Keep “where” under ${FR_LOCATION_MAX} characters`);
    const blocked = await this.blocked(account);
    if (blocked) throw new AccountError(429, blocked);
    const r = await this.store.create({ accountId: account.id, title, body, location, now: this.now() });
    void this.track(this.runTriage(r.id));
    return this.playerView(r, []);
  }

  /** Triage outside the request (it can take a while): draft spec and tier for the owner. Always ends in review. */
  private async runTriage(id: string): Promise<void> {
    const r = await this.store.get(id);
    if (!r || r.status !== 'submitted') return;
    const day = Math.floor(this.now() / DAY_MS);
    if (this.triageDay.day !== day) this.triageDay = { day, count: 0 };
    if (!this.triage || this.triageDay.count >= this.config.triagePerDay) {
      await this.move(r, 'triaged', 'system', this.triage ? 'Daily triage limit reached: no draft' : 'Triage is off: no draft', {});
      return;
    }
    this.triageDay.count++;
    const started = await this.move(r, 'triage_start', 'system', this.triage.name, {});
    if (!started) return;
    try {
      const triage = await this.triage.run({ title: r.title, body: r.body, location: r.location });
      const fields = { triage, spec: triage.spec, tier: triage.tier, priceCents: this.config.prices[triage.tier], publicTitle: triage.publicTitle || null, publicSummary: triage.publicSummary || null };
      const why = await this.publishBlock(started, triage);
      if (!why) await this.move(started, 'publish', 'triage', `${triage.verdict} (${triage.tier}): on the board`, { ...fields, ...this.votingWindow() });
      else await this.move(started, 'triaged', 'triage', `${triage.verdict} (${triage.tier})${this.config.board ? `: ${why}` : ''}`, fields);
    } catch (error) {
      this.log(`feature request #${r.number} triage failed: ${error instanceof Error ? error.message : String(error)}`);
      await this.move(started, 'triaged', 'triage', 'Triage failed: no draft', {});
    }
  }

  /**
   * Why a freshly triaged request doesn't go straight on the board, or null when it does (docs/FEATURE-REQUESTS.md,
   * "Getting on the board"): triage says ok with no risk notes, small or medium, public text written, and the requester
   * could vote. A requester with free (role) requests left goes to the owner instead, as before.
   */
  private async publishBlock(r: FrRecord, triage: { verdict: string; riskNotes: string[]; tier: FrTier; publicTitle?: string; publicSummary?: string }): Promise<string | null> {
    if (!this.config.board) return 'board off';
    if (triage.verdict !== 'ok') return 'triage verdict';
    if (triage.riskNotes.length) return 'risk notes';
    if (triage.tier === 'large') return 'large: owner review';
    if (!triage.publicTitle || !triage.publicSummary) return 'no public summary';
    const requester = r.accountId ? await this.accounts.account(r.accountId) : null;
    if (!requester) return 'account gone';
    if ((await this.freeLeft(requester)) !== 0) return 'free request: owner review';
    const block = await this.voteBlock(requester);
    return block ? 'requester not yet eligible to vote' : null;
  }

  private votingWindow(): { votingOpenedAt: number; votingClosesAt: number } {
    const at = this.now();
    return { votingOpenedAt: at, votingClosesAt: at + this.config.votingDays * DAY_MS };
  }

  // ---------- the board (Part 2, FR6) ----------

  /** Why this account can't vote right now, or null (docs/FEATURE-REQUESTS.md, "Voting rules"). */
  async voteBlock(account: Account): Promise<string | null> {
    if (!account.username) return 'Pick a username first';
    const ageDays = (this.now() - account.createdAt) / DAY_MS;
    if (ageDays < this.config.voteMinAccountDays) return `Votes open once your account is ${this.config.voteMinAccountDays} days old.`;
    const played = this.config.voteMinPlaySeconds > 0 ? ((await this.accounts.progress?.(account.id))?.secondsPlayed ?? 0) : 0;
    if (played < this.config.voteMinPlaySeconds) {
      const need = Math.ceil((this.config.voteMinPlaySeconds - played) / 60);
      return `Play ${need >= 60 ? `${Math.floor(need / 60)} h ${need % 60} min` : `${need} min`} more to vote.`;
    }
    if (await this.disputed(account.id)) return 'Voting is paused on this account. Contact the owner.';
    return null;
  }

  private boardOn(): void {
    if (!this.config.board) throw new AccountError(404, 'The request board is off');
  }

  private boardItem(r: FrRecord, me: { voted: Set<string>; reported: Set<string>; id: string | null }): FrBoardItem {
    return {
      id: r.id, number: r.number, title: r.publicTitle ?? '', summary: r.publicSummary ?? '', tier: r.tier, status: r.status, votes: r.voteCount,
      voted: me.voted.has(r.id), mine: me.id !== null && r.accountId === me.id, reported: me.reported.has(r.id),
      openedAt: r.votingOpenedAt, closesAt: r.status === 'voting' ? r.votingClosesAt : null,
    };
  }

  /** The public board: requests on it now, building, or shipped, by their triage-written text only. */
  async board(account: Account | null, sortParam: unknown): Promise<FrBoard> {
    this.boardOn();
    const sort: FrBoardSort = isFrBoardSort(sortParam) ? sortParam : 'top';
    const statuses: FrStatus[] = sort === 'building' ? ['queued', 'building', 'built'] : sort === 'shipped' ? ['shipped'] : ['voting'];
    const records = (await this.store.list({ statuses, limit: 300 })).filter((r) => r.publicTitle && r.publicSummary);
    const by: Record<FrBoardSort, (a: FrRecord, b: FrRecord) => number> = {
      top: (a, b) => b.voteCount - a.voteCount || (a.votingOpenedAt ?? 0) - (b.votingOpenedAt ?? 0),
      new: (a, b) => (b.votingOpenedAt ?? 0) - (a.votingOpenedAt ?? 0),
      building: (a, b) => b.updatedAt - a.updatedAt,
      shipped: (a, b) => (b.shippedAt ?? 0) - (a.shippedAt ?? 0),
    };
    records.sort(by[sort]);
    const voted = new Set(account ? await this.store.votedBy(account.id) : []);
    const reported = new Set(account ? await this.store.reportedBy(account.id) : []);
    const whyNot = account ? await this.voteBlock(account) : 'Sign in to vote';
    const open = account ? await this.store.openVotes(account.id) : 0;
    return {
      sort, items: records.slice(0, 100).map((r) => this.boardItem(r, { voted, reported, id: account?.id ?? null })),
      canVote: whyNot === null, whyNot, votesLeft: Math.max(0, this.config.votesPerAccount - open), votesPerAccount: this.config.votesPerAccount, signedIn: account !== null,
    };
  }

  private async onBoard(id: string): Promise<FrRecord> {
    const r = await this.store.get(id);
    if (!r || r.status !== 'voting') throw new AccountError(404, 'That request isn’t on the board');
    return r;
  }

  private ipHash(ip: string): string | null {
    return ip ? createHash('sha256').update(`${this.hashSalt}|${ip}`).digest('hex').slice(0, 32) : null;
  }

  async vote(account: Account, id: string, origin: VoteOrigin): Promise<{ votes: number; voted: boolean; votesLeft: number }> {
    this.boardOn();
    const r = await this.onBoard(id);
    const block = await this.voteBlock(account);
    if (block) throw new AccountError(403, block);
    if ((await this.store.votedBy(account.id)).includes(r.id)) throw new AccountError(409, 'You already voted for this');
    const open = await this.store.openVotes(account.id);
    if (open >= this.config.votesPerAccount) throw new AccountError(429, `You have ${this.config.votesPerAccount} votes out. One comes back when a request you voted for ships or closes, or take one back.`);
    const installId = typeof origin.installId === 'string' && /^[A-Za-z0-9_-]{8,64}$/.test(origin.installId) ? origin.installId : null;
    if (!(await this.store.castVote({ requestId: r.id, accountId: account.id, now: this.now(), ipHash: this.ipHash(origin.ip), installId }))) throw new AccountError(409, 'You already voted for this');
    const after = await this.store.get(r.id);
    return { votes: after?.voteCount ?? r.voteCount + 1, voted: true, votesLeft: Math.max(0, this.config.votesPerAccount - open - 1) };
  }

  async unvote(account: Account, id: string): Promise<{ votes: number; voted: boolean; votesLeft: number }> {
    this.boardOn();
    const r = await this.onBoard(id);
    if (!(await this.store.removeVote(r.id, account.id))) throw new AccountError(409, 'You haven’t voted for this');
    const after = await this.store.get(r.id);
    const open = await this.store.openVotes(account.id);
    return { votes: after?.voteCount ?? 0, voted: false, votesLeft: Math.max(0, this.config.votesPerAccount - open) };
  }

  async reportRequest(account: Account, id: string, reason: unknown): Promise<{ reported: boolean }> {
    this.boardOn();
    if (!account.username) throw new AccountError(403, 'Pick a username first');
    if (!isFrReportReason(reason)) throw new AccountError(400, 'Pick a reason');
    const r = await this.onBoard(id);
    if (await this.store.report(r.id, account.id, reason, this.now())) {
      await this.store.update(r.id, r.status, {}, { actor: account.id, note: `Reported: ${reason}`, at: this.now() });
    }
    return { reported: true };
  }

  private async mine(account: Account, id: string): Promise<FrRecord> {
    const r = await this.store.get(id);
    if (!r || r.accountId !== account.id) throw new AccountError(404, 'No such request');
    return r;
  }

  async cancel(account: Account, id: string): Promise<FrPlayerView> {
    const r = await this.mine(account, id);
    const moved = await this.move(r, 'cancel', account.id, 'Cancelled by the player', {});
    if (!moved) throw new AccountError(409, 'It can’t be cancelled now');
    return this.playerView(moved);
  }

  async checkout(account: Account, id: string, acceptTerms: unknown, context: CheckoutContext): Promise<{ url: string }> {
    const r = await this.mine(account, id);
    if (r.status !== 'awaiting_payment' || r.priceCents === null) throw new AccountError(409, 'This request isn’t waiting for payment');
    if (!this.payments) throw new AccountError(503, 'Payments aren’t open yet');
    if (acceptTerms !== true) throw new AccountError(400, 'Please accept the terms of sale first');
    const pays = await this.store.paymentsFor(r.id);
    if (pays.some((p) => p.status === 'paid')) throw new AccountError(409, 'Already paid');
    if (pays.some((p) => p.status === 'disputed') || (await this.disputed(account.id))) throw new AccountError(403, 'Payments are paused on this account. Contact the owner.');
    // Checkouts this request opened in the last hour: each makes a Stripe session, so a script can't make thousands.
    const recent = pays.filter((p) => p.createdAt > this.now() - HOUR_MS).length;
    if (recent >= MAX_CHECKOUTS_PER_HOUR) throw new AccountError(429, 'Too many checkouts started for this request. Try again in an hour.');
    // Open checkouts on the account's other requests count too: paying several at once mustn't pass the 30-day limit.
    const spent = (await this.store.spentSince(account.id, this.now() - 30 * DAY_MS)) + (await this.openCheckoutCents(account.id, r.id));
    if (spent + r.priceCents > this.config.spendCap30dCents) throw new AccountError(429, `That would pass the ${formatCents(this.config.spendCap30dCents)} limit for 30 days`);
    const payment = await this.store.createPayment({
      requestId: r.id, accountId: account.id, provider: this.payments.name, sessionId: null, amountCents: r.priceCents,
      currency: this.config.currency, status: 'open', termsVersion: FR_TERMS_VERSION, createdAt: this.now(),
    });
    const back = `${context.returnTo.replace(/\/$/, '')}/?fr=${r.id}`;
    const session = await this.payments.createCheckout({
      paymentId: payment.id, requestId: r.id, requestNumber: r.number, accountId: account.id, title: r.title, amountCents: r.priceCents,
      currency: this.config.currency, successUrl: back, cancelUrl: back, serverBase: context.serverBase,
    });
    await this.store.updatePayment(payment.id, 'open', { sessionId: session.sessionId });
    await this.store.update(r.id, 'awaiting_payment', {}, { actor: account.id, note: `Checkout started (${formatCents(r.priceCents)})`, at: this.now() });
    return { url: session.url };
  }

  /** What the account's other requests have in checkouts opened in the last hour and not yet paid (Stripe sessions live 24 h, but are paid within minutes). */
  private async openCheckoutCents(accountId: string, except: string): Promise<number> {
    let sum = 0;
    for (const other of await this.store.list({ accountId, statuses: ['awaiting_payment'] })) {
      if (other.id === except) continue;
      const open = (await this.store.paymentsFor(other.id)).find((p) => p.status === 'open' && p.createdAt > this.now() - HOUR_MS);
      if (open) sum += open.amountCents;
    }
    return sum;
  }

  private async disputed(accountId: string): Promise<boolean> {
    for (const r of await this.store.list({ accountId, limit: 200 })) if ((await this.store.paymentsFor(r.id)).some((p) => p.status === 'disputed')) return true;
    return false;
  }

  // ---------- owner and admins ----------

  private staff(account: Account): void {
    if (!isStaff(account.role)) throw new AccountError(403, 'Owner and admins only');
  }

  private owner(account: Account): void {
    if (account.role !== 'owner') throw new AccountError(403, 'Only the owner can do that');
  }

  private async adminView(r: FrRecord): Promise<FrAdminView> {
    const [pays, events, who] = await Promise.all([this.store.paymentsFor(r.id), this.store.events(r.id), r.accountId ? this.accounts.account(r.accountId) : null]);
    const history = r.accountId ? await this.store.history(r.accountId) : { requests: 0, rejected: 0 };
    const latest = pays[0] ?? null;
    return {
      ...(await this.playerView(r, pays)),
      summary: frSummary(r.spec), tier: r.tier, priceCents: r.priceCents,
      account: { id: r.accountId, username: who?.username ?? null, role: who?.role ?? null, createdAt: who?.createdAt ?? null, ...history },
      triage: r.triage, spec: r.spec, buildRun: r.buildRun, buildUrl: r.buildRun ? (this.builds?.runUrl(r.buildRun) ?? null) : null,
      prNumber: r.prNumber, prUrl: r.prNumber ? (this.builds?.prUrl(r.prNumber) ?? null) : null, buildCostCents: r.buildCostCents, events,
      payment: latest ? { status: latest.status, amountCents: latest.amountCents, sessionId: latest.sessionId } : null,
      publicTitle: r.publicTitle, publicSummary: r.publicSummary, votes: r.voteCount, reports: await this.store.reportCount(r.id), votingClosesAt: r.votingClosesAt,
    };
  }

  async adminList(account: Account, status?: string | null): Promise<FrAdminList> {
    this.staff(account);
    const statuses = status && isFrStatus(status) ? [status] : undefined;
    const records = await this.store.list({ ...(statuses ? { statuses } : {}), limit: 100 });
    return {
      requests: await Promise.all(records.map((r) => this.adminView(r))),
      monthSpendCents: await this.store.buildSpendSince(monthStart(this.now())),
      monthBudgetCents: this.config.monthlyBuildBudgetCents,
      services: { triage: this.triage?.name ?? 'off', payments: this.payments?.name ?? 'off', builds: this.builds?.name ?? 'manual' },
      owner: account.role === 'owner',
      board: this.config.board,
    };
  }

  /** The owner opens a request in review for voting, with a public title and summary they've read (or edited). */
  async openVoting(account: Account, id: string, input: { publicTitle?: unknown; publicSummary?: unknown }): Promise<FrAdminView> {
    this.owner(account);
    this.boardOn();
    const title = clean(input.publicTitle, FR_PUBLIC_TITLE_MAX + 1).replace(/\s+/g, ' ');
    const summary = clean(input.publicSummary, FR_PUBLIC_SUMMARY_MAX + 1).replace(/\s+/g, ' ');
    if (title.length < 4 || title.length > FR_PUBLIC_TITLE_MAX) throw new AccountError(400, `Public title: 4 to ${FR_PUBLIC_TITLE_MAX} characters`);
    if (summary.length < 20 || summary.length > FR_PUBLIC_SUMMARY_MAX) throw new AccountError(400, `Public summary: 20 to ${FR_PUBLIC_SUMMARY_MAX} characters`);
    const r = await this.any(id);
    const moved = await this.move(r, 'open_voting', account.id, 'Opened for voting', { publicTitle: title, publicSummary: summary, ...this.votingWindow() });
    if (!moved) throw new AccountError(409, 'Only requests in review can go on the board');
    return this.adminView(moved);
  }

  /** The owner or an admin takes a request off the board, back to review. Its votes stay. */
  async hide(account: Account, id: string, reason: unknown): Promise<FrAdminView> {
    this.staff(account);
    const r = await this.any(id);
    const note = clean(reason, FR_REASON_MAX);
    const moved = await this.move(r, 'hide', account.id, note ? `Hidden from the board: ${note}` : 'Hidden from the board', {});
    if (!moved) throw new AccountError(409, 'Only requests on the board can be hidden');
    return this.adminView(moved);
  }

  /** Who voted for a request, with account age and play time, so a cluster of fresh accounts shows (owner and admins). */
  async voters(account: Account, id: string): Promise<FrVoter[]> {
    this.staff(account);
    const r = await this.any(id);
    const votes = await this.store.votesFor(r.id);
    return Promise.all(votes.map(async (v) => {
      const [who, progress] = await Promise.all([this.accounts.account(v.accountId), this.accounts.progress?.(v.accountId)]);
      return { accountId: v.accountId, username: who?.username ?? null, createdAt: who?.createdAt ?? null, secondsPlayed: progress?.secondsPlayed ?? 0, votedAt: v.createdAt, voided: v.voidedAt !== null };
    }));
  }

  private async any(id: string): Promise<FrRecord> {
    const r = await this.store.get(id);
    if (!r) throw new AccountError(404, 'No such request');
    return r;
  }

  private specInput(input: { spec?: unknown; tier?: unknown; priceCents?: unknown }): { spec: string; tier: FrTier; priceCents: number } {
    const spec = clean(input.spec, FR_SPEC_MAX + 1);
    if (spec.length < 20) throw new AccountError(400, 'Write a spec first (20 characters or more)');
    if (spec.length > FR_SPEC_MAX) throw new AccountError(400, `Keep the spec under ${FR_SPEC_MAX} characters`);
    if (!isFrTier(input.tier)) throw new AccountError(400, 'Pick a tier');
    const price = input.priceCents === undefined || input.priceCents === null ? this.config.prices[input.tier] : Number(input.priceCents);
    if (!Number.isInteger(price) || price < 100 || price > this.config.maxPriceCents) throw new AccountError(400, `Price must be whole cents from $1 to ${formatCents(this.config.maxPriceCents)}`);
    return { spec, tier: input.tier, priceCents: price };
  }

  /** Saves the owner's or an admin's draft without deciding. */
  async saveDraft(account: Account, id: string, input: { spec?: unknown; tier?: unknown; priceCents?: unknown }): Promise<FrAdminView> {
    this.staff(account);
    const r = await this.any(id);
    if (r.status !== 'review' && r.status !== 'voting') throw new AccountError(409, 'Only requests in review or on the board can be edited');
    const updated = await this.store.update(r.id, r.status, this.specInput(input), { actor: account.id, note: 'Draft saved', at: this.now() });
    if (!updated) throw new AccountError(409, 'It changed meanwhile; reload');
    return this.adminView(updated);
  }

  /** The owner approves a final spec, tier and price: free from the role's quota, or waiting for payment. */
  async approve(account: Account, id: string, input: { spec?: unknown; tier?: unknown; priceCents?: unknown }): Promise<FrAdminView> {
    this.owner(account);
    const r = await this.any(id);
    if (r.status !== 'review' && r.status !== 'voting') throw new AccountError(409, 'Only requests in review or on the board can be approved');
    const fields = this.specInput(input);
    const requester = r.accountId ? await this.accounts.account(r.accountId) : null;
    if (!requester) throw new AccountError(409, 'The player’s account is gone; reject it instead');
    const left = await this.freeLeft(requester);
    const free = left === null || left > 0;
    const at = this.now();
    const moved = await this.move(r, free ? 'approve_free' : 'approve_paid', account.id, free ? `Approved, free (${fields.tier})` : `Approved, ${formatCents(fields.priceCents)} (${fields.tier})`, { ...fields, free, approvedBy: account.id, approvedAt: at });
    if (!moved) throw new AccountError(409, 'It changed meanwhile; reload');
    if (free) void this.track(this.dispatch());
    return this.adminView(moved);
  }

  async reject(account: Account, id: string, reason: unknown): Promise<FrAdminView> {
    this.staff(account);
    const text = clean(reason, FR_REASON_MAX);
    if (text.length < 3) throw new AccountError(400, 'Give the player a reason');
    const r = await this.any(id);
    const moved = await this.move(r, 'reject', account.id, text, { rejectReason: text });
    if (!moved) throw new AccountError(409, 'It can’t be rejected now');
    return this.adminView(moved);
  }

  async retry(account: Account, id: string): Promise<FrAdminView> {
    this.owner(account);
    const r = await this.any(id);
    const moved = await this.move(r, 'retry', account.id, 'Retry', { buildRun: null, prNumber: null });
    if (!moved) throw new AccountError(409, 'Only failed builds can be retried');
    void this.track(this.dispatch());
    return this.adminView(moved);
  }

  /** Manual builds: the owner opened the PR some other way. */
  async markBuilt(account: Account, id: string, prNumber: unknown): Promise<FrAdminView> {
    this.owner(account);
    const pr = Number(prNumber);
    if (!Number.isInteger(pr) || pr <= 0) throw new AccountError(400, 'Which PR number?');
    const r = await this.any(id);
    const moved = await this.move(r, 'mark_built', account.id, `PR #${pr} (manual)`, { prNumber: pr });
    if (!moved) throw new AccountError(409, 'Only queued or failed requests can be marked built');
    return this.adminView(moved);
  }

  async ship(account: Account, id: string): Promise<FrAdminView> {
    this.owner(account);
    const r = await this.any(id);
    const moved = await this.move(r, 'ship', account.id, r.prNumber ? `Merged PR #${r.prNumber}` : 'Shipped', { shippedAt: this.now() });
    if (!moved) throw new AccountError(409, 'Only built requests can ship');
    return this.adminView(moved);
  }

  async rejectResult(account: Account, id: string, reason: unknown): Promise<FrAdminView> {
    this.owner(account);
    const text = clean(reason, FR_REASON_MAX);
    if (text.length < 3) throw new AccountError(400, 'Give the player a reason');
    const r = await this.any(id);
    const moved = await this.move(r, 'reject_result', account.id, text, { rejectReason: text });
    if (!moved) throw new AccountError(409, 'Only built requests can be rejected');
    await this.refundPaid(moved, account.id);
    return this.adminView(moved);
  }

  /** The owner's manual refund (any state; the request itself doesn't move). */
  async refund(account: Account, id: string): Promise<FrAdminView> {
    this.owner(account);
    const r = await this.any(id);
    if (!(await this.refundPaid(r, account.id))) throw new AccountError(409, 'Nothing paid to refund');
    return this.adminView((await this.store.get(r.id)) ?? r);
  }

  // ---------- lifecycle ----------

  /** Moves `r` by `action` if the lifecycle allows it from its current state; null when it doesn't or it raced. */
  private async move(r: FrRecord, action: FrAction, actor: string, note: string, patch: Parameters<FeatureRequestStore['update']>[2]): Promise<FrRecord | null> {
    const to = nextState(r.status, action);
    if (!to) return null;
    return this.store.update(r.id, r.status, { ...patch, status: to }, { actor, note, at: this.now() });
  }

  /** Refunds the request's paid payment, if any. True when something was refunded. Failures are logged, not thrown. */
  private async refundPaid(r: FrRecord, actor: string): Promise<boolean> {
    if (!this.payments) return false;
    const paid = (await this.store.paymentsFor(r.id)).find((p) => p.status === 'paid');
    if (!paid) return false;
    try {
      const refundId = await this.payments.refund(paid);
      await this.store.updatePayment(paid.id, 'paid', { status: 'refunded', refundedAt: this.now(), refundId });
      await this.store.update(r.id, (await this.store.get(r.id))?.status ?? r.status, {}, { actor, note: `Refunded ${formatCents(paid.amountCents)}`, at: this.now() });
      return true;
    } catch (error) {
      this.log(`feature request #${r.number} refund failed: ${error instanceof Error ? error.message : String(error)}`);
      await this.store.update(r.id, (await this.store.get(r.id))?.status ?? r.status, {}, { actor: 'system', note: 'Refund failed: refund it from the admin page', at: this.now() });
      return false;
    }
  }

  /** A checked webhook event from the payment provider. Idempotent: an event id is applied once. */
  async applyPaymentEvent(event: PaymentEvent): Promise<void> {
    if (event.type === 'ignored') return;
    // The claim stops a retry that arrives while this one is still running from applying it twice.
    if (!(await this.store.claimWebhookEvent(event.id, this.now()))) return;
    try {
      await this.applyClaimedEvent(event);
    } catch (error) {
      // Failed part way (the database blipped): let the provider's retry through instead of answering it "seen".
      // Every step is a compare-and-set on status, so applying the event again only finishes what this one didn't.
      await this.store.releaseWebhookEvent(event.id).catch(() => undefined);
      throw error;
    }
  }

  private async applyClaimedEvent(event: Exclude<PaymentEvent, { type: 'ignored' }>): Promise<void> {
    if (event.type === 'paid') {
      const payment = await this.store.paymentBySession(event.sessionId);
      if (!payment) return void this.log(`payment webhook for an unknown session ${event.sessionId}`);
      if (event.amountCents !== payment.amountCents) this.log(`payment ${payment.id}: paid ${event.amountCents}, expected ${payment.amountCents}`);
      let paid = await this.store.updatePayment(payment.id, 'open', { status: 'paid', paidAt: this.now(), paymentIntent: event.paymentIntent });
      // Already paid: a retry of a delivery that marked the payment and then failed before moving the request.
      const retry = !paid && payment.status === 'paid' && payment.paymentIntent === event.paymentIntent;
      if (retry) paid = payment;
      if (!paid) return;
      const r = await this.store.get(payment.requestId);
      const moved = r ? await this.move(r, 'paid', 'payments', `Paid ${formatCents(paid.amountCents)}`, {}) : null;
      // Paid for something that stopped being payable (cancelled or expired meanwhile): give the money back. On a retry
      // the request may simply have moved on already (queued, building), which is no reason to refund.
      if (r && !moved && (!retry || r.status === 'cancelled' || r.status === 'expired')) await this.refundPaid(r, 'system');
      if (moved) void this.track(this.dispatch());
      return;
    }
    if (event.type === 'expired') {
      const payment = await this.store.paymentBySession(event.sessionId);
      if (payment) await this.store.updatePayment(payment.id, 'open', { status: 'expired' });
      return;
    }
    // refunded / disputed come by payment intent.
    const payment = await this.store.paymentByIntent(event.paymentIntent);
    if (!payment) return;
    if (event.type === 'refunded' && payment.status === 'paid') await this.store.updatePayment(payment.id, 'paid', { status: 'refunded', refundedAt: this.now() });
    if (event.type === 'disputed') {
      const done = (await this.store.updatePayment(payment.id, 'paid', { status: 'disputed' })) ?? (await this.store.updatePayment(payment.id, 'refunded', { status: 'disputed' }));
      const r = await this.store.get(payment.requestId);
      if (done && r) await this.store.update(r.id, r.status, {}, { actor: 'payments', note: 'Payment disputed: paid requests paused for this account', at: this.now() });
    }
  }

  /** A build finished (the signed callback or the fake runner). Applied only to the run it belongs to. */
  async applyBuildResult(result: BuildResult): Promise<void> {
    const r = await this.store.get(result.requestId);
    if (!r || r.status !== 'building' || r.buildRun !== result.runId) return;
    const cost = Math.max(0, Math.round(result.costCents));
    if (result.ok && result.prNumber) {
      await this.move(r, 'build_ok', 'builds', `PR #${result.prNumber} opened (${formatCents(cost)} compute)`, { prNumber: result.prNumber, buildCostCents: cost });
    } else {
      const moved = await this.move(r, 'build_fail', 'builds', `Build failed: ${clean(result.reason, 300) || 'no reason given'}`, { buildCostCents: cost, rejectReason: 'The build didn’t pass its checks. Any payment has been refunded.' });
      if (moved) await this.refundPaid(moved, 'system');
    }
    void this.track(this.dispatch());
  }

  /**
   * Starts queued builds while there's a slot and budget. One pass at a time: approve, a paid webhook, a build result
   * and the sweep all call this, and two passes reading the same queue would start the same build twice. A call that
   * arrives mid-pass waits for it and then runs one more pass, so nothing it was called for is missed.
   */
  dispatch(): Promise<void> {
    if (this.dispatching) {
      this.dispatchAgain = true;
      return this.dispatching;
    }
    const run = async (): Promise<void> => {
      try {
        do {
          this.dispatchAgain = false;
          await this.dispatchPass();
        } while (this.dispatchAgain);
      } finally {
        this.dispatching = null;
      }
    };
    this.dispatching = run();
    return this.dispatching;
  }

  private async dispatchPass(): Promise<void> {
    if (!this.builds) return;
    const building = await this.store.list({ statuses: ['building'] });
    let slots = this.config.maxConcurrentBuilds - building.length;
    if (slots <= 0) return;
    const queued = (await this.store.list({ statuses: ['queued'] })).reverse();
    let committed = (await this.store.buildSpendSince(monthStart(this.now()))) + building.reduce((sum, b) => sum + (b.tier ? this.config.buildCaps[b.tier] : 0), 0);
    for (const r of queued) {
      if (slots <= 0 || !r.tier || !r.spec) break;
      const cap = this.config.buildCaps[r.tier];
      if (committed + cap > this.config.monthlyBuildBudgetCents) {
        this.log(`feature request #${r.number} waits: this month's build budget is spent`);
        break;
      }
      const who = r.accountId ? await this.accounts.account(r.accountId) : null;
      let runId: string;
      try {
        runId = await this.builds.start({ requestId: r.id, number: r.number, spec: r.spec, tier: r.tier, capCents: cap, maxTurns: this.config.maxTurns[r.tier], timeoutMinutes: this.config.timeoutMinutes[r.tier], username: who?.username ?? null });
      } catch (error) {
        this.log(`feature request #${r.number} build didn’t start: ${error instanceof Error ? error.message : String(error)}`);
        break;
      }
      await this.move(r, 'dispatch', 'builds', `Build started (${runId})`, { buildRun: runId, buildStartedAt: this.now(), buildCostCents: null });
      committed += cap;
      slots--;
    }
  }

  /** Housekeeping on a timer: unpaid requests expire, lost builds time out, queued builds start. */
  async sweep(): Promise<void> {
    if (this.sweeping) return;
    this.sweeping = true;
    try {
      const now = this.now();
      for (const r of await this.store.list({ statuses: ['awaiting_payment'] })) {
        if (r.approvedAt !== null && now - r.approvedAt > this.config.payWindowMs) await this.move(r, 'expire', 'system', 'Not paid in time', {});
      }
      for (const r of await this.store.list({ statuses: ['voting'], limit: 1000 })) {
        if (r.votingClosesAt !== null && now >= r.votingClosesAt) await this.move(r, 'close_voting', 'system', `Voting closed with ${r.voteCount} votes`, {});
      }
      for (const r of await this.store.list({ statuses: ['building'] })) {
        const limit = ((r.tier ? this.config.timeoutMinutes[r.tier] : 120) + 15) * 60_000;
        if (r.buildStartedAt !== null && now - r.buildStartedAt > limit) {
          const moved = await this.move(r, 'build_fail', 'system', 'Build never reported back', { buildCostCents: r.tier ? this.config.buildCaps[r.tier] : 0, rejectReason: 'The build didn’t finish. Any payment has been refunded.' });
          if (moved) await this.refundPaid(moved, 'system');
        }
      }
      await this.dispatch();
    } catch (error) {
      this.log(`feature request sweep failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      this.sweeping = false;
    }
  }
}

export function formatCents(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** Whether a status still counts as open for the player. */
export const isOpen = (status: FrStatus): boolean => !FR_CLOSED.has(status);
