import { AIRCRAFT_TOUCH, aircraftRows, groupsFor, rowControls, rowWhat } from './controls-data';

/** Anything that wants the Controls screen (a menu row, the "?" button, a phone chip) fires this; the world session opens it. */
export const OPEN_CONTROLS_EVENT = 'game:open-controls';

export function requestControls(): void {
  window.dispatchEvent(new Event(OPEN_CONTROLS_EVENT));
}

const CSS = `.cs{position:fixed;inset:0;z-index:45;display:none;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top) + 10px) calc(env(safe-area-inset-right) + 10px) calc(env(safe-area-inset-bottom) + 10px) calc(env(safe-area-inset-left) + 10px);background:rgba(10,3,16,.7);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font:15px/1.4 system-ui,sans-serif;color:#fff0e6}
.cs.open{display:flex}
.cs-card{display:flex;flex-direction:column;width:min(760px,100%);max-height:100%;border-radius:16px;background:linear-gradient(180deg,rgba(44,16,52,.97),rgba(20,6,28,.98));border:1px solid rgba(255,92,140,.32);box-shadow:0 24px 60px rgba(0,0,0,.55);overflow:hidden}
.cs-head{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;padding:14px 16px 8px}
.cs-head h2{margin:0;font-size:20px;letter-spacing:.05em}
.cs-close{flex:none;min-height:40px;padding:0 18px;border:0;border-radius:10px;background:linear-gradient(90deg,#ff7a2e,#ff5c8c);color:#1a0612;font:inherit;font-weight:800;cursor:pointer;touch-action:manipulation}
.cs-tabs{flex:none;display:flex;gap:6px;padding:0 16px 10px;overflow-x:auto;-webkit-overflow-scrolling:touch;scrollbar-width:none}
.cs-tabs::-webkit-scrollbar{display:none}
.cs-tab{flex:none;min-height:36px;padding:0 14px;border:1px solid rgba(255,92,140,.28);border-radius:999px;background:rgba(255,255,255,.05);color:inherit;font:inherit;font-size:13px;font-weight:600;cursor:pointer;touch-action:manipulation;white-space:nowrap}
.cs-tab[aria-selected=true]{background:linear-gradient(90deg,#ff7a2e,#ff5c8c);border-color:transparent;color:#1a0612}
.cs-body{flex:1 1 auto;min-height:0;overflow-y:auto;-webkit-overflow-scrolling:touch;padding:0 16px 14px}
.cs-row{display:flex;align-items:center;gap:14px;padding:9px 4px;border-top:1px solid rgba(255,255,255,.08)}
.cs-row:first-child{border-top:0}
.cs-keys{flex:0 0 36%;display:flex;flex-wrap:wrap;gap:5px}
.cs-key{min-width:28px;padding:3px 9px;border-radius:7px;background:rgba(255,255,255,.12);border-bottom:2px solid rgba(255,255,255,.25);font:700 13px ui-monospace,Menlo,Consolas,monospace;text-align:center;white-space:nowrap}
.cs-key.btn{background:rgba(255,122,46,.2);border:1px solid rgba(255,122,46,.6);letter-spacing:.04em}
.cs-what{flex:1;min-width:0;color:rgba(255,240,230,.88)}
.cs-sub{margin:12px 0 4px;font-size:12px;letter-spacing:.12em;text-transform:uppercase;color:#ffc14d}
.cs-sub:first-child{margin-top:0}
.cs-note{margin:6px 0 0;font-size:13px;opacity:.6}
.cs-tab:focus-visible,.cs-close:focus-visible{outline:2px solid #ffc14d;outline-offset:2px}
@media (max-height:430px){.cs-head{padding:8px 14px 4px}.cs-head h2{font-size:17px}.cs-close{min-height:34px}.cs-tabs{padding-bottom:6px}.cs-row{padding:6px 4px}.cs-body{padding-bottom:8px}.cs-what{font-size:14px}}
@media (max-width:560px){.cs-keys{flex-basis:42%}}`;

interface Tab {
  id: string;
  title: string;
  render(into: HTMLElement): void;
}

function keyRow(keys: readonly string[], what: string, button: boolean): HTMLElement {
  const r = document.createElement('div');
  r.className = 'cs-row';
  const k = document.createElement('div');
  k.className = 'cs-keys';
  for (const text of keys) {
    const cap = document.createElement('kbd');
    cap.className = button ? 'cs-key btn' : 'cs-key';
    cap.textContent = text;
    k.append(cap);
  }
  const w = document.createElement('div');
  w.className = 'cs-what';
  w.textContent = what;
  r.append(k, w);
  return r;
}

