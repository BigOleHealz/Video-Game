import { GIANT_SQUID, SQUID_SCALE, SPERM_WHALE, spermHeadReach, whaleToBody, whaleToWorld, type WhalePose } from '@game/shared';

/**
 * The giant squid's eight arms and two feeding tentacles as bone chains (giant-squid.ts draws a tube along each).
 * Every frame each chain is grown from its root on the head, one short bone at a time, bending as it goes: a curl in
 * towards the suckers that tightens at the tip, and slow waves running out along it, hard in a fight; drag streams the
 * arms back behind a squid jetting away. In the fight the arms are laid over the sperm whale's measured head in
 * spirals (forward over his brow and under his jaw, the long tentacles right round it) and pressed onto his skin,
 * their tips still working free; nothing is let inside him. Like the rest of the whales, all of it is a pure function
 * of the room clock, so everyone sees the same writhing.
 *
 * Frames: the squid's body frame has x right, y up (its back), z back from the head (the mantle tip is at
 * z = -GIANT_SQUID.body, the arms leave the head at the origin and trail towards +z).
 */

export interface ArmSpec {
  /** Where it leaves the head, round the arm crown (rad, 0 the squid's right, pi/2 its back). */
  angle: number;
  /** Distance of the root from the head's axis (m). */
  ring: number;
  length: number;
  /** Radius at the root (m). */
  radius: number;
  tentacle: boolean;
  /** Bones along it (it has bones + 1 rings). */
  bones: number;
}

const D = Math.PI / 180;
const K = SQUID_SCALE;
/**
 * Arms I (dorsal) to IV (ventral) down each side, the second and third pairs the longest and stoutest; the tentacles
 * leave the crown inside the ring between the third and fourth arms, thin stalks ending in sucker-lined clubs.
 */
export const SQUID_ARMS: readonly ArmSpec[] = (() => {
  const arms: ArmSpec[] = [];
  const pairs = [
    { a: 67.5, length: 2.5 * K, radius: 0.062 * K },
    { a: 22.5, length: 2.95 * K, radius: 0.072 * K },
    { a: -22.5, length: 3.05 * K, radius: 0.075 * K },
    { a: -67.5, length: 2.8 * K, radius: 0.068 * K },
  ];
  for (const p of pairs) {
    arms.push({ angle: p.a * D, ring: 0.1 * K, length: p.length, radius: p.radius, tentacle: false, bones: 24 });
    arms.push({ angle: (180 - p.a) * D, ring: 0.1 * K, length: p.length, radius: p.radius, tentacle: false, bones: 24 });
  }
  const reach = GIANT_SQUID.length - GIANT_SQUID.body;
  arms.push({ angle: -45 * D, ring: 0.055 * K, length: reach, radius: 0.032 * K, tentacle: true, bones: 64 });
  arms.push({ angle: 225 * D, ring: 0.055 * K, length: reach, radius: 0.032 * K, tentacle: true, bones: 64 });
  return arms;
})();

/** Radius (m) of an arm `s` (0 root .. 1 tip) along: arms taper to a fine tip; a tentacle's stalk swells into its club. */
export function armRadius(arm: ArmSpec, s: number): number {
  if (!arm.tentacle) return arm.radius * Math.pow(1 - s, 0.85) + 0.004 * K;
  const club = smooth(0.8, 0.86, s) * (1 - smooth(0.93, 1, s));
  return arm.radius * (1 - 0.35 * s) * (1 - smooth(0.95, 1, s) * 0.7) + club * 0.026 * K;
}

/** How a tentacle's club is flattened across its sucker face (1 round). */
export function clubFlatten(arm: ArmSpec, s: number): number {
  return arm.tentacle ? 1 - 0.35 * smooth(0.8, 0.86, s) : 1;
}

/** One chain's rings, world space: centres, and the frame each ring is drawn in (n away from the suckers, b = t x n). */
export interface ArmChain {
  p: Float32Array;
  n: Float32Array;
  b: Float32Array;
}

