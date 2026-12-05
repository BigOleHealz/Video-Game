const CSS = `.sm{position:fixed;inset:0;z-index:30;display:none;align-items:center;justify-content:center;padding:calc(env(safe-area-inset-top) + 12px) calc(env(safe-area-inset-right) + 12px) calc(env(safe-area-inset-bottom) + 12px) calc(env(safe-area-inset-left) + 12px);background:rgba(4,8,10,.62);-webkit-backdrop-filter:blur(6px);backdrop-filter:blur(6px);font:15px/1.4 system-ui,sans-serif;color:#f2f4f0}
.sm.open{display:flex}
.sm-card{width:min(420px,100%);max-height:100%;overflow-y:auto;-webkit-overflow-scrolling:touch;border-radius:18px;background:linear-gradient(180deg,rgba(30,40,46,.96),rgba(14,18,21,.97));border:1px solid rgba(255,255,255,.12);box-shadow:0 24px 60px rgba(0,0,0,.55);padding:20px 18px 18px}
.sm-head{display:flex;align-items:baseline;justify-content:space-between;margin:0 2px 14px}
.sm-head h2{margin:0;font-size:20px;letter-spacing:.04em}
.sm-head span{font-size:12px;letter-spacing:.08em;text-transform:uppercase;opacity:.55}
.sm-rows{display:flex;flex-direction:column;gap:8px}
.sm-row{display:flex;align-items:center;gap:14px;width:100%;min-height:64px;padding:12px 14px;border:0;border-radius:14px;background:rgba(255,255,255,.06);color:inherit;font:inherit;text-align:left;cursor:pointer;touch-action:manipulation}
.sm-row.feature{background:linear-gradient(90deg,rgba(255,122,46,.28),rgba(255,92,140,.24));border:1px solid rgba(255,122,46,.55)}
.sm-row:disabled{cursor:default;opacity:.5}
.sm-row:focus-visible{outline:2px solid #ffd27a;outline-offset:2px}
.sm-text{flex:1;min-width:0}
.sm-text b{display:block;font-weight:600}
.sm-text small{display:block;margin-top:2px;font-size:13px;opacity:.65}
.sm-key{padding:3px 8px;border-radius:6px;background:rgba(255,255,255,.12);font-size:12px;font-weight:700;letter-spacing:.04em}
@media (pointer:coarse){.sm-key{display:none}}
.sm-switch{position:relative;flex:none;width:50px;height:30px;border-radius:15px;background:rgba(255,255,255,.2);transition:background .15s}
.sm-switch::after{content:'';position:absolute;top:3px;left:3px;width:24px;height:24px;border-radius:50%;background:#fff;transition:transform .15s}
.sm-row[aria-checked=true] .sm-switch{background:#ffd27a}
.sm-row[aria-checked=true] .sm-switch::after{transform:translateX(20px);background:#1a1408}
.sm-foot{display:flex;gap:10px;margin-top:16px}
.sm-foot button{flex:1;min-height:48px;border:0;border-radius:12px;font:inherit;font-weight:700;cursor:pointer;touch-action:manipulation}
.sm-resume{background:#ffd27a;color:#1a1408}
.sm-leave{background:rgba(255,255,255,.12);color:#f2f4f0}
.sm-foot button:focus-visible{outline:2px solid #fff;outline-offset:2px}`;

export interface ToggleSpec {
  id: string;
  title: string;
  detail: string;
  /** The keyboard shortcut shown beside it (desktop only), if it has one. */
  key?: string;
  /** Called when the player flips it; the caller makes it so, then calls `set` with how it really is. */
  onChange(on: boolean): void;
}

export interface ToggleHandle {
  /** Shows the state it really is (the switch never moves on its own). */
  set(on: boolean): void;
  /** Greys it out and shows `detail` instead of the usual line (a room where the setting doesn't apply). */
  lock(detail: string | null): void;
}

/**
 * The in-game settings menu, opened by the button beside the minimap: a card over the world with the settings, Resume and
 * Leave room. Later settings go in as another toggle (or row) in the same card. Plain DOM; dispose removes it.
 */
