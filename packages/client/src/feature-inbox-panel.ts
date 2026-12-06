import type { FrInbox, FrInboxItem } from '@game/shared';
import type { AccountClient } from './account';

/**
 * The feature-request inbox (docs/FEATURE-REQUESTS.md, FR8): news about requests the player sent, voted for or
 * sponsored (on the board, build starting, ready, live, closed). A panel over the home screen whose code loads only
 * when it opens; opening it marks every message read. Text from the server is only set with textContent.
 */
const CSS = `.fri{position:fixed;inset:0;z-index:40;background:rgba(5,7,9,.97);overflow-y:auto;-webkit-overflow-scrolling:touch;font:15px/1.45 system-ui,sans-serif;color:#f2f4f0}
.fri-in{max-width:620px;margin:0 auto;padding:calc(env(safe-area-inset-top) + 20px) 14px calc(env(safe-area-inset-bottom) + 32px)}
.fri-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:0 0 6px}
.fri h2{margin:0;font-size:22px}
.fri button{font:inherit;cursor:pointer;border:0;border-radius:10px;padding:10px 14px;color:#f2f4f0;background:rgba(255,255,255,.1)}
.fri-close{min-width:44px;min-height:44px;font-size:20px;line-height:1}
.fri-sub{margin:0 0 14px;font-size:14px;opacity:.75}
.fri-item{display:block;width:100%;text-align:left;background:#121a1e!important;border:1px solid rgba(255,255,255,.1)!important;border-radius:14px!important;padding:12px 14px!important;margin:0 0 10px;min-height:52px}
.fri-item.new{border-color:rgba(255,210,122,.55)!important}
.fri-item p{margin:0;overflow-wrap:anywhere}
.fri-item small{display:flex;gap:10px;margin-top:4px;font-size:12px;opacity:.65}
.fri-item .dot{color:#ffd27a;font-weight:700}
.fri-empty{opacity:.65;font-size:14px;padding:12px 2px}
.fri-bad{color:#ff9d8f;font-size:14px}`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/** "just now", "5 min ago", "3 h ago", "2 days ago". */
export function ago(at: number, now = Date.now()): string {
  const s = Math.max(0, now - at) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86_400) return `${Math.floor(s / 3600)} h ago`;
  const d = Math.floor(s / 86_400);
  return d === 1 ? 'yesterday' : `${d} days ago`;
}

/**
 * Opens the inbox. `onOpenRequest` shows a message's request (the player's own requests or the board). `onRead` gets
 * the unread count after opening marks everything read. Returns a function that closes the panel.
 */
export function openFeatureInbox(client: AccountClient, onOpenRequest: (item: FrInboxItem) => void, onRead: (unread: number) => void, onClose: () => void = () => {}): () => void {
  const style = el('style', { textContent: CSS });
  const root = el('div', { className: 'fri' });
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-label', 'Feature request inbox');
  const inner = el('div', { className: 'fri-in' });
  root.append(inner);
  let closed = false;

  const close = (): void => {
    if (closed) return;
    closed = true;
    document.removeEventListener('keydown', onKey);
    root.remove();
    style.remove();
    onClose();
  };
  const onKey = (e: KeyboardEvent): void => { if (e.key === 'Escape') close(); };

  const head = (): HTMLElement => {
    const x = el('button', { type: 'button', className: 'fri-close', textContent: '✕' });
    x.setAttribute('aria-label', 'Close');
    x.addEventListener('click', close);
    return el('div', { className: 'fri-head' }, el('h2', { textContent: 'Inbox' }), x);
  };

  const render = (inbox: FrInbox | null, error = ''): void => {
    if (closed) return;
    inner.replaceChildren(head(), el('p', { className: 'fri-sub', textContent: 'News about feature requests you sent, voted for or sponsored.' }));
    if (error) return void inner.append(el('p', { className: 'fri-bad', textContent: error }));
    if (!inbox) return void inner.append(el('p', { className: 'fri-empty', textContent: 'Loading…' }));
    if (!inbox.items.length) return void inner.append(el('p', { className: 'fri-empty', textContent: 'Nothing yet. Vote for a request on the feature board and you’ll hear here when it moves.' }));
    for (const item of inbox.items) {
      const b = el('button', { type: 'button', className: `fri-item${item.read ? '' : ' new'}` },
        el('p', { textContent: item.text }),
        el('small', {}, ...(item.read ? [] : [el('span', { className: 'dot', textContent: 'New' })]), el('span', { textContent: ago(item.at) })));
      b.dataset.kind = item.kind;
      b.addEventListener('click', () => { close(); onOpenRequest(item); });
      inner.append(b);
    }
  };

  document.addEventListener('keydown', onKey);
  document.body.append(style, root);
  render(null);
  client.api<FrInbox>('GET', '/api/fr/inbox').then((inbox) => {
    render(inbox);
    const newest = inbox.items[0]?.id;
    if (inbox.unread > 0 && newest !== undefined) {
      void client.api<{ unread: number }>('POST', '/api/fr/inbox/read', { upTo: newest }).then((r) => onRead(r.unread), () => {});
    }
  }, (error: unknown) => render(null, error instanceof Error ? error.message : 'Couldn’t load the inbox'));
  return close;
}
