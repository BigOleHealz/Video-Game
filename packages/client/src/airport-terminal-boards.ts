import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { TERMINAL, TERMINAL_DESKS, TERMINAL_GATE_X, TERMINAL_SEATS } from '@game/shared';

/**
 * The terminal's lit boards inside the hall: the check-in board behind the desks (the flights, their desks and the
 * time each closes), a departures screen on the north wall facing the seats (each flight's time, destination, gate and
 * status), and a GATES sign over the airside doors. One canvas sheet drawn in code, glowing, in one mesh. The
 * destinations are real towns the bay flies to; the flight numbers are the airport's own.
 */
export interface Flight {
  time: string;
  flight: string;
  to: string;
  gate: 1 | 2;
  status: string;
}

export const DEPARTURES: readonly Flight[] = [
  { time: '13:40', flight: 'BB 214', to: 'NASSAU', gate: 1, status: 'DEPARTED' },
  { time: '14:05', flight: 'BB 330', to: 'SAN JUAN', gate: 2, status: 'BOARDING' },
  { time: '14:25', flight: 'BB 118', to: 'CANCÚN', gate: 1, status: 'BOARDING' },
  { time: '14:50', flight: 'BB 402', to: 'KEY WEST', gate: 2, status: 'ON TIME' },
  { time: '15:15', flight: 'BB 276', to: 'KINGSTON', gate: 1, status: 'DELAYED' },
  { time: '15:40', flight: 'BB 520', to: 'ATLANTA', gate: 2, status: 'ON TIME' },
  { time: '16:10', flight: 'BB 064', to: 'BOGOTÁ', gate: 1, status: 'ON TIME' },
  { time: '16:45', flight: 'BB 338', to: 'NEW YORK', gate: 2, status: 'ON TIME' },
];

/** The sheet's size, and each board's part of it in pixels (x0, y0, x1, y1; y down). */
const SHEET = { width: 1024, height: 1024 } as const;

/** Where each board hangs, which way it faces, its size (m) and its part of the sheet. */
export const TERMINAL_BOARDS = [
  // On the west wall behind the desks, facing them (+x).
  { id: 'check-in', face: 'east', x: TERMINAL.west + TERMINAL.wall + 0.1, y: 4.3, z: (TERMINAL_DESKS.z0 + TERMINAL_DESKS.z1) / 2, width: 11.6, height: 2.1, px: [0, 576, 1024, 764] },
  // On the north wall, facing the seats (+z).
  { id: 'departures', face: 'south', x: (TERMINAL_SEATS.x0 + TERMINAL_SEATS.x1) / 2, y: 4.8, z: TERMINAL.north + TERMINAL.wall + 0.12, width: 5.2, height: 2.9, px: [0, 0, 1024, 572] },
  // Over the airside doors, inside, facing into the hall (-z).
  { id: 'gates', face: 'north', x: TERMINAL_GATE_X, y: TERMINAL.doorHead + 0.75, z: TERMINAL.south - TERMINAL.wall - 0.12, width: 4.4, height: 0.8, px: [0, 768, 1024, 954] },
] as const;

/** Each board's plane (and, with `depth`, a box that far behind it), turned to face its way and placed. */
function place(b: (typeof TERMINAL_BOARDS)[number], g: THREE.BufferGeometry): THREE.BufferGeometry {
  if (b.face === 'east') g.rotateY(Math.PI / 2);
  else if (b.face === 'north') g.rotateY(Math.PI);
  return g.translate(b.x, b.y, b.z);
}

/** The boards' faces as one geometry, each on its part of the sheet. */
export function terminalBoards(): THREE.BufferGeometry {
  const faces = TERMINAL_BOARDS.map((b) => {
    const g = place(b, new THREE.PlaneGeometry(b.width, b.height));
    const uv = g.getAttribute('uv');
    const [x0, y0, x1, y1] = b.px;
    const [u0, u1, v0, v1] = [x0 / SHEET.width, x1 / SHEET.width, 1 - y1 / SHEET.height, 1 - y0 / SHEET.height];
    for (let k = 0; k < uv.count; k++) uv.setXY(k, u0 + uv.getX(k) * (u1 - u0), v0 + uv.getY(k) * (v1 - v0));
    return g;
  });
  const merged = mergeGeometries(faces, false)!;
  for (const f of faces) f.dispose();
  return merged;
}

