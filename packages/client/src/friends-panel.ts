import { usernameShapeProblem } from '@game/shared';
import { accounts, type AccountClient } from './account';
import { friendRow, parseFriends, requestResultText, type Friend, type FriendsState, type Invite } from './friends';

export const FRIENDS_CSS = `.fr{display:flex;flex-direction:column;gap:6px;font:15px/1.4 system-ui,sans-serif;color:#f2f4f0}
.fr button{font:inherit;border:0;border-radius:10px;cursor:pointer;touch-action:manipulation}
.fr button:disabled{opacity:.45;cursor:default}
.fr-note{padding:12px 14px;border-radius:12px;background:rgba(255,255,255,.06);font-size:14px;opacity:.8}
.fr-label{margin:8px 2px 2px;font-size:12px;letter-spacing:.06em;text-transform:uppercase;opacity:.55}
.fr-row{display:grid;grid-template-columns:auto 1fr auto auto;align-items:center;gap:10px;min-height:52px;padding:8px 8px 8px 14px;border-radius:12px;background:rgba(255,255,255,.06)}
.fr-row.offline{background:rgba(255,255,255,.035)}
.fr-row.offline .fr-who b{opacity:.7}
.fr-dot{width:9px;height:9px;border-radius:50%;background:rgba(255,255,255,.25)}
.fr-dot.menu{background:#7fb8ff}
.fr-dot.playing{background:#7bd88f;box-shadow:0 0 0 3px rgba(123,216,143,.18)}
.fr-who{min-width:0}
.fr-main{display:flex;gap:6px}
.fr-who b{display:block;font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fr-who small{display:block;font-size:12px;opacity:.65;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.fr .fr-go{padding:8px 14px;min-width:64px;background:#ffd27a;color:#1a1408;font-weight:700}
.fr .fr-plain{padding:8px 12px;background:rgba(255,255,255,.12);color:#f2f4f0;font-weight:600}
.fr .fr-more{width:34px;height:34px;padding:0;background:none;color:#f2f4f0;font-size:18px;line-height:1;opacity:.6}
.fr .fr-more:hover,.fr .fr-more[aria-expanded=true]{opacity:1;background:rgba(255,255,255,.1)}
.fr-acts{grid-column:1/-1;display:flex;gap:8px;justify-content:flex-end;padding-top:4px}
.fr .fr-danger{padding:7px 12px;background:rgba(224,96,79,.22);color:#ffb3a8;font-weight:600}
.fr-req{grid-template-columns:auto 1fr auto auto}
.fr-req .fr-dot{background:#ffd27a}
.fr-add{display:flex;gap:8px;margin-top:6px}
.fr-add input{flex:1;min-width:0;font:inherit;color:#f2f4f0;background:#1b2226;border:1px solid rgba(255,255,255,.2);border-radius:10px;padding:10px 12px}
.fr-add input:focus{outline:2px solid #ffd27a;outline-offset:1px}
.fr .fr-add button{padding:10px 16px;background:rgba(255,255,255,.14);color:#f2f4f0;font-weight:700}
.fr-msg{margin:2px 2px 0;font-size:13px;opacity:.85}
.fr-msg:empty{display:none}
.fr-msg.ok{color:#9fe0a0}.fr-msg.bad{color:#ff9d8f}
.fr .fr-toggle{align-self:flex-start;margin-top:6px;padding:0 2px;background:none;color:#f2f4f0;font-size:13px;opacity:.6;text-decoration:underline}
.fr-empty{padding:4px 2px;font-size:14px;opacity:.6}
.fr-invites{display:flex;flex-direction:column;gap:8px;margin:0 0 16px}
.fr-invites:empty{display:none}
.fr-invite{display:grid;grid-template-columns:1fr auto auto;align-items:center;gap:10px;padding:12px 10px 12px 14px;border-radius:12px;background:linear-gradient(90deg,rgba(123,216,143,.2),rgba(123,216,143,.08));border:1px solid rgba(123,216,143,.35);font:15px/1.4 system-ui,sans-serif;color:#f2f4f0}
.fr-invite b{font-weight:700}
.fr-invite small{display:block;font-size:12px;opacity:.7}
.fr-invite button{font:inherit;border:0;border-radius:10px;cursor:pointer;touch-action:manipulation}
.fr-invite .fr-go{padding:8px 16px;background:#7bd88f;color:#08200f;font-weight:700}
.fr-invite .fr-x{width:34px;height:34px;padding:0;background:none;color:#f2f4f0;font-size:20px;opacity:.6}`;

