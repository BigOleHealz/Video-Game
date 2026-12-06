import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bankRise, PARK_BANKS, PARK_SIDE, type Bank, PARK_RAILS, RAIL_HALF_WIDTH, RideKind, SKATE_PARK as P, skateParkFloor, TRICKS, Trick } from '@game/shared';

const std = (params: THREE.MeshStandardNodeMaterialParameters): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ metalness: 0, ...params });

/** Half a board's wheelbase and a bike's, for pitching them along the ground. */
const BOARD_HALF = 0.25;
const BIKE_HALF = 0.535;
/** A bike's wheel radius (a 26-inch tyre). */
export const BIKE_WHEEL = 0.33;
/** Height of the deck's top over the ground, and of the pedal axle over it. */
export const DECK_TOP = 0.11;
export const CRANK_Y = 0.3;
export const CRANK = 0.17;

/** Where a ride is drawn: its place and heading, and what it's doing. */
export interface RidePose {
  id: number;
  kind: number;
  x: number;
  y: number;
  z: number;
  /** Facing (the deck's nose, or the front wheel). */
  yaw: number;
  /** Ground speed (m/s), for the wheels and the cranks. */
  speed: number;
  airborne?: boolean | undefined;
  vy?: number | undefined;
  grind?: number | undefined;
  trick?: number | undefined;
  trickTicks?: number | undefined;
}

/**
 * How a ride sits: the deck or wheels on the park's surface front and back (nose up a ramp, level on the flat), a
 * little nose-up or down in the air with the vertical speed, and a board's trick part way round (a kickflip spins it
 * about its length, a shove-it about the vertical). Pure, for tests.
 */
export function rideAttitude(r: Pick<RidePose, 'kind' | 'x' | 'y' | 'z' | 'yaw' | 'airborne' | 'vy' | 'grind' | 'trick' | 'trickTicks'>): { y: number; pitch: number; flip: number; spin: number } {
  const trick = r.trick ? TRICKS[r.trick] : undefined;
  const turn = trick && r.trick !== Trick.Ollie ? Math.min(1, (r.trickTicks ?? 0) / trick.ticks) * Math.PI * 2 : 0;
  const flip = r.trick === Trick.Kickflip ? turn : 0;
  const spin = r.trick === Trick.Shove ? turn : 0;
  if (r.airborne) return { y: r.y, pitch: 0.13 * Math.tanh(r.vy ?? 0), flip, spin };
  // On a rail the trucks (or pegs) sit over the bar.
  if (r.grind) return { y: r.y - (r.kind === RideKind.Bike ? 0.07 : 0.043), pitch: 0, flip: 0, spin: 0 };
  const half = r.kind === RideKind.Bike ? BIKE_HALF : BOARD_HALF;
  const fx = -Math.sin(r.yaw) * half;
  const fz = -Math.cos(r.yaw) * half;
  const front = skateParkFloor(r.x + fx, r.z + fz);
  const back = skateParkFloor(r.x - fx, r.z - fz);
  if (front === undefined || back === undefined) return { y: r.y, pitch: 0, flip, spin };
  return { y: (front + back) / 2, pitch: Math.atan2(front - back, 2 * half), flip, spin };
}

/** A popsicle deck with kicked nose and tail, grip tape, two trucks and four wheels, built along -Z. */
function boardGeometry(): { deck: THREE.BufferGeometry; grip: THREE.BufferGeometry; metal: THREE.BufferGeometry; wheels: THREE.BufferGeometry } {
  const outline = new THREE.Shape();
  outline.moveTo(-0.104, -0.3);
  outline.quadraticCurveTo(-0.104, -0.405, 0, -0.405);
  outline.quadraticCurveTo(0.104, -0.405, 0.104, -0.3);
  outline.lineTo(0.104, 0.3);
  outline.quadraticCurveTo(0.104, 0.405, 0, 0.405);
  outline.quadraticCurveTo(-0.104, 0.405, -0.104, 0.3);
  outline.closePath();
  const plank = (depth: number, lift: number, scale: number): THREE.BufferGeometry => {
    const g = new THREE.ExtrudeGeometry(outline, { depth, bevelEnabled: false, curveSegments: 5 });
    g.rotateX(-Math.PI / 2);
    g.scale(scale, 1, scale);
    // The kicks: nose and tail rise past the trucks.
    const p = g.getAttribute('position');
    for (let i = 0; i < p.count; i++) p.setY(i, p.getY(i) + lift + Math.max(0, Math.abs(p.getZ(i)) - 0.26) * 0.42);
    g.computeVertexNormals();
    return g;
  };
  const deck = plank(0.016, DECK_TOP - 0.022, 1);
  const grip = plank(0.003, DECK_TOP - 0.006, 0.965);
  const metal: THREE.BufferGeometry[] = [];
  const wheels: THREE.BufferGeometry[] = [];
  for (const z of [-0.23, 0.23]) {
    metal.push(new THREE.CylinderGeometry(0.009, 0.009, 0.2, 6).rotateZ(Math.PI / 2).translate(0, 0.036, z));
    metal.push(new THREE.BoxGeometry(0.05, 0.04, 0.05).translate(0, 0.068, z));
    for (const x of [-0.088, 0.088]) wheels.push(new THREE.CylinderGeometry(0.027, 0.027, 0.032, 12).rotateZ(Math.PI / 2).translate(x, 0.027, z));
  }
  return { deck, grip, metal: mergeGeometries(metal)!, wheels: mergeGeometries(wheels)! };
}

