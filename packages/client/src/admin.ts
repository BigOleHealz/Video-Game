import {
  FR_PUBLIC_SUMMARY_MAX, FR_PUBLIC_TITLE_MAX, FR_SPEC_MAX, FR_STATUS_LABEL, FR_TIERS, frPrice, isFrTier, type FrAdminList, type FrAdminView, type FrStatus,
  type FrTier, type FrVoter,
} from '@game/shared';
import { serverOrigin } from './server-origin';

/**
 * The owner's feature-request page (`/admin.html`, docs/FEATURE-REQUESTS.md, "Owner review"). A page of its own, so
 * none of it is in the game's download. It uses the session token the home screen saved after sign-in. Player text is
 * only ever set with textContent.
 */
const CSS = `.adm{max-width:960px;margin:0 auto;padding:24px 16px 48px}
.adm h1{font-size:26px;margin:0 0 4px}
.adm-sub{opacity:.7;margin:0 0 16px;font-size:14px}
.adm-bar{display:flex;flex-wrap:wrap;gap:8px;margin:0 0 16px}
.adm button,.adm select,.adm input,.adm textarea{font:inherit;color:#e9ece6}
.adm button{cursor:pointer;border:0;border-radius:8px;padding:8px 14px;background:rgba(255,255,255,.1)}
.adm button[aria-pressed=true]{background:#ffd27a;color:#1a1408;font-weight:700}
.adm button.go{background:#2f9e5b;color:#fff;font-weight:600}
.adm button.no{background:#c2493a;color:#fff}
.adm button:disabled{opacity:.45;cursor:default}
.adm select,.adm input,.adm textarea{background:#1b2226;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:8px 10px}
.adm textarea{width:100%;box-sizing:border-box;min-height:180px;resize:vertical;font:13px/1.45 ui-monospace,monospace}
.adm-card{background:#121a1e;border:1px solid rgba(255,255,255,.1);border-radius:12px;padding:16px;margin:0 0 14px}
.adm-top{display:flex;justify-content:space-between;gap:12px;align-items:baseline;flex-wrap:wrap}
.adm-top h2{margin:0;font-size:18px;overflow-wrap:anywhere}
.adm-pill{font-size:12px;padding:2px 9px;border-radius:999px;background:rgba(255,255,255,.12);white-space:nowrap}
.adm-pill.warn{background:rgba(224,96,79,.25);color:#ffb3a8}
.adm-pill.ok{background:rgba(110,200,120,.2);color:#b8f0bd}
.adm-who{font-size:13px;opacity:.75;margin:4px 0 10px}
.adm-cols{display:grid;grid-template-columns:1fr 1fr;gap:14px}
@media (max-width:720px){.adm-cols{grid-template-columns:1fr}}
.adm h3{font-size:13px;text-transform:uppercase;letter-spacing:.06em;opacity:.6;margin:12px 0 6px}
.adm-raw{white-space:pre-wrap;overflow-wrap:anywhere;background:#0b1013;border:1px dashed rgba(255,255,255,.18);border-radius:8px;padding:10px;font-size:14px;margin:0}
.adm-raw-note{font-size:12px;opacity:.6;margin:4px 0 0}
.adm ul{margin:0;padding-left:18px;font-size:14px}
.adm-risk li{color:#ffb3a8}
.adm-row{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin:10px 0 0}
.adm-row label{font-size:14px;display:flex;gap:6px;align-items:center}
.adm-row input[type=number]{width:110px}
.adm-row input.reason{flex:1;min-width:200px}
.adm-msg{font-size:14px;margin:8px 0 0}
.adm-msg:empty{display:none}
.adm-msg.bad{color:#ff9d8f}
.adm-msg.ok{color:#9fe0a0}
.adm details{margin-top:10px;font-size:13px;opacity:.85}
.adm a{color:#ffd27a}
.adm-empty{opacity:.65}
.adm-gate{max-width:480px;margin:80px auto;padding:0 16px;text-align:center}
.adm-pub{display:grid;gap:6px;margin:10px 0 0}
.adm-pub input{width:100%;box-sizing:border-box}
.adm-pub textarea{min-height:70px;font:14px/1.45 system-ui,sans-serif}
.adm-voters{font-size:13px}
.adm-voters li.new{color:#ffb3a8}
.adm-cluster{flex-wrap:nowrap!important;align-items:center;font-size:13px}
.adm-cluster span{flex:1;min-width:0}
.adm-cluster button{flex:none}`;

