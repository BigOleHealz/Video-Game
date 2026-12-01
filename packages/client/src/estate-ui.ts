import { estateAction, estateAt, SAFE_NOTICES, type EstateStateMessage, type SafeView } from '@game/shared';

const CSS = `
.es{position:fixed;inset:0;z-index:29;pointer-events:none;font:600 13px system-ui,sans-serif;color:#f4efe4;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.es-line{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);background:rgba(16,13,10,.74);border:1px solid rgba(226,194,122,.6);border-radius:999px;padding:8px 16px;white-space:nowrap;display:none;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis}
.es-dial{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 128px);transform:translateX(-50%);width:min(260px,70vw);height:8px;border-radius:4px;background:rgba(16,13,10,.6);display:none;overflow:hidden}
.es-dial i{display:block;height:100%;background:#e2c27a;width:0}
.es-dial.alarm i{background:#ff8a7a}
.es-notice{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 56px);transform:translateX(-50%);background:rgba(16,13,10,.74);border-radius:10px;padding:6px 12px;display:none}
`;

const NOTICE_TEXT: Partial<Record<(typeof SAFE_NOTICES)[number], string>> = {
  stopped: 'You stop working the dial',
  interrupted: 'The dial slips: the work is lost',
  alarm: 'A silent alarm went off. The police are coming',
  empty: 'The safe is empty',
};

/** What Use would do here at an estate (only a safe: the houses are walked into), as a line for the player; null when nothing. Pure, so it is unit-tested. */
export function estatePrompt(x: number, z: number, touch: boolean, self: number, safes: readonly SafeView[], y = 0): string | null {
  const action = estateAction(x, z, y);
  const key = touch ? 'Tap ENTER' : 'Press E';
  if (!action) {
    // Working the dial but stepped off the pad: say why it stopped turning.
    const inside = estateAt(x, z);
    return inside && safes[inside.index]?.cracker === self ? 'Get back to the safe to keep working the dial' : null;
  }
  const safe = safes[action.estate.index];
  if (!safe || safe.phase === 'empty') return 'The safe is empty';
  if (safe.cracker === self) return `Working the dial… ${Math.floor(safe.progress * 100)}% · keep still · ${key} to stop`;
  if (safe.cracker) return 'Someone is working this safe';
  return `${key} to crack the safe${safe.progress > 0 ? ` (${Math.floor(safe.progress * 100)}% done)` : ''}`;
}

/** The estates' overlay: the prompt where you stand, the dial's progress while you crack, and the replies. Plain DOM; it catches no taps. */
export class EstateUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly line = document.createElement('div');
  private readonly dial = document.createElement('div');
  private readonly fill = document.createElement('i');
  private readonly noticeEl = document.createElement('div');
  private state: EstateStateMessage | null = null;
  private seenSeq = -1;
  private noticeUntil = 0;
  private shown = '';
  /** The line now showing, for tests and the debug hook. */
  prompting: string | null = null;

  constructor(private readonly touch: boolean) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'es';
    this.line.className = 'es-line';
    this.dial.className = 'es-dial';
    this.noticeEl.className = 'es-notice';
    this.dial.append(this.fill);
    this.root.append(this.line, this.dial, this.noticeEl);
    document.body.appendChild(this.root);
  }

  get latest(): EstateStateMessage | null {
    return this.state;
  }

  update(message: EstateStateMessage): void {
    const first = this.seenSeq < 0;
    this.state = message;
    if (message.you.noticeSeq === this.seenSeq) return;
    this.seenSeq = message.you.noticeSeq;
    if (first) return;
    const text = NOTICE_TEXT[SAFE_NOTICES[message.you.notice] ?? 'none'];
    if (!text) return;
    this.noticeEl.textContent = text;
    this.noticeEl.style.display = 'block';
    this.noticeUntil = performance.now() + 3000;
  }

  /** Each frame, with the local player's id and position, and whether they're on foot. */
  frame(self: number, x: number, z: number, onFoot: boolean, y = 0): void {
    const safes = this.state?.safes ?? [];
    const line = onFoot ? estatePrompt(x, z, this.touch, self, safes, y) : null;
    this.prompting = line;
    if (line !== this.shown) {
      this.shown = line ?? '';
      this.line.style.display = line ? 'block' : 'none';
      if (line) this.line.textContent = line;
    }
    const mine = safes.find((s) => s.cracker === self);
    this.dial.style.display = mine ? 'block' : 'none';
    if (mine) {
      this.fill.style.width = `${Math.round(mine.progress * 100)}%`;
      this.dial.classList.toggle('alarm', mine.alarm);
    }
    if (this.noticeUntil && performance.now() > this.noticeUntil) {
      this.noticeUntil = 0;
      this.noticeEl.style.display = 'none';
    }
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
