import { USERNAME_CHANGE_DAYS, usernameShapeProblem } from '@game/shared';
import { accounts, AccountRequestError, type AccountClient, type AccountView } from './account';
import { syncAccountLook } from './player-look';

export const ACCOUNT_CSS = `.acct{margin:0 0 16px;padding:14px;border-radius:12px;background:rgba(255,255,255,.06)}
.acct[hidden]{display:none}
.acct p{margin:0 0 10px}
.acct small{display:block;opacity:.7;font-size:13px}
.acct-who{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.acct-who b{font-size:17px}
.acct-who .acct-cash{color:#9fe0a0;font-variant-numeric:tabular-nums}
.acct-who .acct-role{font-size:12px;padding:2px 8px;border-radius:999px;background:rgba(255,210,122,.18);color:#ffe2a8;text-transform:capitalize}
.acct-signin{min-height:44px;display:flex;align-items:center;color-scheme:light}
.home .acct-dev{padding:10px 16px;background:#fff;color:#1f1f1f;font-weight:600;border-radius:999px}
.acct-links{display:flex;gap:14px;flex-wrap:wrap;margin-top:10px}
.home .acct-links button{padding:0;background:none;color:#ffd27a;font-size:14px;text-decoration:underline}
.acct-form{display:flex;gap:8px}
.acct-form input{flex:1;min-width:0;font:inherit;color:#f2f4f0;background:#1b2226;border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:10px 12px}
.home .acct-form button{padding:10px 16px;background:#ffd27a;color:#1a1408;font-weight:700}
.home .acct-form button.acct-danger{background:#e0604f;color:#fff}
.acct-msg{margin-top:8px;font-size:13px;opacity:.85}
.acct-msg:empty{display:none}
.acct-msg.ok{color:#9fe0a0}
.acct-msg.bad{color:#ff9d8f}
.home-legal{margin-top:28px;font-size:13px;opacity:.6}
.home-legal a{color:inherit}`;


type View = 'loading' | 'off' | 'guest' | 'name' | 'signed' | 'rename' | 'delete' | 'error';

/** The owner's page, on the same game server as this page (`?server=` carries over). */
const adminUrl = (): string => {
  const server = new URLSearchParams(location.search).get('server');
  return server ? `/admin.html?server=${encodeURIComponent(server)}` : '/admin.html';
};

const money = (n: number): string => `$${n.toLocaleString('en-US')}`;

/**
 * The home screen's account box: play as a guest or sign in with Google; pick a username after the first sign-in;
 * then who you are, your saved cash, and change name, sign out and delete account. Hidden when the server has
 * accounts off. `onReady` says whether Play may go ahead (not while a signed-in player still has no username), and the
 * username the player will play under (null for a guest).
 */
