/**
 * The loading screen between pressing Play and the first frame you can play: what is happening now, how far along it
 * is, the megabytes downloaded so far and the seconds gone. Each step also leaves a `load:<step>` performance mark, so
 * perf scripts (and `?stats`) can time every phase from the click.
 */

/** The steps in the order they happen, with a rough share of a typical load (for the bar). */
export const LOAD_STEPS = {
  renderer: { label: 'Starting the graphics', weight: 4 },
  download: { label: 'Downloading the city', weight: 40 },
  build: { label: 'Building the city', weight: 12 },
  characters: { label: 'Loading characters', weight: 10 },
  join: { label: 'Joining the room', weight: 10 },
  shaders: { label: 'Preparing shaders', weight: 24 },
} as const;
export type LoadStep = keyof typeof LOAD_STEPS;

/** How full the bar is (0..1) `part` of the way through `step`: the steps before it, by weight, and that share of it. */
export function loadShare(step: LoadStep, part: number): number {
  const order = Object.keys(LOAD_STEPS) as LoadStep[];
  const total = order.reduce((s, k) => s + LOAD_STEPS[k].weight, 0);
  let before = 0;
  for (const k of order) {
    if (k === step) break;
    before += LOAD_STEPS[k].weight;
  }
  return (before + LOAD_STEPS[step].weight * Math.min(1, Math.max(0, part))) / total;
}

/** Clicks go through to the game underneath, so a click while loading still takes the mouse for it. */
const CSS = `
.load{position:fixed;inset:0;z-index:30;pointer-events:none;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;background:#0b0d10;color:#f2f4f0;font:500 15px/1.4 system-ui,-apple-system,sans-serif;transition:opacity .4s}
.load.done{opacity:0}
.load-title{font-size:13px;letter-spacing:.18em;text-transform:uppercase;opacity:.6}
.load-step{font-size:18px;font-weight:600;min-height:25px;text-align:center;padding:0 16px}
.load-bar{width:min(320px,80vw);height:6px;border-radius:3px;background:rgba(255,255,255,.12);overflow:hidden}
.load-fill{height:100%;width:0;background:#ffd27a;border-radius:3px;transition:width .3s}
.load-meta{font-size:13px;opacity:.6;font-variant-numeric:tabular-nums}
`;

export class LoadScreen {
  private readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly stepEl = document.createElement('div');
  private readonly fill = document.createElement('div');
  private readonly meta = document.createElement('div');
  private readonly start = performance.now();
  private current: LoadStep | null = null;
  /** Share of the current step done (0..1), where a step can tell. */
  private part = 0;
  private bytes = 0;
  private observer: PerformanceObserver | null = null;
  private timer = 0;
  private closed = false;
  private noteText: string | null = null;

  constructor() {
    this.style.textContent = CSS;
    this.root.className = 'load';
    const title = document.createElement('div');
    title.className = 'load-title';
    title.textContent = 'Loading';
    const bar = document.createElement('div');
    bar.className = 'load-bar';
    this.fill.className = 'load-fill';
    bar.append(this.fill);
    this.stepEl.className = 'load-step';
    this.meta.className = 'load-meta';
    this.root.append(title, this.stepEl, bar, this.meta);
    document.head.append(this.style);
    document.body.append(this.root);
    performance.mark('load:start');
    // Bytes over the wire, as each download finishes (fetches and the asset loaders alike).
    if (typeof PerformanceObserver !== 'undefined') {
      try {
        this.observer = new PerformanceObserver((list) => {
          for (const e of list.getEntries() as PerformanceResourceTiming[]) this.bytes += e.transferSize || e.encodedBodySize || 0;
        });
        this.observer.observe({ type: 'resource', buffered: false });
      } catch {
        this.observer = null;
      }
    }
    this.timer = window.setInterval(() => this.draw(), 250);
    this.draw();
  }

  /** The game is playable and the screen is going or gone. */
  get finished(): boolean {
    return this.closed;
  }

  /** Starts a step (marking the end of the one before). */
  step(step: LoadStep): void {
    if (this.closed || step === this.current) return;
    this.current = step;
    this.part = 0;
    this.noteText = null;
    performance.mark(`load:${step}`);
    this.draw();
  }

  /** How far through the current step we are, 0..1, where it can tell (downloads, shader batches). */
  progress(part: number): void {
    this.part = Math.min(1, Math.max(0, part));
    this.draw();
  }

  /** The text under the step, e.g. why we are still waiting. */
  note(text: string): void {
    this.noteText = text;
    this.draw();
  }

  /** Playable: fades out and frees itself. */
  done(): void {
    if (this.closed) return;
    this.closed = true;
    performance.mark('load:done');
    this.fill.style.width = '100%';
    this.root.classList.add('done');
    window.setTimeout(() => this.dispose(), 450);
  }

  dispose(): void {
    this.closed = true;
    clearInterval(this.timer);
    this.observer?.disconnect();
    this.root.remove();
    this.style.remove();
  }

  private draw(): void {
    if (this.closed) return;
    const share = this.current ? loadShare(this.current, this.part) : 0;
    this.fill.style.width = `${Math.round(share * 100)}%`;
    if (this.current) this.stepEl.textContent = this.noteText ?? `${LOAD_STEPS[this.current].label}…`;
    const seconds = Math.floor((performance.now() - this.start) / 1000);
    this.meta.textContent = `${(this.bytes / 1e6).toFixed(1)} MB · ${seconds} s`;
  }
}
