import { createHash, randomBytes } from 'node:crypto';
import {
  FR_BODY_MAX, FR_BODY_MIN, FR_CLOSED, FR_LOCATION_MAX, FR_PUBLIC_SUMMARY_MAX, FR_PUBLIC_TITLE_MAX, FR_REASON_MAX, FR_SPEC_MAX, FR_TERMS_VERSION, FR_TIERS,
  FR_TITLE_MAX, FR_TITLE_MIN, frSummary, isFrBoardSort, isFrReportReason, isFrStatus, isFrTier, type FrAdminList, type FrAdminView, type FrBoard,
  type FrAutoStatus, type FrBoardItem, type FrInbox, type FrInboxKind, type FrBoardSort, type FrFunding, type FrPlayerList, type FrPlayerView, type FrSpecCheck, type FrStatus, type FrTier,
  type FrPledgeSummary, type FrPreview, type FrSuspicion, type FrVoteCluster, type FrVoter, type Role,
} from '@game/shared';
import type { Account } from '../accounts/store';
import { AccountError } from '../accounts/errors';
import type { BuildResult, BuildRunner } from './builds';
import type { PaymentEvent, Payments, PledgeCharge } from './payments';
import { nextState, type FrAction } from './state';
import type { FeatureRequestStore, FrPatch, FrPayment, FrPledge, FrRecord, FrVote } from './store';
import type { Triage } from './triage';
import { scopeCheck, type SpecCheck } from './spec-check';
import type { OwnerAlertKind, OwnerAlerts } from './alerts';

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
  /** Automatic builds (FR7, `FR_AUTO_BUILD=1`): off means votes only rank the owner's queue. */
  autoBuild: boolean;
  /** Threshold: votes ≥ max(voteFloor, ceil(voteSharePct % of active voters)), after minBoardHours on the board. */
  voteFloor: number;
  voteSharePct: number;
  minBoardHours: number;
  /** Largest tier that may build without the owner approving the spec. */
  autoMaxTier: FrTier;
  autoBuildsPerWeek: number;
  /** The owner's window to veto before an automatic build starts. */
  vetoHours: number;
  /** What the owner pays each month for winning requests' builds (their tier caps), cents. 0 is off. */
  communityBudgetCents: number;
  /** How often the sweep runs (expiry, voting, the veto window, dispatch). */
  sweepMs: number;
  /** Anti-abuse (FR11): a winner is held when more than half its live votes came from accounts younger than this at vote time... */
  freshAccountDays: number;
  /** ...or when more than half came within one window of this many minutes. 0 turns either check off. */
  burstMinutes: number;
  /** Accounts sharing one hashed IP / one install id before the owner page calls it a cluster. */
  clusterMinIp: number;
  clusterMinInstall: number;
  /** Reports from vote-eligible accounts since it went on the board that hide a request until staff look. 0 is off. */
  reportHide: number;
  /** Pledges (FR10, FR_PLEDGES=1): smallest pledge; a shortfall from declined cards the owner absorbs without an alert; retry window. */
  pledges: boolean;
  pledgeMinCents: number;
  pledgeShortfallPct: number;
  pledgeRetryDays: number;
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
  autoBuild: false,
  voteFloor: 5,
  voteSharePct: 20,
  minBoardHours: 48,
  autoMaxTier: 'medium',
  autoBuildsPerWeek: 3,
  vetoHours: 24,
  communityBudgetCents: 0,
  sweepMs: 30_000,
  freshAccountDays: 14,
  burstMinutes: 60,
  clusterMinIp: 3,
  clusterMinInstall: 2,
  reportHide: 3,
  pledges: false,
  pledgeMinCents: 300,
  pledgeShortfallPct: 10,
  pledgeRetryDays: 7,
});

const TIER_RANK: Record<FrTier, number> = { small: 0, medium: 1, large: 2 };
/** The owner's pause toggle for automatic builds, in fr_settings. */
const PAUSE_KEY = 'auto_build_paused';

/** How the service reaches accounts (the account service in production). */
export interface FrAccounts {
  account(id: string): Promise<Account | null>;
  /** Saved play time, for vote eligibility. Without it nobody passes a play-time rule above zero. */
  progress?(id: string): Promise<{ secondsPlayed: number }>;
  /** Accounts that played since `since` with enough play time and age to vote (the threshold's "active voters"). */
  activePlayers?(since: number, minSeconds: number, createdBefore: number): Promise<number>;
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
  /** The independent check of automatic builds' specs (FR7). null: no automatic build passes gate 2. */
  specCheck?: SpecCheck | null;
  /** The owner's webhook (FR8). null: alerts show only on the owner page. */
  alerts?: OwnerAlerts | null;
  now?: () => number;
  log?: (message: string) => void;
  /** Secret mixed into the IP hash at vote time (AUTH_SECRET in production); random per process when unset. */
  hashSalt?: string;
  /** The shared preview service's public URL (FR9, FR_PREVIEW_URL). null: builds don't get a preview. */
  previewUrl?: string | null;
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
  readonly specCheck: SpecCheck | null;
  readonly alerts: OwnerAlerts | null;
  private readonly now: () => number;
  private readonly log: (message: string) => void;
  private readonly pending = new Set<Promise<unknown>>();
  private timer: NodeJS.Timeout | undefined;
  private triageDay = { day: -1, count: 0 };
  private sweeping = false;
  private readonly hashSalt: string;
  private readonly previewUrl: string | null;
  private dispatching: Promise<void> | null = null;
  private dispatchAgain = false;

  constructor(options: FeatureRequestServiceOptions) {
    this.config = { ...DEFAULT_FR_CONFIG, ...options.config };
    this.store = options.store;
    this.accounts = options.accounts;
    this.triage = options.triage ?? null;
    this.payments = options.payments ?? null;
    this.builds = options.builds ?? null;
    this.specCheck = options.specCheck ?? null;
    this.alerts = options.alerts ?? null;
    this.now = options.now ?? Date.now;
    this.log = options.log ?? ((m) => console.log(m));
    this.hashSalt = options.hashSalt ?? randomBytes(16).toString('hex');
    this.previewUrl = options.previewUrl ?? null;
    const fake = this.builds as { onResult?: (r: BuildResult) => void } | null;
    if (fake && 'onResult' in fake) fake.onResult = (r) => void this.track(this.applyBuildResult(r).catch((e: unknown) => this.log(`feature request build result failed: ${String(e)}`)));
  }

  /** What /api/config tells the home screen. */
  get publicConfig(): { paid: boolean; board: boolean } {
    return { paid: this.payments !== null, board: this.config.board };
  }

