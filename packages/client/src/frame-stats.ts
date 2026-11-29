/**
 * Frame-interval statistics over a sliding window, for the `?stats` readout. The budget in
 * docs/PLAN.md is on frame time (p95 under 20 ms on Medium), so this reports the interval
 * between frames as the player sees it, vsync included.
 */
export class FrameStats {
  private samples: { at: number; ms: number }[] = [];

  constructor(private windowMs = 5000) {}

  push(now: number, ms: number): void {
    this.samples.push({ at: now, ms });
    const cutoff = now - this.windowMs;
    let drop = 0;
    while (drop < this.samples.length && this.samples[drop]!.at < cutoff) drop++;
    if (drop) this.samples.splice(0, drop);
  }

  summary(): { fps: number; p50: number; p95: number; worst: number; frames: number } {
    const n = this.samples.length;
    if (n === 0) return { fps: 0, p50: 0, p95: 0, worst: 0, frames: 0 };
    const sorted = this.samples.map((s) => s.ms).sort((a, b) => a - b);
    const at = (p: number): number => sorted[Math.min(n - 1, Math.floor(n * p))]!;
    const total = sorted.reduce((a, b) => a + b, 0);
    return { fps: (1000 * n) / total, p50: at(0.5), p95: at(0.95), worst: sorted[n - 1]!, frames: n };
  }
}

/** A small fixed readout in the corner. Returns its unmount. */
export function mountStatsOverlay(stats: FrameStats, extra: () => string): () => void {
  const el = document.createElement('pre');
  el.style.cssText = 'position:fixed;top:8px;left:8px;margin:0;padding:6px 8px;background:rgba(0,0,0,.6);color:#fff;font:12px/1.35 ui-monospace,monospace;border-radius:4px;pointer-events:none;z-index:10';
  document.body.append(el);
  const timer = setInterval(() => {
    const s = stats.summary();
    const p95 = s.p95.toFixed(1);
    el.textContent = `${s.fps.toFixed(0)} fps  p95 ${p95} ms  worst ${s.worst.toFixed(0)} ms\n${extra()}`;
    el.style.color = s.p95 > 20 ? '#ff8a80' : '#fff';
  }, 500);
  return () => {
    clearInterval(timer);
    el.remove();
  };
}
