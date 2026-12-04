import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rentalShackStatics, SHACK, SHACK_COUNTER, SHACK_TANK_RACK, SHACK_WINDOW } from '@game/shared';

type Rgb = [number, number, number];
const hex = (c: number): Rgb => [((c >> 16) & 255) / 255, ((c >> 8) & 255) / 255, (c & 255) / 255].map((v) => v ** 2.2) as Rgb;

export function paint(g: THREE.BufferGeometry, color: number): THREE.BufferGeometry {
  const [r, gr, b] = hex(color);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([r, gr, b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

export const box = (w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry => paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z), color);

export function canvasTexture(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  draw(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** Draws `text` centred at (x, y), shrinking the font until it fits `width` (the fallback font may be wider than the one asked for). */
export function fitText(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, width: number): void {
  const family = '"Arial Black", Impact, Arial, sans-serif';
  g.font = `900 ${size}px ${family}`;
  const w = g.measureText(text).width;
  if (w > width) g.font = `900 ${Math.floor((size * width) / w)}px ${family}`;
  g.fillText(text, x, y);
}

/** The big painted board on the roof: white letters on deep teal, a coral wave under them. Readable from the ramp. */
function signTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 256, (g) => {
    g.fillStyle = '#0c5560';
    g.fillRect(0, 0, 1024, 256);
    for (let i = 0; i < 700; i++) {
      g.fillStyle = `rgba(255,255,255,${0.015 + ((i * 37) % 10) / 400})`;
      g.fillRect((i * 7919) % 1024, (i * 104729) % 256, 40 + ((i * 13) % 60), 2);
    }
    g.strokeStyle = '#f4efe2';
    g.lineWidth = 10;
    g.strokeRect(14, 14, 996, 228);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#f7f3e8';
    fitText(g, 'JET SKI RENTALS', 512, 100, 128, 940);
    g.fillStyle = '#ffc14d';
    g.font = '900 62px "Arial Black", Impact, Arial, sans-serif';
    g.fillText('SCUBA  •  DIVE GEAR', 512, 190);
    g.strokeStyle = '#ef6a4c';
    g.lineWidth = 6;
    g.beginPath();
    for (let x = 40; x <= 984; x += 4) g.lineTo(x, 232 + Math.sin(x / 22) * 4);
    g.stroke();
  });
}

/** The small board on the south wall, for boats coming in along the head. */
function sideSignTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 96, (g) => {
    g.fillStyle = '#f4efe2';
    g.fillRect(0, 0, 512, 96);
    g.strokeStyle = '#0c5560';
    g.lineWidth = 6;
    g.strokeRect(6, 6, 500, 84);
    g.fillStyle = '#0c5560';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fitText(g, 'EAST QUAY DIVE & RENTALS', 256, 50, 44, 470);
  });
}

function awningTexture(): THREE.CanvasTexture {
  const tex = canvasTexture(128, 16, (g) => {
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#f4efe2' : '#e5573b';
      g.fillRect(i * 16, 0, 16, 16);
    }
  });
  tex.wrapS = THREE.RepeatWrapping;
  return tex;
}

/** The international dive flag: red with a white diagonal. */
function diveFlagTexture(): THREE.CanvasTexture {
  return canvasTexture(96, 64, (g) => {
    g.fillStyle = '#d6232a';
    g.fillRect(0, 0, 96, 64);
    g.fillStyle = '#f7f7f2';
    g.beginPath();
    g.moveTo(0, 0);
    g.lineTo(38, 0);
    g.lineTo(96, 64);
    g.lineTo(58, 64);
    g.closePath();
    g.fill();
  });
}

function burgeeTexture(): THREE.CanvasTexture {
  return canvasTexture(96, 64, (g) => {
    g.fillStyle = '#ffc14d';
    g.fillRect(0, 0, 96, 64);
    g.fillStyle = '#0c5560';
    g.fillRect(0, 26, 96, 12);
  });
}

const TEAL = 0x2c9c98;
const WHITE = 0xf1eee4;
const CORAL = 0xe0583d;
const DARK = 0x1d2a2e;

/**
 * The East Quay rental shack (shared world/rental-shack.ts has the plan and colliders): a teal board shack with white
 * trim and a coral roof at the jetty head's east end, a service window with a striped awning, a big painted sign and
 * two flags above it, racks of gear around it (scuba tanks, wetsuits, paddle boards, a life ring) and shelves of vests
 * behind the counter. About seven draws, built once; update() lets the flags flutter.
 */
