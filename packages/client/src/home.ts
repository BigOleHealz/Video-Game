import { loadQualitySetting, loadResolutionSetting, saveQualitySetting, saveResolutionSetting, type QualitySetting, type ResolutionSetting } from './quality';
import { showCredits } from './credits';
import { ControlsScreen } from './controls-screen';
import { detectTouch } from './touch-controls';
import { serverOrigin } from './connection';
import type { GameMode } from '@game/shared';
import { ACCOUNT_CSS, mountAccountPanel } from './account-panel';
import { mountFriendsPanel } from './friends-panel';
import { accounts } from './account';
import { loadLook, lookLabel, saveLook } from './player-look';
import { lookToHex } from '@game/shared';
import { friendsByRoom, hereText, onlineCount, type FriendsState } from './friends';
import sairaSemi from './fonts/saira-semi-condensed-latin-600-normal.woff2?url';
import sairaHeavy from './fonts/saira-semi-condensed-latin-800-normal.woff2?url';
import { readMuted, saveMuted } from './audio/game-audio';
import { loadMenuFiles, mountBackdrop } from './home-backdrop';
import { MenuMusic } from './menu-music';
import { accessRequired, codeProblem, saveAccessCode, storedAccessCode, verifyAccessCode } from './access';
import { HOME_MODES, initialMode, lobbyView, MODE_CARDS, nameOfNewRoom, noticeText, parseLobby, type HomeNotice, type LobbyState } from './lobby';

export type { HomeNotice } from './lobby';

