import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { gateShelterStatics, GATE_SHELTER, TERMINAL, TERMINAL_DESKS, TERMINAL_ENTRANCE_Z, TERMINAL_GATE_X, TERMINAL_KIOSK, TERMINAL_KIOSKS, TERMINAL_LANTERN, TERMINAL_SEATS, TERMINAL_SHOP, TERMINAL_SHOPS, terminalShell } from '@game/shared';
import { paint } from './rental-shack-view';
import { boardCasings, boardSheet, terminalBoards } from './airport-terminal-boards';
import { sortParts, surfaceMeshes, type AirportSurfaces } from './airport-surfaces';

/**
 * The airport terminal (shared world/airport-terminal.ts has the plan and colliders): a white concrete hall with a
 * glazed front on the spur road under a canopy, check-in desks and seat rows inside, airside doors to the south, and
 * the boarding shelter on the gate stand across the apron road. Two draws (the building and shelter merged into one
 * mesh with vertex colours, the name boards into one mesh on one sheet), hidden past the draw distance.
 */
const WALL = 0xe6e4dc;
const TRIM = 0xb9bbb6;
const GLASS = 0x1f3c48;
const FRAME = 0x2a2e31;
const DESK = 0x35506b;
const DESK_TOP = 0xd9d9d4;
const SEAT = 0x2f5d8a;
const KIOSK_BAND = 0x2e9bd6;
const COFFEE = 0x6b4a33;
const NEWS = 0x2f6b4a;
const BOARD = 0x10161a;
const FLOOR = 0x958f85;
const CEILING = 0xb9b7b1;

const solid = (g: THREE.BufferGeometry, color: number): THREE.BufferGeometry => paint(g.index ? g.toNonIndexed() : g, color);
const box = (x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number): THREE.BufferGeometry =>
  solid(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), color);

/** The name boards: where each stands, its size (m) and its part of the sheet (u0, v0, u1, v1; v up). */
export const TERMINAL_SIGNS = [
  { id: 'name', face: 'east', at: TERMINAL_ENTRANCE_Z, y: 7.1, width: 22, height: 2.2, uv: [0, 0.5, 1, 1] },
  { id: 'departures', face: 'east', at: TERMINAL_ENTRANCE_Z, y: 4.45, width: 6.4, height: 0.9, uv: [0, 0, 0.5, 0.5] },
  { id: 'gates', face: 'south', at: TERMINAL_GATE_X, y: 3.9, width: 6.4, height: 0.9, uv: [0.5, 0, 1, 0.5] },
  { id: 'gates-shelter', face: 'shelter', at: TERMINAL_GATE_X, y: GATE_SHELTER.clear - 0.45, width: 5.4, height: 0.76, uv: [0.5, 0, 1, 0.5] },
] as const;

/**
 * The glazing (polish over the brother's hall, which had glass painted on solid walls): window openings in the drawn
 * walls, glass in them, so from inside the hall the apron and the spur road show through. The colliders stay whole
 * walls (glass is solid). Each opening is [from, to] along its wall and [bottom, top]. Landside (east): a curtain wall
 * each side of the entrance up to the canopy's height, and a clerestory over the name board. Airside (south): tall
 * windows each side of the gates' doors, onto the apron.
 */
type Opening = readonly [a0: number, a1: number, y0: number, y1: number];
export function terminalGlazing(): { east: Opening[]; south: Opening[] } {
  const { west: w, east: e, north: n, south: s, height: h, door } = TERMINAL;
  const [ez0, ez1] = [TERMINAL_ENTRANCE_Z - door / 2, TERMINAL_ENTRANCE_Z + door / 2];
  const [gx0, gx1] = [TERMINAL_GATE_X - door / 2, TERMINAL_GATE_X + door / 2];
  const east: Opening[] = [];
  for (const [z0, z1] of [[n + 1.5, ez0 - 0.8], [ez1 + 0.8, s - 1.5]] as const) east.push([z0, z1, 0.7, 5.6], [z0, z1, 8.6, h - 1.0]);
  east.push([ez0 - 0.8, ez1 + 0.8, 8.6, h - 1.0]);
  const south: Opening[] = [];
  for (const [x0, x1] of [[w + 1.5, gx0 - 0.8], [gx1 + 0.8, e - 1.5]] as const) south.push([x0, x1, 0.6, 5.0]);
  return { east, south };
}

