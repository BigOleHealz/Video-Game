import {
  ammoCost,
  atCounter,
  spareCap,
  weaponBit,
  AMMO_BOX_DISCOUNT,
  FREE_RELOADS,
  GUN_STORE,
  GUN_STORE_CATEGORIES,
  GUN_STORE_NAME,
  GUN_STORE_NOTICES,
  GUN_STORE_WEAPONS,
  STORE_ARMOR_MAX,
  StoreAction,
  StoreNotice,
  TICK_HZ,
  WEAPONS,
  type GunStoreCategory,
  type GunStoreCounter,
  type GunStoreItem,
  type GunStoreStateMessage,
} from '@game/shared';
import { keyTag, pressHint } from './input-hints';

const CSS = `
.gs{position:fixed;inset:0;z-index:40;pointer-events:none;font:600 13px system-ui,sans-serif;color:#efe9df;text-shadow:0 1px 2px rgba(0,0,0,.5)}
.gs button{pointer-events:auto;font:inherit;border:0;border-radius:6px;min-height:44px;min-width:44px;padding:8px 14px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.gs-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 96px);transform:translateX(-50%);display:none;align-items:center;gap:12px;background:rgba(18,17,16,.86);border:1px solid rgba(214,160,72,.6);border-radius:10px;padding:8px 10px 8px 14px;white-space:nowrap}
.gs-prompt b{color:#e0a94a;letter-spacing:.04em}
.gs-prompt button{background:#e0a94a;color:#1a1408;font-weight:800;letter-spacing:.06em}
.gs.touch .gs-prompt{bottom:auto;top:calc(env(safe-area-inset-top) + 60px)}
.gs-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 104px);transform:translateX(-50%);display:none;background:rgba(18,17,16,.88);border-radius:8px;padding:7px 14px;max-width:calc(100vw - 24px);text-align:center}
.gs-toast.bad{color:#ff9d8a}
.gs-toast.good{color:#9be59b}
.gs-toast.broke{color:#7fc0ff;font-size:15px;letter-spacing:.05em}
.gs-sheet{position:absolute;inset:0;display:none;flex-direction:column;pointer-events:auto;background:linear-gradient(180deg,rgba(14,13,12,.97),rgba(24,22,20,.97));padding:calc(env(safe-area-inset-top) + 10px) calc(env(safe-area-inset-right) + 14px) calc(env(safe-area-inset-bottom) + 10px) calc(env(safe-area-inset-left) + 14px)}
.gs-head{display:flex;align-items:center;gap:12px;position:sticky;top:0}
.gs-title{font-size:17px;letter-spacing:.08em;text-transform:uppercase;color:#e0a94a;flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.gs-title small{display:block;font-size:11px;letter-spacing:.04em;color:#a59b8c;text-transform:none;font-weight:500}
.gs-cash{font-size:16px;color:#9be59b;font-variant-numeric:tabular-nums}
.gs-close{background:#3a3631;color:#efe9df}
.gs-tabs{display:flex;gap:6px;margin:10px 0 8px;overflow-x:auto;scrollbar-width:none;flex:none}
.gs-tab{background:#2b2825;color:#cfc6b8;white-space:nowrap}
.gs-tab[aria-selected="true"]{background:#e0a94a;color:#1a1408}
.gs-grid{flex:1;overflow-y:auto;display:grid;grid-template-columns:repeat(auto-fill,minmax(230px,1fr));gap:10px;align-content:start;padding-bottom:6px}
.gs-card{background:#211f1c;border:1px solid #3a3631;border-radius:10px;padding:12px;display:flex;flex-direction:column;gap:8px;min-height:150px}
.gs-card.owned{border-color:rgba(155,229,155,.45)}
.gs-name{display:flex;justify-content:space-between;gap:8px;font-size:15px}
.gs-name span{color:#e0a94a;font-variant-numeric:tabular-nums}
.gs-stats{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;font-weight:500;font-size:12px;color:#bdb3a4}
.gs-stats i{font-style:normal;color:#efe9df;font-variant-numeric:tabular-nums}
.gs-tag{font-size:11px;font-weight:700;letter-spacing:.06em;text-transform:uppercase;color:#9be59b}
.gs-tag.dim{color:#a59b8c}
.gs-acts{display:flex;gap:8px;flex-wrap:wrap;margin-top:auto}
.gs-buy{background:#e0a94a;color:#1a1408;font-weight:800;flex:1}
.gs-buy.confirm{background:#f1c76c;outline:2px solid #fff3d0}
.gs-buy:disabled{background:#3a3631;color:#8a8175;cursor:default}
.gs-receipt{flex:none;margin-top:6px;font:600 12px ui-monospace,Menlo,monospace;color:#cfc6b8;min-height:16px}
.gs.touch .gs-grid{grid-template-columns:repeat(auto-fill,minmax(200px,1fr))}
@media (max-height:500px){.gs-card{min-height:0;padding:9px}.gs-stats{display:none}}
`;

