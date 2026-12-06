import { formatRaceTime, gatesToTake, RACE_ROUTES, RacePhase, RaceActionCode, TICK_HZ, type RaceStateMessage } from '@game/shared';
import { keyTag } from './input-hints';

export interface RaceHud {
  /** Big line: what is happening. */
  title: string;
  /** Smaller lines under it. */
  lines: string[];
  /** Whether Reset makes sense (not for aircraft, which can't be put back on a gate). */
  canReset: boolean;
}

const seconds = (ticks: number): number => Math.max(0, Math.ceil(ticks / TICK_HZ));
const ordinal = (n: number): string => `${n}${['th', 'st', 'nd', 'rd'][n % 100 > 10 && n % 100 < 14 ? 0 : n % 10 < 4 ? n % 10 : 0]}`;

/**
 * What the race overlay says, or null when the player is not in a race. `tick` is the server tick as the client
 * estimates it. Pure, so the wording is unit-tested.
 */
export function raceHud(state: RaceStateMessage | null, tick: number, playerId: number): RaceHud | null {
  if (!state || state.phase === RacePhase.Idle) return null;
  const route = RACE_ROUTES[state.route];
  if (!route) return null;
  const canReset = route.class !== 'air';
  const total = gatesToTake(route);
  const racers = `${state.racers} ${state.racers === 1 ? 'racer' : 'racers'}`;
  switch (state.phase) {
    case RacePhase.Lobby:
      return { title: `${route.name}: starts in ${seconds(state.wait)}`, lines: [state.racers > 1 ? racers : 'Waiting for others (a lone run is a time trial)'], canReset: false };
    case RacePhase.Countdown:
      return { title: String(Math.max(1, seconds(state.wait))), lines: [route.name], canReset: false };
    case RacePhase.Running: {
      const clock = formatRaceTime(Math.max(0, tick - state.goTick) + state.penalty);
      const where = state.racers > 1 ? `${ordinal(state.place)} of ${state.racers} · ` : '';
      const laps = route.laps > 1 ? `lap ${state.lap}/${route.laps} · ` : '';
      return { title: `${clock}   ${where}${laps}gate ${Math.min(state.gate + 1, total)}/${total}`, lines: state.penalty ? [`+${seconds(state.penalty)} s in penalties`] : [], canReset };
    }
    default: {
      const board = state.results.slice(0, 4).map((r, i) => `${i + 1}. ${r.player === playerId ? 'You' : `Player ${r.player}`}  ${r.time ? formatRaceTime(r.time) : 'DNF'}`);
      const mine = state.finish ? `${formatRaceTime(state.finish)}${state.racers > 1 ? ` · ${ordinal(state.place)}` : ''}` : 'Did not finish';
      return { title: `${route.name}: ${mine}`, lines: [...(state.cash ? [`Paid $${state.cash.toLocaleString('en-US')}`] : []), ...(state.best ? [`Best ${formatRaceTime(state.best)}`] : []), ...board], canReset: false };
    }
  }
}

const CSS = `
.race-hud{position:fixed;top:calc(env(safe-area-inset-top) + 56px);left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;text-align:center;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.7);background:rgba(16,22,30,.68);border:1px solid rgba(255,214,90,.6);border-radius:10px;padding:6px 12px;display:none;max-width:calc(100vw - 24px)}
.race-hud b{display:block;font-size:17px;color:#ffe08a}
.race-hud span{display:block;opacity:.9;font-size:12px}
.race-hud.touch{display:none;align-items:center;text-align:left;top:calc(env(safe-area-inset-top) + 6px);left:calc(50% + 66px);padding:2px 3px 2px 8px;gap:6px;min-width:max-content}
.race-hud.touch b{font-size:12px;white-space:nowrap}
.race-hud.touch span{font-size:11px}
.race-hud.touch .race-btns{gap:4px}
.race-hud.touch .race-btns button{min-height:36px;padding:3px 7px;font-size:11px}
.race-hud i{display:block;font-style:normal;font-size:11px;opacity:.7;margin-top:2px}
.race-btns{display:none;gap:6px;pointer-events:auto}
.race-btns button{font:600 12px system-ui,sans-serif;color:#1c1608;background:#ffe08a;border:0;border-radius:7px;padding:6px 10px;min-height:40px;touch-action:manipulation;cursor:pointer;opacity:.92}
`;