export const newChains = (): ArmChain[] =>
  SQUID_ARMS.map((a) => ({ p: new Float32Array((a.bones + 1) * 3), n: new Float32Array((a.bones + 1) * 3), b: new Float32Array((a.bones + 1) * 3) }));

/** What drives the arms this frame. */
export interface ArmDrive {
  /** Room seconds (the shared clock). */
  clock: number;
  /** 0 hovering .. 1 jetting flat out (streams the arms back). */
  swim: number;
  /** 0 .. 1 fight effort: the arms writhe hard. */
  fight: number;
  /** 0 .. 1 arms laid on the whale (staggered arm by arm). */
  grip: number;
  /** The whale they hold (needed when grip > 0, and to keep every arm out of him when he's close). */
  whale: WhalePose | null;
}

const smooth = (e0: number, e1: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const hash = (i: number, k: number): number => {
  const v = Math.sin(i * 127.1 + k * 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/**
 * The spiral each arm is laid along on the whale: which way round his head it goes (+1 up over his back from his
 * right side, -1 down under his jaw), how steeply it climbs forward towards his nose (rad off straight round), and a
 * little way out along the arm before it touches him (m).
 */
const WRAP = SQUID_ARMS.map((a, i) => ({
  turn: a.tentacle ? (i === 8 ? -1 : 1) : Math.sin(a.angle) >= 0 ? 1 : -1,
  climb: a.tentacle ? 0.12 + 0.05 * i - 0.4 : 0.15 + 0.5 * hash(i, 3),
  bridge: a.tentacle ? 0.6 : 0.25 + 0.15 * hash(i, 4),
  delay: (i % 8) * 0.06 + (a.tentacle ? 0.12 : 0),
}));

const v3 = (): [number, number, number] => [0, 0, 0];
const T = v3();
const N = v3();
const B = v3();
const P = v3();
function norm(v: number[]): void {
  const l = Math.hypot(v[0]!, v[1]!, v[2]!) || 1;
  v[0] = v[0]! / l;
  v[1] = v[1]! / l;
  v[2] = v[2]! / l;
}

/**
 * Grows every chain for the squid posed at `squid` (its position is where the arms leave its head) into `out`.
 * Returns how many ring centres were pressed back out of the whale by more than 5 cm: the free tips curling in against
 * his skin (they're stopped on it).
 */
export function poseArms(squid: WhalePose, drive: ArmDrive, out: ArmChain[]): number {
  const { clock, swim, fight, grip, whale } = drive;
  const sp = squid.pitch;
  const sy = squid.yaw;
  const sr = squid.roll;
  const near = whale ? Math.hypot(whale.x - squid.x, whale.y - squid.y, whale.z - squid.z) < SPERM_WHALE.length + GIANT_SQUID.length : false;
  let pushed = 0;
  for (let i = 0; i < SQUID_ARMS.length; i++) {
    const arm = SQUID_ARMS[i]!;
    const chain = out[i]!;
    const n = arm.bones;
    const ds = arm.length / n;
    const dsb = ds / K; // bend per bone as at base size: the arm keeps its shape, just bigger
    const ca = Math.cos(arm.angle);
    const sa = Math.sin(arm.angle);
    // Root on the crown, heading back and splayed out; n starts pointing out from the axis (the suckers face in).
    const splay = (arm.tentacle ? 0.12 : 0.42) * (1 - 0.75 * swim) + 0.35 * fight;
    P[0] = ca * arm.ring;
    P[1] = sa * arm.ring;
    // (A little inside the head, so the crown hides where each tube starts.)
    P[2] = -0.1 * K;
    T[0] = ca * Math.sin(splay);
    T[1] = sa * Math.sin(splay);
    T[2] = Math.cos(splay);
    N[0] = ca * Math.cos(splay);
    N[1] = sa * Math.cos(splay);
    N[2] = -Math.sin(splay);
    // Waves along it: their amplitude (rad/m), wavelength and speed, each arm its own phase.
    const ph = hash(i, 1) * Math.PI * 2;
    const ph2 = hash(i, 2) * Math.PI * 2;
    const calm = arm.tentacle ? 0.55 : 1;
    const amp = (0.55 + 1.7 * fight) * (1 - 0.65 * swim) * calm;
    const lambda = (arm.tentacle ? 3.4 : 1.3) * K;
    const omega = 1.4 + 2.8 * fight;
    const tipCurl = arm.tentacle ? 0.4 : 2.6 * (1 - 0.6 * swim);
    // Drag: the tentacles, long and thin, stream back only when it's really moving.
    const drag = arm.tentacle ? 0.04 + 1.2 * swim : 0.25 + 2.2 * swim;
    for (let j = 0; j <= n; j++) {
      const k = j * 3;
      // Into the squid's world frame.
      const w = whaleToWorld(P[0], P[1], P[2], sp, sy, sr);
      chain.p[k] = squid.x + w[0];
      chain.p[k + 1] = squid.y + w[1];
      chain.p[k + 2] = squid.z + w[2];
      const wn = whaleToWorld(N[0], N[1], N[2], sp, sy, sr);
      chain.n[k] = wn[0];
      chain.n[k + 1] = wn[1];
      chain.n[k + 2] = wn[2];
      if (j === n) break;
      // Bend, then step.
      const s = j / n;
      const x = j * ds;
      const club = arm.tentacle ? smooth(0.82, 0.9, s) * 1.6 : 0;
      const kIn = tipCurl * Math.pow(smooth(0.5, 1, s), 2) + club + amp * (0.3 + s) * Math.sin((x / lambda) * Math.PI * 2 - clock * omega + ph);
      const kSide = amp * 0.7 * (0.2 + s) * Math.sin((x / (lambda * 1.3)) * Math.PI * 2 - clock * omega * 0.8 + ph2);
      B[0] = T[1] * N[2] - T[2] * N[1];
      B[1] = T[2] * N[0] - T[0] * N[2];
      B[2] = T[0] * N[1] - T[1] * N[0];
      for (let c = 0; c < 3; c++) T[c] = T[c]! + (-N[c]! * kIn + B[c]! * kSide) * dsb + (c === 2 ? drag * dsb * (0.3 + s) : 0);
      norm(T);
      const tn = T[0] * N[0] + T[1] * N[1] + T[2] * N[2];
      for (let c = 0; c < 3; c++) N[c] = N[c]! - T[c]! * tn;
      norm(N);
      for (let c = 0; c < 3; c++) P[c] = P[c]! + T[c]! * ds;
    }
    if (whale && (grip > 0 || near)) pushed += onWhale(i, chain, whale, grip, fight, clock);
    frames(chain, n);
  }
  return pushed;
}

/** Lays chain `i` onto the whale by `grip` and keeps every ring of it out of his head. */
function onWhale(i: number, chain: ArmChain, whale: WhalePose, grip: number, fight: number, clock: number): number {
  const arm = SQUID_ARMS[i]!;
  const wrap = WRAP[i]!;
  const n = arm.bones;
  const ds = arm.length / n;
  const { pitch, yaw, roll } = whale;
  const g = smooth(wrap.delay, wrap.delay + 0.45, grip);
  const L = SPERM_WHALE.length;
  const zMin = -L / 2 + 0.7;
  const zMax = -L / 2 + 7;
  let pushed = 0;
  // Where the root is round his head: the spiral starts there.
  const r0 = whaleToBody(chain.p[0]! - whale.x, chain.p[1]! - whale.y, chain.p[2]! - whale.z, pitch, yaw, roll);
  let theta = Math.atan2(r0[1], r0[0]);
  let z = Math.max(zMin, Math.min(zMax, r0[2]));
  for (let j = 0; j <= n; j++) {
    const k = j * 3;
    const s = j / n;
    const x = j * ds;
    const r = armRadius(arm, s);
    if (g > 0) {
      // Along the spiral (past the bridge), pressed onto his skin, squeezing in time with the struggle; the tip
      // works free.
      const along = Math.max(0, x - wrap.bridge);
      if (j > 0 && along > 0) {
        const rho = Math.max(0.5, spermHeadReach(z, theta));
        theta += (wrap.turn * ds * Math.cos(wrap.climb)) / rho;
        z = Math.max(zMin, Math.min(zMax, z - ds * Math.sin(wrap.climb)));
      }
      const squeeze = 0.012 * fight * Math.sin(clock * 5 + x * 3);
      const rad = spermHeadReach(z, theta) + r * 0.9 + 0.02 + squeeze;
      const wl = whaleToWorld(Math.cos(theta) * rad, Math.sin(theta) * rad, z, pitch, yaw, roll);
      const tipFree = arm.tentacle ? 0.2 : 0.45;
      const wgt = g * smooth(0, wrap.bridge + 0.5, x) * (1 - tipFree * smooth(0.8, 1, s));
      for (let c = 0; c < 3; c++) chain.p[k + c] = chain.p[k + c]! + (whale[c === 0 ? 'x' : c === 1 ? 'y' : 'z'] + wl[c]! - chain.p[k + c]!) * wgt;
      // Suckers onto his skin: n points out from him there.
      const on = whaleToWorld(Math.cos(theta), Math.sin(theta), 0, pitch, yaw, roll);
      for (let c = 0; c < 3; c++) chain.n[k + c] = chain.n[k + c]! + (on[c]! - chain.n[k + c]!) * wgt;
    }
    // Never inside him.
    const q = whaleToBody(chain.p[k]! - whale.x, chain.p[k + 1]! - whale.y, chain.p[k + 2]! - whale.z, pitch, yaw, roll);
    if (q[2] < -L / 2 - 0.3) continue;
    const a = Math.atan2(q[1], q[0]);
    const d = Math.hypot(q[0], q[1]);
    const min = spermHeadReach(q[2], a) + r * 0.85 + 0.01;
    if (q[2] >= -L / 2 && d < min) {
      const e = whaleToWorld((Math.cos(a) * (min - d)), (Math.sin(a) * (min - d)), 0, pitch, yaw, roll);
      chain.p[k] = chain.p[k]! + e[0];
      chain.p[k + 1] = chain.p[k + 1]! + e[1];
      chain.p[k + 2] = chain.p[k + 2]! + e[2];
      if (min - d > 0.05) pushed++;
    }
  }
  return pushed;
}

/** Recomputes each ring's frame from the final centres: tangent from its neighbours, n kept square to it. */
function frames(chain: ArmChain, n: number): void {
  const p = chain.p;
  for (let j = 0; j <= n; j++) {
    const a = Math.max(0, j - 1) * 3;
    const b = Math.min(n, j + 1) * 3;
    T[0] = p[b]! - p[a]!;
    T[1] = p[b + 1]! - p[a + 1]!;
    T[2] = p[b + 2]! - p[a + 2]!;
    norm(T);
    const k = j * 3;
    N[0] = chain.n[k]!;
    N[1] = chain.n[k + 1]!;
    N[2] = chain.n[k + 2]!;
    const tn = T[0] * N[0] + T[1] * N[1] + T[2] * N[2];
    for (let c = 0; c < 3; c++) N[c] = N[c]! - T[c]! * tn;
    norm(N);
    chain.n[k] = N[0];
    chain.n[k + 1] = N[1];
    chain.n[k + 2] = N[2];
    chain.b[k] = T[1] * N[2] - T[2] * N[1];
    chain.b[k + 1] = T[2] * N[0] - T[0] * N[2];
    chain.b[k + 2] = T[0] * N[1] - T[1] * N[0];
  }
}
