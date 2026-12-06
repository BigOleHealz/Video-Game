import {
  FR_BODY_MAX, FR_LOCATION_MAX, FR_STATUS_LABEL, FR_TITLE_MAX, frPrice, type FrPlayerList, type FrPlayerView,
} from '@game/shared';
import type { AccountClient } from './account';

/**
 * Player feature requests (docs/FEATURE-REQUESTS.md, "Player UI"): a panel over the home screen with the request form
 * and the player's own requests (status, price, Pay, Cancel). Its code loads only when it opens. Player text is only
 * ever set with textContent.
 */
const CSS = `.frq{position:fixed;inset:0;z-index:40;background:rgba(5,7,9,.9);overflow-y:auto;-webkit-overflow-scrolling:touch;font:15px/1.45 system-ui,sans-serif;color:#f2f4f0}
.frq-in{max-width:520px;margin:0 auto;padding:calc(env(safe-area-inset-top) + 24px) 16px calc(env(safe-area-inset-bottom) + 32px)}
.frq-card{background:#121a1e;border:1px solid rgba(255,255,255,.1);border-radius:14px;padding:16px;margin:0 0 14px}
.frq-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 10px}
.frq h2{margin:0;font-size:22px}
.frq h3{margin:0 0 8px;font-size:16px}
.frq button{font:inherit;cursor:pointer;border:0;border-radius:10px;padding:10px 16px}
.frq-close{background:rgba(255,255,255,.1);color:#f2f4f0;min-width:44px;min-height:44px;font-size:20px;line-height:1}
.frq-cost{margin:0 0 12px;padding:8px 12px;border-radius:10px;background:rgba(255,210,122,.12);color:#ffe2a8;font-size:14px}
.frq label{display:block;margin:0 0 10px;font-size:14px}
.frq label>span.frq-label{display:flex;justify-content:space-between;opacity:.85;margin:0 0 4px}
.frq input[type=text],.frq textarea{box-sizing:border-box;width:100%;font:inherit;color:#f2f4f0;background:#1b2226;border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:10px 12px}
.frq textarea{min-height:120px;resize:vertical}
.frq-count{font-variant-numeric:tabular-nums;opacity:.6}
.frq-policy{font-size:13px;opacity:.7;margin:0 0 12px}
.frq-policy a,.frq-terms a{color:#ffd27a}
.frq-send{background:#ffd27a;color:#1a1408;font-weight:700;width:100%}
.frq-send:disabled,.frq-pay:disabled{opacity:.45;cursor:default}
.frq-msg{margin:8px 0 0;font-size:14px}
.frq-msg:empty{display:none}
.frq-msg.ok{color:#9fe0a0}
.frq-msg.bad{color:#ff9d8f}
.frq-empty{opacity:.65;font-size:14px}
.frq-item{border-top:1px solid rgba(255,255,255,.08);padding:12px 0}
.frq-item:first-of-type{border-top:0;padding-top:0}
.frq-item.focus{outline:2px solid #ffd27a;outline-offset:6px;border-radius:6px}
.frq-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px}
.frq-row b{font-size:15px;overflow-wrap:anywhere}
.frq-status{flex:none;font-size:12px;padding:2px 9px;border-radius:999px;background:rgba(255,255,255,.1)}
.frq-status.good{background:rgba(110,200,120,.2);color:#b8f0bd}
.frq-status.wait{background:rgba(255,210,122,.18);color:#ffe2a8}
.frq-status.bad{background:rgba(224,96,79,.2);color:#ffb3a8}
.frq-item p{margin:6px 0 0;font-size:14px;opacity:.85;overflow-wrap:anywhere}
.frq-item small{display:block;opacity:.6;font-size:12px;margin-top:4px}
.frq-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:10px}
.frq-pay{background:#2b6ef2;color:#fff;font-weight:600}
.frq-cancel{background:rgba(255,255,255,.1);color:#f2f4f0}
.frq label.frq-terms{display:flex;gap:8px;align-items:flex-start;font-size:13px;margin:8px 0 0;opacity:.9}
.frq-terms input{margin-top:3px;width:18px;height:18px;flex:none}`;

