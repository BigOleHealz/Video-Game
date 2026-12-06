import * as THREE from 'three/webgpu';
import { cameraPosition, color, float, mix, modelWorldMatrix, positionGeometry, smoothstep, uniform, vec4 } from 'three/tsl';
import { WATER_LEVEL, type VehicleSnapshot } from '@game/shared';
import { squeezePastFar } from './far-layers';
import { AERIAL_FAR, AERIAL_MAX, AERIAL_NEAR, HAZE_DAY_COLOR, HAZE_NIGHT_COLOR } from './skyline';

/**
 * The destroyer seen from far off: a few hundred flat-shaded triangles in her shape (hull, bridge, mast, funnels,
 * hangar, gun) in haze grey, squeezed past the far plane so she sits on the horizon from anywhere in the bay. Drawn
 * wherever marine.ts isn't drawing her model: past `Marine.bigRange`, and nearer while her LOD is still loading.
 *
 * Her frame is the hull's (bow toward -Z, waterline at 0), measured off the DDG-125 model. The proxy stops at the
 * waterline: a squeezed hull below it would show through the sea, which is squeezed to nearly the same depth.
 *
 * Register `group` with FarLayers (it hides it under water). Belongs to the world session.
 */
export class WarshipProxy {
  readonly group = new THREE.Group();
  private readonly geometry = destroyerSilhouette();
  private readonly material = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0, flatShading: true });
  private readonly haze = uniform(HAZE_DAY_COLOR.clone());
  private readonly meshes = new Map<number, THREE.Mesh>();

  constructor() {
    this.group.name = 'warship-far';
    squeezePastFar(this.material, positionGeometry, true);
    // The skyline's aerial perspective, from the true distance (before the squeeze), as the far shore and the highway.
    const world = modelWorldMatrix.mul(vec4(positionGeometry, 1)).xyz;
    const amount = float(0.04).add(smoothstep(float(AERIAL_NEAR), float(AERIAL_FAR), world.sub(cameraPosition).length()).mul(AERIAL_MAX));
    this.material.colorNode = mix(color(0x7d848b), this.haze, amount);
    this.material.emissiveNode = this.haze.mul(amount).mul(0.35);
    this.material.name = 'warship-far';
  }

  /** `ships` are the destroyers this frame; `drawn(id)` says marine.ts has her model up, so the proxy stands down. */
  update(ships: readonly VehicleSnapshot[], drawn: (id: number) => boolean, sunk: (id: number) => number): void {
    const seen = new Set<number>();
    for (const v of ships) {
      seen.add(v.id);
      let mesh = this.meshes.get(v.id);
      if (!mesh) {
        mesh = new THREE.Mesh(this.geometry, this.material);
        mesh.name = `warship-far ${v.id}`;
        mesh.frustumCulled = false;
        mesh.matrixAutoUpdate = false;
        this.meshes.set(v.id, mesh);
        this.group.add(mesh);
      }
      mesh.visible = !drawn(v.id) && sunk(v.id) < 2 && (v.y ?? WATER_LEVEL) > WATER_LEVEL - 2;
      if (!mesh.visible) continue;
      mesh.matrix.makeRotationY(v.yaw).setPosition(v.x, (v.y ?? WATER_LEVEL) - sunk(v.id), v.z);
      mesh.matrixWorldNeedsUpdate = true;
    }
    for (const [id, mesh] of this.meshes) {
      if (seen.has(id)) continue;
      this.group.remove(mesh);
      this.meshes.delete(id);
    }
  }

  setNight(night: number): void {
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
  }

  /** Triangles in her silhouette (tests). */
  get triangles(): number {
    return this.geometry.getAttribute('position').count / 3;
  }

  /** Proxies drawn now (tests and the debug hook). */
  shown(): number[] {
    return [...this.meshes].filter(([, m]) => m.visible).map(([id]) => id);
  }

  dispose(): void {
    this.group.clear();
    this.meshes.clear();
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** One station of the hull loft: along the hull (z, bow at -Z), its half-beam at the deck and its deck height. */
const HULL: readonly (readonly [z: number, halfBeam: number, deck: number])[] = [
  [-76, 0.2, 10.6],
  [-66, 3.2, 10.2],
  [-52, 6.4, 9.9],
  [-36, 8.9, 9.6],
  [-20, 10.2, 9.4],
  [-8, 10.4, 6],
  [30, 10.3, 5.8],
  [52, 9.8, 3.4],
  [76, 8.6, 3.2],
];

/** Boxes on deck: [x0, x1, y0, y1, z0, z1], then the mast as a tapered column. */
const BOXES: readonly (readonly [number, number, number, number, number, number])[] = [
  // The 5-inch gun's mount and barrel.
  [-2, 2, 9.6, 12, -48, -44],
  [-0.25, 0.25, 10.8, 11.3, -55, -48],
  // The forward vertical launchers' raised deck, and the bridge block (two tiers, the bridge wings across the top).
  [-5, 5, 9.6, 10.6, -40, -34],
  [-7.2, 7.2, 9.4, 14.5, -31, -9],
  [-6.2, 6.2, 14.5, 18, -28, -14],
  [-9.6, 9.6, 16.5, 17.6, -27, -22],
  // The aft deckhouse, the funnels (with their caps) and the Phalanx deck.
  [-6.6, 6.6, 6, 13.5, -9, 40],
  [-2.4, 2.4, 13.5, 22.5, -7.5, -1.5],
  [-2.4, 2.4, 13.5, 22, 10.5, 16.5],
  [-3.2, 3.2, 13.5, 14.4, 24, 31],
  // The hangar and the helideck's rail line.
  [-7.4, 7.4, 5.8, 10.6, 38, 52],
];

/** Her silhouette in the hull frame: a non-indexed triangle soup with flat normals (about 300 triangles). */
export function destroyerSilhouette(): THREE.BufferGeometry {
  const pos: number[] = [];
  const quad = (a: number[], b: number[], c: number[], d: number[]): void => {
    pos.push(...a, ...b, ...c, ...a, ...c, ...d);
  };
  // The hull: each station's port and starboard deck edge and waterline, lofted; the deck on top, the transom aft.
  for (let i = 0; i < HULL.length - 1; i++) {
    const [z0, w0, d0] = HULL[i]!;
    const [z1, w1, d1] = HULL[i + 1]!;
    // The waterline is narrower than the deck edge forward (her flare), the same amidships.
    const f0 = Math.min(1, 0.55 + (z0 + 76) / 70);
    const f1 = Math.min(1, 0.55 + (z1 + 76) / 70);
    for (const s of [1, -1]) {
      const a = [s * w0 * f0, 0, z0];
      const b = [s * w1 * f1, 0, z1];
      const c = [s * w1, d1, z1];
      const d = [s * w0, d0, z0];
      if (s > 0) quad(b, a, d, c);
      else quad(a, b, c, d);
    }
    quad([-w1, d1, z1], [w1, d1, z1], [w0, d0, z0], [-w0, d0, z0]);
  }
  const [zt, wt, dt] = HULL[HULL.length - 1]!;
  quad([-wt, 0, zt], [wt, 0, zt], [wt, dt, zt], [-wt, dt, zt]);
  for (const [x0, x1, y0, y1, z0, z1] of BOXES) box(quad, x0, x1, y0, y1, z0, z1);
  // The mast: a tapered column from the bridge roof to her masthead, with a yard across.
  taper(quad, 0, -12.5, 18, 41.5, 2.2, 0.25);
  box(quad, -5, 5, 31, 31.6, -13, -12);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

type Quad = (a: number[], b: number[], c: number[], d: number[]) => void;

/** An axis-aligned box's five visible faces (no bottom), wound outward. */
function box(quad: Quad, x0: number, x1: number, y0: number, y1: number, z0: number, z1: number): void {
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]);
  quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]);
  quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]);
  quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]);
  quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]);
}

/** A square column at (x, z) narrowing from half-width `r0` at y0 to `r1` at y1, its four sides wound outward. */
function taper(quad: Quad, x: number, z: number, y0: number, y1: number, r0: number, r1: number): void {
  const c = (r: number, y: number, sx: number, sz: number) => [x + sx * r, y, z + sz * r];
  const corners: [number, number][] = [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1],
  ];
  for (let i = 0; i < 4; i++) {
    const [ax, az] = corners[i]!;
    const [bx, bz] = corners[(i + 1) % 4]!;
    quad(c(r0, y0, ax, az), c(r0, y0, bx, bz), c(r1, y1, bx, bz), c(r1, y1, ax, az));
  }
}
