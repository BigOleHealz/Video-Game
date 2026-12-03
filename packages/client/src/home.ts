import { loadQualitySetting, loadResolutionSetting, saveQualitySetting, saveResolutionSetting, type QualitySetting, type ResolutionSetting } from './quality';
import { showCredits } from './credits';
import { serverOrigin } from './connection';
import type { GameMode } from '@game/shared';
import { ACCOUNT_CSS, mountAccountPanel } from './account-panel';
import { mountFriendsPanel } from './friends-panel';
import { accounts } from './account';
import { loadLook, lookLabel, saveLook } from './player-look';
import { lookToHex } from '@game/shared';
import { friendsByRoom, hereText, onlineCount, type FriendsState } from './friends';
import { HOME_MODES, initialMode, lobbyView, MODE_CARDS, nameOfNewRoom, noticeText, parseLobby, type HomeNotice, type LobbyState } from './lobby';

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
.home-actions{display:flex;gap:10px}
.home-play{flex:1;min-width:0;padding:16px;font-size:20px;font-weight:700;background:#ffd27a;color:#1a1408;box-shadow:0 6px 24px rgba(255,210,122,.18)}
.home .home-new{padding:0 18px;background:rgba(255,255,255,.1);color:#f2f4f0;font-weight:600;border:1px solid rgba(255,255,255,.18)}
.home-play:disabled,.home .home-new:disabled,.home-row button:disabled{opacity:.4;cursor:default;box-shadow:none}
.home-as{margin:8px 2px 0;font-size:13px;opacity:.7}
.home-as b{opacity:1;color:#ffe2a8;font-weight:600}
.home-notice{margin:0 0 16px;padding:12px 14px;border-radius:12px;background:rgba(255,210,122,.14);color:#ffe2a8}
.home-notice button{margin-left:10px;padding:6px 12px;background:#ffd27a;color:#1a1408;font-weight:700}
.home h2{margin:28px 0 8px;font-size:13px;letter-spacing:.1em;text-transform:uppercase;opacity:.6}
.home-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.home-server{font-size:12px;opacity:.65;font-variant-numeric:tabular-nums;white-space:nowrap}
.home-server:empty{display:none}
.home-dot{display:inline-block;width:7px;height:7px;margin-right:6px;border-radius:50%;background:#7bd88f;vertical-align:1px}
.home-dot.slow{background:#ffd27a}.home-dot.bad{background:#ff8a7a}
.home-row{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:14px;padding:12px 14px;margin-bottom:8px;border-radius:12px;background:rgba(255,255,255,.06);border-left:3px solid #ffd27a}
.home-row[data-mode=zombies]{border-left-color:#9bd36a}
.home-row.other{background:rgba(255,255,255,.035)}
.home-row.other .home-room b{opacity:.8}
.home-room{min-width:0}
.home-room b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.home-room small{display:block;font-size:12px;opacity:.6}
.home-room .home-here{display:block;margin-top:2px;font-size:12px;color:#9fe0a0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.home-online{font-size:12px;opacity:.65;white-space:nowrap}
.home-online:empty{display:none}
.home-fill{width:72px;text-align:right}
.home-fill i{display:block;font-style:normal;font-size:13px;opacity:.8;font-variant-numeric:tabular-nums}
.home-bar{display:block;height:4px;margin-top:5px;border-radius:2px;background:rgba(255,255,255,.12);overflow:hidden}
.home-bar span{display:block;height:100%;border-radius:2px;background:#ffd27a}
.home-row[data-mode=zombies] .home-bar span{background:#9bd36a}
.home-row.full .home-bar span{background:#ff8a7a}
.home-row button{padding:8px 16px;background:rgba(255,255,255,.14);color:#f2f4f0;font-weight:600;min-width:64px}
.home-row:not(.full) button:not(:disabled):hover{background:#ffd27a;color:#1a1408}
.home-hint{margin:8px 2px 0;font-size:12px;opacity:.55}
.home-empty{opacity:.6;padding:4px 2px}
.home-set{display:flex;align-items:center;justify-content:space-between;padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.06)}
.home .home-look{display:flex;align-items:center;justify-content:space-between;width:100%;margin-top:12px;padding:12px 14px;text-align:left;background:rgba(255,255,255,.06);color:#f2f4f0}
.home-look b{display:block}.home-look small{display:block;opacity:.65;font-size:13px}
.home-look i{font-style:normal;font-weight:600;padding:6px 14px;border-radius:10px;background:rgba(255,255,255,.12)}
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
 * The home screen: the game modes, Play (quick join into the picked mode), New room, every room, and settings. Plain DOM over an empty page, so it shows at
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
    <div class="home-invites"></div>
    <div class="home-account"></div>
    <div class="home-modes" role="group" aria-label="Game mode"></div>
    <div class="home-actions"><button type="button" class="home-play">Play</button><button type="button" class="home-new">New room</button></div>
    <p class="home-as"></p>
    <button type="button" class="home-look"><span><b>Character</b><small class="home-look-name"></small></span><i>Edit</i></button>
    <div class="home-head"><h2>Rooms</h2><span class="home-server"></span></div>
    <div class="home-rooms"><div class="home-empty">Looking for rooms…</div></div>
    <p class="home-hint">Play puts you in the busiest room with space. New room opens one of your own.</p>
    <div class="home-friends-sec"><div class="home-head"><h2>Friends</h2><span class="home-online"></span></div><div class="home-friends"></div></div>
    <h2>Settings</h2>
    <label class="home-set">Graphics <select class="home-quality"><option value="auto">Auto</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
    <label class="home-set">Resolution <select class="home-resolution"><option value="auto">Auto</option><option value="sharp">Sharp</option><option value="balanced">Balanced</option><option value="fast">Fast</option></select></label>
    <button type="button" class="home-credits"><b>Credits</b><small>The artists and projects behind the game’s models, sounds and code</small></button>
    <p class="home-legal"><a href="/privacy.html" target="_blank" rel="noopener">Privacy</a> · <a href="/terms.html" target="_blank" rel="noopener">Terms</a></p>
  </div>`;
  root.querySelector('h1')!.textContent = document.title;
  const play = root.querySelector<HTMLButtonElement>('.home-play')!;
  const create = root.querySelector<HTMLButtonElement>('.home-new')!;
  const as = root.querySelector<HTMLParagraphElement>('.home-as')!;
  const server = root.querySelector<HTMLSpanElement>('.home-server')!;
  const list = root.querySelector<HTMLDivElement>('.home-rooms')!;
  const noticeBox = root.querySelector<HTMLDivElement>('.home-notice')!;
  const quality = root.querySelector<HTMLSelectElement>('.home-quality')!;
  root.querySelector<HTMLButtonElement>('.home-credits')!.addEventListener('click', () => showCredits());
  // The character: the saved look's name, and the editor (its own chunk, loaded on first open).
  const lookName = root.querySelector<HTMLElement>('.home-look-name')!;
  const showLookName = (): void => {
    const look = loadLook();
    lookName.textContent = lookLabel(look.body);
  };
  showLookName();
  let closeEditor: (() => void) | null = null;
  root.querySelector<HTMLButtonElement>('.home-look')!.addEventListener('click', () => {
    if (closeEditor) return;
    closeEditor = () => {};
    void import('./look-editor').then(({ openLookEditor }) => {
      if (stopped) return;
      closeEditor = openLookEditor({
        initial: loadLook(),
        onSave: async (look) => {
          saveLook(look);
          const client = await accounts();
          if (client.signedIn()) await client.saveLook(lookToHex(look));
        },
        onClose: () => {
          closeEditor = null;
          showLookName();
        },
      });
    }, () => { closeEditor = null; });
  });
  quality.value = loadQualitySetting();
  quality.addEventListener('change', () => saveQualitySetting(quality.value as QualitySetting));
  // How sharp the 3D view is drawn on high-density screens (Auto: the graphics tier's own cap). Read when a world starts.
  const resolution = root.querySelector<HTMLSelectElement>('.home-resolution')!;
  resolution.value = loadResolutionSetting();
  resolution.addEventListener('change', () => saveResolutionSetting(resolution.value as ResolutionSetting));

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
  /** Null for a guest. */
  let username: string | null = null;
  /** The best round trip to the server's room list, in ms: a fair ping once the connection is warm. */
  let ping = 0;
  let createId = '';

  let picked = false;
  const go = (room: string): void => {
    if (picked) return;
    picked = true;
    options.onPlay(room, mode);
  };
  play.addEventListener('click', () => go(''));
  create.addEventListener('click', () => { if (createId) go(createId); });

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
  let friendState: FriendsState | null = null;
  const online = root.querySelector<HTMLSpanElement>('.home-online')!;
  const friendsSec = root.querySelector<HTMLDivElement>('.home-friends-sec')!;
  const friendsBox = root.querySelector<HTMLDivElement>('.home-friends')!;
  const friends = mountFriendsPanel(friendsBox, root.querySelector<HTMLDivElement>('.home-invites')!, {
    onJoin: (room) => go(room),
    onChange: (state) => {
      friendState = state;
      render();
    },
  });
  let unreachable = false;
  const render = (): void => {
    for (const [m, card] of cards) card.setAttribute('aria-pressed', String(m === mode));
    play.textContent = `Play ${MODE_CARDS[mode].title}`;
    const view = lobbyView(latest, mode);
    play.disabled = !view.canPlay || !accountOk;
    createId = view.create;
    create.disabled = !createId || !accountOk;
    create.title = createId ? `Opens ${nameOfNewRoom(createId)}` : latest ? `The server runs ${latest.maxRooms} rooms at most, and they're all open` : '';
    as.replaceChildren();
    if (username) as.append('Playing as ', Object.assign(document.createElement('b'), { textContent: username }));
    else as.append('Playing as a guest. Nothing is saved.');
    server.replaceChildren();
    if (latest) {
      const dot = document.createElement('span');
      dot.className = `home-dot${ping > 250 ? ' bad' : ping > 120 ? ' slow' : ''}`;
      server.append(dot, `${ping ? `${ping} ms · ` : ''}${view.load}`);
    }
    // Why the player was sent back here (a refused join) says more than the list's general note, so it stays up.
    if (view.stale) showNotice(noticeText({ kind: 'version' }), true);
    else if (initial) showNotice(initial, options.notice?.kind === 'version');
    else if (view.note) showNotice(view.note, false);
    else if (!accountOk) showNotice(accountNote, false);
    else if (unreachable) showNotice('Can’t reach the game server. It may be waking up; Play will keep trying.', false);
    else showNotice(initial, options.notice?.kind === 'version');
    // The friends section shows once accounts are known to be on (the panel hides itself otherwise).
    friendsSec.hidden = friendsBox.hidden;
    const count = onlineCount(friendState);
    online.textContent = friendState ? (count ? `${count} online` : 'None online') : '';
    const here = friendsByRoom(friendState);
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
      row.className = `home-row${room.full ? ' full' : ''}${room.picked ? '' : ' other'}`;
      row.dataset.room = room.id;
      row.dataset.mode = room.mode;
      const info = document.createElement('div');
      info.className = 'home-room';
      info.append(Object.assign(document.createElement('b'), { textContent: room.name }), Object.assign(document.createElement('small'), { textContent: MODE_CARDS[room.mode].title }));
      const mates = here.get(room.id);
      if (mates) info.append(Object.assign(document.createElement('span'), { className: 'home-here', textContent: hereText(mates) }));
      const fill = document.createElement('div');
      fill.className = 'home-fill';
      const bar = document.createElement('span');
      bar.className = 'home-bar';
      const level = document.createElement('span');
      level.style.width = `${Math.min(100, Math.round((room.players / Math.max(1, room.capacity)) * 100))}%`;
      bar.append(level);
      fill.append(Object.assign(document.createElement('i'), { textContent: `${room.players}/${room.capacity}` }), bar);
      const join = document.createElement('button');
      join.type = 'button';
      join.textContent = room.full ? 'Full' : 'Join';
      join.disabled = room.full || view.stale || !accountOk;
      join.addEventListener('click', () => go(room.id));
      row.append(info, fill, join);
      list.append(row);
    }
  };

  let timer = 0;
  let stopped = false;
  const refresh = async (): Promise<void> => {
    try {
      const sent = performance.now();
      const res = await fetch(`${serverOrigin()}/api/rooms`, { cache: 'no-store' });
      const body: unknown = res.ok ? await res.json() : null;
      // Drops to a faster sample at once and drifts up slowly: the first includes the TLS handshake (and Render waking up).
      const took = Math.max(1, Math.round(performance.now() - sent));
      if (res.ok) ping = !ping || took < ping ? took : Math.round(ping * 0.75 + took * 0.25);
      latest = res.ok ? parseLobby(body) : null;
      unreachable = !res.ok;
    } catch {
      unreachable = true;
    }
    if (stopped) return;
    render();
    timer = window.setTimeout(() => void refresh(), REFRESH_MS);
  };
  const stopAccount = mountAccountPanel(root.querySelector<HTMLDivElement>('.home-account')!, (canPlay, note, name) => {
    accountOk = canPlay;
    accountNote = note;
    username = name;
    friends.setUser(canPlay ? name : null);
    render();
  }, showLookName);
  document.head.append(style);
  document.body.append(root);
  render();
  void refresh();

  return () => {
    stopped = true;
    closeEditor?.();
    clearTimeout(timer);
    stopAccount();
    friends.dispose();
    root.remove();
    style.remove();
  };
}
