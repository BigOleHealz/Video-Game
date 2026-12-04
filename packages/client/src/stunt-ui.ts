import { STUNT_ALL_BONUS, STUNT_RAMPS, StuntResult, type StuntEventMessage } from '@game/shared';

export interface StuntBanner {
  tone: 'good' | 'bad';
  title: string;
  lines: string[];
}

const dollars = (n: number): string => `$${n.toLocaleString('en-US')}`;

/** What the banner says about a finished jump (pure, so the wording is tested). */
export function stuntBanner(m: StuntEventMessage): StuntBanner {
  const ramp = STUNT_RAMPS[m.ramp];
  const name = ramp?.name ?? 'Stunt ramp';
  if (m.result === StuntResult.Clean) {
    const lines = [`${name}: ${m.distance.toFixed(1)} m, ${m.air.toFixed(1)} s in the air`];
    if (m.bullseye) lines.push('Bullseye: +25%');
    if (!m.first) lines.push('Done this one before: a quarter pay');
    const all = m.first && m.tally === m.total && m.cash >= STUNT_ALL_BONUS;
    if (all) lines.push(`Every stunt done: ${dollars(STUNT_ALL_BONUS)} bonus`);
    lines.push(`Stunts ${m.tally} of ${m.total}`);
    return { tone: 'good', title: `STUNT JUMP +${dollars(m.cash)}`, lines };
  }
  if (m.result === StuntResult.Short) return { tone: 'bad', title: 'TOO SHORT', lines: [`${name}: ${m.distance.toFixed(1)} m, it needs ${ramp?.minDistance ?? 0} m. Go faster.`] };
  return { tone: 'bad', title: 'STUNT FAILED', lines: [`${name}: land it on the wheels, in one piece`] };
}

const CSS = `
.st{position:fixed;top:calc(env(safe-area-inset-top) + 16%);left:50%;transform:translateX(-50%);z-index:21;pointer-events:none;text-align:center;font:700 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 3px rgba(0,0,0,.8);background:rgba(16,22,20,.62);border:1px solid rgba(232,196,106,.55);border-radius:12px;padding:8px 16px;display:none;max-width:calc(100vw - 24px)}
.st.bad{border-color:rgba(214,92,76,.7)}
.st b{display:block;font-size:22px;letter-spacing:.06em;color:#ffe08a}
.st.bad b{color:#ff9a8a}
.st span{display:block;opacity:.92;font-size:12px;font-weight:600}
`;
const SHOWN_MS = 4200;

/** The jump banner: shown for a few seconds after each jump ends. Plain DOM, no taps. */
export class StuntUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor() {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'st';
    document.body.appendChild(this.root);
  }

  show(m: StuntEventMessage): StuntBanner {
    const banner = stuntBanner(m);
    this.root.className = banner.tone === 'bad' ? 'st bad' : 'st';
    this.root.replaceChildren();
    const title = document.createElement('b');
    title.textContent = banner.title;
    this.root.append(title);
    for (const line of banner.lines) {
      const el = document.createElement('span');
      el.textContent = line;
      this.root.append(el);
    }
    this.root.style.display = 'block';
    clearTimeout(this.timer);
    this.timer = setTimeout(() => (this.root.style.display = 'none'), SHOWN_MS);
    return banner;
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.root.remove();
    this.style.remove();
  }
}
