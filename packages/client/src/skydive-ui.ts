import { SKYDIVE_COURSES, TICK_HZ, courseOf, type SkydiveStateMessage } from '@game/shared';

/** A run's time as m:ss.t. */
export function formatLap(ticks: number): string {
  const tenths = Math.floor((ticks / TICK_HZ) * 10);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`;
}

export interface SkydiveHud {
  /** Big line: what is happening. */
  title: string;
  /** Smaller lines under it: your times and the board. */
  lines: string[];
}

const MEDAL = ['no medal', 'Bronze', 'Silver', 'Gold'];
const FAIL = ['', 'You died', 'You landed before the last ring', 'You flew off the course', 'Out of time'];

/**
 * What the skydiving overlay says, or null when it has nothing to say (not on a course and not near a start).
 * `tick` is the server tick as the client estimates it, `nearCourse` the course whose first ring is close, and
 * `recent` whether the run ended in the last few seconds. Pure, so the wording is unit-tested. It never names a key:
 * the controls are the ones the air prompt already teaches.
 */
export function skydiveHud(state: SkydiveStateMessage | null, tick: number, playerId: number, nearCourse: number, recent = false): SkydiveHud | null {
  if (!state) return null;
  const { you } = state;
  const course = courseOf(you.course);
  const board = state.board.slice(0, 3).map((e, i) => `${i + 1}. ${e.player === playerId ? 'You' : `Player ${e.player}`}  ${formatLap(e.time)}`);
  if (you.phase === 'running' && course) {
    const gates = course.gates.length;
    const title = you.gate >= gates ? `${formatLap(Math.max(0, tick - you.startTick))}   land on the pad` : `${formatLap(Math.max(0, tick - you.startTick))}   ring ${you.gate + 1} of ${gates}`;
    return { title, lines: you.misses ? [`${you.misses} missed (+${you.misses * 2} s)`] : [] };
  }
  if (recent && you.phase === 'finished' && course) {
    const place = you.rank > 0 ? ` · #${you.rank} on ${course.name}` : '';
    return { title: `${course.name}: ${formatLap(you.lastTime)} · ${MEDAL[you.medal] ?? ''}`, lines: [`Best ${formatLap(you.best)}${place}`, ...(you.misses ? [`${you.misses} missed ring${you.misses > 1 ? 's' : ''}`] : []), ...board] };
  }
  if (recent && you.phase === 'failed') return { title: FAIL[you.fail] ?? 'Run over', lines: ['Fly through the first ring to try again'] };
  const near = SKYDIVE_COURSES.find((c) => c.id === nearCourse);
  if (near) {
    const mine = near.id === state.boardCourse;
    return { title: `${near.name}: ${near.note}`, lines: ['Fly through the first ring to start the clock, then land on the pad', ...(mine ? board : [])] };
  }
  return null;
}

/** How long a result or failure stays up. */
const SHOWN_MS = 10_000;
/** The invitation near a start shows this long per approach, then hides until you leave and come back. */
export const INVITE_MS = 6_000;

/** The course whose invitation is still up: it hides `INVITE_MS` after the player came near it, however long they stay. */
export function inviteCourse(nearCourse: number, sinceNear: number): number {
  return nearCourse !== 0 && sinceNear < INVITE_MS ? nearCourse : 0;
}

const CSS = `
.skydive-hud{position:fixed;top:calc(env(safe-area-inset-top) + 56px);left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;text-align:center;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.7);background:rgba(16,22,20,.6);border:1px solid rgba(255,208,77,.55);border-radius:10px;padding:6px 12px;display:none;max-width:calc(100vw - 24px)}
.skydive-hud b{display:block;font-size:17px;color:#ffe08a}
.skydive-hud span{display:block;opacity:.9;font-size:12px}
`;

/** The skydiving overlay: clock and ring count while flying, the result after, an invitation near a start. Plain DOM, no taps. */
export class SkydiveUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private state: SkydiveStateMessage | null = null;
  private shown = '';
  private endedAt = -Infinity;
  private nearId = 0;
  private nearAt = 0;

  constructor(private readonly playerId: () => number) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'skydive-hud';
    document.body.appendChild(this.root);
  }

  /** What the overlay says right now (empty when it is hidden), for tests. */
  get text(): string {
    return this.shown;
  }

  get latest(): SkydiveStateMessage | null {
    return this.state;
  }

  update(state: SkydiveStateMessage): void {
    const was = this.state?.you.phase;
    if ((state.you.phase === 'finished' || state.you.phase === 'failed') && was !== state.you.phase) this.endedAt = performance.now();
    this.state = state;
  }

  /** Each frame. Rewrites the text only when it changes. */
  frame(tick: number, nearCourse: number): void {
    const now = performance.now();
    if (nearCourse !== this.nearId) {
      this.nearId = nearCourse;
      this.nearAt = now;
    }
    const invite = inviteCourse(nearCourse, now - this.nearAt);
    const hud = skydiveHud(this.state, tick, this.playerId(), invite, now - this.endedAt < SHOWN_MS);
    const text = hud ? `${hud.title}\n${hud.lines.join('\n')}` : '';
    if (text === this.shown) return;
    this.shown = text;
    this.root.style.display = hud ? 'block' : 'none';
    this.root.replaceChildren();
    if (!hud) return;
    const title = document.createElement('b');
    title.textContent = hud.title;
    this.root.append(title);
    for (const line of hud.lines) {
      const el = document.createElement('span');
      el.textContent = line;
      this.root.append(el);
    }
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