export class RentalShackView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly flags: { pivot: THREE.Object3D; base: number; phase: number }[] = [];

  constructor(shadows: boolean) {
    this.group.name = 'rental-shack';
    const { west: w, east: e, north: n, south: s, height: h } = SHACK;
    const cz = (n + s) / 2;
    const win = SHACK_WINDOW;

    const body: THREE.BufferGeometry[] = [];
    // Walls: the collider boxes, teal (the first seven), with white corner posts and window trim.
    const statics = rentalShackStatics();
    for (const b of statics.slice(0, 7)) body.push(box(b.hx * 2, b.hy * 2, b.hz * 2, b.x, b.y, b.z, TEAL));
    for (const x of [w, e - 0.1]) for (const z of [n, s - 0.1]) body.push(box(0.22, h, 0.22, x + 0.05, h / 2, z + 0.05, WHITE));
    const trim = 0.07;
    body.push(box(0.1, trim, win.z1 - win.z0 + 0.2, w - 0.02, win.sill - trim / 2, (win.z0 + win.z1) / 2, WHITE));
    body.push(box(0.1, trim, win.z1 - win.z0 + 0.2, w - 0.02, win.head + trim / 2, (win.z0 + win.z1) / 2, WHITE));
    for (const z of [win.z0 - trim / 2, win.z1 + trim / 2]) body.push(box(0.1, win.head - win.sill, trim, w - 0.02, (win.sill + win.head) / 2, z, WHITE));
    // Counter: a white-topped bar with a teal front and a footrail.
    const c = SHACK_COUNTER;
    body.push(box(w - c.x0, 0.06, c.z1 - c.z0 + 0.1, (c.x0 + w) / 2, c.top, cz, WHITE));
    body.push(box(0.05, c.top - 0.08, c.z1 - c.z0, c.x0 + 0.03, (c.top - 0.04) / 2, cz, TEAL));
    // Roof: a coral slab rising to the east over a white fascia, overhanging the front.
    const rise = 0.4;
    const len = e - (w - 1.1) + 0.2;
    const slope = Math.atan2(rise, len);
    const roof = new THREE.BoxGeometry(len, 0.12, s - n + 0.5).rotateZ(slope).translate((w - 1.1 + e + 0.2) / 2, h + 0.25, cz);
    body.push(paint(roof, CORAL));
    const fascia = new THREE.BoxGeometry(0.08, 0.2, s - n + 0.5).translate(w - 1.1, h + 0.08, cz);
    body.push(paint(fascia, WHITE));
    // The roof sign's frame and posts, and the two flag poles.
    body.push(box(0.12, 2.3, 0.12, w - 0.3, h + 1.2, n + 0.4, DARK), box(0.12, 2.3, 0.12, w - 0.3, h + 1.2, s - 0.4, DARK));
    body.push(box(0.08, 1.58, 6.08, w - 0.3, h + 1.85, cz, DARK));
    for (const z of [n + 0.4, s - 0.4]) body.push(paint(new THREE.CylinderGeometry(0.035, 0.045, 3.5, 8).translate(w + 0.35, h + 1.9, z), WHITE));
    // Interior: shelves behind the window with stacks of orange vests, masks and fins.
    for (const y of [1.35, 1.9]) body.push(box(0.35, 0.05, s - n - 0.5, e - 0.35, y, cz, 0x7a5a3a));
    for (let i = 0; i < 6; i++) {
      const z = n + 0.4 + i * 0.4;
      body.push(box(0.28, 0.3, 0.3, e - 0.35, 1.52, z, i % 2 ? 0xf08a24 : 0xe8452c));
      body.push(box(0.26, 0.26, 0.3, e - 0.35, 2.05, z, [0x1f7fb0, 0xf2d230, 0x1d2a2e][i % 3]!));
    }
    // Racks outside: scuba tanks in a stand against the south wall, wetsuits on a rail, a door, paddle boards, a life ring.
    const r = SHACK_TANK_RACK;
    body.push(box(r.x1 - r.x0, 0.1, r.z1 - r.z0, (r.x0 + r.x1) / 2, 0.05, (r.z0 + r.z1) / 2, DARK));
    body.push(box(r.x1 - r.x0, 0.05, 0.05, (r.x0 + r.x1) / 2, 0.62, r.z0 + 0.05, DARK));
    for (let i = 0; i < 5; i++) {
      const x = r.x0 + 0.14 + i * 0.28;
      const z = (r.z0 + r.z1) / 2 + 0.02;
      body.push(paint(new THREE.CylinderGeometry(0.1, 0.1, 0.74, 14).translate(x, 0.48, z), i % 2 ? 0xf2c230 : 0xc9ced0));
      body.push(paint(new THREE.SphereGeometry(0.1, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, 0.85, z), i % 2 ? 0xf2c230 : 0xc9ced0));
      body.push(box(0.05, 0.1, 0.05, x, 0.93, z, 0x8a8f93));
    }
    const rail = new THREE.CylinderGeometry(0.02, 0.02, 1.1, 8).rotateZ(Math.PI / 2).translate(94.4, 2.0, s + 0.1);
    body.push(paint(rail, DARK));
    ([[94.05, 0x15191b], [94.4, 0x1f7fb0], [94.75, 0xe0583d]] as const).forEach(([x, col]) => body.push(box(0.3, 0.95, 0.05, x, 1.5, s + 0.1, col)));
    body.push(box(0.95, 2.1, 0.07, 95.45, 1.05, s + 0.05, WHITE), box(0.8, 1.98, 0.08, 95.45, 1.05, s + 0.05, TEAL), box(0.06, 0.12, 0.06, 95.1, 1.0, s + 0.1, 0xd8b04a));
    // Paddle boards leaning on the east wall.
    ([[cz - 0.55, 0xf2d230], [cz + 0.05, WHITE], [cz + 0.65, 0xe0583d]] as const).forEach(([z, col], i) => {
      const board = new THREE.BoxGeometry(0.06, 1.9, 0.5).rotateZ(0.14).translate(e + 0.26, 0.95, z);
      body.push(paint(board, col));
      body.push(box(0.07, 1.9, 0.06, e + 0.26, 0.95, z, i === 1 ? 0x0c5560 : WHITE).rotateZ(0.14));
    });
    // Life ring on the west wall, beside the window.
    body.push(paint(new THREE.TorusGeometry(0.25, 0.075, 8, 18).rotateY(Math.PI / 2).translate(w - 0.1, 1.65, n + 0.38), 0xe8452c));
    // Bunting: a string of small pennants between the flag poles, at the roof sign's height.
    for (let i = 0; i < 9; i++) {
      const z = n + 0.4 + (i + 0.5) * ((s - n - 0.8) / 9);
      body.push(paint(new THREE.CylinderGeometry(0.09, 0, 0.22, 3).scale(1, 1, 0.1).translate(w + 0.35, h + 3.15, z), [CORAL, 0xffc14d, WHITE, TEAL][i % 4]!));
    }
    this.add(body, new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.72, metalness: 0 }), 'shack-body', shadows);

    // Sign boards.
    const signTex = signTexture();
    const sign = new THREE.PlaneGeometry(6, 1.5).rotateY(-Math.PI / 2).translate(w - 0.35 - 0.06, h + 1.85, cz);
    this.addTextured(sign, signTex, 'shack-sign');
    const sideTex = sideSignTexture();
    this.addTextured(new THREE.PlaneGeometry(2.0, 0.375).translate(94.4, 2.45, s + 0.03), sideTex, 'shack-sign-side');
    // The awning over the counter, sloping down to the front.
    const awnTex = awningTexture();
    awnTex.repeat.set(2, 1);
    this.addTextured(new THREE.BoxGeometry(1.15, 0.05, s - n - 0.4).rotateZ(0.2).translate(w - 0.55, win.head + 0.22, cz), awnTex, 'shack-awning');

    // Flags, hinged at their poles so they flutter.
    for (const [z, tex, dir] of [
      [n + 0.4, diveFlagTexture(), 1],
      [s - 0.4, burgeeTexture(), -1],
    ] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(w + 0.35, h + 3.15, z);
      const geo = new THREE.PlaneGeometry(0.95, 0.62).rotateY(Math.PI / 2).translate(0, 0.3, dir * 0.5);
      const mesh = this.addTextured(geo, tex, 'shack-flag', pivot, THREE.DoubleSide);
      mesh.castShadow = false;
      this.group.add(pivot);
      this.flags.push({ pivot, base: 0, phase: z });
    }
  }

  private add(parts: THREE.BufferGeometry[], material: THREE.Material, name: string, shadows: boolean): void {
    const merged = mergeGeometries(parts, false)!;
    for (const p of parts) p.dispose();
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.materials.push(material);
  }

  private addTextured(geo: THREE.BufferGeometry, map: THREE.Texture, name: string, parent: THREE.Object3D = this.group, side: THREE.Side = THREE.FrontSide): THREE.Mesh {
    const material = new THREE.MeshStandardNodeMaterial({ map, roughness: 0.7, metalness: 0, side });
    const mesh = new THREE.Mesh(geo, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    parent.add(mesh);
    this.materials.push(material);
    this.textures.push(map);
    return mesh;
  }

  /** The flags' flutter: a gentle sway about their poles. */
  update(seconds: number): void {
    for (const f of this.flags) f.pivot.rotation.y = f.base + Math.sin(seconds * 3.1 + f.phase * 2) * 0.12 + Math.sin(seconds * 7.3 + f.phase) * 0.04;
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}

