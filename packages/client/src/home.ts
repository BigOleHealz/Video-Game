import { loadQualitySetting, saveQualitySetting, type QualitySetting } from './quality';
import { showCredits } from './credits';
import { serverOrigin } from './connection';
import type { GameMode } from '@game/shared';
import { ACCOUNT_CSS, mountAccountPanel } from './account-panel';
import { HOME_MODES, initialMode, lobbyView, MODE_CARDS, noticeText, parseLobby, type HomeNotice, type LobbyState } from './lobby';

export type { HomeNotice } from './lobby';

const CSS = `.home{position:fixed;inset:0;z-index:20;overflow-y:auto;-webkit-overflow-scrolling:touch;background:radial-gradient(120% 80% at 50% 0%,#1c3a44 0%,#0b0d10 70%);color:#f2f4f0;font:15px/1.4 system-ui,sans-serif}
.home-in{max-width:440px;margin:0 auto;padding:calc(env(safe-area-inset-top) + 40px) 16px calc(env(safe-area-inset-bottom) + 32px)}
.home h1{margin:0 0 4px;font-size:34px;letter-spacing:.04em}
.home-sub{margin:0 0 24px;opacity:.7}
.home-modes{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:0 0 14px}
.home .home-mode{text-align:left;padding:14px;background:rgba(255,255,255,.06);color:#f2f4f0;border:2px solid transparent}
.home .home-mode[aria-pressed=true]{border-color:#ffd27a;background:rgba(255,210,122,.12)}
.home-mode b{display:block;font-size:17px;margin-bottom:4px}
.home-mode span{display:block;font-size:13px;opacity:.75}
@media (max-width:360px){.home-modes{grid-template-columns:1fr}}
.home button{font:inherit;border:0;border-radius:12px;cursor:pointer;touch-action:manipulation}
.home-play{display:block;width:100%;padding:16px;font-size:20px;font-weight:700;background:#ffd27a;color:#1a1408}
.home-play:disabled,.home-row button:disabled{opacity:.4;cursor:default}
.home-notice{margin:0 0 16px;padding:12px 14px;border-radius:12px;background:rgba(255,210,122,.14);color:#ffe2a8}
.home-notice button{margin-left:10px;padding:6px 12px;background:#ffd27a;color:#1a1408;font-weight:700}
.home h2{margin:28px 0 8px;font-size:13px;letter-spacing:.1em;text-transform:uppercase;opacity:.6}
.home-row{display:flex;align-items:center;gap:12px;padding:12px 14px;margin-bottom:8px;border-radius:12px;background:rgba(255,255,255,.06)}
.home-row b{flex:1;font-weight:600}
.home-row i{font-style:normal;opacity:.7;font-variant-numeric:tabular-nums}
.home-row button{padding:8px 16px;background:rgba(255,255,255,.14);color:#f2f4f0;font-weight:600}
.home-empty{opacity:.6;padding:4px 2px}
.home-set{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.06)}
.home-credits{display:block;width:100%;margin-top:8px;padding:12px 14px;text-align:left;background:rgba(255,255,255,.06);color:#f2f4f0}
.home-credits small{display:block;opacity:.65;font-size:13px}
.home-set select{font:inherit;color:#f2f4f0;background:#1b2226;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:6px 8px}
${ACCOUNT_CSS}`;

const REFRESH_MS = 5000;

export interface HomeOptions {
  /** Start a room: '' for quick join into `mode`, else a room id (whose mode is its own). */
  onPlay(room: string, mode: GameMode): void;
  notice?: HomeNotice;
}

const MODE_KEY = 'mode';

/**
 * The home screen: the game modes, Play (quick join into the picked mode), that mode's rooms, and settings. Plain DOM over an empty page, so it shows at
 * once while the 3D code waits. Returns a function that removes it.
 */
