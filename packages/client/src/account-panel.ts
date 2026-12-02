import { USERNAME_CHANGE_DAYS, usernameShapeProblem } from '@game/shared';
import { accounts, AccountRequestError, type AccountClient, type AccountView } from './account';

export const ACCOUNT_CSS = `.acct{margin:0 0 16px;padding:14px;border-radius:12px;background:rgba(255,255,255,.06)}
.acct[hidden]{display:none}
.acct p{margin:0 0 10px}
.acct small{display:block;opacity:.7;font-size:13px}
.acct-who{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.acct-who b{font-size:17px}
.acct-who .acct-cash{color:#9fe0a0;font-variant-numeric:tabular-nums}
.acct-who .acct-role{font-size:12px;padding:2px 8px;border-radius:999px;background:rgba(255,210,122,.18);color:#ffe2a8;text-transform:capitalize}
.home .acct-google{display:inline-flex;align-items:center;gap:10px;padding:10px 16px;background:#fff;color:#1f1f1f;font-weight:600;border:1px solid #747775}
.acct-google svg{width:18px;height:18px}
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

const GOOGLE_G = '<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"/><path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"/><path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"/><path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"/></svg>';

type View = 'loading' | 'off' | 'guest' | 'name' | 'signed' | 'rename' | 'delete' | 'error';

const money = (n: number): string => `$${n.toLocaleString('en-US')}`;

/**
 * The home screen's account box: play as a guest or sign in with Google; pick a username after the first sign-in;
 * then who you are, your saved cash, and change name, sign out and delete account. Hidden when the server has
 * accounts off. `onReady` says whether Play may go ahead (not while a signed-in player still has no username).
 */
export function mountAccountPanel(box: HTMLElement, onReady: (canPlay: boolean, note: string) => void): () => void {
  let client: AccountClient | null = null;
  let me: AccountView | null = null;
  let view: View = 'loading';
  let message = '';
  let messageKind: '' | 'ok' | 'bad' = '';
  let stopped = false;
  let checkTimer = 0;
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
          if (input.value.trim() === name) say(problem ?? `${name} is free`, problem ? 'bad' : 'ok');
        }, () => say(''));
      }, 350);
    });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const name = input.value.trim();
      const shape = usernameShapeProblem(name);
      if (shape) return say(shape, 'bad');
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

  const render = (): void => {
    if (stopped) return;
    box.hidden = view === 'loading' || view === 'off';
    box.dataset.state = view;
    box.replaceChildren();
    const gate = (canPlay: boolean, note = ''): void => onReady(canPlay, note);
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
        const google = link('', () => {
          google.disabled = true;
          client!.signIn().then(() => { if (client!.mode === 'dev') void refresh(); }, (error: unknown) => {
            google.disabled = false;
            say(error instanceof Error ? error.message : 'Sign-in failed', 'bad');
          });
        }, 'acct-google');
        google.innerHTML = `${GOOGLE_G}<span>Sign in with Google</span>`;
        box.append(el('p', {}, 'Playing as a guest. ', el('small', { textContent: 'Sign in to keep your cash and stats, and pick a username.' })), google, msg());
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
          link('Change name', () => { view = 'rename'; say(a.renameAt ? `You can change it again on ${new Date(a.renameAt).toLocaleDateString()}.` : ''); render(); }),
          link('Sign out', () => void signOut()),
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
        box.append(el('p', {}, el('b', { textContent: 'Delete your account?' }), el('small', { textContent: 'Your username, cash, stats and unlocks are deleted for good, and your Google sign-in is unlinked. This can’t be undone. Type your username to confirm.' })), form, msg(), el('div', { className: 'acct-links' }, link('Cancel', () => { view = 'signed'; say(''); render(); })));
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

  const refresh = async (): Promise<void> => {
    try {
      client ??= await accounts();
      if (!client.enabled) view = 'off';
      else {
        me = await client.me();
        view = !me ? 'guest' : me.username ? 'signed' : 'name';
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
  };
}