/** A tube between two points. */
function tube(a: THREE.Vector3, b: THREE.Vector3, r: number): THREE.BufferGeometry {
  const d = new THREE.Vector3().subVectors(b, a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), 8, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}

/** A city bike's frame (a diamond: top tube, down tube, seat tube, stays), fork, bars, saddle, wheels and cranks, along -Z. */
function bikeParts(): { frame: THREE.BufferGeometry; dark: THREE.BufferGeometry; wheel: THREE.BufferGeometry; crank: THREE.BufferGeometry } {
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  const rear = v(0, BIKE_WHEEL, BIKE_HALF);
  const front = v(0, BIKE_WHEEL, -BIKE_HALF);
  const bb = v(0, CRANK_Y, 0.02);
  const seat = v(0, 0.78, 0.17);
  const head = v(0, 0.8, -0.4);
  const headLow = v(0, 0.68, -0.43);
  const frame = mergeGeometries([
    tube(seat, head, 0.016),
    tube(bb, headLow, 0.019),
    tube(bb, seat, 0.017),
    tube(bb, rear, 0.011),
    tube(seat, rear, 0.01),
    tube(head, front, 0.013),
    tube(v(0, 0.98, -0.37), head, 0.013),
  ])!;
  const dark = mergeGeometries([
    // Bars across the stem, grips, the saddle and its post.
    tube(v(-0.29, 0.99, -0.36), v(0.29, 0.99, -0.36), 0.011),
    tube(v(-0.29, 0.99, -0.36), v(-0.2, 0.99, -0.36), 0.017),
    tube(v(0.2, 0.99, -0.36), v(0.29, 0.99, -0.36), 0.017),
    tube(seat, v(0, 0.9, 0.2), 0.012),
    new THREE.BoxGeometry(0.15, 0.05, 0.26).translate(0, 0.93, 0.19),
  ])!;
  // A wheel at the origin, axle along X: tyre, rim, hub and a few spokes.
  const parts: THREE.BufferGeometry[] = [new THREE.TorusGeometry(BIKE_WHEEL - 0.02, 0.02, 6, 28).rotateY(Math.PI / 2), new THREE.TorusGeometry(BIKE_WHEEL - 0.045, 0.008, 4, 28).rotateY(Math.PI / 2), new THREE.CylinderGeometry(0.02, 0.02, 0.08, 8).rotateZ(Math.PI / 2)];
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    parts.push(tube(v(0, 0, 0), v(0, Math.sin(a) * (BIKE_WHEEL - 0.05), Math.cos(a) * (BIKE_WHEEL - 0.05)), 0.0025));
  }
  const wheel = mergeGeometries(parts)!;
  // Cranks at the origin (the bottom bracket), arms along ±Y, with the pedals.
  const crank = mergeGeometries([
    tube(v(0.06, 0, 0), v(0.06, CRANK, 0), 0.01),
    tube(v(-0.06, 0, 0), v(-0.06, -CRANK, 0), 0.01),
    new THREE.BoxGeometry(0.09, 0.02, 0.06).translate(0.11, CRANK, 0),
    new THREE.BoxGeometry(0.09, 0.02, 0.06).translate(-0.11, -CRANK, 0),
    new THREE.CylinderGeometry(0.09, 0.09, 0.01, 18).rotateZ(Math.PI / 2).translate(0.05, 0, 0),
  ])!;
  return { frame, dark, wheel, crank };
}