const GOOD = new Set(['shipped', 'built', 'building', 'queued']);
const WAIT = new Set(['awaiting_payment', 'review', 'submitted', 'triaging', 'voting', 'pending_veto']);
const CANCELLABLE = new Set(['submitted', 'triaging', 'review', 'voting', 'awaiting_payment']);
const POLL_MS = 10_000;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** The cost line over the form. */
export function costLine(list: Pick<FrPlayerList, 'freeLeft' | 'freePerMonth' | 'paid' | 'prices'>): string {
  if (list.freeLeft === null) return 'Your requests are free.';
  const prices = list.prices.map((p) => p.priceCents);
  const range = prices.length ? `${frPrice(Math.min(...prices))} to ${frPrice(Math.max(...prices))}` : '';
  const paid = list.paid ? `Paid requests cost ${range}, priced after review.` : 'Paid requests open soon: you can still send one, and pay once it’s approved.';
  if (list.freeLeft > 0) return `Free: ${list.freeLeft} of ${list.freePerMonth} left this month. After that, ${paid.charAt(0).toLowerCase()}${paid.slice(1)}`;
  return paid;
}

/** What a request's row says under its title. */
export function statusDetail(r: FrPlayerView, paidOpen: boolean): string {
  switch (r.status) {
    case 'awaiting_payment': return r.priceCents === null ? '' : paidOpen ? `Approved for ${frPrice(r.priceCents)}. It’s built once you pay.` : `Approved for ${frPrice(r.priceCents)}. Payments open soon.`;
    case 'queued': return r.free ? 'Approved, free. Waiting for a build slot.' : r.paid ? 'Paid. Waiting for a build slot.' : 'Approved. Waiting for a build slot.';
    case 'pending_veto': return `Won the vote with ${r.votes} ${r.votes === 1 ? 'vote' : 'votes'}. It builds once the owner has had a day to look.`;
    case 'building': return 'Claude is building it now.';
    case 'built': return 'Built. The owner is checking it before it goes live.';
    case 'shipped': return 'Live in the game. Thanks!';
    case 'failed': return r.refunded ? 'It couldn’t be built. Your payment was refunded.' : 'It couldn’t be built this time.';
    case 'expired': return 'It wasn’t paid within 7 days.';
    case 'review': case 'submitted': case 'triaging': return 'The owner reviews every request.';
    case 'voting': return `On the feature board with ${r.votes} ${r.votes === 1 ? 'vote' : 'votes'}. Other players see the summary above, not your words.`;
    case 'closed': return `Voting closed with ${r.votes} ${r.votes === 1 ? 'vote' : 'votes'}. You can send it again.`;
    default: return '';
  }
}

/**
 * Opens the panel. `focus`: a request to scroll to and watch (after coming back from checkout). Returns a function
 * that closes it.
 */