  /** Starts the sweep timer (expiry, dispatch, build timeouts). */
  start(intervalMs = this.config.sweepMs): void {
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
    await this.alerts?.idle();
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
    const approved = !['submitted', 'triaging', 'review', 'rejected', 'voting', 'pending_veto', 'closed'].includes(r.status) || (r.status === 'rejected' && r.approvedAt !== null);
    const board = r.status === 'voting' || r.status === 'pending_veto' || r.status === 'closed';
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
      funding: r.funding, vetoUntil: r.status === 'pending_veto' ? r.vetoUntil : null,
      sponsorCents: r.status === 'voting' && this.payments && r.tier && r.funding === null ? this.config.prices[r.tier] : null,
      preview: null,
      pledges: null,
    };
  }

  /** The preview block for a request on the shared preview, with the viewer's thumb. */
  private async preview(r: FrRecord, viewer: string | null): Promise<FrPreview | null> {
    if (!r.previewUrl || r.status !== 'built') return null;
    const counts = await this.store.reactions(r.id);
    return { url: r.previewUrl, at: r.previewAt ?? r.updatedAt, ...counts, mine: viewer ? await this.store.reactionOf(r.id, viewer) : null };
  }

  /** POST /api/fr/:id/preview {up: true|false|null}: a thumb on the preview from a vote-eligible player. */
  async react(account: Account, id: string, up: unknown): Promise<FrPreview> {
    this.boardOn();
    if (up !== true && up !== false && up !== null) throw new AccountError(400, 'up must be true, false or null');
    const r = await this.store.get(id);
    if (!r || !r.publicTitle) throw new AccountError(404, 'No such request on the board');
    if (!r.previewUrl || r.status !== 'built') throw new AccountError(409, 'There’s no preview of this request to react to');
    const block = await this.voteBlock(account);
    if (block) throw new AccountError(403, block);
    await this.store.setReaction(r.id, account.id, up, this.now());
    return (await this.preview(r, account.id))!;
  }

  /** Puts a just-built request on the shared preview: the one before it comes off (one preview at a time). */
  private async takePreview(r: FrRecord): Promise<void> {
    if (!this.previewUrl) return;
    for (const other of await this.store.list({ statuses: ['built'], limit: 200 })) {
      if (other.id !== r.id && other.previewUrl) await this.store.update(other.id, other.status, { previewUrl: null, previewAt: null }, { actor: 'builds', note: `Off the preview: #${r.number} took it`, at: this.now() });
    }
    const fresh = await this.store.get(r.id);
    if (fresh) await this.store.update(r.id, fresh.status, { previewUrl: this.previewUrl, previewAt: this.now() }, { actor: 'builds', note: 'On the preview for players to try', at: this.now() });
  }

  /** The public board: requests on it now, building, or shipped, by their triage-written text only. */
  async board(account: Account | null, sortParam: unknown): Promise<FrBoard> {
    this.boardOn();
    const sort: FrBoardSort = isFrBoardSort(sortParam) ? sortParam : 'top';
    const statuses: FrStatus[] = sort === 'building' ? ['pending_veto', 'queued', 'building', 'built'] : sort === 'shipped' ? ['shipped'] : ['voting'];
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
    const items = records.slice(0, 100).map((r) => this.boardItem(r, { voted, reported, id: account?.id ?? null }));
    for (const [i, r] of records.slice(0, 100).entries()) {
      if (r.previewUrl) items[i]!.preview = await this.preview(r, account?.id ?? null);
      items[i]!.pledges = await this.pledgeSummary(r, account?.id ?? null);
    }
    return {
      sort, items,
      canVote: whyNot === null, whyNot, votesLeft: Math.max(0, this.config.votesPerAccount - open), votesPerAccount: this.config.votesPerAccount, signedIn: account !== null,
      threshold: this.config.autoBuild ? await this.threshold() : null,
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
    // A vote can win it: check now rather than waiting for the sweep.
    if (this.config.autoBuild) void this.track(this.autoQueue().catch((e: unknown) => this.log(`automatic queue failed: ${String(e)}`)));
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
      await this.reportHide(r.id);
    }
    return { reported: true };
  }

  /**
   * FR11: enough reports from vote-eligible accounts since it last went on the board hide a request until staff look
   * (reopening it starts the count again).
   */
  private async reportHide(id: string): Promise<void> {
    if (this.config.reportHide <= 0) return;
    const r = await this.store.get(id);
    if (!r || (r.status !== 'voting' && r.status !== 'pending_veto')) return;
    const since = r.votingOpenedAt ?? 0;
    let eligible = 0;
    for (const rep of await this.store.reportsFor(r.id)) {
      if (rep.at < since) continue;
      const who = await this.accounts.account(rep.accountId);
      if (who && !(await this.voteBlock(who))) eligible++;
    }
    if (eligible < this.config.reportHide) return;
    const moved = await this.move(r, 'hide', 'system', `Hidden after ${eligible} reports: waiting for staff to look`, {});
    if (moved) this.alerts?.send({ kind: 'reported', number: r.number, publicTitle: r.publicTitle });
  }

  // ---------- anti-abuse (Part 2, FR11) ----------

  /** A short, stable label for a cluster: a hash prefix, so the owner page never shows an IP or an install id. */
  private clusterKey(kind: 'ip' | 'install', value: string): string {
    return kind === 'ip' ? value.slice(0, 8) : createHash('sha256').update(`${this.hashSalt}|install|${value}`).digest('hex').slice(0, 8);
  }

  /** Groups a request's live votes by hashed IP and by install id, keeping groups at or over the cluster sizes. */
  private clusters(votes: FrVote[]): { clusters: FrVoteCluster[]; members: Map<string, string[]> } {
    const groups = new Map<string, { kind: 'ip' | 'install'; key: string; ids: string[] }>();
    for (const v of votes) {
      if (v.voidedAt !== null) continue;
      for (const [kind, value] of [['ip', v.ipHash], ['install', v.installId]] as const) {
        if (!value) continue;
        const key = this.clusterKey(kind, value);
        const g = groups.get(`${kind}:${key}`) ?? { kind, key, ids: [] };
        g.ids.push(v.accountId);
        groups.set(`${kind}:${key}`, g);
      }
    }
    const clusters: FrVoteCluster[] = [];
    const members = new Map<string, string[]>();
    for (const g of groups.values()) {
      if (g.ids.length < (g.kind === 'ip' ? this.config.clusterMinIp : this.config.clusterMinInstall)) continue;
      clusters.push({ kind: g.kind, key: g.key, accounts: g.ids.length });
      members.set(`${g.kind}:${g.key}`, g.ids);
    }
    clusters.sort((a, b) => b.accounts - a.accounts || a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
    return { clusters, members };
  }

  /** The velocity checks and clusters for a request's votes. */
  async suspicion(r: FrRecord): Promise<FrSuspicion | null> {
    const votes = await this.store.votesFor(r.id);
    const live = votes.filter((v) => v.voidedAt === null);
    if (!votes.length) return null;
    let fresh = 0;
    for (const v of live) {
      const who = await this.accounts.account(v.accountId);
      if (who && v.createdAt - who.createdAt < this.config.freshAccountDays * DAY_MS) fresh++;
    }
    // The most votes inside any one window (live votes are sorted by time).
    const window = this.config.burstMinutes * 60_000;
    let burst = 0;
    for (let i = 0, j = 0; j < live.length; j++) {
      while (live[j]!.createdAt - live[i]!.createdAt > window) i++;
      burst = Math.max(burst, j - i + 1);
    }
    const n = live.length;
    const hold = n === 0 ? null
      : this.config.freshAccountDays > 0 && fresh * 2 > n ? `${fresh} of ${n} votes are from accounts under ${this.config.freshAccountDays} days old`
      : this.config.burstMinutes > 0 && burst * 2 > n ? `${burst} of ${n} votes came within ${this.config.burstMinutes} minutes`
      : null;
    return { live: n, fresh, burst, hold, clusters: this.clusters(votes).clusters };
  }

  /**
   * Staff void votes on a request: a cluster's (`{kind, key}`) or named accounts'. Logged in the event log. Voided votes
   * stay voted (the account can't vote for it again) and stop counting.
   */
  async voidVotes(account: Account, id: string, input: { kind?: unknown; key?: unknown; accountIds?: unknown; reason?: unknown }): Promise<FrAdminView> {
    this.staff(account);
    const r = await this.any(id);
    const votes = await this.store.votesFor(r.id);
    let ids: string[];
    let what: string;
    if (input.kind === 'ip' || input.kind === 'install') {
      const key = typeof input.key === 'string' ? input.key : '';
      const members = this.clusters(votes).members.get(`${input.kind}:${key}`);
      if (!members) throw new AccountError(404, 'No such cluster');
      ids = members;
      what = `${input.kind === 'ip' ? 'IP' : 'install'} cluster ${key}`;
    } else if (Array.isArray(input.accountIds) && input.accountIds.length && input.accountIds.length <= 500 && input.accountIds.every((a) => typeof a === 'string')) {
      ids = input.accountIds as string[];
      what = ids.length === 1 ? '1 account' : `${ids.length} accounts`;
    } else throw new AccountError(400, 'Say which votes to void');
    const n = await this.store.voidVotes(r.id, ids, account.id, this.now());
    const note = clean(input.reason, FR_REASON_MAX);
    const after = (await this.store.get(r.id)) ?? r;
    await this.store.update(r.id, after.status, {}, { actor: account.id, note: `Voided ${n} ${n === 1 ? 'vote' : 'votes'} (${what})${note ? `: ${note}` : ''}`, at: this.now() });
    return this.adminView((await this.store.get(r.id)) ?? after);
  }

  /**
   * A banned or muted account (O4) loses its open votes, and its pledges not yet charged are released. Not wired yet:
   * O4's ban calls it.
   */
  async voidAccountVotes(accountId: string, actor: string, why: string): Promise<number> {
    for (const p of await this.store.pledgesBy(accountId)) {
      if (p.status === 'active' || p.status === 'setup' || p.status === 'failed') await this.store.updatePledge(p.id, p.status, { status: 'released' }, this.now());
    }
    const touched = await this.store.voidAccountVotes(accountId, actor, this.now());
    for (const id of touched) {
      const r = await this.store.get(id);
      if (r) await this.store.update(id, r.status, {}, { actor, note: `Voided 1 vote: ${why}`, at: this.now() });
    }
    return touched.length;
  }

  // ---------- pledges (Part 2, FR10) ----------

  private pledgesOn(): boolean {
    return this.config.board && this.config.pledges && typeof this.payments?.createPledgeSetup === 'function' && typeof this.payments.chargePledge === 'function';
  }

  /** Live pledges (card saved or being saved, not released): what counts toward the goal. */
  private livePledges(pledges: FrPledge[]): FrPledge[] {
    return pledges.filter((p) => p.status === 'active' || p.status === 'charging' || p.status === 'charged');
  }

  private async pledgesCover(r: FrRecord): Promise<boolean> {
    if (!this.pledgesOn() || !r.tier) return false;
    const sum = this.livePledges(await this.store.pledgesFor(r.id)).reduce((n, p) => n + p.amountCents, 0);
    return sum >= this.config.prices[r.tier];
  }

  private async pledgeSummary(r: FrRecord, viewer: string | null): Promise<FrPledgeSummary | null> {
    if (!this.pledgesOn() || !r.tier) return null;
    const all = await this.store.pledgesFor(r.id);
    const live = this.livePledges(all);
    const goalCents = this.config.prices[r.tier];
    const pledgedCents = live.reduce((n, p) => n + p.amountCents, 0);
    const mine = viewer ? all.filter((p) => p.accountId === viewer && p.status !== 'released').at(-1) ?? null : null;
    if (!live.length && r.status !== 'voting' && !mine) return null;
    const left = Math.max(0, goalCents - pledgedCents);
    return {
      goalCents, pledgedCents, backers: new Set(live.map((p) => p.accountId ?? p.id)).size,
      open: r.status === 'voting' && r.funding === null && left > 0,
      minCents: Math.min(this.config.pledgeMinCents, left), maxCents: left,
      mine: mine ? { id: mine.id, amountCents: mine.amountCents, status: mine.status as 'setup' | 'active' | 'charging' | 'charged' | 'failed', retryUntil: mine.retryUntil } : null,
    };
  }

  private async adminPledges(r: FrRecord): Promise<FrAdminView['pledges']> {
    const base = await this.pledgeSummary(r, null);
    if (!base) return null;
    const all = await this.store.pledgesFor(r.id);
    const sum = (status: string) => all.filter((p) => p.status === status).reduce((n, p) => n + p.amountCents, 0);
    return { ...base, chargedCents: sum('charged'), failedCents: sum('failed') };
  }

  /**
   * POST /api/fr/:id/pledge: save a card toward a board request's price. Nothing is charged unless it ships. One live
   * pledge per account per request; pledges count toward the 30-day spending limit.
   */
  async pledge(account: Account, id: string, input: { amountCents?: unknown; acceptTerms?: unknown }, context: CheckoutContext): Promise<{ url: string }> {
    this.boardOn();
    if (!this.pledgesOn()) throw new AccountError(404, 'Pledges aren’t open');
    if (!account.username) throw new AccountError(403, 'Pick a username first');
    const r = await this.onBoard(id);
    const summary = await this.pledgeSummary(r, account.id);
    if (!summary?.open) throw new AccountError(409, 'This request isn’t taking pledges');
    if (summary.mine && summary.mine.status !== 'setup') throw new AccountError(409, 'You already pledged to this. Withdraw it first to change the amount.');
    const amount = Number(input.amountCents);
    if (!Number.isSafeInteger(amount) || amount < summary.minCents || amount > summary.maxCents) throw new AccountError(400, `Pledge between ${formatCents(summary.minCents)} and ${formatCents(summary.maxCents)}`);
    if (input.acceptTerms !== true) throw new AccountError(400, 'Please accept the terms of sale first');
    if (await this.disputed(account.id)) throw new AccountError(403, 'Payments are paused on this account. Contact the owner.');
    const mine = await this.store.pledgesBy(account.id);
    const open = mine.filter((p) => p.status === 'active' || p.status === 'charging' || p.status === 'failed').reduce((n, p) => n + p.amountCents, 0);
    const spent = await this.store.spentSince(account.id, this.now() - 30 * DAY_MS);
    if (spent + open + amount > this.config.spendCap30dCents) throw new AccountError(429, `That would pass the ${formatCents(this.config.spendCap30dCents)} limit for 30 days (open pledges count)`);
    // An unfinished card-saving checkout on this request is replaced.
    for (const p of mine) if (p.requestId === r.id && p.status === 'setup') await this.store.updatePledge(p.id, 'setup', { status: 'released' }, this.now());
    const pledge = await this.store.createPledge({ requestId: r.id, accountId: account.id, provider: this.payments!.name, amountCents: amount, currency: this.config.currency, termsVersion: FR_TERMS_VERSION, now: this.now() });
    return this.pledgeCheckout(account, r, pledge, mine.find((p) => p.customerId)?.customerId ?? null, context);
  }

  private async pledgeCheckout(account: Account, r: FrRecord, pledge: FrPledge, customerId: string | null, context: CheckoutContext): Promise<{ url: string }> {
    const back = `${context.returnTo.replace(/\/$/, '')}/?board=${r.id}`;
    const session = await this.payments!.createPledgeSetup!({
      pledgeId: pledge.id, requestId: r.id, requestNumber: r.number, accountId: account.id, title: r.publicTitle ?? `Request #${r.number}`, amountCents: pledge.amountCents,
      currency: pledge.currency, customerId, successUrl: back, cancelUrl: back, serverBase: context.serverBase,
    });
    await this.store.updatePledge(pledge.id, 'setup', { sessionId: session.sessionId }, this.now());
    return { url: session.url };
  }

  /** DELETE /api/fr/:id/pledge: withdraw before the request wins (never charged). */
  async unpledge(account: Account, id: string): Promise<{ released: boolean }> {
    this.boardOn();
    const r = await this.any(id);
    if (r.status !== 'voting') throw new AccountError(409, 'Pledges can only be withdrawn while it’s on the board');
    let released = false;
    for (const p of await this.store.pledgesBy(account.id)) {
      if (p.requestId !== r.id || (p.status !== 'active' && p.status !== 'setup')) continue;
      if (await this.store.updatePledge(p.id, p.status, { status: 'released' }, this.now())) released = true;
    }
    if (!released) throw new AccountError(409, 'You have no pledge on this');
    await this.store.update(r.id, r.status, {}, { actor: account.id, note: 'A pledge was withdrawn', at: this.now() });
    return { released };
  }

  /** POST /api/fr/pledges/:id/retry: a declined pledge gets a new card-saving checkout, charged as soon as it's saved. */
  async retryPledge(account: Account, pledgeId: string, context: CheckoutContext): Promise<{ url: string }> {
    if (!this.pledgesOn()) throw new AccountError(404, 'Pledges aren’t open');
    const p = await this.store.pledge(pledgeId);
    if (!p || p.accountId !== account.id) throw new AccountError(404, 'No such pledge');
    if (p.status !== 'failed' || p.retryUntil === null || p.retryUntil < this.now()) throw new AccountError(409, 'This pledge can’t be retried');
    const r = await this.any(p.requestId);
    const back = await this.store.updatePledge(p.id, 'failed', { status: 'setup', failReason: null }, this.now());
    if (!back) throw new AccountError(409, 'This pledge can’t be retried');
    return this.pledgeCheckout(account, r, back, p.customerId, context);
  }

  /** What a request's move means for its pledges: charged at ship, released when it won't ship as a pledge drive. */
  private async pledgesAfterMove(r: FrRecord, action: FrAction): Promise<void> {
    if (r.status === 'shipped') return this.chargePledges(r);
    const release = r.status === 'closed' || r.status === 'rejected' || r.status === 'failed' || r.status === 'cancelled' || action === 'sponsored';
    if (!release) return;
    const released: string[] = [];
    for (const p of await this.store.pledgesFor(r.id)) {
      if (p.status !== 'active' && p.status !== 'setup') continue;
      if ((await this.store.updatePledge(p.id, p.status, { status: 'released' }, this.now())) && p.status === 'active' && p.accountId) released.push(p.accountId);
    }
    if (!released.length) return;
    await this.store.update(r.id, r.status, {}, { actor: 'payments', note: `Released ${released.length} ${released.length === 1 ? 'pledge' : 'pledges'} (never charged)`, at: this.now() });
    await this.store.addInbox([...new Set(released)].map((accountId) => ({ accountId, requestId: r.id, kind: 'pledge_released' as const, at: this.now() })));
  }

  /** Ship: charges every saved card off-session. Declines get a retry link; a shortfall past the allowance alerts the owner. */
  private async chargePledges(r: FrRecord): Promise<void> {
    if (!this.payments?.chargePledge) return;
    let charged = 0;
    let failed = 0;
    for (const p of await this.store.pledgesFor(r.id)) {
      if (p.status !== 'active') continue;
      const claimed = await this.store.updatePledge(p.id, 'active', { status: 'charging' }, this.now());
      if (!claimed) continue;
      let result: PledgeCharge;
      try {
        result = await this.payments.chargePledge(claimed);
      } catch (error) {
        result = { status: 'failed', paymentIntent: null, reason: error instanceof Error ? error.message.slice(0, 200) : 'The charge failed' };
      }
      if (result.status === 'charged') charged += (await this.pledgeCharged(claimed, result.paymentIntent)) ? p.amountCents : 0;
      else if (result.status === 'failed') failed += (await this.pledgeFailed(claimed, result.paymentIntent, result.reason)) ? p.amountCents : 0;
      else await this.store.updatePledge(claimed.id, 'charging', { paymentIntent: result.paymentIntent }, this.now());
    }
    if (!charged && !failed) return;
    const goal = r.tier ? this.config.prices[r.tier] : 0;
    const fresh = (await this.store.get(r.id)) ?? r;
    await this.store.update(r.id, fresh.status, {}, { actor: 'payments', note: `Pledges charged: ${formatCents(charged)}${failed ? `, ${formatCents(failed)} declined (retry links sent)` : ''}`, at: this.now() });
    if (failed && goal && failed * 100 > goal * this.config.pledgeShortfallPct) this.alerts?.send({ kind: 'shortfall', number: r.number, publicTitle: r.publicTitle });
  }

  private async pledgeCharged(p: FrPledge, paymentIntent: string | null): Promise<boolean> {
    const done = await this.store.updatePledge(p.id, 'charging', { status: 'charged', chargedAt: this.now(), ...(paymentIntent ? { paymentIntent } : {}) }, this.now());
    if (done?.accountId) await this.store.addInbox([{ accountId: done.accountId, requestId: p.requestId, kind: 'pledge_charged', at: this.now() }]);
    return done !== null;
  }

  private async pledgeFailed(p: FrPledge, paymentIntent: string | null, reason: string): Promise<boolean> {
    const done = await this.store.updatePledge(p.id, 'charging', { status: 'failed', failReason: clean(reason, 200) || 'Declined', retryUntil: this.now() + this.config.pledgeRetryDays * DAY_MS, ...(paymentIntent ? { paymentIntent } : {}) }, this.now());
    if (done?.accountId) await this.store.addInbox([{ accountId: done.accountId, requestId: p.requestId, kind: 'pledge_failed', at: this.now() }]);
    return done !== null;
  }

  /** Webhook events for pledges: a card saved, a charge succeeded or failed. Idempotent through claimWebhookEvent. */
  private async applyPledgeEvent(event: Extract<PaymentEvent, { type: 'pledge_saved' | 'pledge_charged' | 'pledge_failed' }>): Promise<void> {
    if (event.type === 'pledge_saved') {
      const p = await this.store.pledgeBySession(event.sessionId);
      if (!p) return void this.log(`pledge webhook for an unknown session ${event.sessionId}`);
      const saved = await this.store.updatePledge(p.id, 'setup', { status: 'active', customerId: event.customerId, paymentMethod: event.paymentMethod }, this.now());
      if (!saved) return;
      const r = await this.store.get(p.requestId);
      if (!r) return;
      // A retried card for a request that already shipped is charged now; one for a request that stopped is released.
      if (r.status === 'shipped') return this.chargePledges(r);
      if (r.status === 'closed' || r.status === 'rejected' || r.status === 'failed' || r.status === 'cancelled') {
        await this.store.updatePledge(p.id, 'active', { status: 'released' }, this.now());
        return;
      }
      await this.store.update(r.id, r.status, {}, { actor: 'payments', note: `Pledge saved (${formatCents(saved.amountCents)})`, at: this.now() });
      if (this.config.autoBuild) void this.track(this.autoQueue().catch((e: unknown) => this.log(`automatic queue failed: ${String(e)}`)));
      return;
    }
    const p = (event.pledgeId ? await this.store.pledge(event.pledgeId) : null) ?? (await this.store.pledgeByIntent(event.paymentIntent));
    if (!p || p.status !== 'charging') return;
    if (event.type === 'pledge_charged') await this.pledgeCharged(p, event.paymentIntent);
    else await this.pledgeFailed(p, event.paymentIntent, event.reason);
  }

  // ---------- automatic queue (Part 2, FR7) ----------

  private async paused(): Promise<boolean> {
    return (await this.store.setting(PAUSE_KEY)) === true;
  }

  /** Eligible accounts that played in the last 30 days. */
  private async activeVoters(): Promise<number> {
    const now = this.now();
    return (await this.accounts.activePlayers?.(now - 30 * DAY_MS, this.config.voteMinPlaySeconds, now - this.config.voteMinAccountDays * DAY_MS)) ?? 0;
  }

  /** Votes a request needs: max(floor, ceil(share × active voters)). */
  async threshold(): Promise<number> {
    return thresholdFor(this.config.voteFloor, this.config.voteSharePct, await this.activeVoters());
  }

  /** Requests that went to the veto window in the last 7 days as automatic builds (vetoed ones don't count). */
  private async autoThisWeek(): Promise<number> {
    const since = this.now() - 7 * DAY_MS;
    return (await this.store.list({ limit: 2000 })).filter((r) => r.auto && r.thresholdMetAt !== null && r.thresholdMetAt >= since && r.status !== 'rejected' && r.status !== 'review').length;
  }

  /** The community budget committed this month: each community-funded win's build cost, or its tier cap until it reports. */
  private async communitySpent(): Promise<number> {
    const since = monthStart(this.now());
    let sum = 0;
    for (const r of await this.store.list({ limit: 2000 })) {
      if (r.funding !== 'community' || r.thresholdMetAt === null || r.thresholdMetAt < since || r.status === 'rejected' || r.status === 'review') continue;
      sum += r.buildCostCents ?? (r.tier ? this.config.buildCaps[r.tier] : 0);
    }
    return sum;
  }

  private async autoStatus(): Promise<FrAutoStatus> {
    const active = await this.activeVoters();
    return {
      enabled: this.config.autoBuild, paused: await this.paused(), threshold: thresholdFor(this.config.voteFloor, this.config.voteSharePct, active), activeVoters: active,
      communityBudgetCents: this.config.communityBudgetCents, communitySpentCents: await this.communitySpent(),
      autoBuildsThisWeek: await this.autoThisWeek(), autoBuildsPerWeek: this.config.autoBuildsPerWeek, vetoHours: this.config.vetoHours,
    };
  }

  /**
   * The content gates (docs/FEATURE-REQUESTS.md, "Auto-queue gates" 1 to 3) for a request about to build without the
   * owner approving its spec. Runs the spec check once and keeps its verdict. Returns the failed gate, or null.
   */
  private async contentGates(r: FrRecord): Promise<{ failed: string | null; specCheck: FrSpecCheck | null }> {
    const t = r.triage;
    if (!t || t.verdict !== 'ok') return { failed: `triage verdict ${t?.verdict ?? 'missing'}`, specCheck: r.specCheck };
    if (t.riskNotes.length) return { failed: 'triage risk notes', specCheck: r.specCheck };
    const maxTier = TIER_RANK[this.config.autoMaxTier] ?? TIER_RANK.medium;
    if (!r.tier || TIER_RANK[r.tier] > maxTier) return { failed: `${r.tier ?? 'no'} tier needs the owner's approval`, specCheck: r.specCheck };
    if (!r.spec) return { failed: 'no spec', specCheck: r.specCheck };
    const scope = scopeCheck(r.spec);
    if (scope) return { failed: `scope check: ${scope}`, specCheck: r.specCheck };
    let check = r.specCheck;
    if (!check) {
      if (!this.specCheck) return { failed: 'no spec check is set up', specCheck: null };
      try {
        check = await this.specCheck.run(r.spec);
      } catch (error) {
        this.log(`feature request #${r.number} spec check failed: ${error instanceof Error ? error.message : String(error)}`);
        return { failed: 'the spec check couldn’t run', specCheck: null };
      }
    }
    if (check.verdict !== 'pass') return { failed: `spec check: ${check.reasons[0] ?? 'failed'}`, specCheck: check };
    return { failed: null, specCheck: check };
  }

  private vetoPatch(funding: FrFunding, specCheck: FrSpecCheck | null): FrPatch {
    const at = this.now();
    return { funding, auto: true, thresholdMetAt: at, vetoUntil: at + this.config.vetoHours * 3_600_000, specCheck };
  }

  /**
   * Moves board requests that won (threshold, time on the board, funding, every gate) into the owner's veto window,
   * most votes first. Budget and the weekly cap make winners wait on the board; a content gate sends one to review.
   */
  async autoQueue(): Promise<void> {
    if (!this.config.autoBuild || !this.config.board || (await this.paused())) return;
    const need = await this.threshold();
    const now = this.now();
    const candidates = (await this.store.list({ statuses: ['voting'], limit: 1000 }))
      .filter((r) => r.funding === null && r.voteCount >= need && r.votingOpenedAt !== null && now - r.votingOpenedAt >= this.config.minBoardHours * 3_600_000)
      .sort((a, b) => b.voteCount - a.voteCount || (a.votingOpenedAt ?? 0) - (b.votingOpenedAt ?? 0));
    if (!candidates.length) return;
    let week = await this.autoThisWeek();
    let community = await this.communitySpent();
    let committed = (await this.store.buildSpendSince(monthStart(now))) + (await this.store.list({ statuses: ['pending_veto', 'queued', 'building'] })).reduce((sum, b) => sum + (b.buildCostCents === null && b.tier ? this.config.buildCaps[b.tier] : 0), 0);
    for (const r of candidates) {
      if (week >= this.config.autoBuildsPerWeek) break;
      const cap = r.tier ? this.config.buildCaps[r.tier] : 0;
      const pledged = await this.pledgesCover(r);
      if (!pledged && community + cap > this.config.communityBudgetCents) {
        await this.budgetAlert(r);
        continue;
      }
      if (committed + cap > this.config.monthlyBuildBudgetCents) continue;
      const hold = (await this.suspicion(r))?.hold ?? null;
      if (hold) {
        const held = await this.move(r, 'gate_fail', 'system', `Won the vote (${r.voteCount}) but held for suspicious votes: ${hold}`, { thresholdMetAt: now });
        if (held) this.alerts?.send({ kind: 'suspicious', number: r.number, publicTitle: r.publicTitle });
        continue;
      }
      const { failed, specCheck } = await this.contentGates(r);
      const fresh = await this.store.get(r.id);
      if (!fresh || fresh.status !== 'voting' || fresh.funding !== null) continue;
      if (failed) {
        await this.move(fresh, 'gate_fail', 'system', `Won the vote (${fresh.voteCount}) but held for the owner: ${failed}`, { thresholdMetAt: now, specCheck });
        continue;
      }
      const funding: FrFunding = pledged ? 'pledge' : 'community';
      const moved = await this.move(fresh, 'threshold_met', 'system', `Won the vote (${fresh.voteCount} of ${need}), ${pledged ? 'pledges at the goal' : 'community budget'}: ${this.config.vetoHours} h veto window`, this.vetoPatch(funding, specCheck));
      if (moved) { week++; committed += cap; if (!pledged) community += cap; }
    }
  }

  /** Tells the owner once a month that a winner is waiting on the community budget. */
  private async budgetAlert(r: FrRecord): Promise<void> {
    if (!this.alerts) return;
    const month = new Date(monthStart(this.now())).toISOString().slice(0, 7);
    const key = `alert_budget_${month}`;
    if ((await this.store.setting(key)) === true) return;
    await this.store.setSetting(key, true);
    this.alerts.send({ kind: 'budget', number: r.number, publicTitle: r.publicTitle });
  }

  /** A sponsor's payment for a board request landed: the veto window if the gates pass, else the owner's review. */
  private async sponsorPaid(r: FrRecord, paid: FrPayment): Promise<boolean> {
    const note = `Sponsored for ${formatCents(paid.amountCents)}`;
    if (!this.config.autoBuild || (await this.paused())) {
      return (await this.move(r, 'sponsor_held', 'payments', `${note}: held for the owner (automatic builds ${this.config.autoBuild ? 'paused' : 'off'})`, { funding: 'sponsor' })) !== null;
    }
    const { failed, specCheck } = await this.contentGates(r);
    const fresh = await this.store.get(r.id);
    if (!fresh || fresh.status !== 'voting' || fresh.funding !== null) return false;
    if (failed) return (await this.move(fresh, 'sponsor_held', 'payments', `${note}: held for the owner: ${failed}`, { funding: 'sponsor', specCheck })) !== null;
    return (await this.move(fresh, 'sponsored', 'payments', `${note}: ${this.config.vetoHours} h veto window`, this.vetoPatch('sponsor', specCheck))) !== null;
  }

  /** Any signed-in player pays the whole tier price for a board request (open sponsorship). */
  async sponsor(account: Account, id: string, acceptTerms: unknown, context: CheckoutContext): Promise<{ url: string }> {
    this.boardOn();
    if (!account.username) throw new AccountError(403, 'Pick a username first');
    const r = await this.onBoard(id);
    if (!this.payments) throw new AccountError(503, 'Payments aren’t open yet');
    if (r.funding !== null || !r.tier) throw new AccountError(409, 'It’s already funded');
    if (acceptTerms !== true) throw new AccountError(400, 'Please accept the terms of sale first');
    if (await this.disputed(account.id)) throw new AccountError(403, 'Payments are paused on this account. Contact the owner.');
    const price = this.config.prices[r.tier];
    const spent = await this.store.spentSince(account.id, this.now() - 30 * DAY_MS);
    if (spent + price > this.config.spendCap30dCents) throw new AccountError(429, `That would pass the ${formatCents(this.config.spendCap30dCents)} limit for 30 days`);
    const payment = await this.store.createPayment({
      requestId: r.id, accountId: account.id, provider: this.payments.name, sessionId: null, amountCents: price,
      currency: this.config.currency, status: 'open', termsVersion: FR_TERMS_VERSION, createdAt: this.now(),
    });
    const back = `${context.returnTo.replace(/\/$/, '')}/?board=${r.id}`;
    const session = await this.payments.createCheckout({
      paymentId: payment.id, requestId: r.id, requestNumber: r.number, accountId: account.id, title: r.publicTitle ?? `Request #${r.number}`, amountCents: price,
      currency: this.config.currency, successUrl: back, cancelUrl: back, serverBase: context.serverBase,
    });
    await this.store.updatePayment(payment.id, 'open', { sessionId: session.sessionId });
    await this.store.update(r.id, 'voting', {}, { actor: account.id, note: `Sponsor checkout started (${formatCents(price)})`, at: this.now() });
    return { url: session.url };
  }

  /** The veto window is over (or the owner let it go): queue the build. */
  private async release(r: FrRecord, actor: string, note: string): Promise<FrRecord | null> {
    const moved = await this.move(r, 'veto_passed', actor, note, { approvedBy: 'community', approvedAt: this.now(), priceCents: r.funding === 'sponsor' ? r.priceCents : 0 });
    if (moved) void this.track(this.dispatch());
    return moved;
  }

  /** The owner vetoes an automatic build in its window, with a reason the requester and voters see. Refunds a sponsor. */
  async veto(account: Account, id: string, reason: unknown): Promise<FrAdminView> {
    this.owner(account);
    const text = clean(reason, FR_REASON_MAX);
    if (text.length < 3) throw new AccountError(400, 'Give a reason');
    const r = await this.any(id);
    const moved = await this.move(r, 'veto', account.id, `Vetoed: ${text}`, { rejectReason: text });
    if (!moved) throw new AccountError(409, 'Only requests in the veto window can be vetoed');
    await this.refundPaid(moved, account.id);
    return this.adminView(moved);
  }

  /** The owner lets an automatic build start before its window ends. */
  async releaseNow(account: Account, id: string): Promise<FrAdminView> {
    this.owner(account);
    const r = await this.any(id);
    const moved = await this.release(r, account.id, 'Released early by the owner');
    if (!moved) throw new AccountError(409, 'Only requests in the veto window can be released');
    return this.adminView(moved);
  }

  /** The owner pauses or resumes automatic builds (stored, so it survives restarts and needs no redeploy). */
  async setAutoPaused(account: Account, paused: unknown): Promise<FrAutoStatus> {
    this.owner(account);
    this.boardOn();
    if (typeof paused !== 'boolean') throw new AccountError(400, 'paused must be true or false');
    await this.store.setSetting(PAUSE_KEY, paused);
    this.log(`automatic feature-request builds ${paused ? 'paused' : 'resumed'} by the owner`);
    return this.autoStatus();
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
      funding: r.funding, auto: r.auto, vetoUntil: r.vetoUntil, thresholdMetAt: r.thresholdMetAt, specCheck: r.specCheck,
      suspicion: r.voteCount > 0 || r.publicTitle ? await this.suspicion(r) : null,
      preview: await this.preview(r, null),
      pledges: await this.adminPledges(r),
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
      auto: this.config.board ? await this.autoStatus() : null,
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
    if (r.funding === 'sponsor') throw new AccountError(409, 'A sponsor already paid for it: approve or reject it instead');
    const moved = await this.move(r, 'open_voting', account.id, 'Opened for voting', { publicTitle: title, publicSummary: summary, ...this.votingWindow(), funding: null, auto: false, thresholdMetAt: null, vetoUntil: null });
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
    const { members } = this.clusters(votes);
    const inCluster = (kind: 'ip' | 'install', value: string | null, accountId: string): string | null => {
      if (!value) return null;
      const key = this.clusterKey(kind, value);
      return members.get(`${kind}:${key}`)?.includes(accountId) ? key : null;
    };
    return Promise.all(votes.map(async (v) => {
      const [who, progress] = await Promise.all([this.accounts.account(v.accountId), this.accounts.progress?.(v.accountId)]);
      return {
        accountId: v.accountId, username: who?.username ?? null, createdAt: who?.createdAt ?? null, secondsPlayed: progress?.secondsPlayed ?? 0, votedAt: v.createdAt, voided: v.voidedAt !== null,
        ipCluster: inCluster('ip', v.ipHash, v.accountId), installCluster: inCluster('install', v.installId, v.accountId),
      };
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
    if (r.status !== 'review' && r.status !== 'voting' && r.status !== 'pending_veto') throw new AccountError(409, 'Only requests in review, on the board or in the veto window can be edited');
    // A changed spec on the board needs a fresh spec check before it can build automatically.
    const updated = await this.store.update(r.id, r.status, { ...this.specInput(input), ...(r.status === 'pending_veto' ? {} : { specCheck: null }) }, { actor: account.id, note: 'Draft saved', at: this.now() });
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
    const sponsored = (await this.store.paymentsFor(r.id)).some((p) => p.status === 'paid');
    const left = sponsored ? 0 : await this.freeLeft(requester);
    const free = !sponsored && (left === null || left > 0);
    const at = this.now();
    // Already paid for by a sponsor: approving queues it, with no new charge.
    const queue = free || sponsored;
    const note = sponsored ? `Approved, sponsored (${fields.tier})` : free ? `Approved, free (${fields.tier})` : `Approved, ${formatCents(fields.priceCents)} (${fields.tier})`;
    const moved = await this.move(r, queue ? 'approve_free' : 'approve_paid', account.id, note, { ...fields, free, approvedBy: account.id, approvedAt: at });
    if (!moved) throw new AccountError(409, 'It changed meanwhile; reload');
    if (queue) void this.track(this.dispatch());
    return this.adminView(moved);
  }

  async reject(account: Account, id: string, reason: unknown): Promise<FrAdminView> {
    this.staff(account);
    const text = clean(reason, FR_REASON_MAX);
    if (text.length < 3) throw new AccountError(400, 'Give the player a reason');
    const r = await this.any(id);
    const moved = await this.move(r, 'reject', account.id, text, { rejectReason: text });
    if (!moved) throw new AccountError(409, 'It can’t be rejected now');
    // A sponsor may have paid for a board request: never keep money for something rejected.
    await this.refundPaid(moved, account.id);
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
    const moved = await this.move(r, 'ship', account.id, r.prNumber ? `Merged PR #${r.prNumber}` : 'Shipped', { shippedAt: this.now(), previewUrl: null, previewAt: null });
    if (!moved) throw new AccountError(409, 'Only built requests can ship');
    return this.adminView(moved);
  }

  async rejectResult(account: Account, id: string, reason: unknown): Promise<FrAdminView> {
    this.owner(account);
    const text = clean(reason, FR_REASON_MAX);
    if (text.length < 3) throw new AccountError(400, 'Give the player a reason');
    const r = await this.any(id);
    const moved = await this.move(r, 'reject_result', account.id, text, { rejectReason: text, previewUrl: null, previewAt: null });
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
    const moved = await this.store.update(r.id, r.status, { ...patch, status: to }, { actor, note, at: this.now() });
    if (moved) void this.track(this.notify(moved, action).catch((e: unknown) => this.log(`feature request #${r.number} notify failed: ${String(e)}`)));
    if (moved) await this.pledgesAfterMove(moved, action);
    return moved;
  }

  // ---------- inbox and owner alerts (Part 2, FR8) ----------

  /** Inbox messages and owner alerts for a state change. Requester always; voters and sponsors for what they backed. */
  private async notify(r: FrRecord, action: FrAction): Promise<void> {
    const plan: Partial<Record<FrAction, { kind: FrInboxKind | null; who: 'requester' | 'backers'; alert?: OwnerAlertKind }>> = {
      publish: { kind: 'on_board', who: 'requester' },
      open_voting: { kind: 'on_board', who: 'requester' },
      threshold_met: { kind: 'threshold_met', who: 'backers', alert: 'veto_window' },
      sponsored: { kind: 'threshold_met', who: 'backers', alert: 'veto_window' },
      gate_fail: { kind: null, who: 'requester', alert: 'held' },
      sponsor_held: { kind: null, who: 'requester', alert: 'held' },
      veto: { kind: 'vetoed', who: 'backers' },
      dispatch: { kind: 'building', who: 'backers' },
      build_ok: { kind: 'ready', who: 'backers', alert: 'built' },
      mark_built: { kind: 'ready', who: 'backers' },
      ship: { kind: 'shipped', who: 'backers' },
      build_fail: { kind: 'failed', who: 'backers' },
      reject_result: { kind: 'failed', who: 'backers' },
      close_voting: { kind: 'closed', who: 'requester' },
      reject: { kind: 'rejected', who: 'backers' },
    };
    const step = plan[action];
    if (!step) return;
    if (step.alert) this.alerts?.send({ kind: step.alert, number: r.number, publicTitle: r.publicTitle });
    if (!step.kind) return;
    const to = new Set<string>();
    if (r.accountId) to.add(r.accountId);
    if (step.who === 'backers') {
      for (const v of await this.store.votesFor(r.id)) if (v.voidedAt === null) to.add(v.accountId);
      for (const p of await this.store.paymentsFor(r.id)) if (p.accountId && p.status !== 'open' && p.status !== 'expired') to.add(p.accountId);
      for (const p of await this.store.pledgesFor(r.id)) if (p.accountId && p.status !== 'setup' && p.status !== 'released') to.add(p.accountId);
    }
    const at = this.now();
    await this.store.addInbox([...to].map((accountId) => ({ accountId, requestId: r.id, kind: step.kind!, at })));
  }

  /** One message's words, from the request as it is now (the owner's reasons included, never the player's words to others). */
  private inboxText(kind: FrInboxKind, r: FrRecord | null, mine: boolean): string {
    if (!r) return 'A request you followed was removed.';
    const name = r.publicTitle ?? (mine ? r.title : null);
    const it = `#${r.number}${name ? ` “${name}”` : ''}`;
    const yours = mine ? `Your request ${it}` : it;
    switch (kind) {
      case 'on_board': return `${yours} is on the feature board. Players can vote for it now.`;
      case 'threshold_met': return `${yours} won its vote. It builds in ${this.config.vetoHours} h unless the owner stops it.`;
      case 'vetoed': return `${yours} was stopped by the owner: ${r.rejectReason ?? 'no reason given'}. Anyone who paid is refunded.`;
      case 'building': return `${yours} is being built now.`;
      case 'ready': return `${yours} is built. The owner is checking it before it goes live.${r?.previewUrl && r.status === 'built' ? ' You can try it now from the feature board.' : ''}`;
      case 'shipped': return `${yours} is live in the game.`;
      case 'failed': return `${yours} couldn’t be built this time. Anyone who paid is refunded.`;
      case 'closed': return `${yours} closed with ${r.voteCount} ${r.voteCount === 1 ? 'vote' : 'votes'}. You can send it again.`;
      case 'pledge_charged': return `Your pledge to ${it} was charged now that it’s live. Thanks for backing it.`;
      case 'pledge_failed': return `Your pledge to ${it} was declined. Update your card from the feature board within ${this.config.pledgeRetryDays} days.`;
      case 'pledge_released': return `${it} didn’t go ahead as a pledge drive, so your pledge was released. You weren’t charged.`;
      case 'rejected': return mine ? `${yours} wasn’t accepted: ${r.rejectReason ?? 'no reason given'}` : `${it} wasn’t accepted. Anyone who paid is refunded.`;
    }
  }

  /** GET /api/fr/inbox: the account's newest messages and how many are unread. */
  async inbox(account: Account): Promise<FrInbox> {
    const rows = await this.store.inbox(account.id, 50);
    const requests = new Map<string, FrRecord | null>();
    for (const row of rows) if (!requests.has(row.requestId)) requests.set(row.requestId, await this.store.get(row.requestId));
    return {
      items: rows.map((row) => {
        const r = requests.get(row.requestId) ?? null;
        const mine = r?.accountId === account.id;
        return { id: row.id, requestId: row.requestId, number: r?.number ?? 0, kind: row.kind, text: this.inboxText(row.kind, r, mine), at: row.at, read: row.readAt !== null, mine };
      }),
      unread: await this.store.unreadInbox(account.id),
    };
  }

  /** POST /api/fr/inbox/read: marks messages read up to `upTo` (all when it's missing). */
  async markInboxRead(account: Account, upTo: unknown): Promise<{ unread: number }> {
    const id = upTo === undefined || upTo === null ? null : Number(upTo);
    if (id !== null && (!Number.isSafeInteger(id) || id < 0)) throw new AccountError(400, 'upTo must be a message id');
    await this.store.markInboxRead(account.id, id, this.now());
    return { unread: await this.store.unreadInbox(account.id) };
  }

  /** Refunds the request's paid payment, if any. True when something was refunded. Failures are logged, not thrown. */
  private async refundPaid(r: FrRecord, actor: string): Promise<boolean> {
    if (!this.payments) return false;
    const paid = (await this.store.paymentsFor(r.id)).find((p) => p.status === 'paid');
    if (!paid) return false;
    return this.refundPayment(r, paid, actor);
  }

  /** Refunds one paid payment. */
  private async refundPayment(r: FrRecord, paid: FrPayment, actor: string): Promise<boolean> {
    if (!this.payments || paid.status !== 'paid') return false;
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
    if (event.type === 'pledge_saved' || event.type === 'pledge_charged' || event.type === 'pledge_failed') return this.applyPledgeEvent(event);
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
      // A payment for a request on the board is a sponsorship (the requester's own payments come after approval).
      if (r?.status === 'voting') {
        // A sponsor paid the whole price for a board request (FR7).
        if (!(await this.sponsorPaid(r, paid))) await this.refundPayment(r, paid, 'system');
        return;
      }
      const moved = r ? await this.move(r, 'paid', 'payments', `Paid ${formatCents(paid.amountCents)}`, {}) : null;
      // Paid for something that stopped being payable (cancelled, expired or already sponsored meanwhile): give it back. On a retry
      // the request may simply have moved on already (queued, building), which is no reason to refund.
      if (r && !moved && (!retry || r.status === 'cancelled' || r.status === 'expired')) await this.refundPayment(r, paid, 'system');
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
      const built = await this.move(r, 'build_ok', 'builds', `PR #${result.prNumber} opened (${formatCents(cost)} compute)`, { prNumber: result.prNumber, buildCostCents: cost });
      if (built && result.preview) await this.takePreview(built);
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
        runId = await this.builds.start({ requestId: r.id, number: r.number, spec: r.spec, tier: r.tier, capCents: cap, maxTurns: this.config.maxTurns[r.tier], timeoutMinutes: this.config.timeoutMinutes[r.tier], username: who?.username ?? null, auto: r.auto });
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
      if (this.config.autoBuild && !(await this.paused())) {
        for (const r of await this.store.list({ statuses: ['pending_veto'], limit: 1000 })) {
          if (r.vetoUntil !== null && now >= r.vetoUntil) await this.release(r, 'system', 'Veto window passed');
        }
        await this.autoQueue();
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

/** Votes needed: max(floor, ceil(share % × active voters)). */
export function thresholdFor(floor: number, sharePct: number, activeVoters: number): number {
  return Math.max(Math.max(1, Math.floor(floor)), Math.ceil((sharePct / 100) * Math.max(0, activeVoters)));
}

export function formatCents(cents: number): string {
  return cents % 100 === 0 ? `$${cents / 100}` : `$${(cents / 100).toFixed(2)}`;
}

/** Whether a status still counts as open for the player. */
export const isOpen = (status: FrStatus): boolean => !FR_CLOSED.has(status);