/**
 * A wall slab drawn round its openings: the slab spans [a0, a1] along its wall and [y0, y1], and is cut into the cells
 * of the grid its openings' edges make, keeping the cells no opening covers (merged along each row). `place` turns a
 * cell (along, up) into a box.
 */
function wallRound(a0: number, a1: number, y0: number, y1: number, holes: readonly Opening[], place: (b0: number, b1: number, c0: number, c1: number) => THREE.BufferGeometry): THREE.BufferGeometry[] {
  const us = [...new Set([a0, a1, ...holes.flatMap(([p, q]) => [p, q])])].filter((u) => u >= a0 && u <= a1).sort((a, b) => a - b);
  const ys = [...new Set([y0, y1, ...holes.flatMap(([, , p, q]) => [p, q])])].filter((y) => y >= y0 && y <= y1).sort((a, b) => a - b);
  const out: THREE.BufferGeometry[] = [];
  for (let j = 0; j + 1 < ys.length; j++) {
    const [c0, c1] = [ys[j]!, ys[j + 1]!];
    let run: number | null = null;
    for (let i = 0; i + 1 < us.length; i++) {
      const [b0, b1] = [us[i]!, us[i + 1]!];
      const open = holes.some(([p, q, r, t]) => b0 >= p - 1e-6 && b1 <= q + 1e-6 && c0 >= r - 1e-6 && c1 <= t + 1e-6);
      if (!open && run === null) run = b0;
      if ((open || i + 2 === us.length) && run !== null) {
        const end = open ? b0 : b1;
        if (end - run > 1e-4) out.push(place(run, end, c0, c1));
        run = null;
      }
    }
  }
  return out;
}

