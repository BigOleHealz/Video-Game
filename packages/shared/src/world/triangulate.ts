/**
 * Ear clipping for a simple polygon (no holes): the triangles that tile it, as index triples into the ring, each wound
 * so its normal (b - a) x (c - a) points up, +Y (clockwise with x right and z up; the game's z runs south, so that is
 * counter-clockwise on a north-up map). Pure and deterministic. Used
 * for real Miami's flat ground colliders (physics.ts buildZone), where a coast is a few hundred vertices: the plain
 * O(n^2) clipping is a few milliseconds, and the result is cached per ring.
 */

type Ring = readonly (readonly [number, number])[];

const CACHE = new WeakMap<Ring, Uint32Array>();

/**
 * The ring's triangles, not cached: for a ring made on the spot (a building's roof, made once and dropped), whose entry
 * in triangulate's WeakMap would only be garbage for the collector to trace.
 */
export function triangulateOnce(ring: Ring): readonly number[] {
  return earClip(ring);
}

/** The ring's triangles (cached per ring). */
export function triangulate(ring: Ring): Uint32Array {
  let t = CACHE.get(ring);
  if (!t) CACHE.set(ring, (t = Uint32Array.from(earClip(ring))));
  return t;
}

/** Twice the signed area of (a, b, c) in (x, z): positive when they turn counter-clockwise with x right and z up. */
// (No array destructuring in this file's loops: it runs too rarely for V8 to optimise it, and unoptimised, each
// `[x, z] = p` and `[a, b] = [..]` allocated: ~40 MB of garbage a few seconds while the Miami zone filled in.)
const cross = (ring: Ring, a: number, b: number, c: number): number => {
  const pa = ring[a]!;
  const pb = ring[b]!;
  const pc = ring[c]!;
  return (pb[0] - pa[0]) * (pc[1] - pa[1]) - (pb[1] - pa[1]) * (pc[0] - pa[0]);
};

/** Whether p is inside or on triangle (a, b, c), wound counter-clockwise. */
function inTriangle(ring: Ring, a: number, b: number, c: number, p: number): boolean {
  return cross(ring, a, b, p) >= 0 && cross(ring, b, c, p) >= 0 && cross(ring, c, a, p) >= 0;
}

/**
 * Its working arrays are plain arrays, not typed ones: a typed array past 64 bytes has its store outside V8's heap, and
 * while the process's outside memory (Rapier's) is over V8's limit every such store set off a collection (the server's
 * Miami zone, triangulating roofs as it filled in, ran a scavenge or two a tick).
 */
function earClip(ring: Ring): number[] {
  const n = ring.length;
  if (n < 3) return [];
  let area2 = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area2 += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  // area2 < 0 is clockwise with x right and z up: walk the ring backwards so every ear turns counter-clockwise.
  const order = Array.from({ length: n }, (_, i) => (area2 < 0 ? n - 1 - i : i));
  const prev: number[] = new Array<number>(n).fill(0);
  const next: number[] = new Array<number>(n).fill(0);
  for (let k = 0; k < n; k++) {
    prev[order[k]!] = order[(k + n - 1) % n]!;
    next[order[k]!] = order[(k + 1) % n]!;
  }
  const same = (a: number, b: number) => ring[a]![0] === ring[b]![0] && ring[a]![1] === ring[b]![1];
  // Only a reflex (or straight) corner can lie inside a candidate ear: the convex ones never do, so the test looks at
  // those alone (earcut's rule): a roof of a few hundred corners clipped in a fraction of the time. The list is checked
  // lazily: a removed or since-convex corner is skipped.
  const removed: number[] = new Array<number>(n).fill(0);
  const reflex: number[] = new Array<number>(n).fill(0);
  const listed: number[] = new Array<number>(n).fill(0);
  const reflexList: number[] = [];
  for (let i = 0; i < n; i++) {
    if (cross(ring, prev[i]!, i, next[i]!) <= 0) {
      reflex[i] = listed[i] = 1;
      reflexList.push(i);
    }
  }
  const out: number[] = [];
  let left = n;
  let v = order[0]!;
  let stall = 0;
  const remove = (i: number) => {
    next[prev[i]!] = next[i]!;
    prev[next[i]!] = prev[i]!;
    removed[i] = 1;
    left--;
    // Its neighbours' corners changed (an ear's only ever turn convex; a forced cut's may not).
    for (let side = 0; side < 2; side++) {
      const k = side ? next[i]! : prev[i]!;
      const r = cross(ring, prev[k]!, k, next[k]!) <= 0 ? 1 : 0;
      if (r && !listed[k]) {
        listed[k] = 1;
        reflexList.push(k);
      }
      reflex[k] = r;
    }
  };
  while (left > 3) {
    const a = prev[v]!;
    const b = v;
    const c = next[v]!;
    const turn = cross(ring, a, b, c);
    let ear = turn > 0;
    if (ear) {
      for (let q = 0; q < reflexList.length; q++) {
        const p = reflexList[q]!;
        if (removed[p] || !reflex[p] || p === a || p === b || p === c) continue;
        if (same(p, a) || same(p, b) || same(p, c)) continue;
        if (inTriangle(ring, a, b, c, p)) {
          ear = false;
          break;
        }
      }
    }
    if (ear) {
      out.push(a, c, b);
      remove(b);
      v = c;
      stall = 0;
      continue;
    }
    // A vertex in line with its neighbours (or doubled) adds no area: drop it.
    if (turn === 0) {
      remove(b);
      v = c;
      stall = 0;
      continue;
    }
    v = c;
    if (++stall > 2 * left) {
      // Nothing clips cleanly (rounding on a near-degenerate ring): take the most convex corner left and go on.
      let best = v;
      let most = -Infinity;
      let p = v;
      for (let k = 0; k < left; k++, p = next[p]!) {
        const t = cross(ring, prev[p]!, p, next[p]!);
        if (t > most) {
          most = t;
          best = p;
        }
      }
      if (most > 0) out.push(prev[best]!, next[best]!, best);
      remove(best);
      v = next[best]!;
      stall = 0;
    }
  }
  if (left === 3 && cross(ring, prev[v]!, v, next[v]!) > 0) out.push(prev[v]!, next[v]!, v);
  return out;
}
