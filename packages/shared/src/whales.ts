import { SPERM_HEAD, SPERM_HEAD_FROM, SPERM_HEAD_ROWS, SPERM_HEAD_SECTORS, SPERM_HEAD_TO } from './sperm-head';
import { WATER_LEVEL } from './water';

/**
 * The deep sea's giants (docs/SEABED-LIFE.md, "Whales and the giant squid"): a pair of humpback whales cruising the deep
 * strip east of the plateau, a bull sperm whale working the open water to the south-east, and a giant squid that comes
 * up from the deep for him about once an hour. Once in a while he finds it, and they fight.
 *
 * Like the whale shark and the rays, every one of them is a pure function of the room's clock (seconds from tick 0):
 * nothing is simulated on the server or sent, so they cost the tick nothing and every client in a room sees the same
 * whale blow, breach and fight at the same moment. They can't be killed (a hit only bleeds) and never bite.
 *
 * Whales breathe like whales: a spell at the surface blowing every 15 to 20 s (a humpback's tall bushy spout; the
 * sperm whale's low and thrown forward and to the left, from the blowhole at the left front of his head), a fluke-up
 * dive, minutes down, and a slow rise. Some of a humpback's surface spells end in a breach.
 */

const TAU = Math.PI * 2;
const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
/** A deterministic hash of an integer to 0..1. */
export function whaleHash(n: number, salt = 0): number {
  let h = Math.imul(n ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(salt + 0x27d4eb2f, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}

/** Real sizes (m). */
export const HUMPBACK = { name: 'Humpback whale', length: 14 } as const;
export const SPERM_WHALE = { name: 'Sperm whale', length: 15.5 } as const;
/**
 * A colossal Architeuthis, scaled up (SQUID_SCALE, from a 12 m animal) so she is a match for the sperm whale she fights: 24 m from the tip of her mantle to the ends of her two feeding tentacles, most of it
 * tentacle. Her body (the mantle, 2.1 m, and the head with its eyes, to where the arms leave it) is `body` long; her
 * eight arms are about 3 m.
 */
export const SQUID_SCALE = 2;
export const GIANT_SQUID = { name: 'Giant squid', length: 12 * SQUID_SCALE, mantle: 2.1 * SQUID_SCALE, body: 2.75 * SQUID_SCALE } as const;

/** Where a whale or the squid is and how it's moving. Angles are YXZ Euler (yaw 0 faces -Z, pitch up positive). */
export interface WhalePose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  roll: number;
  /** Fluke stroke (or the squid's mantle pulse) phase, rad. */
  phase: number;
  /** How hard it's stroking (0 gliding .. 1 flat out). */
  stroke: number;
  /** 0 .. 1 while a blow is coming out of the blowhole (rises fast, fades). */
  blow: number;
  /** Length (m) of this animal (the squid: of its body, mantle tip to arms; its arms and tentacles go on from there). */
  length: number;
  /** Whether it's drawn at all (the squid is only about for a spell before each fight). */
  present: boolean;
  /** Fight effort, 0 .. 1 (the whale's jaw opens, the squid's arms writhe). */
  fight: number;
}

export const newWhalePose = (): WhalePose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, roll: 0, phase: 0, stroke: 0, blow: 0, length: 1, present: true, fight: 0 });

/** An ellipse a whale follows, centre and radii (m). Its perimeter is worked out once. */
interface Route {
  x: number;
  z: number;
  rx: number;
  rz: number;
}
const perimeter = (r: Route): number => Math.PI * (3 * (r.rx + r.rz) - Math.sqrt((3 * r.rx + r.rz) * (r.rx + 3 * r.rz)));

/** A point `s` metres round a route (anticlockwise seen from above), with its heading. */
function along(r: Route, s: number, out: WhalePose): void {
  const a = (s / perimeter(r)) * TAU;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  out.x = r.x + r.rx * c;
  out.z = r.z + r.rz * sn;
  // Tangent (d/da) is (-rx sin, rz cos); yaw 0 faces -Z, so yaw = atan2(-tx, -tz).
  out.yaw = Math.atan2(r.rx * sn, -r.rz * c);
}

