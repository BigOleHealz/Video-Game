import {
  clock,
  SECOND_TICKS,
  TRUCK_BAG_VALUE,
  TRUCK_GRAB_SECONDS,
  TRUCK_STOPS,
  TruckActionCode,
  TruckPhase,
  truckPrompt,
  type TruckPrompt,
  type TruckStateMessage,
} from '@game/shared';
import { ALERT_RADIUS, alertAt, alertVisible } from './alerts';
import { keyTag } from './input-hints';

const CSS = `
.tk{position:fixed;inset:0;z-index:29;pointer-events:none;font:600 13px system-ui,sans-serif;color:#f1f4f2;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.tk button{pointer-events:auto;font:inherit;color:#1a1206;background:#f2b84b;border:0;border-radius:8px;padding:8px 14px;min-height:44px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.tk-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:6px;max-width:calc(100vw - 24px)}
.tk-line{background:rgba(16,13,8,.76);border:1px solid rgba(242,184,75,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:100%}
.tk.touch .tk-prompt{bottom:calc(env(safe-area-inset-bottom) + 110px)}
.tk-bar{width:180px;height:5px;border-radius:3px;background:rgba(255,255,255,.18);overflow:hidden;display:none}
.tk-bar i{display:block;height:100%;background:#f2b84b;width:0}
.tk-chip{position:absolute;right:calc(env(safe-area-inset-right) + 20px);top:calc(env(safe-area-inset-top) + 112px);background:rgba(16,13,8,.72);border-radius:10px;padding:6px 10px;display:none;font-size:12px;text-align:right;max-width:calc(100vw - 200px)}
.tk-chip b{color:#f2b84b;font-weight:700}
/* A phone: a slim pill top centre, clear of the minimap and room pill on the left and the cash and sound on the right. */
@media (pointer:coarse){.tk-chip{right:auto;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top,0px) + 6px);font-size:11px;padding:3px 9px;white-space:nowrap;max-width:calc(100vw - 340px);overflow:hidden;text-overflow:ellipsis}}
`;

/** The line top-right while a truck is out. Pure, for tests. */
export function truckChip(s: TruckStateMessage, truck: { x: number; z: number } | undefined, x: number, z: number, tick: number): string {
  if (!truck) return '';
  const away = Math.round(Math.hypot(truck.x - x, truck.z - z));
  if (s.phase === TruckPhase.Driving) return `CASH TRUCK · to ${TRUCK_STOPS[s.stop]?.name ?? ''} · ${away} m`;
  if (s.phase === TruckPhase.Stopped) return `CASH TRUCK stopped · blow the doors · ${away} m`;
  if (s.phase === TruckPhase.Open) {
    const left = Math.max(0, Math.ceil((s.deadline - tick) / SECOND_TICKS));
    return s.bags ? `CASH TRUCK open · ${s.bags} bag${s.bags === 1 ? '' : 's'} · tow in ${clock(left)} · ${away} m` : '';
  }
  return '';
}

/**
 * The cash truck's overlay: the prompt at its back with the grab button (E on a keyboard, a GRAB button on a phone), the
 * grab's progress bar, the truck's whereabouts while it's out, and a word as each grabbed bag pays out (no drop-off:
 * it's cash in hand). Plain DOM; it only catches taps on its own button.
 */
