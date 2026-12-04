import { bountyKind, canSpearfish, FISH, SCHOOLS, type Catch, type PlayerState, type SpearStateMessage } from '@game/shared';

const CSS = `
.sf{position:fixed;inset:0;z-index:29;pointer-events:none;font:600 13px system-ui,sans-serif;color:#eaf6f8;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.sf-line{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);background:rgba(6,22,30,.72);border:1px solid rgba(120,210,230,.5);border-radius:999px;padding:8px 16px;white-space:nowrap;display:none;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis}
.sf-catch{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 56px);transform:translateX(-50%);background:rgba(6,22,30,.78);border-radius:10px;padding:6px 12px;display:none;text-align:center;white-space:nowrap}
.sf-catch b{color:#ffd76a}
`;

/** Diving this close to a school shows the speargun's line. */
const HINT_RANGE = 40;

/** The banner for a fish landed: species, length, points and cash, and what made it special. Pure, so it is unit-tested. */
export function catchLine(c: Catch): string {
  const tags = [c.trophy ? 'trophy' : '', c.bounty ? 'bounty ×2' : '', c.streak > 1 ? `streak ${c.streak}` : '', c.best ? 'new best' : ''].filter(Boolean);
  return `${FISH[c.kind]!.name}, ${c.lengthCm} cm · +${c.points} pts · worth $${c.cash.toLocaleString('en-US')}${tags.length ? ` · ${tags.join(' · ')}` : ''}`;
}

/** The speargun's line while a diver is near the reef: how to fire, the bounty, and their tally. Null when not diving there. */
export function spearPrompt(p: PlayerState | null, touch: boolean, tick: number, state: SpearStateMessage | null): string | null {
  if (!p || !canSpearfish(p)) return null;
  if (!SCHOOLS.some((s) => Math.hypot(s.x - p.x, s.z - p.z) < HINT_RANGE)) return null;
  const fire = touch ? 'Tap FIRE' : 'Click';
  const you = state?.you;
  const tally = you && you.catches ? ` · ${you.catches} fish, ${you.points} pts` : '';
  return `Speargun: ${fire} to shoot · bounty ${FISH[bountyKind(tick)]!.name}${tally}`;
}

/** The spearfishing overlay: the speargun's line and a banner for each catch. Plain DOM; it catches no taps. */
export class SpearUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly line = document.createElement('div');
  private readonly banner = document.createElement('div');
  private state: SpearStateMessage | null = null;
  private seenSeq = -1;
  private bannerUntil = 0;
  private shown = '';
  /** The line now showing and the last catch banner, for tests and the debug hook. */
  prompting: string | null = null;
  lastCatch: string | null = null;

  constructor(private readonly touch: boolean) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'sf';
    this.line.className = 'sf-line';
    this.banner.className = 'sf-catch';
    this.root.append(this.line, this.banner);
    document.body.appendChild(this.root);
  }

  get latest(): SpearStateMessage | null {
    return this.state;
  }

  update(message: SpearStateMessage): void {
    const first = this.seenSeq < 0;
    this.state = message;
    if (message.you.seq === this.seenSeq) return;
    this.seenSeq = message.you.seq;
    if (first || !message.you.last) return;
    this.lastCatch = catchLine(message.you.last);
    this.banner.replaceChildren();
    const head = document.createElement('b');
    head.textContent = message.you.last.trophy ? 'Trophy catch!' : 'Speared!';
    this.banner.append(head, document.createElement('br'), this.lastCatch);
    this.banner.style.display = 'block';
    this.bannerUntil = performance.now() + 3500;
  }

  /** A shark charging at you took the spear in time and flinched. */
  parried(): void {
    this.lastCatch = 'Parried!';
    this.banner.replaceChildren();
    const head = document.createElement('b');
    head.textContent = 'Parried!';
    this.banner.append(head, document.createElement('br'), 'The shark flinched and broke off its charge');
    this.banner.style.display = 'block';
    this.bannerUntil = performance.now() + 2200;
  }

  /** Each frame, with the local player's predicted state and the tick being drawn. */
  frame(p: PlayerState | null, tick: number): void {
    const line = spearPrompt(p, this.touch, tick, this.state);
    this.prompting = line;
    if (line !== this.shown) {
      this.shown = line ?? '';
      this.line.style.display = line ? 'block' : 'none';
      if (line) this.line.textContent = line;
    }
    if (this.bannerUntil && performance.now() > this.bannerUntil) {
      this.bannerUntil = 0;
      this.banner.style.display = 'none';
    }
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
