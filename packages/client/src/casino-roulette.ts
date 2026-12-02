import * as THREE from 'three/webgpu';
import { isRedPocket, ROULETTE_CHIP, ROULETTE_SPIN_TICKS, ROULETTE_SPOTS, RouletteSpot, ROULETTE_TABLE, ROULETTE_WHEEL_ORDER, TICK_HZ, type RouletteWire } from '@game/shared';

const T = ROULETTE_TABLE;
const WHEEL_RADIUS = 0.55;
const WHEEL_X = T.x - T.hx + WHEEL_RADIUS + 0.3;
/** Just above the felt box's top (T.height + 0.012), so the painted layout never fights it for depth. */
const TOP = T.height + 0.017;
const POCKET = (Math.PI * 2) / ROULETTE_WHEEL_ORDER.length;
const SPIN_SECONDS = ROULETTE_SPIN_TICKS / TICK_HZ;
/** How fast the wheel turns when idle, radians per second. */
const WHEEL_SPEED = 0.5;

/** The betting felt: a plane on the tabletop, east of the wheel, laid out as a 13 × 5 grid (see layoutTexture). */
const FELT_W = T.hx * 2 - (WHEEL_RADIUS * 2 + 0.5);
const FELT_D = T.hz * 2 - 0.16;
const FELT_X = T.x + T.hx - FELT_W / 2 - 0.05;
const GRID_COLS = 13;
const GRID_ROWS = 5;

/** The even-money boxes along the near edge, west to east, in the order they are painted. */
const OUTSIDE_ORDER: readonly number[] = [RouletteSpot.Low, RouletteSpot.Even, RouletteSpot.Red, RouletteSpot.Black, RouletteSpot.Odd, RouletteSpot.High];

/** Where a spot sits on the felt grid, as the centre of its box in cells (x 0..13 west to east, y 0..5 north to south). */
export function spotCell(spot: number): [number, number] {
  if (spot === 0) return [0.5, 1.5];
  if (spot < 37) return [Math.floor((spot - 1) / 3) + 1.5, 2 - ((spot - 1) % 3) + 0.5];
  if (spot >= RouletteSpot.Dozen1) return [3 + (spot - RouletteSpot.Dozen1) * 4, 3.5];
  return [2 + OUTSIDE_ORDER.indexOf(spot) * 2, 4.5];
}

/** A spot's whole box on the felt grid: [x, y, width, height] in cells. */
export function spotBox(spot: number): [number, number, number, number] {
  if (spot === 0) return [0, 0, 1, 3];
  if (spot < 37) return [Math.floor((spot - 1) / 3) + 1, 2 - ((spot - 1) % 3), 1, 1];
  if (spot >= RouletteSpot.Dozen1) return [1 + (spot - RouletteSpot.Dozen1) * 4, 3, 4, 1];
  return [1 + OUTSIDE_ORDER.indexOf(spot) * 2, 4, 2, 1];
}

/** The spot under a point on the tabletop (world x, z), or -1 off the felt's boxes. What a click on the table bets on. */
export function spotAt(x: number, z: number): number {
  const u = (x - (FELT_X - FELT_W / 2)) / FELT_W;
  const v = (z - (T.z - FELT_D / 2)) / FELT_D;
  if (!(u >= 0 && u < 1 && v >= 0 && v < 1)) return -1;
  const col = Math.floor(u * GRID_COLS);
  const row = Math.floor(v * GRID_ROWS);
  if (col === 0) return row < 3 ? 0 : -1;
  if (row < 3) return (col - 1) * 3 + 3 - row;
  if (row === 3) return RouletteSpot.Dozen1 + Math.floor((col - 1) / 4);
  return OUTSIDE_ORDER[Math.floor((col - 1) / 2)]!;
}

/** The middle of a spot's chip on the tabletop, world [x, z]. */
export function spotPoint(spot: number): [number, number] {
  const [cx, cy] = spotCell(spot);
  return [FELT_X - FELT_W / 2 + (cx / GRID_COLS) * FELT_W, T.z - FELT_D / 2 + (cy / GRID_ROWS) * FELT_D];
}

