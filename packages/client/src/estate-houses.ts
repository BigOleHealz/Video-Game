import * as THREE from 'three/webgpu';
import { DOOR_HEIGHT, furnitureExtent, LUMA_BAY, MARE_ROOF, type Estate, type House, type HouseDoor, type HousePart, type HouseSurface, type SafeView } from '@game/shared';
import type { AssetLibrary } from './assets';
import type { Kit } from './kit/kit-view';
import { shadowProxy, type CasterPart } from './shadow-casters';

/**
 * Lantern Point's walk-in mansions (shared/estates/houses.ts), drawn where they stand: Palazzo Mare in warm stucco with
 * stone piers and cornices, shuttered upper windows and a tiled hip roof; Casa Luma in glass between bronze mullions
 * and pale stone, under a floating roof. The architecture is merged per surface (about ten draws for both houses and
 * one shadow proxy) and drawn within the draw distance. The interiors (furniture models, the safes, a few warm lights)
 * are built when you come near a house and freed when you leave; doors swing or slide open for anyone at them.
 */

/** Interiors build inside this distance of a house's bounds and free beyond the second (m). */
const INTERIOR_NEAR = 45;
const INTERIOR_FAR = 65;
/** A door opens when someone is this close to it (m), at this rate (fraction a second). */
const DOOR_REACH = 2.4;
const DOOR_RATE = 2.2;

/** Model ids (assets/models/props/estate/*.glb, CC0 from Poly Haven: see CREDITS.md) by furniture kind. */
const MODELS: Record<string, string> = Object.fromEntries(
  [
    'sofa-classic',
    'armchair-classic',
    'armchair-green',
    'coffee-table-carved',
    'console-carved',
    'table-round-pedestal',
    'dining-chair-tufted',
    'chandelier-brass',
    'bust-marble',
    'vase-blue-white',
    'sofa-chesterfield',
    'lounge-chair-mid-century',
    'armchair-modern',
    'coffee-table-modern',
    'sideboard-modern',
    'pendant-globe',
    'ottoman-leather',
    'stool-metal',
    'plant-potted',
  ].map((k) => [k, `props/estate/${k}`]),
);

// Colours (sRGB) per house and surface: the old game's palettes.
const MARE = { stucco: 0xf2c9a1, stone: 0xecdfc6, slab: 0xf1e5ca, shutter: 0x5f8571, iron: 0x2c2b28, walnut: 0x5a3a28 };
const LUMA = { stone: 0xc6b79b, slab: 0xe5ddc6, bronze: 0x595647, teak: 0xa87954, charcoal: 0x2f312d, linen: 0xeae0cd };

type Bucket = 'stucco' | 'plaster' | 'floor' | 'worktop' | 'wood' | 'metal' | 'pane' | 'window' | 'linen';

/** Positions, normals, metre UVs and colours of boxes, for one material. */
class Geo {
  position: number[] = [];
  normal: number[] = [];
  uv: number[] = [];
  color: number[] = [];
  index: number[] = [];

  /** An axis-aligned box from (x0, y0, z0) to (x1, y1, z1), UVs in metres on every face. */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, rgb: [number, number, number]): void {
    const faces: [number[], number[], number[], number[], number[]][] = [
      // normal, then four corners (counter-clockwise from outside)
      [[1, 0, 0], [x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]],
      [[-1, 0, 0], [x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]],
      [[0, 1, 0], [x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]],
      [[0, -1, 0], [x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      [[0, 0, 1], [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]],
      [[0, 0, -1], [x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]],
    ];
    for (const [n, ...corners] of faces) {
      const base = this.position.length / 3;
      for (const c of corners) {
        this.position.push(c[0]!, c[1]!, c[2]!);
        this.normal.push(n[0]!, n[1]!, n[2]!);
        // Metres along the face: X or Z across, Y up (top and bottom faces use X and Z).
        if (n[1] !== 0) this.uv.push(c[0]!, c[2]!);
        else this.uv.push(n[0] !== 0 ? c[2]! : c[0]!, c[1]!);
        this.color.push(...rgb);
      }
      this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.color, 3));
    g.setIndex(this.index);
    g.computeBoundingSphere();
    return g;
  }

  caster(): CasterPart {
    return { position: new Float32Array(this.position), index: this.index };
  }
}