const TABS: { label: string; statuses: FrStatus[] | null }[] = [
  { label: 'Review', statuses: ['review', 'submitted', 'triaging'] },
  { label: 'Board', statuses: ['voting'] },
  { label: 'Veto window', statuses: ['pending_veto'] },
  { label: 'Awaiting payment', statuses: ['awaiting_payment'] },
  { label: 'Building', statuses: ['queued', 'building'] },
  { label: 'Built', statuses: ['built'] },
  { label: 'Failed', statuses: ['failed'] },
  { label: 'All', statuses: null },
];

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

const token = (): string | null => {
  try { return localStorage.getItem('session-token'); } catch { return null; }
};

async function api<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const res = await fetch(`${serverOrigin()}${path}`, {
    method,
    cache: 'no-store',
    headers: { authorization: `Bearer ${token() ?? ''}`, ...(body === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const json = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw Object.assign(new Error(json.error ?? `Request failed (${res.status})`), { status: res.status });
  return json as T;
}

const when = (ms: number): string => new Date(ms).toLocaleString();
const days = (ms: number): string => `${Math.max(0, Math.floor((Date.now() - ms) / 86_400_000))} days`;

function main(): void {
  const host = document.getElementById('admin')!;
  document.head.append(el('style', { textContent: CSS }));
  let tab = 0;
  let data: FrAdminList | null = null;
  const msgs = new Map<string, { text: string; kind: 'ok' | 'bad' }>();
  /** Unsaved edits per request, so a refresh doesn't wipe what the owner is typing. */
  const edits = new Map<string, { spec: string; tier: FrTier; price: string; reason: string; pr: string; pubTitle: string; pubSummary: string }>();
  /** Voters loaded for a request's open "Voters" list. */
  const voters = new Map<string, FrVoter[] | string>();
  const openVoters = new Set<string>();

  const gate = (text: string): void => {
    host.replaceChildren(el('div', { className: 'adm-gate' }, el('h1', { textContent: 'Feature requests' }), el('p', { textContent: text }), el('p', {}, el('a', { href: '/', textContent: 'Go to the home screen' }))));
  };

  const act = (r: FrAdminView, action: string, body: Record<string, unknown> = {}, done = 'Done'): void => {
    api<FrAdminView>('POST', `/api/fr/admin/${r.id}/${action}`, body).then(() => {
      msgs.set(r.id, { text: done, kind: 'ok' });
      if (action !== 'spec') edits.delete(r.id);
      void load();
    }, (error: Error) => {
      msgs.set(r.id, { text: error.message, kind: 'bad' });
      render();
    });
  };

  const card = (r: FrAdminView, owner: boolean): HTMLElement => {
    const e = edits.get(r.id) ?? { spec: r.spec ?? r.triage?.spec ?? '', tier: r.tier ?? r.triage?.tier ?? 'small', price: r.priceCents !== null ? String(r.priceCents / 100) : '', reason: '', pr: '', pubTitle: r.publicTitle ?? r.triage?.publicTitle ?? '', pubSummary: r.publicSummary ?? r.triage?.publicSummary ?? '' };
    edits.set(r.id, e);
    const verdict = r.triage ? el('span', { className: `adm-pill ${r.triage.verdict === 'ok' ? 'ok' : 'warn'}`, textContent: `triage: ${r.triage.verdict}` }) : el('span', { className: 'adm-pill', textContent: 'no triage' });
    const pills = el('span', {}, verdict, ' ', el('span', { className: 'adm-pill', textContent: FR_STATUS_LABEL[r.status] }));
    if (r.votes || r.status === 'voting') pills.append(' ', el('span', { className: 'adm-pill ok adm-votes', textContent: `${r.votes} ${r.votes === 1 ? 'vote' : 'votes'}` }));
    if (r.funding) pills.append(' ', el('span', { className: 'adm-pill', textContent: r.funding === 'community' ? 'community budget' : r.funding }));
    if (r.pledges && (r.pledges.pledgedCents || r.pledges.chargedCents || r.pledges.failedCents)) {
      const p = r.pledges;
      pills.append(' ', el('span', { className: `adm-pill ${p.failedCents ? 'warn' : 'ok'} adm-pledges`, textContent: `pledged ${frPrice(p.pledgedCents)} of ${frPrice(p.goalCents)}${p.chargedCents ? ` · charged ${frPrice(p.chargedCents)}` : ''}${p.failedCents ? ` · declined ${frPrice(p.failedCents)}` : ''}` }));
    }
    if (r.auto) pills.append(' ', el('span', { className: 'adm-pill warn', textContent: 'automatic build' }));
    if (r.reports) pills.append(' ', el('span', { className: 'adm-pill warn', textContent: `${r.reports} ${r.reports === 1 ? 'report' : 'reports'}` }));
    if (r.suspicion?.hold || r.suspicion?.clusters.length) pills.append(' ', el('span', { className: 'adm-pill warn adm-suspect', textContent: 'suspicious votes' }));
    const top = el('div', { className: 'adm-top' }, el('h2', { textContent: `#${r.number} ${r.title}` }), pills);
    const who = r.account.username
      ? `${r.account.username} · ${r.account.role ?? 'player'} · account ${r.account.createdAt ? days(r.account.createdAt) : '?'} old · ${r.account.requests} requests, ${r.account.rejected} rejected · sent ${when(r.createdAt)}`
      : `deleted account · sent ${when(r.createdAt)}`;
    const left = el('div', {},
      el('h3', { textContent: 'The player’s words (untrusted)' }),
      el('pre', { className: 'adm-raw', textContent: `${r.title}\n\nWhere: ${r.location || '(not given)'}\n\n${r.body}` }),
      el('p', { className: 'adm-raw-note', textContent: 'Never sent to the build. Only the spec on the right is.' }));
    if (r.triage) {
      left.append(el('h3', { textContent: `Triage (${r.triage.model})` }), el('ul', {}, ...r.triage.reasons.map((x) => el('li', { textContent: x }))));
      if (r.triage.riskNotes.length) left.append(el('h3', { textContent: 'Risk notes' }), el('ul', { className: 'adm-risk' }, ...r.triage.riskNotes.map((x) => el('li', { textContent: x }))));
    }
    const right = el('div', {});
    const editable = r.status === 'review' || r.status === 'voting' || r.status === 'pending_veto';
    const spec = el('textarea', { value: e.spec, maxLength: FR_SPEC_MAX, readOnly: !editable, className: 'adm-spec' });
    spec.addEventListener('input', () => { e.spec = spec.value; });
    right.append(el('h3', { textContent: editable ? 'Spec for the build (edit before approving)' : 'Approved spec' }), spec);
    if (editable) {
      const tier = el('select', { className: 'adm-tier' }, ...FR_TIERS.map((t) => el('option', { value: t, textContent: t, selected: t === e.tier })));
      tier.addEventListener('change', () => { if (isFrTier(tier.value)) e.tier = tier.value; });
      const price = el('input', { type: 'number', min: '1', step: '0.5', value: e.price, placeholder: 'tier price', className: 'adm-price' });
      price.addEventListener('input', () => { e.price = price.value; });
      const fields = (): Record<string, unknown> => ({ spec: e.spec, tier: e.tier, priceCents: e.price ? Math.round(Number(e.price) * 100) : undefined });
      const save = el('button', { type: 'button', textContent: 'Save draft' });
      save.addEventListener('click', () => act(r, 'spec', fields(), 'Draft saved'));
      const approve = el('button', { type: 'button', className: 'go adm-approve', textContent: 'Approve', disabled: !owner });
      approve.title = owner ? 'Free if their role has requests left this month, otherwise they pay the price' : 'Only the owner approves';
      approve.addEventListener('click', () => act(r, 'approve', fields(), 'Approved'));
      // In the veto window the owner edits the spec the build gets; approving isn't a step there (veto or let it go).
      right.append(el('div', { className: 'adm-row' }, el('label', {}, 'Tier ', tier), el('label', {}, 'Price $ ', price), save, ...(r.status === 'pending_veto' ? [] : [approve])));
    } else if (r.tier) {
      right.append(el('p', { className: 'adm-who', textContent: `${r.tier} · ${r.funding === 'community' ? 'community budget' : r.free ? 'free' : r.priceCents !== null ? frPrice(r.priceCents) : ''}${r.payment ? ` · payment ${r.payment.status}` : ''}${r.buildCostCents !== null ? ` · build cost ${frPrice(r.buildCostCents)}` : ''}` }));
    }
    const links = el('div', { className: 'adm-row' });
    if (r.prNumber) links.append(r.prUrl ? el('a', { href: r.prUrl, target: '_blank', rel: 'noopener', textContent: `PR #${r.prNumber}` }) : el('span', { textContent: `PR #${r.prNumber}` }));
    if (r.buildUrl) links.append(el('a', { href: r.buildUrl, target: '_blank', rel: 'noopener', textContent: 'Build runs' }));
    if (links.childElementCount) right.append(links);
    if (r.specCheck) right.append(el('h3', { textContent: `Spec check (${r.specCheck.model}): ${r.specCheck.verdict}` }), el('ul', { className: r.specCheck.verdict === 'pass' ? '' : 'adm-risk' }, ...r.specCheck.reasons.map((x) => el('li', { textContent: x }))));
    if (r.suspicion && (r.suspicion.hold || r.suspicion.clusters.length)) right.append(voteCheck(r));
    if (r.preview) right.append(el('p', { className: 'adm-row adm-preview' }, el('a', { href: r.preview.url, target: '_blank', rel: 'noopener noreferrer', textContent: 'On the preview' }), el('span', { textContent: `👍 ${r.preview.up} · 👎 ${r.preview.down} from players (advice, not a gate)` })));
    if (r.status === 'pending_veto' && r.vetoUntil) right.append(el('p', { className: 'adm-msg bad adm-veto-until', textContent: `Builds automatically at ${when(r.vetoUntil)} unless you veto it. You can edit the spec above until then.` }));
    if (r.status === 'voting') {
      right.append(el('h3', { textContent: 'On the board as' }), el('p', { className: 'adm-raw', textContent: `${r.publicTitle ?? ''}\n\n${r.publicSummary ?? ''}` }));
      if (r.votingClosesAt) right.append(el('p', { className: 'adm-raw-note', textContent: `Voting closes ${when(r.votingClosesAt)}` }));
    } else if (r.status === 'review' && data?.board && owner) {
      const t = el('input', { type: 'text', maxLength: FR_PUBLIC_TITLE_MAX, value: e.pubTitle, placeholder: 'Public title', className: 'adm-pub-title' });
      t.addEventListener('input', () => { e.pubTitle = t.value; });
      const sm = el('textarea', { maxLength: FR_PUBLIC_SUMMARY_MAX, value: e.pubSummary, placeholder: 'Public summary (players see this, never the request)', className: 'adm-pub-summary' });
      sm.addEventListener('input', () => { e.pubSummary = sm.value; });
      const open = el('button', { type: 'button', className: 'go adm-open-voting', textContent: 'Open for voting' });
      open.addEventListener('click', () => act(r, 'open-voting', { publicTitle: e.pubTitle, publicSummary: e.pubSummary }, 'On the board'));
      right.append(el('h3', { textContent: 'Public board text' }), el('div', { className: 'adm-pub' }, t, sm, el('div', {}, open)));
    }

    const reason = el('input', { type: 'text', placeholder: 'Reason the player will see', value: e.reason, className: 'reason adm-reason' });
    reason.addEventListener('input', () => { e.reason = reason.value; });
    const row = el('div', { className: 'adm-row' });
    if (owner && r.status === 'pending_veto') {
      const veto = el('button', { type: 'button', className: 'no adm-veto', textContent: 'Veto' });
      veto.addEventListener('click', () => act(r, 'veto', { reason: e.reason }, 'Vetoed'));
      const release = el('button', { type: 'button', className: 'go adm-release', textContent: 'Start the build now' });
      release.addEventListener('click', () => act(r, 'release', {}, 'Queued'));
      row.append(reason, veto, release);
    }
    if (r.status === 'voting' || r.status === 'pending_veto') {
      const hide = el('button', { type: 'button', className: 'adm-hide', textContent: 'Hide from board' });
      hide.addEventListener('click', () => act(r, 'hide', { reason: e.reason }, 'Hidden: back in review'));
      row.append(hide);
    }
    if (['review', 'submitted', 'triaging', 'voting', 'awaiting_payment'].includes(r.status) && !(owner && r.status === 'pending_veto')) {
      const reject = el('button', { type: 'button', className: 'no adm-reject', textContent: 'Reject' });
      reject.addEventListener('click', () => act(r, 'reject', { reason: e.reason }, 'Rejected'));
      row.append(reason, reject);
    }
    if (owner && r.status === 'built') {
      const ship = el('button', { type: 'button', className: 'go adm-ship', textContent: 'Shipped (merged)' });
      ship.addEventListener('click', () => act(r, 'ship', {}, 'Marked shipped'));
      const back = el('button', { type: 'button', className: 'no', textContent: 'Reject result and refund' });
      back.addEventListener('click', () => act(r, 'reject-result', { reason: e.reason }, 'Rejected and refunded'));
      row.append(ship, reason, back);
    }
    if (owner && (r.status === 'queued' || r.status === 'failed')) {
      const pr = el('input', { type: 'number', min: '1', placeholder: 'PR #', value: e.pr });
      pr.addEventListener('input', () => { e.pr = pr.value; });
      const built = el('button', { type: 'button', textContent: 'Mark built (manual)' });
      built.addEventListener('click', () => act(r, 'built', { prNumber: Number(e.pr) }, 'Marked built'));
      row.append(pr, built);
    }
    if (owner && r.status === 'failed') {
      const retry = el('button', { type: 'button', textContent: 'Retry build' });
      retry.addEventListener('click', () => act(r, 'retry', {}, 'Queued again'));
      row.append(retry);
    }
    if (owner && r.payment?.status === 'paid' && r.status !== 'shipped') {
      const refund = el('button', { type: 'button', className: 'no', textContent: `Refund ${frPrice(r.payment.amountCents)}` });
      refund.addEventListener('click', () => act(r, 'refund', {}, 'Refunded'));
      row.append(refund);
    }
    const m = msgs.get(r.id);
    const log = el('details', {}, el('summary', { textContent: `History (${r.events.length})` }), el('ul', {}, ...r.events.map((ev) => el('li', { textContent: `${when(ev.at)} · ${ev.actor.length > 20 ? ev.actor.slice(0, 8) : ev.actor} · ${ev.from ?? '—'} → ${ev.to}${ev.note ? ` · ${ev.note}` : ''}` }))));
    const node = el('div', { className: 'adm-card' }, top, el('div', { className: 'adm-who', textContent: who }), el('div', { className: 'adm-cols' }, left, right));
    node.dataset.id = r.id;
    if (row.childElementCount) node.append(row);
    node.append(el('div', { className: `adm-msg ${m?.kind ?? ''}`, textContent: m?.text ?? '' }), log);
    if (r.votes > 0) node.append(voterList(r));
    return node;
  };

  /** FR11: the velocity hold and vote clusters, each cluster with a one-click void (logged). */
  const voteCheck = (r: FrAdminView): HTMLElement => {
    const s = r.suspicion!;
    const box = el('div', { className: 'adm-vote-check' }, el('h3', { textContent: 'Vote check' }),
      el('p', { className: 'adm-raw-note', textContent: `${s.fresh} of ${s.live} live votes from accounts under 14 days old · at most ${s.burst} within an hour` }));
    if (s.hold) box.append(el('ul', { className: 'adm-risk' }, el('li', { textContent: `Kept from building automatically: ${s.hold}` })));
    for (const c of s.clusters) {
      const b = el('button', { type: 'button', textContent: 'Void these votes' });
      b.addEventListener('click', () => {
        b.disabled = true;
        voters.delete(r.id);
        act(r, 'void', { kind: c.kind, key: c.key }, `Voided the ${c.kind === 'ip' ? 'IP' : 'install'} cluster’s votes`);
      });
      box.append(el('div', { className: 'adm-row adm-cluster' }, el('span', { textContent: `${c.accounts} accounts voted from one ${c.kind === 'ip' ? 'IP address' : 'browser install'} (${c.key})` }), b));
    }
    return box;
  };

  /** Who voted, with account age and play time; accounts under 14 days old stand out (a cluster of them is suspicious). */
  const voterList = (r: FrAdminView): HTMLElement => {
    const d = el('details', { className: 'adm-voters' }, el('summary', { textContent: `Voters (${r.votes})` }));
    d.open = openVoters.has(r.id);
    const got = voters.get(r.id);
    if (typeof got === 'string') d.append(el('p', { textContent: got }));
    else if (got) d.append(el('ul', {}, ...got.map((v) => el('li', {
      className: v.createdAt !== null && Date.now() - v.createdAt < 14 * 86_400_000 ? 'new' : '',
      textContent: `${v.username ?? 'deleted account'} · account ${v.createdAt ? days(v.createdAt) : '?'} old · ${Math.floor(v.secondsPlayed / 3600)} h ${Math.floor((v.secondsPlayed % 3600) / 60)} min played · voted ${when(v.votedAt)}${v.ipCluster ? ` · IP ${v.ipCluster}` : ''}${v.installCluster ? ` · install ${v.installCluster}` : ''}${v.voided ? ' · voided' : ''}`,
    }))));
    d.addEventListener('toggle', () => {
      // Closing forgets the list, so opening it again fetches fresh votes; a redraw re-opening it doesn't refetch.
      if (!d.open) { openVoters.delete(r.id); voters.delete(r.id); return; }
      openVoters.add(r.id);
      if (voters.has(r.id)) return;
      voters.set(r.id, 'Loading…');
      api<{ voters: FrVoter[] }>('GET', `/api/fr/admin/votes/${r.id}`).then((x) => { voters.set(r.id, x.voters); render(); }, (error: Error) => { voters.set(r.id, error.message); render(); });
    });
    return d;
  };

  /** The automatic queue: on or off, the owner's pause toggle, the threshold and the budgets. */
  const autoBar = (a: NonNullable<FrAdminList['auto']>, owner: boolean): HTMLElement => {
    const state = !a.enabled ? 'Automatic builds are off (FR_AUTO_BUILD): votes only rank this queue.' : a.paused ? 'Automatic builds are PAUSED.' : 'Automatic builds are on.';
    const line = `${state} Threshold ${a.threshold} ${a.threshold === 1 ? 'vote' : 'votes'} (${a.activeVoters} active voters) · community budget ${frPrice(a.communitySpentCents)} of ${frPrice(a.communityBudgetCents)} this month · ${a.autoBuildsThisWeek} of ${a.autoBuildsPerWeek} automatic builds this week · ${a.vetoHours} h veto window`;
    const node = el('div', { className: 'adm-card adm-auto' }, el('p', { className: 'adm-sub', textContent: line }));
    if (owner && a.enabled) {
      const toggle = el('button', { type: 'button', className: a.paused ? 'go adm-pause' : 'no adm-pause', textContent: a.paused ? 'Resume automatic builds' : 'Pause automatic builds' });
      toggle.addEventListener('click', () => {
        toggle.disabled = true;
        api('POST', '/api/fr/admin/auto-build', { paused: !a.paused }).then(() => void load(), (error: Error) => { toggle.textContent = error.message; });
      });
      node.append(toggle);
    }
    return node;
  };

  const roles = (): HTMLElement => {
    const name = el('input', { type: 'text', placeholder: 'username' });
    const role = el('select', {}, ...['player', 'tester', 'admin'].map((x) => el('option', { value: x, textContent: x })));
    const go = el('button', { type: 'button', textContent: 'Set role' });
    const msg = el('div', { className: 'adm-msg' });
    go.addEventListener('click', () => {
      api('POST', '/api/admin/role', { username: name.value.trim(), role: role.value }).then(() => {
        msg.className = 'adm-msg ok';
        msg.textContent = `${name.value.trim()} is now ${role.value}. Testers get 5 free requests a month, admins 10.`;
      }, (error: Error) => { msg.className = 'adm-msg bad'; msg.textContent = error.message; });
    });
    return el('div', { className: 'adm-card' }, el('h3', { textContent: 'Roles (revoke = set back to player)' }), el('div', { className: 'adm-row' }, name, role, go), msg);
  };

  const render = (): void => {
    if (!data) return;
    const statuses = TABS[tab]!.statuses;
    const shown = data.requests.filter((r) => !statuses || statuses.includes(r.status));
    // The board ranks the owner's queue: most votes first.
    if (statuses?.includes('voting')) shown.sort((a, b) => b.votes - a.votes || a.createdAt - b.createdAt);
    const bar = el('div', { className: 'adm-bar' }, ...TABS.map((t, i) => {
      const count = data!.requests.filter((r) => !t.statuses || t.statuses.includes(r.status)).length;
      const b = el('button', { type: 'button', textContent: `${t.label} (${count})` });
      b.setAttribute('aria-pressed', String(i === tab));
      b.addEventListener('click', () => { tab = i; render(); });
      return b;
    }));
    const s = data.services;
    const sub = `Build spend this month ${frPrice(data.monthSpendCents)} of ${frPrice(data.monthBudgetCents)} · triage ${s.triage} · payments ${s.payments} · builds ${s.builds}`;
    host.replaceChildren(el('div', { className: 'adm' },
      el('h1', { textContent: 'Feature requests' }), el('p', { className: 'adm-sub', textContent: sub }), ...(data.auto ? [autoBar(data.auto, data.owner)] : []), bar,
      ...(shown.length ? shown.map((r) => card(r, data!.owner)) : [el('p', { className: 'adm-empty', textContent: 'Nothing here.' })]),
      ...(data.owner ? [roles()] : [])));
  };

  const load = async (): Promise<void> => {
    if (!token()) return gate('Sign in with the owner or an admin account on the home screen first, then come back here.');
    try {
      data = await api<FrAdminList>('GET', '/api/fr/admin');
    } catch (error) {
      const status = (error as { status?: number }).status;
      return gate(status === 404 ? 'Feature requests are off on this server (FEATURE_REQUESTS is not set).' : status === 401 ? 'Your sign-in has lapsed. Sign in again on the home screen.' : status === 403 ? 'This page is for the owner and admins.' : (error as Error).message);
    }
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
    if (!typing) render();
  };

  void load();
  window.setInterval(() => void load(), 15_000);
}

main();
