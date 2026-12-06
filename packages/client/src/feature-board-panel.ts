import { FR_BOARD_SORTS, FR_REPORT_LABEL, FR_REPORT_REASONS, FR_STATUS_LABEL, type FrBoard, type FrBoardItem, type FrBoardSort } from '@game/shared';
import type { AccountClient } from './account';

/**
 * The public feature-request board (docs/FEATURE-REQUESTS.md, Part 2, FR6): requests other players sent, shown by
 * their triage-written public title and summary (never the player's own words), with votes and a report button. A
 * panel over the home screen whose code loads only when it opens. Text from the server is only set with textContent.
 */
const CSS = `.frb{position:fixed;inset:0;z-index:40;background:rgba(5,7,9,.97);overflow-y:auto;-webkit-overflow-scrolling:touch;font:15px/1.45 system-ui,sans-serif;color:#f2f4f0}
.frb-in{max-width:620px;margin:0 auto;padding:calc(env(safe-area-inset-top) + 20px) 14px calc(env(safe-area-inset-bottom) + 32px)}
.frb-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 6px}
.frb h2{margin:0;font-size:22px}
.frb button{font:inherit;cursor:pointer;border:0;border-radius:10px;padding:10px 14px;color:#f2f4f0;background:rgba(255,255,255,.1)}
.frb button:disabled{opacity:.45;cursor:default}
.frb-close{min-width:44px;min-height:44px;font-size:20px;line-height:1}
.frb-sub{margin:0 0 12px;font-size:14px;opacity:.75}
.frb-note{margin:0 0 12px;padding:8px 12px;border-radius:10px;background:rgba(255,210,122,.12);color:#ffe2a8;font-size:14px}
.frb-tabs{display:flex;gap:6px;margin:0 0 12px;overflow-x:auto;scrollbar-width:none}
.frb-tabs button{flex:none;min-height:40px;padding:8px 14px;font-size:14px}
.frb-tabs button[aria-pressed=true]{background:#ffd27a;color:#1a1408;font-weight:700}
.frb-item{display:flex;gap:12px;align-items:flex-start;background:#121a1e;border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:12px;margin:0 0 10px}
.frb-vote{flex:none;display:flex;flex-direction:column;align-items:center;justify-content:center;width:58px;min-height:58px;padding:6px 0!important;font-variant-numeric:tabular-nums}
.frb-vote .arrow{font-size:14px;line-height:1}
.frb-vote b{font-size:18px;line-height:1.2}
.frb-vote.on{background:#ffd27a!important;color:#1a1408!important}
.frb-vote.static{background:rgba(255,255,255,.06)!important;cursor:default}
.frb-body{flex:1;min-width:0}
.frb-title{display:flex;align-items:baseline;gap:8px;flex-wrap:wrap}
.frb-title b{font-size:16px;overflow-wrap:anywhere}
.frb-pill{font-size:12px;padding:1px 8px;border-radius:999px;background:rgba(255,255,255,.1);white-space:nowrap}
.frb-pill.mine{background:rgba(110,200,120,.2);color:#b8f0bd}
.frb-body p{margin:6px 0 0;font-size:14px;opacity:.88;overflow-wrap:anywhere}
.frb-meta{display:flex;flex-wrap:wrap;gap:4px 12px;align-items:center;margin-top:6px;font-size:12px;opacity:.65}
.frb-meta button{padding:4px 0;background:none!important;color:#ffd27a;font-size:12px;text-decoration:underline}
.frb-report{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}
.frb-report select{font:inherit;font-size:14px;color:#f2f4f0;background:#1b2226;border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:8px 10px;min-height:40px;max-width:100%}
.frb-msg{margin-top:6px;font-size:13px}
.frb-msg:empty{display:none}
.frb-msg.ok{color:#9fe0a0}
.frb-msg.bad{color:#ff9d8f}
.frb-empty{opacity:.65;font-size:14px;padding:12px 2px}`;

const TAB_LABEL: Record<FrBoardSort, string> = { top: 'Top', new: 'New', building: 'Building', shipped: 'Shipped' };
const POLL_MS = 20_000;
const INSTALL_KEY = 'install-id';

