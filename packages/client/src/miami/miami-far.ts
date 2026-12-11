import * as THREE from 'three/webgpu';
import { attribute, cameraFar, cameraPosition, cameraViewMatrix, float, mix, positionGeometry, select, smoothstep, uniform, vec4 } from 'three/tsl';
import { groundFieldOf, MASSING_FOOT, type MiamiGroundField, miamiBaseY, miamiGroundY, prismRings, squareIndex, triangulate, type Land, type MiamiBlockout } from '@game/shared';
import { squeezePastFar } from '../far-layers';
import { AERIAL_FAR, AERIAL_MAX, AERIAL_NEAR, HAZE_DAY_COLOR, HAZE_NIGHT_COLOR } from '../skyline';
import { clipToBox, drain, stepFor } from './miami-ground';
import { MASSING_AO, massingTone, ROOF_SHADE, wallShade } from './miami-blockout-view';

/**
 * Real Miami past the camera's far plane (720 m on Low, 1280 m on Medium): its ground and every building as a box, drawn
 * in along their sight lines (squeezePastFar) and hazed like the other far layers. Without it the land stopped at the
 * far plane in a hard straight line with the far sea beyond (from the air over South Beach, about 700 m short of the
 * north end). Each fragment nearer than the far plane is dropped, so the proxy shows only where the real ground and
 * massing are clipped, and never fights them. One mesh per PROXY_TILES square, drawn only when the square is in the
 * view's sides and reaches past the far plane (it can't be frustum-culled: the far plane would always cull it).
 * Belongs to MiamiView: built with the blockout and freed with it.
 */

/** The proxy's squares (grid.ts: Miami tiles a side, 2 km): few enough draws, small enough that the ones behind the camera drop out. */
const PROXY_TILES = 8;
/**
 * The ground is cut into cells this big (m) so a triangle's interpolated true position (for the far-plane test) stays
 * within a metre or so of the truth: the squeeze moves each vertex by its own ratio, which bends a long triangle.
 */
const GROUND_CELL = 128;
/** Prisms lower or smaller than this are left out (a few pixels past the far plane). */
const MIN_HEIGHT = 3;
/** Between the build's steps (step): pieces of the land's triangles cut into cells, buildings boxed, about a millisecond. */
const FAR_PIECES_A_STEP = 600;
const BUILDINGS_A_STEP = 40;
const MIN_AREA = 30;
/** The town's ground from afar: paving, asphalt and lawn together. */
const GROUND = new THREE.Color(0x8f8c84);
const SAND = new THREE.Color(0xd2c4a2);
/** How much sky light reaches the ground (its textures' occlusion near by) and the massing (MASSING_AO, as near). */
const GROUND_AO = 0.5;
/** The far ground's lift over Miami's ground (a centimetre, as the near paving). */
const GROUND_LIFT = 0.01;

class Part {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  readonly ao: number[] = [];
  readonly idx: number[] = [];
  get vertices(): number {
    return this.pos.length / 3;
  }
  vertex(x: number, y: number, z: number, n: readonly [number, number, number], c: THREE.Color, ao: number): void {
    this.pos.push(x, y, z);
    this.nrm.push(n[0], n[1], n[2]);
    this.col.push(c.r, c.g, c.b);
    this.ao.push(ao);
  }
}

/** The smallest-area rectangle round a ring (rotating calipers over its convex hull), its corners in order round it. */
export function minAreaRect(ring: readonly (readonly [number, number])[]): [number, number][] {
  const pts = [...ring].map(([x, z]) => [x, z] as [number, number]).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: [number, number], a: [number, number], b: [number, number]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: [number, number][] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: [number, number][] = [];
  for (const p of pts.reverse()) {
    while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, p) <= 0) upper.pop();
    upper.push(p);
  }
  const hull = [...lower.slice(0, -1), ...upper.slice(0, -1)];
  let best: [number, number][] = [];
  let bestArea = Infinity;
  for (let i = 0; i < hull.length; i++) {
    const [ax, az] = hull[i]!;
    const [bx, bz] = hull[(i + 1) % hull.length]!;
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const [ux, uz] = [(bx - ax) / len, (bz - az) / len];
    let [u0, u1, v0, v1] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const [x, z] of hull) {
      const u = x * ux + z * uz;
      const v = -x * uz + z * ux;
      [u0, u1, v0, v1] = [Math.min(u0, u), Math.max(u1, u), Math.min(v0, v), Math.max(v1, v)];
    }
    const area = (u1 - u0) * (v1 - v0);
    if (area < bestArea) {
      bestArea = area;
      const at = (u: number, v: number): [number, number] => [u * ux - v * uz, u * uz + v * ux];
      best = [at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1)];
    }
  }
  return best;
}

export class MiamiFar {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly haze = uniform(HAZE_DAY_COLOR.clone());
  private readonly tiles: { mesh: THREE.Mesh; sphere: THREE.Sphere }[] = [];
  private readonly frustum = new THREE.Frustum();
  private readonly matrix = new THREE.Matrix4();
  /** The build, while it runs (step). */
  private job: Generator<void, void> | null;
  /** Triangles in all its meshes, and those drawn this frame (tests and the debug readout). */
  readonly counts = { tiles: 0, triangles: 0, drawn: 0 };