export function openFeatureRequests(client: AccountClient, focus: string | null = null, onClose: () => void = () => {}): () => void {
  const style = el('style', { textContent: CSS });
  const root = el('div', { className: 'frq' });
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Request a feature');
  const inner = el('div', { className: 'frq-in' });
  root.append(inner);
  let list: FrPlayerList | null = null;
  let timer = 0;
  let closed = false;
  let watching = focus;
  let watchUntil = focus ? Date.now() + 60_000 : 0;
  const draft = { title: '', body: '', location: '' };
  let formMsg: { text: string; kind: '' | 'ok' | 'bad' } = { text: '', kind: '' };
  const rowMsgs = new Map<string, { text: string; kind: '' | 'ok' | 'bad' }>();
  const accepted = new Set<string>();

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

  const counted = (label: string, field: HTMLInputElement | HTMLTextAreaElement, max: number): HTMLLabelElement => {
    const count = el('span', { className: 'frq-count' });
    const update = (): void => { count.textContent = `${field.value.length}/${max}`; };
    field.addEventListener('input', update);
    update();
    return el('label', {}, el('span', { className: 'frq-label' }, label, count), field);
  };

  const form = (): HTMLElement => {
    const title = el('input', { type: 'text', maxLength: FR_TITLE_MAX, value: draft.title, placeholder: 'A fishing pier on Harbor Key', className: 'frq-title' });
    const body = el('textarea', { maxLength: FR_BODY_MAX, value: draft.body, placeholder: 'What it does and how it plays…', className: 'frq-body' });
    const location = el('input', { type: 'text', maxLength: FR_LOCATION_MAX, value: draft.location, placeholder: 'Optional', className: 'frq-where' });
    for (const [field, key] of [[title, 'title'], [body, 'body'], [location, 'location']] as const) field.addEventListener('input', () => { draft[key] = field.value; });
    const send = el('button', { type: 'submit', className: 'frq-send', textContent: 'Send request' });
    const blocked = list?.blocked ?? null;
    send.disabled = blocked !== null || list === null;
    const msg = el('div', { className: `frq-msg ${blocked ? 'bad' : formMsg.kind}`, textContent: blocked ?? formMsg.text });
    const f = el('form', { className: 'frq-card' },
      el('div', { className: 'frq-head' }, el('h2', { textContent: 'Request a feature' }), closeButton()),
      el('p', { className: 'frq-cost', textContent: list ? costLine(list) : 'Loading…' }),
      counted('Title', title, FR_TITLE_MAX),
      counted('What should it do?', body, FR_BODY_MAX),
      counted('Where in the game?', location, FR_LOCATION_MAX),
      el('p', { className: 'frq-policy' }, 'Every request is read by the owner. No real people or brands, nothing aimed at other players, and nothing that gives one account an advantage. A built feature joins the game for everyone. ', el('a', { href: '/terms-of-sale.html', target: '_blank', rel: 'noopener', textContent: 'Rules and terms' })),
      send, msg);
    f.addEventListener('submit', (e) => {
      e.preventDefault();
      send.disabled = true;
      client.api<FrPlayerView>('POST', '/api/fr', { title: draft.title, body: draft.body, location: draft.location }).then((r) => {
        draft.title = draft.body = draft.location = '';
        formMsg = { text: `Sent as #${r.number}. You’ll see its progress below.`, kind: 'ok' };
        void load();
      }, (error: unknown) => {
        formMsg = { text: error instanceof Error ? error.message : 'Couldn’t send it', kind: 'bad' };
        render();
      });
    });
    return f;
  };

  const closeButton = (): HTMLButtonElement => {
    const b = el('button', { type: 'button', className: 'frq-close', textContent: '×' });
    b.setAttribute('aria-label', 'Close');
    b.addEventListener('click', close);
    return b;
  };

  const row = (r: FrPlayerView): HTMLElement => {
    const kind = GOOD.has(r.status) ? 'good' : WAIT.has(r.status) ? 'wait' : 'bad';
    const confirming = watching === r.id && r.status === 'awaiting_payment' && Date.now() < watchUntil;
    const item = el('div', { className: `frq-item${focus === r.id ? ' focus' : ''}` },
      el('div', { className: 'frq-row' }, el('b', { textContent: `#${r.number} ${r.title}` }), el('span', { className: `frq-status ${kind}`, textContent: confirming ? 'Confirming payment…' : FR_STATUS_LABEL[r.status] })));
    item.dataset.id = r.id;
    item.dataset.status = r.status;
    if (r.summary) item.append(el('p', { textContent: r.summary }));
    if (r.rejectReason && (r.status === 'rejected' || r.status === 'failed')) item.append(el('p', { textContent: `From the owner: ${r.rejectReason}` }));
    const detail = statusDetail(r, list?.paid ?? false);
    if (detail) item.append(el('small', { textContent: detail }));
    const actions = el('div', { className: 'frq-actions' });
    if (r.status === 'awaiting_payment' && r.priceCents !== null && list?.paid && !confirming) {
      const box = el('input', { type: 'checkbox', checked: accepted.has(r.id) });
      const pay = el('button', { type: 'button', className: 'frq-pay', textContent: `Pay ${frPrice(r.priceCents)}`, disabled: !accepted.has(r.id) });
      box.addEventListener('change', () => {
        if (box.checked) accepted.add(r.id);
        else accepted.delete(r.id);
        pay.disabled = !box.checked;
      });
      pay.addEventListener('click', () => {
        pay.disabled = true;
        client.api<{ url: string }>('POST', `/api/fr/${r.id}/checkout`, { acceptTerms: true, returnTo: location.origin }).then(({ url }) => {
          location.assign(url);
        }, (error: unknown) => {
          rowMsgs.set(r.id, { text: error instanceof Error ? error.message : 'Couldn’t start checkout', kind: 'bad' });
          render();
        });
      });
      item.append(el('label', { className: 'frq-terms' }, box, el('span', {}, 'I’ve read the ', el('a', { href: '/terms-of-sale.html', target: '_blank', rel: 'noopener', textContent: 'terms of sale' }), ' and I’m 18 or older, or have a parent’s permission.')));
      actions.append(pay);
    }
    if (CANCELLABLE.has(r.status) && !confirming) {
      const cancel = el('button', { type: 'button', className: 'frq-cancel', textContent: 'Cancel request' });
      cancel.addEventListener('click', () => {
        cancel.disabled = true;
        client.api<FrPlayerView>('POST', `/api/fr/${r.id}/cancel`).then(() => void load(), (error: unknown) => {
          rowMsgs.set(r.id, { text: error instanceof Error ? error.message : 'Couldn’t cancel it', kind: 'bad' });
          render();
        });
      });
      actions.append(cancel);
    }
    if (actions.childElementCount) item.append(actions);
    const m = rowMsgs.get(r.id);
    if (m) item.append(el('div', { className: `frq-msg ${m.kind}`, textContent: m.text }));
    return item;
  };

  const render = (): void => {
    if (closed) return;
    const mine = el('div', { className: 'frq-card frq-list' }, el('h3', { textContent: 'Your requests' }));
    if (!list) mine.append(el('div', { className: 'frq-empty', textContent: 'Loading…' }));
    else if (!list.requests.length) mine.append(el('div', { className: 'frq-empty', textContent: 'Nothing yet. Your requests and their progress show up here.' }));
    else for (const r of list.requests) mine.append(row(r));
    inner.replaceChildren(form(), mine);
    if (focus) inner.querySelector('.frq-item.focus')?.scrollIntoView({ block: 'center' });
  };

  const load = async (): Promise<void> => {
    clearTimeout(timer);
    try {
      list = await client.api<FrPlayerList>('GET', '/api/fr');
    } catch (error) {
      formMsg = { text: error instanceof Error ? error.message : 'Couldn’t load your requests', kind: 'bad' };
    }
    if (closed) return;
    // Back from checkout: watch that request until the payment is confirmed (the webhook, not the redirect, says so).
    const watched = list?.requests.find((r) => r.id === watching);
    // The thank-you shows until the build is done, then the status says it all.
    for (const r of list?.requests ?? []) if (r.status === 'built' || r.status === 'shipped') rowMsgs.delete(r.id);
    if (watched && watched.status !== 'awaiting_payment') {
      if (watched.paid) rowMsgs.set(watched.id, { text: 'Payment received. Thank you!', kind: 'ok' });
      watching = null;
    }
    // Focused element survives a re-render only if nothing is being typed.
    const typing = document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement;
    if (!typing || !root.contains(document.activeElement)) render();
    const fast = watching !== null && Date.now() < watchUntil;
    if (!fast) watchUntil = 0;
    timer = window.setTimeout(() => void load(), fast ? 2000 : POLL_MS);
  };

  document.head.append(style);
  document.body.append(root);
  document.addEventListener('keydown', onKey);
  render();
  void load();
  return close;
}
