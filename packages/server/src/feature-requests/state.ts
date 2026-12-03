import type { FrStatus } from '@game/shared';

/** Everything that can happen to a request (docs/FEATURE-REQUESTS.md, "Request lifecycle"). */
export type FrAction =
  | 'triage_start'
  | 'triaged'
  | 'approve_paid'
  | 'approve_free'
  | 'reject'
  | 'cancel'
  | 'expire'
  | 'paid'
  | 'dispatch'
  | 'build_ok'
  | 'build_fail'
  | 'mark_built'
  | 'ship'
  | 'reject_result'
  | 'retry';

/** From state → to state, per action. Anything not listed is refused. */
const TRANSITIONS: Readonly<Record<FrAction, Partial<Record<FrStatus, FrStatus>>>> = {
  triage_start: { submitted: 'triaging' },
  // Triage done, failed, or off: the request waits for the owner either way.
  triaged: { submitted: 'review', triaging: 'review' },
  approve_paid: { review: 'awaiting_payment' },
  approve_free: { review: 'queued' },
  // The owner can still say no before any money or build is spent.
  reject: { submitted: 'rejected', triaging: 'rejected', review: 'rejected', awaiting_payment: 'rejected' },
  cancel: { submitted: 'cancelled', triaging: 'cancelled', review: 'cancelled', awaiting_payment: 'cancelled' },
  expire: { awaiting_payment: 'expired' },
  paid: { awaiting_payment: 'queued' },
  dispatch: { queued: 'building' },
  build_ok: { building: 'built' },
  build_fail: { building: 'failed' },
  // Manual builds (no build runner): the owner built it some other way and opened the PR.
  mark_built: { queued: 'built', failed: 'built' },
  ship: { built: 'shipped' },
  reject_result: { built: 'failed' },
  retry: { failed: 'queued' },
};

/** The state `action` moves a request in `from` to, or null when the lifecycle doesn't allow it. */
export function nextState(from: FrStatus, action: FrAction): FrStatus | null {
  return TRANSITIONS[action][from] ?? null;
}