export function showHome(options: HomeOptions): () => void {
  const style = document.createElement('style');
  style.textContent = CSS;
  const root = document.createElement('div');
  root.className = 'home';
  root.innerHTML = `<div class="home-in">
    <h1></h1><p class="home-sub">Open-world crime sandbox on the bay</p>
    <div class="home-notice" hidden></div>
    <div class="home-account"></div>
    <div class="home-modes" role="group" aria-label="Game mode"></div>
    <button type="button" class="home-play">Play</button>
    <h2>Rooms</h2><div class="home-rooms"><div class="home-empty">Looking for rooms…</div></div>
    <h2>Settings</h2>
    <label class="home-set">Graphics <select class="home-quality"><option value="auto">Auto</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
    <button type="button" class="home-credits"><b>Credits</b><small>The artists and projects behind the game’s models, sounds and code</small></button>
    <p class="home-legal"><a href="/privacy.html" target="_blank" rel="noopener">Privacy</a> · <a href="/terms.html" target="_blank" rel="noopener">Terms</a></p>
  </div>`;
  root.querySelector('h1')!.textContent = document.title;
  const play = root.querySelector<HTMLButtonElement>('.home-play')!;
  const list = root.querySelector<HTMLDivElement>('.home-rooms')!;
  const noticeBox = root.querySelector<HTMLDivElement>('.home-notice')!;
  const quality = root.querySelector<HTMLSelectElement>('.home-quality')!;
  root.querySelector<HTMLButtonElement>('.home-credits')!.addEventListener('click', () => showCredits());
  quality.value = loadQualitySetting();
  quality.addEventListener('change', () => saveQualitySetting(quality.value as QualitySetting));

  // The mode cards. The pick is remembered in this browser (a convenience: without storage it starts on Free Roam).
  let stored: string | null = null;
  try { stored = localStorage.getItem(MODE_KEY); } catch { /* storage off */ }
  let mode = initialMode(stored);
  const modes = root.querySelector<HTMLDivElement>('.home-modes')!;
  const cards = new Map<GameMode, HTMLButtonElement>();
  for (const m of HOME_MODES) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'home-mode';
    card.dataset.mode = m;
    const title = document.createElement('b');
    title.textContent = MODE_CARDS[m].title;
    const blurb = document.createElement('span');
    blurb.textContent = MODE_CARDS[m].blurb;
    card.append(title, blurb);
    card.addEventListener('click', () => {
      mode = m;
      try { localStorage.setItem(MODE_KEY, m); } catch { /* storage off */ }
      render();
    });
    cards.set(m, card);
    modes.append(card);
  }

  // Signed in without a username yet: Play waits for one (or for signing out to play as a guest).
  let accountOk = true;
  let accountNote = '';

  let picked = false;
  const go = (room: string): void => {
    if (picked) return;
    picked = true;
    options.onPlay(room, mode);
  };
  play.addEventListener('click', () => go(''));

  const showNotice = (text: string, reload: boolean): void => {
    noticeBox.hidden = !text;
    noticeBox.textContent = text;
    if (reload) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Reload';
      button.addEventListener('click', () => location.reload());
      noticeBox.append(button);
    }
  };
  const initial = options.notice ? noticeText(options.notice) : '';
  showNotice(initial, options.notice?.kind === 'version');

  let latest: LobbyState | null = null;
  let unreachable = false;
  const render = (): void => {
    for (const [m, card] of cards) card.setAttribute('aria-pressed', String(m === mode));
    play.textContent = `Play ${MODE_CARDS[mode].title}`;
    const view = lobbyView(latest, mode);
    play.disabled = !view.canPlay || !accountOk;
    if (view.stale) showNotice(noticeText({ kind: 'version' }), true);
    else if (view.note) showNotice(view.note, false);
    else if (!accountOk) showNotice(accountNote, false);
    else if (unreachable) showNotice('Can’t reach the game server. It may be waking up; Play will keep trying.', false);
    else showNotice(initial, options.notice?.kind === 'version');
    list.replaceChildren();
    if (!view.rooms.length) {
      const empty = document.createElement('div');
      empty.className = 'home-empty';
      empty.textContent = latest ? `No ${MODE_CARDS[mode].title} rooms open yet. Play starts one.` : 'Looking for rooms…';
      list.append(empty);
      return;
    }
    for (const room of view.rooms) {
      const row = document.createElement('div');
      row.className = 'home-row';
      row.dataset.room = room.id;
      const name = document.createElement('b');
      name.textContent = room.name;
      const count = document.createElement('i');
      count.textContent = `${room.players}/${room.capacity}`;
      const join = document.createElement('button');
      join.type = 'button';
      join.textContent = room.full ? 'Full' : 'Join';
      join.disabled = room.full || view.stale || !accountOk;
      join.addEventListener('click', () => go(room.id));
      row.append(name, count, join);
      list.append(row);
    }
  };

  let timer = 0;
  let stopped = false;
  const refresh = async (): Promise<void> => {
    try {
      const res = await fetch(`${serverOrigin()}/api/rooms`, { cache: 'no-store' });
      latest = res.ok ? parseLobby(await res.json()) : null;
      unreachable = !res.ok;
    } catch {
      unreachable = true;
    }
    if (stopped) return;
    render();
    timer = window.setTimeout(() => void refresh(), REFRESH_MS);
  };
  const stopAccount = mountAccountPanel(root.querySelector<HTMLDivElement>('.home-account')!, (canPlay, note) => {
    accountOk = canPlay;
    accountNote = note;
    render();
  });
  document.head.append(style);
  document.body.append(root);
  render();
  void refresh();

  return () => {
    stopped = true;
    clearTimeout(timer);
    stopAccount();
    root.remove();
    style.remove();
  };
}