/** The tabs, built from controls-data.ts for this device. Pure DOM, exported for tests. */
export function controlTabs(touch: boolean): Tab[] {
  const tabs: Tab[] = groupsFor(touch).map((g) => ({
    id: g.id,
    title: g.title,
    render: (into) => {
      for (const r of g.rows) into.append(keyRow(rowControls(r, touch) ?? [], rowWhat(r, touch), touch));
    },
  }));
  tabs.push({
    id: 'aircraft',
    title: 'Aircraft',
    render: (into) => {
      if (touch) {
        for (const g of AIRCRAFT_TOUCH) for (const [b, what] of g.rows) into.append(keyRow([b], what, true));
        return;
      }
      for (const c of aircraftRows()) {
        const h = document.createElement('div');
        h.className = 'cs-sub';
        h.textContent = c.title;
        into.append(h);
        for (const [keys, what] of c.rows) into.append(keyRow(keys.split(' / '), what, false));
      }
    },
  });
  return tabs;
}

/**
 * The Controls screen: every control grouped by what you are doing, drawn from controls-data.ts. On a keyboard it names
 * keys, on a phone the on-screen buttons. One instance per page; open() / close(); dispose removes it.
 */
export class ControlsScreen {
  readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly tabsEl = document.createElement('div');
  private readonly body = document.createElement('div');
  private readonly closeBtn = document.createElement('button');
  private tabs: Tab[] = [];
  private current = 0;
  private opener: HTMLElement | null = null;

  constructor(private readonly isTouch: () => boolean) {
    this.style.textContent = CSS;
    this.root.className = 'cs';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Controls');
    const card = document.createElement('div');
    card.className = 'cs-card';
    const head = document.createElement('div');
    head.className = 'cs-head';
    const h = document.createElement('h2');
    h.textContent = 'Controls';
    this.closeBtn.type = 'button';
    this.closeBtn.className = 'cs-close';
    this.closeBtn.textContent = 'Done';
    this.closeBtn.addEventListener('click', () => this.close());
    head.append(h, this.closeBtn);
    this.tabsEl.className = 'cs-tabs';
    this.tabsEl.setAttribute('role', 'tablist');
    this.body.className = 'cs-body';
    card.append(head, this.tabsEl, this.body);
    this.root.append(card);
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) this.close();
    });
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener(OPEN_CONTROLS_EVENT, this.onRequest);
    document.head.append(this.style);
    document.body.append(this.root);
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  open(tab = 0): void {
    if (this.isOpen) return;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.exitPointerLock?.();
    this.tabs = controlTabs(this.isTouch());
    this.tabsEl.replaceChildren();
    this.tabs.forEach((t, i) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'cs-tab';
      b.setAttribute('role', 'tab');
      b.dataset.tab = t.id;
      b.textContent = t.title.replace('Jetpack, parachute, wingsuit and jet wing', 'Jetpack & wings').replace('Boats, jet skis and diving', 'Water');
      b.addEventListener('click', () => this.select(i));
      this.tabsEl.append(b);
    });
    this.select(tab);
    this.root.classList.add('open');
    this.closeBtn.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.classList.remove('open');
    this.opener?.blur();
    this.opener = null;
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener(OPEN_CONTROLS_EVENT, this.onRequest);
    this.root.remove();
    this.style.remove();
  }

  private select(i: number): void {
    this.current = Math.max(0, Math.min(this.tabs.length - 1, i));
    [...this.tabsEl.children].forEach((b, n) => b.setAttribute('aria-selected', String(n === this.current)));
    this.body.replaceChildren();
    this.tabs[this.current]!.render(this.body);
    this.body.scrollTop = 0;
  }

  private onRequest = (): void => this.open();

  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'F1' && !e.repeat) {
      e.preventDefault();
      if (this.isOpen) this.close();
      else this.open();
      return;
    }
    if (!this.isOpen) return;
    if (e.code === 'Escape') {
      e.stopPropagation();
      this.close();
    } else if (e.code === 'ArrowRight' || e.code === 'ArrowLeft') {
      e.preventDefault();
      this.select(this.current + (e.code === 'ArrowRight' ? 1 : -1));
    }
  };
}