export function mountAccountPanel(box: HTMLElement, onReady: (canPlay: boolean, note: string, username: string | null) => void, onLook?: () => void): () => void {
  let client: AccountClient | null = null;
  let me: AccountView | null = null;
  let view: View = 'loading';
  let message = '';
  let messageKind: '' | 'ok' | 'bad' = '';
  let stopped = false;
  let checkTimer = 0;
  /** Closes the feature-request panel when it's open. */
  let closeRequests: (() => void) | null = null;
  /** Back from checkout (`?fr=<id>`): open the feature-request panel on that request once signed in. */
  const returnedFrom = new URLSearchParams(location.search).get('fr');
  if (returnedFrom) {
    const url = new URL(location.href);
    url.searchParams.delete('fr');
    history.replaceState(history.state, '', url);
  }

  /** Player feature requests (O5): the panel's code loads only when it opens. */
  const openRequests = (focus: string | null = null): void => {
    if (!client || closeRequests) return;
    const c = client;
    void import('./feature-requests-panel').then(({ openFeatureRequests }) => {
      if (stopped || closeRequests) return;
      closeRequests = openFeatureRequests(c, focus, () => { closeRequests = null; });
    });
  };
  /** The public feature board (FR6): open to guests too; its code loads only when it opens. */
  let closeBoard: (() => void) | null = null;
  const openBoard = (focus: string | null = null): void => {
    if (!client || closeBoard) return;
    const c = client;
    void import('./feature-board-panel').then(({ openFeatureBoard }) => {
      if (stopped || closeBoard) return;
      closeBoard = openFeatureBoard(c, () => { closeBoard = null; }, focus);
    });
  };
  /** Back from a sponsor checkout (`?board=<id>`): open the board on that request. */
  const boardReturn = new URLSearchParams(location.search).get('board');
  if (boardReturn) {
    const url = new URL(location.href);
    url.searchParams.delete('board');
    history.replaceState(history.state, '', url);
  }
  /** The feature-request inbox (FR8): unread count on the link; its panel's code loads only when it opens. */
  let unread = 0;
  let closeInbox: (() => void) | null = null;
  const openInbox = (): void => {
    if (!client || closeInbox) return;
    const c = client;
    void import('./feature-inbox-panel').then(({ openFeatureInbox }) => {
      if (stopped || closeInbox) return;
      closeInbox = openFeatureInbox(c, (item) => (item.mine || !c.featureRequests?.board ? openRequests(item.requestId) : openBoard(item.requestId)), (n) => {
        unread = n;
        const a = box.querySelector('.acct-inbox');
        if (a) a.textContent = inboxLabel(unread);
      }, () => { closeInbox = null; });
    });
  };
  const boardLinks = (): HTMLButtonElement[] => (client?.featureRequests?.board ? [link('Feature board', () => openBoard(), 'acct-board')] : []);
  box.className = 'acct';
  box.hidden = true;

  const say = (text: string, kind: '' | 'ok' | 'bad' = ''): void => {
    message = text;
    messageKind = kind;
    const el = box.querySelector('.acct-msg');
    if (el) {
      el.textContent = text;
      el.className = `acct-msg ${kind}`;
    }
  };

  const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };
  const link = (text: string, onClick: () => void, cls = ''): HTMLButtonElement => {
    const b = el('button', { type: 'button', textContent: text, className: cls });
    b.addEventListener('click', onClick);
    return b;
  };
  const msg = (): HTMLDivElement => el('div', { className: `acct-msg ${messageKind}`, textContent: message });

  /** A username field that checks as the player types, and saves on submit. */
  const nameForm = (initial: string, submitLabel: string, onSaved: () => void): HTMLFormElement => {
    const input = el('input', { type: 'text', value: initial, maxLength: 16, autocomplete: 'off', spellcheck: false, placeholder: 'Username', className: 'acct-name' });
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('aria-label', 'Username');
    const save = el('button', { type: 'submit', textContent: submitLabel });
    const form = el('form', { className: 'acct-form' }, input, save);
    input.addEventListener('input', () => {
      clearTimeout(checkTimer);
      const name = input.value.trim();
      const shape = name ? usernameShapeProblem(name) : null;
      if (!name) return say('');
      if (shape) return say(shape, 'bad');
      say('Checking…');
      checkTimer = window.setTimeout(() => {
        void client?.checkName(name).then((problem) => {
          if (input.isConnected && input.value.trim() === name) say(problem ?? `${name} is free`, problem ? 'bad' : 'ok');
        }, () => say(''));
      }, 350);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      const shape = usernameShapeProblem(name);
      if (shape) return say(shape, 'bad');
      // A name check still waiting would say "<name> is free" under the saved name.
      clearTimeout(checkTimer);
      save.disabled = true;
      client!.setName(name).then((account) => {
        me = account;
        say('');
        onSaved();
      }, (error: unknown) => {
        save.disabled = false;
        say(error instanceof Error ? error.message : 'Could not save that name', 'bad');
      });
    });
    return form;
  };

  /** The character's look follows the account (an account's saved look wins; else the browser's is saved to it). */
  const lookSync = (account: AccountView): void => {
    if (syncAccountLook(account.progress.look, (hex) => client!.saveLook(hex)) === 'account') onLook?.();
  };

  const render = (): void => {
    if (stopped) return;
    box.hidden = view === 'loading' || view === 'off';
    box.dataset.state = view;
    box.replaceChildren();
    const gate = (canPlay: boolean, note = ''): void => onReady(canPlay, note, view === 'signed' || view === 'rename' || view === 'delete' ? me?.username ?? null : null);
    switch (view) {
      case 'loading':
      case 'off':
        gate(true);
        return;
      case 'error':
        box.append(el('p', { textContent: 'Accounts are unavailable right now. You can still play as a guest.' }), msg());
        gate(true);
        return;
      case 'guest': {
        const slot = el('div', { className: 'acct-signin' });
        const guestLinks = boardLinks();
        box.append(el('p', {}, 'Playing as a guest. ', el('small', { textContent: 'Sign in to keep your cash and stats, and pick a username.' })), slot, ...(guestLinks.length ? [el('div', { className: 'acct-links' }, ...guestLinks)] : []), msg());
        client!.renderSignIn(slot, (account) => {
          me = account;
          lookSync(account);
          view = account.username ? 'signed' : 'name';
          say('');
          render();
        }, (text) => say(text, 'bad')).catch(() => say('Google sign-in couldn’t load. You can still play as a guest.', 'bad'));
        gate(true);
        return;
      }
      case 'name':
        box.append(el('p', {}, el('b', { textContent: 'Pick a username' }), el('small', { textContent: `3–16 letters, numbers or _. Other players see it. You can change it once every ${USERNAME_CHANGE_DAYS} days.` })), nameForm('', 'Save', () => { view = 'signed'; render(); }), msg(), el('div', { className: 'acct-links' }, link('Sign out', () => void signOut())));
        gate(false, 'Pick a username to play, or sign out to play as a guest.');
        return;
      case 'signed': {
        const a = me!;
        const who = el('div', { className: 'acct-who' }, el('span', { textContent: 'Signed in as' }), el('b', { className: 'acct-username', textContent: a.username ?? '' }), el('span', { className: 'acct-cash', textContent: money(a.progress.cash) }));
        if (a.role !== 'player') who.append(el('span', { className: 'acct-role', textContent: a.role }));
        const stats = el('small', { textContent: `${a.progress.kills} kills · ${a.progress.deaths} deaths · ${Math.floor(a.progress.secondsPlayed / 3600)} h ${Math.floor((a.progress.secondsPlayed % 3600) / 60)} min played` });
        const links = el('div', { className: 'acct-links' },
          ...(client?.featureRequests ? [link('Request a feature', () => openRequests(), 'acct-fr')] : []),
          ...boardLinks(),
          ...(client?.featureRequests ? [link(inboxLabel(unread), () => openInbox(), 'acct-inbox')] : []),
          ...(client?.featureRequests && (a.role === 'owner' || a.role === 'admin') ? [link('Review requests', () => window.open(adminUrl(), '_blank', 'noopener'), 'acct-fr-admin')] : []),
          link('Change name', () => { view = 'rename'; say(a.renameAt ? `You can change it again on ${new Date(a.renameAt).toLocaleDateString()}.` : ''); render(); }),
          link('Sign out', () => void signOut()),
          link('Sign out everywhere', () => void signOutEverywhere(), 'acct-everywhere'),
          link('Delete account', () => { view = 'delete'; say(''); render(); }));
        box.append(who, stats, links, msg());
        gate(true);
        return;
      }
      case 'rename':
        box.append(el('p', {}, el('b', { textContent: 'Change your username' })), nameForm(me?.username ?? '', 'Save', () => { view = 'signed'; render(); }), msg(), el('div', { className: 'acct-links' }, link('Cancel', () => { view = 'signed'; say(''); render(); })));
        gate(true);
        return;
      case 'delete': {
        const input = el('input', { type: 'text', placeholder: me?.username ?? '', autocomplete: 'off', className: 'acct-confirm' });
        input.setAttribute('aria-label', 'Type your username to confirm');
        input.addEventListener('input', () => say(''));
        const go = el('button', { type: 'submit', textContent: 'Delete', className: 'acct-danger' });
        const form = el('form', { className: 'acct-form' }, input, go);
        form.addEventListener('submit', (e) => {
          e.preventDefault();
          if (input.value.trim().toLowerCase() !== (me?.username ?? '').toLowerCase()) return say('Type your username exactly to confirm.', 'bad');
          go.disabled = true;
          client!.deleteAccount().then(() => {
            me = null;
            view = 'guest';
            say('Your account and everything saved with it are deleted.', 'ok');
            render();
          }, (error: unknown) => {
            go.disabled = false;
            say(error instanceof Error ? error.message : 'Could not delete the account', 'bad');
          });
        });
        box.append(el('p', {}, el('b', { textContent: 'Delete your account?' }), el('small', { textContent: 'Your username, cash, stats and unlocks are deleted for good, and you’re signed out everywhere. This can’t be undone. Type your username to confirm.' })), form, msg(), el('div', { className: 'acct-links' }, link('Cancel', () => { view = 'signed'; say(''); render(); })));
        gate(true);
        return;
      }
    }
  };

  const signOut = async (): Promise<void> => {
    await client?.signOut();
    me = null;
    view = 'guest';
    say('Signed out. You’re playing as a guest.');
    render();
  };

  const signOutEverywhere = async (): Promise<void> => {
    try {
      await client?.signOutEverywhere();
    } catch (error) {
      return say(error instanceof Error ? error.message : 'Could not sign out everywhere', 'bad');
    }
    me = null;
    view = 'guest';
    say('Signed out on every device. You’re playing as a guest.');
    render();
  };

  const refresh = async (): Promise<void> => {
    try {
      client ??= await accounts();
      if (!client.enabled) view = 'off';
      else {
        me = await client.me();
        if (me) lookSync(me);
        view = !me ? 'guest' : me.username ? 'signed' : 'name';
        if (returnedFrom && view === 'signed' && client.featureRequests) openRequests(returnedFrom);
        if (boardReturn && client.featureRequests?.board) openBoard(boardReturn);
        if (me?.username && client.featureRequests) {
          unread = await client.api<{ unread: number }>('GET', '/api/fr/inbox').then((r) => r.unread, () => 0);
        }
      }
    } catch (error) {
      if (error instanceof AccountRequestError) say(error.message, 'bad');
      view = 'error';
    }
    render();
  };

  render();
  void refresh();
  return () => {
    stopped = true;
    clearTimeout(checkTimer);
    closeRequests?.();
    closeBoard?.();
    closeInbox?.();
  };
}

/** The account box's inbox link: "Inbox" or "Inbox (3)". */
export function inboxLabel(unread: number): string {
  return unread > 0 ? `Inbox (${unread > 99 ? '99+' : unread})` : 'Inbox';
}
