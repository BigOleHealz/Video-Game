/**
 * The car radio: the artist-supplied songs on shuffle, streamed through one media element (never
 * decoded whole, which would cost tens of MB per song). It plays while the local player drives.
 */

/** A 1-sample silent WAV. Playing it inside a tap marks the element as allowed to play later on iOS. */
const SILENT_WAV = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQIAAACA';

export function shuffleOrder(count: number, seed: number, avoidFirst = -1): number[] {
  const order = Array.from({ length: count }, (_, i) => i);
  let s = seed >>> 0 || 1;
  for (let i = count - 1; i > 0; i--) {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    const j = s % (i + 1);
    [order[i], order[j]] = [order[j]!, order[i]!];
  }
  if (count > 1 && order[0] === avoidFirst) [order[0], order[1]] = [order[1]!, order[0]!];
  return order;
}

export class Radio {
  private el: HTMLAudioElement | null = null;
  private gain: GainNode | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private order: number[] = [];
  private cursor = 0;
  private wanted = false;
  private failures = 0;
  private current = -1;
  private disposed = false;
  private seed = 1;
  title = '';

  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
    private tracks: { id: string; url: string }[],
    private level = 0.55,
  ) {}

  private ensure(): HTMLAudioElement {
    if (this.el) return this.el;
    const el = new Audio();
    el.preload = 'none';
    el.crossOrigin = 'anonymous';
    el.addEventListener('ended', () => this.next());
    el.addEventListener('error', () => {
      // A bad file: try the next song, but give up after a few in a row.
      if (!el.src || el.src.startsWith('data:')) return;
      if (++this.failures < 3) this.next();
    });
    this.el = el;
    this.gain = this.ctx.createGain();
    this.gain.gain.value = 0;
    this.source = this.ctx.createMediaElementSource(el);
    this.source.connect(this.gain).connect(this.out);
    return el;
  }

  /** Call inside a user gesture: lets the element start later without one (iOS). */
  prime(): void {
    if (this.disposed || this.tracks.length === 0) return;
    const el = this.ensure();
    if (el.src) return;
    el.src = SILENT_WAV;
    void el.play().then(() => el.pause()).catch(() => undefined);
  }

  setOn(on: boolean): void {
    if (this.disposed || this.tracks.length === 0 || on === this.wanted) return;
    this.wanted = on;
    const el = this.ensure();
    const gain = this.gain!;
    const now = this.ctx.currentTime;
    gain.gain.cancelScheduledValues(now);
    if (on) {
      if (this.current < 0 || el.src.startsWith('data:')) this.next();
      else void el.play().catch(() => undefined);
      gain.gain.setTargetAtTime(this.level, now, 0.4);
    } else {
      gain.gain.setTargetAtTime(0, now, 0.15);
      setTimeout(() => {
        if (!this.wanted && !this.disposed) el.pause();
      }, 700);
    }
  }

  private next(): void {
    if (this.disposed || !this.wanted) return;
    if (this.cursor >= this.order.length) {
      this.order = shuffleOrder(this.tracks.length, (this.seed = this.seed * 7919 + this.ctx.currentTime * 1000 + 17), this.current);
      this.cursor = 0;
    }
    this.current = this.order[this.cursor++]!;
    const track = this.tracks[this.current]!;
    this.title = track.id;
    const el = this.ensure();
    el.src = track.url;
    void el.play().then(() => (this.failures = 0)).catch(() => undefined);
  }

  get playing(): boolean {
    return !!this.el && !this.el.paused && !this.el.src.startsWith('data:');
  }

  dispose(): void {
    this.disposed = true;
    this.wanted = false;
    if (this.el) {
      this.el.pause();
      this.el.removeAttribute('src');
      this.el.load();
    }
    this.source?.disconnect();
    this.gain?.disconnect();
    this.el = null;
    this.source = null;
    this.gain = null;
  }
}