const linear = (hex: number): [number, number, number] => {
  const c = new THREE.Color(hex);
  return [c.r, c.g, c.b];
};

/** Kit-tinted stucco multiplies its texture by the vertex colour; plain materials take the colour as it is. */
function bucketOf(house: House, surface: HouseSurface): Bucket | null {
  switch (surface) {
    case 'stucco':
    case 'stone':
    case 'slab':
      return 'stucco';
    case 'plaster':
      return 'plaster';
    case 'floor':
      return 'floor';
    case 'worktop':
      return 'worktop';
    case 'wood':
      return 'wood';
    case 'metal':
      return 'metal';
    case 'pane':
      return 'pane';
    case 'window':
      return 'window';
    case 'roof':
      return house.id === 'palazzo' ? null : 'stucco';
  }
}

function colourOf(house: House, surface: HouseSurface): number {
  const palazzo = house.id === 'palazzo';
  switch (surface) {
    case 'stucco':
      return MARE.stucco;
    case 'stone':
      return palazzo ? MARE.stone : LUMA.stone;
    case 'slab':
      return palazzo ? MARE.slab : LUMA.slab;
    case 'plaster':
      return palazzo ? 0xefe4d0 : 0xf3f1ec;
    case 'floor':
      return palazzo ? 0xe8dcc6 : 0xd9cdb9;
    case 'worktop':
      return palazzo ? 0xe9e2d6 : 0x2b2c2e;
    case 'wood':
      return palazzo ? MARE.walnut : 0xb08a62;
    case 'metal':
      return palazzo ? MARE.iron : LUMA.bronze;
    default:
      return 0xffffff;
  }
}

