import type { CreditEntry, CreditGroup, CreditsData } from './credits-types';

const CSS = `.cr{position:fixed;inset:0;z-index:40;display:flex;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top) + 12px) calc(env(safe-area-inset-right) + 12px) calc(env(safe-area-inset-bottom) + 12px) calc(env(safe-area-inset-left) + 12px);background:rgba(4,8,10,.7);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font:15px/1.4 system-ui,sans-serif;color:#f2f4f0}
.cr-card{display:flex;flex-direction:column;width:min(640px,100%);max-height:100%;border-radius:18px;background:linear-gradient(180deg,rgba(30,40,46,.97),rgba(14,18,21,.98));border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 60px rgba(0,0,0,.55);overflow:hidden}
.cr-head{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:18px 18px 10px}
.cr-head h2{margin:0;font-size:20px;letter-spacing:.04em}
.cr-close{flex:none;min-height:40px;padding:0 16px;border:0;border-radius:10px;background:rgba(255,255,255,.12);color:inherit;font:inherit;font-weight:700;cursor:pointer;touch-action:manipulation}
.cr-close:focus-visible,.cr-search:focus-visible,.cr summary:focus-visible,.cr a:focus-visible{outline:2px solid #ffd27a;outline-offset:2px}
.cr-body{overflow-y:auto;-webkit-overflow-scrolling:touch;padding:0 18px 18px}
.cr-intro{margin:0 0 12px;font-size:13px;opacity:.7}
.cr-search{width:100%;box-sizing:border-box;margin:0 0 12px;padding:10px 12px;border:1px solid rgba(255,255,255,.18);border-radius:10px;background:#1b2226;color:inherit;font:inherit}
.cr details{margin:0 0 8px;border-radius:12px;background:rgba(255,255,255,.06)}
.cr summary{display:flex;align-items:baseline;justify-content:space-between;gap:10px;padding:12px 14px;cursor:pointer;font-weight:600;list-style:none}
.cr summary::-webkit-details-marker{display:none}
.cr summary::before{content:'\\25B8';margin-right:8px;opacity:.6;display:inline-block;transition:transform .12s}
.cr details[open]>summary::before{transform:rotate(90deg)}
.cr summary span{flex:1}
.cr summary i{font-style:normal;font-size:12px;opacity:.55;font-variant-numeric:tabular-nums}
.cr-blurb{margin:0;padding:0 14px 8px;font-size:13px;opacity:.65}
.cr ul{list-style:none;margin:0;padding:0 6px 8px}
.cr li{display:flex;align-items:baseline;justify-content:space-between;gap:12px;padding:8px;border-top:1px solid rgba(255,255,255,.06)}
.cr-main{min-width:0}
.cr-main a,.cr-main b{font-weight:600;color:#f2f4f0;overflow-wrap:anywhere}
.cr-main a{text-decoration:underline;text-decoration-color:rgba(255,210,122,.5);text-underline-offset:2px}
.cr-main small{display:block;margin-top:1px;font-size:13px;opacity:.65;overflow-wrap:anywhere}
.cr-lic{flex:none;padding:2px 8px;border-radius:6px;background:rgba(255,255,255,.12);color:#f2f4f0;font-size:12px;font-weight:700;letter-spacing:.03em;text-decoration:none;white-space:nowrap}
a.cr-lic:hover{background:rgba(255,210,122,.25)}
.cr-none{opacity:.6;padding:8px 2px}`;

const LICENSE_LINKS: Record<string, string> = {
  'CC0 1.0': 'https://creativecommons.org/publicdomain/zero/1.0/',
  'CC BY 4.0': 'https://creativecommons.org/licenses/by/4.0/',
  'CC BY 3.0': 'https://creativecommons.org/licenses/by/3.0/',
  MIT: 'https://opensource.org/license/mit',
  'Apache-2.0': 'https://www.apache.org/licenses/LICENSE-2.0',
};

/** Whether `entry` matches every word typed in the search box (title, author or licence). */
export function creditMatches(entry: CreditEntry, query: string): boolean {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = `${entry.title} ${entry.author} ${entry.license}`.toLowerCase();
  return words.every((w) => hay.includes(w));
}

