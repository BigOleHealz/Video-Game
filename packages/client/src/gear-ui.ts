import { GEAR, GEAR_INFO, GEAR_NOTICES, GEAR_SHOPS, GearActionCode, gearShopItems, hasGear, type GearItem, type GearStateMessage } from '@game/shared';

const CSS = `
.gr{position:fixed;inset:0;z-index:28;pointer-events:none;font:600 13px system-ui,sans-serif;color:#eaf6f8;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.gr button{pointer-events:auto;font:inherit;color:#06161e;background:#8fd8e8;border:0;border-radius:8px;padding:8px 12px;min-height:44px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.gr-desk{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 24px)}
.gr-title{background:rgba(6,22,30,.74);border:1px solid rgba(143,216,232,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.gr-toggle{position:absolute;right:calc(env(safe-area-inset-right) + 14px);top:calc(env(safe-area-inset-top) + 96px);display:none;flex-direction:column;align-items:flex-end;gap:6px}
.gr-toggle.touch{display:none!important}
.gr-toggle.touch button{min-height:34px;padding:2px 10px;font-size:12px}
.gr-toggle button{background:rgba(6,22,30,.72);color:#8fd8e8;border:1px solid rgba(143,216,232,.5)}
.gr-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 52px);transform:translateX(-50%);background:rgba(6,22,30,.78);border-radius:10px;padding:6px 12px;display:none}
@media (pointer:coarse){.gr-desk{left:calc(env(safe-area-inset-left) + 12px);transform:none;align-items:flex-start;max-width:calc(100vw - 250px)}}
`;

/** U buys at a desk, and otherwise switches the scuba set; V switches the jetpack, Y the diver scooter, H the fishing rod. */
const KEYS: Partial<Record<string, GearItem>> = { KeyU: 'scuba', KeyV: 'jetpack', KeyY: 'scooter', KeyH: 'rod' };
const KEY_HINT: Record<GearItem, string> = { scuba: 'U', jetpack: 'V', scooter: 'Y', rod: 'H' };
const SHORT: Record<GearItem, string> = { scuba: 'Scuba', jetpack: 'Jetpack', scooter: 'Scooter', rod: 'Rod' };

export interface GearButton {
  label: string;
  action: number;
  /** The item it acts on (its index in GEAR goes on the wire). */
  item: GearItem;
}

const money = (n: number): string => n.toLocaleString('en-US');

/**
 * The offer at a gear desk to a player on foot beside it: the dive desk's scuba set or the quartermaster's jetpack, at
 * its price, or that it's theirs. `base` is whether the room has the military island (and so the quartermaster).
 * Pure, for tests.
 */
