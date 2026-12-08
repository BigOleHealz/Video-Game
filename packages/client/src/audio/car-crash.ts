/** What a car's collision sounds like, from how hard it hit and how heavy it is. Pure, tested in car-crash.test.ts. */

export interface CrashLayer {
  sound: 'crash' | 'crash-heavy' | 'car-scrape' | 'car-glass' | 'bullet-metal';
  level: number;
  rate: number;
  /** Seconds after the hit. */
  after: number;
}

const clamp = (x: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, x));

/**
 * The layers of one hit. `before` and `after` are the car's speed (m/s) across the frames the damage landed in, `mass`
 * its mass (kg) and `damage` the health it lost. A car that loses most of its speed hit something head on: a crunch
 * whose weight follows the speed lost, a heavier crash over it from about 30 km/h, glass going in from about 45 km/h.
 * A car that keeps its speed while it takes damage at a pace scraped along something (a side-swipe, a wall). Damage at
 * a standstill or without slowing is gunfire's ping. Heavier vehicles sound lower; a harder hit lower still.
 */
export function crashLayers(before: number, after: number, mass: number, damage: number): CrashLayer[] {
  const v0 = Math.abs(before);
  const lost = Math.max(0, v0 - Math.abs(after));
  const weight = clamp(1.2 - (mass - 1100) / 2600, 0.7, 1.2);
  if (lost > 3 || (v0 > 8 && lost > 1.5)) {
    const hard = clamp(lost / 14, 0, 1);
    const out: CrashLayer[] = [{ sound: 'crash', level: Math.min(1.3, 0.45 + 0.85 * hard + damage / 120), rate: weight * (1.08 - 0.2 * hard), after: 0 }];
    if (lost > 8) out.push({ sound: 'crash-heavy', level: 0.5 + 0.7 * clamp((lost - 8) / 10, 0, 1), rate: weight * (1 - 0.12 * hard), after: 0.01 });
    if (lost > 12) out.push({ sound: 'car-glass', level: 0.5 + 0.5 * clamp((lost - 12) / 10, 0, 1), rate: 0.95 + 0.1 * (1 - hard), after: 0.04 });
    return out;
  }
  if (v0 > 5 && lost > 0.6) {
    return [{ sound: 'car-scrape', level: clamp(0.35 + v0 / 40 + damage / 100, 0.35, 1.1), rate: clamp(0.85 + v0 / 60, 0.85, 1.25) * weight, after: 0 }];
  }
  return [{ sound: 'bullet-metal', level: Math.min(1.2, 0.4 + damage / 60), rate: 1, after: 0 }];
}
