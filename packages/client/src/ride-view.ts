import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bankRise, PARK_BANKS, PARK_RAILS, RAIL_HALF_WIDTH, RideKind, SKATE_PARK as P, skateParkFloor, TRICKS, Trick } from '@game/shared';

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

/**
 * The skateboards and bicycles: built once (a few merged meshes each), drawn where they stand or under their riders,
 * with the wheels turning and the cranks going round with the speed. Phone budget: 3 draw calls a board, 5 a bike.
 */
export class RidesView {
  readonly group = new THREE.Group();
  private readonly mats = {
    deck: std({ color: 0xb8743f, roughness: 0.6 }),
    grip: std({ color: 0x23282b, roughness: 0.95 }),
    metal: std({ color: 0x9aa1a4, roughness: 0.35, metalness: 0.8 }),
    urethane: std({ color: 0xead27a, roughness: 0.55 }),
    paint: std({ color: 0x2f7f86, roughness: 0.4, metalness: 0.3 }),
    rubber: std({ color: 0x1b1b1b, roughness: 0.9 }),
  };
  private readonly geo = { board: boardGeometry(), bike: bikeParts() };
  private readonly boards = new Map<number, THREE.Group>();
  private readonly bikes = new Map<number, BikeModel>();

  constructor() {
    this.group.name = 'rides';
  }

  private board(id: number): THREE.Group {
    let g = this.boards.get(id);
    if (g) return g;
    g = new THREE.Group();
    const b = this.geo.board;
    const inner = new THREE.Group();
    inner.add(new THREE.Mesh(b.deck, this.mats.deck), new THREE.Mesh(b.grip, this.mats.grip), new THREE.Mesh(b.metal, this.mats.metal), new THREE.Mesh(b.wheels, this.mats.urethane));
    for (const m of inner.children) m.castShadow = true;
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
    const b = this.geo.bike;
    const frame = new THREE.Mesh(b.frame, this.mats.paint);
    const dark = new THREE.Mesh(b.dark, this.mats.rubber);
    const wheels = [BIKE_HALF, -BIKE_HALF].map((z) => {
      const w = new THREE.Mesh(b.wheel, this.mats.rubber);
      w.position.set(0, BIKE_WHEEL, z);
      return w;
    });
    const crank = new THREE.Mesh(b.crank, this.mats.metal);
    crank.position.set(0, CRANK_Y, 0.02);
    body.add(frame, dark, crank, ...wheels);
    for (const c of body.children) c.castShadow = true;
    root.add(body);
    this.group.add(root);
    m = { root, body, wheels, crank, roll: 0 };
    this.bikes.set(id, m);
    return m;
  }

  /** Draws every ride this frame. Rides not listed are removed. */
  update(rides: readonly RidePose[], dt: number): void {
    const seen = new Set<number>();
    for (const r of rides) {
      seen.add(r.id);
      const a = rideAttitude(r);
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

  dispose(): void {
    this.group.removeFromParent();
    for (const g of [...Object.values(this.geo.board), ...Object.values(this.geo.bike)]) g.dispose();
    for (const m of Object.values(this.mats)) m.dispose();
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

  constructor() {
    this.group.name = P.name;
    const w = P.east - P.west;
    const d = P.south - P.north;
    const pad = new THREE.PlaneGeometry(w, d, Math.round(w * 5), Math.round(d * 5)).rotateX(-Math.PI / 2);
    pad.translate((P.east + P.west) / 2, 0, (P.north + P.south) / 2);
    const points = pad.getAttribute('position');
    const colors: number[] = [];
    const c = new THREE.Color();
    for (let i = 0; i < points.count; i++) {
      const x = points.getX(i);
      const z = points.getZ(i);
      const y = skateParkFloor(x, z) ?? 0;
      const bank = PARK_BANKS.find((b) => bankRise(b, x, z) > 0.015);
      const border = Math.min(x - P.west, P.east - x, z - P.north, P.south - z);
      const coping = bank && Math.abs(x - bank.x) > bank.w / 2 - 0.35;
      c.setHex(coping ? 0xc97553 : bank ? 0xaab7ae : border < 0.4 ? 0x3a7f80 : 0xa7aeb2);
      c.multiplyScalar(1 + 0.02 * Math.sin(x * 71 + z * 229));
      colors.push(c.r, c.g, c.b);
      points.setY(i, y + 0.012);
    }
    pad.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    pad.computeVertexNormals();
    const concrete = std({ vertexColors: true, roughness: 0.85 });
    const padMesh = new THREE.Mesh(pad, concrete);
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
    // Painted joints across the flat runs, and the sign's posts.
    const paint: THREE.BufferGeometry[] = [-180.8, -168.88, -157.5].map((z) => new THREE.BoxGeometry(w - 1.6, 0.004, 0.04).translate((P.east + P.west) / 2, 0.016, z));
    const signX = P.west + 0.25;
    const signZ = P.south - 3.1;
    for (const side of [-1, 1]) steel.push(new THREE.BoxGeometry(0.09, 1.6, 0.09).translate(signX, 0.8, signZ + side * 0.8));
    const metal = std({ color: 0x40565b, roughness: 0.45, metalness: 0.6 });
    const cream = std({ color: 0xe3d0aa, roughness: 0.8 });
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
    this.disposables.push(pad, concrete, steelGeo, paintGeo, metal, cream, tex, face, board, plane, signBoard.material as THREE.Material);
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}
