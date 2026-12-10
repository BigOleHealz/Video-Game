import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { AIRPORT_HANGARS, AIRLINE_HANGAR, AIRLINE_HANGAR_ROW, airlineHangarBoxes, HANGAR_EAVES_OUT, type AirlineHangar } from '@game/shared';
import { paint } from './rental-shack-view';
import { metreUvs } from './block-view';
import type { AirportSurfaces } from './airport-surfaces';

/**
 * The airline hangars on the airport's apron (shared world/airport-hangars.ts has the plan and colliders): four steel
 * sheds with shallow gable roofs, each in its airline's colours with a painted board over the open door carrying the
 * airline's mark and name. The airlines and their marks are the game's own, drawn here in code.
 *
 * Two draws for the whole row (the sheds merged into one mesh with vertex colours, the four boards into one mesh on
 * one sheet), hidden past the draw distance so they cost nothing from across the bay.
 */

/**
 * Each airline's livery: the board's ground, its lettering and the stripe round the shed. Shiett Airlines' accent (the
 * disc round its mark and the line under its name) is yellow; the rest of its hangar keeps its brown and gold.
 */
export const LIVERIES: readonly { ground: string; ink: string; accent: string; stripe: number }[] = [
  { ground: '#4a2f1b', ink: '#f3e7c9', accent: '#f5c518', stripe: 0xb9831c },
  { ground: '#0f3a4a', ink: '#f2f5f4', accent: '#f0772b', stripe: 0xd9652a },
  { ground: '#3c2358', ink: '#f4f1f8', accent: '#c9b6ee', stripe: 0x6b4a9c },
  { ground: '#26352b', ink: '#eef0e6', accent: '#b9c44a', stripe: 0x75803a },
];

const STEEL = 0xc3c7c8;
const STEEL_DARK = 0x8d9396;
const ROOF = 0x9aa2a6;
const PLINTH = 0x6c7072;
const FRAME = 0x2a2e31;

/** The sign board over each door: metres wide and tall, its centre's height, and how far it stands off the wall. */
export const HANGAR_SIGN = { width: 32, height: 4, y: AIRLINE_HANGAR.doorHead + 2.4, proud: 0.12 } as const;
/** The sign sheet: one row per airline, top to bottom in AIRPORT_HANGARS order. */
const SHEET = { width: 1024, row: 128 } as const;

const solid = (w: number, h: number, d: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry =>
  paint(new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed(), color);

/** A gable: a triangle `width` wide and `rise` high, `depth` thick, its base centred at (x, y) and its faces at z..z+depth. */
function gable(width: number, rise: number, depth: number, x: number, y: number, z: number, color: number): THREE.BufferGeometry {
  const shape = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(0, rise)]);
  const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false }).translate(x, y, z);
  return paint(g.index ? g.toNonIndexed() : g, color);
}

