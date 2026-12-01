import type { Document, Node } from '@gltf-transform/core';

/**
 * Mocap clips made from a CMU take (tools/rig/rocketbox.py) take the pelvis height from the take's first frame, so a span
 * that starts already crouched (the bank hostages' cower hold and the way back up) is stood at full height with the
 * body bent under it: the person hangs half a metre off the floor. This puts the pelvis back where the planted feet
 * need it: each keyframe of the named clips lowers the root by the height of the lowest foot point in that pose.
 *
 * `fadeIn` clips ramp the correction in over their length, for a clip that starts standing (its first frame is a real
 * standing pose, so it must not dip) and ends in the crouch.
 */
export interface GroundSpec {
  /** Clips corrected in full on every keyframe. */
  full: readonly string[];
  /** Clips whose correction ramps from nothing at the start to full at the end. */
  fadeIn: readonly string[];
}

/** Clip sets (manifest id) that carry crouched poses recorded with the standing pelvis height. */
export const GROUNDED_SETS: Record<string, GroundSpec> = {
  'rocketbox/female-hostage': { full: ['cowerHold', 'cowerOut'], fadeIn: ['cowerIn'] },
  'rocketbox/male-hostage': { full: ['cowerHold', 'cowerOut'], fadeIn: ['cowerIn'] },
};

type Mat = number[]; // column-major 4x4

function mul(a: Mat, b: Mat): Mat {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
}

function compose(t: ArrayLike<number>, q: ArrayLike<number>, s: ArrayLike<number>): Mat {
  const [x, y, z, w] = [q[0]!, q[1]!, q[2]!, q[3]!];
  const xx = x * x, yy = y * y, zz = z * z, xy = x * y, xz = x * z, yz = y * z, wx = w * x, wy = w * y, wz = w * z;
  return [
    (1 - 2 * (yy + zz)) * s[0]!, 2 * (xy + wz) * s[0]!, 2 * (xz - wy) * s[0]!, 0,
    2 * (xy - wz) * s[1]!, (1 - 2 * (xx + zz)) * s[1]!, 2 * (yz + wx) * s[1]!, 0,
    2 * (xz + wy) * s[2]!, 2 * (yz - wx) * s[2]!, (1 - 2 * (xx + yy)) * s[2]!, 0,
    t[0]!, t[1]!, t[2]!, 1,
  ];
}

/** Height of the lowest foot/toe point of the skeleton at `time`, in the clip's own space (the root's translation included). */
export function lowestFoot(nodes: readonly Node[], pose: (node: Node, time: number) => { t: ArrayLike<number>; r: ArrayLike<number> }, time: number): number {
  const parent = new Map<Node, Node>();
  for (const n of nodes) for (const c of n.listChildren()) parent.set(c, n);
  let low = Infinity;
  for (const n of nodes) {
    if (!/ (L|R) (Foot|Toe0)$/.test(n.getName())) continue;
    const chain: Node[] = [];
    for (let p: Node | undefined = n; p; p = parent.get(p)) chain.unshift(p);
    let m: Mat = compose([0, 0, 0], [0, 0, 0, 1], [1, 1, 1]);
    for (const c of chain) {
      const p = pose(c, time);
      m = mul(m, compose(p.t, p.r, c.getScale()));
    }
    low = Math.min(low, m[13]!);
  }
  return low;
}

