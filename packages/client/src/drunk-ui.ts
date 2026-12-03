import { barAt, BARS, DRINK_NOTICES, DRINK_PRICE, type DrinkStateMessage } from '@game/shared';
import { blurPx, vignette } from './drunk-fx';
import { keyTag } from './input-hints';

const CSS = `
.dk{position:fixed;inset:0;z-index:27;pointer-events:none;font:600 13px system-ui,sans-serif;color:#fff3e0;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.dk button{pointer-events:auto;font:inherit;color:#2a1405;background:#f2b45a;border:0;border-radius:8px;padding:8px 14px;min-height:44px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.dk-vig{position:absolute;inset:0;opacity:0;background:radial-gradient(ellipse at center,rgba(20,8,0,0) 25%,rgba(20,8,0,.9) 85%)}
.dk-dark{position:absolute;inset:0;opacity:0;background:#000}
.dk-order{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px}
.dk.touch .dk-order{bottom:calc(env(safe-area-inset-bottom) + 150px)}
.dk-title{background:rgba(30,14,4,.76);border:1px solid rgba(242,180,90,.6);border-radius:999px;padding:8px 16px;white-space:nowrap}
.dk-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 52px);transform:translateX(-50%);background:rgba(30,14,4,.8);border-radius:10px;padding:6px 12px;display:none}
`;

/** The order prompt for a player on foot at a bar: what it is, and that it costs. Pure, for tests. */
export function orderPanel(x: number, z: number, onFoot: boolean, cooling: boolean, touch: boolean): { bar: number; title: string; label: string } | null {
  const bar = barAt(x, z);
  if (bar < 0 || !onFoot) return null;
  const price = DRINK_PRICE > 0 ? `$${DRINK_PRICE}` : 'on the house';
  return { bar, title: BARS[bar]!.name, label: cooling ? 'Finish that first…' : `Order a drink, ${price}${keyTag('E', touch)}` };
}

/**
 * Drinking on screen: the order prompt (E, or a button on touch), the reply to the last order, the vignette that closes
 * in with drunkenness, the dark of passing out, and the canvas blur (only where `blur` is allowed, which is not Low).
 * Plain DOM, a few elements; styles only change when a value does.
 */
export class DrunkUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly vig = document.createElement('div');
  private readonly dark = document.createElement('div');
  private readonly order = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly row = document.createElement('div');
  private readonly toast = document.createElement('div');
  private readonly button = document.createElement('button');
  private lastSeq = -1;
  private toastUntil = 0;
  private shown = '';
  private shownVig = -1;
  private shownDark = -1;
  private shownBlur = -1;
  private panel: ReturnType<typeof orderPanel> = null;

  constructor(
    private readonly send: (bar: number) => void,
    private readonly touch: boolean,
    private readonly canvas: HTMLElement,
    private readonly blur: boolean,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = this.touch ? 'dk touch' : 'dk';
    this.vig.className = 'dk-vig';
    this.dark.className = 'dk-dark';
    this.order.className = 'dk-order';
    this.title.className = 'dk-title';
    this.toast.className = 'dk-toast';
    this.button.addEventListener('click', () => this.panel && this.send(this.panel.bar));
    this.row.append(this.button);
    this.order.append(this.title, this.row);
    this.root.append(this.vig, this.dark, this.order, this.toast);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  /** The prompt showing, for tests and the debug hook. */
  get prompting(): ReturnType<typeof orderPanel> {
    return this.panel;
  }

  /** The reply on screen, '' when none. */
  get notice(): string {
    return this.toast.style.display === 'block' ? this.toast.textContent ?? '' : '';
  }

  update(message: DrinkStateMessage): void {
    const first = this.lastSeq < 0;
    if (message.noticeSeq === this.lastSeq) return;
    this.lastSeq = message.noticeSeq;
    const text = DRINK_NOTICES[message.notice] ?? '';
    if (first && message.notice === 0) return;
    if (!text) return;
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.toastUntil = performance.now() + 2600;
  }

  /** Each frame: the player's spot, whether on foot and mid-drink, the eased strength 0..1, and whether they are out cold. */
  frame(x: number, z: number, onFoot: boolean, cooling: boolean, strength: number, out: boolean): void {
    this.panel = orderPanel(x, z, onFoot, cooling, this.touch);
    const key = this.panel ? `${this.panel.title}|${this.panel.label}` : '';
    if (key !== this.shown) {
      this.shown = key;
      this.order.style.display = this.panel ? 'flex' : 'none';
      this.title.textContent = this.panel?.title ?? '';
      this.button.textContent = this.panel?.label ?? '';
      // The key prompt is text; touch players get the button.
      this.button.style.display = this.touch ? '' : 'none';
      if (!this.touch && this.panel) this.title.textContent = `${this.panel.title}: ${this.panel.label}`;
    }
    const vig = Math.round(vignette(strength) * 50) / 50;
    if (vig !== this.shownVig) {
      this.shownVig = vig;
      this.vig.style.opacity = String(vig);
    }
    const dark = out ? 0.92 : 0;
    if (dark !== this.shownDark) {
      this.shownDark = dark;
      this.dark.style.transition = 'opacity 1.2s';
      this.dark.style.opacity = String(dark);
    }
    const blur = this.blur ? blurPx(strength) : 0;
    if (blur !== this.shownBlur) {
      this.shownBlur = blur;
      this.canvas.style.filter = blur > 0 ? `blur(${blur}px)` : '';
    }
    if (this.toastUntil && performance.now() > this.toastUntil) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.canvas.style.filter = '';
    this.root.remove();
    this.style.remove();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.code !== 'KeyE' || !this.panel) return;
    this.send(this.panel.bar);
  };
}