/** The felt's top surface height, for picking a click onto it. */
export const ROULETTE_FELT_Y = TOP;

/**
 * Where the camera stands while playing: at the south rail, leaning over the table and looking down on it, far enough
 * back that the wheel and the whole felt fit the screen's width. `fovY` is the camera's vertical field in degrees.
 */
export function rouletteCamera(aspect: number, fovY: number): { x: number; y: number; z: number; lookX: number; lookY: number; lookZ: number } {
  const halfH = Math.tan((fovY * Math.PI) / 360);
  const halfW = halfH * aspect;
  // The table's half width with a margin, and its half depth (the depth is foreshortened by the downward look).
  const fit = Math.max((T.hx + 0.45) / halfW, (T.hz + 0.4) / halfH);
  const d = Math.min(4.6, Math.max(1.7, fit));
  const elevation = (56 * Math.PI) / 180;
  const lookY = T.height;
  const lookZ = T.z + 0.08;
  return { x: T.x, y: lookY + d * Math.sin(elevation), z: lookZ + d * Math.cos(elevation), lookX: T.x, lookY, lookZ };
}

const std = (color: number, roughness = 0.6, metalness = 0): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ color, roughness, metalness });

function wheelTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d')!;
  const c = size / 2;
  g.fillStyle = '#2a160c';
  g.fillRect(0, 0, size, size);
  ROULETTE_WHEEL_ORDER.forEach((n, i) => {
    g.beginPath();
    g.moveTo(c, c);
    // Pocket 0 sits at the top of the texture, then clockwise.
    g.arc(c, c, c - 6, -Math.PI / 2 + (i - 0.5) * POCKET, -Math.PI / 2 + (i + 0.5) * POCKET);
    g.closePath();
    g.fillStyle = n === 0 ? '#1d7a3f' : isRedPocket(n) ? '#a8231b' : '#17171b';
    g.fill();
    g.strokeStyle = '#d6b256';
    g.lineWidth = 1.5;
    g.stroke();
  });
  g.beginPath();
  g.arc(c, c, c * 0.52, 0, Math.PI * 2);
  g.fillStyle = '#3a2412';
  g.fill();
  g.beginPath();
  g.arc(c, c, c * 0.14, 0, Math.PI * 2);
  g.fillStyle = '#d6b256';
  g.fill();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** The betting layout: zero, three rows of twelve, the dozens and the even-money boxes. */