const money = (n: number): string => `$${n.toLocaleString('en-US')}`;

/** What the counter can sell this player, read off their state: as the server would answer, without the armory. */
export interface StoreView {
  owned: number;
  cash: number;
  state: GunStoreStateMessage | null;
}

export interface CardButton {
  label: string;
  action: number;
  /** The price shown; null for a button that can't be pressed. */
  price: number | null;
  /** Why it can't be pressed (shown in place of the price), '' when it can. */
  why: string;
}

export interface StoreCard {
  index: number;
  name: string;
  category: GunStoreCategory;
  /** The card's top-right figure: the gun's price, or a status. */
  price: string;
  tag: string;
  stats: [string, string][];
  owned: boolean;
  buttons: CardButton[];
}

/** Spare rounds the player carries for a store weapon, or null where it reloads free (or isn't carried). */
export function spareOf(state: GunStoreStateMessage | null, weapon: number): number | null {
  const i = GUN_STORE_WEAPONS.indexOf(weapon);
  const v = state?.spare[i];
  return v === undefined || v === FREE_RELOADS ? null : v;
}

function stats(item: GunStoreItem): [string, string][] {
  const w = WEAPONS[item.weapon];
  if (!w) return item.kind === 'armor' ? [['Stops', `${STORE_ARMOR_MAX} bullet damage`], ['Repair', money(item.ammoPrice)]] : [['Fills', 'every gun you own'], ['Saves', `${Math.round((1 - AMMO_BOX_DISCOUNT) * 100)}%`]];
  if (item.kind === 'throw') return [['Carry', `up to ${spareCap(item.weapon) + 1}`], ['Each', money(item.price)]];
  const dmg = w.pellets ? `${w.damage} × ${w.pellets}` : `${w.damage}`;
  return [
    ['Damage', dmg],
    ['Magazine', `${w.magazine}`],
    ['Rate', `${Math.round((60 * TICK_HZ) / w.interval)} rpm`],
    ['Ammo', `${money(item.ammoPrice)} / ${item.ammoRounds}`],
  ];
}

/** The ammo box's refill: each owned gun with finite spare rounds short of full, and its boxed price. */
export function boxPrice(view: StoreView): { guns: number; price: number } {
  let sum = 0;
  let guns = 0;
  for (const item of GUN_STORE) {
    if (item.kind !== 'gun' || !(view.owned & weaponBit(item.weapon))) continue;
    const spare = spareOf(view.state, item.weapon);
    if (spare === null) continue;
    const add = Math.max(0, spareCap(item.weapon) - spare);
    if (!add) continue;
    guns++;
    sum += ammoCost(item, add);
  }
  return { guns, price: Math.ceil(sum * AMMO_BOX_DISCOUNT) };
}

