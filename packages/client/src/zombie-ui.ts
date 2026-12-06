import { shopAt, shopOffer, TICK_HZ, WEAPONS, ZOMBIE_NOTICES, ZOMBIE_SHOP, type ZombieStateMessage } from '@game/shared';
import { keyTag } from './input-hints';

export interface ZombieHud {
  title: string;
  lines: string[];
}

const seconds = (ticks: number): number => Math.max(0, Math.ceil(ticks / TICK_HZ));
const points = (n: number): string => `${n.toLocaleString('en-US')} points`;

/** A weapon's name for the shop: 'Carbine', 'Sniper rifle', 'RPG'. */
export function gunName(weapon: number): string {
  const name = WEAPONS[weapon]?.name ?? '';
  if (name === 'rpg' || name === 'smg' || name === 'lmg') return name.toUpperCase();
  if (name === 'sniper') return 'Sniper rifle';
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/**
 * What the buy point a player stands at offers them, as a title and a button label (E on a keyboard, a BUY button on
 * touch), or null away from one, in a car or out of the game. Pure, for tests.
 */
export function shopPrompt(state: ZombieStateMessage | null, x: number, z: number, onFoot: boolean, owned: number, inHand: number, touch: boolean): { spot: number; title: string; label: string } | null {
  if (!state || !state.joined || !onFoot || state.phase === 'idle' || state.phase === 'over') return null;
  const spot = shopAt(x, z);
  if (spot < 0) return null;
  const offer = shopOffer(spot, owned, inHand);
  const key = keyTag('E', touch);
  const short = offer && state.points < offer.price ? ` · you have ${state.points.toLocaleString('en-US')}` : '';
  const price = offer ? offer.price.toLocaleString('en-US') : '';
  switch (offer?.what) {
    case 'gun':
      return { spot, title: `${gunName(offer.weapon)} on the wall`, label: `Buy ${gunName(offer.weapon)} · ${price}${short}${key}` };
    case 'ammo':
      return { spot, title: ZOMBIE_SHOP[spot]!.kind === 'ammo' ? 'Ammo crate' : `${gunName(offer.weapon)} on the wall`, label: `Refill ${gunName(offer.weapon)} ammo · ${price}${short}${key}` };
    case 'armor':
      return { spot, title: 'Body armor: soaks zombie bites', label: `Buy armor · ${price}${short}${key}` };
    case 'crate':
      return state.roll.weapon >= 0 ? { spot, title: 'Mystery crate', label: 'Rolling…' } : { spot, title: 'Mystery crate: a random gun', label: `Roll the crate · ${price}${short}${key}` };
    default:
      return { spot, title: 'Ammo crate', label: 'Draw a gun to buy its ammo' };
  }
}

/**
 * What the Zombie Survival overlay says, or null with nothing to say (no game state: not a Zombie Survival room).
 * Everyone in the room plays; a player who went down sits out until the next game. `tick` is the server tick as the
 * client estimates it. Pure, so the wording is unit-tested.
 */
export function zombieHud(state: ZombieStateMessage | null, tick: number): ZombieHud | null {
  if (!state) return null;
  const board = state.board.slice(0, 3).map((r, i) => `${i + 1}. wave ${r.wave}, ${r.kills} kills${r.players > 1 ? `, ${r.players} players` : ''}`);
  const best = board.length ? ['Best games in this room', ...board] : [];
  // Points and kills are the player's own; the room's total is labelled as such, so a player who never fired doesn't
  // read the whole room's kills as theirs (#958).
  const mine = `You: ${points(state.points)} · ${state.myKills} ${state.myKills === 1 ? 'kill' : 'kills'} (room ${state.kills})`;
  if (state.phase === 'idle') return { title: 'Zombie Survival', lines: ['The next game is starting', ...best] };
  if (state.phase === 'over') return { title: `Game over: wave ${state.wave}`, lines: [`Room: ${state.kills} kills · you: ${state.myKills}`, ...best] };
  if (!state.joined) return { title: `Wave ${state.wave}: ${state.left} left`, lines: ['You’re down. You’re back in the next game.'] };
  switch (state.phase) {
    case 'countdown':
      return { title: `Zombies in ${seconds(state.nextAt - tick)}`, lines: ['Stay together. Wave 1 is coming.'] };
    case 'wave':
      return { title: `Wave ${state.wave}: ${state.left} left`, lines: [mine] };
    case 'breather':
      return { title: `Wave ${state.wave} cleared`, lines: [`Next wave in ${seconds(state.nextAt - tick)}`, mine] };
    default:
      return null;
  }
}

const CSS = `
.zb{position:fixed;top:calc(env(safe-area-inset-top) + 56px);left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;text-align:center;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.7);background:rgba(20,28,16,.65);border:1px solid rgba(140,200,90,.55);border-radius:10px;padding:6px 12px;display:none;max-width:calc(100vw - 24px)}
.zb b{display:block;font-size:17px;color:#b8e986}
.zb span{display:block;opacity:.9;font-size:12px}
.zs{position:fixed;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);z-index:28;display:none;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 24px);pointer-events:none;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.zs div{background:rgba(20,28,16,.74);border:1px solid rgba(140,200,90,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.zs button{pointer-events:auto;font:inherit;color:#122008;background:#b8e986;border:0;border-radius:8px;padding:8px 14px;min-height:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.zt{position:fixed;left:50%;top:calc(env(safe-area-inset-top) + 128px);transform:translateX(-50%);z-index:20;pointer-events:none;background:rgba(20,28,16,.78);border-radius:10px;padding:6px 12px;font:600 13px system-ui,sans-serif;color:#f4efe2;display:none}
`;

/** The Zombie Survival overlay: wave, zombies left and kills, and the best games between games. Plain DOM, no taps. */
export class ZombieUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly shop = document.createElement('div');
  private readonly toast = document.createElement('div');
  private state: ZombieStateMessage | null = null;
  private shown = '';
  private shownShop = '';
  private offer: ReturnType<typeof shopPrompt> = null;
  private lastSeq = -1;
  private toastUntil = 0;

  constructor(
    private readonly send: (spot: number) => void = () => {},
    private readonly touch = false,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'zb';
    this.shop.className = 'zs';
    this.toast.className = 'zt';
    document.body.append(this.root, this.shop, this.toast);
    window.addEventListener('keydown', this.onKey);
  }

  /** The buy point offer showing, for tests and the debug hook. */
  get prompting(): ReturnType<typeof shopPrompt> {
    return this.offer;
  }

  /** The reply to the last buy on screen, '' when none. */
  get notice(): string {
    return this.toast.style.display === 'block' ? this.toast.textContent ?? '' : '';
  }

  /** Each frame with the local player: where they are, on foot or not, what they carry and hold. */
  shopFrame(x: number, z: number, onFoot: boolean, owned: number, inHand: number): void {
    this.offer = shopPrompt(this.state, x, z, onFoot, owned, inHand, this.touch);
    const o = this.offer;
    const key = o ? `${o.title}|${o.label}` : '';
    if (key !== this.shownShop) {
      this.shownShop = key;
      this.shop.style.display = o ? 'flex' : 'none';
      this.shop.replaceChildren();
      if (o) {
        const title = document.createElement('div');
        // A keyboard player reads the whole offer on one line; touch gets the title and a button.
        title.textContent = this.touch ? o.title : `${o.title}: ${o.label}`;
        this.shop.append(title);
        if (this.touch && o.label !== 'Rolling…') {
          const b = document.createElement('button');
          b.textContent = o.label;
          b.addEventListener('click', () => this.send(o.spot));
          this.shop.append(b);
        }
      }
    }
    if (this.toastUntil && performance.now() > this.toastUntil) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.code !== 'KeyE' || !this.offer) return;
    this.send(this.offer.spot);
  };

  get latest(): ZombieStateMessage | null {
    return this.state;
  }

  update(state: ZombieStateMessage | null): void {
    const first = this.lastSeq < 0;
    this.state = state;
    if (!state || state.noticeSeq === this.lastSeq) return;
    this.lastSeq = state.noticeSeq;
    const text = ZOMBIE_NOTICES[state.notice] ?? '';
    if (first || !text) return;
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.toastUntil = performance.now() + 2000;
  }

  /** Spare rounds for a gun, or undefined where reloads are free (no game state, or a gun without reserves). */
  reserve(weapon: number): number | undefined {
    return this.state?.reserve.find((r) => r.weapon === weapon)?.rounds;
  }

  /** Each frame. Rewrites the text only when it changes. */
  frame(tick: number): void {
    const hud = zombieHud(this.state, tick);
    const text = hud ? `${hud.title}\n${hud.lines.join('\n')}` : '';
    if (text === this.shown) return;
    this.shown = text;
    this.root.style.display = hud ? 'block' : 'none';
    this.root.replaceChildren();
    if (!hud) return;
    const title = document.createElement('b');
    title.textContent = hud.title;
    this.root.append(title);
    for (const line of hud.lines) {
      const el = document.createElement('span');
      el.textContent = line;
      this.root.append(el);
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
    this.shop.remove();
    this.toast.remove();
    this.style.remove();
  }
}
