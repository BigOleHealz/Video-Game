import { DIAL_FEEL, DIAL_RANGE, dialDistance } from '@game/shared';
import { keyTag } from './input-hints';

const CSS = `
.dp{position:absolute;left:50%;top:50%;transform:translate(-50%,-56%);display:none;flex-direction:column;align-items:center;gap:10px;background:rgba(10,16,14,.82);border:1px solid rgba(214,180,106,.6);border-radius:16px;padding:14px 18px;pointer-events:auto;max-width:calc(100vw - 24px);font:600 13px system-ui,sans-serif;color:#f1f4f2;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.dp button{pointer-events:auto;font:inherit;color:#0f1712;background:#9fe0a0;border:0;border-radius:8px;padding:8px 14px;min-height:44px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.dp button.alt{background:#e8a35a}
.dp h3{margin:0;font-size:14px;color:#e8cf8a;letter-spacing:.06em;text-transform:uppercase}
.dp p{margin:0;font-weight:500;font-size:12px;color:#c9d2cc;text-align:center;max-width:300px}
.dp svg{width:min(220px,52vw,38vh);height:min(220px,52vw,38vh);display:block}
@media (max-height:480px){.dp{gap:6px;padding:8px 14px;transform:translate(-50%,-50%);max-height:calc(100vh - 12px)}.dp p{display:none}.dp button{min-height:40px;padding:6px 12px}}
.dp .face{transition:transform .06s linear}
.dp-feel{width:180px;height:8px;border-radius:4px;background:rgba(255,255,255,.12);overflow:hidden}
.dp-feel i{display:block;height:100%;width:0;background:linear-gradient(90deg,#d6b46a,#fff1c4);transition:width .08s}
.dp .row{display:flex;gap:8px;align-items:center}
.dp .val{font:700 22px ui-monospace,monospace;color:#fff1c4;min-width:44px;text-align:center}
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

/** Keys the dial takes for itself while it is up, so turning it doesn't walk you away. */
const DIAL_KEYS = new Set(['KeyA', 'KeyD', 'ArrowLeft', 'ArrowRight', 'Space', 'Enter', 'KeyE', 'Escape']);

export interface DialPanelOptions {
  touch: boolean;
  /** The sentence under the title. */
  help: string;
  /** The dial's next number, or -1 when there is none: how loud the click is. */
  target(): number;
  /** The dial ticks under the hand: how close it is (0 to 1), a tumbler falling into place is `found` (from `tumbler`). */
  onTick(strength: number): void;
  /** The player tried the number the dial is on. */
  onTry(value: number): void;
  /** The player stepped away with Esc or the button (not when `close` was called from outside). */
  onStepAway(): void;
}

/**
 * The vault dial's turn-and-listen mini-game, shared by the bank vault and the estate safes: a brass dial with the number
 * it is on, a click-strength bar that fills as the next number nears, A/D, the wheel or the arrow buttons to turn it, and
 * Try it (E). It owns its element, which the caller places in its overlay, and takes the dial's keys ahead of the game.
 */
export class DialPanel {
  readonly element = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly face: SVGGElement;
  private readonly valueEl = document.createElement('div');
  private readonly titleEl = document.createElement('h3');
  private readonly helpEl = document.createElement('p');
  private readonly feel = document.createElement('i');
  private isOpen = false;
  private current = 0;

  constructor(private readonly options: DialPanelOptions) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.element.className = 'dp';
    this.element.innerHTML = dialSvg();
    this.face = this.element.querySelector('.face')!;
    const help = this.helpEl;
    help.textContent = options.help;
    const feelBar = document.createElement('div');
    feelBar.className = 'dp-feel';
    feelBar.append(this.feel);
    const row = document.createElement('div');
    row.className = 'row';
    this.valueEl.className = 'val';
    row.append(this.button(options.touch ? '◀' : '◀ A', () => this.turn(-1)), this.valueEl, this.button(options.touch ? '▶' : 'D ▶', () => this.turn(1)));
    const actions = document.createElement('div');
    actions.className = 'row';
    actions.append(this.button(`Try it${keyTag('E', options.touch)}`, () => this.tryDial()), this.button(`Step away${keyTag('Esc', options.touch)}`, () => this.stepAway(), true));
    this.element.append(this.titleEl, help, feelBar, row, actions);
    this.element.addEventListener('wheel', this.onWheel, { passive: false });
    // Ahead of the game's own key handling (capture on window runs first), so the dial keeps its keys.
    window.addEventListener('keydown', this.onKey, true);
  }

  get open(): boolean {
    return this.isOpen;
  }

  get value(): number {
    return this.current;
  }

  /** The line under the title (what a wrong try costs differs between safes). */
  setHelp(text: string): void {
    if (this.helpEl.textContent !== text) this.helpEl.textContent = text;
  }

  setTitle(text: string): void {
    if (this.titleEl.textContent !== text) this.titleEl.textContent = text;
  }

  show(): void {
    this.isOpen = true;
    this.element.style.display = 'flex';
    this.render(0);
  }

  close(): void {
    this.isOpen = false;
    this.element.style.display = 'none';
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey, true);
    this.element.removeEventListener('wheel', this.onWheel);
    this.element.remove();
    this.style.remove();
  }

  private turn(by: number): void {
    this.current = (((this.current + by) % DIAL_RANGE) + DIAL_RANGE) % DIAL_RANGE;
    const strength = dialFeel(this.current, this.options.target());
    this.options.onTick(strength);
    this.render(strength);
  }

  private tryDial(): void {
    if (this.isOpen) this.options.onTry(this.current);
  }

  private stepAway(): void {
    this.close();
    this.options.onStepAway();
  }

  private render(strength: number): void {
    this.face.style.transform = `rotate(${(-this.current * 360) / DIAL_RANGE}deg)`;
    this.face.style.transformOrigin = '100px 100px';
    this.valueEl.textContent = String(this.current).padStart(2, '0');
    this.feel.style.width = `${Math.round(strength * 100)}%`;
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen || !DIAL_KEYS.has(e.code)) return;
    e.stopImmediatePropagation();
    e.preventDefault();
    const step = e.shiftKey ? 5 : 1;
    if (e.code === 'KeyA' || e.code === 'ArrowLeft') this.turn(-step);
    else if (e.code === 'KeyD' || e.code === 'ArrowRight') this.turn(step);
    else if (e.code === 'Escape') this.stepAway();
    else if (!e.repeat) this.tryDial();
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    this.turn(e.deltaY > 0 ? 1 : -1);
  };

  private button(label: string, onClick: () => void, alt = false): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    if (alt) b.className = 'alt';
    b.addEventListener('click', onClick);
    return b;
  }
}
