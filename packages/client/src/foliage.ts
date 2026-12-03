import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { AssetLibrary } from './assets';

/**
 * Clipped boxwood and flowering shrubs for the casino grounds, in three layers:
 *  - a body: the hedge or topiary's solid form (rounded, hand-clipped bumps), dark, under the boxwood leaf maps;
 *  - leaf cards: thousands of small alpha-tested boxwood leaf clumps scattered over the body, in one instanced draw, which
 *    give the silhouette its fuzz and the surface its depth;
 *  - rose shrubs: a dark mound, tufts of rose leaf sprigs and blossoms (real photographed textures from the asset
 *    library, `props/garden/rose-cards`), as two more instanced draws.
 * A view collects shapes, then `build()` makes the meshes. Everything is seeded, so the layout is the same every load.
 */

export interface FoliageOptions {
  /** Lit by, and casting, the sun's shadows (Medium and High). */
  shadows: boolean;
  /** 0 on High, 1 on Medium and Low (as the other casino views take it). */
  lod: number;
  assets: AssetLibrary | null;
  /**
   * Tightly clipped boxwood (a formal parterre): smaller, denser leaf cards lying close to the clipped form, a gentler
   * bump and a lighter body, so the hedge reads as a crisp, fine-leaved surface rather than a loose shrub.
   */
  fine?: boolean;
}

/** What `fine` does to the cards: their size, how many a square metre, and how far they tilt off the surface. */
const FINE = { scale: 0.6, density: 1.6, tilt: 0.3, bump: 0.5 } as const;

/**
 * Leaf cards per square metre of hedge surface, by tier. Low has few, a bit larger (CARD_SCALE): at 26 a square metre,
 * Casa Luma's ~27k alpha-tested cards took Low from 3.8 to 1 fps inside its garden in software rendering.
 */
const DENSITY = { low: 10, medium: 62, high: 100 } as const;
/** Leaf card size, by tier: Low's fewer cards are larger, so the hedge still reads as leafy, not as a bare body. */
const CARD_SCALE = { low: 1.25, medium: 1, high: 1 } as const;
/** Boxwood leaf maps repeat once per this many metres (`tile` in materials.json). */
const LEAF_TILE = 0.6;

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lattice(x: number, y: number, z: number): number {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(z, 1274126177);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** Smooth value noise in [0, 1]. */
function noise(x: number, y: number, z: number): number {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const fx = x - ix, fy = y - iy, fz = z - iz;
  const s = (t: number): number => t * t * (3 - 2 * t);
  const u = s(fx), v = s(fy), w = s(fz);
  const l = (a: number, b: number, c: number): number => lattice(ix + a, iy + b, iz + c);
  const x00 = l(0, 0, 0) + (l(1, 0, 0) - l(0, 0, 0)) * u;
  const x10 = l(0, 1, 0) + (l(1, 1, 0) - l(0, 1, 0)) * u;
  const x01 = l(0, 0, 1) + (l(1, 0, 1) - l(0, 0, 1)) * u;
  const x11 = l(0, 1, 1) + (l(1, 1, 1) - l(0, 1, 1)) * u;
  const y0 = x00 + (x10 - x00) * v;
  const y1 = x01 + (x11 - x01) * v;
  return y0 + (y1 - y0) * w;
}

/** A leaf clump's placement: where, which way the surface faces, how big, how lit (0 = deep in shade, 1 = sunlit). */
interface Spot {
  x: number;
  y: number;
  z: number;
  nx: number;
  ny: number;
  nz: number;
  size: number;
  shade: number;
}

interface RosePlan {
  x: number;
  y: number;
  z: number;
  scale: number;
}

/** The boxwood leaf clump: ~70 small glossy oval leaves, overlapping, on a transparent ground. */
function clumpTexture(): THREE.CanvasTexture {
  const S = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = S;
  const g = canvas.getContext('2d')!;
  const rng = mulberry32(7);
  const leaves = 78;
  for (let i = 0; i < leaves; i++) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng()) * S * 0.4;
    const x = S / 2 + Math.cos(a) * d;
    const y = S / 2 + Math.sin(a) * d;
    const len = 30 + rng() * 14;
    const lit = i / leaves;
    const light = 15 + lit * 16 + rng() * 7;
    g.save();
    g.translate(x, y);
    g.rotate(rng() * Math.PI * 2);
    g.beginPath();
    g.ellipse(0, 0, len / 2, len * 0.28, 0, 0, Math.PI * 2);
    g.fillStyle = `hsl(${96 + rng() * 16} ${44 + rng() * 14}% ${light}%)`;
    g.fill();
    g.strokeStyle = `hsla(${88 + rng() * 10} 30% ${light + 16}% / 0.55)`;
    g.lineWidth = 1.3;
    g.beginPath();
    g.moveTo(-len / 2, 0);
    g.lineTo(len / 2, 0);
    g.stroke();
    g.strokeStyle = `hsla(100 50% ${Math.max(6, light - 9)}% / 0.7)`;
    g.lineWidth = 1;
    g.stroke(new Path2D(`M ${-len * 0.45} 0 A ${len * 0.5} ${len * 0.28} 0 0 0 ${len * 0.45} 0`));
    g.restore();
  }
  // Transparent pixels still blend into the mip chain: make them leaf-dark, not black.
  const img = g.getImageData(0, 0, S, S);
  for (let i = 0; i < img.data.length; i += 4) {
    if (img.data[i + 3]! < 8) {
      img.data[i] = 24;
      img.data[i + 1] = 44;
      img.data[i + 2] = 16;
    }
  }
  g.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A stretch of foliage that can be hidden after it's built (a hedge panel a car smashes): its bodies and its leaf cards. */