/** The terminal's and the shelter's drawn parts (non-indexed, vertex-coloured), to merge into one mesh. */
export function terminalParts(): THREE.BufferGeometry[] {
  const { west: w, east: e, north: n, south: s, height: h, roof, door, doorHead } = TERMINAL;
  const out: THREE.BufferGeometry[] = [];
  const t = TERMINAL.wall;
  const glazing = terminalGlazing();
  // The shell (shared terminalShell's colliders), the east and south walls drawn round their glazing.
  terminalShell().forEach((b, i) => {
    if (i >= 2 && i <= 7) return;
    out.push(box(b.x - b.hx, b.x + b.hx, b.y - b.hy, b.y + b.hy, b.z - b.hz, b.z + b.hz, WALL));
  });
  const [ez0, ez1] = [TERMINAL_ENTRANCE_Z - door / 2, TERMINAL_ENTRANCE_Z + door / 2];
  const [gx0, gx1] = [TERMINAL_GATE_X - door / 2, TERMINAL_GATE_X + door / 2];
  const eastDoor: Opening = [ez0, ez1, 0, doorHead];
  const southDoor: Opening = [gx0, gx1, 0, doorHead];
  out.push(...wallRound(n + t, s - t, 0, h, [...glazing.east, eastDoor], (z0, z1, y0, y1) => box(e - t, e, y0, y1, z0, z1, WALL)));
  out.push(...wallRound(w, e, 0, h, [...glazing.south, southDoor], (x0, x1, y0, y1) => box(x0, x1, y0, y1, s - t, s, WALL)));
  for (const [z0, z1, y0, y1] of glazing.east) out.push(box(e - t / 2 - 0.02, e - t / 2 + 0.02, y0, y1, z0, z1, GLASS));
  for (const [x0, x1, y0, y1] of glazing.south) out.push(box(x0, x1, y0, y1, s - t / 2 - 0.02, s - t / 2 + 0.02, GLASS));
  // The hall's floor (honed tile) and a ceiling under the roof slab.
  out.push(box(w + t, e - t, 0, 0.03, n + t, s - t, FLOOR));
  out.push(box(w + t, e - t, h - 0.08, h - 0.02, n + t, s - t, CEILING));
  // Roof: a parapet round the slab's edge and a raised lantern along the hall's middle.
  out.push(box(w - 0.3, e + 0.3, h + roof, h + roof + 0.5, n - 0.3, n, TRIM), box(w - 0.3, e + 0.3, h + roof, h + roof + 0.5, s, s + 0.3, TRIM));
  out.push(box(w - 0.3, w, h + roof, h + roof + 0.5, n, s, TRIM), box(e, e + 0.3, h + roof, h + roof + 0.5, n, s, TRIM));
  const lt = TERMINAL_LANTERN;
  out.push(box(lt.west, lt.east, h + roof, h + roof + lt.rise, lt.north, lt.south, TRIM), box(lt.west - 0.4, lt.east + 0.4, h + roof + lt.rise, h + roof + lt.rise + 0.3, lt.north - 0.4, lt.south + 0.4, WALL));
  // The landside front's mullions and transoms over the glazing.
  for (const [z0, z1, y0, y1] of glazing.east) {
    const bays = Math.max(1, Math.round((z1 - z0) / 1.8));
    for (let k = 0; k <= bays; k++) out.push(box(e, e + 0.12, y0, y1, z0 + ((z1 - z0) * k) / bays - 0.06, z0 + ((z1 - z0) * k) / bays + 0.06, FRAME));
    for (const y of [y0, y1, ...(y1 - y0 > 3 ? [y0 + 2.4] : [])]) out.push(box(e, e + 0.12, y - 0.06, y + 0.06, z0, z1, FRAME));
  }
  // The entrance: a dark frame, and a canopy out over the pavement on two slim posts.
  out.push(box(e, e + 0.15, 0, doorHead + 0.15, ez0 - 0.2, ez0, FRAME), box(e, e + 0.15, 0, doorHead + 0.15, ez1, ez1 + 0.2, FRAME), box(e, e + 0.15, doorHead, doorHead + 0.2, ez0, ez1, FRAME));
  out.push(box(e, e + 3.6, 3.75, 3.95, ez0 - 2, ez1 + 2, TRIM));
  for (const z of [ez0 - 1.7, ez1 + 1.7]) out.push(solid(new THREE.CylinderGeometry(0.07, 0.07, 3.75, 8).translate(e + 3.3, 3.75 / 2, z), FRAME));
  // The airside wall's mullions over its windows, and the gates' door frame.
  for (const [x0, x1, y0, y1] of glazing.south) {
    const bays = Math.max(1, Math.round((x1 - x0) / 1.8));
    for (let k = 0; k <= bays; k++) out.push(box(x0 + ((x1 - x0) * k) / bays - 0.06, x0 + ((x1 - x0) * k) / bays + 0.06, y0, y1, s, s + 0.12, FRAME));
    for (const y of [y0, y1, y0 + 2.4]) out.push(box(x0, x1, y - 0.06, y + 0.06, s, s + 0.12, FRAME));
  }
  out.push(box(gx0 - 0.2, gx0, 0, doorHead + 0.15, s, s + 0.15, FRAME), box(gx1, gx1 + 0.2, 0, doorHead + 0.15, s, s + 0.15, FRAME), box(gx0, gx1, doorHead, doorHead + 0.2, s, s + 0.15, FRAME));
  // Inside: the check-in desks (a blue front under a pale top, a divider between positions) and the seat rows with
  // their backs, and the lit boards' casings (their faces are airport-terminal-boards.ts).
  const d = TERMINAL_DESKS;
  out.push(box(d.x0, d.x1, 0, d.top - 0.06, d.z0, d.z1, DESK), box(d.x0 - 0.05, d.x1 + 0.1, d.top - 0.06, d.top, d.z0 - 0.05, d.z1 + 0.05, DESK_TOP));
  for (let z = d.z0; z <= d.z1 + 0.01; z += 3) out.push(box(d.x0, d.x1, d.top, d.top + 0.35, z - 0.04, z + 0.04, TRIM));
  for (const c of boardCasings()) out.push(solid(c, BOARD));
  const b = TERMINAL_SEATS;
  for (const z of b.rows) {
    out.push(box(b.x0, b.x1, b.top - 0.1, b.top, z - b.depth / 2, z + b.depth / 2, SEAT), box(b.x0, b.x1, b.top, b.top + 0.45, z - 0.05, z + 0.05, SEAT));
    for (let x = b.x0 + 0.2; x < b.x1; x += 2.4) out.push(box(x, x + 0.08, 0, b.top - 0.1, z - 0.4, z + 0.4, FRAME));
  }
  // The self check-in kiosks: a pale body, a dark screen on the face toward the hall's middle (west), and a lit band.
  const k = TERMINAL_KIOSK;
  for (const q of TERMINAL_KIOSKS) {
    out.push(box(q.x - k.d / 2, q.x + k.d / 2, 0, k.h, q.z - k.w / 2, q.z + k.w / 2, DESK_TOP));
    out.push(box(q.x - k.d / 2 - 0.03, q.x - k.d / 2, 0.95, 1.4, q.z - k.w / 2 + 0.08, q.z + k.w / 2 - 0.08, BOARD));
    out.push(box(q.x - k.d / 2 - 0.02, q.x + k.d / 2 + 0.02, k.h - 0.08, k.h, q.z - k.w / 2 - 0.02, q.z + k.w / 2 + 0.02, KIOSK_BAND));
  }
  // The shops: an island counter under a canopy on four slim posts, a menu or rack board along its back.
  const sh = TERMINAL_SHOP;
  for (const q of TERMINAL_SHOPS) {
    const color = q.kind === 'coffee' ? COFFEE : NEWS;
    const [x0, x1, z0, z1] = [q.x - sh.w / 2, q.x + sh.w / 2, q.z - sh.d / 2, q.z + sh.d / 2];
    out.push(box(x0, x1, 0, sh.top - 0.05, z0, z1, color), box(x0 - 0.05, x1 + 0.05, sh.top - 0.05, sh.top, z0 - 0.05, z1 + 0.05, DESK_TOP));
    for (const x of [x0 + 0.1, x1 - 0.1]) for (const z of [z0 + 0.1, z1 - 0.1]) out.push(box(x - 0.04, x + 0.04, sh.top, sh.canopy, z - 0.04, z + 0.04, FRAME));
    out.push(box(x0 - 0.4, x1 + 0.4, sh.canopy, sh.canopy + 0.15, z0 - 0.4, z1 + 0.4, color));
    out.push(box(x0 + 0.3, x1 - 0.3, sh.top, sh.top + 0.9, q.z - 0.05, q.z + 0.05, q.kind === 'coffee' ? BOARD : TRIM));
  }
  // The boarding shelter: its posts and roof (the colliders), a fascia and a bench along the back.
  const g = GATE_SHELTER;
  const shelter = gateShelterStatics();
  shelter.forEach((p, i) => out.push(box(p.x - p.hx, p.x + p.hx, p.y - p.hy, p.y + p.hy, p.z - p.hz, p.z + p.hz, i < 4 ? FRAME : TRIM)));
  out.push(box(g.west + 1, g.east - 1, 0.4, 0.5, g.south - 1.2, g.south - 0.6, SEAT));
  for (let x = g.west + 1.2; x < g.east - 1; x += 3) out.push(box(x, x + 0.08, 0, 0.4, g.south - 1.15, g.south - 0.65, FRAME));
  return out;
}

