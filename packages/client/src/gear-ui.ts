import { atGearDesk, GEAR, GEAR_DESK, GEAR_INFO, GEAR_NOTICES, GearActionCode, hasGear, type GearStateMessage } from '@game/shared';

const CSS = `
.gr{position:fixed;inset:0;z-index:28;pointer-events:none;font:600 13px system-ui,sans-serif;color:#eaf6f8;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.gr button{pointer-events:auto;font:inherit;color:#06161e;background:#8fd8e8;border:0;border-radius:8px;padding:8px 12px;min-height:44px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.gr-desk{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 24px)}
.gr-title{background:rgba(6,22,30,.74);border:1px solid rgba(143,216,232,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.gr-toggle{position:absolute;right:calc(env(safe-area-inset-right) + 14px);top:calc(env(safe-area-inset-top) + 96px);display:none}
.gr-toggle button{background:rgba(6,22,30,.72);color:#8fd8e8;border:1px solid rgba(143,216,232,.5)}
.gr-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 52px);transform:translateX(-50%);background:rgba(6,22,30,.78);border-radius:10px;padding:6px 12px;display:none}
`;

const SCUBA = GEAR.indexOf('scuba');
const KEY = 'KeyU';

export interface GearButton {
  label: string;
  action: number;
}

/** The dive desk's offer to a player on foot beside it: the scuba set's price, or that it's theirs. Pure, for tests. */
export function deskPanel(state: GearStateMessage | null, x: number, z: number, onFoot: boolean, cash: number, touch: boolean): { title: string; button: GearButton | null } | null {
  if (!state || !onFoot || !atGearDesk(x, z)) return null;
  const info = GEAR_INFO.scuba;
  if (hasGear(state.owned, 'scuba')) return { title: `${GEAR_DESK.name}: your ${info.name.toLowerCase()} is in your kit`, button: null };
  const key = touch ? '' : ' (U)';
  const short = cash < info.price ? ` · you have $${cash}` : '';
  return { title: `${info.name}: ${info.description}`, button: { label: `Buy ${info.name} $${info.price}${short}${key}`, action: GearActionCode.Buy } };
}

/** The scuba set's on/off switch, for anyone who owns one. Pure, for tests. */
export function scubaToggle(state: GearStateMessage | null, touch: boolean): GearButton | null {
  if (!state || !hasGear(state.owned, 'scuba')) return null;
  const on = hasGear(state.worn, 'scuba');
  return { label: `Scuba ${on ? 'auto' : 'off'}${touch ? '' : ' (U)'}`, action: on ? GearActionCode.TakeOff : GearActionCode.Wear };
}

/** Gear on screen: the dive desk's offer, the scuba switch, and the reply to the last action. Plain DOM; buttons for touch, U on a keyboard. */
export class GearUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly desk = document.createElement('div');
  private readonly title = document.createElement('div');
  private readonly row = document.createElement('div');
  private readonly toggle = document.createElement('div');
  private readonly toast = document.createElement('div');
  private state: GearStateMessage | null = null;
  private lastSeq = -1;
  private toastUntil = 0;
  private shownDesk = '';
  private shownToggle = '';
  private panel: ReturnType<typeof deskPanel> = null;
  private switch: GearButton | null = null;

  constructor(
    private readonly send: (action: number, item: number) => void,
    private readonly touch: boolean,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'gr';
    this.desk.className = 'gr-desk';
    this.title.className = 'gr-title';
    this.toggle.className = 'gr-toggle';
    this.toast.className = 'gr-toast';
    this.desk.append(this.title, this.row);
    this.root.append(this.desk, this.toggle, this.toast);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  get latest(): GearStateMessage | null {
    return this.state;
  }

  /** The desk panel showing, for tests and the debug hook. */
  get prompting(): ReturnType<typeof deskPanel> {
    return this.panel;
  }

  /** The reply on screen, '' when none. */
  get notice(): string {
    return this.toast.style.display === 'block' ? this.toast.textContent ?? '' : '';
  }

  update(message: GearStateMessage): void {
    const first = this.lastSeq < 0;
    this.state = message;
    if (message.noticeSeq === this.lastSeq) return;
    this.lastSeq = message.noticeSeq;
    const text = GEAR_NOTICES[message.notice] ?? '';
    if (first || !text) return;
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.toastUntil = performance.now() + 2500;
  }

  /** Each frame, with the local player's position, whether they are on foot, and their cash. */
  frame(x: number, z: number, onFoot: boolean, cash: number): void {
    this.panel = deskPanel(this.state, x, z, onFoot, cash, this.touch);
    const p = this.panel;
    const key = p ? `${p.title}|${p.button?.label ?? ''}` : '';
    if (key !== this.shownDesk) {
      this.shownDesk = key;
      this.desk.style.display = p ? 'flex' : 'none';
      this.title.textContent = p?.title ?? '';
      this.row.replaceChildren(...(p?.button ? [this.button(p.button)] : []));
    }
    this.switch = scubaToggle(this.state, this.touch);
    const t = this.switch?.label ?? '';
    if (t !== this.shownToggle) {
      this.shownToggle = t;
      this.toggle.style.display = this.switch ? 'block' : 'none';
      this.toggle.replaceChildren(...(this.switch ? [this.button(this.switch)] : []));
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

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.code !== KEY) return;
    // At the desk U buys; anywhere else it switches the scuba set on or off.
    const b = this.panel?.button ?? this.switch;
    if (b) this.send(b.action, SCUBA);
  };

  private button(b: GearButton): HTMLButtonElement {
    const el = document.createElement('button');
    el.textContent = b.label;
    el.addEventListener('click', () => this.send(b.action, SCUBA));
    return el;
  }
}
