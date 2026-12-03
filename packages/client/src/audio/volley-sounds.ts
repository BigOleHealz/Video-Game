/**
 * Beach volleyball sounds, rendered once into buffers (we have no recordings of these): the slap of a hand or the
 * thud of forearms on the ball, the ball dropping into sand, the referee's whistle and the crowd along the
 * sidelines (applause from a few dozen clappers, under a swell of voices for a big point). Deterministic noise.
 */

const lcg = (seed: number) => {
  let s = seed >>> 0;
  return (): number => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 2147483648 - 1;
  };
};

/**
 * A touch on the ball. `hard` 0 is a soft bump on the forearms (a low, damped thud), 1 a spike's open-hand slap (a
 * bright crack over the ball's ring).
 */
export function ballHitBuffer(ctx: BaseAudioContext, hard: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const span = 0.22;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * span), rate);
  const out = buffer.getChannelData(0);
  const noise = lcg(4127 + Math.round(hard * 100));
  let low = 0;
  let band = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const n = noise();
    low += (n - low) * (0.05 + 0.1 * hard);
    band += (n - low - band) * 0.5;
    // The ball's body: a pitched thump that drops as the panel springs back.
    const body = Math.sin(2 * Math.PI * (150 + 120 * hard) * t * (1 - t * 2)) * Math.exp(-t * (38 - 10 * hard));
    // The contact: skin on leather, brighter and sharper the harder it's struck.
    const slap = band * Math.exp(-t * (140 - 60 * hard)) * (0.35 + 0.9 * hard);
    out[i] = Math.max(-1, Math.min(1, 0.75 * body + slap + 0.25 * low * Math.exp(-t * 30))) * Math.min(1, t * 3000);
  }
  return buffer;
}

/** The ball dropping into sand: a dull, dry thump with a hiss of grains. */
export function sandThudBuffer(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const span = 0.3;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * span), rate);
  const out = buffer.getChannelData(0);
  const noise = lcg(771);
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const n = noise();
    low += (n - low) * 0.03;
    const thump = Math.sin(2 * Math.PI * 70 * t) * Math.exp(-t * 30);
    const grains = (n - low) * 0.18 * Math.exp(-t * 14);
    out[i] = (0.8 * thump + 1.6 * low * Math.exp(-t * 18) + grains) * Math.min(1, t * 1500);
  }
  return buffer;
}

/** A referee's pea whistle: a shrill tone warbled by the pea, two short blasts for the end of a game. */
export function whistleBuffer(ctx: BaseAudioContext, blasts = 1): AudioBuffer {
  const rate = ctx.sampleRate;
  const blast = 0.42;
  const span = blasts * blast + (blasts - 1) * 0.12 + 0.05;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * span), rate);
  const out = buffer.getChannelData(0);
  const noise = lcg(311);
  let phase = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const k = Math.floor(t / (blast + 0.12));
    const u = t - k * (blast + 0.12);
    if (k >= blasts || u > blast) {
      out[i] = 0;
      continue;
    }
    // The pea rattles the pitch at ~35 Hz.
    const f = 2950 + 160 * Math.sin(2 * Math.PI * 34 * u) + 40 * noise();
    phase += (2 * Math.PI * f) / rate;
    const env = Math.min(1, u * 60) * Math.min(1, (blast - u) * 25);
    out[i] = 0.42 * env * (Math.sin(phase) + 0.18 * Math.sin(2 * phase) + 0.06 * noise());
  }
  return buffer;
}

/**
 * The crowd along the sidelines reacting to a point: `clappers` people clapping at their own pace for a second or two,
 * and with `roar` above 0 a swell of voices (shaped noise in the vocal band) under it.
 */
export function crowdBuffer(ctx: BaseAudioContext, clappers: number, roar: number): AudioBuffer {
  const rate = ctx.sampleRate;
  const span = 2.6;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * span), rate);
  const out = buffer.getChannelData(0);
  const pick = lcg(9001 + clappers * 7 + Math.round(roar * 10));
  // Each clapper: a start, a pace and a pitch (the size of their hands).
  for (let c = 0; c < clappers; c++) {
    const pace = 0.2 + (pick() + 1) * 0.06;
    const stop = 1.1 + (pick() + 1) * 0.55;
    const tone = 0.35 + (pick() + 1) * 0.3;
    const level = 0.12 + (pick() + 1) * 0.06;
    for (let t = (pick() + 1) * 0.12; t < stop; t += pace * (0.92 + (pick() + 1) * 0.08)) {
      const start = Math.floor(t * rate);
      const len = Math.floor(0.03 * rate);
      let band = 0;
      let low = 0;
      const fade = Math.max(0, 1 - Math.max(0, t - stop + 0.6) / 0.6);
      for (let j = 0; j < len && start + j < out.length; j++) {
        const n = pick();
        low += (n - low) * tone;
        band += (low - band) * 0.35;
        out[start + j] = out[start + j]! + (low - band) * Math.exp((-j / rate) * 180) * level * fade;
      }
    }
  }
  if (roar > 0) {
    const noise = lcg(5150);
    let a = 0;
    let b = 0;
    for (let i = 0; i < out.length; i++) {
      const t = i / rate;
      const n = noise();
      // Two one-pole stages: a band roughly 250 Hz to 2 kHz, like a crowd's voices.
      a += (n - a) * 0.25;
      b += (a - b) * 0.035;
      const swell = Math.min(1, t / 0.25) * Math.exp(-Math.max(0, t - 0.6) * 1.6);
      // Voices come and go: a slow wobble in level.
      const wobble = 0.8 + 0.2 * Math.sin(2 * Math.PI * 3.1 * t) * Math.sin(2 * Math.PI * 1.7 * t + 1);
      out[i] = out[i]! + (a - b) * 0.9 * roar * swell * wobble;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.max(-1, Math.min(1, out[i]! * Math.min(1, (span - i / rate) * 4)));
  return buffer;
}