/** This browser's install id: random, kept in localStorage, sent with votes so the owner can spot one device voting from many accounts. */
export function installId(): string | null {
  try {
    let id = localStorage.getItem(INSTALL_KEY);
    if (!id || !/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
      id = (crypto.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');
      localStorage.setItem(INSTALL_KEY, id);
    }
    return id;
  } catch {
    return null;
  }
}

/** "Closes in 12 days" / "Closes today". */
export function closesIn(closesAt: number | null, now = Date.now()): string {
  if (closesAt === null) return '';
  const days = Math.ceil((closesAt - now) / 86_400_000);
  return days <= 0 ? 'Closes today' : days === 1 ? 'Closes tomorrow' : `Closes in ${days} days`;
}

/** The line under the tabs: how many votes the viewer has left, or why they can't vote. */
export function voteLine(board: Pick<FrBoard, 'canVote' | 'whyNot' | 'votesLeft' | 'votesPerAccount'>): string {
  if (!board.canVote) return board.whyNot ?? 'You can’t vote right now.';
  return `You have ${board.votesLeft} of ${board.votesPerAccount} votes left. A vote comes back when its request ships or closes.`;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** Opens the board. Returns a function that closes it. */
export function openFeatureBoard(client: AccountClient, onClose: () => void = () => {}): () => void {
  const style = el('style', { textContent: CSS });
  const root = el('div', { className: 'frb' });
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Feature request board');
  const inner = el('div', { className: 'frb-in' });
  root.append(inner);
  let sort: FrBoardSort = 'top';
  let board: FrBoard | null = null;
  let error = '';
  let timer = 0;
  let closed = false;
  /** Which item has its report form open, and per-item messages. */
  let reporting: string | null = null;
  const msgs = new Map<string, { text: string; kind: 'ok' | 'bad' }>();

  const close = (): void => {
    if (closed) return;
    closed = true;
    clearTimeout(timer);
    document.removeEventListener('keydown', onKey);
    root.remove();
    style.remove();
    onClose();
  };
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };

  const voteButton = (item: FrBoardItem): HTMLButtonElement => {
    const live = item.status === 'voting';
    const b = el('button', { type: 'button', className: `frb-vote${item.voted ? ' on' : ''}${live ? '' : ' static'}` }, el('span', { className: 'arrow', textContent: '▲' }), el('b', { textContent: String(item.votes) }));
    b.setAttribute('aria-label', live ? (item.voted ? `Take back your vote (${item.votes} votes)` : `Vote (${item.votes} votes)`) : `${item.votes} votes`);
    b.setAttribute('aria-pressed', String(item.voted));
    if (!live) { b.disabled = true; return b; }
    b.disabled = !board?.canVote || (!item.voted && (board?.votesLeft ?? 0) <= 0);
    b.addEventListener('click', () => {
      b.disabled = true;
      client.api<{ votes: number; voted: boolean; votesLeft: number }>(item.voted ? 'DELETE' : 'POST', `/api/fr/${item.id}/vote`, item.voted ? undefined : { installId: installId() }).then((r) => {
        item.votes = r.votes;
        item.voted = r.voted;
        if (board) board.votesLeft = r.votesLeft;
        msgs.delete(item.id);
        render();
      }, (e: unknown) => {
        msgs.set(item.id, { text: e instanceof Error ? e.message : 'Couldn’t vote', kind: 'bad' });
        render();
      });
    });
    return b;
  };

  const reportForm = (item: FrBoardItem): HTMLElement => {
    const select = el('select', {}, el('option', { value: '', textContent: 'Why are you reporting it?' }), ...FR_REPORT_REASONS.map((r) => el('option', { value: r, textContent: FR_REPORT_LABEL[r] })));
    select.setAttribute('aria-label', 'Report reason');
    const send = el('button', { type: 'button', textContent: 'Send report', disabled: true });
    select.addEventListener('change', () => { send.disabled = !select.value; });
    send.addEventListener('click', () => {
      send.disabled = true;
      client.api<{ reported: boolean }>('POST', `/api/fr/${item.id}/report`, { reason: select.value }).then(() => {
        item.reported = true;
        reporting = null;
        msgs.set(item.id, { text: 'Thanks. The owner will take a look.', kind: 'ok' });
        render();
      }, (e: unknown) => {
        msgs.set(item.id, { text: e instanceof Error ? e.message : 'Couldn’t send the report', kind: 'bad' });
        render();
      });
    });
    const cancel = el('button', { type: 'button', textContent: 'Cancel' });
    cancel.addEventListener('click', () => { reporting = null; render(); });
    return el('div', { className: 'frb-report' }, select, send, cancel);
  };

  const row = (item: FrBoardItem): HTMLElement => {
    const title = el('div', { className: 'frb-title' }, el('b', { textContent: item.title }));
    if (item.mine) title.append(el('span', { className: 'frb-pill mine', textContent: 'Yours' }));
    if (item.tier) title.append(el('span', { className: 'frb-pill', textContent: item.tier }));
    const meta = el('div', { className: 'frb-meta' }, el('span', { textContent: `#${item.number}` }));
    if (item.status === 'voting') meta.append(el('span', { textContent: closesIn(item.closesAt) }));
    else meta.append(el('span', { textContent: FR_STATUS_LABEL[item.status] }));
    if (board?.signedIn && item.status === 'voting' && !item.mine) {
      if (item.reported) meta.append(el('span', { textContent: 'Reported' }));
      else {
        const report = el('button', { type: 'button', className: 'frb-report-open', textContent: 'Report' });
        report.addEventListener('click', () => { reporting = reporting === item.id ? null : item.id; render(); });
        meta.append(report);
      }
    }
    const body = el('div', { className: 'frb-body' }, title, el('p', { textContent: item.summary }), meta);
    if (reporting === item.id) body.append(reportForm(item));
    const m = msgs.get(item.id);
    if (m) body.append(el('div', { className: `frb-msg ${m.kind}`, textContent: m.text }));
    const node = el('div', { className: 'frb-item' }, voteButton(item), body);
    node.dataset.id = item.id;
    node.dataset.status = item.status;
    return node;
  };

  const render = (): void => {
    if (closed) return;
    const closeBtn = el('button', { type: 'button', className: 'frb-close', textContent: '×' });
    closeBtn.setAttribute('aria-label', 'Close');
    closeBtn.addEventListener('click', close);
    const tabs = el('div', { className: 'frb-tabs' }, ...FR_BOARD_SORTS.map((s) => {
      const b = el('button', { type: 'button', textContent: TAB_LABEL[s] });
      b.dataset.sort = s;
      b.setAttribute('aria-pressed', String(s === sort));
      b.addEventListener('click', () => { if (sort !== s) { sort = s; board = null; reporting = null; render(); void load(); } });
      return b;
    }));
    const list = el('div', { className: 'frb-list' });
    if (error && !board) list.append(el('div', { className: 'frb-empty', textContent: error }));
    else if (!board) list.append(el('div', { className: 'frb-empty', textContent: 'Loading…' }));
    else if (!board.items.length) list.append(el('div', { className: 'frb-empty', textContent: sort === 'shipped' ? 'Nothing shipped from the board yet.' : sort === 'building' ? 'Nothing is being built right now.' : 'No requests on the board yet. Send one from Request a feature.' }));
    else for (const item of board.items) list.append(row(item));
    inner.replaceChildren(
      el('div', { className: 'frb-head' }, el('h2', { textContent: 'Feature board' }), closeBtn),
      el('p', { className: 'frb-sub', textContent: 'Ideas from players, in the game’s words. Vote for the ones you want; the most wanted go to the owner first.' }),
      tabs,
      ...(board ? [el('p', { className: 'frb-note', textContent: voteLine(board) })] : []),
      list);
  };

  const load = async (): Promise<void> => {
    clearTimeout(timer);
    const asked = sort;
    try {
      const next = await client.publicApi<FrBoard>(`/api/fr/board?sort=${asked}`);
      if (asked !== sort) return;
      board = next;
      error = '';
    } catch (e) {
      error = e instanceof Error ? e.message : 'Couldn’t load the board';
    }
    if (closed) return;
    // Don't redraw under an open report form.
    if (!reporting) render();
    timer = window.setTimeout(() => void load(), POLL_MS);
  };

  document.head.append(style);
  document.body.append(root);
  document.addEventListener('keydown', onKey);
  render();
  void load();
  return close;
}