/** The boards' casings (indexed boxes, a little larger than each face and just behind it), for the hall's mesh. */
export function boardCasings(): THREE.BufferGeometry[] {
  return TERMINAL_BOARDS.map((b) => place(b, new THREE.BoxGeometry(b.width + 0.2, b.height + 0.2, 0.1).translate(0, 0, -0.06)));
}

const AMBER = '#f2b632';
const WHITE = '#eef0f0';
const STATUS: Record<string, string> = { BOARDING: '#5fd35f', DELAYED: '#ff6b4a', DEPARTED: '#8a9399' };

/** The sheet: the departures screen on top, the check-in board under it, the GATES sign at the bottom. */
export function boardSheet(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SHEET.width;
  c.height = SHEET.height;
  const g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
  if (!g) return null;
  const font = (size: number, weight = 700) => (g.font = `${weight} ${size}px "Arial Narrow", Arial, sans-serif`);
  const text = (s: string, x: number, y: number, color: string, align: CanvasTextAlign = 'left') => {
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(s, x, y);
  };
  g.textBaseline = 'middle';
  g.fillStyle = '#05080b';
  g.fillRect(0, 0, SHEET.width, SHEET.height);

  // Departures: a header bar, column heads, then a row per flight with alternate rows shaded.
  g.fillStyle = '#16384a';
  g.fillRect(0, 0, 1024, 76);
  font(48, 900);
  text('DEPARTURES', 28, 40, WHITE);
  text('SALIDAS', 996, 40, '#9fc2d4', 'right');
  const cols = { time: 28, flight: 170, to: 360, gate: 720, status: 820 };
  font(26);
  for (const [k, x] of Object.entries(cols)) text(k === 'to' ? 'DESTINATION' : k.toUpperCase(), x, 100, '#9fc2d4');
  const rowH = (572 - 124) / DEPARTURES.length;
  DEPARTURES.forEach((f, i) => {
    const y = 124 + i * rowH;
    if (i % 2) {
      g.fillStyle = '#0c1318';
      g.fillRect(0, y, 1024, rowH);
    }
    font(38);
    const mid = y + rowH / 2;
    text(f.time, cols.time, mid, AMBER);
    text(f.flight, cols.flight, mid, AMBER);
    text(f.to, cols.to, mid, WHITE);
    text(String(f.gate), cols.gate + 30, mid, AMBER, 'center');
    text(f.status, cols.status, mid, STATUS[f.status] ?? AMBER);
  });

  // Check-in: the header, then the next four flights' desks, each with the time its desk closes.
  g.fillStyle = '#16384a';
  g.fillRect(0, 576, 1024, 52);
  font(36, 900);
  text('CHECK-IN', 28, 603, WHITE);
  text('DESKS 1 – 4', 996, 603, '#9fc2d4', 'right');
  const open = DEPARTURES.filter((f) => f.status !== 'DEPARTED').slice(0, 4);
  font(28);
  open.forEach((f, i) => {
    const x = 28 + i * 250;
    text(`${i + 1}  ${f.flight}`, x, 660, AMBER);
    text(f.to, x, 700, WHITE);
    text(`CLOSES ${closes(f.time)}`, x, 740, '#9fc2d4');
  });

  // Gates: an arrow down to the doors.
  g.fillStyle = '#10161a';
  g.fillRect(0, 768, 1024, 186);
  font(110, 900);
  text('GATES 1 – 2', 512, 864, '#f2c230', 'center');
  g.fillStyle = '#f2c230';
  for (const x of [90, 934]) {
    g.beginPath();
    g.moveTo(x - 42, 830);
    g.lineTo(x + 42, 830);
    g.lineTo(x, 905);
    g.closePath();
    g.fill();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** A desk closes 40 minutes before its flight leaves. */
export function closes(time: string): string {
  const [h, m] = time.split(':').map(Number) as [number, number];
  const t = h * 60 + m - 40;
  return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
}