export class SettingsMenu {
  readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly rows = document.createElement('div');
  private readonly title = document.createElement('span');
  private readonly resume = document.createElement('button');
  private opener: HTMLElement | null = null;

  constructor(onLeave: () => void) {
    this.style.textContent = CSS;
    this.root.className = 'sm';
    this.root.setAttribute('role', 'dialog');
    this.root.setAttribute('aria-modal', 'true');
    this.root.setAttribute('aria-label', 'Settings');
    const card = document.createElement('div');
    card.className = 'sm-card';
    const head = document.createElement('div');
    head.className = 'sm-head';
    const h = document.createElement('h2');
    h.textContent = 'Settings';
    head.append(h, this.title);
    this.rows.className = 'sm-rows';
    const foot = document.createElement('div');
    foot.className = 'sm-foot';
    this.resume.type = 'button';
    this.resume.className = 'sm-resume';
    this.resume.textContent = 'Resume';
    this.resume.addEventListener('click', () => this.close());
    const leave = document.createElement('button');
    leave.type = 'button';
    leave.className = 'sm-leave';
    leave.textContent = 'Leave room';
    leave.addEventListener('click', () => {
      this.close();
      onLeave();
    });
    foot.append(this.resume, leave);
    card.append(head, this.rows, foot);
    this.root.append(card);
    // A tap on the dim area outside the card is Resume.
    this.root.addEventListener('pointerdown', (e) => {
      if (e.target === this.root) this.close();
    });
    window.addEventListener('keydown', this.onKey);
    document.head.append(this.style);
    document.body.append(this.root);
  }

  get isOpen(): boolean {
    return this.root.classList.contains('open');
  }

  get roomName(): string {
    return this.title.textContent ?? '';
  }

  /** The room's name, shown top right of the card. */
  setRoom(name: string): void {
    this.title.textContent = name;
  }

  /** A plain row that does something when tapped (opens a screen), shown after the toggles. */
  addAction(spec: { id: string; title: string; detail: string; onClick(): void; /** Top of the card, in the accent colour (Controls). */ feature?: boolean }): void {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = spec.feature ? 'sm-row feature' : 'sm-row';
    row.dataset.setting = spec.id;
    const text = document.createElement('span');
    text.className = 'sm-text';
    const b = document.createElement('b');
    b.textContent = spec.title;
    const small = document.createElement('small');
    small.textContent = spec.detail;
    text.append(b, small);
    const chev = document.createElement('span');
    chev.className = 'sm-key';
    chev.textContent = '›';
    chev.style.display = 'block';
    row.append(text, chev);
    row.addEventListener('click', spec.onClick);
    if (spec.feature) this.rows.prepend(row);
    else this.rows.append(row);
  }

  addToggle(spec: ToggleSpec): ToggleHandle {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'sm-row';
    row.dataset.setting = spec.id;
    row.setAttribute('role', 'switch');
    row.setAttribute('aria-checked', 'false');
    const text = document.createElement('span');
    text.className = 'sm-text';
    const b = document.createElement('b');
    b.textContent = spec.title;
    const small = document.createElement('small');
    small.textContent = spec.detail;
    text.append(b, small);
    row.append(text);
    if (spec.key) {
      const key = document.createElement('span');
      key.className = 'sm-key';
      key.textContent = spec.key;
      row.append(key);
    }
    const sw = document.createElement('span');
    sw.className = 'sm-switch';
    row.append(sw);
    let on = false;
    row.addEventListener('click', () => spec.onChange(!on));
    this.rows.append(row);
    return {
      set: (value) => {
        on = value;
        row.setAttribute('aria-checked', String(value));
      },
      lock: (detail) => {
        row.disabled = detail !== null;
        small.textContent = detail ?? spec.detail;
      },
    };
  }

  open(): void {
    if (this.isOpen) return;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    // Free the mouse so the menu can be clicked; the game takes it back on the next click.
    document.exitPointerLock?.();
    this.root.classList.add('open');
    this.resume.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.classList.remove('open');
    this.opener?.blur();
    this.opener = null;
  }

  toggle(): void {
    if (this.isOpen) this.close();
    else this.open();
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
    this.style.remove();
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.code === 'Escape' && this.isOpen) this.close();
  };
}
