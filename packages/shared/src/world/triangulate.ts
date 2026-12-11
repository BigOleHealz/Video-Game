/**
 * Ear clipping for a simple polygon (no holes): the triangles that tile it, as index triples into the ring, each wound
 * so its normal (b - a) x (c - a) points up, +Y (clockwise with x right and z up; the game's z runs south, so that is
 * counter-clockwise on a north-up map). Pure and deterministic. Used
 * for real Miami's flat ground colliders (physics.ts buildZone), where a coast is a few hundred vertices: the plain
 * O(n^2) clipping is a few milliseconds, and the result is cached per ring.
 */

type Ring = readonly (readonly [number, number])[];

const CACHE = new WeakMap<Ring, Uint32Array>();

/** The ring's triangles (cached per ring). */
export function triangulate(ring: Ring): Uint32Array {
  let t = CACHE.get(ring);
  if (!t) CACHE.set(ring, (t = earClip(ring)));
  return t;
}

/** Twice the signed area of (a, b, c) in (x, z): positive when they turn counter-clockwise with x right and z up. */
const cross = (ring: Ring, a: number, b: number, c: number): number => {
  const [ax, az] = ring[a]!;
  const [bx, bz] = ring[b]!;
  const [cx, cz] = ring[c]!;
  return (bx - ax) * (cz - az) - (bz - az) * (cx - ax);
};

/** Whether p is inside or on triangle (a, b, c), wound counter-clockwise. */
function inTriangle(ring: Ring, a: number, b: number, c: number, p: number): boolean {
  return cross(ring, a, b, p) >= 0 && cross(ring, b, c, p) >= 0 && cross(ring, c, a, p) >= 0;
}

function earClip(ring: Ring): Uint32Array {
  const n = ring.length;
  if (n < 3) return new Uint32Array(0);
  let area2 = 0;
  for (let i = 0, j = n - 1; i < n; j = i++) area2 += ring[j]![0] * ring[i]![1] - ring[i]![0] * ring[j]![1];
  // area2 < 0 is clockwise with x right and z up: walk the ring backwards so every ear turns counter-clockwise.
  const order = Array.from({ length: n }, (_, i) => (area2 < 0 ? n - 1 - i : i));
  const prev = new Int32Array(n);
  const next = new Int32Array(n);
  for (let k = 0; k < n; k++) {
    prev[order[k]!] = order[(k + n - 1) % n]!;
    next[order[k]!] = order[(k + 1) % n]!;
  }
  const same = (a: number, b: number) => ring[a]![0] === ring[b]![0] && ring[a]![1] === ring[b]![1];
  const out: number[] = [];
  let left = n;
  let v = order[0]!;
  let stall = 0;
  const remove = (i: number) => {
    next[prev[i]!] = next[i]!;
    prev[next[i]!] = prev[i]!;
    left--;
  };
  while (left > 3) {
    const [a, b, c] = [prev[v]!, v, next[v]!];
    const turn = cross(ring, a, b, c);
    let ear = turn > 0;
    if (ear) {
      // No other vertex (of those left) inside or on the candidate: only reflex ones can be, but checking all is simpler.
      for (let p = next[c]!; p !== a; p = next[p]!) {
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
        if (t > most) [most, best] = [t, p];
      }
      if (most > 0) out.push(prev[best]!, next[best]!, best);
      remove(best);
      v = next[best]!;
      stall = 0;
    }
  }
  if (left === 3 && cross(ring, prev[v]!, v, next[v]!) > 0) out.push(prev[v]!, next[v]!, v);
  return Uint32Array.from(out);
}
