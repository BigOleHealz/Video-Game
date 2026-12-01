import {
  BankActionCode,
  bankPrompt,
  clock,
  DIAL_FEEL,
  DIAL_MISSES,
  DIAL_RANGE,
  DIAL_START,
  DIAL_STEPS,
  dialDistance,
  inBankRoom,
  nearestDropOff,
  type BankPrompt,
  type BankPromptAction,
  type BankStateMessage,
} from '@game/shared';

const CSS = `
.bk{position:fixed;inset:0;z-index:29;pointer-events:none;font:600 13px system-ui,sans-serif;color:#f1f4f2;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.bk button{pointer-events:auto;font:inherit;color:#0f1712;background:#9fe0a0;border:0;border-radius:8px;padding:8px 14px;min-height:44px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.bk button.alt{background:#e8a35a}
.bk-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 24px)}
.bk-line{background:rgba(10,16,14,.74);border:1px solid rgba(159,224,160,.55);border-radius:999px;padding:8px 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.bk-buttons{display:flex;gap:8px}
.bk-status{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 14px);transform:translateX(-50%);background:rgba(10,16,14,.7);border-radius:10px;padding:6px 12px;display:none;text-align:center;font-size:12px;max-width:calc(100vw - 180px)}
.bk-status b{color:#ff8a7a}
.bk-bag{position:absolute;right:calc(env(safe-area-inset-right) + 20px);top:calc(env(safe-area-inset-top) + 82px);background:rgba(10,16,14,.7);border-radius:10px;padding:6px 10px;display:none;font-size:13px;color:#ffd978;text-align:right}
.bk-dial{position:absolute;left:50%;top:50%;transform:translate(-50%,-56%);display:none;flex-direction:column;align-items:center;gap:10px;background:rgba(10,16,14,.82);border:1px solid rgba(214,180,106,.6);border-radius:16px;padding:14px 18px;pointer-events:auto;max-width:calc(100vw - 24px)}
.bk-dial h3{margin:0;font-size:14px;color:#e8cf8a;letter-spacing:.06em;text-transform:uppercase}
.bk-dial p{margin:0;font-weight:500;font-size:12px;color:#c9d2cc;text-align:center;max-width:300px}
.bk-dial svg{width:min(220px,52vw);height:min(220px,52vw);display:block}
.bk-dial .face{transition:transform .06s linear}
.bk-feel{width:180px;height:8px;border-radius:4px;background:rgba(255,255,255,.12);overflow:hidden}
.bk-feel i{display:block;height:100%;width:0;background:linear-gradient(90deg,#d6b46a,#fff1c4);transition:width .08s}
.bk-dial .row{display:flex;gap:8px;align-items:center}
.bk-dial .val{font:700 22px ui-monospace,monospace;color:#fff1c4;min-width:44px;text-align:center}
`;

/** How strongly the dial clicks at `value` with `target` next (0 out of feel, 1 on it). Pure, for tests. */
export function dialFeel(value: number, target: number): number {
  if (target < 0) return 0;
  const d = dialDistance(value, target);
  return d > DIAL_FEEL ? 0 : 1 - d / (DIAL_FEEL + 1);
}

/** The dial's face: 100 ticks, a number every ten, drawn once. */
function dialSvg(): string {
  const ticks: string[] = [];
  for (let i = 0; i < DIAL_RANGE; i++) {
    const a = (i / DIAL_RANGE) * Math.PI * 2;
    const long = i % 10 === 0;
    const r0 = long ? 78 : i % 5 === 0 ? 83 : 86;
    const x0 = 100 + Math.sin(a) * r0, y0 = 100 - Math.cos(a) * r0;
    const x1 = 100 + Math.sin(a) * 92, y1 = 100 - Math.cos(a) * 92;
    ticks.push(`<line x1="${x0.toFixed(1)}" y1="${y0.toFixed(1)}" x2="${x1.toFixed(1)}" y2="${y1.toFixed(1)}" stroke="#2a2418" stroke-width="${long ? 2 : 1}"/>`);
    if (long) ticks.push(`<text x="${(100 + Math.sin(a) * 66).toFixed(1)}" y="${(104 - Math.cos(a) * 66).toFixed(1)}" text-anchor="middle" font-size="11" font-weight="700" fill="#2a2418">${i}</text>`);
  }
  return `<svg viewBox="0 0 200 200" aria-hidden="true">
<defs><radialGradient id="bkg" cx="40%" cy="35%"><stop offset="0" stop-color="#fff3c8"/><stop offset=".6" stop-color="#d9b25e"/><stop offset="1" stop-color="#8a6526"/></radialGradient>
<radialGradient id="bks" cx="45%" cy="40%"><stop offset="0" stop-color="#f4f6f8"/><stop offset="1" stop-color="#7c848c"/></radialGradient></defs>
<circle cx="100" cy="100" r="99" fill="#3b4148"/>
<g class="face"><circle cx="100" cy="100" r="95" fill="url(#bkg)"/>${ticks.join('')}<circle cx="100" cy="100" r="40" fill="url(#bks)" stroke="#5b636b"/>
<rect x="96" y="58" width="8" height="84" rx="3" fill="#6e767e"/></g>
<path d="M100 2 L93 -10 L107 -10 Z" fill="#ff6b5a" transform="translate(0 12)"/>
</svg>`;
}

