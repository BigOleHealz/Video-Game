import {
  BANK_DOOR,
  BANK_EXIT_PAD,
  BankActionCode,
  bankPrompt,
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
`;

const CODES: Record<BankPromptAction, number> = {
  rob: BankActionCode.Rob,
  collect: BankActionCode.Collect,
  drill: BankActionCode.Drill,
  charge: BankActionCode.Charge,
  restart: BankActionCode.Restart,
  cut: BankActionCode.Cut,
  grab: BankActionCode.Grab,
};

/** What the Use button does at the bank's doors, as a line for the player; null when it does nothing there. Pure, so it is unit-tested. */
export function bankDoorPrompt(x: number, z: number, touch: boolean): string | null {
  const key = touch ? 'Tap ENTER' : 'Press E';
  if (inBankRoom(x, z)) return Math.hypot(x - BANK_EXIT_PAD.x, z - BANK_EXIT_PAD.z) <= BANK_EXIT_PAD.radius ? `${key} to leave the bank` : null;
  return Math.hypot(x - BANK_DOOR.x, z - BANK_DOOR.z) <= BANK_DOOR.radius ? `${key} to enter Biscayne Mutual Bank` : null;
}

/** The line across the top while you are inside: what the jobs are doing. Pure, for tests. */
export function bankStatus(s: BankStateMessage, tick: number): string {
  const bits: string[] = [];
  if (s.alarm || s.teller === 'alarm' || s.teller === 'handoff') bits.push('ALARM');
  const secs = (deadline: number) => Math.max(0, Math.ceil((deadline - tick) / 30));
  if (s.vault === 'open') bits.push(`Vault open · time lock in ${secs(s.vaultDeadline)}s`);
  else if (s.vault === 'locked') bits.push(`Vault time-locked · ${secs(s.vaultDeadline)}s`);
  else if (s.vault === 'drilling' || s.vault === 'jammed') bits.push(s.vault === 'jammed' ? 'Drill jammed' : 'Drilling the vault');
  else if (s.vault === 'fuse') bits.push(`Charge · ${secs(s.vaultDeadline)}s`);
  else if (s.silent) bits.push('Vault alarm cut');
  if (s.hostages === 'down') bits.push('Hostages down');
  else if (s.hostages === 'fled') bits.push('Hostages fled');
  return bits.join(' · ');
}

/**
 * The bank's overlay: the door hint, the prompt where you stand with its buttons (E and G on a keyboard), the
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
  private state: BankStateMessage | null = null;
  private current: BankPrompt | null = null;
  private shownKey = '';

  constructor(
    private readonly send: (action: number, item: number) => void,
    private readonly touch: boolean,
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
    this.root.append(this.prompt, this.status, this.bagEl);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  update(message: BankStateMessage): void {
    this.state = message;
  }

  /** The prompt where the player stands, for tests and the debug hook. */
  get prompting(): BankPrompt | null {
    return this.current;
  }

  /** Each frame, with the local player's position (feet, or their car) and the estimated server tick. */
  frame(self: number, x: number, z: number, onFoot: boolean, tick: number): void {
    const s = this.state;
    const door = onFoot ? bankDoorPrompt(x, z, this.touch) : null;
    this.current = s && onFoot ? bankPrompt(s, s.you, self, x, z, tick) : null;
    const p = this.current;
    const text = p ? `${p.detail}` : (door ?? '');
    const key = `${text}|${p?.action ?? ''}|${p?.alt ?? ''}|${p?.item ?? ''}`;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.prompt.style.display = text ? 'flex' : 'none';
      this.line.textContent = text;
      this.buttons.replaceChildren();
      if (p?.action) this.buttons.append(this.button(`${p.label}${this.touch ? '' : ' (E)'}`, () => this.fire(p.action)));
      if (p?.alt) this.buttons.append(this.button(`Plant charge${this.touch ? '' : ' (G)'}`, () => this.fire(p.alt), true));
    }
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
    this.root.remove();
    this.style.remove();
  }

  private fire(action: BankPromptAction | null | undefined): void {
    if (!action) return;
    this.send(CODES[action], this.current?.item ?? 0);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || !this.current) return;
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