/** The tiled hip roof over Palazzo Mare's penthouse, with a canvas tile texture (old palazzo-mare-view.js hipRoof). */
function hipRoof(): { mesh: THREE.Mesh; texture: THREE.Texture } {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const c = canvas.getContext('2d')!;
  for (let i = 0; i < 128; i++) {
    const t = Math.sin(((i % 32) / 32) * Math.PI);
    c.fillStyle = `rgb(${Math.round(128 + 60 * t)},${Math.round(62 + 34 * t)},${Math.round(42 + 24 * t)})`;
    c.fillRect(i, 0, 1, 128);
  }
  for (let row = 0; row < 4; row++) {
    c.fillStyle = 'rgba(60,28,18,.45)';
    c.fillRect(0, row * 32 + 28, 128, 4);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  const { x, z, w, d, bottom, pitch } = MARE_ROOF;
  const y = bottom;
  const [x0, x1, z0, z1] = [x - w / 2, x + w / 2, z - d / 2, z + d / 2];
  const half = d / 2;
  const rise = half * Math.tan(pitch);
  const ridge = y + rise;
  const [a0, a1] = [x0 + half, x1 - half];
  const slope = Math.hypot(half, rise);
  const pos: number[] = [];
  const uv: number[] = [];
  const tri = (...v: [number, number, number, number, number][]) => {
    for (const [px, py, pz, u, vv] of v) {
      pos.push(px, py, pz);
      uv.push(u / 1.15, vv / 1.15);
    }
  };
  tri([x0, y, z0, x0, 0], [a0, ridge, z, a0, slope], [x1, y, z0, x1, 0]);
  tri([a0, ridge, z, a0, slope], [a1, ridge, z, a1, slope], [x1, y, z0, x1, 0]);
  tri([x0, y, z1, x0, 0], [x1, y, z1, x1, 0], [a0, ridge, z, a0, slope]);
  tri([a0, ridge, z, a0, slope], [x1, y, z1, x1, 0], [a1, ridge, z, a1, slope]);
  tri([x0, y, z1, z1, 0], [a0, ridge, z, z, slope], [x0, y, z0, z0, 0]);
  tri([x1, y, z0, z0, 0], [a1, ridge, z, z, slope], [x1, y, z1, z1, 0]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardNodeMaterial({ map: texture, color: 0xf0d0c0, roughness: 0.8 }));
  mesh.name = 'estate-houses:roof';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return { mesh, texture };
}

/** Facade dressing: Palazzo Mare's keystones, louvred shutters and Juliet rails; Casa Luma's mullions and curtains. */
function dress(house: House, p: HousePart, buckets: Record<Bucket, Geo>, seed: { n: number }): void {
  const f = p.face!;
  const along = f.alongX ? p.w : p.d;
  const at = (u: number, n: number, y: number, bucket: Bucket, sx: number, sy: number, sz: number, hex: number) => {
    const cx = p.x + (f.alongX ? u : n);
    const cz = p.z + (f.alongX ? n : u);
    const [hx, hz] = f.alongX ? [sx / 2, sz / 2] : [sz / 2, sx / 2];
    buckets[bucket].box(cx - hx, y - sy / 2, cz - hz, cx + hx, y + sy / 2, cz + hz, linear(hex));
  };
  const out = f.side;
  if (house.id === 'palazzo') {
    if (p.surface !== 'pane' && p.surface !== 'window') return;
    const height = p.top - p.bottom;
    // A bronze frame round the glass, and a keystone over the window head.
    for (const s of [-1, 1]) at((s * along) / 2, out * 0.03, p.bottom + height / 2, 'metal', 0.05, height, 0.09, 0x675240);
    at(0, out * 0.03, p.bottom + 0.03, 'metal', along, 0.06, 0.09, 0xbd955d);
    at(0, out * 0.14, p.top + 0.12, 'stucco', 0.26, 0.36, 0.3, 0xece0c4);
    if (p.surface !== 'window') return;
    // Upstairs: open louvred shutters either side, and a wrought-iron Juliet rail.
    const leaf = Math.min(along / 2, 0.82);
    for (const s of [-1, 1]) {
      const u = s * (along / 2 + leaf / 2 + 0.29);
      at(u, out * 0.16, p.bottom + height / 2, 'wood', leaf, height - 0.1, 0.05, MARE.shutter);
      for (let k = 0; k < 7; k++) at(u, out * 0.19, p.bottom + 0.25 + (k * (height - 0.5)) / 6, 'wood', leaf - 0.1, 0.035, 0.03, 0x4b6d5d);
    }
    const rail = out * 0.3;
    at(0, rail, p.bottom + 0.95, 'metal', along + 0.12, 0.045, 0.045, MARE.iron);
    at(0, rail, p.bottom + 0.1, 'metal', along + 0.12, 0.04, 0.08, MARE.iron);
    for (let u = -along / 2; u <= along / 2 + 0.01; u += along / 8) at(u, rail, p.bottom + 0.52, 'metal', 0.022, 0.86, 0.022, MARE.iron);
    return;
  }
  // Casa Luma: bronze mullions every bay and rails top and bottom on glass; linen curtains drawn in some bays.
  if (p.surface !== 'pane' && p.surface !== 'window') return;
  const height = p.top - p.bottom;
  const n = Math.max(1, Math.ceil(along / LUMA_BAY));
  const bay = along / n;
  for (let i = 0; i <= n; i++) at(-along / 2 + i * bay, 0, p.bottom + height / 2, 'metal', 0.062, height, 0.14, LUMA.bronze);
  for (const y of [p.bottom + 0.04, p.top - 0.05]) at(0, 0, y, 'metal', along, 0.075, 0.14, LUMA.bronze);
  if (height < 2) return;
  for (let i = 0; i < n; i++) {
    seed.n = (seed.n * 9301 + 49297) % 233280;
    if (seed.n % 3 !== 1) continue;
    const u = -along / 2 + (i + 0.5) * bay;
    for (let k = 0; k < 4; k++) at(u - bay * 0.34 + k * 0.1, -out * (0.11 + 0.012 * (k % 2)), p.bottom + height / 2, 'linen', 0.12, height - 0.18, 0.038, k % 2 ? 0xd7c8a8 : 0xbbae92);
  }
}

interface DoorLeaf {
  door: HouseDoor;
  /** -1 or 1: which half of the opening. */
  half: number;
  open: number;
}

interface Interior {
  group: THREE.Group;
  safe: SafeView['phase'] | null;
  safeDoor: THREE.Object3D;
  painting: THREE.Object3D;
  cash: THREE.Object3D[];
  open: number;
  target: number;
  disposables: (THREE.Material | THREE.BufferGeometry)[];
}

export class EstateHousesView {
  readonly group = new THREE.Group();
  private readonly shell = new THREE.Group();
  private readonly owned: (THREE.Material | THREE.BufferGeometry | THREE.Texture)[] = [];
  private readonly leaves: DoorLeaf[] = [];
  private readonly frames: THREE.InstancedMesh;
  private readonly glass: THREE.InstancedMesh;
  private readonly interiors = new Map<Estate, Interior>();
  private readonly pending = new Set<Estate>();
  private disposed = false;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private safes: readonly SafeView[] = [];

  constructor(
    private readonly estates: readonly Estate[],
    kit: Kit | null,
    private readonly assets: AssetLibrary | null,
    private readonly opts: { drawDistance: number; lights: number; shadows: boolean },
  ) {
    this.group.name = 'estate-houses';
    this.shell.name = 'estate-houses:shell';
    this.group.add(this.shell);
    const buckets = Object.fromEntries((['stucco', 'plaster', 'floor', 'worktop', 'wood', 'metal', 'pane', 'window', 'linen'] as Bucket[]).map((b) => [b, new Geo()])) as Record<Bucket, Geo>;
    const seed = { n: 7 };
    for (const { house } of estates) {
      for (const p of house.parts) {
        const bucket = bucketOf(house, p.surface);
        if (!bucket) continue;
        // Glass is drawn as a thin sheet; for upper windows the red channel says how bright it glows at night.
        const glow = p.surface === 'window' ? [0.55 + 0.45 * ((seed.n = (seed.n * 9301 + 49297) % 233280) / 233280), 0, 0] : null;
        const rgb = glow ? (glow as [number, number, number]) : linear(colourOf(house, p.surface));
        buckets[bucket].box(p.x - p.w / 2, p.bottom, p.z - p.d / 2, p.x + p.w / 2, p.top, p.z + p.d / 2, rgb);
        if (p.face) dress(house, p, buckets, seed);
      }
      if (house.id === 'casa') {
        // Teak fins over each wing's stone end wall, and a charcoal fascia round the floating roof.
        for (const p of house.parts.filter((q) => q.surface === 'stone' && q.face?.alongX && q.d < 0.4 && q.top < 5)) {
          for (let s = 0; s < 11; s++) buckets.wood.box(p.x - 2.7 + s * 0.51 - 0.075, 0.4, p.z + 0.28, p.x - 2.7 + s * 0.51 + 0.075, 3.85, p.z + 0.54, linear(LUMA.teak));
        }
        const roof = house.parts.find((q) => q.surface === 'slab' && q.top > 7)!;
        const [w, e, n, s] = [roof.x - roof.w / 2, roof.x + roof.w / 2, roof.z - roof.d / 2, roof.z + roof.d / 2];
        const y0 = roof.bottom - 0.04;
        const y1 = roof.top + 0.04;
        buckets.metal.box(w - 0.05, y0, n - 0.05, e + 0.05, y1, n, linear(LUMA.charcoal));
        buckets.metal.box(w - 0.05, y0, s, e + 0.05, y1, s + 0.05, linear(LUMA.charcoal));
        buckets.metal.box(w - 0.05, y0, n, w, y1, s, linear(LUMA.charcoal));
        buckets.metal.box(e, y0, n, e + 0.05, y1, s, linear(LUMA.charcoal));
      }
    }
    const material = (bucket: Bucket): THREE.Material => {
      const named: Partial<Record<Bucket, string>> = { stucco: 'stucco', plaster: 'plaster', floor: 'tile', metal: 'metal', pane: 'shopglass', window: 'glass' };
      const name = named[bucket];
      if (kit && name && kit.materials.has(name)) return kit.material(name);
      const m =
        bucket === 'pane'
          ? new THREE.MeshStandardNodeMaterial({ color: 0x9fb6bd, roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.28, depthWrite: false })
          : bucket === 'window'
            ? new THREE.MeshStandardNodeMaterial({ color: 0x55707c, roughness: 0.06, metalness: 0.35 })
            : new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: bucket === 'worktop' ? 0.25 : bucket === 'wood' ? 0.55 : bucket === 'metal' ? 0.45 : 0.85, metalness: bucket === 'metal' ? 0.6 : 0 });
      this.owned.push(m);
      return m;
    };
    const casters: CasterPart[] = [];
    for (const [bucket, geo] of Object.entries(buckets) as [Bucket, Geo][]) {
      if (!geo.index.length) continue;
      const g = geo.geometry();
      this.owned.push(g);
      const mesh = new THREE.Mesh(g, material(bucket));
      mesh.name = `estate-houses:${bucket}`;
      mesh.castShadow = false;
      mesh.receiveShadow = bucket !== 'pane';
      if (bucket === 'pane') mesh.renderOrder = 1;
      this.shell.add(mesh);
      if (bucket !== 'pane' && bucket !== 'window' && bucket !== 'floor') casters.push(geo.caster());
    }
    if (kit) {
      const proxy = shadowProxy(casters, kit.shadowCasterMaterial);
      this.owned.push(proxy.geometry);
      this.shell.add(proxy);
    } else {
      for (const c of this.shell.children) (c as THREE.Mesh).castShadow = true;
    }
    if (estates.some((e) => e.house.id === 'palazzo')) {
      const roof = hipRoof();
      this.owned.push(roof.mesh.geometry, roof.mesh.material as THREE.Material, roof.texture);
      this.shell.add(roof.mesh);
    }

    // Door leaves: two per opening, all in two instanced draws (frames, glass).
    for (const { house } of estates) for (const door of house.doors) for (const half of [-1, 1]) this.leaves.push({ door, half, open: 0 });
    const unit = new THREE.BoxGeometry(1, 1, 1);
    const glassUnit = new THREE.BoxGeometry(1, 1, 1);
    this.owned.push(unit, glassUnit);
    const frameMat = new THREE.MeshStandardNodeMaterial({ color: 0xffffff, roughness: 0.5, metalness: 0.2 });
    this.owned.push(frameMat);
    this.frames = new THREE.InstancedMesh(unit, frameMat, Math.max(1, this.leaves.length));
    this.frames.name = 'estate-houses:door-frames';
    this.glass = new THREE.InstancedMesh(glassUnit, material('pane'), Math.max(1, this.leaves.length));
    this.glass.name = 'estate-houses:door-glass';
    this.glass.renderOrder = 1;
    this.leaves.forEach((leaf, i) => this.frames.setColorAt(i, new THREE.Color(leaf.door.kind === 'swing' ? MARE.walnut : LUMA.bronze)));
    this.frames.count = this.glass.count = this.leaves.length;
    this.frames.frustumCulled = this.glass.frustumCulled = false;
    this.shell.add(this.frames, this.glass);
    this.placeLeaves();
  }

  /** The safes as the server last sent them. */
  show(safes: readonly SafeView[] | undefined): void {
    this.safes = safes ?? [];
    for (const [estate, interior] of this.interiors) this.showSafe(interior, this.safes[estate.index]);
  }

  /**
   * Each frame: draw within the draw distance, build or free interiors by the camera's distance, and open the doors
   * for the people standing at them.
   */
  update(dt: number, camera: { x: number; z: number }, people: readonly { x: number; z: number }[]): void {
    this.lastCamera.x = camera.x;
    this.lastCamera.z = camera.z;
    let nearest = Infinity;
    for (const estate of this.estates) {
      const d = boundsDistance(estate.house, camera.x, camera.z);
      nearest = Math.min(nearest, d);
      const interior = this.interiors.get(estate);
      if (d < INTERIOR_NEAR && !interior && !this.pending.has(estate)) void this.build(estate);
      else if (d > INTERIOR_FAR && interior) {
        this.free(interior);
        this.interiors.delete(estate);
      }
    }
    this.group.visible = nearest < this.opts.drawDistance;
    if (!this.group.visible) return;
    let moved = false;
    for (const leaf of this.leaves) {
      const { door } = leaf;
      const someone = people.some((p) => Math.abs(p.x - door.x) < DOOR_REACH && Math.abs(p.z - door.z) < DOOR_REACH && Math.hypot(p.x - door.x, p.z - door.z) < DOOR_REACH);
      const target = someone ? 1 : 0;
      if (leaf.open === target) continue;
      leaf.open += Math.sign(target - leaf.open) * Math.min(Math.abs(target - leaf.open), dt * DOOR_RATE);
      moved = true;
    }
    if (moved) this.placeLeaves();
    for (const interior of this.interiors.values()) {
      if (interior.open === interior.target) continue;
      interior.open += Math.sign(interior.target - interior.open) * Math.min(Math.abs(interior.target - interior.open), dt * 1.2);
      interior.safeDoor.rotation.y = -interior.open * 1.7;
    }
  }

  /** Door openness by door, for tests (0 shut .. 1 open). */
  doorsOpen(): number[] {
    return this.leaves.filter((l) => l.half === 1).map((l) => l.open);
  }

  /** Estates whose interiors are built, for tests. */
  get builtInteriors(): string[] {
    return [...this.interiors.keys()].map((e) => e.id);
  }

  private placeLeaves(): void {
    this.leaves.forEach((leaf, i) => {
      const { door, half } = leaf;
      const width = door.width / 2;
      // Ease out so a leaf slows as it reaches the stop.
      const t = 1 - (1 - leaf.open) * (1 - leaf.open);
      const across = door.alongX ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 0, 1);
      const hinge = new THREE.Vector3(door.x, 0, door.z).addScaledVector(across, (half * door.width) / 2);
      let centre: THREE.Vector3;
      let angle = 0;
      if (door.kind === 'swing') {
        // French doors swing into the room (against `side`), hinged at the jambs.
        angle = t * 1.75 * half * (door.alongX ? -door.side : door.side);
        const dir = across.clone().multiplyScalar(-half).applyAxisAngle(this.up, angle);
        centre = hinge.clone().addScaledVector(dir, width / 2);
      } else {
        const out = door.alongX ? new THREE.Vector3(0, 0, door.side) : new THREE.Vector3(door.side, 0, 0);
        // Sliding panels part from the middle and slide behind the glass either side, just inside it.
        centre = new THREE.Vector3(door.x, 0, door.z).addScaledVector(across, half * (width / 2 + t * width * 0.95)).addScaledVector(out, -0.09);
      }
      this.q.setFromAxisAngle(this.up, angle);
      const [sx, sz] = door.alongX ? [width - 0.02, 0.06] : [0.06, width - 0.02];
      this.p.set(centre.x, DOOR_HEIGHT / 2, centre.z);
      this.s.set(sx, DOOR_HEIGHT - 0.02, sz);
      // Frames: Palazzo Mare's are walnut with glazing; Casa Luma's are slim bronze edges round a glass panel.
      if (door.kind === 'swing') this.frames.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
      else this.frames.setMatrixAt(i, this.m.compose(this.p, this.q, this.s.set(door.alongX ? 0.05 : 0.07, DOOR_HEIGHT - 0.02, door.alongX ? 0.07 : 0.05)).premultiply(new THREE.Matrix4().makeTranslation(across.x * half * (width / 2 - 0.03), 0, across.z * half * (width / 2 - 0.03))));
      const inset = door.kind === 'swing' ? 0.2 : 0.04;
      this.s.set(door.alongX ? width - inset * 2 : 0.07, DOOR_HEIGHT - inset * 2.4, door.alongX ? 0.07 : width - inset * 2);
      this.p.set(centre.x, DOOR_HEIGHT / 2 + (door.kind === 'swing' ? 0.1 : 0), centre.z);
      this.glass.setMatrixAt(i, this.m.compose(this.p, this.q, this.s));
    });
    this.frames.instanceMatrix.needsUpdate = true;
    this.glass.instanceMatrix.needsUpdate = true;
    if (this.frames.instanceColor) this.frames.instanceColor.needsUpdate = true;
  }

  /** Builds an estate's interior: its furniture models, the safe in its wall, and its lights. */
  private async build(estate: Estate): Promise<void> {
    this.pending.add(estate);
    const group = new THREE.Group();
    group.name = `estate-interior:${estate.id}`;
    const disposables: (THREE.Material | THREE.BufferGeometry)[] = [];
    const safe = buildSafe(estate, disposables);
    group.add(safe.group);
    const lights = estate.house.lights.slice(0, this.opts.lights);
    for (const l of lights) {
      const light = new THREE.PointLight(0xffe2b8, 18, 12, 2);
      light.position.set(l.x, l.y, l.z);
      group.add(light);
    }
    const interior: Interior = { group, safe: null, safeDoor: safe.door, painting: safe.painting, cash: safe.cash, open: 0, target: 0, disposables };
    this.showSafe(interior, this.safes[estate.index]);
    if (this.assets) {
      const models = await Promise.all(
        estate.house.furniture.map(async (f) => {
          const id = MODELS[f.kind];
          if (!id || !this.assets!.has(id)) return null;
          const model = await this.assets!.instantiate(id).catch(() => null);
          if (!model) return null;
          // Sized to the piece's declared height, so the collider and the model agree.
          const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
          if (size.y > 0.01) model.scale.setScalar(f.h / size.y);
          model.position.set(f.x, f.y, f.z);
          model.rotation.y = f.yaw;
          model.traverse((o) => {
            const mesh = o as THREE.Mesh;
            if (mesh.isMesh) {
              mesh.castShadow = this.opts.shadows && f.solid;
              mesh.receiveShadow = true;
            }
          });
          return model;
        }),
      );
      for (const m of models) if (m) group.add(m);
    } else {
      // Dev without the asset build: the furniture as plain boxes.
      const mat = new THREE.MeshStandardNodeMaterial({ color: 0x8a6a4a, roughness: 0.7 });
      disposables.push(mat);
      for (const f of estate.house.furniture) {
        const { hx, hz } = furnitureExtent(f);
        const g = new THREE.BoxGeometry(hx * 2, f.h, hz * 2);
        disposables.push(g);
        const mesh = new THREE.Mesh(g, mat);
        mesh.position.set(f.x, f.y + f.h / 2, f.z);
        group.add(mesh);
      }
    }
    this.pending.delete(estate);
    if (this.disposed || boundsDistance(estate.house, this.lastCamera.x, this.lastCamera.z) > INTERIOR_FAR) {
      this.free(interior);
      return;
    }
    this.interiors.set(estate, interior);
    this.group.add(group);
  }

  /** Where the camera was at the last update: an interior that finishes loading after it moved away is freed at once. */
  private readonly lastCamera = { x: 0, z: 0 };

  private showSafe(interior: Interior, safe: SafeView | undefined): void {
    const cracking = safe?.phase === 'cracking' || (safe?.progress ?? 0) > 0;
    interior.painting.rotation.y = cracking || safe?.phase === 'empty' ? -1.9 : 0;
    interior.target = safe?.phase === 'empty' ? 1 : 0;
    for (const c of interior.cash) c.visible = safe?.phase !== 'empty';
  }

  private free(interior: Interior): void {
    interior.group.removeFromParent();
    // Model clones share the asset cache's geometry and materials; only what this view made is freed.
    for (const d of interior.disposables) d.dispose();
  }

  dispose(): void {
    this.disposed = true;
    for (const interior of this.interiors.values()) this.free(interior);
    this.interiors.clear();
    for (const o of this.owned) o.dispose();
    this.frames.dispose();
    this.glass.dispose();
    this.group.removeFromParent();
  }
}