interface BikeModel {
  root: THREE.Group;
  body: THREE.Group;
  wheels: THREE.Mesh[];
  crank: THREE.Mesh;
  roll: number;
}

/** Paints one colour onto a (non-indexed copy of a) part, so parts of different colours merge into one mesh. */
function painted(g: THREE.BufferGeometry, hex: number, at?: THREE.Matrix4): THREE.BufferGeometry {
  const out = g.index ? g.toNonIndexed() : g.clone();
  if (at) out.applyMatrix4(at);
  const c = new THREE.Color(hex);
  const n = out.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.deleteAttribute('uv');
  return out;
}

const merged = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const g = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  return g;
};

const COLOURS = { deck: 0xb8743f, grip: 0x23282b, metal: 0x9aa1a4, urethane: 0xead27a, paint: 0x2f7f86, rubber: 0x1b1b1b } as const;

/** Rides parked or standing still go into one instanced draw per kind; this many slots to start with. */
const PARKED_SLOTS = 16;

/**
 * The skateboards and bicycles. Each kind is one merged, vertex-coloured mesh in one material. Everything standing
 * still (in the racks, or dropped) is drawn as instances: one draw for all the boards and one for all the bikes. A
 * ride in motion gets its own mesh (a bike's wheels and cranks turn). Rides past the draw distance aren't drawn,
 * and they cast shadows only where props do.
 */
export class RidesView {
  readonly group = new THREE.Group();
  private readonly material = std({ vertexColors: true, roughness: 0.55, metalness: 0.15 });
  private readonly geo: { board: THREE.BufferGeometry; bikeBody: THREE.BufferGeometry; wheel: THREE.BufferGeometry; crank: THREE.BufferGeometry; bike: THREE.BufferGeometry };
  private readonly boards = new Map<number, THREE.Group>();
  private readonly bikes = new Map<number, BikeModel>();
  private parkedBoards: THREE.InstancedMesh;
  private parkedBikes: THREE.InstancedMesh;
  private readonly m = new THREE.Matrix4();
  private readonly n = new THREE.Matrix4();

  constructor(private readonly quality: { propShadows: boolean; drawDistance: number } = { propShadows: true, drawDistance: Infinity }) {
    this.group.name = 'rides';
    const b = boardGeometry();
    const k = bikeParts();
    const board = merged([painted(b.deck, COLOURS.deck), painted(b.grip, COLOURS.grip), painted(b.metal, COLOURS.metal), painted(b.wheels, COLOURS.urethane)]);
    const at = (x: number, y: number, z: number) => new THREE.Matrix4().makeTranslation(x, y, z);
    const bike = merged([
      painted(k.frame, COLOURS.paint),
      painted(k.dark, COLOURS.rubber),
      painted(k.wheel, COLOURS.rubber, at(0, BIKE_WHEEL, BIKE_HALF)),
      painted(k.wheel, COLOURS.rubber, at(0, BIKE_WHEEL, -BIKE_HALF)),
      painted(k.crank, COLOURS.metal, at(0, CRANK_Y, 0.02)),
    ]);
    this.geo = { board, bike, bikeBody: merged([painted(k.frame, COLOURS.paint), painted(k.dark, COLOURS.rubber)]), wheel: painted(k.wheel, COLOURS.rubber), crank: painted(k.crank, COLOURS.metal) };
    for (const g of [...Object.values(b), ...Object.values(k)]) g.dispose();
    this.parkedBoards = this.instances(this.geo.board, PARKED_SLOTS);
    this.parkedBikes = this.instances(this.geo.bike, PARKED_SLOTS);
  }