export interface FoliagePiece {
  bodies: readonly [number, number];
  cards: readonly [number, number];
}

export class FoliageView {
  readonly group = new THREE.Group();
  private mark: { bodies: number; cards: number } | null = null;
  /** After build: where each body's vertices start in the merged body, the meshes, and what hidden pieces covered. */
  private bodyStarts: number[] = [];
  private bodyMesh: THREE.Mesh | null = null;
  private cardMesh: THREE.InstancedMesh | null = null;
  private readonly hidden = new Map<FoliagePiece, { positions: Float32Array; cards: Float32Array }>();
  private readonly bodies: THREE.BufferGeometry[] = [];
  private readonly spots: Spot[] = [];
  private readonly roses: RosePlan[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly rng: () => number;
  private readonly density: number;
  private readonly cardScale: number;
  private readonly cell: number;
  private readonly bump: number;
  private readonly tilt: number;
  private disposed = false;

  constructor(name: string, private readonly o: FoliageOptions, seed = 1) {
    this.group.name = name;
    this.rng = mulberry32(seed);
    this.density = (!o.shadows ? DENSITY.low : o.lod === 0 ? DENSITY.high : DENSITY.medium) * (o.fine ? FINE.density : 1);
    this.cardScale = (!o.shadows ? CARD_SCALE.low : o.lod === 0 ? CARD_SCALE.high : CARD_SCALE.medium) * (o.fine ? FINE.scale : 1);
    this.bump = o.fine ? FINE.bump : 1;
    this.tilt = o.fine ? FINE.tilt : 0.7;
    this.cell = !o.shadows ? 0.4 : o.lod === 0 ? 0.2 : 0.28;
  }

  /**
   * A clipped hedge: a rounded box standing on `y0`, as long as 2·hx by 2·hz, up to `y1`, centred on x, z. `ends` keeps the
   * short faces covered too (the long garden beds are seen from every side).
   */
  hedge(x: number, z: number, hx: number, hz: number, y0: number, y1: number): void {
    const hy = (y1 - y0) / 2;
    const r = Math.min(0.2, hx * 0.9, hz * 0.9, hy * 0.9);
    // Fine (thin, low) hedges need a few rows across every face, or the rounded shoulders facet and the leaf maps smear
    // where a face's top row takes the top's mapping.
    const min = this.o.fine ? 4 : 1;
    const seg = (size: number): number => Math.max(min, Math.round(size / this.cell));
    const geo = new THREE.BoxGeometry(hx * 2, hy * 2, hz * 2, seg(hx * 2), seg(hy * 2), seg(hz * 2));
    this.shape(geo, (px, py, pz) => this.roundedBox(px, py, pz, hx, hy, hz, r), x, y0 + hy, z, 0.045 * this.bump);
    // Leaf cards on the sides and top.
    const H = y1 - y0;
    const faces: { area: number; make: (u: number, v: number) => [number, number, number, number, number, number] }[] = [
      { area: hx * 2 * H, make: (u, v) => [x + (u * 2 - 1) * hx, y0 + 0.06 + v * (H - 0.06), z + hz, 0, 0, 1] },
      { area: hx * 2 * H, make: (u, v) => [x + (u * 2 - 1) * hx, y0 + 0.06 + v * (H - 0.06), z - hz, 0, 0, -1] },
      { area: hz * 2 * H, make: (u, v) => [x + hx, y0 + 0.06 + v * (H - 0.06), z + (u * 2 - 1) * hz, 1, 0, 0] },
      { area: hz * 2 * H, make: (u, v) => [x - hx, y0 + 0.06 + v * (H - 0.06), z + (u * 2 - 1) * hz, -1, 0, 0] },
      { area: hx * 2 * hz * 2, make: (u, v) => [x + (u * 2 - 1) * hx, y1, z + (v * 2 - 1) * hz, 0, 1, 0] },
    ];
    for (const f of faces) {
      const n = Math.round(f.area * this.density);
      for (let i = 0; i < n; i++) {
        const [px, py, pz, nx, ny, nz] = f.make(this.rng(), this.rng());
        if (this.o.fine) {
          // Clipped tight: the card sits on the rounded form itself, facing out of it, so the shoulders stay crisp.
          const [sx, sy, sz, mx, my, mz] = this.roundedBox(px - x, py - (y0 + hy), pz - z, hx, hy, hz, r);
          this.spot(x + sx, y0 + hy + sy, z + sz, mx || nx, my || ny, mz || nz, (py - y0) / H);
          continue;
        }
        // Near the top edge the surface rolls over: tilt toward up.
        const roll = ny === 1 ? 0 : THREE.MathUtils.smoothstep(py, y1 - 0.3, y1);
        this.spot(px, py, pz, nx * (1 - roll), ny + roll, nz * (1 - roll), (py - y0) / H);
      }
    }
  }

  /** A clipped boxwood ball (an ellipsoid with radii rx, ry, rz) centred on x, y, z. */
  ball(x: number, y: number, z: number, rx: number, ry = rx, rz = rx): void {
    // Low's balls are coarser: a parterre has over a hundred of them, and at 24 by 16 they were most of its triangles.
    const [w, h] = this.cell < 0.25 ? [36, 24] : !this.o.shadows ? [14, 9] : [24, 16];
    const geo = new THREE.SphereGeometry(1, w, h);
    this.shape(geo, (px, py, pz) => [px * rx, py * ry, pz * rz, px / rx, py / ry, pz / rz], x, y, z, 0.04 * this.bump);
    const area = 4 * Math.PI * Math.pow((Math.pow(rx * ry, 1.6) + Math.pow(rx * rz, 1.6) + Math.pow(ry * rz, 1.6)) / 3, 1 / 1.6);
    const n = Math.round(area * this.density);
    for (let i = 0; i < n; i++) {
      const u = this.rng() * 2 - 1;
      const a = this.rng() * Math.PI * 2;
      const s = Math.sqrt(1 - u * u);
      const dx = s * Math.cos(a), dy = u, dz = s * Math.sin(a);
      // The ellipsoid's normal is the gradient: (dx/rx, dy/ry, dz/rz).
      this.spot(x + dx * rx, y + dy * ry, z + dz * rz, dx / rx, dy / ry, dz / rz, (dy + 1) / 2);
    }
  }

  /** A rose shrub, `scale` times a 0.9 m bush, standing on y. */
  rose(x: number, y: number, z: number, scale = 1): void {
    this.roses.push({ x, y, z, scale });
    this.ball(x, y + 0.3 * scale, z, 0.42 * scale, 0.3 * scale, 0.42 * scale);
  }

  /** Rounded-box surface: returns the displaced position and the outward normal for a point on the plain box. */
  private roundedBox(px: number, py: number, pz: number, hx: number, hy: number, hz: number, r: number): [number, number, number, number, number, number] {
    const ix = hx - r, iy = hy - r, iz = hz - r;
    const cx = Math.max(-ix, Math.min(ix, px));
    const cy = Math.max(-iy, Math.min(iy, py));
    const cz = Math.max(-iz, Math.min(iz, pz));
    const dx = px - cx, dy = py - cy, dz = pz - cz;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return [px, py, pz, 0, 0, 0];
    return [cx + (dx / len) * r, cy + (dy / len) * r, cz + (dz / len) * r, dx / len, dy / len, dz / len];
  }

  /**
   * Bakes a shape's vertices into world space: rounded by `form`, bumped by noise along the normal, with vertex colour
   * for ambient occlusion and patchy tone, and UVs in metres from the dominant axis (so the leaf maps never stretch).
   */
  private shape(geo: THREE.BufferGeometry, form: (px: number, py: number, pz: number) => [number, number, number, number, number, number], cx: number, cy: number, cz: number, bump: number): void {
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    const nor = geo.getAttribute('normal') as THREE.BufferAttribute;
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    const color = new Float32Array(pos.count * 3);
    let minY = Infinity, maxY = -Infinity;
    for (let i = 0; i < pos.count; i++) {
      minY = Math.min(minY, pos.getY(i));
      maxY = Math.max(maxY, pos.getY(i));
    }
    for (let i = 0; i < pos.count; i++) {
      const fx = nor.getX(i), fy = nor.getY(i), fz = nor.getZ(i);
      let [x, y, z, nx, ny, nz] = form(pos.getX(i), pos.getY(i), pos.getZ(i));
      if (nx === 0 && ny === 0 && nz === 0) [nx, ny, nz] = [fx, fy, fz];
      const wx = cx + x, wy = cy + y, wz = cz + z;
      const b = (noise(wx * 3.1, wy * 3.1, wz * 3.1) - 0.5) * bump * 2 + (noise(wx * 9, wy * 9, wz * 9) - 0.5) * bump;
      x += nx * b;
      y += ny * b;
      z += nz * b;
      pos.setXYZ(i, x, y, z);
      const nl = Math.hypot(nx, ny, nz) || 1;
      nor.setXYZ(i, nx / nl, ny / nl, nz / nl);
      // Metres, by the axis the face looks along.
      const ax = Math.abs(nx), ay = Math.abs(ny), az = Math.abs(nz);
      const wx2 = cx + x, wy2 = cy + y, wz2 = cz + z;
      if (ay >= ax && ay >= az) uv.setXY(i, wx2 / LEAF_TILE, wz2 / LEAF_TILE);
      else if (ax >= az) uv.setXY(i, wz2 / LEAF_TILE, wy2 / LEAF_TILE);
      else uv.setXY(i, wx2 / LEAF_TILE, wy2 / LEAF_TILE);
      // Darker at the foot and in the hollows, lighter on the crown, with broad patches of tone.
      const t = (pos.getY(i) - minY) / Math.max(1e-3, maxY - minY);
      const tone = 0.82 + 0.18 * noise(wx2 * 0.7, wy2 * 0.7, wz2 * 0.7);
      const ao = 0.42 + 0.58 * Math.pow(THREE.MathUtils.clamp(t * 1.4, 0, 1), 0.7);
      const c = tone * ao;
      color[i * 3] = c;
      color[i * 3 + 1] = c;
      color[i * 3 + 2] = c;
    }
    // World space from here on. Normals are the rounded form's own, so the box's seams stay smooth.
    pos.needsUpdate = true;
    nor.needsUpdate = true;
    geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    geo.translate(cx, cy, cz);
    this.bodies.push(geo);
  }

  private spot(x: number, y: number, z: number, nx: number, ny: number, nz: number, shade: number): void {
    const l = Math.hypot(nx, ny, nz) || 1;
    this.spots.push({ x, y, z, nx: nx / l, ny: ny / l, nz: nz / l, size: (0.15 + this.rng() * 0.1) * this.cardScale, shade });
  }

  /** Leaf cards planned so far (each one alpha-tested quad once built). */
  get cards(): number {
    return this.spots.length;
  }

  /** Starts a piece: everything added until `endPiece` can be hidden and shown again after the build (setHidden). */
  beginPiece(): void {
    this.mark = { bodies: this.bodies.length, cards: this.spots.length };
  }

  endPiece(): FoliagePiece {
    const mark = this.mark ?? { bodies: this.bodies.length, cards: this.spots.length };
    this.mark = null;
    return { bodies: [mark.bodies, this.bodies.length], cards: [mark.cards, this.spots.length] };
  }

  /**
   * Hides a built piece (its body collapses to a point, its leaf cards to nothing) or shows it again as it was. Cheap
   * enough for an event (a wall breaking or standing again), not for every frame: it re-uploads the body's positions.
   */
  setHidden(piece: FoliagePiece, hide: boolean): void {
    const body = this.bodyMesh?.geometry.getAttribute('position') as THREE.BufferAttribute | undefined;
    const cards = this.cardMesh;
    if (hide === this.hidden.has(piece)) return;
    const v0 = this.bodyStarts[piece.bodies[0]] ?? 0;
    const v1 = this.bodyStarts[piece.bodies[1]] ?? v0;
    const [c0, c1] = piece.cards;
    if (hide) {
      const positions = body ? (body.array as Float32Array).slice(v0 * 3, v1 * 3) : new Float32Array();
      const saved = new Float32Array((c1 - c0) * 16);
      if (cards) for (let i = c0; i < c1; i++) saved.set(cards.instanceMatrix.array.subarray(i * 16, i * 16 + 16), (i - c0) * 16);
      this.hidden.set(piece, { positions, cards: saved });
      if (body && v1 > v0) {
        const [x, y, z] = [body.getX(v0), body.getY(v0), body.getZ(v0)];
        for (let i = v0; i < v1; i++) body.setXYZ(i, x, y, z);
      }
      if (cards) for (let i = c0; i < c1; i++) cards.instanceMatrix.array.fill(0, i * 16, i * 16 + 16);
    } else {
      const saved = this.hidden.get(piece)!;
      this.hidden.delete(piece);
      if (body) (body.array as Float32Array).set(saved.positions, v0 * 3);
      if (cards) cards.instanceMatrix.array.set(saved.cards, c0 * 16);
    }
    if (body) body.needsUpdate = true;
    if (cards) cards.instanceMatrix.needsUpdate = true;
  }

  /** Makes the meshes from everything added. Call once. */
  build(): void {
    const { shadows, assets } = this.o;
    // Body.
    if (this.bodies.length) {
      let start = 0;
      this.bodyStarts = this.bodies.map((g) => {
        const at = start;
        start += g.getAttribute('position').count;
        return at;
      });
      this.bodyStarts.push(start);
      const merged = mergeGeometries(this.bodies, false)!;
      for (const g of this.bodies) g.dispose();
      this.bodies.length = 0;
      const body = new THREE.MeshStandardNodeMaterial({ color: 0x5f7a4a, roughness: 0.9, metalness: 0, vertexColors: true });
      this.owned.push(body);
      void this.leafMaps(body);
      const mesh = new THREE.Mesh(merged, body);
      this.bodyMesh = mesh;
      mesh.castShadow = shadows;
      mesh.receiveShadow = true;
      this.owned.push(merged);
      this.group.add(mesh);
    }
    this.buildCards();
    if (assets?.has('props/garden/rose-cards') && this.roses.length) void this.buildRoses(assets);
  }

  /** The boxwood leaf maps under the cards, when the asset build has them. */
  private async leafMaps(body: THREE.MeshStandardNodeMaterial): Promise<void> {
    const { assets } = this.o;
    const entry = assets?.material('boxwood');
    if (!assets || !entry) return;
    const size = this.o.lod === 0 ? 1024 : 512;
    const files = entry.sizes[size] ?? entry.sizes[512];
    if (!files) return;
    try {
      const load = async (file: string | undefined, srgb: boolean): Promise<THREE.Texture | null> => {
        if (!file) return null;
        // Shared with every other hedge (and anything else drawing the set): one upload, given back on dispose.
        const t = await assets.setTexture(file, { srgb, anisotropy: 4 });
        const give = { dispose: () => assets.releaseTexture(t) };
        if (this.disposed) give.dispose();
        else this.owned.push(give);
        return t;
      };
      const [map, normal] = await Promise.all([load(files.color, true), load(files.normal, false)]);
      if (this.disposed) return;
      body.map = map;
      body.normalMap = normal;
      body.normalScale.setScalar(1.2);
      body.color.set(this.o.fine ? 0x6a8656 : 0x56704a);
      body.needsUpdate = true;
    } catch (e) {
      console.warn('boxwood maps failed to load', e);
    }
  }

  private buildCards(): void {
    if (!this.spots.length) return;
    const tex = clumpTexture();
    const mat = new THREE.MeshStandardNodeMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.55, metalness: 0, color: 0xffffff });
    this.owned.push(tex, mat);
    const quad = new THREE.PlaneGeometry(1, 1);
    this.owned.push(quad);
    const mesh = new THREE.InstancedMesh(quad, mat, this.spots.length);
    this.cardMesh = mesh;
    const m = new THREE.Matrix4(), basis = new THREE.Matrix4();
    const up = new THREE.Vector3(0, 1, 0);
    const n = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), roll = new THREE.Quaternion();
    const q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    this.spots.forEach((sp, i) => {
      // Tilt the card a little off the surface so neighbours don't line up, then spin it about its own normal.
      n.set(sp.nx + (this.rng() - 0.5) * this.tilt, sp.ny + (this.rng() - 0.5) * this.tilt, sp.nz + (this.rng() - 0.5) * this.tilt).normalize();
      x.crossVectors(up, n);
      if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
      x.normalize();
      y.crossVectors(n, x);
      basis.makeBasis(x, y, n);
      q.setFromRotationMatrix(basis);
      roll.setFromAxisAngle(n.set(0, 0, 1), this.rng() * Math.PI * 2);
      q.multiply(roll);
      p.set(sp.x + sp.nx * 0.012, sp.y + sp.ny * 0.012, sp.z + sp.nz * 0.012);
      s.setScalar(sp.size * (0.9 + 0.5 * sp.shade));
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      const lum = 0.42 + 0.55 * Math.pow(sp.shade, 0.8) + (this.rng() - 0.5) * 0.18;
      c.setRGB(lum * (0.92 + this.rng() * 0.12), lum, lum * (0.88 + this.rng() * 0.1));
      mesh.setColorAt(i, c);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.castShadow = false;
    mesh.receiveShadow = this.o.shadows;
    this.spots.length = 0;
    this.group.add(mesh);
  }

  /** Rose shrubs: leaf-sprig tufts and blossoms, from the library's rose textures. */
  private async buildRoses(assets: AssetLibrary): Promise<void> {
    let flowerMap: THREE.Texture | null = null;
    let leafMap: THREE.Texture | null = null;
    try {
      const gltf = await assets.gltf('props/garden/rose-cards', 0);
      gltf.scene.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
        if (mat?.name === 'rose-flower') flowerMap = mat.map;
        if (mat?.name === 'rose-leaves') leafMap = mat.map;
      });
    } catch (e) {
      console.warn('rose cards failed to load', e);
      return;
    }
    if (this.disposed || !flowerMap || !leafMap) return;
    const rng = mulberry32(99);
    const leafCount = 34, flowerCount = 14;
    // Each leaf tuft: four sprigs from the atlas (one per quadrant) fanned about the stem.
    const parts: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 4; k++) {
      const g = new THREE.PlaneGeometry(0.34, 0.34);
      const uv = g.getAttribute('uv') as THREE.BufferAttribute;
      const u0 = (k % 2) * 0.5, v0 = Math.floor(k / 2) * 0.5;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, u0 + uv.getX(i) * 0.5, 1 - (v0 + (1 - uv.getY(i)) * 0.5) - 0);
      g.rotateZ((k * Math.PI) / 2 + 0.4);
      g.rotateX((k % 2 ? -1 : 1) * 0.45);
      parts.push(g);
    }
    const tuft = mergeGeometries(parts, false)!;
    for (const g of parts) g.dispose();
    const leafMat = new THREE.MeshStandardNodeMaterial({ map: leafMap, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.6, color: 0x9db888 });
    const flowerMat = new THREE.MeshStandardNodeMaterial({ map: flowerMap, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.55, color: 0xffffff });
    const flowerQuad = new THREE.PlaneGeometry(0.17, 0.17);
    this.owned.push(tuft, leafMat, flowerMat, flowerQuad);
    const total = this.roses.length;
    const leaves = new THREE.InstancedMesh(tuft, leafMat, total * leafCount);
    const flowers = new THREE.InstancedMesh(flowerQuad, flowerMat, total * flowerCount);
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), c = new THREE.Color();
    const up = new THREE.Vector3(0, 1, 0), n = new THREE.Vector3(), x = new THREE.Vector3(), y = new THREE.Vector3(), basis = new THREE.Matrix4();
    const orient = (nx: number, ny: number, nz: number, spin: number): void => {
      n.set(nx, ny, nz).normalize();
      x.crossVectors(up, n);
      if (x.lengthSq() < 1e-4) x.set(1, 0, 0);
      x.normalize();
      y.crossVectors(n, x);
      basis.makeBasis(x, y, n);
      q.setFromRotationMatrix(basis);
      q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), spin));
    };
    let li = 0, fi = 0;
    for (const r of this.roses) {
      const R = 0.46 * r.scale, H = 0.62 * r.scale;
      for (let i = 0; i < leafCount; i++) {
        // On a dome: polar angle from the top (never below the waist).
        const th = Math.acos(1 - rng() * 0.92);
        const ph = rng() * Math.PI * 2;
        const dx = Math.sin(th) * Math.cos(ph), dy = Math.cos(th), dz = Math.sin(th) * Math.sin(ph);
        orient(dx, dy * 1.2 + 0.1, dz, rng() * Math.PI * 2);
        p.set(r.x + dx * R, r.y + 0.12 * r.scale + dy * H, r.z + dz * R);
        s.setScalar(r.scale * (0.85 + rng() * 0.5));
        m.compose(p, q, s);
        leaves.setMatrixAt(li, m);
        const lum = 0.4 + 0.42 * dy + (rng() - 0.5) * 0.2;
        leaves.setColorAt(li, c.setRGB(lum, lum, lum * 0.9));
        li++;
      }
      for (let i = 0; i < flowerCount; i++) {
        const th = Math.acos(1 - rng() * 0.8);
        const ph = rng() * Math.PI * 2;
        const dx = Math.sin(th) * Math.cos(ph), dy = Math.cos(th), dz = Math.sin(th) * Math.sin(ph);
        orient(dx * 0.7, dy + 0.35, dz * 0.7, rng() * Math.PI * 2);
        p.set(r.x + dx * (R + 0.05), r.y + 0.12 * r.scale + dy * (H + 0.05), r.z + dz * (R + 0.05));
        s.setScalar(r.scale * (0.9 + rng() * 0.5));
        m.compose(p, q, s);
        flowers.setMatrixAt(fi, m);
        // The photographed blossom is deep crimson: brighten most, push some toward pink.
        const pink = rng() < 0.4;
        flowers.setColorAt(fi, pink ? c.setRGB(2.0, 0.75, 1.05) : c.setRGB(1.5 + rng() * 0.4, 0.55, 0.55));
        fi++;
      }
    }
    leaves.instanceMatrix.needsUpdate = true;
    flowers.instanceMatrix.needsUpdate = true;
    leaves.receiveShadow = flowers.receiveShadow = this.o.shadows;
    this.group.add(leaves, flowers);
  }

  dispose(): void {
    this.disposed = true;
    // The library's rose textures belong to the library; everything in `owned` is ours.
    for (const o of this.owned) o.dispose();
    this.group.traverse((o) => (o as THREE.InstancedMesh).dispose?.());
    this.group.removeFromParent();
  }
}