/** One hangar's drawn parts (non-indexed, vertex-coloured, with uvs), to merge with the others. */
export function hangarParts(h: AirlineHangar, livery: number): THREE.BufferGeometry[] {
  const { width, north: n, south: s, wall: t, eave, ridge, door, doorHead, roof } = AIRLINE_HANGAR;
  const out: THREE.BufferGeometry[] = [];
  const stripe = LIVERIES[livery % LIVERIES.length]!.stripe;
  const [w, e] = [h.x - width / 2, h.x + width / 2];
  const cz = (n + s) / 2;
  // Walls and the ceiling slab: the colliders themselves, in sheet steel.
  for (const b of airlineHangarBoxes(h)) out.push(solid(b.hx * 2, b.hy * 2, b.hz * 2, b.x, b.y, b.z, STEEL));
  // A concrete plinth and the airline's stripe round the three closed sides, standing just proud of the sheeting.
  const p = 0.06;
  for (const [y, hgt, col] of [[0.5, 1, PLINTH], [7.4, 0.9, stripe]] as const) {
    out.push(solid(width + p * 2, hgt, p, h.x, y, n - p / 2, col));
    out.push(solid(p, hgt, s - n, w - p / 2, y, cz, col), solid(p, hgt, s - n, e + p / 2, y, cz, col));
  }
  // Ribs down the side and back walls, every 8 m, as the frames show through sheeting.
  for (let z = n + 5; z < s - 1; z += 8) for (const x of [w - 0.1, e + 0.1]) out.push(solid(0.2, eave, 0.3, x, eave / 2, z, STEEL_DARK));
  for (let x = w + 8; x < e - 1; x += 8) out.push(solid(0.3, eave, 0.2, x, eave / 2, n - 0.1, STEEL_DARK));
  // The roof: two pitches from the eaves up to a ridge along the hangar's depth, oversailing the walls, and a gable
  // each end closing them.
  const rise = ridge - eave - roof;
  const half = width / 2 + HANGAR_EAVES_OUT;
  const slope = Math.atan2(rise, half);
  const len = Math.hypot(half, rise);
  for (const side of [-1, 1]) {
    const pitch = new THREE.BoxGeometry(len, 0.25, s - n + 1.6).rotateZ(-side * slope).translate(h.x + (side * half) / 2, eave + roof + rise / 2 + 0.1, cz);
    out.push(paint(pitch.toNonIndexed(), ROOF));
  }
  out.push(gable(width, rise, t, h.x, eave + roof, s - t, STEEL), gable(width, rise, t, h.x, eave + roof, n, STEEL));
  out.push(solid(1.2, 0.5, s - n + 1.6, h.x, ridge + 0.15, cz, STEEL_DARK));
  // The door: a dark steel frame and head track, and the leaves slid open across the piers either side.
  const [dw, de] = [h.x - door / 2, h.x + door / 2];
  out.push(solid(door + 1.2, 0.5, 0.3, h.x, doorHead + 0.25, s + 0.15, FRAME));
  for (const x of [dw - 0.3, de + 0.3]) out.push(solid(0.6, doorHead, 0.3, x, doorHead / 2, s + 0.15, FRAME));
  for (const [x0, x1] of [[w + t, dw - 0.6], [de + 0.6, e - t]] as const) {
    out.push(solid(x1 - x0, doorHead - 0.2, 0.1, (x0 + x1) / 2, (doorHead - 0.2) / 2, s + 0.05, STEEL_DARK));
    for (let x = x0 + 1; x < x1; x += 2) out.push(solid(0.12, doorHead - 0.2, 0.08, x, (doorHead - 0.2) / 2, s + 0.14, STEEL));
    out.push(solid(x1 - x0, 0.9, 0.05, (x0 + x1) / 2, 7.4, s + 0.125, stripe));
  }
  // The sign board's frame behind its face.
  out.push(solid(HANGAR_SIGN.width + 0.5, HANGAR_SIGN.height + 0.5, HANGAR_SIGN.proud - 0.02, h.x, HANGAR_SIGN.y, s + (HANGAR_SIGN.proud - 0.02) / 2, FRAME));
  return out;
}

/** The four sign faces as one geometry: each a plane facing south over its door, its uvs on its row of the sheet. */
export function hangarSigns(): THREE.BufferGeometry {
  const rows = AIRPORT_HANGARS.length;
  const faces = AIRPORT_HANGARS.map((h, i) => {
    const g = new THREE.PlaneGeometry(HANGAR_SIGN.width, HANGAR_SIGN.height).translate(h.x, HANGAR_SIGN.y, AIRLINE_HANGAR.south + HANGAR_SIGN.proud);
    const uv = g.getAttribute('uv');
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (i + 1 - uv.getY(k)) / rows);
    return g;
  });
  const merged = mergeGeometries(faces, false)!;
  for (const f of faces) f.dispose();
  return merged;
}

type Ctx = CanvasRenderingContext2D;

/**
 * The airlines' marks, each drawn in a 100 px square centred at the origin. All four are the game's own designs:
 * a paper dart in a dive, an arrow leaving a doorway, a disc split in two halves that no longer meet, and a star
 * turned on its head between two wings.
 */