  private instances(geometry: THREE.BufferGeometry, slots: number): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, this.material, slots);
    mesh.count = 0;
    mesh.frustumCulled = false; // the instances move; their bounds would go stale
    mesh.castShadow = this.quality.propShadows;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    return mesh;
  }

  /** Grows a parked pool when more rides stand still than it has slots. */
  private room(mesh: THREE.InstancedMesh, need: number): THREE.InstancedMesh {
    if (need <= mesh.instanceMatrix.count) return mesh;
    this.group.remove(mesh);
    mesh.dispose();
    return this.instances(mesh.geometry, Math.max(need, mesh.instanceMatrix.count * 2));
  }

  private mesh(geometry: THREE.BufferGeometry): THREE.Mesh {
    const m = new THREE.Mesh(geometry, this.material);
    m.castShadow = this.quality.propShadows;
    return m;
  }

  private board(id: number): THREE.Group {
    let g = this.boards.get(id);
    if (g) return g;
    g = new THREE.Group();
    const inner = new THREE.Group();
    inner.add(this.mesh(this.geo.board));
    inner.name = 'deck';
    g.add(inner);
    this.group.add(g);
    this.boards.set(id, g);
    return g;
  }

  private bike(id: number): BikeModel {
    let m = this.bikes.get(id);
    if (m) return m;
    const root = new THREE.Group();
    const body = new THREE.Group();
    const wheels = [BIKE_HALF, -BIKE_HALF].map((z) => {
      const w = this.mesh(this.geo.wheel);
      w.position.set(0, BIKE_WHEEL, z);
      return w;
    });
    const crank = this.mesh(this.geo.crank);
    crank.position.set(0, CRANK_Y, 0.02);
    body.add(this.mesh(this.geo.bikeBody), crank, ...wheels);
    root.add(body);
    this.group.add(root);
    m = { root, body, wheels, crank, roll: 0 };
    this.bikes.set(id, m);
    return m;
  }

  /** Draws every ride this frame, from `camera` (rides past the draw distance are left out). Rides not listed are removed. */
  update(rides: readonly RidePose[], dt: number, camera?: THREE.Vector3): void {
    const seen = new Set<number>();
    const far = this.quality.drawDistance;
    const near = camera ? rides.filter((r) => Math.hypot(r.x - camera.x, r.z - camera.z) < far) : rides;
    // A ride standing still, on its wheels, needs nothing animated: it's an instance.
    const still = (r: RidePose): boolean => Math.abs(r.speed) < 0.01 && !r.airborne && !r.grind && !r.trickTicks;
    const parked = near.filter(still);
    this.parkedBoards = this.room(this.parkedBoards, parked.filter((r) => r.kind !== RideKind.Bike).length);
    this.parkedBikes = this.room(this.parkedBikes, parked.filter((r) => r.kind === RideKind.Bike).length);
    let boards = 0;
    let bikes = 0;
    for (const r of near) {
      const a = rideAttitude(r);
      if (still(r)) {
        this.m.makeRotationY(r.kind === RideKind.Bike ? r.yaw : r.yaw + a.spin).setPosition(r.x, a.y, r.z);
        this.n.makeRotationFromEuler(new THREE.Euler(a.pitch, 0, r.kind === RideKind.Bike ? 0 : a.flip));
        this.m.multiply(this.n);
        if (r.kind === RideKind.Bike) this.parkedBikes.setMatrixAt(bikes++, this.m);
        else this.parkedBoards.setMatrixAt(boards++, this.m);
        continue;
      }
      seen.add(r.id);
      if (r.kind === RideKind.Bike) {
        const m = this.bike(r.id);
        m.root.position.set(r.x, a.y, r.z);
        m.root.rotation.set(0, r.yaw, 0);
        m.body.rotation.x = a.pitch;
        m.roll += (r.speed * dt) / BIKE_WHEEL;
        for (const w of m.wheels) w.rotation.x = -m.roll;
        m.crank.rotation.x = -crankAngle(m.roll);
      } else {
        const g = this.board(r.id);
        g.position.set(r.x, a.y, r.z);
        g.rotation.set(0, r.yaw + a.spin, 0);
        const deck = g.children[0]!;
        deck.rotation.set(a.pitch, 0, a.flip);
        // A flipping board turns about its middle, a deck's height up.
        deck.position.y = a.flip ? DECK_TOP * 0.5 * Math.sin(a.flip / 2) : 0;
      }
    }
    for (const [mesh, count] of [[this.parkedBoards, boards], [this.parkedBikes, bikes]] as const) {
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    for (const [id, g] of this.boards) if (!seen.has(id)) {
      this.group.remove(g);
      this.boards.delete(id);
    }
    for (const [id, m] of this.bikes) if (!seen.has(id)) {
      this.group.remove(m.root);
      this.bikes.delete(id);
    }
  }

  /** A bike's crank angle (rad) for how far its wheels have turned: a 44/18 gear. */
  crankOf(id: number): number {
    const m = this.bikes.get(id);
    return m ? crankAngle(m.roll) : 0;
  }

  /** Draw calls the rides cost this frame (without shadows), for tests. */
  get draws(): number {
    let n = (this.parkedBoards.visible ? 1 : 0) + (this.parkedBikes.visible ? 1 : 0);
    for (const g of this.boards.values()) if (g.visible) n += 1;
    for (const m of this.bikes.values()) if (m.root.visible) n += 4;
    return n;
  }

  dispose(): void {
    this.group.removeFromParent();
    this.parkedBoards.dispose();
    this.parkedBikes.dispose();
    for (const g of Object.values(this.geo)) g.dispose();
    this.material.dispose();
    this.boards.clear();
    this.bikes.clear();
  }
}

