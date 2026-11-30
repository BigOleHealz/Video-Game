import { GOOD_INFO, GOODS, MARKET_NOTICES, MarketActionCode, stallAt, stallOffers, type Good, type Inventory, type MarketStateMessage } from '@game/shared';

const CSS = `
.mk{position:fixed;inset:0;z-index:28;pointer-events:none;font:600 13px system-ui,sans-serif;color:#f1f4f2;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.mk button{pointer-events:auto;font:inherit;color:#0f1712;background:#f4d58a;border:0;border-radius:8px;padding:8px 12px;min-height:44px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.mk button.take{background:#e8a35a}
.mk-counter{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 24px)}
.mk-title{background:rgba(10,16,14,.74);border:1px solid rgba(244,213,138,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.mk-row{display:flex;gap:8px;flex-wrap:wrap;justify-content:center}
.mk-bag{position:absolute;left:calc(env(safe-area-inset-left) + 14px);bottom:calc(env(safe-area-inset-bottom) + 160px);display:none;flex-direction:column;gap:6px}
.mk-bag button{background:rgba(10,16,14,.72);color:#f4d58a;border:1px solid rgba(244,213,138,.5);padding:6px 10px;min-height:40px;text-align:left}
.mk-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 52px);transform:translateX(-50%);background:rgba(10,16,14,.78);border-radius:10px;padding:6px 12px;display:none}
`;

export interface MarketButton {
  label: string;
  action: number;
  item: number;
  take?: boolean;
}

export interface CounterPanel {
  stall: number;
  title: string;
  buttons: MarketButton[];
}

/** What the counter at (x, z) shows the player, or null away from one. Pure, so it is unit-tested. */
export function counterPanel(state: MarketStateMessage | null, x: number, z: number, onFoot: boolean, touch: boolean): CounterPanel | null {
  const stall = onFoot ? stallAt(x, z) : null;
  const view = stall && state?.stalls[stall.id];
  if (!stall || !view) return null;
  const offers = stallOffers(view);
  const key = (i: number): string => (touch ? '' : ` (${i + 1})`);
  const buttons: MarketButton[] = offers.map((o, i) => ({ label: o.label + key(i), action: view.down ? MarketActionCode.Take : MarketActionCode.Buy, item: GOODS.indexOf(o.good), take: view.down }));
  if (view.down && offers.length) buttons.push({ label: `Take everything${touch ? '' : ' (G)'}`, action: MarketActionCode.TakeAll, item: 0, take: true });
  const title = view.down ? `${stall.name} · nobody at the counter` : offers.length ? stall.name : `${stall.name} · sold out`;
  return { stall: stall.id, title, buttons };
}

/** Your goods, one line each, in GOODS order. Pure, for tests. */
export function inventoryLines(items: Inventory, touch: boolean): { good: Good; label: string }[] {
  const keys: Partial<Record<Good, string>> = { snack: 'B', wrap: 'B', tape: 'T' };
  return GOODS.filter((g) => items[g] > 0).map((g) => ({ good: g, label: `${GOOD_INFO[g].name} ×${items[g]}${touch ? '' : ` (${keys[g]})`}` }));
}

/** Which good a key uses: B eats a snack, or a wrap if you have none; T uses a repair kit. */
export function keyGood(code: string, items: Inventory): Good | null {
  if (code === 'KeyB') return items.snack > 0 ? 'snack' : items.wrap > 0 ? 'wrap' : null;
  if (code === 'KeyT') return items.tape > 0 ? 'tape' : null;
  return null;
}

/**
 * Harbor Key Market's overlay: the counter you stand at with its goods (1-3, G to take everything from an
 * unattended counter), your goods with a button each (B heals, T repairs), and the reply to your last action.
 * Plain DOM; everything goes out through `send` as a MarketAction.
 */
export class MarketUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly counter = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly row = document.createElement('div');
  private readonly bag = document.createElement('div');
  private readonly toast = document.createElement('div');
  private state: MarketStateMessage | null = null;
  private panel: CounterPanel | null = null;
  private shownPanel = '';
  private shownBag = '';
  private lastSeq = -1;
  private toastUntil = 0;
  private onFoot = false;

  constructor(
    private readonly send: (action: number, stall: number, item: number) => void,
    private readonly touch: boolean,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'mk';
    this.counter.className = 'mk-counter';
    this.title.className = 'mk-title';
    this.row.className = 'mk-row';
    this.bag.className = 'mk-bag';
    this.toast.className = 'mk-toast';
    this.counter.append(this.title, this.row);
    this.root.append(this.counter, this.bag, this.toast);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  get latest(): MarketStateMessage | null {
    return this.state;
  }

  /** The counter panel where the player stands, for tests and the debug hook. */
  get prompting(): CounterPanel | null {
    return this.panel;
  }

  /** The reply on screen, '' when none. */
  get notice(): string {
    return this.toast.style.display === 'block' ? this.toast.textContent ?? '' : '';
  }

  update(message: MarketStateMessage): void {
    const first = this.lastSeq < 0;
    this.state = message;
    if (message.you.noticeSeq !== this.lastSeq) {
      this.lastSeq = message.you.noticeSeq;
      const text = MARKET_NOTICES[message.you.notice] ?? '';
      if (!first && text) {
        this.toast.textContent = text;
        this.toast.style.display = 'block';
        this.toastUntil = performance.now() + 2500;
      }
    }
  }

  /** Each frame, with the local player's position and whether they are on foot. */
  frame(x: number, z: number, onFoot: boolean): void {
    this.onFoot = onFoot;
    this.panel = counterPanel(this.state, x, z, onFoot, this.touch);
    const p = this.panel;
    const key = p ? `${p.title}|${p.buttons.map((b) => b.label).join('|')}` : '';
    if (key !== this.shownPanel) {
      this.shownPanel = key;
      this.counter.style.display = p ? 'flex' : 'none';
      this.title.textContent = p?.title ?? '';
      this.row.replaceChildren(...(p?.buttons ?? []).map((b) => this.button(b.label, () => this.send(b.action, p!.stall, b.item), b.take ? 'take' : '')));
    }
    const lines = this.state ? inventoryLines(this.state.you.items, this.touch) : [];
    const bagKey = lines.map((l) => l.label).join('|');
    if (bagKey !== this.shownBag) {
      this.shownBag = bagKey;
      this.bag.style.display = lines.length ? 'flex' : 'none';
      this.bag.replaceChildren(...lines.map((l) => this.button(l.label, () => this.use(l.good), '')));
    }
    if (this.toastUntil && performance.now() > this.toastUntil) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
    this.style.remove();
  }

  private use(good: Good): void {
    this.send(MarketActionCode.Use, 0, GOODS.indexOf(good));
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || !this.state || !this.onFoot) return;
    const p = this.panel;
    if (p) {
      const digit = /^Digit([1-9])$/.exec(e.code);
      const b = digit ? p.buttons.filter((x) => x.action !== MarketActionCode.TakeAll)[Number(digit[1]) - 1] : undefined;
      if (b) return this.send(b.action, p.stall, b.item);
      const all = p.buttons.find((x) => x.action === MarketActionCode.TakeAll);
      if (e.code === 'KeyG' && all) return this.send(all.action, p.stall, 0);
    }
    const good = keyGood(e.code, this.state.you.items);
    if (good) this.use(good);
  };

  private button(label: string, onClick: () => void, className: string): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    if (className) b.className = className;
    b.addEventListener('click', onClick);
    return b;
  }
}