/** A piecewise-linear lookup through [x, y] knots (x ascending). */
function knots(k: readonly (readonly [number, number])[], x: number): number {
  if (x <= k[0]![0]) return k[0]![1];
  for (let i = 1; i < k.length; i++) {
    const [x1, y1] = k[i]!;
    if (x <= x1) {
      const [x0, y0] = k[i - 1]!;
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return k.at(-1)![1];
}
/** The same, eased (smooth at every knot): for depths, so a whale never jerks between legs. */
function eased(k: readonly (readonly [number, number])[], x: number): number {
  if (x <= k[0]![0]) return k[0]![1];
  for (let i = 1; i < k.length; i++) {
    const [x1, y1] = k[i]!;
    if (x <= x1) {
      const [x0, y0] = k[i - 1]!;
      return lerp(y0, y1, smooth(x0, x1, x));
    }
  }
  return k.at(-1)![1];
}

// ---------------------------------------------------------------------------------------------------------------
// Humpbacks

/** The humpbacks' circuit: the deep strip between the plateau and the keys, clear of the debris field and the caves (and north of Cayo Pilar's shelf and Fort Boomer's headland). */
export const HUMPBACK_ROUTE: Route = { x: 560, z: -510, rx: 110, rz: 150 };
/** Seconds per breathing cycle: at the surface, the dive, down, the rise. */
export const HUMPBACK_CYCLE = { period: 330, surface: 70, dive: 12, rise: 45, depth: 20 } as const;
/** The share of surface spells that end in a breach. */
export const HUMPBACK_BREACH_ODDS = 0.4;
/** The pair: the second swims a body length or two behind and to one side, a little smaller, a few seconds out of step. */
const HUMPBACKS = [
  { lag: 0, side: 0, length: HUMPBACK.length, beat: 0 },
  { lag: 22, side: 9, length: 11.5, beat: 1.7 },
] as const;
export const HUMPBACK_COUNT = HUMPBACKS.length;
/** Seconds into the surface spell a breach launches, and how long it's out of the water. */
const BREACH_AT = 52;
const BREACH_FOR = 2.7;
/** Its centre's height (m, from the surface) as the breach's flight ends, back under. */
const BREACH_END = -9 + 15 * BREACH_FOR - 4.9 * BREACH_FOR * BREACH_FOR;

/** How far through a breach the humpback is at `u` seconds into its cycle (null if not breaching this cycle). */
export function humpbackBreach(cycle: number, u: number): number | null {
  if (whaleHash(cycle, 11) >= HUMPBACK_BREACH_ODDS) return null;
  if (u < BREACH_AT - 8 || u > BREACH_AT + BREACH_FOR + 4) return null;
  return (u - BREACH_AT) / BREACH_FOR;
}

/** Centre depth below the surface (m, positive down) of a humpback `u` seconds into its cycle. */
function humpbackDepth(u: number): number {
  const c = HUMPBACK_CYCLE;
  const down = c.surface + c.dive;
  return eased(
    [
      [0, 1.1],
      [c.surface - 2, 1.1],
      [c.surface + 4, 4],
      [down, 12],
      [down + 20, c.depth],
      [c.period - c.rise, c.depth + 3],
      [c.period - 6, 3],
      [c.period, 1.1],
    ],
    u,
  );
}

/** Where humpback `i` is at `seconds`. */
export function humpbackPose(i: number, seconds: number, out: WhalePose = newWhalePose()): WhalePose {
  const h = HUMPBACKS[i]!;
  const c = HUMPBACK_CYCLE;
  const t = seconds - h.lag / 2.2;
  const cycle = Math.floor(t / c.period);
  const u = t - cycle * c.period;
  // Slow at the surface (1.2 m/s), cruising 2.2 m/s down: distance through the cycle from the speed's knots.
  const perCycle = 1.2 * c.surface + 2.2 * (c.period - c.surface);
  const s = cycle * perCycle + knots([[0, 0], [c.surface, 1.2 * c.surface], [c.period, perCycle]], u);
  along(HUMPBACK_ROUTE, s, out);
  // The follower keeps off to the side (to the right of the heading).
  out.x += Math.cos(out.yaw) * h.side;
  out.z -= Math.sin(out.yaw) * h.side;
  const depth = humpbackDepth(u);
  const ahead = humpbackDepth(Math.min(c.period, u + 1));
  const speed = u < c.surface ? 1.2 : 2.2;
  out.y = WATER_LEVEL - depth;
  out.pitch = Math.atan2(depth - ahead, speed);
  out.roll = 0.04 * Math.sin(seconds * 0.11 + i);
  out.length = h.length;
  out.present = true;
  out.fight = 0;
  // The dive: an arched back, then the flukes thrown up as it sounds.
  const dive = smooth(c.surface - 4, c.surface + 2, u) * (1 - smooth(c.surface + 6, c.surface + c.dive, u));
  out.pitch -= dive * 0.65;
  // Blows: every 17 s through the surface spell (not in the last few seconds, it's going down).
  const sinceBlow = (u - 3 - h.beat) % 17;
  out.blow = u > 3 && u < c.surface - 6 ? Math.max(0, 1 - sinceBlow / 2.5) * smooth(0, 0.15, sinceBlow) : 0;
  out.stroke = u < c.surface ? 0.25 : 0.55 + dive * 0.45;
  out.phase = (seconds * TAU) / 6 + h.beat;
  // A breach (the leader only): down and back, a hard run up, and out of the water nose first, twisting onto its side.
  const b = i === 0 ? humpbackBreach(cycle, u) : null;
  if (b !== null) {
    if (b < 0) {
      // The run-up: sound a few metres and turn up.
      out.y = WATER_LEVEL - lerp(depth, 9, smooth(-8 / BREACH_FOR, -3 / BREACH_FOR, b));
      out.pitch = lerp(lerp(out.pitch, -0.35, smooth(-8 / BREACH_FOR, -5 / BREACH_FOR, b)), 1.15, smooth(-3.5 / BREACH_FOR, 0, b));
      out.stroke = 1;
      out.blow = 0;
    } else if (b <= 1) {
      // Ballistic: launched at ~12 m/s, its centre peaks a metre or two above the water.
      const tau = b * BREACH_FOR;
      out.y = WATER_LEVEL - 9 + 15 * tau - 4.9 * tau * tau;
      out.pitch = lerp(1.15, -0.2, smooth(0.2, 1, b));
      out.roll = lerp(0, 1.4, smooth(0.15, 0.9, b));
      out.stroke = 1 - b;
      out.blow = 0;
    } else {
      // Back under, righting itself.
      const k = smooth(1, 1 + 4 / BREACH_FOR, b);
      out.y = lerp(WATER_LEVEL + BREACH_END, out.y, k);
      out.pitch = lerp(-0.2, out.pitch, k);
      out.roll = lerp(1.4, out.roll, k);
      out.blow = 0;
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// The sperm whale and the giant squid

/** The bull's circuit: open deep water south-east of the keys. */
export const SPERM_ROUTE: Route = { x: 1480, z: 300, rx: 420, rz: 135 };
/**
 * His breathing cycle (s): logging at the surface, the fluke-up dive, a long hunt at depth, the rise. Two cycles take
 * him once round his circuit, so every other cycle passes the same water: the fight is always at FIGHT_SITE.
 */
export const SPERM_CYCLE = { period: 840, surface: 170, dive: 15, rise: 60, depth: 38 } as const;
/** One cycle in FIGHT_EVERY is a fight cycle (about once an hour of room time), FIGHT_AT seconds into it, FIGHT_FOR long. */
export const FIGHT_EVERY = 4;
export const FIGHT_PHASE = 1;
export const FIGHT_AT = 420;
export const FIGHT_FOR = 80;
/** The squid is about (deep, near the fight site) for this long before each fight. */
export const SQUID_SPELL = 540;
/** Seconds after a fight it's lost that the squid is still drawn in the whale's grip, going down. */
const SQUID_LINGER = 12;
/** Depth (m) of the fight's centre; the squid hangs a little deeper before it. */
const FIGHT_DEPTH = 24;
const SQUID_DEPTH = 34;

const spermPerCycle = (): number => perimeter(SPERM_ROUTE) / 2;
/** Distance he's covered through a cycle: slow logging, quick on the hunt; in a fight cycle he all but stops for the fight. */
function spermDistance(u: number, fight: boolean): number {
  const c = SPERM_CYCLE;
  const total = spermPerCycle();
  const surf = 0.5 * c.surface;
  const dove = surf + 1.2 * c.dive;
  if (!fight) return knots([[0, 0], [c.surface, surf], [c.surface + c.dive, dove], [c.period, total]], u);
  const deep = total - dove;
  const before = FIGHT_AT - (c.surface + c.dive);
  const after = c.period - (FIGHT_AT + FIGHT_FOR);
  // He covers 20 m in the fight; the rest of the leg is shared out at one speed before and after it.
  const v = (deep - 20) / (before + after);
  return knots(
    [
      [0, 0],
      [c.surface, surf],
      [c.surface + c.dive, dove],
      [FIGHT_AT, dove + v * before],
      [FIGHT_AT + FIGHT_FOR, dove + v * before + 20],
      [c.period, total],
    ],
    u,
  );
}

function spermDepth(u: number, fight: boolean): number {
  const c = SPERM_CYCLE;
  const down = c.surface + c.dive;
  if (!fight)
    return eased(
      [
        [0, 1],
        [c.surface - 2, 1],
        [c.surface + 5, 5],
        [down, 14],
        [down + 40, c.depth],
        [c.period - c.rise, c.depth + 4],
        [c.period - 8, 3],
        [c.period, 1],
      ],
      u,
    );
  return eased(
    [
      [0, 1],
      [c.surface - 2, 1],
      [c.surface + 5, 5],
      [down, 14],
      [down + 40, c.depth],
      [FIGHT_AT - 30, FIGHT_DEPTH + 4],
      [FIGHT_AT + 10, FIGHT_DEPTH + 2],
      [FIGHT_AT + 60, FIGHT_DEPTH - 4],
      [FIGHT_AT + FIGHT_FOR, FIGHT_DEPTH + 8],
      [FIGHT_AT + FIGHT_FOR + 40, c.depth + 6],
      [c.period - c.rise, c.depth + 4],
      [c.period - 8, 3],
      [c.period, 1],
    ],
    u,
  );
}

/** Which cycle of the bull's `seconds` falls in, how far into it, and whether it's a fight cycle. */
export function spermCycle(seconds: number): { cycle: number; u: number; fight: boolean } {
  const c = SPERM_CYCLE;
  const cycle = Math.floor(seconds / c.period);
  const u = seconds - cycle * c.period;
  return { cycle, u, fight: (((cycle - FIGHT_PHASE) % FIGHT_EVERY) + FIGHT_EVERY) % FIGHT_EVERY === 0 };
}

/** The room time (s) the next fight starts at, at or after `seconds` (or the one in progress). */
export function nextFight(seconds: number): number {
  const c = SPERM_CYCLE;
  let cycle = Math.floor(seconds / c.period);
  for (let k = 0; k < FIGHT_EVERY + 1; k++, cycle++) {
    const fight = (((cycle - FIGHT_PHASE) % FIGHT_EVERY) + FIGHT_EVERY) % FIGHT_EVERY === 0;
    const start = cycle * c.period + FIGHT_AT;
    if (fight && start + FIGHT_FOR > seconds) return start;
  }
  return Infinity;
}

/** How the fight ends this time: the squid gets away in a cloud of ink, or the whale has it. */
export function fightOutcome(start: number): 'escape' | 'eaten' {
  return whaleHash(Math.round(start), 23) < 0.45 ? 'escape' : 'eaten';
}

/** Seconds into the fight of each ink burst the squid lets go (and the big one it escapes in). */
export const FIGHT_INK = [14, 27, 39, 50] as const;
export const ESCAPE_AT = 62;

/** Where the fight happens (the bull's position at FIGHT_AT in a fight cycle). */
export function fightSite(): { x: number; y: number; z: number } {
  const p = newWhalePose();
  along(SPERM_ROUTE, FIGHT_PHASE * spermPerCycle() + spermDistance(FIGHT_AT, true), p);
  return { x: p.x, y: WATER_LEVEL - FIGHT_DEPTH - 2, z: p.z };
}

/** The bull at `seconds`. */
export function spermWhalePose(seconds: number, out: WhalePose = newWhalePose()): WhalePose {
  const c = SPERM_CYCLE;
  const { cycle, u, fight } = spermCycle(seconds);
  along(SPERM_ROUTE, cycle * spermPerCycle() + spermDistance(u, fight), out);
  const depth = spermDepth(u, fight);
  const ahead = spermDepth(Math.min(c.period, u + 1), fight);
  const speed = Math.max(0.3, spermDistance(Math.min(c.period, u + 1), fight) - spermDistance(u, fight));
  out.y = WATER_LEVEL - depth;
  out.pitch = Math.atan2(depth - ahead, speed);
  out.roll = 0.03 * Math.sin(seconds * 0.07);
  out.length = SPERM_WHALE.length;
  out.present = true;
  // Logging, he hangs almost still, swaying; a fluke-up dive, then strong slow strokes.
  const dive = smooth(c.surface - 4, c.surface + 2, u) * (1 - smooth(c.surface + 8, c.surface + c.dive, u));
  out.pitch -= dive * 0.85;
  const sinceBlow = (u - 4) % 13;
  out.blow = u > 4 && u < c.surface - 8 ? Math.max(0, 1 - sinceBlow / 2) * smooth(0, 0.12, sinceBlow) : 0;
  out.stroke = u < c.surface ? 0.15 : 0.5 + dive * 0.5;
  out.phase = (seconds * TAU) / 7;
  out.fight = 0;
  if (fight) {
    const f = u - FIGHT_AT;
    const grip = smooth(8, 12, f) * (1 - smooth(FIGHT_FOR - 6, FIGHT_FOR, f));
    const eaten = fightOutcome(seconds - f) === 'eaten';
    // Locked together: he rolls and twists to tear it off, head swinging, flukes driving hard.
    const fury = grip * (eaten || f < ESCAPE_AT ? 1 : 1 - smooth(ESCAPE_AT, ESCAPE_AT + 4, f));
    out.fight = fury;
    out.roll += fury * (0.75 * Math.sin(f * 0.42) + 0.35 * Math.sin(f * 1.13 + 1));
    out.yaw += fury * (0.35 * Math.sin(f * 0.31) + 0.12 * Math.sin(f * 0.9));
    out.pitch += fury * 0.25 * Math.sin(f * 0.53 + 0.4);
    out.stroke = Math.max(out.stroke, fury);
    out.phase = (seconds * TAU) / lerp(7, 3.2, fury);
    // Having won, he takes it down: head down, steep.
    if (eaten) out.pitch -= smooth(FIGHT_FOR - 18, FIGHT_FOR - 4, f) * (1 - smooth(FIGHT_FOR + 10, FIGHT_FOR + 30, f)) * 0.7;
  }
  return out;
}

/**
 * How far his skin reaches from his axis (m) at `z` along him (m, his frame: nose at -L/2, z towards the tail) in the
 * direction `angle` round it (rad, 0 his right, pi/2 his back), read from the measured head (sperm-head.ts). Behind
 * the head it keeps the last slice's reach.
 */
export function spermHeadReach(z: number, angle: number): number {
  const L = SPERM_WHALE.length;
  const rf = ((z / L - SPERM_HEAD_FROM) / (SPERM_HEAD_TO - SPERM_HEAD_FROM)) * SPERM_HEAD_ROWS - 0.5;
  const r0 = Math.max(0, Math.min(SPERM_HEAD_ROWS - 1, Math.floor(rf)));
  const r1 = Math.min(SPERM_HEAD_ROWS - 1, r0 + 1);
  const rt = Math.max(0, Math.min(1, rf - r0));
  const sf = (((angle / TAU) * SPERM_HEAD_SECTORS) % SPERM_HEAD_SECTORS + SPERM_HEAD_SECTORS) % SPERM_HEAD_SECTORS;
  const s0 = Math.floor(sf) % SPERM_HEAD_SECTORS;
  const s1 = (s0 + 1) % SPERM_HEAD_SECTORS;
  const st = sf - Math.floor(sf);
  const at = (r: number, k: number): number => SPERM_HEAD[r * SPERM_HEAD_SECTORS + k]!;
  const v = lerp(lerp(at(r0, s0), at(r0, s1), st), lerp(at(r1, s0), at(r1, s1), st), rt);
  // Off the nose (in front of the first slice) he isn't there at all.
  return z / L < SPERM_HEAD_FROM ? 0 : (v / 1000) * L;
}

/**
 * Where the squid's arms meet its head as it grips him, in his body frame (m: x right, y up, z towards the tail): low
 * on the right side of his head by the jaw, a hand's breadth off his skin, its arms reaching forward over his head and
 * lower jaw and its mantle lying back along his flank. And which way its mantle points (unit, his frame).
 */
const GRIP = (() => {
  const z = -SPERM_WHALE.length / 2 + 4.6;
  const a = -0.55;
  const r = spermHeadReach(z, a) + 0.3 * SQUID_SCALE;
  return { x: Math.cos(a) * r, y: Math.sin(a) * r, z };
})();
const GRIP_DIR = (() => {
  const d = [0.42, -0.3, 1];
  const l = Math.hypot(d[0]!, d[1]!, d[2]!);
  return d.map((v) => v / l) as [number, number, number];
})();

/** Where the squid is in the fight at `seconds`: which fight, how far into it, and how hard its arms hold him (0 .. 1). */
export interface SquidFight {
  start: number;
  /** Seconds into the fight (negative before it). */
  f: number;
  eaten: boolean;
  /** 0 .. 1: arms on him, as it lands on him and until it lets go (or, eaten, goes limp). */
  grip: number;
  /** 0 .. 1: letting go to escape. */
  release: number;
}

export function squidFight(seconds: number): SquidFight {
  const start = nextFight(seconds - SQUID_LINGER);
  const f = seconds - start;
  const eaten = fightOutcome(start) === 'eaten';
  const release = eaten ? 0 : smooth(ESCAPE_AT - 1, ESCAPE_AT + 1.5, f);
  const grip = smooth(6, 12, f) * (1 - release) * (eaten ? 1 - 0.5 * smooth(FIGHT_FOR - 10, FIGHT_FOR + 6, f) : 1);
  return { start, f, eaten, grip, release };
}

/** Rotate (x, y, z) by YXZ Euler (pitch, yaw, roll) into `out`. */
function rotate(x: number, y: number, z: number, pitch: number, yaw: number, roll: number): [number, number, number] {
  // Z (roll), then X (pitch), then Y (yaw): three.js 'YXZ' order applies Y last.
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  const x1 = x * cr - y * sr;
  const y1 = x * sr + y * cr;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = y1 * cp - z * sp;
  const z2 = y1 * sp + z * cp;
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  return [x1 * cy + z2 * sy, y2, -x1 * sy + z2 * cy];
}

/** A body-frame vector into the world for something posed (pitch, yaw, roll): YXZ Euler, as three.js applies it. */
export const whaleToWorld = (x: number, y: number, z: number, pitch: number, yaw: number, roll: number): [number, number, number] => rotate(x, y, z, pitch, yaw, roll);

/** The inverse of `whaleToWorld`: a world-frame vector into the body frame of something posed (pitch, yaw, roll). */
export function whaleToBody(x: number, y: number, z: number, pitch: number, yaw: number, roll: number): [number, number, number] {
  const cy = Math.cos(yaw);
  const sy = Math.sin(yaw);
  const x1 = x * cy - z * sy;
  const z1 = x * sy + z * cy;
  const cp = Math.cos(pitch);
  const sp = Math.sin(pitch);
  const y2 = y * cp + z1 * sp;
  const z2 = -y * sp + z1 * cp;
  const cr = Math.cos(roll);
  const sr = Math.sin(roll);
  return [x1 * cr + y2 * sr, -x1 * sr + y2 * cr, z2];
}

/** The squid at `seconds`: hanging deep near the fight site for a spell before each fight, then in it. */
export function giantSquidPose(seconds: number, out: WhalePose = newWhalePose(), whale: WhalePose = newWhalePose()): WhalePose {
  // The fight it's waiting for, or the one it's in (a whale that won carries it down for a few seconds more).
  const start = nextFight(seconds - SQUID_LINGER);
  const f = seconds - start;
  out.length = GIANT_SQUID.body;
  out.fight = 0;
  out.blow = 0;
  out.present = f > -SQUID_SPELL && f < FIGHT_FOR + SQUID_LINGER;
  const site = fightSite();
  // Hovering: a slow circle round the site, deep, mantle level, finning and pulsing.
  const a = seconds * 0.035;
  const hx = site.x + Math.cos(a) * 14;
  const hz = site.z + Math.sin(a) * 14;
  const hy = WATER_LEVEL - SQUID_DEPTH + Math.sin(seconds * 0.05) * 2;
  const hyaw = Math.atan2(Math.sin(a), -Math.cos(a)) + Math.PI;
  out.phase = (seconds * TAU) / 2.4;
  out.stroke = 0.3;
  out.x = hx;
  out.y = hy;
  out.z = hz;
  out.yaw = hyaw;
  out.pitch = 0.05 * Math.sin(seconds * 0.3);
  out.roll = 0;
  if (f < 0 || !out.present) return out;
  // The fight: from its hover onto his head as he comes down on it, held there, then away (or not). Its position is
  // where its arms leave its head; the mantle runs back from there along -Z.
  spermWhalePose(seconds, whale);
  const [gx, gy, gz] = rotate(GRIP.x, GRIP.y, GRIP.z, whale.pitch, whale.yaw, whale.roll);
  const [dx, dy, dz] = rotate(GRIP_DIR[0], GRIP_DIR[1], GRIP_DIR[2], whale.pitch, whale.yaw, whale.roll);
  const cx = whale.x + gx;
  const cy = whale.y + gy;
  const cz = whale.z + gz;
  const yaw = Math.atan2(-dx, -dz);
  const pitch = Math.asin(Math.max(-1, Math.min(1, dy)));
  const k = smooth(4, 12, f);
  const { eaten, release } = squidFight(seconds);
  out.x = lerp(hx, cx, k);
  out.y = lerp(hy, cy, k);
  out.z = lerp(hz, cz, k);
  out.yaw = hyaw + (((yaw - hyaw + Math.PI) % TAU) + TAU) % TAU * k - Math.PI * k;
  out.pitch = lerp(out.pitch, pitch, k);
  // Its body rolls with him (it's lying along his flank, held there by its arms).
  out.roll = whale.roll * k;
  out.fight = k * (1 - release) * (eaten ? 1 - 0.7 * smooth(FIGHT_FOR - 20, FIGHT_FOR - 8, f) : 1);
  out.stroke = lerp(0.3, 1, out.fight);
  out.phase = (seconds * TAU) / lerp(2.4, 0.9, out.fight);
  if (release > 0) {
    // Away: jetting mantle first the way it pointed as it let go, fast then slowing, out of sight.
    const g = Math.max(0, f - ESCAPE_AT);
    const run = 9 * g - 0.18 * g * g;
    const dist = Math.max(0, Math.min(run, 110));
    spermWhalePose(start + ESCAPE_AT, whale);
    const [ex, ey, ez] = rotate(GRIP.x, GRIP.y, GRIP.z, whale.pitch, whale.yaw, whale.roll);
    const [ux, uy, uz] = rotate(GRIP_DIR[0], GRIP_DIR[1], GRIP_DIR[2], whale.pitch, whale.yaw, whale.roll);
    const lx = lerp(cx, whale.x + ex, release);
    const ly = lerp(cy, whale.y + ey, release);
    const lz = lerp(cz, whale.z + ez, release);
    out.x = lx + ux * dist;
    out.y = ly + uy * dist * 0.4;
    out.z = lz + uz * dist;
    out.yaw = Math.atan2(-ux, -uz);
    out.pitch = Math.asin(Math.max(-1, Math.min(1, uy * 0.4)));
    out.roll = 0;
    out.stroke = 1;
    out.phase = (seconds * TAU) / 0.7;
    out.present = dist < 105;
  }
  return out;
}