/** Crank rotation for a wheel rotation: the chainring turns 18/44 as far as the rear wheel. */
export const crankAngle = (wheel: number): number => (wheel * 18) / 44;

/**
 * The park itself: one mesh for the pad and the fun boxes (heights from the shared floor, so what you see is what you
 * roll on), painted joints, the rails on their legs, and a sign at the street end.
 */
export class SkateParkView {
  readonly group = new THREE.Group();
  private readonly disposables: { dispose(): void }[] = [];

  /** `concrete`: the kit's poured-concrete surface (shared textures; null without the kit, as in CI). */
  constructor(concrete: THREE.Material | null = null) {
    this.group.name = P.name;
    const w = P.east - P.west;
    const d = P.south - P.north;
    // The pad and the fun boxes in one faceted mesh: a flat slab, and each box as planes between its profile's points
    // (sharp lips and edges, which the old 0.2 m height grid smoothed into soft mounds: #922). Heights from the shared
    // floor at those points, so what you see is what you roll on. UVs are world metres for the concrete's grain.
    const parts: THREE.BufferGeometry[] = [];
    const panel = (x0: number, x1: number, z0: number, z1: number, hex: number): THREE.BufferGeometry => {
      const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, 0.012, (z0 + z1) / 2);
      return tint(g, hex);
    };
    // The kerb round the edge, then the slab in panels between its joints, each a shade off the next (poured apart).
    const KERB = 0.35;
    parts.push(panel(P.west, P.east, P.north, P.north + KERB, PARK_KERB), panel(P.west, P.east, P.south - KERB, P.south, PARK_KERB));
    parts.push(panel(P.west, P.west + KERB, P.north + KERB, P.south - KERB, PARK_KERB), panel(P.east - KERB, P.east, P.north + KERB, P.south - KERB, PARK_KERB));
    const joints = PARK_JOINTS_Z;
    const cuts = [P.north + KERB, ...joints, P.south - KERB];
    for (let i = 1; i < cuts.length; i++) parts.push(panel(P.west + KERB, P.east - KERB, cuts[i - 1]!, cuts[i]!, i % 2 ? PARK_SLAB : PARK_SLAB_ALT));
    for (const b of PARK_BANKS) parts.push(bankGeometry(b));
    const pad = mergeGeometries(parts.map((g) => (g.index ? g.toNonIndexed() : g)))!;
    for (const g of parts) g.dispose();
    const points = pad.getAttribute('position');
    const uvs = new Float32Array(points.count * 2);
    for (let i = 0; i < points.count; i++) {
      uvs[i * 2] = points.getX(i) / PARK_UV_METRES;
      uvs[i * 2 + 1] = points.getZ(i) / PARK_UV_METRES;
    }
    pad.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    pad.computeVertexNormals();
    const concreteMaterial = concrete ? (concrete as THREE.MeshStandardNodeMaterial).clone() : std({ roughness: 0.85 });
    concreteMaterial.vertexColors = true;
    const padMesh = new THREE.Mesh(pad, concreteMaterial);
    padMesh.receiveShadow = true;
    this.group.add(padMesh);
    // Rails: the bar, three legs and their foot plates each.
    const steel: THREE.BufferGeometry[] = [];
    for (const r of PARK_RAILS) {
      const bar = new THREE.BoxGeometry(RAIL_HALF_WIDTH * 2, 0.05, r.south - r.north).translate(r.x, r.y - 0.025, (r.north + r.south) / 2);
      steel.push(bar);
      for (const f of [0.07, 0.5, 0.93]) {
        const z = r.north + (r.south - r.north) * f;
        const floor = skateParkFloor(r.x, z) ?? 0;
        steel.push(new THREE.CylinderGeometry(0.03, 0.03, r.y - 0.05 - floor, 8).translate(r.x, floor + (r.y - 0.05 - floor) / 2, z));
        steel.push(new THREE.BoxGeometry(0.2, 0.02, 0.16).translate(r.x, floor + 0.01, z));
      }
    }
    // Steel coping along each fun box's lips, where its ramps meet the top.
    for (const b of PARK_BANKS) {
      const top = b.w - 2 * PARK_SIDE;
      for (const [z, rise] of [b.profile[1]!, b.profile[b.profile.length - 2]!]) {
        steel.push(new THREE.CylinderGeometry(0.03, 0.03, top, 8).rotateZ(Math.PI / 2).translate(b.x, 0.014 + rise, z));
      }
    }
    // Saw-cut joints between the slab's panels (dark grooves), and the sign's posts.
    const paint: THREE.BufferGeometry[] = joints.map((z) => new THREE.BoxGeometry(w - 2 * KERB, 0.004, 0.025).translate((P.east + P.west) / 2, 0.015, z));
    const signX = P.west + 0.25;
    const signZ = P.south - 3.1;
    for (const side of [-1, 1]) steel.push(new THREE.BoxGeometry(0.09, 1.6, 0.09).translate(signX, 0.8, signZ + side * 0.8));
    const metal = std({ color: 0x40565b, roughness: 0.45, metalness: 0.6 });
    const cream = std({ color: 0x4a4844, roughness: 0.95 });
    const steelGeo = mergeGeometries(steel)!;
    const paintGeo = mergeGeometries(paint)!;
    const rails = new THREE.Mesh(steelGeo, metal);
    rails.castShadow = true;
    this.group.add(rails, new THREE.Mesh(paintGeo, cream));
    // The sign, both faces.
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 160;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#22575b';
    g.fillRect(0, 0, 512, 160);
    g.fillStyle = '#edd8a5';
    g.font = '600 42px sans-serif';
    g.textAlign = 'center';
    g.fillText('HARBOR KEY', 256, 57);
    g.fillStyle = '#fff4df';
    g.font = 'bold 64px sans-serif';
    g.fillText('SKATE PARK', 256, 125);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    const face = new THREE.MeshBasicNodeMaterial({ map: tex });
    const board = new THREE.BoxGeometry(0.1, 0.66, 1.9);
    const signBoard = new THREE.Mesh(board, std({ color: 0x22575b, roughness: 0.7 }));
    signBoard.position.set(signX, 1.85, signZ);
    const plane = new THREE.PlaneGeometry(1.84, 0.6);
    for (const side of [-1, 1]) {
      const m = new THREE.Mesh(plane, face);
      m.position.set(signX + side * 0.052, 1.85, signZ);
      m.rotation.y = (side * Math.PI) / 2;
      this.group.add(m);
    }
    this.group.add(signBoard);
    this.disposables.push(pad, concreteMaterial, steelGeo, paintGeo, metal, cream, tex, face, board, plane, signBoard.material as THREE.Material);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}

