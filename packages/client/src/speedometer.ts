/**
 * The speedometer shown bottom right while driving a car, a boat or another ground or sea vehicle (aircraft have their own
 * flight readout). A digital number over a thin 240° arc whose end marks the vehicle's top speed. The arc is drawn here in
 * a few lines of SVG: a gauge library would add a dependency and its own styling for less than this.
 *
 * The readout is the forward speed along the chassis (what a wheel- or log-driven speedometer reads), in mph or km/h.
 */

export type SpeedUnit = 'mph' | 'kmh';

/** Metres per second to each unit. */
export const UNIT_SCALE: Record<SpeedUnit, number> = { mph: 2.2369363, kmh: 3.6 };
export const UNIT_LABEL: Record<SpeedUnit, string> = { mph: 'MPH', kmh: 'KM/H' };

/** The arc's sweep (degrees), centred on straight up. */
export const ARC_DEGREES = 240;

/** The dial's tick step for a dial end: 20, or 40 past 240 (fast cars in km/h). */
export const tickStep = (max: number): number => (max > 240 ? 40 : 20);

/** The dial's end: the top speed with a little headroom, rounded up to a whole tick step (mph or km/h). Never under 40. */
export function dialMax(topSpeed: number, unit: SpeedUnit): number {
  const top = Math.max(0, topSpeed) * UNIT_SCALE[unit] * 1.05;
  const max = Math.max(40, Math.ceil(top / 20) * 20);
  return Math.ceil(max / tickStep(max)) * tickStep(max);
}

/** What the gauge shows for a speed (m/s, sign ignored): the whole number, and how far round the arc it is, 0..1. */
export function speedReadout(speed: number, topSpeed: number, unit: SpeedUnit): { value: number; share: number; max: number } {
  const shown = Math.abs(speed) * UNIT_SCALE[unit];
  // Under half a unit reads 0, so a parked car doesn't flicker 0 / 1 as its suspension settles.
  const value = shown < 0.5 ? 0 : Math.round(shown);
  const max = dialMax(topSpeed, unit);
  return { value, share: Math.min(1, value / max), max };
}

/** Tick values on the dial, from 0 to its end. */
export function dialTicks(max: number): number[] {
  const step = tickStep(max);
  const out: number[] = [];
  for (let v = 0; v <= max + 1e-6; v += step) out.push(v);
  return out;
}

const SIZE = 100;
const R = 42;
const C = SIZE / 2;

/** A point on the dial at a share 0..1 of the sweep, at radius r. */
function at(share: number, r: number): { x: number; y: number } {
  const a = ((-ARC_DEGREES / 2 + share * ARC_DEGREES) * Math.PI) / 180;
  return { x: C + Math.sin(a) * r, y: C - Math.cos(a) * r };
}

/** An SVG path for the arc from 0 to a share of the sweep. Empty for a zero share. */
export function arcPath(share: number, r = R): string {
  const s = Math.max(0, Math.min(1, share));
  if (s <= 0) return '';
  const a = at(0, r);
  const b = at(s, r);
  const large = s * ARC_DEGREES > 180 ? 1 : 0;
  return `M${a.x.toFixed(2)} ${a.y.toFixed(2)}A${r} ${r} 0 ${large} 1 ${b.x.toFixed(2)} ${b.y.toFixed(2)}`;
}

/**
 * Where the gauge sits on a phone: px from the bottom-left safe-area corner to its own bottom-left, and its size. Over
 * the vehicle's fuel line and health bar, right of the minimap: the right side is all buttons, the centre is the car.
 */
export const PHONE_GAUGE = { l: 128, b: 178, s: 72 };

const CSS = `
.spd{position:absolute;right:calc(env(safe-area-inset-right) + 20px);bottom:calc(env(safe-area-inset-bottom) + 18px);width:132px;height:132px;display:none;font-variant-numeric:tabular-nums}
.spd svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible;filter:drop-shadow(0 1px 1.5px rgba(0,0,0,.6))}
.spd .face{fill:rgba(8,12,16,.32)}
.spd .trk{fill:none;stroke:rgba(255,255,255,.18);stroke-width:2.6;stroke-linecap:round}
.spd .val{fill:none;stroke:#f2f0ea;stroke-width:2.6;stroke-linecap:round}
.spd .tk{stroke:rgba(255,255,255,.55);stroke-width:1.2}
.spd .red{stroke:#ff6a4a}
.spd b{position:absolute;left:0;right:0;top:36%;text-align:center;font-size:34px;line-height:1;font-weight:600;letter-spacing:.01em}
.spd span{position:absolute;left:0;right:0;top:66%;text-align:center;font-size:10px;letter-spacing:.16em;opacity:.75}
@media (pointer:coarse){.spd{right:auto;left:calc(env(safe-area-inset-left) + ${PHONE_GAUGE.l}px);bottom:calc(env(safe-area-inset-bottom) + ${PHONE_GAUGE.b}px);width:${PHONE_GAUGE.s}px;height:${PHONE_GAUGE.s}px}.spd b{font-size:22px}.spd span{font-size:8px}}`;

/** The gauge's DOM, owned by the Hud (removed with it). */
export class SpeedGauge {
  readonly root = document.createElement('div');
  readonly style = document.createElement('style');
  private readonly value: SVGPathElement;
  private readonly ticks: SVGGElement;
  private readonly number: HTMLElement;
  private readonly unitText: HTMLElement;
  private key = '';
  private dial = '';

  constructor() {
    this.style.textContent = CSS;
    this.root.className = 'spd';
    this.root.innerHTML =
      `<svg viewBox="0 0 ${SIZE} ${SIZE}" aria-hidden="true"><circle class="face" cx="${C}" cy="${C}" r="${R + 9}"/><g class="tks"></g><path class="trk" d="${arcPath(1)}"/><path class="val"/></svg><b>0</b><span>MPH</span>`;
    this.value = this.root.querySelector('.val')!;
    this.ticks = this.root.querySelector('.tks')!;
    this.number = this.root.querySelector('b')!;
    this.unitText = this.root.querySelector('span')!;
  }

  /** Shows the gauge for a speed (m/s) and the vehicle's top speed, or hides it with null. */
  update(v: { speed: number; top: number; unit: SpeedUnit } | null): void {
    if (!v) {
      if (this.key !== 'off') this.root.style.display = 'none';
      this.key = 'off';
      return;
    }
    const r = speedReadout(v.speed, v.top, v.unit);
    const key = `${r.value}:${r.max}:${v.unit}`;
    if (key === this.key) return;
    if (this.key === 'off' || !this.key) this.root.style.display = 'block';
    this.key = key;
    this.number.textContent = String(r.value);
    this.value.setAttribute('d', arcPath(r.share));
    const dial = `${r.max}:${v.unit}`;
    if (dial !== this.dial) {
      this.dial = dial;
      this.unitText.textContent = UNIT_LABEL[v.unit];
      // Ticks just outside the arc; the last tenth of the dial (past the top speed) in red.
      let marks = '';
      for (const t of dialTicks(r.max)) {
        const s = t / r.max;
        const a = at(s, R + 3);
        const b = at(s, R + 7);
        marks += `<line class="tk${s > 0.951 ? ' red' : ''}" x1="${a.x.toFixed(2)}" y1="${a.y.toFixed(2)}" x2="${b.x.toFixed(2)}" y2="${b.y.toFixed(2)}"/>`;
      }
      this.ticks.innerHTML = marks;
    }
  }
}