/** The home screen polls this often; the server counts a player as "in the menu" for 45 s after a poll. */
export const FRIENDS_POLL_MS = 15_000;

export interface FriendsPanelOptions {
  /** Join a friend's room (from a Join on their row, or an invite). */
  onJoin(room: string): void;
  /** The friends list changed (the room list shows who is where). */
  onChange?(state: FriendsState | null): void;
  /** In game: the room this page is in. Online friends elsewhere get Invite; friends here say so. */
  here?: () => string;
  /** In game: this poll mustn't mark us as in the menu. */
  inGame?: boolean;
}

export interface FriendsPanel {
  /** Who is signed in now: a username starts the panel, null shows the sign-in hint (or nothing with accounts off). */
  setUser(username: string | null): void;
  /** Fetches now (after opening the in-game list, say). */
  refresh(): void;
  readonly state: FriendsState | null;
  dispose(): void;
}

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, props: Partial<HTMLElementTagNameMap[K]> = {}, ...children: (Node | string)[]): HTMLElementTagNameMap[K] => {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...children);
  return node;
};

/**
 * Friends (docs/ONLINE.md, O3): who is playing and where, requests, adding by exact username, remove and block, and
 * invites, each with Join. `box` holds the list; `invitesBox`, if given, holds the invites (the home screen puts them
 * near the top, where they're seen). Polls every 15 s while a named account is signed in. Plain DOM.
 */