/** The park's concrete (sRGB vertex tints over the kit's concrete): the kerb, two slab pours and the fun boxes' trowelled faces. */
const PARK_KERB = 0x9a9893;
const PARK_SLAB = 0xc9c7c1;
const PARK_SLAB_ALT = 0xbfbcb5;
const PARK_BOX = 0xd2cfc8;
/** The slab's saw-cut joints across the park (z). */
const PARK_JOINTS_Z = [-180.8, -177.2, -173.6, -170, -166.4, -162.8, -159.2];
/** The concrete's texture repeats every this many metres. */
const PARK_UV_METRES = 2;

function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color().setHex(hex, THREE.SRGBColorSpace);
  const n = g.getAttribute('position').count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

/**
 * A fun box as flat planes: across x its two side slopes and its top (the shared SIDE), along z its profile's points (up,
 * top, down). Each cell's corners are on the shared floor (bankRise), so the faces meet the pad at its edges and the
 * lips are crisp.
 */
export function bankGeometry(b: Bank): THREE.BufferGeometry {
  const xs = [b.x - b.w / 2, b.x - b.w / 2 + PARK_SIDE, b.x + b.w / 2 - PARK_SIDE, b.x + b.w / 2];
  const zs = b.profile.map(([z]) => z);
  const at = (i: number, j: number): [number, number, number] => {
    const x = xs[i]!;
    const z = zs[j]!;
    // Inside by a hair so the edge and corner points take the box's own height, not a neighbour's.
    const ix = Math.min(Math.max(x, xs[0]! + 1e-4), xs[3]! - 1e-4);
    return [x, 0.014 + (i === 0 || i === 3 ? 0 : bankRise(b, ix, z)), z];
  };
  const pos: number[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const a = at(i, j);
      const bb = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const dd = at(i, j + 1);
      // Counter-clockwise seen from above (+y up).
      pos.push(...a, ...dd, ...bb, ...bb, ...dd, ...c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return tint(g, PARK_BOX);
}