/**
 * The keyboard line under the race panel ("Reset (T) · Quit (Backspace)"), or null on touch, where RESET and QUIT are
 * buttons inside the panel. Desktop gets no buttons: with the pointer locked they can't be clicked, and big buttons in
 * the middle of the view hid the next gate (#960). Pure, for tests.
 */
export function raceKeysLine(hud: RaceHud | null, phase: number | undefined, touch: boolean): string | null {
  if (touch || !hud || phase === RacePhase.Done) return null;
  const reset = hud.canReset && phase === RacePhase.Running;
  return `${reset ? `Reset${keyTag('T', false)} · ` : ''}Quit${keyTag('Backspace', false)}`;
}

/**
 * The race overlay: lobby and countdown, the clock, place and gate while racing, the results, and how to reset or quit.
 * One compact panel at the top centre, clear of the road ahead: a key line on desktop, small RESET / QUIT buttons
 * beside the text on touch. Plain DOM.
 */
export class RaceUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly text = document.createElement('div');
  private readonly buttons = document.createElement('div');
  private readonly reset = document.createElement('button');
  private readonly quit = document.createElement('button');
  private state: RaceStateMessage | null = null;
  private shown = '';
  private hud: RaceHud | null = null;

  constructor(
    private readonly playerId: () => number,
    private readonly send: (action: number) => void,
    private readonly touch = false,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = touch ? 'race-hud touch' : 'race-hud';
    this.buttons.className = 'race-btns';
    this.reset.textContent = 'RESET';
    this.quit.textContent = 'QUIT';
    this.reset.addEventListener('click', () => this.act(RaceActionCode.Reset));
    this.quit.addEventListener('click', () => this.act(RaceActionCode.Quit));
    this.buttons.append(this.reset, this.quit);
    this.root.append(this.text);
    if (touch) this.root.append(this.buttons);
    document.body.append(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  get latest(): RaceStateMessage | null {
    return this.state;
  }

  /** The overlay's current wording, for tests and the debug hook. */
  get showing(): RaceHud | null {
    return this.hud;
  }

  update(state: RaceStateMessage): void {
    this.state = state;
  }

  /** Each frame. Rewrites the DOM only when the wording changes. */
  frame(tick: number): void {
    this.hud = raceHud(this.state, tick, this.playerId());
    const hud = this.hud;
    const text = hud ? `${hud.title}\n${hud.lines.join('\n')}\n${hud.canReset}` : '';
    if (text === this.shown) return;
    this.shown = text;
    this.root.style.display = hud ? (this.touch ? 'flex' : 'block') : 'none';
    this.text.replaceChildren();
    const racing = !!hud && this.state?.phase !== RacePhase.Done;
    this.buttons.style.display = racing ? 'flex' : 'none';
    this.reset.style.display = hud?.canReset && this.state?.phase === RacePhase.Running ? '' : 'none';
    if (!hud) return;
    const title = document.createElement('b');
    title.textContent = hud.title;
    this.text.append(title);
    for (const line of hud.lines) {
      const el = document.createElement('span');
      el.textContent = line;
      this.text.append(el);
    }
    const keys = raceKeysLine(hud, this.state?.phase, this.touch);
    if (keys) {
      const el = document.createElement('i');
      el.textContent = keys;
      this.text.append(el);
    }
  }

  private act(action: number): void {
    if (this.hud) this.send(action);
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const t = e.target as HTMLElement | null;
    if (e.repeat || (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable))) return;
    if (e.code === 'KeyT' && this.reset.style.display !== 'none') this.act(RaceActionCode.Reset);
    else if (e.code === 'Backspace' && this.buttons.style.display !== 'none') this.act(RaceActionCode.Quit);
  };

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
    this.style.remove();
  }
}