export function mountFriendsPanel(box: HTMLElement, invitesBox: HTMLElement | null, options: FriendsPanelOptions): FriendsPanel {
  const style = el('style', { textContent: FRIENDS_CSS });
  document.head.append(style);
  box.classList.add('fr');
  box.hidden = true;
  if (invitesBox) invitesBox.classList.add('fr-invites');
  let client: AccountClient | null = null;
  let username: string | null = null;
  let state: FriendsState | null = null;
  let timer = 0;
  let stopped = false;
  let message = '';
  let messageKind: '' | 'ok' | 'bad' = '';
  let open = ''; // the row whose ⋯ actions show
  let showBlocked = false;
  let draft = '';
  let failed = false;
  let generation = 0;

  const say = (text: string, kind: '' | 'ok' | 'bad' = ''): void => {
    message = text;
    messageKind = kind;
    render();
  };
  const errorText = (error: unknown): string => (error instanceof Error ? error.message : 'Something went wrong');

  const act = (work: (c: AccountClient) => Promise<unknown>, done?: string): void => {
    if (!client) return;
    work(client).then(() => {
      if (done) say(done, 'ok');
      refresh();
    }, (error: unknown) => say(errorText(error), 'bad'));
  };

  const button = (text: string, cls: string, onClick: () => void, title = ''): HTMLButtonElement => {
    const b = el('button', { type: 'button', textContent: text, className: cls, title });
    b.addEventListener('click', onClick);
    return b;
  };

  const friendItem = (f: Friend): HTMLDivElement => {
    const here = options.here?.() ?? '';
    const row = friendRow(f, here);
    const item = el('div', { className: `fr-row ${f.presence}` });
    item.dataset.friend = f.username;
    const who = el('div', { className: 'fr-who' }, el('b', { textContent: f.username }), el('small', { textContent: row.status }));
    const main = el('span', { className: 'fr-main' });
    // In game, an online friend who isn't here can be invited.
    if (here && f.presence !== 'offline' && f.room?.id !== here) main.append(button('Invite', 'fr-go', () => act((c) => c.invite(f.id), `Invited ${f.username}. They’ll see it on their screen.`)));
    if (row.join === 'join' && f.room) {
      const room = f.room.id;
      main.append(button('Join', here ? 'fr-plain' : 'fr-go', () => options.onJoin(room), `Join ${f.room.name}`));
    } else if (row.join === 'full') {
      const full = button('Full', 'fr-plain', () => {}, 'Their room is full');
      full.disabled = true;
      main.append(full);
    }
    const more = button('⋯', 'fr-more', () => { open = open === f.id ? '' : f.id; render(); }, 'More');
    more.setAttribute('aria-expanded', String(open === f.id));
    more.setAttribute('aria-label', `More for ${f.username}`);
    item.append(el('span', { className: `fr-dot ${f.presence}` }), who, main, more);
    if (open === f.id) {
      item.append(el('div', { className: 'fr-acts' },
        button('Remove friend', 'fr-plain', () => { open = ''; act((c) => c.friendAction('remove', f.id), `Removed ${f.username}.`); }),
        button('Block', 'fr-danger', () => { open = ''; act((c) => c.friendAction('block', f.id), `Blocked ${f.username}. They can’t send you requests.`); })));
    }
    return item;
  };

  const renderInvites = (): void => {
    if (!invitesBox) return;
    invitesBox.replaceChildren();
    for (const invite of state?.invites ?? []) invitesBox.append(inviteItem(invite));
  };

  const inviteItem = (invite: Invite): HTMLDivElement => {
    const full = invite.room.players >= invite.room.capacity;
    const join = button(full ? 'Full' : 'Join', 'fr-go', () => options.onJoin(invite.room.id));
    join.disabled = full;
    const dismiss = button('×', 'fr-x', () => {
      if (state) state = { ...state, invites: state.invites.filter((i) => i !== invite) };
      render();
      void client?.dismissInvite(invite.from).catch(() => {});
    }, 'Dismiss');
    dismiss.setAttribute('aria-label', 'Dismiss invite');
    const item = el('div', { className: 'fr-invite' }, el('div', {}, el('b', { textContent: invite.username }), ' invited you', el('small', { textContent: `${invite.room.name} · ${invite.room.players}/${invite.room.capacity} players` })), join, dismiss);
    item.dataset.from = invite.username;
    return item;
  };

  const render = (): void => {
    if (stopped) return;
    box.replaceChildren();
    if (!client?.enabled) {
      box.hidden = true;
      renderInvites();
      return;
    }
    box.hidden = false;
    if (!username) {
      box.append(el('div', { className: 'fr-note', textContent: 'Sign in to add friends, see who’s online and join their games.' }));
      renderInvites();
      return;
    }
    renderInvites();
    if (!state) {
      box.append(el('div', { className: 'fr-empty', textContent: failed ? 'Friends can’t be loaded right now.' : 'Loading friends…' }));
    } else {
      if (state.incoming.length) {
        box.append(el('div', { className: 'fr-label', textContent: 'Requests' }));
        for (const r of state.incoming) {
          const item = el('div', { className: 'fr-row fr-req' }, el('span', { className: 'fr-dot' }), el('div', { className: 'fr-who' }, el('b', { textContent: r.username }), el('small', { textContent: 'Wants to be friends' })),
            button('Accept', 'fr-go', () => act((c) => c.friendAction('accept', r.id), `You and ${r.username} are friends now.`)),
            button('Decline', 'fr-plain', () => act((c) => c.friendAction('remove', r.id))));
          item.dataset.request = r.username;
          box.append(item);
        }
      }
      if (state.friends.length) {
        if (state.incoming.length) box.append(el('div', { className: 'fr-label', textContent: 'Friends' }));
        for (const f of state.friends) box.append(friendItem(f));
      } else box.append(el('div', { className: 'fr-empty', textContent: 'No friends yet. Add someone by their username.' }));
      if (state.outgoing.length) {
        box.append(el('div', { className: 'fr-label', textContent: 'Sent' }));
        for (const r of state.outgoing) {
          const item = el('div', { className: 'fr-row fr-req offline' }, el('span', { className: 'fr-dot' }), el('div', { className: 'fr-who' }, el('b', { textContent: r.username }), el('small', { textContent: 'Waiting for them to accept' })),
            button('Cancel', 'fr-plain', () => act((c) => c.friendAction('remove', r.id))), el('span'));
          item.dataset.sent = r.username;
          box.append(item);
        }
      }
    }
    const input = el('input', { type: 'text', value: draft, maxLength: 16, autocomplete: 'off', spellcheck: false, placeholder: 'Add a friend by username', className: 'fr-name' });
    input.setAttribute('autocapitalize', 'off');
    input.setAttribute('aria-label', 'Friend’s username');
    input.addEventListener('input', () => { draft = input.value; });
    // Typing a name mustn't drive the game (W walks, M opens the map): keys stop here, except Esc, which closes menus.
    const keep = (e: KeyboardEvent): void => { if (e.code !== 'Escape') e.stopPropagation(); };
    input.addEventListener('keydown', keep);
    input.addEventListener('keyup', keep);
    const add = el('button', { type: 'submit', textContent: 'Add' });
    const form = el('form', { className: 'fr-add' }, input, add);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      if (!name) return;
      const shape = usernameShapeProblem(name);
      if (shape) return say('No player has that name', 'bad');
      add.disabled = true;
      client!.addFriend(name).then((result) => {
        draft = '';
        say(requestResultText(result, name), 'ok');
        refresh();
      }, (error: unknown) => { add.disabled = false; say(errorText(error), 'bad'); });
    });
    box.append(form, el('div', { className: `fr-msg ${messageKind}`, textContent: message }));
    if (state?.blocked.length) {
      box.append(button(`${showBlocked ? 'Hide' : 'Show'} blocked (${state.blocked.length})`, 'fr-toggle', () => { showBlocked = !showBlocked; render(); }));
      if (showBlocked) {
        for (const b of state.blocked) {
          box.append(el('div', { className: 'fr-row fr-req offline' }, el('span', { className: 'fr-dot' }), el('div', { className: 'fr-who' }, el('b', { textContent: b.username }), el('small', { textContent: 'Blocked' })),
            button('Unblock', 'fr-plain', () => act((c) => c.friendAction('unblock', b.id), `Unblocked ${b.username}.`)), el('span')));
        }
      }
    }
    // Keep typing where it was when a poll re-renders the list.
    if (focused) {
      input.focus({ preventScroll: true });
      input.setSelectionRange(input.value.length, input.value.length);
    }
  };
  let focused = false;
  box.addEventListener('focusin', (e) => { focused = (e.target as HTMLElement).classList.contains('fr-name'); });
  box.addEventListener('focusout', (e) => { if ((e.target as HTMLElement).classList.contains('fr-name')) focused = false; });

  const refresh = (): void => {
    clearTimeout(timer);
    if (stopped || !client || !username) return;
    const mine = ++generation;
    client.friends(!options.inGame).then((body) => {
      if (mine !== generation || stopped) return;
      state = parseFriends(body);
      failed = !state;
    }, () => {
      if (mine !== generation || stopped) return;
      failed = true;
    }).finally(() => {
      if (mine !== generation || stopped) return;
      render();
      options.onChange?.(state);
      timer = window.setTimeout(refresh, FRIENDS_POLL_MS);
    });
  };

  void accounts().then((c) => {
    client = c;
    render();
    options.onChange?.(state);
    refresh();
  });

  return {
    setUser(name) {
      if (name === username) return;
      username = name;
      state = null;
      failed = false;
      message = '';
      generation++;
      clearTimeout(timer);
      options.onChange?.(null);
      render();
      refresh();
    },
    refresh,
    get state() {
      return state;
    },
    dispose() {
      stopped = true;
      clearTimeout(timer);
      style.remove();
      box.replaceChildren();
      invitesBox?.replaceChildren();
    },
  };
}