/** The name boards as one geometry, each on its part of the sheet. */
export function terminalSigns(): THREE.BufferGeometry {
  const { east: e, south: s } = TERMINAL;
  const faces = TERMINAL_SIGNS.map((sign) => {
    const g = new THREE.PlaneGeometry(sign.width, sign.height);
    if (sign.face === 'east') g.rotateY(Math.PI / 2).translate(e + (sign.id === 'departures' ? 3.63 : 0.14), sign.y, sign.at);
    else if (sign.face === 'south') g.translate(sign.at, sign.y, s + 0.18);
    // The shelter's board faces the terminal (north), on the roof's edge.
    else g.rotateY(Math.PI).translate(sign.at, sign.y, GATE_SHELTER.north - 0.52);
    const uv = g.getAttribute('uv');
    const [u0, v0, u1, v1] = sign.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
    return g;
  });
  const merged = mergeGeometries(faces, false)!;
  for (const f of faces) f.dispose();
  return merged;
}

/** The sheet: the airport's name across the top half; DEPARTURES and GATES side by side below. */
function signSheet(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 204;
  const g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
  if (!g) return null;
  const family = '"Arial Black", Impact, Arial, sans-serif';
  const fit = (text: string, x: number, y: number, size: number, room: number) => {
    g.font = `900 ${size}px ${family}`;
    const wide = g.measureText(text).width;
    if (wide > room) g.font = `900 ${Math.floor((size * room) / wide)}px ${family}`;
    g.fillText(text, x, y);
  };
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#16384a';
  g.fillRect(0, 0, 1024, 102);
  g.fillStyle = '#f3f1ea';
  fit('INTERNATIONAL AIRPORT', 512, 53, 70, 960);
  g.fillStyle = '#10161a';
  g.fillRect(0, 102, 1024, 102);
  g.fillStyle = '#f2c230';
  fit('DEPARTURES', 256, 155, 56, 460);
  fit('GATES 1 – 2', 768, 155, 56, 460);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The sliding glass doors: each doorway's middle, the wall it is in (its leaves slide along x or z), and its leaves' travel. */
export interface SlidingDoor {
  x: number;
  z: number;
  along: 'x' | 'z';
}
export const SLIDING_DOORS: readonly SlidingDoor[] = [
  { x: TERMINAL.east - TERMINAL.wall / 2, z: TERMINAL_ENTRANCE_Z, along: 'z' },
  { x: TERMINAL_GATE_X, z: TERMINAL.south - TERMINAL.wall / 2, along: 'x' },
];
/** They open for anyone on foot this close to a doorway's middle (m), and slide this fast (share of the way per second). */
export const DOOR_SENSE = 3.5;
const DOOR_SPEED = 2.5;
/** How far each leaf slides open (m): almost its whole width, behind the fixed glass beside the opening. */
const DOOR_TRAVEL = TERMINAL.door / 2 - 0.1;

/** One leaf: framed glass, built along x from -half to +half, standing from the floor to the door's head. */
function leafGeometry(): THREE.BufferGeometry {
  const half = TERMINAL.door / 4;
  const head = TERMINAL.doorHead;
  const parts = [
    box(-half + 0.05, half - 0.05, 0.05, head - 0.05, -0.02, 0.02, GLASS),
    box(-half, -half + 0.06, 0, head, -0.04, 0.04, FRAME),
    box(half - 0.06, half, 0, head, -0.04, 0.04, FRAME),
    box(-half, half, 0, 0.08, -0.04, 0.04, FRAME),
    box(-half, half, head - 0.06, head, -0.04, 0.04, FRAME),
    box(-half + 0.3, half - 0.3, 1.0, 1.05, -0.03, 0.03, DESK_TOP),
  ];
  const g = mergeGeometries(parts, false)!;
  for (const q of parts) q.dispose();
  return g;
}

/** Where a leaf's middle is, along its wall from the doorway's middle, for leaf `side` (-1 or 1) open by `open` (0..1). */
export const leafOffset = (side: number, open: number): number => side * (TERMINAL.door / 4 + DOOR_TRAVEL * Math.min(1, Math.max(0, open)));

export class AirportTerminalView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly reach: number;
  private readonly leaves: THREE.InstancedMesh;
  /** How open each doorway is (0..1). */
  readonly open = SLIDING_DOORS.map(() => 0);
  private readonly matrix = new THREE.Matrix4();
  private readonly turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  private readonly flat = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly one = new THREE.Vector3(1, 1, 1);

  /** Hidden past `drawDistance` from the hall. */
  constructor(shadows: boolean, drawDistance: number, surfaces?: AirportSurfaces) {
    this.reach = drawDistance;
    this.group.name = 'airport-terminal';
    const parts = terminalParts();
    const flat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.05 });
    this.materials.push(flat);
    if (surfaces) {
      // The walls in rendered plaster, real glass in the openings, a honed tile floor (airport-surfaces.ts).
      const sorted = sortParts(parts, [['plaster', [WALL, TRIM, CEILING], true], ['glass', [GLASS], false], ['tile', [FLOOR], true]]);
      for (const m of surfaceMeshes(sorted, { plaster: surfaces.plaster, glass: surfaces.glass, tile: surfaces.tile }, flat, 'terminal', shadows)) this.group.add(m);
    } else {
      const hall = new THREE.Mesh(mergeGeometries(parts, false)!, flat);
      for (const p of parts) p.dispose();
      hall.name = 'terminal-hall';
      hall.castShadow = shadows;
      hall.receiveShadow = true;
      this.group.add(hall);
    }
    const hallMaterial = flat;

    // The sliding glass doors: two leaves a doorway, instances of one leaf.
    this.leaves = new THREE.InstancedMesh(leafGeometry(), hallMaterial, SLIDING_DOORS.length * 2);
    this.leaves.name = 'terminal-doors';
    this.leaves.frustumCulled = false;
    this.group.add(this.leaves);
    this.placeLeaves();

    const sheet = signSheet();
    const face = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
    if (sheet) {
      face.map = sheet;
      this.textures.push(sheet);
    } else face.color.set(0x16384a);
    const signs = new THREE.Mesh(terminalSigns(), face);
    signs.name = 'terminal-signs';
    this.group.add(signs);
    this.materials.push(face);

    // The lit boards inside, glowing from their own sheet (their casings are in the hall's mesh).
    const glow = new THREE.MeshStandardNodeMaterial({ color: 0x000000, roughness: 0.3, metalness: 0 });
    const boards = boardSheet();
    if (boards) {
      glow.emissiveMap = boards;
      glow.emissive.set(0xffffff);
      this.textures.push(boards);
    } else glow.emissive.set(BOARD);
    const screens = new THREE.Mesh(terminalBoards(), glow);
    screens.name = 'terminal-boards';
    this.group.add(screens);
    this.materials.push(glow);
  }

  /**
   * Shows the hall within reach of the camera, and slides each doorway's leaves open while anyone in `people` (feet
   * positions) stands within DOOR_SENSE of it, shut again once they've gone.
   */
  update(camera: THREE.Vector3, people: Iterable<{ x: number; y: number; z: number } | undefined> = [], dt = 1 / 60): void {
    const dx = Math.max(TERMINAL.west - camera.x, 0, camera.x - TERMINAL.east);
    const dz = Math.max(TERMINAL.north - camera.z, 0, camera.z - TERMINAL.south);
    this.group.visible = Math.hypot(dx, dz) < this.reach;
    if (!this.group.visible) return;
    const want = SLIDING_DOORS.map(() => 0);
    for (const p of people) {
      if (!p || p.y > 3) continue;
      SLIDING_DOORS.forEach((d, i) => {
        if (Math.hypot(p.x - d.x, p.z - d.z) < DOOR_SENSE) want[i] = 1;
      });
    }
    let moved = false;
    this.open.forEach((o, i) => {
      const next = o + Math.sign(want[i]! - o) * Math.min(Math.abs(want[i]! - o), DOOR_SPEED * dt);
      if (next !== o) moved = true;
      this.open[i] = next;
    });
    if (moved) this.placeLeaves();
  }

  private placeLeaves(): void {
    SLIDING_DOORS.forEach((d, i) => {
      for (const [k, side] of [[0, -1], [1, 1]] as const) {
        const off = leafOffset(side, this.open[i]!);
        this.at.set(d.along === 'x' ? d.x + off : d.x, 0, d.along === 'z' ? d.z + off : d.z);
        this.matrix.compose(this.at, d.along === 'z' ? this.turn : this.flat, this.one);
        this.leaves.setMatrixAt(i * 2 + k, this.matrix);
      }
    });
    this.leaves.instanceMatrix.needsUpdate = true;
  }

  dispose(): void {
    this.leaves.dispose();
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