function layoutTexture(): THREE.CanvasTexture {
  const cols = 13;
  const rows = 5;
  const cell = 80;
  const canvas = document.createElement('canvas');
  canvas.width = cols * cell;
  canvas.height = rows * cell;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#0d6b43';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.strokeStyle = '#e8c46a';
  g.lineWidth = 3;
  const box = (x: number, y: number, w: number, h: number, label: string, fill?: string): void => {
    if (fill) {
      g.fillStyle = fill;
      g.fillRect(x * cell + 6, y * cell + 6, w * cell - 12, h * cell - 12);
    }
    g.strokeRect(x * cell + 2, y * cell + 2, w * cell - 4, h * cell - 4);
    g.fillStyle = '#f4efe2';
    g.font = '700 34px system-ui, sans-serif';
    g.fillText(label, (x + w / 2) * cell, (y + h / 2) * cell + 2);
  };
  box(0, 0, 1, 3, '0', '#1d7a3f');
  for (let row = 0; row < 3; row++) {
    for (let col = 0; col < 12; col++) {
      const n = col * 3 + 3 - row;
      box(col + 1, row, 1, 1, String(n), isRedPocket(n) ? '#a8231b' : '#17171b');
    }
  }
  ['1st 12', '2nd 12', '3rd 12'].forEach((label, i) => box(1 + i * 4, 3, 4, 1, label));
  ['1-18', 'EVEN', 'RED', 'BLACK', 'ODD', '19-36'].forEach((label, i) => box(1 + i * 2, 4, 2, 1, label, label === 'RED' ? '#a8231b' : label === 'BLACK' ? '#17171b' : undefined));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * The roulette table: a wheel that turns and a ball that spins out and settles in the winning pocket, and the
 * betting felt. Everything on it is decided by the server; this only plays back what `roulette` says. The ball's
 * run is a pure function of how far into the spin we are, so it needs no physics and no sync beyond the phase.
 */
export class RouletteView {
  readonly group = new THREE.Group();
  private readonly wheel: THREE.Mesh;
  private readonly ball: THREE.Mesh;
  private readonly textures: THREE.Texture[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly stacks: THREE.Mesh[] = [];
  private readonly chipGeometry: THREE.BufferGeometry;
  /** A glow on the box under the pointer while playing, and a pulsing one on the winning number after a spin. */
  private readonly hoverMark: THREE.Mesh;
  private readonly winMark: THREE.Mesh;
  private readonly winMaterial: THREE.MeshBasicNodeMaterial;
  private winning = -1;
  private angle = 0;
  private phase: RouletteWire['phase'] = 'idle';
  private spinStart = 0;
  private target = 0;
  private clock = 0;

  constructor() {
    this.group.name = 'roulette';
    const mat = (m: THREE.Material): THREE.Material => {
      this.materials.push(m);
      return m;
    };
    const body = new THREE.Mesh(new THREE.BoxGeometry(T.hx * 2, T.height - 0.05, T.hz * 2), mat(std(0x2a160c, 0.5)));
    body.position.set(T.x, (T.height - 0.05) / 2, T.z);
    const rail = new THREE.Mesh(new THREE.BoxGeometry(T.hx * 2 + 0.16, 0.06, T.hz * 2 + 0.16), mat(std(0x1a1210, 0.55)));
    rail.position.set(T.x, T.height - 0.03, T.z);
    const felt = new THREE.Mesh(new THREE.BoxGeometry(T.hx * 2, 0.02, T.hz * 2), mat(std(0x0d6b43, 0.95)));
    felt.position.set(T.x, T.height + 0.002, T.z);
    this.group.add(body, rail, felt);

    const layout = layoutTexture();
    this.textures.push(layout);
    const betting = new THREE.Mesh(new THREE.PlaneGeometry(FELT_W, FELT_D), mat(new THREE.MeshBasicNodeMaterial({ map: layout })));
    betting.rotation.x = -Math.PI / 2;
    betting.position.set(FELT_X, TOP, T.z);
    this.group.add(betting);

    // The wheel: a gold bowl rim, and a disc of coloured pockets that turns.
    const rim = new THREE.Mesh(new THREE.CylinderGeometry(WHEEL_RADIUS + 0.06, WHEEL_RADIUS + 0.08, 0.06, 32), mat(std(0xd6b256, 0.3, 0.85)));
    rim.position.set(WHEEL_X, T.height + 0.03, T.z);
    const wheelTex = wheelTexture();
    this.textures.push(wheelTex);
    this.wheel = new THREE.Mesh(new THREE.CircleGeometry(WHEEL_RADIUS, 37).rotateX(-Math.PI / 2), mat(new THREE.MeshBasicNodeMaterial({ map: wheelTex })));
    this.wheel.position.set(WHEEL_X, T.height + 0.062, T.z);
    this.ball = new THREE.Mesh(new THREE.SphereGeometry(0.026, 10, 8), mat(std(0xfafafa, 0.15)));
    this.group.add(rim, this.wheel, this.ball);

    // One stack of chips per spot, shown at the height of what everyone has on it.
    const chipGeometry = new THREE.CylinderGeometry(0.05, 0.05, 1, 14).translate(0, 0.5, 0);
    // Gold chips read on the red, black and green boxes alike.
    const chipMaterial = mat(std(0xe8c46a, 0.35, 0.4));
    for (let spot = 0; spot < ROULETTE_SPOTS; spot++) {
      const [px, pz] = spotPoint(spot);
      const stack = new THREE.Mesh(chipGeometry, chipMaterial);
      stack.position.set(px, TOP, pz);
      stack.visible = false;
      this.stacks.push(stack);
      this.group.add(stack);
    }
    this.chipGeometry = chipGeometry;

    const markGeometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const hoverMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xffe08a, transparent: true, opacity: 0.35, depthWrite: false });
    this.winMaterial = new THREE.MeshBasicNodeMaterial({ color: 0xffd34d, transparent: true, opacity: 0.5, depthWrite: false });
    this.materials.push(hoverMaterial, this.winMaterial);
    this.hoverMark = new THREE.Mesh(markGeometry, hoverMaterial);
    this.winMark = new THREE.Mesh(markGeometry, this.winMaterial);
    for (const m of [this.hoverMark, this.winMark]) {
      m.visible = false;
      m.renderOrder = 2;
      this.group.add(m);
    }
    this.placeBall(0);
  }

  /** Takes in the server's description of the table. */
  show(r: RouletteWire): void {
    if (r.phase === 'spin' && this.phase !== 'spin') {
      this.spinStart = this.clock;
      this.target = Math.max(0, ROULETTE_WHEEL_ORDER.indexOf(r.winning));
    } else if (r.phase !== 'spin') {
      const last = r.winning >= 0 ? r.winning : r.history[0];
      if (last !== undefined) this.target = Math.max(0, ROULETTE_WHEEL_ORDER.indexOf(last));
    }
    this.phase = r.phase;
    this.winning = r.phase === 'result' ? r.winning : -1;
    if (this.winning >= 0) this.mark(this.winMark, this.winning, 0.003);
    this.winMark.visible = this.winning >= 0;
    const amounts = new Map(r.table.map((b) => [b.spot, b.amount]));
    this.stacks.forEach((stack, spot) => {
      const chips = Math.min(12, Math.ceil((amounts.get(spot) ?? 0) / ROULETTE_CHIP));
      stack.visible = chips > 0;
      stack.scale.y = chips * 0.0125;
    });
  }

  /** Lights the box under the pointer (-1 for none). */
  hover(spot: number): void {
    this.hoverMark.visible = spot >= 0;
    if (spot >= 0) this.mark(this.hoverMark, spot, 0.002);
  }

  private mark(mesh: THREE.Mesh, spot: number, lift: number): void {
    const [bx, by, bw, bh] = spotBox(spot);
    const cw = FELT_W / GRID_COLS;
    const ch = FELT_D / GRID_ROWS;
    mesh.position.set(FELT_X - FELT_W / 2 + (bx + bw / 2) * cw, TOP + lift, T.z - FELT_D / 2 + (by + bh / 2) * ch);
    mesh.scale.set(bw * cw - 0.01, 1, bh * ch - 0.01);
  }

  update(dt: number): void {
    this.clock += dt;
    if (this.winning >= 0) this.winMaterial.opacity = 0.35 + 0.3 * Math.sin(this.clock * 6) ** 2;
    this.angle += dt * WHEEL_SPEED;
    // The disc's texture has pocket 0 at its top (-z), so rotating the mesh about Y carries the pockets round.
    this.wheel.rotation.y = -this.angle;
    this.placeBall(this.phase === 'spin' ? Math.min(1, (this.clock - this.spinStart) / SPIN_SECONDS) : 1);
  }

  /** The ball runs the other way round the rim, slows, and drops in: t = 0 at launch, 1 once it has settled. */
  private placeBall(t: number): void {
    const settled = this.target * POCKET;
    // How far round the ball still has to go, in radians relative to the wheel: five turns at launch, none at the end.
    const remaining = (1 - t) * (1 - t) * Math.PI * 2 * 5;
    const relative = settled + remaining;
    const radius = t < 0.8 ? WHEEL_RADIUS - 0.04 : WHEEL_RADIUS - 0.04 - ((t - 0.8) / 0.2) * 0.14;
    const world = relative + this.angle;
    this.ball.position.set(WHEEL_X + Math.sin(world) * radius, T.height + 0.09 + (t >= 1 ? 0 : 0.01), T.z - Math.cos(world) * radius);
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    this.chipGeometry.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