const MARKS: readonly ((g: Ctx, ink: string, accent: string) => void)[] = [
  (g, ink, accent) => {
    g.fillStyle = accent;
    g.beginPath();
    g.arc(0, 0, 48, 0, Math.PI * 2);
    g.fill();
    g.save();
    g.rotate(0.6);
    g.fillStyle = ink;
    g.beginPath();
    g.moveTo(40, 0);
    g.lineTo(-30, -24);
    g.lineTo(-16, 0);
    g.lineTo(-30, 24);
    g.closePath();
    g.fill();
    g.restore();
    g.strokeStyle = ink;
    g.lineWidth = 4;
    g.beginPath();
    for (let i = 0; i <= 12; i++) g.lineTo(-38 + i * 2.2, -34 + i * 1.6 + Math.sin(i * 1.3) * 4);
    g.stroke();
  },
  (g, ink, accent) => {
    g.strokeStyle = ink;
    g.lineWidth = 9;
    g.beginPath();
    g.moveTo(4, -40);
    g.lineTo(-40, -40);
    g.lineTo(-40, 40);
    g.lineTo(4, 40);
    g.stroke();
    g.fillStyle = accent;
    g.beginPath();
    g.moveTo(48, 0);
    g.lineTo(14, -30);
    g.lineTo(14, -11);
    g.lineTo(-22, -11);
    g.lineTo(-22, 11);
    g.lineTo(14, 11);
    g.lineTo(14, 30);
    g.closePath();
    g.fill();
  },
  (g, ink, accent) => {
    g.fillStyle = ink;
    g.beginPath();
    g.arc(-5, -9, 40, Math.PI / 2, Math.PI * 1.5);
    g.closePath();
    g.fill();
    g.fillStyle = accent;
    g.beginPath();
    g.arc(5, 9, 40, -Math.PI / 2, Math.PI / 2);
    g.closePath();
    g.fill();
  },
  (g, ink, accent) => {
    g.fillStyle = accent;
    for (const side of [-1, 1]) {
      g.beginPath();
      g.moveTo(side * 12, 6);
      g.lineTo(side * 48, -22);
      g.lineTo(side * 48, -6);
      g.lineTo(side * 12, 26);
      g.closePath();
      g.fill();
    }
    g.fillStyle = ink;
    g.beginPath();
    // A five-pointed star, point down.
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 9 : 22;
      const a = Math.PI / 2 + (i * Math.PI) / 5;
      g.lineTo(Math.cos(a) * r, -8 + Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
  },
];

/** The sign sheet: each row a painted board in the airline's livery, its mark at the left and its name beside it. */
function signSheet(): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = SHEET.width;
  c.height = SHEET.row * AIRPORT_HANGARS.length;
  const g = typeof c.getContext === 'function' ? c.getContext('2d') : null;
  if (!g) return null;
  AIRPORT_HANGARS.forEach((h, i) => {
    const l = LIVERIES[i % LIVERIES.length]!;
    const y = i * SHEET.row;
    g.fillStyle = l.ground;
    g.fillRect(0, y, SHEET.width, SHEET.row);
    g.fillStyle = l.accent;
    g.fillRect(0, y + SHEET.row - 10, SHEET.width, 4);
    g.save();
    g.translate(78, y + SHEET.row / 2 - 3);
    MARKS[i % MARKS.length]!(g, l.ink, l.accent);
    g.restore();
    g.fillStyle = l.ink;
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const family = '"Arial Black", Impact, Arial, sans-serif';
    const room = SHEET.width - 170;
    let size = 78;
    g.font = `900 ${size}px ${family}`;
    const text = h.airline.toUpperCase();
    const wide = g.measureText(text).width;
    if (wide > room) size = Math.floor((size * room) / wide);
    g.font = `900 ${size}px ${family}`;
    g.fillText(text, 150 + room / 2, y + SHEET.row / 2 - 4);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class AirportHangarsView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly reach: number;

  /** Hidden past `drawDistance` (measured to the row's nearest edge). */
  constructor(shadows: boolean, drawDistance: number, surfaces?: AirportSurfaces) {
    this.reach = drawDistance;
    this.group.name = 'airport-hangars';
    // With surfaces, the sheeting is corrugated steel (its ribs tiled in world metres), in each airline's colours.
    const parts = AIRPORT_HANGARS.flatMap((h, i) => hangarParts(h, i)).map((p) => (surfaces ? metreUvs(p) : p));
    const sheds = new THREE.Mesh(mergeGeometries(parts, false)!, surfaces ? surfaces.cladding : new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.62, metalness: 0.25 }));
    for (const p of parts) p.dispose();
    sheds.name = 'hangar-sheds';
    sheds.castShadow = shadows;
    sheds.receiveShadow = true;
    this.group.add(sheds);
    if (!surfaces) this.materials.push(sheds.material as THREE.Material);

    const sheet = signSheet();
    const face = new THREE.MeshStandardNodeMaterial({ roughness: 0.6, metalness: 0 });
    if (sheet) {
      face.map = sheet;
      this.textures.push(sheet);
    } else face.color.set(0x333333);
    const signs = new THREE.Mesh(hangarSigns(), face);
    signs.name = 'hangar-signs';
    signs.receiveShadow = true;
    this.group.add(signs);
    this.materials.push(face);
  }

  update(camera: THREE.Vector3): void {
    const dx = Math.max(AIRLINE_HANGAR_ROW.west - camera.x, 0, camera.x - AIRLINE_HANGAR_ROW.east);
    const dz = Math.max(AIRLINE_HANGAR_ROW.north - camera.z, 0, camera.z - AIRLINE_HANGAR_ROW.south);
    this.group.visible = Math.hypot(dx, dz) < this.reach;
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
