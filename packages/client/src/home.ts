import { loadQualitySetting, saveQualitySetting, type QualitySetting } from './quality';
import { serverOrigin } from './connection';
import { lobbyView, noticeText, parseLobby, type HomeNotice, type LobbyState } from './lobby';

export type { HomeNotice } from './lobby';

const CSS = `.home{position:fixed;inset:0;z-index:20;overflow-y:auto;-webkit-overflow-scrolling:touch;background:radial-gradient(120% 80% at 50% 0%,#1c3a44 0%,#0b0d10 70%);color:#f2f4f0;font:15px/1.4 system-ui,sans-serif}
.home-in{max-width:440px;margin:0 auto;padding:calc(env(safe-area-inset-top) + 40px) 16px calc(env(safe-area-inset-bottom) + 32px)}
.home h1{margin:0 0 4px;font-size:34px;letter-spacing:.04em}
.home-sub{margin:0 0 28px;opacity:.7}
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
.home-set select{font:inherit;color:#f2f4f0;background:#1b2226;border:1px solid rgba(255,255,255,.2);border-radius:8px;padding:6px 8px}`;

const REFRESH_MS = 5000;

export interface HomeOptions {
  /** Start a room: '' for quick join, else a room id. */
  onPlay(room: string): void;
  notice?: HomeNotice;
}

/**
 * The home screen: Play (quick join), the room browser, and settings. Plain DOM over an empty page, so it shows at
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
    <button type="button" class="home-play">Play</button>
    <h2>Rooms</h2><div class="home-rooms"><div class="home-empty">Looking for rooms…</div></div>
    <h2>Settings</h2>
    <label class="home-set">Graphics <select class="home-quality"><option value="auto">Auto</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
  </div>`;
  root.querySelector('h1')!.textContent = document.title;
  const play = root.querySelector<HTMLButtonElement>('.home-play')!;
  const list = root.querySelector<HTMLDivElement>('.home-rooms')!;
  const noticeBox = root.querySelector<HTMLDivElement>('.home-notice')!;
  const quality = root.querySelector<HTMLSelectElement>('.home-quality')!;
  quality.value = loadQualitySetting();
  quality.addEventListener('change', () => saveQualitySetting(quality.value as QualitySetting));

  let picked = false;
  const go = (room: string): void => {
    if (picked) return;
    picked = true;
    options.onPlay(room);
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
    const view = lobbyView(latest);
    play.disabled = !view.canPlay;
    if (view.stale) showNotice(noticeText({ kind: 'version' }), true);
    else if (view.note) showNotice(view.note, false);
    else if (unreachable) showNotice('Can’t reach the game server. It may be waking up; Play will keep trying.', false);
    else showNotice(initial, options.notice?.kind === 'version');
    list.replaceChildren();
    if (!view.rooms.length) {
      const empty = document.createElement('div');
      empty.className = 'home-empty';
      empty.textContent = latest ? 'No rooms open yet. Play starts one.' : 'Looking for rooms…';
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
      join.disabled = room.full || view.stale;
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
  document.head.append(style);
  document.body.append(root);
  void refresh();

  return () => {
    stopped = true;
    clearTimeout(timer);
    root.remove();
    style.remove();
  };
}
