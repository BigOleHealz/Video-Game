import { DIAL_MISSES, SAFE_DIAL_STEPS, SAFE_SITES, safeSiteAt, SAFE_DIAL_STOP, SAFE_NOTICES, type EstateStateMessage, type SafeView } from '@game/shared';
import { DialPanel } from './dial-panel';
import { pressHint } from './input-hints';

const CSS = `
.es{position:fixed;inset:0;z-index:29;pointer-events:none;font:600 13px system-ui,sans-serif;color:#f4efe4;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.es-line{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);background:rgba(16,13,10,.74);border:1px solid rgba(226,194,122,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;display:none;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis}
.es-notice{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 56px);transform:translateX(-50%);background:rgba(16,13,10,.74);border-radius:10px;padding:6px 12px;display:none;z-index:1}
`;

const NOTICE_TEXT: Partial<Record<(typeof SAFE_NOTICES)[number], string>> = {
  stopped: 'You put the dial down',
  interrupted: 'The dial slips: the numbers are lost',
  alarm: 'A silent alarm went off. The police are coming',
  empty: 'The safe is empty',
  missed: 'Wrong number',
  tumbler: 'A tumbler falls into place',
  jammed: 'The old dial jams: the numbers are lost',
};

/** What Use would do here at a dial safe (an estate's, or the shipwreck's strongbox), as a line for the player; null when nothing. Pure, so it is unit-tested. */
export function estatePrompt(x: number, z: number, touch: boolean, self: number, safes: readonly SafeView[], y = 0): string | null {
  const site = safeSiteAt(x, z, y);
  const key = pressHint('use', touch);
  if (!site) {
    // Working the dial but moved off the pad: say why it stopped turning.
    const working = SAFE_SITES.find((s) => safes[s.index]?.cracker === self && s.within(x, z, y));
    return working ? `Get back to the ${thing(working.alarm)} to keep working the dial` : null;
  }
  const what = thing(site.alarm);
  const safe = safes[site.index];
  if (!safe || safe.phase === 'empty') return `The ${what} is empty`;
  if (safe.cracker === self) return `Cracking the ${what} · number ${Math.min(safe.dial + 1, SAFE_DIAL_STEPS)} of ${SAFE_DIAL_STEPS}`;
  if (safe.cracker) return `Someone is working this ${what}`;
  return `${key} to crack the ${what}${safe.dial > 0 ? ` (${safe.dial} of ${SAFE_DIAL_STEPS} found)` : ''}`;
}

const HOUSE_HELP = `Turn the dial until it clicks loudest, then try that number. ${DIAL_MISSES} wrong tries trip the silent alarm.`;

/** A house's wall safe, or the wreck's strongbox (the one without an alarm). */
const thing = (alarm: boolean) => (alarm ? 'safe' : 'strongbox');

/**
 * The estates' overlay: the prompt where you stand, the vault dial (the bank's DialPanel) while you crack a safe, and the replies. The
 * prompt and notices catch no taps; the dial's own buttons do. `send` carries each number tried (or SAFE_DIAL_STOP), `onDial` the clicks.
 */
export class EstateUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly line = document.createElement('div');
  private readonly noticeEl = document.createElement('div');
  private readonly panel: DialPanel;
  private state: EstateStateMessage | null = null;
  private seenSeq = -1;
  private noticeUntil = 0;
  private shown = '';
  /** Stepped away from the dial and waiting for the server to say so: don't pop it open again. */
  private away = false;
  /** The safe being cracked, for where its clicks come from. */
  private cracking = -1;
  /** The line now showing, for tests and the debug hook. */
  prompting: string | null = null;

  constructor(
    private readonly touch: boolean,
    private readonly send: (item: number) => void = () => undefined,
    /** The dial ticking under the cracker's hand at safe `index`: how close it is (0 to 1), or a tumbler falling into place. */
    private readonly onDial: (index: number, strength: number, found: boolean) => void = () => undefined,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'es';
    this.line.className = 'es-line';
    this.noticeEl.className = 'es-notice';
    this.panel = new DialPanel({
      touch,
      help: HOUSE_HELP,
      target: () => this.state?.you.dialTarget ?? -1,
      onTick: (strength) => this.onDial(this.cracking, strength, false),
      onTry: (value) => this.send(value),
      onStepAway: () => {
        this.away = true;
        this.send(SAFE_DIAL_STOP);
      },
    });
    this.root.append(this.line, this.noticeEl, this.panel.element);
    document.body.appendChild(this.root);
  }

  get latest(): EstateStateMessage | null {
    return this.state;
  }

  /** The dial mini-game is up, for tests and the debug hook. */
  get dialing(): { open: boolean; value: number } {
    return { open: this.panel.open, value: this.panel.value };
  }

  update(message: EstateStateMessage): void {
    const first = this.seenSeq < 0;
    this.state = message;
    if (message.you.noticeSeq === this.seenSeq) return;
    this.seenSeq = message.you.noticeSeq;
    if (first) return;
    const kind = SAFE_NOTICES[message.you.notice] ?? 'none';
    if ((kind === 'tumbler' || kind === 'opened') && this.cracking >= 0) this.onDial(this.cracking, 1, true);
    const text = NOTICE_TEXT[kind];
    if (!text) return;
    this.noticeEl.textContent = text;
    this.noticeEl.style.display = 'block';
    this.noticeUntil = performance.now() + 3000;
  }

  /** Each frame, with the local player's id and position, and whether they're on foot. */
  frame(self: number, x: number, z: number, onFoot: boolean, y = 0): void {
    const safes = this.state?.safes ?? [];
    const mine = onFoot ? safes.findIndex((s) => s.cracker === self) : -1;
    if (mine >= 0) this.cracking = mine;
    // The dial comes up with the crack and goes down when the server ends it (or you drive off).
    if (mine < 0) {
      this.away = false;
      if (this.panel.open) this.panel.close();
    } else if (!this.panel.open && !this.away) this.panel.show();
    if (this.panel.open) this.panel.setHelp(SAFE_SITES[mine]?.alarm === false ? `Turn the dial until it clicks loudest, then try that number. ${DIAL_MISSES} wrong tries jam the old dial and lose the numbers found.` : HOUSE_HELP);
    if (this.panel.open) this.panel.setTitle(`${SAFE_SITES[mine]?.name ?? 'Safe'} · number ${Math.min((safes[mine]?.dial ?? 0) + 1, SAFE_DIAL_STEPS)} of ${SAFE_DIAL_STEPS}`);
    const line = onFoot && !this.panel.open ? estatePrompt(x, z, this.touch, self, safes, y) : null;
    this.prompting = line;
    if (line !== this.shown) {
      this.shown = line ?? '';
      this.line.style.display = line ? 'block' : 'none';
      if (line) this.line.textContent = line;
    }
    if (this.noticeUntil && performance.now() > this.noticeUntil) {
      this.noticeUntil = 0;
      this.noticeEl.style.display = 'none';
    }
  }

  dispose(): void {
    this.panel.dispose();
    this.root.remove();
    this.style.remove();
  }
}