const CSS = `@font-face{font-family:'Saira SC';font-weight:600;font-display:swap;src:url(${sairaSemi}) format('woff2')}
@font-face{font-family:'Saira SC';font-weight:800;font-display:swap;src:url(${sairaHeavy}) format('woff2')}
.home{--hot:#ff7a2e;--ink:#fff0e6;--deep:#14061c;--panel:rgba(20,6,28,.84);--line:rgba(255,92,140,.28);--calm:#ffc14d;--warn:#ffd400;--bad:#ff4b3b;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--disp:'Saira SC','Arial Narrow',system-ui,sans-serif;position:fixed;inset:0;z-index:20;overflow:hidden;background:var(--deep);color:var(--ink);font:15px/1.45 system-ui,sans-serif}
.home *{box-sizing:border-box}
.home button{font:inherit;border:0;border-radius:0;cursor:pointer;touch-action:manipulation;color:inherit}
.home-bg{position:absolute;inset:0;overflow:hidden;pointer-events:none}
.home-media{position:absolute;inset:0;background:radial-gradient(90% 70% at 70% 30%,#4a1744 0%,#14061c 75%)}
.home-still,.home-video{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;object-position:62% 50%;opacity:0;transition:opacity 1.2s ease;transform:scale(1.08) translateX(-4%)}
.home-media.has-still .home-still,.home-media.has-video .home-video{opacity:1}
.home-media.has-video .home-still{opacity:0;transition-delay:1.2s}
.home-tint{position:absolute;inset:0;background:#5a1a52;mix-blend-mode:color;opacity:.7}
.home-radar{position:absolute;left:62%;top:50%;width:min(92vh,78vw);aspect-ratio:1;transform:translate(-50%,-50%);border-radius:50%;background:repeating-radial-gradient(circle,transparent 0 calc(16.66% - 1px),rgba(255,140,90,.28) calc(16.66% - 1px) 16.66%);-webkit-mask:radial-gradient(circle,#000 0 70.6%,transparent 70.8%);mask:radial-gradient(circle,#000 0 70.6%,transparent 70.8%)}
.home-radar::before,.home-radar::after{content:'';position:absolute;background:rgba(255,140,90,.14)}
.home-radar::before{left:50%;top:0;bottom:0;width:1px}
.home-radar::after{top:50%;left:0;right:0;height:1px}
.home-sweep{position:absolute;inset:0;border-radius:50%;background:conic-gradient(from 0deg,rgba(255,92,140,0) 0deg 240deg,rgba(255,92,140,.05) 300deg,rgba(255,110,90,.2) 340deg,rgba(255,130,60,.45) 359.2deg,rgba(255,225,190,.95) 360deg);animation:home-spin 5s linear infinite;will-change:transform}
@keyframes home-spin{to{transform:rotate(360deg)}}
.home-blip{position:absolute;width:8px;height:8px;margin:-4px;border-radius:50%;background:#ffd9b8;box-shadow:0 0 12px var(--hot);animation:home-blip 5s linear infinite}
@keyframes home-blip{0%,100%{opacity:.15}8%{opacity:1}40%{opacity:.35}}
.home-shade{position:absolute;inset:0;background:linear-gradient(90deg,rgba(20,6,28,.94) 0%,rgba(20,6,28,.74) 32%,rgba(20,6,28,.12) 54%,rgba(20,6,28,.3) 68%,rgba(20,6,28,.9) 100%),linear-gradient(0deg,rgba(20,6,28,.85) 0%,rgba(20,6,28,0) 32%)}
.home-scan{position:absolute;inset:0;background:repeating-linear-gradient(0deg,rgba(0,0,0,.16) 0 1px,transparent 1px 3px);opacity:.6}
@media (prefers-reduced-motion:reduce){.home-sweep,.home-blip{animation:none}.home-sweep{transform:rotate(300deg)}}
.home-top{position:absolute;left:0;right:0;top:0;z-index:2;display:flex;align-items:center;gap:20px;height:calc(env(safe-area-inset-top) + 64px);padding:env(safe-area-inset-top) max(40px,env(safe-area-inset-right)) 0 max(40px,env(safe-area-inset-left));background:linear-gradient(180deg,rgba(20,6,28,.85),rgba(20,6,28,.35));border-bottom:2px solid var(--hot)}
.home-brand{display:none;font:800 24px/1 var(--disp);letter-spacing:.06em;text-transform:uppercase;white-space:nowrap}
.home-brand span{color:var(--hot)}
.home .home-music{margin-left:auto;width:44px;height:40px;display:grid;place-items:center;border:1px solid rgba(255,120,150,.35);background:rgba(20,6,28,.4)}
.home .home-music[aria-pressed=false]{color:rgba(255,120,150,.5)}
.home .home-music:hover{border-color:var(--hot)}
.home-music svg{width:18px;height:18px}
.home-music[hidden]{display:none}
.home-in{position:relative;z-index:1;height:100%;display:grid;grid-template-columns:minmax(360px,560px) minmax(0,1fr) minmax(320px,400px);gap:32px;padding:calc(env(safe-area-inset-top) + 100px) max(40px,env(safe-area-inset-right)) calc(env(safe-area-inset-bottom) + 36px) max(40px,env(safe-area-inset-left))}
.home-main{display:flex;flex-direction:column;justify-content:space-between;gap:24px;min-height:0;overflow-y:auto;scrollbar-width:none}
.home-stage{min-width:0}
.home-side{min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;scrollbar-width:thin;scrollbar-color:rgba(255,120,150,.25) transparent;padding-right:4px}
.home-advisory{display:inline-block;padding:6px 10px;background:var(--hot);color:var(--deep);font:600 12px/1.2 var(--mono);letter-spacing:.16em;text-transform:uppercase}
.home h1{margin:14px 0 0;font:800 clamp(64px,9vw,124px)/.86 var(--disp);letter-spacing:-.01em;text-transform:uppercase;text-shadow:0 6px 40px rgba(0,0,0,.45)}
.home h1 span{display:block}
.home h1{background:linear-gradient(180deg,#fff0e6 20%,#ff9a52 62%,#ff3d86 100%);-webkit-background-clip:text;background-clip:text;color:transparent;text-shadow:none;filter:drop-shadow(0 6px 30px rgba(0,0,0,.5))}
.home-label,.home h2{margin:0 0 10px;font:600 12px/1.2 var(--mono);letter-spacing:.22em;text-transform:uppercase;opacity:.72}
.home-modes{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:0 0 12px}
.home .home-mode{position:relative;display:flex;flex-direction:column;justify-content:flex-start;min-height:112px;padding:14px 16px;text-align:left;background:rgba(20,6,28,.62);border:2px solid rgba(255,120,150,.2);transition:border-color .2s,background .2s}
.home .home-mode:hover{border-color:rgba(255,120,150,.5)}
.home .home-mode[aria-pressed=true]{border-color:var(--hot);background:rgba(255,122,46,.14)}
.home-mode small{display:block;font:600 11px/1.2 var(--mono);letter-spacing:.12em;text-transform:uppercase;color:var(--calm)}
.home-mode[data-mode=free] small{color:var(--hot)}
.home-mode b{display:block;margin-top:4px;font:800 26px/1 var(--disp);text-transform:uppercase}
.home-mode span{display:block;margin-top:6px;font-size:12.5px;line-height:1.4;opacity:.8}
.home-actions{display:flex;gap:12px}
.home .home-play{flex:1;min-width:0;min-height:72px;padding:0 20px;background:linear-gradient(90deg,#ff7a2e,#ff3d86);color:var(--deep);font:800 32px/1 var(--disp);letter-spacing:.04em;text-transform:uppercase;box-shadow:0 10px 40px rgba(255,122,46,.3);transition:filter .15s,transform .15s}
.home .home-play:not(:disabled):hover{filter:brightness(1.1);transform:translateY(-1px)}
.home .home-new{width:150px;flex:none;background:rgba(20,6,28,.5);border:2px solid rgba(255,120,150,.45);font:600 13px/1.2 var(--mono);letter-spacing:.12em;text-transform:uppercase}
.home-play:disabled,.home .home-new:disabled,.home-row button:disabled{opacity:.4;cursor:default;box-shadow:none}
.home-as{margin:10px 2px 0;font:12px/1.4 var(--mono);opacity:.7}
.home-as b{opacity:1;color:var(--hot);font-weight:600}
.home-notice{margin:0;padding:12px 14px;background:rgba(255,122,46,.16);border-left:3px solid var(--hot);font-size:14px}
.home-notice button{margin-left:10px;padding:6px 12px;background:var(--hot);color:var(--deep);font-weight:700}
.home-invites:empty{display:none}
.home h2{margin:22px 0 10px}
.home-side>:first-child h2,.home-side>h2:first-child{margin-top:0}
.home-head{display:flex;align-items:baseline;justify-content:space-between;gap:12px}
.home-head h2{margin-bottom:10px}
.home-server{font:12px/1 var(--mono);opacity:.7;font-variant-numeric:tabular-nums;white-space:nowrap}
.home-server:empty{display:none}
.home-dot{display:inline-block;width:7px;height:7px;margin-right:6px;border-radius:50%;background:var(--calm);vertical-align:1px}
.home-dot.slow{background:var(--warn)}.home-dot.bad{background:var(--bad)}
.home-row{position:relative;display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:14px;padding:12px 14px 12px 22px;margin-bottom:8px;background:var(--panel);border:1px solid var(--line)}
.home-row::before{content:'';position:absolute;left:8px;top:12px;bottom:12px;width:5px;background:var(--calm)}
.home-row[data-level=busy]::before{background:var(--warn)}
.home-row[data-level=full]::before{background:var(--bad)}
.home-row.other{background:rgba(20,6,28,.6)}
.home-row.other .home-room b{opacity:.8}
.home-room{min-width:0}
.home-room b{display:block;font:700 20px/1.1 var(--disp);text-transform:uppercase;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.home-row[data-mode=zombies] .home-room b{color:#b8f5c9}
.home-room small{display:block;font:11px/1.4 var(--mono);opacity:.6}
.home-room .home-here{display:block;margin-top:2px;font-size:12px;color:var(--calm);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.home-online{font:12px/1 var(--mono);opacity:.7;white-space:nowrap}
.home-online:empty{display:none}
.home-fill{width:64px;text-align:right}
.home-fill i{display:block;font:normal 13px/1 var(--mono);opacity:.85;font-variant-numeric:tabular-nums}
.home-bar{display:block;height:4px;margin-top:6px;background:rgba(255,120,150,.14);overflow:hidden}
.home-bar span{display:block;height:100%;background:var(--hot)}
.home-row button{min-height:40px;padding:0 16px;background:var(--ink);color:var(--deep);font:600 12px/1 var(--mono);letter-spacing:.12em;text-transform:uppercase;min-width:64px}
.home-row:not(.full) button:not(:disabled):hover{background:var(--hot)}
.home-hint{margin:6px 2px 0;font-size:12px;opacity:.55}
.home-empty{padding:12px 14px;background:var(--panel);border:1px solid var(--line);font:13px/1.4 var(--mono);opacity:.75}
.home-set{display:flex;align-items:center;justify-content:space-between;gap:12px;min-height:52px;padding:8px 14px;margin-bottom:8px;background:var(--panel);border:1px solid var(--line)}
.home-set select{font:inherit;color:var(--ink);background:var(--deep);border:1px solid rgba(255,120,150,.3);padding:6px 8px;min-height:36px}
.home .home-controls{display:block;width:100%;margin-bottom:8px;padding:12px 14px;text-align:left;background:linear-gradient(90deg,rgba(255,122,46,.3),rgba(255,92,140,.24));border:1px solid var(--hot);color:var(--ink)}
.home-controls small{display:block;opacity:.75;font-size:13px}
.home .home-credits{display:block;width:100%;padding:12px 14px;text-align:left;background:var(--panel);border:1px solid var(--line)}
.home .home-look{display:flex;align-items:center;justify-content:space-between;gap:12px;width:100%;min-height:52px;margin-bottom:8px;padding:8px 14px;text-align:left;background:var(--panel);border:1px solid var(--line);color:var(--ink)}
.home-look b{display:block}.home-look small{display:block;opacity:.65;font-size:13px}
.home-look i{font:normal 600 12px/1 var(--mono);letter-spacing:.12em;text-transform:uppercase;padding:8px 14px;background:var(--ink);color:var(--deep)}
.home-look:hover i{background:var(--hot)}
.home-credits small{display:block;opacity:.65;font-size:13px}
.home-legal{margin:18px 0 4px;font-size:12px}
@media (max-width:1180px) and (min-height:501px){.home-in{grid-template-columns:minmax(340px,1fr) minmax(300px,380px)}.home-stage{display:none}.home-radar{left:48%}}
@media (max-width:820px) and (min-height:501px){.home{overflow-y:auto;-webkit-overflow-scrolling:touch}.home-bg{position:fixed}.home-in{display:block;height:auto;padding:calc(env(safe-area-inset-top) + 84px) 16px calc(env(safe-area-inset-bottom) + 32px)}.home-top{position:fixed;padding-left:16px;padding-right:16px}.home-main{overflow:visible}.home-hero{margin-bottom:20px}.home h1{font-size:min(46px,12vw);line-height:.95;white-space:nowrap}.home h1 span{display:inline;margin-right:.24em}.home-side{overflow:visible;margin-top:28px}.home-radar{left:70%;top:34%;width:120vw}.home-shade{background:linear-gradient(180deg,rgba(20,6,28,.55) 0%,rgba(20,6,28,.88) 55%)}}
@media (max-width:420px) and (min-height:501px){.home .home-play{font-size:clamp(16px,5.5vw,25px);white-space:nowrap;padding:0 12px}.home-modes{grid-template-columns:1fr}.home .home-mode{min-height:0}.home .home-new{width:116px}}
@media (max-height:500px){.home-top{height:calc(env(safe-area-inset-top) + 46px);gap:12px}.home-brand{display:block;font-size:19px}.home .home-music{margin-left:auto;height:36px}.home-in{grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:20px;padding:calc(env(safe-area-inset-top) + 58px) max(16px,env(safe-area-inset-right)) max(10px,env(safe-area-inset-bottom)) max(16px,env(safe-area-inset-left))}.home-stage{display:none}.home-main{justify-content:flex-start;gap:10px}.home-hero,.home-label{display:none}.home-modes{gap:8px;margin-bottom:8px}.home .home-mode{min-height:0;padding:9px 12px}.home-mode b{font-size:21px}.home-mode span{margin-top:3px;font-size:11px;line-height:1.3;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}.home .home-play{min-height:54px;font-size:21px;white-space:nowrap}.home .home-new{width:110px}.home-as{margin-top:6px}.home h2{margin:14px 0 8px}.home-row{padding:8px 10px 8px 20px;margin-bottom:6px}.home-row::before{top:8px;bottom:8px}.home-room b{font-size:17px}.home-radar{left:50%;width:120vh}.home-shade{background:linear-gradient(90deg,rgba(20,6,28,.9) 0%,rgba(20,6,28,.55) 45%,rgba(20,6,28,.78) 100%)}}
${ACCOUNT_CSS}
.home .acct{background:var(--panel);border:1px solid var(--line);border-radius:0}
.home .acct-who .acct-cash{color:var(--calm)}
.home .acct-who .acct-role{background:rgba(255,122,46,.2);color:var(--hot)}
.home .acct-links button{color:var(--hot)}
.home .acct-form input{background:var(--deep);border-radius:0}
.home .acct-form button{background:var(--hot);color:var(--deep);border-radius:0}
.home .fr-row,.home .fr-note{background:var(--panel);border:1px solid var(--line);border-radius:0}
.home .fr .fr-go{background:var(--hot);color:var(--deep);border-radius:0}
.home .fr-add input{background:var(--deep);border-radius:0}
.home .fr-add input:focus{outline-color:var(--hot)}
.home-legal a{color:inherit}
.home .home-listen{display:block;width:100%;margin:0 0 12px;min-height:56px;padding:0 18px;background:transparent;color:var(--ink);border:2px solid var(--hot);font:700 20px/1 var(--disp);letter-spacing:.08em;text-transform:uppercase;animation:home-listen 1.8s ease-in-out infinite}
.home .home-listen[hidden]{display:none}
@keyframes home-listen{50%{box-shadow:0 0 0 6px rgba(255,122,46,.18)}}
.home-preview .home-modes,.home-preview .home-new,.home-preview .home-side,.home-preview .home-notice,.home-preview .home-invites{display:none}
.home-preview .home-in{grid-template-columns:minmax(360px,560px) minmax(0,1fr)}
.home-preview .home-main{justify-content:flex-start;gap:36px}
.home-preview .home-play{cursor:default;filter:none;transform:none;opacity:.55;box-shadow:none}
.home-gate{position:absolute;inset:0;z-index:5;display:grid;place-items:center;padding:16px;background:rgba(20,6,28,.78)}
.home-gate form{width:min(420px,100%);padding:22px;background:var(--panel);border:2px solid var(--hot)}
.home-gate h2{margin:0 0 6px}
.home-gate p{margin:0 0 14px;opacity:.8;font-size:14px;line-height:1.4}
.home-gate input{box-sizing:border-box;width:100%;min-height:48px;padding:0 12px;margin-bottom:10px;font:inherit;font-size:16px;color:var(--ink);background:var(--deep);border:1px solid rgba(255,120,150,.35);border-radius:0}
.home-gate input:focus{outline:2px solid var(--hot)}
.home-gate .home-gate-err{min-height:1.3em;margin:0 0 10px;color:#ff9a8a;font-size:13px}
.home-gate .home-gate-row{display:flex;gap:10px}
.home-gate button{flex:1;min-height:48px;font:800 18px/1 var(--disp);letter-spacing:.06em;text-transform:uppercase;border:0;border-radius:0;background:var(--hot);color:var(--deep)}
.home-gate button[type=button]{background:transparent;color:var(--ink);border:1px solid rgba(255,120,150,.35)}
.home-gate button:disabled{opacity:.5}`;