export function deskPanel(state: GearStateMessage | null, x: number, z: number, onFoot: boolean, cash: number, touch: boolean, base = true): { title: string; button: GearButton | null } | null {
  if (!state || !onFoot) return null;
  // The dive desk sells the scuba set and the diver scooter: it offers the first one not yet owned.
  const items = gearShopItems(x, z).filter((i) => i !== 'jetpack' || base);
  if (!items.length) return null;
  const item = items.find((i) => !hasGear(state.owned, i));
  if (!item) {
    const names = items.map((i) => GEAR_INFO[i].name.toLowerCase());
    const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are` : `${names[0]} is`;
    return { title: `${GEAR_SHOPS[items[0]!].name}: your ${list} in your kit`, button: null };
  }
  const info = GEAR_INFO[item];
  const key = touch ? '' : ' (U)';
  const short = cash < info.price ? ` · you have $${money(cash)}` : '';
  return { title: `${info.name}: ${info.description}`, button: { label: `Buy ${info.name} $${money(info.price)}${short}${key}`, action: GearActionCode.Buy, item } };
}

/** An owned item's on/off switch. Scuba reads "auto" when on: it only goes on in the water. Pure, for tests. */
export function gearToggle(state: GearStateMessage | null, item: GearItem, touch: boolean): GearButton | null {
  if (!state || !hasGear(state.owned, item)) return null;
  const on = hasGear(state.worn, item);
  const name = SHORT[item];
  const shown = item === 'rod' ? (on ? 'out' : 'away') : on ? (item === 'jetpack' ? 'on' : 'auto') : 'off';
  return { label: `${name} ${shown}${touch ? '' : ` (${KEY_HINT[item]})`}`, action: on ? GearActionCode.TakeOff : GearActionCode.Wear, item };
}

/** The scuba set's switch, for anyone who owns one. */
export const scubaToggle = (state: GearStateMessage | null, touch: boolean): GearButton | null => gearToggle(state, 'scuba', touch);

/** Gear on screen: a desk's offer, each owned item's switch, and the reply to the last action. Plain DOM; buttons for touch, U and V on a keyboard. */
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
  private switches: GearButton[] = [];
  /** Where the last frame put the local player (null before the first frame), for a key pressed between frames. */
  private where: { x: number; z: number; onFoot: boolean; cash: number } | null = null;

  constructor(
    private readonly send: (action: number, item: number) => void,
    private readonly touch: boolean,
    /** The room has the military island, where the quartermaster sells the jetpack. */
    private readonly base = true,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'gr';
    this.desk.className = 'gr-desk';
    this.title.className = 'gr-title';
    // On a phone the switch sits in the top-right stack above RELOAD (tucked between SOUND and RELOAD, which sit above and below it).
    this.toggle.className = touch ? 'gr-toggle touch' : 'gr-toggle';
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
    this.where = { x, z, onFoot, cash };
    this.panel = deskPanel(this.state, x, z, onFoot, cash, this.touch, this.base);
    const p = this.panel;
    const key = p ? `${p.title}|${p.button?.label ?? ''}` : '';
    if (key !== this.shownDesk) {
      this.shownDesk = key;
      this.desk.style.display = p ? 'flex' : 'none';
      this.title.textContent = p?.title ?? '';
      this.row.replaceChildren(...(p?.button ? [this.button(p.button)] : []));
    }
    // On a phone scuba is fully automatic (it goes on in the water), so it has no button; U still switches it on a keyboard.
    this.switches = this.currentSwitches();
    const t = this.switches.map((b) => b.label).join('|');
    if (t !== this.shownToggle) {
      this.shownToggle = t;
      this.toggle.style.display = this.switches.length ? 'flex' : 'none';
      this.toggle.replaceChildren(...this.switches.map((b) => this.button(b)));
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

  /** Whether we own `item`, and whether it's on. */
  owns(item: GearItem): boolean {
    return !!this.state && hasGear(this.state.owned, item);
  }
  wears(item: GearItem): boolean {
    return !!this.state && hasGear(this.state.worn, item);
  }

  /** Switches an owned item on or off, as its key does (the holster selector's pack). */
  switchItem(item: GearItem): void {
    const b = this.currentSwitches().find((s) => s.item === item);
    if (b) this.send(b.action, GEAR.indexOf(b.item));
  }

  private currentSwitches(): GearButton[] {
    return GEAR.filter((item) => !(this.touch && item === 'scuba')).map((item) => gearToggle(this.state, item, this.touch)).filter((b): b is GearButton => b !== null);
  }

  private onKey = (e: KeyboardEvent): void => {
    const item = KEYS[e.code];
    if (e.repeat || !item) return;
    // At a desk U buys what it sells; anywhere else U switches the scuba set and V the jetpack. Both from the latest gear
    // state, not the last frame's panel: a frame can take seconds on a slow device, and a press after a purchase landed
    // but before the next frame bought the item just bought again (nothing) instead of the next one on offer.
    const w = this.where;
    const panel = w ? deskPanel(this.state, w.x, w.z, w.onFoot, w.cash, this.touch, this.base) : null;
    const b = (e.code === 'KeyU' ? panel?.button : null) ?? this.currentSwitches().find((s) => s.item === item);
    if (b) this.send(b.action, GEAR.indexOf(b.item));
  };

  private button(b: GearButton): HTMLButtonElement {
    const el = document.createElement('button');
    el.textContent = b.label;
    el.addEventListener('click', () => this.send(b.action, GEAR.indexOf(b.item)));
    return el;
  }
}
