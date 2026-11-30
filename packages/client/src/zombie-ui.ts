import { TICK_HZ, type ZombieStateMessage } from '@game/shared';

export interface ZombieHud {
  title: string;
  lines: string[];
}

const seconds = (ticks: number): number => Math.max(0, Math.ceil(ticks / TICK_HZ));

/**
 * What the Zombie Survival overlay says, or null with nothing to say (no game state: not a Zombie Survival room).
 * Everyone in the room plays; a player who went down sits out until the next game. `tick` is the server tick as the
 * client estimates it. Pure, so the wording is unit-tested.
 */
export function zombieHud(state: ZombieStateMessage | null, tick: number): ZombieHud | null {
  if (!state) return null;
  const board = state.board.slice(0, 3).map((r, i) => `${i + 1}. wave ${r.wave}, ${r.kills} kills${r.players > 1 ? `, ${r.players} players` : ''}`);
  const best = board.length ? ['Best games', ...board] : [];
  if (state.phase === 'idle') return { title: 'Zombie Survival', lines: ['The next game is starting', ...best] };
  if (state.phase === 'over') return { title: `Game over: wave ${state.wave}, ${state.kills} kills`, lines: best };
  if (!state.joined) return { title: `Wave ${state.wave}: ${state.left} left`, lines: ['You’re down. You’re back in the next game.'] };
  switch (state.phase) {
    case 'countdown':
      return { title: `Zombies in ${seconds(state.nextAt - tick)}`, lines: ['Stay together. Wave 1 is coming.'] };
    case 'wave':
      return { title: `Wave ${state.wave}: ${state.left} left`, lines: [`${state.kills} kills`] };
    case 'breather':
      return { title: `Wave ${state.wave} cleared`, lines: [`Next wave in ${seconds(state.nextAt - tick)}`, `${state.kills} kills`] };
    default:
      return null;
  }
}

const CSS = `
.zb{position:fixed;top:calc(env(safe-area-inset-top) + 56px);left:50%;transform:translateX(-50%);z-index:20;pointer-events:none;text-align:center;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.7);background:rgba(20,28,16,.65);border:1px solid rgba(140,200,90,.55);border-radius:10px;padding:6px 12px;display:none;max-width:calc(100vw - 24px)}
.zb b{display:block;font-size:17px;color:#b8e986}
.zb span{display:block;opacity:.9;font-size:12px}
`;

/** The Zombie Survival overlay: wave, zombies left and kills, and the best games between games. Plain DOM, no taps. */
export class ZombieUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private state: ZombieStateMessage | null = null;
  private shown = '';

  constructor() {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'zb';
    document.body.appendChild(this.root);
  }

  get latest(): ZombieStateMessage | null {
    return this.state;
  }

  update(state: ZombieStateMessage | null): void {
    this.state = state;
  }

  /** Each frame. Rewrites the text only when it changes. */
  frame(tick: number): void {
    const hud = zombieHud(this.state, tick);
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
