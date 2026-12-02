import { mountFriendsPanel, type FriendsPanel } from './friends-panel';
import type { Invite } from './friends';
import type { SettingsMenu } from './settings-menu';

const CSS = `.fg-toast{position:fixed;top:calc(env(safe-area-inset-top) + 156px);left:50%;z-index:26;transform:translateX(-50%);width:min(380px,calc(100vw - 32px));display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:10px;padding:12px 10px 12px 14px;border-radius:14px;background:linear-gradient(180deg,rgba(24,44,32,.95),rgba(14,24,18,.95));border:1px solid rgba(123,216,143,.45);box-shadow:0 12px 32px rgba(0,0,0,.45);font:15px/1.35 system-ui,sans-serif;color:#f2f4f0;animation:fg-in .25s ease-out}
.fg-toast[hidden]{display:none}
.fg-toast b{font-weight:700}
.fg-toast small{display:block;font-size:12px;opacity:.7}
.fg-toast button{font:inherit;border:0;border-radius:10px;cursor:pointer;touch-action:manipulation}
.fg-toast .fg-join{padding:8px 16px;background:#7bd88f;color:#08200f;font-weight:700}
.fg-toast .fg-x{width:34px;height:34px;padding:0;background:none;color:#f2f4f0;font-size:20px;opacity:.6}
@keyframes fg-in{from{opacity:0;transform:translate(-50%,-8px)}to{opacity:1;transform:translate(-50%,0)}}
.fg-menu .sm-card{width:min(440px,100%)}
.fg-menu .fg-body{display:flex;flex-direction:column;gap:12px}`;

/** An invite toast stays up this long unless answered. */
const TOAST_MS = 20_000;

export interface InGameFriendsOptions {
  settings: SettingsMenu;
  /** Leave this room for a friend's. */
  onJoin(room: string): void;
  /** The room this page is in now. */
  here(): string;
}

/**
 * Friends while playing (O3): a Friends row in the settings menu opens the list, where online friends can be invited
 * to this room (or joined in theirs), and a friend's invite shows as a toast with Join. Only for a signed-in player;
 * belongs to the world session (dispose tears it all down).
 */
export class InGameFriends {
  private readonly style = document.createElement('style');
  private readonly menu = document.createElement('div');
  private readonly title = document.createElement('span');
  private readonly toast = document.createElement('div');
  private panel: FriendsPanel | null = null;
  /** Invites already shown as a toast (from|room|sent), so a poll doesn't show the same one again. */
  private readonly toasted = new Set<string>();
  private toastTimer = 0;

  constructor(private readonly options: InGameFriendsOptions) {
    this.style.textContent = CSS;
    document.head.append(this.style);
    this.toast.className = 'fg-toast';
    this.toast.hidden = true;
    this.toast.setAttribute('role', 'status');
    document.body.append(this.toast);
  }

  /** The Hello said who we are: a signed-in player gets friends (once per session; a resume keeps them). */
  signedIn(username: string | null): void {
    if (!username || this.panel) return;
    this.buildMenu();
    const body = this.menu.querySelector<HTMLDivElement>('.fg-body')!;
    const invites = document.createElement('div');
    const list = document.createElement('div');
    body.append(invites, list);
    this.panel = mountFriendsPanel(list, invites, {
      onJoin: (room) => this.join(room),
      here: () => this.options.here(),
      inGame: true,
      onChange: (state) => {
        const fresh = state?.invites.find((i) => !this.toasted.has(keyOf(i)));
        if (fresh) this.showToast(fresh);
      },
    });
    this.panel.setUser(username);
    this.options.settings.addAction({
      id: 'friends',
      title: 'Friends',
      detail: 'See who’s online, invite friends to this room, or join theirs.',
      onClick: () => this.open(),
    });
  }

  get isOpen(): boolean {
    return this.menu.classList.contains('open');
  }

  open(): void {
    this.options.settings.close();
    document.exitPointerLock?.();
    this.title.textContent = this.options.settings.roomName;
    this.menu.classList.add('open');
    this.panel?.refresh();
  }

  close(): void {
    this.menu.classList.remove('open');
  }

  dispose(): void {
    clearTimeout(this.toastTimer);
    window.removeEventListener('keydown', this.onKey);
    this.panel?.dispose();
    this.menu.remove();
    this.toast.remove();
    this.style.remove();
  }

  private join(room: string): void {
    this.close();
    this.toast.hidden = true;
    this.options.onJoin(room);
  }

  private buildMenu(): void {
    // The settings menu's look (its stylesheet is up for as long as the world is).
    this.menu.className = 'sm fg-menu';
    this.menu.setAttribute('role', 'dialog');
    this.menu.setAttribute('aria-modal', 'true');
    this.menu.setAttribute('aria-label', 'Friends');
    const card = document.createElement('div');
    card.className = 'sm-card';
    const head = document.createElement('div');
    head.className = 'sm-head';
    const h = document.createElement('h2');
    h.textContent = 'Friends';
    head.append(h, this.title);
    const body = document.createElement('div');
    body.className = 'fg-body';
    const foot = document.createElement('div');
    foot.className = 'sm-foot';
    const back = document.createElement('button');
    back.type = 'button';
    back.className = 'sm-resume';
    back.textContent = 'Back to the game';
    back.addEventListener('click', () => this.close());
    foot.append(back);
    card.append(head, body, foot);
    this.menu.append(card);
    this.menu.addEventListener('pointerdown', (e) => { if (e.target === this.menu) this.close(); });
    window.addEventListener('keydown', this.onKey);
    document.body.append(this.menu);
  }

  private showToast(invite: Invite): void {
    this.toasted.add(keyOf(invite));
    if (this.isOpen) return; // the open list shows it already
    clearTimeout(this.toastTimer);
    const text = document.createElement('div');
    const who = document.createElement('b');
    who.textContent = invite.username;
    const where = document.createElement('small');
    const locked = !!document.pointerLockElement;
    where.textContent = `${invite.room.name} · ${invite.room.players}/${invite.room.capacity} players${locked ? ' · Esc frees the mouse' : ''}`;
    text.append(who, ' invited you', where);
    const join = document.createElement('button');
    join.type = 'button';
    join.className = 'fg-join';
    join.textContent = 'Join';
    join.addEventListener('click', () => this.join(invite.room.id));
    const x = document.createElement('button');
    x.type = 'button';
    x.className = 'fg-x';
    x.textContent = '×';
    x.setAttribute('aria-label', 'Dismiss invite');
    x.addEventListener('click', () => { this.toast.hidden = true; });
    this.toast.replaceChildren(text, join, x);
    this.toast.hidden = false;
    this.toastTimer = window.setTimeout(() => { this.toast.hidden = true; }, TOAST_MS);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && this.isOpen) this.close();
  };
}

const keyOf = (invite: Invite): string => `${invite.from}|${invite.room.id}|${invite.at}`;