  /** `field`: the ground heights it stands on (world/miami/ground.ts): the lands' own unless a test gives one. */
  constructor(d: MiamiBlockout, lands: readonly Land[], field: MiamiGroundField | null = groundFieldOf(lands)) {
    this.group.name = 'miami-far';
    // Lit as the near view is (a standard surface), its sky light cut by each vertex's `ao` as the near ground's
    // textures cut theirs: flat-coloured and unoccluded, the ground and sand went the sky's pale grey at grazing angles.
    const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 0, name: 'miami-far' });
    m.aoNode = attribute<'float'>('ao', 'float');
    squeezePastFar(m);
    // The true position (the geometry is in world space): its view depth decides whether the real view draws it.
    const depth = cameraViewMatrix.mul(vec4(positionGeometry, 1)).z.negate();
    const trueDist = positionGeometry.sub(cameraPosition).length();
    // Hazed from nothing at the far plane (the real view past it is unhazed, so the two meet without a step) to the
    // other far layers' most over the same span (AERIAL_NEAR to AERIAL_FAR).
    const amount = smoothstep(cameraFar, cameraFar.add(AERIAL_FAR - AERIAL_NEAR), trueDist).mul(AERIAL_MAX);
    const base = attribute<'vec3'>('color', 'vec3');
    m.colorNode = mix(base, this.haze, amount);
    m.emissiveNode = this.haze.mul(amount).mul(0.35);
    m.opacityNode = select(depth.lessThan(cameraFar), float(0), float(1));
    m.alphaTest = 0.5;
    this.material = m;
    this.job = this.build(d, lands, field);
  }

  /** Builds on for about `ms` this frame (MiamiView.update): the meshes join the group as they're made. True once done. */
  step(ms: number): boolean {
    if (this.job && stepFor(this.job, ms)) this.job = null;
    return !this.job;
  }

  /** Builds it all now (tests). */
  buildAll(): void {
    if (this.job) drain(this.job);
    this.job = null;
  }

  private *build(d: MiamiBlockout, lands: readonly Land[], field: MiamiGroundField | null): Generator<void, void> {
    const m = this.material;
    const parts = new Map<string, Part>();
    const at = (x: number, z: number) => {
      const key = `${squareIndex(x, PROXY_TILES)},${squareIndex(z, PROXY_TILES)}`;
      return parts.get(key) ?? parts.set(key, new Part()).get(key)!;
    };
    const up = [0, 1, 0] as const;
    // On Miami's ground heights (world/miami/ground.ts): far off, each piece's corners on them (a few metres off a curve is lost in the haze).
    // The ground: every land's polygon in GROUND_CELL pieces.
    const C = GROUND_CELL;
    for (const l of lands) {
      const ring = l.outline;
      if (!ring || l.kind === 'bridge') continue;
      const tone = l.kind === 'sand' ? SAND : GROUND;
      const tris = triangulate(ring);
      yield;
      let work = 0;
      for (let t = 0; t < tris.length; t += 3) {
        // (Counted in pieces cut, not triangles: ear clipping's slivers cross dozens of cells each.)
        if (work >= FAR_PIECES_A_STEP) {
          work = 0;
          yield;
        }
        const tri = [ring[tris[t]!]!, ring[tris[t + 1]!]!, ring[tris[t + 2]!]!].map(([x, z]) => [x, z] as [number, number]);
        const xs = tri.map((p) => p[0]);
        const zs = tri.map((p) => p[1]);
        for (let cx = Math.floor(Math.min(...xs) / C); cx <= Math.floor(Math.max(...xs) / C); cx++) {
          for (let cz = Math.floor(Math.min(...zs) / C); cz <= Math.floor(Math.max(...zs) / C); cz++) {
            const piece = clipToBox(tri, cx * C, (cx + 1) * C, cz * C, (cz + 1) * C);
            work++;
            if (piece.length < 3) continue;
            const part = at((cx + 0.5) * C, (cz + 0.5) * C);
            const v0 = part.vertices;
            for (const [x, z] of piece) part.vertex(x, miamiGroundY(x, z, field) + GROUND_LIFT, z, up, tone, GROUND_AO);
            // Up-facing whichever way the land is wound.
            const [a, b, c] = [piece[0]!, piece[1]!, piece[2]!];
            const flip = (b[1] - a[1]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[1] - a[1]) < 0;
            for (let k = 1; k + 1 < piece.length; k++) part.idx.push(v0, flip ? v0 + k + 1 : v0 + k, flip ? v0 + k : v0 + k + 1);
          }
        }
      }
    }
    // Every prism as its smallest rectangle: four walls and a roof, toned as the near massing is.
    const foot = new THREE.Color();
    const head = new THREE.Color();
    const roof = new THREE.Color();
    for (let b = 0; b < d.ids.length; b++) {
      if (b && b % BUILDINGS_A_STEP === 0) yield;
      let tallest = 0;
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) tallest = Math.max(tallest, d.prismTop[p]!);
      const tone = massingTone(d.ids[b]!, tallest);
      roof.copy(tone).multiplyScalar(ROOF_SHADE);
      // On its base (ground.ts miamiBaseY), as the near massing stands.
      const base = miamiBaseY(d, b, field);
      for (let p = d.buildingPrism[b]!; p < d.buildingPrism[b + 1]!; p++) {
        const above = d.prismBottom[p]! > 0 ? d.prismBottom[p]! : MASSING_FOOT;
        foot.copy(tone).multiplyScalar(wallShade(above));
        head.copy(tone).multiplyScalar(wallShade(d.prismTop[p]!));
        if (d.prismTop[p]! < MIN_HEIGHT) continue;
        const top = base + d.prismTop[p]!;
        const bottom = base + above;
        const rect = minAreaRect(prismRings(d, p)[0]!);
        if (rect.length < 4) continue;
        const [r0, r1, r2] = [rect[0]!, rect[1]!, rect[2]!];
        if (Math.hypot(r1[0] - r0[0], r1[1] - r0[1]) * Math.hypot(r2[0] - r1[0], r2[1] - r1[1]) < MIN_AREA) continue;
        const cx = rect.reduce((s, q) => s + q[0], 0) / 4;
        const cz = rect.reduce((s, q) => s + q[1], 0) / 4;
        const part = at(cx, cz);
        for (let i = 0; i < 4; i++) {
          const [x0, z0] = rect[i]!;
          const [x1, z1] = rect[(i + 1) % 4]!;
          const len = Math.hypot(x1 - x0, z1 - z0) || 1;
          // Outward: away from the rectangle's middle.
          let [nx, nz] = [(z1 - z0) / len, -(x1 - x0) / len];
          if (nx * ((x0 + x1) / 2 - cx) + nz * ((z0 + z1) / 2 - cz) < 0) [nx, nz] = [-nx, -nz];
          const v0 = part.vertices;
          const n = [nx, 0, nz] as const;
          part.vertex(x0, bottom, z0, n, foot, MASSING_AO);
          part.vertex(x1, bottom, z1, n, foot, MASSING_AO);
          part.vertex(x1, top, z1, n, head, MASSING_AO);
          part.vertex(x0, top, z0, n, head, MASSING_AO);
          // Wound to face n: (v0, v1, v2) faces (x1 - x0, 0, z1 - z0) x (0, 1, 0) = (-(z1 - z0), 0, x1 - x0).
          const facing = -(z1 - z0) * nx + (x1 - x0) * nz > 0;
          if (facing) part.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
          else part.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
        }
        const v0 = part.vertices;
        for (const [x, z] of rect) part.vertex(x, top, z, up, roof, MASSING_AO);
        const [a, bq, c] = [rect[0]!, rect[1]!, rect[2]!];
        const flip = (bq[1] - a[1]) * (c[0] - a[0]) - (bq[0] - a[0]) * (c[1] - a[1]) < 0;
        if (flip) part.idx.push(v0, v0 + 2, v0 + 1, v0, v0 + 3, v0 + 2);
        else part.idx.push(v0, v0 + 1, v0 + 2, v0, v0 + 2, v0 + 3);
      }
    }
    for (const part of parts.values()) {
      if (!part.idx.length) continue;
      // An attribute a step (a square's arrays run to a few hundred thousand numbers).
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(part.pos, 3));
      yield;
      g.setAttribute('normal', new THREE.Float32BufferAttribute(part.nrm, 3));
      yield;
      g.setAttribute('color', new THREE.Float32BufferAttribute(part.col, 3));
      yield;
      g.setAttribute('ao', new THREE.Float32BufferAttribute(part.ao, 1));
      yield;
      g.setIndex(part.idx);
      yield;
      g.computeBoundingSphere();
      const mesh = new THREE.Mesh(g, m);
      mesh.name = 'miami-far';
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      mesh.visible = false;
      this.group.add(mesh);
      this.tiles.push({ mesh, sphere: g.boundingSphere!.clone() });
      this.counts.tiles++;
      this.counts.triangles += part.idx.length / 3;
      yield;
    }
  }

  /** Once a frame: shows the squares in the view's sides that reach past the far plane. */
  update(camera: THREE.PerspectiveCamera): void {
    this.matrix.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.matrix, camera.coordinateSystem);
    // The four sides and the near plane (three's order: sides, far, near): never the far, which would drop them all.
    const sides = [...this.frustum.planes.slice(0, 4), this.frustum.planes[5]!];
    let drawn = 0;
    for (const { mesh, sphere } of this.tiles) {
      const past = camera.position.distanceTo(sphere.center) + sphere.radius > camera.far;
      mesh.visible = past && sides.every((p) => p.distanceToPoint(sphere.center) >= -sphere.radius);
      if (mesh.visible) drawn += mesh.geometry.index!.count / 3;
    }
    this.counts.drawn = drawn;
  }

  setNight(night: number): void {
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const { mesh } of this.tiles) mesh.geometry.dispose();
    this.tiles.length = 0;
    this.material.dispose();
  }
}
