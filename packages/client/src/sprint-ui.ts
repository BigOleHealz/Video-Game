import { SPRINT_GATES, SPRINT_GATE_RADIUS, TICK_HZ, type SprintStateMessage } from '@game/shared';

/** Ticks as m:ss.t, the way a lap time reads. */
export function formatLap(ticks: number): string {
  const tenths = Math.floor((ticks / TICK_HZ) * 10);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`;
}

export interface SprintHud {
  /** Big line: what is happening. */
  title: string;
  /** Smaller lines under it: your times and the board. */
  lines: string[];
}

/**
 * What the Marina Sprint overlay says, or null when it has nothing to say (not racing and not driving near the start).
 * `tick` is the server tick as the client estimates it, `nearStart` whether the player is close to the first gate,
 * and `recentFinish` whether they crossed the line in the last few seconds.
 * Pure, so the wording is unit-tested.
 */
export function sprintHud(state: SprintStateMessage | null, tick: number, playerId: number, nearStart: boolean, inCar: boolean, recentFinish = false): SprintHud | null {
  if (!state) return null;
  const { you } = state;
  const board = state.board.slice(0, 3).map((e, i) => `${i + 1}. ${e.player === playerId ? 'You' : `Player ${e.player}`}  ${formatLap(e.time)}`);
  if (you.phase === 'running') {
    const gates = SPRINT_GATES.length;
    return { title: `${formatLap(Math.max(0, tick - you.startTick))}   gate ${Math.min(you.gate, gates - 1)} of ${gates - 1}`, lines: you.best ? [`Best ${formatLap(you.best)}`, ...board] : board };
  }
  // On foot the course is just a street corner: the board and the invitation wait until you drive up.
  const atStart = nearStart && inCar;
  if (you.lastTime > 0 && ((you.phase === 'finished' && recentFinish) || atStart)) {
    const place = you.rank > 0 ? ` · #${you.rank} in the room` : '';
    return { title: `Finished ${formatLap(you.lastTime)}`, lines: [`Best ${formatLap(you.best)}${place}`, ...board] };
  }
  if (atStart) {
    return { title: 'Marina Sprint: drive through the gate to start', lines: you.best ? [`Best ${formatLap(you.best)}`, ...board] : board };
  }
  return null;
}

/** True when (x, z) is within a short drive of the start gate. */
export const nearSprintStart = (x: number, z: number): boolean => Math.hypot(x - SPRINT_GATES[0]!.x, z - SPRINT_GATES[0]!.z) <= SPRINT_GATE_RADIUS * 3;

/** How long the result stays up after crossing the line when you drive away. */
const FINISH_SHOWN_MS = 10_000;

const CSS = `
.sp{position:fixed;top:calc(env(safe-area-inset-top) + 56px);left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;text-align:center;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.7);background:rgba(16,22,20,.6);border:1px solid rgba(232,196,106,.5);border-radius:10px;padding:6px 12px;display:none;max-width:calc(100vw - 24px)}
.sp b{display:block;font-size:17px;color:#ffe08a}
.sp span{display:block;opacity:.9;font-size:12px}
`;

/** The Marina Sprint overlay: lap clock and gate while racing, the board near the start. Plain DOM, no taps. */
export class SprintUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private state: SprintStateMessage | null = null;
  private shown = '';
  private finishedAt = -Infinity;

  constructor(private readonly playerId: () => number) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'sp';
    document.body.appendChild(this.root);
  }

  get latest(): SprintStateMessage | null {
    return this.state;
  }

  update(state: SprintStateMessage): void {
    if (state.you.phase === 'finished' && this.state?.you.phase !== 'finished') this.finishedAt = performance.now();
    this.state = state;
  }

  /** Each frame. Rewrites the text only when it changes. */
  frame(tick: number, x: number, z: number, inCar: boolean): void {
    const hud = sprintHud(this.state, tick, this.playerId(), nearSprintStart(x, z), inCar, performance.now() - this.finishedAt < FINISH_SHOWN_MS);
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
