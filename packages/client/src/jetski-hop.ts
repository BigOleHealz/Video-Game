/**
 * The jet ski skipping over the chop, client only (nothing here is synced; the simulation keeps the hull on the
 * waterline). A fast hull meets a field of short, steep water the swell doesn't draw: where that surface falls away
 * faster than gravity the hull leaves it and flies, and where it comes back the hull lands with an impact the splash and
 * the sound scale with. Slow, the field flattens out and she just rides.
 */
export const HOP_GRAVITY = 9.81;
const MAX_HOP = 1.1;

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * The chop's height (m) at a point and time, before speed scales it: two trains of waves from different quarters,
 * grouped into sets (a calm stretch, then a run of bigger ones) so the hops come in bursts, not a steady drumbeat.
 */
export function chop(x: number, z: number, t: number): number {
  const sets = 0.2 + 0.8 * Math.pow(0.5 + 0.5 * Math.sin(x * 0.013 + z * 0.009 + t * 0.21), 2);
  const a = (x * 0.8 + z * 0.6) * ((2 * Math.PI) / 27) - t * 1.9;
  const b = (x * -0.5 + z * 0.87) * ((2 * Math.PI) / 17) - t * 2.4 + 1.3;
  return sets * (0.55 * Math.sin(a) + 0.08 * Math.sin(b));
}

/** How much of the chop a hull at `speed` (m/s) feels: nothing at a crawl, all of it at speed. */
export const chopReach = (speed: number): number => smooth(6, 22, Math.abs(speed));

export interface Hop {
  /** Height above where she'd otherwise sit (m), and its rate (m/s). */
  y: number;
  vy: number;
  /** Clear of the water. */
  air: boolean;
  /** The chop's height under her last step. */
  ground: number;
  /** A dip from the last landing, easing out (m). */
  dip: number;
  /** Set on the step she lands: the closing speed (m/s); 0 otherwise. */
  impact: number;
  started: boolean;
}

export const newHop = (): Hop => ({ y: 0, vy: 0, air: false, ground: 0, dip: 0, impact: 0, started: false });

/** One step: `ground` is the chop under the hull now (already scaled by chopReach). Returns the hop's height offset. */
export function stepHop(h: Hop, dt: number, ground: number): number {
  const d = Math.min(dt, 0.05);
  h.impact = 0;
  if (!h.started || d <= 0) {
    h.started = true;
    h.ground = ground;
    h.y = ground;
    h.vy = 0;
    return h.y;
  }
  const vg = (ground - h.ground) / d;
  h.ground = ground;
  const free = h.y + h.vy * d - 0.5 * HOP_GRAVITY * d * d;
  const freeV = h.vy - HOP_GRAVITY * d;
  if (free > ground + 1e-4 && free - ground < MAX_HOP) {
    h.air = true;
    h.y = free;
    h.vy = freeV;
  } else {
    if (h.air) {
      h.impact = Math.max(0, vg - freeV);
      h.dip = Math.min(0.16, h.dip + h.impact * 0.022);
    }
    h.air = false;
    h.y = ground;
    h.vy = vg;
  }
  h.dip *= Math.exp(-9 * d);
  return h.y - h.dip;
}

/** Bow-up (negative, like the hull's pitch) while she climbs, bow-down as she drops back. */
export const hopPitch = (h: Hop): number => (h.air ? -Math.max(-0.4, Math.min(0.4, h.vy * 0.06)) : 0);
