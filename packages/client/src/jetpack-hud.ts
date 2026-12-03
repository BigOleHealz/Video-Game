import { isJetting, jetFuelShare, type PlayerState } from '@game/shared';

/** Under this share of a tank the gauge turns to the warning colour. */
export const JET_LOW = 0.2;

export interface JetGauge {
  /** Fuel left, 0..1. */
  share: number;
  low: boolean;
  /** A short line beside the bar: the pumps filling it, or the tank run dry. */
  note: string;
}

/**
 * The jetpack's fuel gauge for the local player: shown while wearing the pack in flight, and on the ground until it's
 * full again (refilling, faster at a fuel station's pumps); hidden on a full pack on the ground and in a vehicle.
 * Pure, for tests.
 */
export function jetGauge(p: (Pick<PlayerState, 'jetpack' | 'jetFuel' | 'mode' | 'side'> & { vehicle?: number }) | null | undefined, atPump: boolean): JetGauge | null {
  if (!p?.jetpack || p.vehicle) return null;
  const share = jetFuelShare(p);
  const flying = isJetting(p);
  if (!flying && share >= 1) return null;
  const note = share <= 0 ? 'EMPTY' : !flying && atPump ? 'REFUELLING' : '';
  return { share, low: share < JET_LOW, note };
}

const CSS = `
.jh{position:fixed;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 116px);z-index:5;pointer-events:none;display:none;align-items:center;gap:8px;font:600 11px system-ui,sans-serif;letter-spacing:.08em;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.7)}
.jh-bar{width:140px;height:6px;border-radius:3px;background:rgba(0,0,0,.45);overflow:hidden}
.jh-bar b{display:block;height:100%;background:#f0c26a}
.jh.low{color:#ff8a2a}.jh.low .jh-bar b{background:#ff8a2a;animation:jh-blink .5s steps(2) infinite}
@keyframes jh-blink{50%{opacity:.35}}
@media (pointer:coarse){.jh{bottom:calc(env(safe-area-inset-bottom) + 172px)}}
`;

/** The fuel gauge on screen: JET, a bar and a note, bottom left above the weapon slots. Plain DOM; one dispose(). */
export class JetpackHud {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly bar = document.createElement('b');
  private readonly note = document.createElement('span');
  private shown = '';

  constructor() {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'jh';
    const label = document.createElement('span');
    label.textContent = 'JET';
    const track = document.createElement('div');
    track.className = 'jh-bar';
    track.append(this.bar);
    this.root.append(label, track, this.note);
    document.body.appendChild(this.root);
  }

  /** The gauge showing, for the debug hook. */
  current: JetGauge | null = null;

  update(g: JetGauge | null): void {
    this.current = g;
    // Redrawn only when what it shows changes (to the half percent).
    const key = g ? `${Math.round(g.share * 200)}|${g.low}|${g.note}` : '';
    if (key === this.shown) return;
    this.shown = key;
    this.root.style.display = g ? 'flex' : 'none';
    if (!g) return;
    this.bar.style.width = `${(g.share * 100).toFixed(1)}%`;
    this.root.classList.toggle('low', g.low);
    this.note.textContent = g.note;
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