/** Every card in the buy menu for this player. Pure, for tests: the server makes the same checks before it sells. */
export function storeCards(view: StoreView): StoreCard[] {
  const armor = view.state?.armor ?? 0;
  const button = (label: string, action: number, price: number, why = ''): CardButton => (why ? { label, action, price: null, why } : view.cash < price ? { label, action, price: null, why: `Need ${money(price)}` } : { label, action, price, why: '' });
  return GUN_STORE.map((item, index) => {
    const base = { index, name: item.name, category: item.category, stats: stats(item) };
    if (item.kind === 'armor') {
      const on = armor > 0;
      const full = armor >= STORE_ARMOR_MAX;
      const b = full ? button('Armor full', StoreAction.Buy, 0, 'Armor full') : on ? button(`Repair ${money(item.ammoPrice)}`, StoreAction.Buy, item.ammoPrice) : button(`Buy ${money(item.price)}`, StoreAction.Buy, item.price);
      return { ...base, price: money(item.price), tag: on ? `Wearing · ${Math.round((armor / STORE_ARMOR_MAX) * 100)}%` : '', owned: on, buttons: [b] };
    }
    if (item.kind === 'ammo-box') {
      const box = boxPrice(view);
      const b = box.guns ? button(`Fill ${box.guns} gun${box.guns > 1 ? 's' : ''} ${money(box.price)}`, StoreAction.Buy, box.price) : button('Nothing to fill', StoreAction.Buy, 0, 'Nothing to fill');
      return { ...base, price: box.guns ? money(box.price) : '—', tag: '', owned: false, buttons: [b] };
    }
    const owns = (view.owned & weaponBit(item.weapon)) !== 0;
    const spare = spareOf(view.state, item.weapon);
    const kept = !!view.state && (view.state.bought & weaponBit(item.weapon)) !== 0;
    if (item.kind === 'throw') {
      if (owns && spare === null) return { ...base, price: money(item.price), tag: 'In your kit · free', owned: true, buttons: [button('Free here', StoreAction.Buy, 0, 'Reloads free')] };
      if (!owns) return { ...base, price: money(item.price), tag: '', owned: false, buttons: [button(`Buy ${money(item.price)}`, StoreAction.Buy, item.price)] };
      const full = spare! >= spareCap(item.weapon);
      return { ...base, price: money(item.price), tag: `Carrying ${spare! + 1}`, owned: true, buttons: [full ? button('Full', StoreAction.Buy, 0, 'Carrying all you can') : button(`One more ${money(item.ammoPrice)}`, StoreAction.Buy, item.ammoPrice)] };
    }
    if (!owns) return { ...base, price: money(item.price), tag: '', owned: false, buttons: [button(`Buy ${money(item.price)}`, StoreAction.Buy, item.price)] };
    if (spare === null) return { ...base, price: money(item.price), tag: 'In your loadout · free reloads', owned: true, buttons: [button('Owned', StoreAction.Buy, 0, 'Owned')] };
    const add = Math.max(0, spareCap(item.weapon) - spare);
    const cost = ammoCost(item, add);
    const ammo = add ? button(`Ammo +${add} ${money(cost)}`, StoreAction.Ammo, cost) : button('Ammo full', StoreAction.Ammo, 0, 'Ammo full');
    return { ...base, price: money(item.price), tag: `${kept ? 'Owned · kept on death' : 'Owned'} · ${spare} spare`, owned: true, buttons: [ammo] };
  });
}

/** The prompt at the counter. Never names a key on a phone (it says SHOP, the card's own button). Pure, for tests. */
export function counterPrompt(touch: boolean, closed: boolean): string {
  if (closed) return `${GUN_STORE_NAME}: the clerk won’t serve you right now`;
  return `${GUN_STORE_NAME}: ${pressHint('use', touch, 'SHOP')} to browse guns, ammo and armor`;
}

/** A tap on Buy arms it for this long; a second tap within it buys. */
const CONFIRM_MS = 3000;

/**
 * The gun store on screen: the prompt at the counter, the full-screen buy menu (category tabs, a card per item with its
 * price, stats and a can't-afford state), the counter's replies and a receipt line. E or the prompt's SHOP button opens
 * it, Esc or Close shuts it, and it shuts by itself on walking away, getting hurt or dying. Buy takes a tap and a confirm,
 * so a stray tap never spends. Plain DOM; it sends requests only, and the server decides every sale.
 */