function entryRow(e: CreditEntry): HTMLLIElement {
  const li = document.createElement('li');
  const main = document.createElement('div');
  main.className = 'cr-main';
  let title: HTMLElement;
  if (/^https?:\/\//.test(e.url)) {
    const a = document.createElement('a');
    a.href = e.url;
    a.target = '_blank';
    a.rel = 'noopener noreferrer';
    title = a;
  } else title = document.createElement('b');
  title.textContent = e.title;
  const by = document.createElement('small');
  by.textContent = e.note ? `${e.author}. ${e.note}` : e.author;
  main.append(title, by);
  const href = LICENSE_LINKS[e.license];
  const lic = document.createElement(href ? 'a' : 'span');
  lic.className = 'cr-lic';
  lic.textContent = e.license;
  if (href && lic instanceof HTMLAnchorElement) {
    lic.href = href;
    lic.target = '_blank';
    lic.rel = 'noopener noreferrer';
  }
  li.append(main, lic);
  return li;
}

/**
 * The credits screen: every third-party model, sound, texture, animation and library the game uses, with its author, licence and
 * source link. The list is generated from CREDITS.md (tools/assets/src/credits.ts) and loaded the first time the screen opens.
 * Plain DOM over whatever is behind it. Returns a function that closes it.
 */
export function showCredits(onClose?: () => void): () => void {
  const style = document.createElement('style');
  style.textContent = CSS;
  const root = document.createElement('div');
  root.className = 'cr';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-label', 'Credits');
  const card = document.createElement('div');
  card.className = 'cr-card';
  const head = document.createElement('div');
  head.className = 'cr-head';
  const h = document.createElement('h2');
  h.textContent = 'Credits';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'cr-close';
  close.textContent = 'Close';
  head.append(h, close);
  const body = document.createElement('div');
  body.className = 'cr-body';
  const intro = document.createElement('p');
  intro.className = 'cr-intro';
  intro.textContent = 'This game stands on other people’s work. Models, sounds, animation and code are used under the licences shown; tap a title for its source or a licence badge for its terms. Things were resized, reduced, re-textured and re-mixed for the game.';
  const search = document.createElement('input');
  search.type = 'search';
  search.className = 'cr-search';
  search.placeholder = 'Search credits';
  search.setAttribute('aria-label', 'Search credits');
  const list = document.createElement('div');
  list.textContent = 'Loading…';
  list.className = 'cr-none';
  body.append(intro, search, list);
  card.append(head, body);
  root.append(card);

  let data: CreditsData | null = null;
  const render = (): void => {
    if (!data) return;
    const q = search.value;
    list.replaceChildren();
    list.className = '';
    let shown = 0;
    for (const g of data.groups) {
      const hits = g.entries.filter((e) => creditMatches(e, q));
      if (!hits.length) continue;
      shown += hits.length;
      list.append(groupBlock(g, hits, q.trim() !== ''));
    }
    if (!shown) {
      list.className = 'cr-none';
      list.textContent = 'Nothing matches.';
    }
  };
  search.addEventListener('input', render);
  void import('./credits-data.json').then((m) => {
    data = (m.default ?? m) as CreditsData;
    render();
  }).catch(() => {
    list.textContent = 'Couldn’t load the credits. Check your connection and reopen this screen.';
  });

  let closed = false;
  const dispose = (): void => {
    if (closed) return;
    closed = true;
    window.removeEventListener('keydown', onKey, true);
    root.remove();
    style.remove();
    onClose?.();
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'Escape') return;
    e.stopPropagation();
    dispose();
  };
  close.addEventListener('click', dispose);
  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) dispose();
  });
  window.addEventListener('keydown', onKey, true);
  document.head.append(style);
  document.body.append(root);
  document.exitPointerLock?.();
  close.focus({ preventScroll: true });
  return dispose;
}

function groupBlock(g: CreditGroup, hits: CreditEntry[], open: boolean): HTMLDetailsElement {
  const d = document.createElement('details');
  d.dataset.group = g.id;
  d.open = open;
  const s = document.createElement('summary');
  const name = document.createElement('span');
  name.textContent = g.title;
  const count = document.createElement('i');
  count.textContent = String(hits.length);
  s.append(name, count);
  d.append(s);
  if (g.blurb) {
    const p = document.createElement('p');
    p.className = 'cr-blurb';
    p.textContent = g.blurb;
    d.append(p);
  }
  const ul = document.createElement('ul');
  for (const e of hits) ul.append(entryRow(e));
  d.append(ul);
  return d;
}