const REFRESH_MS = 5000;

export interface HomeOptions {
  /** Start a room: '' for quick join into `mode`, else a room id (whose mode is its own). */
  onPlay(room: string, mode: GameMode): void;
  notice?: HomeNotice;
  /** The lobby alone (/preview): the look and the music, with Play replaced by "Coming soon" and no connection to the server. */
  preview?: boolean;
}

const MODE_KEY = 'mode';

/** The tag line over each mode's name. */
const MODE_TAGS: Record<GameMode, string> = { free: 'Open world', zombies: 'Survival', military: 'Restricted zone' };

/**
 * The home screen: the game modes, Play (quick join into the picked mode), New room, every room, and settings. Plain DOM over an empty page, so it shows at
 * once while the 3D code waits. Returns a function that removes it.
 */
export function showHome(options: HomeOptions): () => void {
  const style = document.createElement('style');
  style.textContent = CSS;
  const root = document.createElement('div');
  root.className = 'home';
  root.innerHTML = `<div class="home-bg" aria-hidden="true"><div class="home-media"></div><div class="home-tint"></div>
    <div class="home-radar"><b class="home-sweep"></b><i class="home-blip" style="left:64%;top:30%;animation-delay:-4.1s"></i><i class="home-blip" style="left:31%;top:63%;animation-delay:-1.4s"></i><i class="home-blip" style="left:74%;top:70%;animation-delay:-2.6s"></i></div>
    <div class="home-shade"></div><div class="home-scan"></div></div>
  <header class="home-top"><div class="home-brand"></div>
    <button type="button" class="home-music" aria-pressed="true" hidden></button></header>
  <div class="home-in">
    <section class="home-main">
      <div class="home-hero"><div class="home-advisory">New Gretna</div><h1></h1></div>
      <div class="home-pick">
        <div class="home-notice" hidden></div>
        <div class="home-invites"></div>
                <div class="home-modes" role="group" aria-label="Game mode"></div>
        <button type="button" class="home-listen" hidden>Tap to listen</button>
        <div class="home-actions"><button type="button" class="home-play">Play</button><button type="button" class="home-new">New room</button></div>
        <p class="home-as"></p>
      </div>
    </section>
    <div class="home-stage"></div>
    <aside class="home-side">
      <div class="home-account"></div>
      <button type="button" class="home-look"><span><b>Character</b><small class="home-look-name"></small></span><i>Edit</i></button>
      <div class="home-head"><h2>Rooms</h2><span class="home-server"></span></div>
      <div class="home-rooms"><div class="home-empty">Looking for rooms…</div></div>
      <p class="home-hint">Play puts you in the busiest room with space. New room opens one of your own.</p>
      <div class="home-friends-sec"><div class="home-head"><h2>Friends</h2><span class="home-online"></span></div><div class="home-friends"></div></div>
      <h2>Settings</h2>
      <label class="home-set">Graphics <select class="home-quality"><option value="auto">Auto</option><option value="low">Low</option><option value="medium">Medium</option><option value="high">High</option></select></label>
      <label class="home-set">Resolution <select class="home-resolution"><option value="auto">Auto</option><option value="sharp">Sharp</option><option value="balanced">Balanced</option><option value="fast">Fast</option></select></label>
      <button type="button" class="home-controls"><b>Controls</b><small>Every key and button, by what you are doing</small></button>
      <button type="button" class="home-credits"><b>Credits</b><small>The artists and projects behind the game’s models, sounds and code</small></button>
      <p class="home-legal"><a href="/privacy.html" target="_blank" rel="noopener">Privacy</a> · <a href="/terms.html" target="_blank" rel="noopener">Terms</a></p>
    </aside>
  </div>`;
  // The working title, one word a line (the game's name lives in the page title, never in code).
  const title = root.querySelector('h1')!;
  for (const word of document.title.split(/\s+/).filter(Boolean)) title.append(Object.assign(document.createElement('span'), { textContent: word }));
  const brand = root.querySelector<HTMLDivElement>('.home-brand')!;
  const [first = '', ...rest] = document.title.split(/\s+/);
  brand.append(first, ...(rest.length ? [' ', Object.assign(document.createElement('span'), { textContent: rest.join(' ') })] : []));
  // The flight over the city and the menu theme stream in once the screen is up (never on a quick join).
  const media = root.querySelector<HTMLDivElement>('.home-media')!;
  const musicButton = root.querySelector<HTMLButtonElement>('.home-music')!;
  let stopBackdrop: (() => void) | null = null;
  let music: MenuMusic | null = null;
  const drawMusicButton = (): void => {
    const on = !!music && !music.isMuted;
    musicButton.setAttribute('aria-pressed', String(on));
    musicButton.setAttribute('aria-label', on ? 'Music on (tap to mute)' : 'Music off (tap to play)');
    musicButton.innerHTML = on
      ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M18.5 5.5a9 9 0 0 1 0 13"/></svg>'
      : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 6 6M22 9l-6 6"/></svg>';
  };
  // The preview ignores the game's saved mute (a visitor has never touched it) and doesn't change it.
  const preview = !!options.preview;
  if (preview) root.classList.add('home-preview');
  const listen = root.querySelector<HTMLButtonElement>('.home-listen')!;
  // Browsers won't start sound before a tap: until the music is audibly playing, a big prompt asks for one.
  const showListen = (): void => { listen.hidden = !preview || !music || music.playing; };
  listen.addEventListener('click', () => {
    music?.setMuted(false);
    drawMusicButton();
    showListen();
  });
  musicButton.addEventListener('click', () => {
    if (!music) return;
    music.setMuted(!music.isMuted);
    if (!preview) saveMuted(music.isMuted);
    drawMusicButton();
    showListen();
  });
  let closed = false;
  void loadMenuFiles().then((files) => {
    if (!files || closed) return;
    stopBackdrop = mountBackdrop(media, files);
    music = new MenuMusic(files.music, preview ? false : readMuted());
    for (const type of ['playing', 'pause'] as const) music.audio.addEventListener(type, showListen);
    musicButton.hidden = false;
    drawMusicButton();
    showListen();
  });
  const play = root.querySelector<HTMLButtonElement>('.home-play')!;
  if (preview) {
    // Nothing here talks to the server: no rooms, accounts or friends, and Play can't be pressed.
    play.textContent = 'Coming soon';
    play.disabled = true;
    root.querySelector<HTMLParagraphElement>('.home-as')!.textContent = 'A private look at the lobby. The game opens to everyone soon.';
    document.head.append(style);
    document.body.append(root);
    return () => {
      closed = true;
      music?.stop(0);
      stopBackdrop?.();
      root.remove();
      style.remove();
    };
  }
  const create = root.querySelector<HTMLButtonElement>('.home-new')!;
  const as = root.querySelector<HTMLParagraphElement>('.home-as')!;
  const server = root.querySelector<HTMLSpanElement>('.home-server')!;
  const list = root.querySelector<HTMLDivElement>('.home-rooms')!;
  const noticeBox = root.querySelector<HTMLDivElement>('.home-notice')!;
  const quality = root.querySelector<HTMLSelectElement>('.home-quality')!;
  root.querySelector<HTMLButtonElement>('.home-credits')!.addEventListener('click', () => showCredits());
  const controls = new ControlsScreen(() => detectTouch(location.search));
  root.querySelector<HTMLButtonElement>('.home-controls')!.addEventListener('click', () => controls.open());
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
    const tag = document.createElement('small');
    tag.textContent = MODE_TAGS[m];
    const name = document.createElement('b');
    name.textContent = MODE_CARDS[m].title;
    const blurb = document.createElement('span');
    blurb.textContent = MODE_CARDS[m].blurb;
    card.append(tag, name, blurb);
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
  const start = (room: string): void => {
    if (picked) return;
    picked = true;
    music?.stop();
    options.onPlay(room, mode);
  };
  // The invite gate: when the server wants a code and this browser has none saved, Play asks for it first. The server
  // checks it again on the socket, so this prompt is a courtesy, not the lock.
  const needsCode = accessRequired();
  let asking = false;
  const askForCode = (): Promise<boolean> => new Promise((resolve) => {
    const gate = document.createElement('div');
    gate.className = 'home-gate';
    gate.innerHTML = `<form><h2>Access code</h2><p>This game is invite-only. Enter the code you were given.</p>
      <input type="password" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Access code" />
      <p class="home-gate-err" role="alert"></p>
      <div class="home-gate-row"><button type="button">Cancel</button><button type="submit">Enter</button></div></form>`;
    const form = gate.querySelector('form')!;
    const input = gate.querySelector('input')!;
    const err = gate.querySelector<HTMLElement>('.home-gate-err')!;
    const enter = gate.querySelector<HTMLButtonElement>('button[type=submit]')!;
    const done = (ok: boolean): void => { gate.remove(); asking = false; resolve(ok); };
    gate.querySelector('button[type=button]')!.addEventListener('click', () => done(false));
    form.addEventListener('submit', (event) => {
      event.preventDefault();
      const code = input.value.trim();
      if (!code) return;
      enter.disabled = true;
      void verifyAccessCode(code).then((check) => {
        if (check === 'ok') {
          saveAccessCode(code);
          return done(true);
        }
        enter.disabled = false;
        err.textContent = codeProblem(check);
        input.select();
      });
    });
    asking = true;
    root.append(gate);
    input.focus();
  });
  const go = (room: string): void => {
    if (picked || asking) return;
    void needsCode.then((needed) => {
      if (!needed || storedAccessCode()) return start(room);
      return askForCode().then((ok) => { if (ok) start(room); });
    });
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
  // Sent back for a missing or changed code: ask at once, so the player isn't left to find Play again.
  if (options.notice?.kind === 'access') window.setTimeout(() => go(''), 0);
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
      // The bar beside a room is its crowd level: calm, busy, or full.
      const share = room.players / Math.max(1, room.capacity);
      row.dataset.level = room.full || share >= 0.8 ? 'full' : share >= 0.4 ? 'busy' : 'calm';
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
    closed = true;
    music?.stop(0);
    stopBackdrop?.();
    stopped = true;
    closeEditor?.();
    clearTimeout(timer);
    stopAccount();
    friends.dispose();
    controls.dispose();
    root.remove();
    style.remove();
  };
}