export class TruckUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly prompt = document.createElement('div');
  private readonly line = document.createElement('div');
  private readonly buttons = document.createElement('div');
  private readonly bar = document.createElement('div');
  private readonly fill = document.createElement('i');
  private readonly chip = document.createElement('div');
  private state: TruckStateMessage | null = null;
  private current: TruckPrompt | null = null;
  private shownKey = '';
  private shownChip = '';
  /** Where we and the truck were last frame, for deciding who a word about it is for. */
  private lastAt: { x: number; z: number } | null = null;
  private truckAt: { x: number; z: number } | null = null;

  constructor(
    private readonly send: (action: number) => void,
    private readonly touch: boolean,
    /** A word in the middle of the screen (the HUD's toast): the truck leaving the bank, the doors going. */
    private readonly say: (text: string) => void = () => undefined,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    // On a phone the prompt sits above the weapon chip and the thumbs; its own button is the grab control.
    this.root.className = touch ? 'tk touch' : 'tk';
    this.prompt.className = 'tk-prompt';
    this.line.className = 'tk-line';
    this.bar.className = 'tk-bar';
    this.bar.append(this.fill);
    this.chip.className = 'tk-chip';
    this.prompt.append(this.line, this.bar, this.buttons);
    this.root.append(this.prompt, this.chip);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  update(message: TruckStateMessage): void {
    const was = this.state;
    this.state = message;
    if (!was) return;
    // Words about the truck are local (#787): only a player near it hears them. The bag we grabbed is ours.
    const near = (at: { x: number; z: number } | null): boolean => !!at && alertVisible(alertAt(at.x, at.z, ALERT_RADIUS.truck), this.lastAt);
    if (was.phase === TruckPhase.Idle && message.phase === TruckPhase.Driving) {
      const bank = TRUCK_STOPS[0]!;
      if (near({ x: bank.x, z: bank.z })) this.say(`Cash truck leaving ${bank.name}`);
    } else if (was.phase !== TruckPhase.Open && message.phase === TruckPhase.Open) {
      if (near(this.truckAt)) this.say('Cash truck doors blown');
    }
    // Our grab finished and a bag left the truck: it's paid.
    else if (was.you.grabbing && !message.you.grabbing && message.bags < was.bags) this.say(`+$${TRUCK_BAG_VALUE} cash bag`);
  }

  get truckState(): TruckStateMessage | null {
    return this.state;
  }

  /** The prompt where the player stands, for tests and the debug hook. */
  get prompting(): TruckPrompt | null {
    return this.current;
  }

  /** Each frame, with the truck's drawn pose (when it's out), the local player (feet, or their car) and the estimated server tick. */
  frame(truck: { x: number; z: number; yaw: number } | undefined, x: number, z: number, onFoot: boolean, tick: number): void {
    const s = this.state;
    this.lastAt = { x, z };
    this.truckAt = truck ? { x: truck.x, z: truck.z } : null;
    this.current = s && onFoot ? truckPrompt(s, s.you, truck, x, z, tick) : null;
    const p = this.current;
    const text = p?.detail ?? '';
    const key = `${text}|${p?.action ?? ''}`;
    if (key !== this.shownKey) {
      this.shownKey = key;
      this.prompt.style.display = text ? 'flex' : 'none';
      this.line.textContent = text;
      this.buttons.replaceChildren();
      if (p?.action) this.buttons.append(this.button(`${p.label}${keyTag('E', this.touch)}`, () => this.fire()));
    }
    const grabbing = s?.you.grabbing ?? 0;
    this.bar.style.display = grabbing && p ? 'block' : 'none';
    if (grabbing && p) this.fill.style.width = `${Math.round(100 * Math.max(0, Math.min(1, 1 - (grabbing - tick) / (TRUCK_GRAB_SECONDS * SECOND_TICKS))))}%`;
    // The chip is an ongoing state: it shows whenever we're within range (also walking into it later); the map pin stays map-wide.
    const chip = s && truck && alertVisible(alertAt(truck.x, truck.z, ALERT_RADIUS.truck), { x, z }, !onFoot) ? truckChip(s, truck, x, z, tick) : '';
    if (chip !== this.shownChip) {
      this.shownChip = chip;
      this.chip.style.display = chip ? 'block' : 'none';
      this.chip.innerHTML = chip.replace('CASH TRUCK', '<b>CASH TRUCK</b>');
    }
    // On a desktop the chip shares the top-right column with the gear chips (Jetpack, Scuba, Scooter) and the sound and
    // radio badge, which come and go: it sits under whichever of them shows (#902: it drew over the Jetpack chip).
    if (chip && !this.touch) {
      const top = chipTop([...document.querySelectorAll<HTMLElement>(RIGHT_COLUMN)].map((e) => e.getBoundingClientRect()));
      const css = top === null ? '' : `${top}px`;
      if (this.chip.style.top !== css) this.chip.style.top = css;
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
    this.style.remove();
  }

  private fire(): void {
    if (this.current?.action === 'grab') this.send(TruckActionCode.Grab);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || !this.current?.action) return;
    if (e.code === 'KeyE') this.fire();
  };

  private button(label: string, onClick: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', onClick);
    return b;
  }
}

/** What else lives in the top-right column on a desktop: the gear chips and the sound/radio badge. */
const RIGHT_COLUMN = '.gr-toggle, .snd';
/** The gap kept under them (px). */
const CHIP_GAP = 8;

/** Where the truck chip's top goes (px): under the lowest of the shown boxes, or null (its own place) when none shows. */
export function chipTop(boxes: readonly { top: number; bottom: number; width: number; height: number }[]): number | null {
  let low: number | null = null;
  for (const b of boxes) if (b.width > 0 && b.height > 0) low = Math.max(low ?? -Infinity, b.bottom);
  return low === null ? null : Math.round(low + CHIP_GAP);
}
