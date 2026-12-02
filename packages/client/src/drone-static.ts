/**
 * The drone feed's video static, drawn into a small canvas the HUD stretches over the picture. Pure pixel maths here
 * (the HUD owns the canvas), so a test can check it.
 */

/** The size the static is drawn at: chunky on purpose, like an analogue receiver. */
export const STATIC_W = 192;
export const STATIC_H = 108;

/**
 * How much static a link of this strength shows, 0 to 1. A first hint just past the clean part of the range, then it climbs, and the last of
 * the signal is nearly all static.
 */
export function staticLevel(signal: number): number {
  const lost = 1 - Math.max(0, Math.min(1, signal));
  if (lost <= 0.08) return 0;
  return Math.min(1, (lost - 0.08) / 0.92) ** 1.8;
}

/** How far the picture itself sinks into the dark behind the static (0 to 0.75): only in the last part of the signal. */
export function picturePull(signal: number): number {
  const lost = 1 - Math.max(0, Math.min(1, signal));
  return lost < 0.5 ? 0 : Math.min(0.75, ((lost - 0.5) / 0.5) ** 1.5 * 0.75);
}

/**
 * Fills RGBA pixels with static. `level` is how much of the screen is snow (a speckle of grey and faintly coloured
 * grain, thicker as it climbs, solid at 1). Horizontal tear bands (bright smears that run across) and a slow rolling
 * dark bar come in with it, and `time` (s) moves them. `rand` is any 0..1 source.
 */
export function fillStatic(px: Uint8ClampedArray, w: number, h: number, level: number, time: number, rand: () => number): void {
  px.fill(0);
  if (level <= 0) return;
  const cover = Math.min(1, level * 1.05);
  const bandRows = new Float32Array(h);
  // Tears: a few rows' worth of bright smear, more and fatter as the signal dies.
  const tears = Math.round(level * 5 * rand() + level * 2);
  for (let t = 0; t < tears; t++) {
    const y0 = Math.floor(rand() * h);
    const thick = 1 + Math.floor(rand() * (2 + level * 6));
    for (let y = y0; y < Math.min(h, y0 + thick); y++) bandRows[y] = Math.max(bandRows[y]!, 0.5 + 0.5 * rand());
  }
  // A dark bar rolling down the picture, as a bad signal's sync slips.
  const roll = ((time * (0.25 + level * 0.5)) % 1) * (h + 24) - 12;
  for (let y = 0; y < h; y++) {
    const d = Math.abs(y - roll);
    const dim = d < 10 ? (1 - d / 10) * level : 0;
    const band = bandRows[y]!;
    // A torn row is shifted sideways: its grain is a smear, so it's drawn as longer runs of the same value.
    const run = band > 0 ? 6 + Math.floor(rand() * 18) : 1;
    let value = 0;
    let left = 0;
    let tint = 0;
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (left-- <= 0) {
        left = run;
        value = rand();
        tint = rand();
      }
      const on = band > 0 ? 1 : rand() < cover ? 1 : 0;
      if (!on) {
        if (dim > 0) {
          px[i + 3] = Math.round(dim * 120);
        }
        continue;
      }
      // Snow is grey with a little red or blue in the grain; torn bands run bright.
      const v = band > 0 ? 170 + value * 85 : value * 255;
      const c = tint < 0.12 ? 1 : tint > 0.88 ? 2 : 0;
      px[i] = Math.min(255, v + (c === 1 ? 40 : 0));
      px[i + 1] = v;
      px[i + 2] = Math.min(255, v + (c === 2 ? 40 : 0));
      // Light snow is see-through; as it climbs it becomes solid.
      const a = band > 0 ? 0.55 + 0.4 * band : 0.3 + 0.7 * cover * cover;
      px[i + 3] = Math.round(Math.min(1, a + dim * 0.3) * 255);
    }
  }
}