export class GunStoreUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly prompt = document.createElement('div');
  private readonly promptText = document.createElement('span');
  private readonly promptButton = document.createElement('button');
  private readonly toast = document.createElement('div');
  private readonly sheet = document.createElement('div');
  private readonly cashEl = document.createElement('div');
  private readonly tabsEl = document.createElement('div');
  private readonly grid = document.createElement('div');
  private readonly receipt = document.createElement('div');
  private state: GunStoreStateMessage | null = null;
  private seq = 0;
  private lastNotice = -1;
  private toastUntil = 0;
  private tab: GunStoreCategory = 'Pistols';
  private near = false;
  private view: StoreView = { owned: 0, cash: 0, state: null };
  private shown = '';
  private shownPrompt = '';
  private health = -1;
  private armed: { index: number; action: number; until: number } | null = null;
  /** Told when the armor breaks (a sound) and when a sale goes through. */
  onArmorBroken: (() => void) | null = null;
  onBought: ((index: number) => void) | null = null;

  constructor(
    private readonly send: (action: number, item: number, seq: number) => void,
    private readonly touch: boolean,
    private readonly counter: GunStoreCounter | null,
    /** Free Roam: the store sells. Zombie rooms keep their points shop instead (set from the room's Hello). */
    public enabled: boolean,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = touch ? 'gs touch' : 'gs';
    this.prompt.className = 'gs-prompt';
    this.promptButton.textContent = 'SHOP';
    this.promptButton.addEventListener('click', () => this.open());
    this.prompt.append(this.promptText, ...(touch ? [this.promptButton] : []));
    this.toast.className = 'gs-toast';
    this.sheet.className = 'gs-sheet';
    this.sheet.setAttribute('role', 'dialog');
    this.sheet.setAttribute('aria-label', GUN_STORE_NAME);
    const head = document.createElement('div');
    head.className = 'gs-head';
    const title = document.createElement('div');
    title.className = 'gs-title';
    title.innerHTML = `${GUN_STORE_NAME}<small>Bought guns are yours to keep, even after you die. Ammo isn’t.</small>`;
    this.cashEl.className = 'gs-cash';
    const close = document.createElement('button');
    close.className = 'gs-close';
    close.textContent = `Close${keyTag('Esc', touch)}`;
    close.addEventListener('click', () => this.close());
    head.append(title, this.cashEl, close);
    this.tabsEl.className = 'gs-tabs';
    this.tabsEl.setAttribute('role', 'tablist');
    this.grid.className = 'gs-grid';
    this.receipt.className = 'gs-receipt';
    this.sheet.append(head, this.tabsEl, this.grid, this.receipt);
    this.root.append(this.prompt, this.toast, this.sheet);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey, true);
  }

  get isOpen(): boolean {
    return this.sheet.style.display === 'flex';
  }

  /** At the counter with the menu shut: the prompt is up. For tests and the debug hook. */
  get prompting(): boolean {
    return this.near && !this.isOpen;
  }

  get latest(): GunStoreStateMessage | null {
    return this.state;
  }

  get notice(): string {
    return this.toast.style.display === 'block' ? this.toast.textContent ?? '' : '';
  }

  /** The cards as the menu shows them now, for tests and the debug hook. */
  get cards(): StoreCard[] {
    return storeCards(this.view);
  }

  /** Armor as a share of a full plate, for the HUD (0 with none). */
  get armorShare(): number {
    return (this.state?.armor ?? 0) / STORE_ARMOR_MAX;
  }

  update(message: GunStoreStateMessage): void {
    const first = this.lastNotice < 0;
    this.state = message;
    if (message.noticeSeq === this.lastNotice) return;
    this.lastNotice = message.noticeSeq;
    if (first) return;
    const text = GUN_STORE_NOTICES[message.notice] ?? '';
    if (!text) return;
    const good = message.notice === StoreNotice.Bought || message.notice === StoreNotice.AmmoBought || message.notice === StoreNotice.Armored || message.notice === StoreNotice.Repaired;
    if (good && message.receiptItem >= 0) {
      const item = GUN_STORE[message.receiptItem]!;
      this.receipt.textContent = `RECEIPT  ${item.name.toUpperCase()}  ${money(message.receiptPrice)}`;
      this.onBought?.(message.receiptItem);
    }
    if (message.notice === StoreNotice.ArmorBroken) this.onArmorBroken?.();
    this.toast.textContent = good && message.receiptItem >= 0 ? `${text} ${GUN_STORE[message.receiptItem]!.name} · ${money(message.receiptPrice)}` : text;
    this.toast.className = `gs-toast ${message.notice === StoreNotice.ArmorBroken ? 'broke' : good ? 'good' : 'bad'}`;
    this.toast.style.display = 'block';
    this.toastUntil = performance.now() + 2600;
    this.shown = '';
  }

  /** Each frame: where the local player stands, whether they're on foot and up, their health, cash and weapons. */
  /** How long a tapped Buy stays armed for its confirm. Tests on software rendering stretch it. */
  confirmMs = CONFIRM_MS;

  frame(x: number, y: number, z: number, onFoot: boolean, health: number, cash: number, owned: number): void {
    this.near = this.enabled && onFoot && health > 0 && atCounter(this.counter, x, y, z);
    // Walked away, hurt or dead: the menu shuts.
    if (this.isOpen && (!this.near || (this.health >= 0 && health < this.health))) this.close();
    this.health = health;
    this.view = { owned, cash, state: this.state };
    const closed = !!this.state?.closed;
    const text = this.prompting ? counterPrompt(this.touch, closed) : '';
    const pkey = `${text}|${closed}`;
    if (pkey !== this.shownPrompt) {
      this.shownPrompt = pkey;
      this.prompt.style.display = text ? 'flex' : 'none';
      this.promptText.innerHTML = text.replace(GUN_STORE_NAME, `<b>${GUN_STORE_NAME}</b>`);
      this.promptButton.disabled = closed;
    }
    if (this.armed && performance.now() > this.armed.until) {
      this.armed = null;
      this.shown = '';
    }
    if (this.isOpen) this.render();
    if (this.toastUntil && performance.now() > this.toastUntil) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
  }

  open(): void {
    if (!this.near || this.isOpen || this.state?.closed) return;
    document.exitPointerLock?.();
    this.sheet.style.display = 'flex';
    this.shown = '';
    this.render();
  }

  close(): void {
    if (!this.isOpen) return;
    this.sheet.style.display = 'none';
    this.armed = null;
  }

  /** For tests: press a card's button (its first, or the one with this action) as a player would, confirm included. */
  press(index: number, action?: number): void {
    const card = this.cards[index];
    const b = card?.buttons.find((x) => action === undefined || x.action === action);
    if (!card || !b || b.price === null) return;
    this.buy(index, b.action);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.root.remove();
    this.style.remove();
  }

  private buy(index: number, action: number): void {
    this.armed = null;
    this.seq = (this.seq + 1) & 0xffff;
    this.send(action, index, this.seq);
    this.shown = '';
  }

  private render(): void {
    const cards = storeCards(this.view);
    this.cashEl.textContent = money(this.view.cash);
    // Rebuild only when what the sheet shows changes: a rebuilt button under the pointer swallows the click.
    const key = `${this.tab}|${this.armed?.index}:${this.armed?.action}|${JSON.stringify(cards.filter((c) => c.category === this.tab))}`;
    if (key === this.shown) return;
    this.shown = key;
    this.tabsEl.replaceChildren(
      ...GUN_STORE_CATEGORIES.map((c) => {
        const t = document.createElement('button');
        t.className = 'gs-tab';
        t.setAttribute('role', 'tab');
        t.setAttribute('aria-selected', String(c === this.tab));
        t.textContent = c;
        t.addEventListener('click', () => {
          this.tab = c;
          this.armed = null;
          this.shown = '';
          this.render();
        });
        return t;
      }),
    );
    this.grid.replaceChildren(
      ...cards
        .filter((c) => c.category === this.tab)
        .map((c) => {
          const el = document.createElement('div');
          el.className = c.owned ? 'gs-card owned' : 'gs-card';
          el.dataset.item = String(c.index);
          const name = document.createElement('div');
          name.className = 'gs-name';
          name.innerHTML = `<b></b><span></span>`;
          name.querySelector('b')!.textContent = c.name;
          name.querySelector('span')!.textContent = c.price;
          el.append(name);
          if (c.tag) {
            const tag = document.createElement('div');
            tag.className = 'gs-tag';
            tag.textContent = c.tag;
            el.append(tag);
          }
          const st = document.createElement('div');
          st.className = 'gs-stats';
          for (const [k, v] of c.stats) {
            const a = document.createElement('span');
            a.textContent = k;
            const b = document.createElement('i');
            b.textContent = v;
            st.append(a, b);
          }
          el.append(st);
          const acts = document.createElement('div');
          acts.className = 'gs-acts';
          for (const b of c.buttons) {
            const btn = document.createElement('button');
            btn.className = 'gs-buy';
            const armed = this.armed?.index === c.index && this.armed.action === b.action;
            btn.textContent = b.price === null ? b.why : armed ? `Confirm ${money(b.price)}` : b.label;
            btn.disabled = b.price === null;
            if (armed) btn.classList.add('confirm');
            btn.addEventListener('click', () => {
              if (b.price === null) return;
              if (armed) this.buy(c.index, b.action);
              else {
                this.armed = { index: c.index, action: b.action, until: performance.now() + this.confirmMs };
                this.shown = '';
                this.render();
              }
            });
            acts.append(btn);
          }
          el.append(acts);
          return el;
        }),
    );
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat) return;
    if (this.isOpen && e.code === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      this.close();
      return;
    }
    if (e.code === 'KeyE' && this.prompting) this.open();
  };
}