const CODES: Record<BankPromptAction, number> = {
  rob: BankActionCode.Rob,
  collect: BankActionCode.Collect,
  drill: BankActionCode.Drill,
  charge: BankActionCode.Charge,
  restart: BankActionCode.Restart,
  cut: BankActionCode.Cut,
  grab: BankActionCode.Grab,
  keycard: BankActionCode.Keycard,
  dial: BankActionCode.Dial,
};

/** Keys the dial takes for itself while it is up, so turning it doesn't walk you away from the door. */
const DIAL_KEYS = new Set(['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'KeyE', 'Escape']);

/** The line across the top while you are inside: what the jobs are doing. Pure, for tests. */
export function bankStatus(s: BankStateMessage, tick: number): string {
  const bits: string[] = [];
  if (s.alarm || s.teller === 'alarm' || s.teller === 'handoff') bits.push('ALARM');
  const secs = (deadline: number) => Math.max(0, Math.ceil((deadline - tick) / 30));
  if (s.vault === 'open') bits.push(`Vault open · time lock in ${secs(s.vaultDeadline)}s`);
  else if (s.vault === 'locked') bits.push(`Vault time-locked · ${clock(secs(s.vaultDeadline))}`);
  else if (s.vault === 'drilling' || s.vault === 'jammed') bits.push(s.vault === 'jammed' ? 'Drill jammed' : 'Drilling the vault');
  else if (s.vault === 'fuse') bits.push(`Charge · ${secs(s.vaultDeadline)}s`);
  else if (s.vault === 'dialing') bits.push(`Cracking the dial · ${s.dial} of ${DIAL_STEPS}`);
  else if (s.silent) bits.push('Vault alarm cut');
  if (s.holdup && !s.alarm) bits.push('Hold-up');
  if (s.hostages === 'down') bits.push('Hostages down');
  else if (s.hostages === 'fled') bits.push('Hostages fled');
  return bits.join(' · ');
}

/**
 * The bank's overlay: the prompt where you stand with its buttons (E and G on a keyboard), the
 * branch's status while inside, and your heist bag with the way to the nearest drop-off. Plain DOM; it only catches
 * taps on its own buttons. Everything goes out through `send` as a BankAction.
 */
export class BankUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly prompt = document.createElement('div');
  private readonly line = document.createElement('div');
  private readonly buttons = document.createElement('div');
  private readonly status = document.createElement('div');
  private readonly bagEl = document.createElement('div');
  private readonly dialEl = document.createElement('div');
  private readonly dialFace: SVGGElement;
  private readonly dialValueEl = document.createElement('div');
  private readonly dialStep = document.createElement('h3');
  private readonly feel = document.createElement('i');
  private state: BankStateMessage | null = null;
  private current: BankPrompt | null = null;
  private shownKey = '';
  private dialOpen = false;
  private dialValue = 0;

  constructor(
    private readonly send: (action: number, item: number) => void,
    private readonly touch: boolean,
    /** The dial ticking under the robber's hand: how close it is (0 to 1), or a tumbler falling into place. */
    private readonly onDial: (strength: number, found: boolean) => void = () => undefined,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'bk';
    this.prompt.className = 'bk-prompt';
    this.line.className = 'bk-line';
    this.buttons.className = 'bk-buttons';
    this.status.className = 'bk-status';
    this.bagEl.className = 'bk-bag';
    this.prompt.append(this.line, this.buttons);
    this.dialEl.className = 'bk-dial';
    this.dialEl.innerHTML = dialSvg();
    this.dialFace = this.dialEl.querySelector('.face')!;
    const help = document.createElement('p');
    help.textContent = `Turn the dial until it clicks loudest, then try that number. ${DIAL_MISSES} wrong tries trip the alarm.`;
    const feelBar = document.createElement('div');
    feelBar.className = 'bk-feel';
    feelBar.append(this.feel);
    const row = document.createElement('div');
    row.className = 'row';
    this.dialValueEl.className = 'val';
    row.append(
      this.button(this.touch ? '◀' : '◀ A', () => this.turn(-1)),
      this.dialValueEl,
      this.button(this.touch ? '▶' : 'D ▶', () => this.turn(1)),
    );
    const actions = document.createElement('div');
    actions.className = 'row';
    actions.append(this.button(this.touch ? 'Try it' : 'Try it (E)', () => this.tryDial()), this.button(this.touch ? 'Step away' : 'Step away (Esc)', () => this.closeDial(), true));
    this.dialEl.append(this.dialStep, help, feelBar, row, actions);
    this.dialEl.addEventListener('wheel', this.onWheel, { passive: false });
    this.root.append(this.prompt, this.status, this.bagEl, this.dialEl);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
    // Ahead of the game's own key handling (capture on window runs first), so the dial keeps its keys.
    window.addEventListener('keydown', this.onDialKey, true);
  }

  update(message: BankStateMessage): void {
    const was = this.state;
    this.state = message;
    // A tumbler fell: the number was right.
    if (this.dialOpen && was && message.vault === 'dialing' && message.dial > was.dial) this.onDial(1, true);
    if (this.dialOpen && was?.vault === 'dialing' && message.vault === 'open') this.onDial(1, true);
  }

  /** The dial mini-game is up, for tests and the debug hook. */
  get dialing(): { open: boolean; value: number } {
    return { open: this.dialOpen, value: this.dialValue };
  }

  /** The prompt where the player stands, for tests and the debug hook. */
  get prompting(): BankPrompt | null {
    return this.current;
  }

  /** Each frame, with the local player's position (feet, or their car) and the estimated server tick. */
  frame(self: number, x: number, z: number, onFoot: boolean, tick: number): void {
    const s = this.state;
    this.current = s && onFoot ? bankPrompt(s, s.you, self, x, z, tick) : null;
    const p = this.current;
    const text = p ? p.detail : '';
    const key = `${text}|${p?.action ?? ''}|${p?.alt ?? ''}|${p?.item ?? ''}`;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.prompt.style.display = text ? 'flex' : 'none';
      this.line.textContent = text;
      this.buttons.replaceChildren();
      if (p?.action) this.buttons.append(this.button(`${p.label}${this.touch ? '' : ' (E)'}`, () => this.fire(p.action)));
      if (p?.alt) this.buttons.append(this.button(`Plant charge${this.touch ? '' : ' (G)'}`, () => this.fire(p.alt), true));
    }
    // The dial closes when you step away, the vault opens or the keycard is gone.
    if (this.dialOpen && p?.action !== 'dial') this.closeDial();
    if (this.dialOpen) {
      this.dialStep.textContent = `Vault dial · number ${Math.min((s?.dial ?? 0) + 1, DIAL_STEPS)} of ${DIAL_STEPS}`;
      this.prompt.style.display = 'none';
    } else if (text) this.prompt.style.display = 'flex';
    const inside = inBankRoom(x, z);
    const status = s && inside ? bankStatus(s, tick) : '';
    this.status.style.display = status ? 'block' : 'none';
    if (status) this.status.innerHTML = status.replace('ALARM', '<b>ALARM</b>');
    const bag = s?.you.bag ?? 0;
    this.bagEl.style.display = bag ? 'block' : 'none';
    if (bag) {
      const drop = nearestDropOff(x, z);
      this.bagEl.textContent = `Heist bag $${bag.toLocaleString('en-US')} · ${drop.name} ${Math.round(Math.hypot(drop.x - x, drop.z - z))} m`;
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('keydown', this.onDialKey, true);
    this.dialEl.removeEventListener('wheel', this.onWheel);
    this.root.remove();
    this.style.remove();
  }

  private fire(action: BankPromptAction | null | undefined): void {
    if (!action) return;
    if (action === 'dial') return this.openDial();
    this.send(CODES[action], this.current?.item ?? 0);
  }

  private openDial(): void {
    if (this.state?.vault === 'sealed') this.send(BankActionCode.Dial, DIAL_START);
    this.dialOpen = true;
    this.dialEl.style.display = 'flex';
    this.showDial(0);
  }

  private closeDial(): void {
    this.dialOpen = false;
    this.dialEl.style.display = 'none';
    this.shownKey = '';
  }

  private turn(by: number): void {
    this.dialValue = (((this.dialValue + by) % DIAL_RANGE) + DIAL_RANGE) % DIAL_RANGE;
    const strength = dialFeel(this.dialValue, this.state?.you.dialTarget ?? -1);
    this.onDial(strength, false);
    this.showDial(strength);
  }

  private tryDial(): void {
    if (this.dialOpen) this.send(BankActionCode.Dial, this.dialValue);
  }

  private showDial(strength: number): void {
    this.dialFace.style.transform = `rotate(${(-this.dialValue * 360) / DIAL_RANGE}deg)`;
    this.dialFace.style.transformOrigin = '100px 100px';
    this.dialValueEl.textContent = String(this.dialValue).padStart(2, '0');
    this.feel.style.width = `${Math.round(strength * 100)}%`;
  }

  private onDialKey = (e: KeyboardEvent): void => {
    if (!this.dialOpen || !DIAL_KEYS.has(e.code)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const step = e.shiftKey ? 5 : 1;
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.turn(-step);
    else if (e.code === 'KeyD' || e.code === 'ArrowRight') this.turn(step);
    else if (e.code === 'Escape') this.closeDial();
    else if (!e.repeat) this.tryDial();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.turn(e.deltaY > 0 ? 1 : -1);
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || !this.current || this.dialOpen) return;
    if (e.code === 'KeyE') this.fire(this.current.action);
    else if (e.code === 'KeyG') this.fire(this.current.alt);
  };

  private button(label: string, onClick: () => void, alt = false): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    if (alt) b.className = 'alt';
    b.addEventListener('click', onClick);
    return b;
  }
}