/** Applies the spec to the clips of `doc` in place. Returns how far (m) each corrected clip's root was lowered at most, by name. */
export function groundClips(doc: Document, spec: GroundSpec): Record<string, number> {
  const nodes = doc.getRoot().listNodes();
  const root = nodes.find((n) => n.getName() === 'Bip01');
  const result: Record<string, number> = {};
  if (!root) return result;
  for (const anim of doc.getRoot().listAnimations()) {
    const full = spec.full.includes(anim.getName());
    if (!full && !spec.fadeIn.includes(anim.getName())) continue;
    const channels = anim.listChannels();
    const tracks = new Map<Node, { t?: { times: ArrayLike<number>; values: ArrayLike<number> }; r?: { times: ArrayLike<number>; values: ArrayLike<number> } }>();
    for (const ch of channels) {
      const n = ch.getTargetNode();
      if (!n) continue;
      const e = tracks.get(n) ?? {};
      const sampler = ch.getSampler()!;
      const track = { times: sampler.getInput()!.getArray()!, values: sampler.getOutput()!.getArray()! };
      if (ch.getTargetPath() === 'translation') e.t = track;
      else if (ch.getTargetPath() === 'rotation') e.r = track;
      tracks.set(n, e);
    }
    const key = (times: ArrayLike<number>, time: number): number => {
      let k = 0;
      while (k + 1 < times.length && times[k + 1]! <= time + 1e-6) k++;
      return k;
    };
    const pose = (node: Node, time: number) => {
      const e = tracks.get(node);
      let t: ArrayLike<number> = node.getTranslation();
      let r: ArrayLike<number> = node.getRotation();
      if (e?.t) { const k = key(e.t.times, time); t = [e.t.values[k * 3]!, e.t.values[k * 3 + 1]!, e.t.values[k * 3 + 2]!]; }
      if (e?.r) { const k = key(e.r.times, time); r = [e.r.values[k * 4]!, e.r.values[k * 4 + 1]!, e.r.values[k * 4 + 2]!, e.r.values[k * 4 + 3]!]; }
      return { t, r };
    };
    const rootTrack = tracks.get(root)?.t;
    if (!rootTrack) continue;
    const times = rootTrack.times;
    const values = Float32Array.from(rootTrack.values as ArrayLike<number>);
    const end = times[times.length - 1]! || 1;
    let worst = 0;
    for (let i = 0; i < times.length; i++) {
      const w = full ? 1 : Math.min(1, times[i]! / end);
      const drop = lowestFoot(nodes, pose, times[i]!) * w;
      values[i * 3 + 1] = values[i * 3 + 1]! - drop;
      worst = Math.max(worst, drop);
    }
    for (const ch of channels) {
      if (ch.getTargetNode() === root && ch.getTargetPath() === 'translation') ch.getSampler()!.getOutput()!.setArray(values);
    }
    result[anim.getName()] = worst;
  }
  return result;
}

/** The lowest foot point (m above the floor) at each root keyframe of clip `name`, as the clip stands now. */
export function footClearance(doc: Document, name: string): number[] {
  const copy = doc; // read-only use: groundClips with an empty spec leaves the data alone
  const nodes = copy.getRoot().listNodes();
  const anim = copy.getRoot().listAnimations().find((a) => a.getName() === name);
  const root = nodes.find((n) => n.getName() === 'Bip01');
  if (!anim || !root) return [];
  const tracks = new Map<Node, { t?: [ArrayLike<number>, ArrayLike<number>]; r?: [ArrayLike<number>, ArrayLike<number>] }>();
  for (const ch of anim.listChannels()) {
    const n = ch.getTargetNode()!;
    const e = tracks.get(n) ?? {};
    const pair: [ArrayLike<number>, ArrayLike<number>] = [ch.getSampler()!.getInput()!.getArray()!, ch.getSampler()!.getOutput()!.getArray()!];
    if (ch.getTargetPath() === 'translation') e.t = pair;
    else if (ch.getTargetPath() === 'rotation') e.r = pair;
    tracks.set(n, e);
  }
  const at = (times: ArrayLike<number>, time: number) => {
    let k = 0;
    while (k + 1 < times.length && times[k + 1]! <= time + 1e-6) k++;
    return k;
  };
  const pose = (node: Node, time: number) => {
    const e = tracks.get(node);
    let t: ArrayLike<number> = node.getTranslation();
    let r: ArrayLike<number> = node.getRotation();
    if (e?.t) { const k = at(e.t[0], time); t = [e.t[1][k * 3]!, e.t[1][k * 3 + 1]!, e.t[1][k * 3 + 2]!]; }
    if (e?.r) { const k = at(e.r[0], time); r = [e.r[1][k * 4]!, e.r[1][k * 4 + 1]!, e.r[1][k * 4 + 2]!, e.r[1][k * 4 + 3]!]; }
    return { t, r };
  };
  const times = tracks.get(root)?.t?.[0] ?? [];
  return Array.from(times, (time) => lowestFoot(nodes, pose, time));
}