/** Distance in the floor plane from (x, z) to a house's bounds (0 inside). */
function boundsDistance(house: House, x: number, z: number): number {
  const b = house.bounds;
  const dx = Math.max(b.west - x, 0, x - b.east);
  const dz = Math.max(b.north - z, 0, z - b.south);
  return Math.hypot(dx, dz);
}

/**
 * The wall safe: a steel box set into the wall, its door hinged on the left, behind a gilt-framed painting hinged the
 * same way, with cash inside. Built in the safe's own frame (+Z out of the wall) and turned to face the room.
 */
function buildSafe(estate: Estate, disposables: (THREE.Material | THREE.BufferGeometry)[]): { group: THREE.Group; door: THREE.Object3D; painting: THREE.Object3D; cash: THREE.Object3D[] } {
  const palazzo = estate.id === 'palazzo';
  const std = (color: number, roughness: number, metalness = 0) => {
    const m = new THREE.MeshStandardNodeMaterial({ color, roughness, metalness });
    disposables.push(m);
    return m;
  };
  const group = new THREE.Group();
  group.name = `estate-safe:${estate.id}`;
  group.position.set(estate.safe.x, 0, estate.safe.z);
  group.rotation.y = estate.safe.facing;
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = group) => {
    const g = new THREE.BoxGeometry(w, h, d);
    disposables.push(g);
    const mesh = new THREE.Mesh(g, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    parent.add(mesh);
    return mesh;
  };
  const steel = std(0x3a3d41, 0.35, 0.85);
  const trim = palazzo ? std(0xc9a55a, 0.3, 0.9) : std(0x1c1d1f, 0.4, 0.6);
  // The dark recess, the cash on its shelf, then the door hinged at its left edge.
  box(0.8, 0.8, 0.02, 0, 1.4, 0.012, std(0x15161a, 0.6, 0.5));
  const cash: THREE.Object3D[] = [];
  const notes = std(0x6f8f5c, 0.8);
  for (let i = 0; i < 3; i++) cash.push(box(0.3, 0.08, 0.16, -0.15 + (i % 2) * 0.25, 1.08 + i * 0.09, 0.1, notes));
  const door = new THREE.Group();
  door.position.set(-0.4, 1.4, 0.05);
  group.add(door);
  box(0.76, 0.76, 0.06, 0.38, 0, 0, steel, door);
  const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 24), std(0xc8ccd0, 0.25, 0.95));
  disposables.push(dial.geometry);
  dial.rotation.x = Math.PI / 2;
  dial.position.set(0.46, 0.08, 0.05);
  door.add(dial);
  box(0.22, 0.05, 0.03, 0.46, -0.16, 0.04, steel, door);
  // The painting over it, hinged on the same side.
  const painting = new THREE.Group();
  painting.position.set(-0.62, 1.45, 0.11);
  group.add(painting);
  box(1.24, 1.1, 0.06, 0.62, 0, 0, trim, painting);
  box(1.1, 0.96, 0.02, 0.62, 0, 0.03, std(palazzo ? 0x4f6b5a : 0x2f5d8a, 0.8), painting);
  return { group, door, painting, cash };
}
