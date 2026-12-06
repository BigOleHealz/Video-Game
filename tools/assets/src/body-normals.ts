import type { Document, Primitive, Transform } from '@gltf-transform/core';

/**
 * Car models whose simplified bodies get their normals worked out again (`bodyNormals`). Their painted panels are thin
 * shells, an outer skin over an inner one: simplifying collapses edges across the two, and an outer triangle that keeps
 * an inner-skin vertex takes its inward normal with it, which drew as dark blotches over the doors and the boot.
 */
export const RENORMAL_MODELS: ReadonlySet<string> = new Set(['traffic-sedan', 'traffic-police', 'traffic-taxi', 'traffic-wagon', 'traffic-compact', 'traffic-pickup']);

/** Material names whose normals are worked out again: a car's paint. */
const BODY = /body/i;

/** Faces meeting at a vertex at more than this (radians) keep a crease between them: a bumper's edge, a sill. */
const CREASE = (50 * Math.PI) / 180;

/**
 * Vertex normals from the triangles around each vertex: area-weighted, and across vertices at the same position (a
 * texture seam splits one corner into two), leaving a crease where two faces meet at more than CREASE.
 */
export function smoothNormals(prim: Primitive): void {
  const position = prim.getAttribute('POSITION');
  const normal = prim.getAttribute('NORMAL');
  const indices = prim.getIndices();
  if (!position || !normal || !indices) return;
  const n = position.getCount();
  const p = new Float64Array(n * 3);
  const v = [0, 0, 0];
  for (let i = 0; i < n; i++) {
    position.getElement(i, v);
    p.set(v, i * 3);
  }
  const tris = indices.getCount() / 3;
  const face = new Float64Array(tris * 3);
  const corners: number[][] = Array.from({ length: n }, () => []);
  for (let t = 0; t < tris; t++) {
    const a = indices.getScalar(t * 3);
    const b = indices.getScalar(t * 3 + 1);
    const c = indices.getScalar(t * 3 + 2);
    const ux = p[b * 3]! - p[a * 3]!;
    const uy = p[b * 3 + 1]! - p[a * 3 + 1]!;
    const uz = p[b * 3 + 2]! - p[a * 3 + 2]!;
    const wx = p[c * 3]! - p[a * 3]!;
    const wy = p[c * 3 + 1]! - p[a * 3 + 1]!;
    const wz = p[c * 3 + 2]! - p[a * 3 + 2]!;
    // Unnormalised: its length is twice the area, which weights the average.
    face[t * 3] = uy * wz - uz * wy;
    face[t * 3 + 1] = uz * wx - ux * wz;
    face[t * 3 + 2] = ux * wy - uy * wx;
    corners[a]!.push(t);
    corners[b]!.push(t);
    corners[c]!.push(t);
  }
  // Vertices at the same spot (to a tenth of a millimetre) share their faces.
  const key = (i: number): string => `${Math.round(p[i * 3]! * 1e4)},${Math.round(p[i * 3 + 1]! * 1e4)},${Math.round(p[i * 3 + 2]! * 1e4)}`;
  const at = new Map<string, number[]>();
  for (let i = 0; i < n; i++) {
    const k = key(i);
    const list = at.get(k);
    if (list) list.push(i);
    else at.set(k, [i]);
  }
  const unit = (x: number, y: number, z: number): [number, number, number] => {
    const l = Math.hypot(x, y, z) || 1;
    return [x / l, y / l, z / l];
  };
  const cosCrease = Math.cos(CREASE);
  for (let i = 0; i < n; i++) {
    // The vertex's own faces say which way it faces; faces at the same spot within the crease angle of that join in.
    let ox = 0;
    let oy = 0;
    let oz = 0;
    for (const t of corners[i]!) {
      ox += face[t * 3]!;
      oy += face[t * 3 + 1]!;
      oz += face[t * 3 + 2]!;
    }
    if (!corners[i]!.length) continue;
    const own = unit(ox, oy, oz);
    let sx = 0;
    let sy = 0;
    let sz = 0;
    const seen = new Set<number>();
    for (const j of at.get(key(i))!) {
      for (const t of corners[j]!) {
        if (seen.has(t)) continue;
        seen.add(t);
        const f = unit(face[t * 3]!, face[t * 3 + 1]!, face[t * 3 + 2]!);
        if (f[0] * own[0] + f[1] * own[1] + f[2] * own[2] < cosCrease) continue;
        sx += face[t * 3]!;
        sy += face[t * 3 + 1]!;
        sz += face[t * 3 + 2]!;
      }
    }
    normal.setElement(i, unit(sx, sy, sz));
  }
}

/** A transform that works out the normals of every car-paint primitive again, after simplifying (see RENORMAL_MODELS). */
export function bodyNormals(): Transform {
  return (doc: Document): void => {
    for (const mesh of doc.getRoot().listMeshes()) {
      for (const prim of mesh.listPrimitives()) if (BODY.test(prim.getMaterial()?.getName() ?? '')) smoothNormals(prim);
    }
  };
}
