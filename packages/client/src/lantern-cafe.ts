import * as THREE from 'three/webgpu';
import { attribute, texture, uniform, uv, vertexColor } from 'three/tsl';
import type { AssetLibrary } from './assets';
import { FoliageView } from './foliage';
import { disposeInstances, instanceModel, type Placement } from './interior-kit';
import {
  CAFE,
  CAFE_BACK_COUNTER,
  CAFE_BANQUETTE,
  CAFE_BAYS,
  CAFE_CEILING,
  CAFE_COUNTER,
  CAFE_DOOR,
  CAFE_EAST,
  CAFE_END_OPENINGS,
  CAFE_FRONT_OPENINGS,
  CAFE_GELATO_CASE,
  CAFE_GLASS_TOP,
  CAFE_NORTH,
  CAFE_PASTRY_CASE,
  CAFE_PLANTERS,
  CAFE_ROOF_TOP,
  CAFE_SILL,
  CAFE_SOUTH,
  CAFE_STOOLS,
  CAFE_TABLES,
  CAFE_TERRACE_TABLES,
  CAFE_WALL,
  CAFE_WEST,
  CAFE_WINDOW_BAR,
  CAFE_END_WINDOWS,
  CAFE_END_WINDOW,
  cafeGlass,
  cafeOwner,
  dressPieces,
  wallSpans,
  type Box,
  type CafeTable,
  type Chunk,
  type Destruction,
} from '@game/shared';
import { drawnShare, hideFallenInstances, KeyedIndex, mergeKeyed, type KeyedRuns } from './keyed-mesh';

/**
 * Caffè Lanterna's look (shared/world/lantern-cafe.ts has the plan and the collision): a Miami Deco espresso and gelato
 * café in cream stucco with teal tile and brass trim. The south front has a stepped parapet with a brass-on-teal sign
 * band and a lantern medallion, fluted piers, a coral and cream striped awning over glass bays and the open doorway,
 * lantern sconces, a terrace with bistro tables under parasols and cast-stone planter troughs. Inside: terrazzo floor, teal
 * tile wainscot, a long counter with a gelato case and a pastry case, a mirrored back bar with the espresso machine and
 * menu boards, a coral banquette with bistro tables, a window bar with stools, pendant lamps.
 *
 * The building is procedural (canvas textures, no downloads) and six draws: the solid parts (one merged mesh, vertex
 * colours, with the lamps glowing per vertex), the glass, the striped cloth, the signs (one canvas atlas), the floor and
 * the terrace paving. It is destructible (shared cafeChunks): every piece of the solid parts, glass, cloth and signs goes
 * with the chunk it is on (cafeOwner, long boxes cut where the chunks meet), and a fallen chunk's triangles are left out
 * of the index (keyed-mesh.ts), no geometry rebuilt. The planting (cafePlanting) is built when the camera comes near: leaf-card boxwood hedges with rose
 * blossoms (FoliageView), and Lantern Park's hibiscus, ixora and monstera models, one instanced draw per kind.
 */

const CREAM = 0xf0c690;
const BLUSH = 0xf0c2aa;
const TEAL = 0x1a8277;
const CORAL = 0xe2604f;
const BRASS = 0xc99b45;
const BRONZE = 0x4a3a2b;
const MARBLE = 0xf3f1ea;
const OAK = 0x9a6a3c;
const DARK = 0x22302f;
const STEEL = 0xcfd5d6;
/** The planters' cast stone (saturated, or the daytime grade washes it to white), its panels, plinth and coping. */
const STONE = 0xd9b98a;
const STONE_PANEL = 0xcca97a;
const STONE_DARK = 0xa88a62;
const STONE_LIP = 0xe6c99a;
const SOIL = 0x3a2a1c;
const BOUGAINVILLEA = 0xd8246f;
/** The two potted plants inside: by the west window and in the back corner. */
const INDOOR_POTS = [{ x: 14.2, z: -409.2, r: 0.45 }, { x: 36.0, z: -416.9, r: 0.4 }] as const;
const WARM = 0xffd79a;

/** Where in the canvas atlas each sign is: x, y, width, height (px). */
const ATLAS_W = 2048;
const ATLAS_H = 1024;
type Region = 'fascia' | 'medal' | 'menu' | 'open' | 'gelato';
const REGION: Record<Region, [number, number, number, number]> = {
  fascia: [0, 0, 2048, 160],
  medal: [0, 176, 512, 512],
  menu: [528, 176, 640, 512],
  open: [1184, 176, 448, 224],
  gelato: [1184, 416, 448, 224],
};

const FONT = (px: number, weight = 700, family = '"Futura", "Century Gothic", "Avenir Next", "Josefin Sans", "Trebuchet MS", sans-serif') => `${weight} ${px}px ${family}`;
const SCRIPT = (px: number) => `italic 700 ${px}px "Snell Roundhand", "Brush Script MT", "Segoe Script", "Apple Chancery", cursive`;

function neon(g: CanvasRenderingContext2D, text: string, cx: number, cy: number, px: number, maxW: number, color: string, font: (px: number) => string): void {
  g.save();
  g.font = font(px);
  const fit = g.measureText(text).width;
  if (fit > maxW) {
    px = Math.floor((px * maxW) / fit);
    g.font = font(px);
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  g.shadowColor = color;
  g.shadowBlur = px * 0.18;
  g.strokeStyle = color;
  g.lineWidth = Math.max(3, px * 0.1);
  g.strokeText(text, cx, cy);
  g.shadowBlur = 0;
  g.strokeStyle = 'rgba(255,244,236,0.95)';
  g.lineWidth = Math.max(1.5, px * 0.032);
  g.strokeText(text, cx, cy);
  g.restore();
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** A hanging lantern: cap and ring, a glowing glass body with a flame, a base. Centred on (cx, cy), `s` tall. */
function lantern(g: CanvasRenderingContext2D, cx: number, cy: number, s: number): void {
  g.save();
  g.translate(cx, cy);
  g.strokeStyle = '#e2b866';
  g.fillStyle = '#e2b866';
  g.lineWidth = s * 0.04;
  g.beginPath();
  g.arc(0, -s * 0.5, s * 0.07, 0, Math.PI * 2);
  g.stroke();
  // Cap.
  g.beginPath();
  g.moveTo(-s * 0.2, -s * 0.38);
  g.lineTo(0, -s * 0.46);
  g.lineTo(s * 0.2, -s * 0.38);
  g.lineTo(s * 0.17, -s * 0.33);
  g.lineTo(-s * 0.17, -s * 0.33);
  g.closePath();
  g.fill();
  // Glass body, warm.
  const grad = g.createLinearGradient(0, -s * 0.33, 0, s * 0.3);
  grad.addColorStop(0, '#ffe08a');
  grad.addColorStop(1, '#ff9a2e');
  g.fillStyle = grad;
  g.beginPath();
  g.moveTo(-s * 0.17, -s * 0.33);
  g.lineTo(s * 0.17, -s * 0.33);
  g.lineTo(s * 0.21, s * 0.26);
  g.lineTo(-s * 0.21, s * 0.26);
  g.closePath();
  g.fill();
  // Frame bars.
  g.strokeStyle = '#c99b45';
  g.lineWidth = s * 0.035;
  for (const x of [-0.17, 0, 0.17]) {
    g.beginPath();
    g.moveTo(s * x * 0.82, -s * 0.33);
    g.lineTo(s * x * 1.2, s * 0.26);
    g.stroke();
  }
  // Base.
  g.fillStyle = '#e2b866';
  g.fillRect(-s * 0.25, s * 0.26, s * 0.5, s * 0.06);
  g.beginPath();
  g.moveTo(-s * 0.22, s * 0.32);
  g.lineTo(s * 0.22, s * 0.32);
  g.lineTo(s * 0.1, s * 0.42);
  g.lineTo(-s * 0.1, s * 0.42);
  g.closePath();
  g.fill();
  g.restore();
}

/** The sign atlas: the fascia band, the lantern medallion, the chalk menu board and the two neon window signs. */
function atlasTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = ATLAS_W;
  canvas.height = ATLAS_H;
  const g = canvas.getContext('2d')!;

  // Fascia: deep teal with a brass double rule, the name in cream with the two specialities either side.
  {
    const [x, y, w, h] = REGION.fascia;
    const grad = g.createLinearGradient(0, y, 0, y + h);
    grad.addColorStop(0, '#16766c');
    grad.addColorStop(1, '#0d4f4a');
    g.fillStyle = grad;
    g.fillRect(x, y, w, h);
    g.strokeStyle = '#d9ae5b';
    g.lineWidth = 5;
    g.strokeRect(x + 14, y + 14, w - 28, h - 28);
    g.lineWidth = 2;
    g.strokeRect(x + 26, y + 26, w - 52, h - 52);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = 'rgba(0,0,0,0.45)';
    g.shadowBlur = 6;
    g.shadowOffsetY = 3;
    g.fillStyle = '#fbf1d6';
    g.font = FONT(108);
    g.letterSpacing = '10px';
    g.fillText('CAFFÈ LANTERNA', x + w / 2, y + h / 2 + 4);
    g.letterSpacing = '6px';
    g.font = FONT(40, 600);
    g.fillStyle = '#e8c070';
    g.fillText('ESPRESSO', x + 250, y + h / 2 + 2);
    g.fillText('GELATO', x + w - 250, y + h / 2 + 2);
    g.letterSpacing = '0px';
    g.font = FONT(36, 600);
    for (const dx of [440, w - 440]) g.fillText('✦', x + dx, y + h / 2 + 2);
    g.shadowColor = 'transparent';
  }

  // Medallion: teal disc, brass and coral rings, the lantern, the name beneath.
  {
    const [x, y, w, h] = REGION.medal;
    const cx = x + w / 2;
    const cy = y + h / 2;
    g.fillStyle = '#e2604f';
    g.beginPath();
    g.arc(cx, cy, 250, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#d9ae5b';
    g.beginPath();
    g.arc(cx, cy, 226, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#10635c';
    g.beginPath();
    g.arc(cx, cy, 212, 0, Math.PI * 2);
    g.fill();
    g.strokeStyle = '#d9ae5b';
    g.lineWidth = 3;
    g.beginPath();
    g.arc(cx, cy, 190, 0, Math.PI * 2);
    g.stroke();
    lantern(g, cx, cy - 36, 330);
    g.fillStyle = '#fbf1d6';
    g.font = FONT(58);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.letterSpacing = '8px';
    g.fillText('CAFFÈ', cx, cy + 138);
    g.letterSpacing = '0px';
  }

  // The chalk menu board: slate in a brass frame, chalk lines with dotted leaders.
  {
    const [x, y, w, h] = REGION.menu;
    g.fillStyle = '#c99b45';
    roundRect(g, x, y, w, h, 24);
    g.fill();
    g.fillStyle = '#212d2c';
    roundRect(g, x + 14, y + 14, w - 28, h - 28, 14);
    g.fill();
    g.textBaseline = 'middle';
    g.fillStyle = '#f6efe0';
    g.textAlign = 'center';
    g.font = SCRIPT(70);
    g.fillText('Oggi', x + w / 2, y + 66);
    const rows: [string, string][] = [
      ['Espresso', '3'],
      ['Cappuccino', '4.5'],
      ['Cortado', '4'],
      ['Affogato', '8'],
      ['Gelato, two scoops', '8'],
      ['Pistachio · Stracciatella', ''],
      ['Cornetto alla crema', '5'],
      ['Pasticciotto', '4'],
    ];
    g.font = FONT(38, 600, '"Futura", "Trebuchet MS", sans-serif');
    rows.forEach(([name, price], i) => {
      const yy = y + 130 + i * 44;
      g.textAlign = 'left';
      g.fillStyle = i === 5 ? '#e8c070' : '#f6efe0';
      g.fillText(name, x + 44, yy);
      if (price) {
        g.textAlign = 'right';
        g.fillStyle = '#f6efe0';
        g.fillText(`$${price}`, x + w - 44, yy);
      }
    });
    g.strokeStyle = 'rgba(246,239,224,0.35)';
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(x + 44, y + 106);
    g.lineTo(x + w - 44, y + 106);
    g.stroke();
  }

  // OPEN: a coral neon script in an aqua tube frame.
  {
    const [x, y, w, h] = REGION.open;
    g.save();
    g.strokeStyle = '#46e0d4';
    g.shadowColor = '#46e0d4';
    g.shadowBlur = 14;
    g.lineWidth = 10;
    roundRect(g, x + 18, y + 18, w - 36, h - 36, 40);
    g.stroke();
    g.restore();
    neon(g, 'OPEN', x + w / 2, y + h / 2 + 2, 120, w - 90, '#ff5a6e', (px) => FONT(px, 800));
  }

  // gelato: aqua script with a pink cone.
  {
    const [x, y, w, h] = REGION.gelato;
    neon(g, 'gelato', x + w / 2 + 28, y + h / 2 - 4, 150, w - 150, '#46e0d4', SCRIPT);
    g.save();
    g.translate(x + 62, y + h / 2);
    g.strokeStyle = '#ffb347';
    g.shadowColor = '#ffb347';
    g.shadowBlur = 10;
    g.lineWidth = 7;
    g.beginPath();
    g.moveTo(-26, -4);
    g.lineTo(0, 62);
    g.lineTo(26, -4);
    g.closePath();
    g.stroke();
    g.strokeStyle = '#ff7ab8';
    g.shadowColor = '#ff7ab8';
    g.beginPath();
    g.arc(0, -22, 30, 0, Math.PI * 2);
    g.stroke();
    g.restore();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/** The awning cloth: coral and cream stripes, 0.6 m each. */
function stripeTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 16;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e2604f';
  g.fillRect(0, 0, 64, 16);
  g.fillStyle = '#f7efdd';
  g.fillRect(64, 0, 64, 16);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Terrazzo: teal and cream squares with a brass fleck of grout; a tile is 0.9 m, two squares each way. */
function floorTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#f2ead6';
  g.fillRect(0, 0, 256, 256);
  g.fillStyle = '#1b6f66';
  g.fillRect(0, 0, 128, 128);
  g.fillRect(128, 128, 128, 128);
  g.strokeStyle = 'rgba(80,60,30,0.28)';
  g.lineWidth = 3;
  g.strokeRect(0, 0, 256, 256);
  g.strokeRect(0, 0, 128, 128);
  g.strokeRect(128, 128, 128, 128);
  g.strokeRect(0, 128, 128, 128);
  g.strokeRect(128, 0, 128, 128);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** Travertine pavers for the terrace: warm sand squares with a darker grout line, 0.6 m each (two to a tile). */
function paverTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 256;
  const g = canvas.getContext('2d')!;
  const tones = ['#e6d2ad', '#dfc79f', '#ead8b6', '#d9c096'];
  for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
    g.fillStyle = tones[(i + j * 2) % tones.length]!;
    g.fillRect(i * 128, j * 128, 128, 128);
    // A little mottling.
    for (let k = 0; k < 40; k++) {
      g.fillStyle = `rgba(150,110,60,${0.03 + ((k * 7) % 5) * 0.01})`;
      g.fillRect(i * 128 + ((k * 53) % 120), j * 128 + ((k * 31) % 120), 6 + (k % 9), 3 + (k % 5));
    }
  }
  g.strokeStyle = 'rgba(110,84,50,0.55)';
  g.lineWidth = 4;
  for (const o of [0, 128]) {
    g.strokeRect(o, 0, 128, 256);
    g.strokeRect(0, o, 256, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

// ---------------------------------------------------------------------------------------------------------------------
// The solid parts.

interface PartOptions {
  metal?: number;
  rough?: number;
  /** Lamp glow, 0 to 1 (a little by day, hard at night). */
  glow?: number;
  /** Turned `yaw` about the pivot (x, z), the box's centre given relative to it. */
  at?: { x: number; z: number; yaw: number };
  /** Hangs off the front (the awning's rail): goes, length by length, with the front wall it is fixed to. */
  hung?: true;
}

/** The chunk a geometry goes with, from its bounds (-1: nothing that falls). */
function ownerOf(chunks: readonly Chunk[], g: THREE.BufferGeometry): number {
  if (!chunks.length) return -1;
  g.computeBoundingBox();
  const b = g.boundingBox!;
  return cafeOwner(chunks, { x0: b.min.x, x1: b.max.x, y0: b.min.y, y1: b.max.y, z0: b.min.z, z1: b.max.z });
}

/** A box cut where the chunks it lies across meet, each piece with its chunk (cafeOwner). */
function piecesOf(chunks: readonly Chunk[], box: Box): { box: Box; owner: number }[] {
  return dressPieces(chunks, box).map((p) => (p.owner >= 0 ? p : { box: p.box, owner: cafeOwner(chunks, p.box) }));
}

class Parts {
  readonly geos: THREE.BufferGeometry[] = [];
  /** Each geometry's chunk (-1: none). */
  readonly keys: number[] = [];

  constructor(private readonly chunks: readonly Chunk[] = []) {}

  private add(g: THREE.BufferGeometry, color: number, o: PartOptions, key?: number): void {
    if (o.at) g.rotateY(o.at.yaw).translate(o.at.x, 0, o.at.z);
    this.keys.push(key ?? ownerOf(this.chunks, g));
    const n = g.attributes.position!.count;
    const c = new THREE.Color(color);
    const col = new Float32Array(n * 3);
    const shade = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      col.set([c.r, c.g, c.b], i * 3);
      shade.set([o.glow ?? 0, o.metal ?? 0, o.rough ?? 0.7], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.setAttribute('shade', new THREE.BufferAttribute(shade, 3));
    this.geos.push(g);
  }

  /** A box by its centre and size. */
  box(cx: number, cy: number, cz: number, w: number, h: number, d: number, color: number, o: PartOptions = {}): void {
    if (!o.at && this.chunks.length) {
      const box = { x0: cx - w / 2, x1: cx + w / 2, y0: cy - h / 2, y1: cy + h / 2, z0: cz - d / 2, z1: cz + d / 2 };
      // Something hung off the front is cut and owned where the awning is fixed to the wall, then put back where it is.
      const pieces = o.hung
        ? piecesOf(this.chunks, { ...box, y0: 3.4, y1: 3.5, z0: CAFE_SOUTH - 0.2, z1: CAFE_SOUTH - 0.1 }).map((q) => ({ box: { ...box, x0: q.box.x0, x1: q.box.x1 }, owner: q.owner }))
        : piecesOf(this.chunks, box);
      for (const { box: b, owner } of pieces) this.add(new THREE.BoxGeometry(b.x1 - b.x0, b.y1 - b.y0, b.z1 - b.z0).translate((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2), color, o, owner);
      return;
    }
    this.add(new THREE.BoxGeometry(w, h, d).translate(cx, cy, cz), color, o);
  }

  /** A box by its extents. */
  span(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, color: number, o: PartOptions = {}): void {
    this.box((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2, x1 - x0, y1 - y0, z1 - z0, color, o);
  }

  /** An upright cylinder (a cone if the radii differ). */
  cyl(cx: number, cy: number, cz: number, rTop: number, rBottom: number, h: number, color: number, o: PartOptions = {}, seg = 12): void {
    this.add(new THREE.CylinderGeometry(rTop, rBottom, h, seg, 1).translate(cx, cy, cz), color, o);
  }

  ball(cx: number, cy: number, cz: number, r: number, color: number, o: PartOptions = {}): void {
    this.add(new THREE.SphereGeometry(r, 9, 6).translate(cx, cy, cz), color, o);
  }
}

function chair(p: Parts, x: number, z: number, yaw: number, seat: number, frame: number): void {
  const at = { x, z, yaw };
  // The seat and back (the back on the far side from the table: local -z, since local +z faces the table's way).
  p.box(0, 0.45, 0, 0.42, 0.04, 0.42, seat, { at, rough: 0.55 });
  p.box(0, 0.72, -0.2, 0.4, 0.4, 0.035, seat, { at, rough: 0.55 });
  for (const [dx, dz] of [[-0.18, -0.18], [0.18, -0.18], [-0.18, 0.18], [0.18, 0.18]] as const) p.box(dx, 0.22, dz, 0.03, 0.44, 0.03, frame, { at, rough: 0.45 });
}

function bistroTable(p: Parts, t: CafeTable, chairs: boolean, seat: number): void {
  p.cyl(t.x, 0.74, t.z, t.r, t.r, 0.035, MARBLE, { rough: 0.2 }, 18);
  p.cyl(t.x, 0.37, t.z, 0.035, 0.035, 0.72, DARK, { metal: 0.6, rough: 0.4 }, 8);
  p.cyl(t.x, 0.015, t.z, 0.2, 0.2, 0.03, DARK, { metal: 0.6, rough: 0.4 }, 14);
  if (chairs) for (const c of t.chairs) chair(p, c.x, c.z, c.yaw, seat, 0x2a2a28);
  // A little vase and a cup on each.
  p.cyl(t.x, 0.83, t.z, 0.03, 0.04, 0.14, 0xe8e3d6, { rough: 0.3 }, 8);
  p.ball(t.x, 0.93, t.z, 0.06, BOUGAINVILLEA, { rough: 0.8 });
}

function buildSolid(chunks: readonly Chunk[]): { geometry: THREE.BufferGeometry; runs: KeyedRuns | null } {
  const p = new Parts(chunks);
  const S = CAFE_SOUTH;
  const N = CAFE_NORTH;
  const W = CAFE_WEST;
  const E = CAFE_EAST;
  const T = CAFE_WALL;
  const H = CAFE_CEILING;

  // ---- The front: piers and spandrels in stucco, the knee walls under the glass in teal tile.
  for (const s of wallSpans(W, E, H, CAFE_FRONT_OPENINGS)) {
    const under = s.y0 === 0 && s.y1 < H;
    p.span(s.a, s.b, s.y0, s.y1, S - T, S, under ? TEAL : CREAM, under ? { rough: 0.22 } : { rough: 0.95 });
  }
  // Fluting on the piers beside the door and between the bays: brass reeds.
  for (const [a, b] of [[18.8, 19.4], [23.0, 23.5], [26.5, 27.0], [30.6, 31.2]] as const) {
    for (const x of [a + 0.14, b - 0.14]) p.box(x, (CAFE_SILL + 3.3) / 2, S + 0.025, 0.05, 3.3 - CAFE_SILL, 0.05, BRASS, { metal: 0.7, rough: 0.35 });
  }
  // The deco string course over the glass, and the parapet with its coping.
  p.span(W - 0.12, E + 0.12, 3.3, 3.5, S - 0.05, S + 0.12, TEAL, { rough: 0.3 });
  p.span(W - 0.1, E + 0.1, 4.2, 4.45, S - 0.4, S + 0.1, CREAM, { rough: 0.95 });
  p.span(W - 0.1, E + 0.1, 4.45, 5.75, S - 0.32, S + 0.08, CREAM, { rough: 0.95 });
  p.span(W - 0.14, E + 0.14, 5.75, 5.87, S - 0.36, S + 0.12, TEAL, { rough: 0.3 });
  // The stepped tower: three tiers, each proud of the last and capped in teal, with a brass finial.
  const tiers: [number, number, number, number][] = [[20, 30, 5.87, 6.7], [22.3, 27.7, 6.7, 7.55], [23.7, 26.3, 7.55, 8.3]];
  tiers.forEach(([x0, x1, y0, y1], i) => {
    p.span(x0, x1, y0, y1, S - 0.3, S + 0.08 + i * 0.04, CREAM, { rough: 0.95 });
    p.span(x0 - 0.08, x1 + 0.08, y1, y1 + 0.1, S - 0.34, S + 0.14 + i * 0.04, TEAL, { rough: 0.3 });
  });
  p.cyl(25, 9.0, S - 0.12, 0.025, 0.04, 1.1, BRASS, { metal: 0.8, rough: 0.3 }, 6);
  p.ball(25, 8.55, S - 0.12, 0.09, BRASS, { metal: 0.8, rough: 0.3 });
  // Three tall flutes up the tower's face (the Deco trademark).
  for (const dx of [-0.9, 0, 0.9]) p.box(25 + dx, 6.9, S + 0.17, 0.09, 1.9, 0.03, BRASS, { metal: 0.7, rough: 0.35 });
  // Return parapets round the other three sides.
  p.span(W - 0.1, E + 0.1, 4.45, 4.95, N - 0.05, N + 0.25, CREAM, { rough: 0.95 });
  p.span(W - 0.1, W + 0.25, 4.45, 4.95, N, S - 0.4, CREAM, { rough: 0.95 });
  p.span(E - 0.25, E + 0.1, 4.45, 4.95, N, S - 0.4, CREAM, { rough: 0.95 });
  p.span(W - 0.12, E + 0.12, 4.95, 5.05, N - 0.07, N + 0.3, TEAL, { rough: 0.3 });
  p.span(W - 0.12, W + 0.3, 4.95, 5.05, N, S - 0.38, TEAL, { rough: 0.3 });
  p.span(E - 0.3, E + 0.12, 4.95, 5.05, N, S - 0.38, TEAL, { rough: 0.3 });
  // Roof: the slab (its top), the ceiling skin under it, and rooftop units.
  p.span(W, E, H, CAFE_ROOF_TOP, N, S, 0xcfc8ba, { rough: 0.95 });
  p.span(W + 0.3, E - 0.3, H - 0.06, H, N + 0.3, S - 0.3, 0xfaefd9, { rough: 0.95 });
  p.box(18, CAFE_ROOF_TOP + 0.45, -414, 1.8, 0.9, 1.2, 0xb9bdbd, { metal: 0.4, rough: 0.5 });
  p.box(32, CAFE_ROOF_TOP + 0.35, -415, 1.4, 0.7, 1.1, 0xb9bdbd, { metal: 0.4, rough: 0.5 });

  // ---- North, west and east exteriors: a tile plinth and a string course round them, and the end windows' frames.
  for (const [x0, x1, z0, z1] of [[W - 0.05, E + 0.05, N - 0.05, N + 0.1], [W - 0.05, W + 0.1, N, S - T], [E - 0.1, E + 0.05, N, S - T]] as const) {
    p.span(x0, x1, 0, CAFE_SILL, z0, z1, TEAL, { rough: 0.22 });
    p.span(x0, x1, 3.35, 3.5, z0, z1, TEAL, { rough: 0.3 });
  }
  for (const x of [W, E]) {
    const out = x === W ? -1 : 1;
    for (const [a, b] of CAFE_END_WINDOWS) {
      const frame = (z0: number, z1: number, y0: number, y1: number) => p.span(x + out * (T / 2 - 0.02) - 0.05, x + out * (T / 2 - 0.02) + 0.05, y0, y1, z0, z1, BRONZE, { metal: 0.6, rough: 0.4 });
      frame(a - 0.05, b + 0.05, CAFE_END_WINDOW.y0 - 0.06, CAFE_END_WINDOW.y0 + 0.02);
      frame(a - 0.05, b + 0.05, CAFE_END_WINDOW.y1 - 0.02, CAFE_END_WINDOW.y1 + 0.08);
      frame(a - 0.05, a + 0.03, CAFE_END_WINDOW.y0, CAFE_END_WINDOW.y1);
      frame(b - 0.03, b + 0.05, CAFE_END_WINDOW.y0, CAFE_END_WINDOW.y1);
      frame((a + b) / 2 - 0.03, (a + b) / 2 + 0.03, CAFE_END_WINDOW.y0, CAFE_END_WINDOW.y1);
      // A window box under each, teal tile with a stone lip, planted with ixora (cafePlanting).
      p.box(x + out * 0.4, 0.72, (a + b) / 2, 0.4, 0.22, b - a + 0.1, TEAL, { rough: 0.25 });
      p.box(x + out * 0.4, 0.845, (a + b) / 2, 0.46, 0.04, b - a + 0.16, STONE_LIP, { rough: 0.8 });
      p.box(x + out * 0.4, 0.83, (a + b) / 2, 0.36, 0.02, b - a + 0.04, SOIL, { rough: 1 });
    }
  }

  // ---- Front glazing frames: bronze round every bay, a transom, and mullions about every 1.8 m.
  const zf = S - T / 2;
  for (const [a, b] of CAFE_BAYS) {
    const bar = (x0: number, x1: number, y0: number, y1: number) => p.span(x0, x1, y0, y1, zf - 0.06, zf + 0.06, BRONZE, { metal: 0.6, rough: 0.4 });
    bar(a, b, CAFE_SILL, CAFE_SILL + 0.07);
    bar(a, b, CAFE_GLASS_TOP - 0.07, CAFE_GLASS_TOP);
    bar(a, b, 2.55, 2.6);
    const n = Math.max(1, Math.round((b - a) / 1.8));
    for (let i = 0; i <= n; i++) {
      const x = a + ((b - a) * i) / n;
      bar(Math.max(a, x - 0.035), Math.min(b, x + 0.035), CAFE_SILL, CAFE_GLASS_TOP);
    }
  }
  // The doorway: a brass transom bar and kick plates, a coral mat.
  const [d0, d1] = [CAFE_DOOR.x - CAFE_DOOR.halfWidth, CAFE_DOOR.x + CAFE_DOOR.halfWidth];
  p.span(d0, d1, 2.64, 2.7, S - T - 0.02, S + 0.02, BRASS, { metal: 0.8, rough: 0.3 });
  p.span(d0 + 0.3, d1 - 0.3, 0, 0.03, S, S + 0.9, CORAL, { rough: 0.95 });
  // Lantern sconces on the door piers.
  for (const x of [23.25, 26.75]) {
    p.box(x, 2.25, S + 0.1, 0.07, 0.4, 0.08, BRASS, { metal: 0.8, rough: 0.3 });
    p.box(x, 2.0, S + 0.2, 0.2, 0.34, 0.2, WARM, { glow: 1, rough: 0.3 });
    p.box(x, 1.8, S + 0.2, 0.25, 0.05, 0.25, BRASS, { metal: 0.8, rough: 0.3 });
    p.box(x, 2.22, S + 0.2, 0.25, 0.05, 0.25, BRASS, { metal: 0.8, rough: 0.3 });
  }
  // The awning's rail and arms (the cloth is its own mesh).
  p.span(W - 0.15, E + 0.15, 2.8, 2.88, S + 1.6, S + 1.66, BRASS, { metal: 0.7, rough: 0.35, hung: true });
  for (const x of [13.1, 19.1, 25, 30.9, 36.9]) p.box(x, 3.2, S + 0.8, 0.04, 0.04, 1.65, DARK, { metal: 0.6, rough: 0.4 });

  // The terrace slab's edge (its paving is the floor mesh's second plane).
  p.span(TERRACE.x0, TERRACE.x1, 0, 0.06, S, TERRACE.z1, 0xd9cdb4, { rough: 0.9 });
  // ---- The terrace: cast-stone planter troughs (their planting is cafePlanting), tables, chairs and parasol poles; an
  // A-frame menu by the door. Each trough: a darker plinth, a stone body with sunk panels, a glazed teal tile band under a
  // moulded coping, and dark soil.
  for (const pl of CAFE_PLANTERS) {
    const { x, z, w, d } = pl;
    p.box(x, 0.04, z, w + 0.06, 0.08, d + 0.06, STONE_DARK, { rough: 0.9 });
    p.box(x, 0.36, z, w, 0.56, d, STONE, { rough: 0.85 });
    // Sunk panels on the long faces (a shade darker, 1 cm proud of nothing: a thin inset face), pilasters between.
    const n = 3;
    for (const side of [-1, 1]) {
      for (let i = 0; i < n; i++) {
        const cx = x - w / 2 + (w * (i + 0.5)) / n;
        p.box(cx, 0.33, z + side * (d / 2 + 0.004), w / n - 0.16, 0.34, 0.01, STONE_PANEL, { rough: 0.9 });
      }
    }
    for (const side of [-1, 1]) p.box(x + side * (w / 2 + 0.004), 0.33, z, 0.01, 0.34, d - 0.16, STONE_PANEL, { rough: 0.9 });
    p.box(x, 0.6, z, w + 0.03, 0.1, d + 0.03, TEAL, { rough: 0.2, metal: 0.05 });
    p.box(x, 0.665, z, w + 0.06, 0.03, d + 0.06, BRASS, { metal: 0.7, rough: 0.35 });
    p.box(x, 0.715, z, w + 0.12, 0.07, d + 0.12, STONE_LIP, { rough: 0.8 });
    p.box(x, 0.752, z, w - 0.08, 0.01, d - 0.08, SOIL, { rough: 1 });
  }
  CAFE_TERRACE_TABLES.forEach((t, i) => {
    bistroTable(p, t, true, i % 2 ? CORAL : TEAL);
    p.cyl(t.x, 1.3, t.z, 0.025, 0.025, 2.2, DARK, { metal: 0.5, rough: 0.4 }, 6);
  });
  p.box(28.4, 0.5, S + 0.9, 0.05, 1.0, 0.05, DARK, { rough: 0.5 });
  p.box(28.4, 0.85, S + 0.88, 0.95, 0.78, 0.04, DARK, { rough: 0.6 });

  // ---- Inside. The finish on the inner faces: teal wainscot to 0.9 m, blush above (round the windows).
  const WAINSCOT = 0.9;
  const finish = (a: number, b: number, y0: number, y1: number, place: (a: number, b: number, y0: number, y1: number, color: number, rough: number) => void) => {
    if (y0 < WAINSCOT) place(a, b, y0, Math.min(y1, WAINSCOT), TEAL, 0.22);
    if (y1 > WAINSCOT) place(a, b, Math.max(y0, WAINSCOT), y1, BLUSH, 0.95);
  };
  for (const s of wallSpans(W + T, E - T, H, CAFE_FRONT_OPENINGS.map((o) => ({ ...o })))) {
    finish(s.a, s.b, s.y0, s.y1, (a, b, y0, y1, c, r) => p.span(a, b, y0, y1, S - T - 0.03, S - T, c, { rough: r }));
  }
  finish(W + T, E - T, 0, H, (a, b, y0, y1, c, r) => p.span(a, b, y0, y1, N + T, N + T + 0.03, c, { rough: r }));
  for (const [x0, x1] of [[W + T, W + T + 0.03], [E - T - 0.03, E - T]] as const) {
    for (const s of wallSpans(N + T, S - T, H, CAFE_END_OPENINGS)) finish(s.a, s.b, s.y0, s.y1, (a, b, y0, y1, c, r) => p.span(x0, x1, y0, y1, a, b, c, { rough: r }));
  }
  // Ceiling beams.
  for (const x of [19, 25, 31]) p.span(x - 0.12, x + 0.12, H - 0.2, H - 0.06, N + T, S - T, CREAM, { rough: 0.9 });

  // The service counter: teal tile front with brass reeds, a marble top that overhangs.
  const c = CAFE_COUNTER;
  p.box(c.x, 0.5, c.z, c.w, 1.0, c.d, TEAL, { rough: 0.25 });
  p.box(c.x, 1.025, c.z + 0.04, c.w + 0.1, 0.05, c.d + 0.18, MARBLE, { rough: 0.15 });
  for (let x = c.x - c.w / 2 + 0.4; x < c.x + c.w / 2; x += 0.5) p.box(x, 0.5, c.z + c.d / 2 + 0.01, 0.03, 0.9, 0.02, BRASS, { metal: 0.8, rough: 0.3 });
  p.box(c.x, 0.06, c.z + c.d / 2 + 0.03, c.w, 0.1, 0.05, BRASS, { metal: 0.8, rough: 0.3 });
  // The gelato case: a steel base, the tubs in two rows with scoops, a steel hood (the glass is its own mesh).
  const g0 = CAFE_GELATO_CASE;
  p.span(g0.x0, g0.x1, 1.05, 1.25, c.z - 0.34, c.z + 0.34, STEEL, { metal: 0.8, rough: 0.3 });
  const flavours = [0xa7d65f, 0xf08fb2, 0x6b3f2a, 0xf7e36a, 0x6a8fe0, 0xf5a03c, 0xf6efe0, 0xc4e8d4];
  for (let i = 0; i < 8; i++) {
    const x = g0.x0 + 0.4 + (i % 4) * 1.35 + (i < 4 ? 0 : 0.0);
    const z = c.z + (i < 4 ? -0.15 : 0.15);
    p.cyl(x, 1.3, z, 0.2, 0.2, 0.1, STEEL, { metal: 0.7, rough: 0.35 });
    p.cyl(x, 1.38, z, 0.19, 0.19, 0.08, flavours[i]!, { rough: 0.45 });
    p.ball(x, 1.45, z, 0.085, flavours[i]!, { rough: 0.4 });
  }
  p.span(g0.x0, g0.x1, 1.7, 1.75, c.z - 0.36, c.z + 0.36, STEEL, { metal: 0.8, rough: 0.3 });
  for (const x of [g0.x0, g0.x1]) for (const z of [c.z - 0.34, c.z + 0.34]) p.box(x, 1.45, z, 0.04, 0.4, 0.04, STEEL, { metal: 0.8, rough: 0.3 });
  // A stack of cones on the counter beside it.
  for (let i = 0; i < 4; i++) p.cyl(g0.x1 + 0.35, 1.2 + i * 0.1, c.z + 0.1, 0.05 + i * 0.002, 0.09, 0.3, 0xe0b66c, { rough: 0.8 }, 8);
  // The pastry case: a marble stand with cakes and tarts on two shelves.
  const q = CAFE_PASTRY_CASE;
  p.span(q.x0, q.x1, 1.05, 1.15, c.z - 0.34, c.z + 0.34, MARBLE, { rough: 0.2 });
  p.span(q.x0, q.x1, 1.62, 1.66, c.z - 0.36, c.z + 0.36, STEEL, { metal: 0.8, rough: 0.3 });
  for (const x of [q.x0, q.x1]) for (const z of [c.z - 0.34, c.z + 0.34]) p.box(x, 1.36, z, 0.04, 0.6, 0.04, STEEL, { metal: 0.8, rough: 0.3 });
  p.span(q.x0, q.x1, 1.38, 1.4, c.z - 0.34, c.z + 0.34, STEEL, { metal: 0.8, rough: 0.3 });
  const cakes = [0xf3d7b0, 0xe7788f, 0x7a4a2e, 0xf6e28d, 0xe9a35a];
  for (let i = 0; i < 4; i++) {
    const x = q.x0 + 0.4 + i * 0.8;
    p.cyl(x, 1.2, c.z - 0.1, 0.19, 0.19, 0.12, cakes[i % cakes.length]!, { rough: 0.7 });
    p.ball(x, 1.28, c.z - 0.1, 0.05, 0xc0392b, { rough: 0.5 });
    p.cyl(x + 0.1, 1.5, c.z + 0.1, 0.15, 0.15, 0.08, cakes[(i + 2) % cakes.length]!, { rough: 0.7 });
  }
  // The register, a tip jar and a bell at the west end.
  p.box(25.2, 1.2, c.z + 0.05, 0.4, 0.2, 0.3, DARK, { rough: 0.4 });
  p.box(25.2, 1.38, c.z + 0.12, 0.3, 0.16, 0.03, 0x1a1a1a, { rough: 0.2, metal: 0.3 });
  p.cyl(24.7, 1.12, c.z, 0.05, 0.05, 0.14, 0xdfe7e6, { rough: 0.2 }, 8);
  p.ball(24.65, 1.1, c.z + 0.2, 0.05, BRASS, { metal: 0.8, rough: 0.3 });

  // The back bar: the lower counter, the mirror, shelves of jars and bottles, the espresso machine, grinders, cups.
  const b = CAFE_BACK_COUNTER;
  p.box(b.x, 0.45, b.z, b.w, 0.9, b.d, DARK, { rough: 0.45 });
  p.box(b.x, 0.93, b.z, b.w + 0.04, 0.06, b.d + 0.04, OAK, { rough: 0.4 });
  p.span(b.x - b.w / 2 + 0.1, b.x + b.w / 2 - 0.1, 1.35, 3.25, N + T + 0.01, N + T + 0.03, 0xbed1d3, { metal: 1, rough: 0.05 });
  p.span(b.x - b.w / 2 + 0.06, b.x + b.w / 2 - 0.06, 1.31, 1.35, N + T, N + T + 0.045, BRASS, { metal: 0.8, rough: 0.3 });
  p.span(b.x - b.w / 2 + 0.06, b.x + b.w / 2 - 0.06, 3.25, 3.29, N + T, N + T + 0.045, BRASS, { metal: 0.8, rough: 0.3 });
  const jars = [0xf6efe0, 0xc0392b, 0x2e7d6b, 0xe0b66c, 0x6a8fe0, 0xf08fb2];
  for (const [i, y] of [1.62, 2.06, 2.5].entries()) {
    p.span(b.x - b.w / 2 + 0.2, b.x + b.w / 2 - 0.2, y, y + 0.04, N + T + 0.03, N + T + 0.3, OAK, { rough: 0.4 });
    for (let k = 0; k < 11; k++) {
      const x = b.x - b.w / 2 + 0.55 + k * 0.92;
      p.cyl(x, y + 0.04 + 0.11, N + T + 0.17, 0.07, 0.07, 0.22 + ((k + i) % 3) * 0.04, jars[(k + i) % jars.length]!, { rough: 0.25 }, 8);
    }
  }
  // The espresso machine: a chrome body with two groups, a drip tray, steam wands; a grinder either side.
  p.box(30.4, 1.17, b.z + 0.02, 1.2, 0.42, 0.5, STEEL, { metal: 0.9, rough: 0.2 });
  p.box(30.4, 1.42, b.z + 0.02, 1.25, 0.08, 0.55, DARK, { metal: 0.4, rough: 0.4 });
  p.cyl(30.1, 1.1, b.z + 0.32, 0.06, 0.06, 0.07, DARK, { rough: 0.4 }, 8);
  p.cyl(30.7, 1.1, b.z + 0.32, 0.06, 0.06, 0.07, DARK, { rough: 0.4 }, 8);
  p.box(30.4, 1.0, b.z + 0.3, 1.0, 0.04, 0.2, STEEL, { metal: 0.8, rough: 0.3 });
  p.cyl(29.7, 1.32, b.z + 0.1, 0.12, 0.09, 0.4, DARK, { rough: 0.4 }, 8);
  p.cyl(31.3, 1.32, b.z + 0.1, 0.12, 0.09, 0.4, DARK, { rough: 0.4 }, 8);
  for (let i = 0; i < 6; i++) p.cyl(32.2 + (i % 3) * 0.14, 1.0 + 0.07 + Math.floor(i / 3) * 0.08, b.z + 0.05, 0.05, 0.04, 0.08, MARBLE, { rough: 0.25 }, 8);
  p.cyl(34.4, 1.06, b.z + 0.05, 0.2, 0.22, 0.02, MARBLE, { rough: 0.2 }, 14);
  p.cyl(34.4, 1.24, b.z + 0.05, 0.17, 0.17, 0.2, 0xf3d7b0, { rough: 0.6 }, 12);
  p.cyl(34.4, 1.38, b.z + 0.05, 0.19, 0.19, 0.06, 0xf3f0e6, { rough: 0.2 }, 12);
  // Two chalk menu boards' frames above the mirror (the boards are signs).
  for (const x of [28.6, 33.2]) p.span(x - 0.86, x + 0.86, 3.3, 3.34, N + T, N + T + 0.04, BRASS, { metal: 0.8, rough: 0.3 });
  // The lantern pendants over the counter and the tables.
  const pendants: [number, number][] = [[26, -412.6], [29, -412.6], [32, -412.6], [35, -412.6], ...CAFE_TABLES.map((t): [number, number] => [t.x, t.z])];
  for (const [x, z] of pendants) {
    p.cyl(x, H - 0.45, z, 0.008, 0.008, 0.8, DARK, { rough: 0.5 }, 4);
    p.cyl(x, H - 0.9, z, 0.04, 0.16, 0.1, BRASS, { metal: 0.8, rough: 0.3 }, 10);
    p.ball(x, H - 1.0, z, 0.15, WARM, { glow: 1, rough: 0.3 });
  }

  // The banquette: coral leather on a dark plinth against the north wall, with art above.
  const bq = CAFE_BANQUETTE;
  p.box(bq.x, 0.1, bq.z, bq.w, 0.2, bq.d, DARK, { rough: 0.5 });
  p.box(bq.x, 0.35, bq.z + 0.02, bq.w, 0.3, bq.d - 0.04, CORAL, { rough: 0.5 });
  p.box(bq.x, 0.85, N + T + 0.1, bq.w, 0.7, 0.18, CORAL, { rough: 0.5 });
  for (let x = bq.x - bq.w / 2 + 1.05; x < bq.x + bq.w / 2; x += 1.05) p.box(x, 0.85, N + T + 0.2, 0.02, 0.68, 0.02, 0xb94a3c, { rough: 0.6 });
  for (const [i, x] of [15.6, 18.3, 21.0].entries()) {
    p.span(x - 0.55, x + 0.55, 1.9, 2.7, N + T - 0.0, N + T + 0.05, BRASS, { metal: 0.8, rough: 0.3 });
    p.span(x - 0.48, x + 0.48, 1.97, 2.63, N + T + 0.05, N + T + 0.065, [CORAL, 0x2aa198, 0xe8b64a][i]!, { rough: 0.8 });
  }
  // The inside tables and their chairs: teal and cream seats alternately.
  CAFE_TABLES.forEach((t, i) => bistroTable(p, t, true, i % 2 ? CREAM : TEAL));
  // The window bar and its stools.
  const wb = CAFE_WINDOW_BAR;
  p.box(wb.x, 0.52, wb.z, wb.w, 1.04, wb.d, DARK, { rough: 0.5 });
  p.box(wb.x, 1.075, wb.z + 0.05, wb.w + 0.06, 0.06, wb.d + 0.14, OAK, { rough: 0.35 });
  for (const s of CAFE_STOOLS) {
    p.cyl(s.x, 0.74, s.z, 0.18, 0.18, 0.06, CORAL, { rough: 0.5 }, 14);
    p.cyl(s.x, 0.37, s.z, 0.025, 0.025, 0.72, DARK, { metal: 0.6, rough: 0.4 }, 6);
    p.cyl(s.x, 0.2, s.z, 0.14, 0.14, 0.02, DARK, { metal: 0.6, rough: 0.4 }, 12);
  }
  // Glazed pots by the west window and the back corner (the monstera in them is cafePlanting's).
  for (const { x, z, r } of INDOOR_POTS) {
    p.cyl(x, 0.3, z, r * 0.8, r * 0.6, 0.6, TEAL, { rough: 0.2 }, 16);
    p.cyl(x, 0.61, z, r * 0.84, r * 0.84, 0.03, BRASS, { metal: 0.7, rough: 0.35 }, 16);
    p.cyl(x, 0.63, z, r * 0.76, r * 0.76, 0.01, SOIL, { rough: 1 }, 16);
  }

  return mergeKeyed(p.geos, p.keys);
}

// ---------------------------------------------------------------------------------------------------------------------
// The glass, the cloth, the signs, the floor.

function buildGlass(chunks: readonly Chunk[]): { geometry: THREE.BufferGeometry; runs: KeyedRuns | null } {
  const parts: THREE.BufferGeometry[] = [];
  // A pane per glass chunk (the server's panes: shared cafeGlass), drawn 3 cm thick.
  for (const g of cafeGlass()) {
    const alongX = g.x1 - g.x0 >= g.z1 - g.z0;
    parts.push(new THREE.BoxGeometry(alongX ? g.x1 - g.x0 : 0.03, g.y1 - g.y0, alongX ? 0.03 : g.z1 - g.z0).translate((g.x0 + g.x1) / 2, (g.y0 + g.y1) / 2, (g.z0 + g.z1) / 2));
  }
  // The gelato and pastry cases' glass.
  const cz = CAFE_COUNTER.z;
  parts.push(new THREE.BoxGeometry(CAFE_GELATO_CASE.x1 - CAFE_GELATO_CASE.x0, 0.45, 0.68).translate((CAFE_GELATO_CASE.x0 + CAFE_GELATO_CASE.x1) / 2, 1.475, cz));
  parts.push(new THREE.BoxGeometry(CAFE_PASTRY_CASE.x1 - CAFE_PASTRY_CASE.x0, 0.55, 0.68).translate((CAFE_PASTRY_CASE.x0 + CAFE_PASTRY_CASE.x1) / 2, 1.38, cz));
  return mergeKeyed(parts, parts.map((g) => ownerOf(chunks, g)));
}

/** The striped cloth: the sloping awning along the front, its valance, and a parasol over each terrace table. */
function buildCloth(chunks: readonly Chunk[]): { geometry: THREE.BufferGeometry; runs: KeyedRuns | null } {
  const parts: THREE.BufferGeometry[] = [];
  const keys: number[] = [];
  const stripe = 1.2;
  const x0 = CAFE_WEST - 0.15;
  const x1 = CAFE_EAST + 0.15;
  const run = 1.6;
  const drop = 0.72;
  const top = CAFE_SOUTH + 0.02;
  const slope = Math.hypot(run, drop);
  const tilt = Math.atan2(drop, run);
  // In lengths between the front's chunks where it hangs (each goes with the wall it is fixed to); the stripes run on
  // across the cuts (u from x).
  const fixed = 3.45;
  const front = chunks.filter((c) => Math.abs(c.z + c.hz - CAFE_SOUTH) < 0.1 && Math.abs(c.y - fixed) <= c.hy && c.kind === 'wall');
  const cuts = [...new Set([x0, x1, ...front.flatMap((c) => [c.x - c.hx, c.x + c.hx]).filter((x) => x > x0 + 0.05 && x < x1 - 0.05)])].sort((a, b) => a - b);
  const stripeU = (g: THREE.BufferGeometry): void => {
    const u = g.attributes.uv!;
    const pos = g.attributes.position!;
    for (let i = 0; i < u.count; i++) u.setX(i, (pos.getX(i) - x0) / stripe);
  };
  for (let i = 0; i + 1 < cuts.length; i++) {
    const a = cuts[i]!;
    const b = cuts[i + 1]!;
    const owner = chunks.length ? cafeOwner(chunks, { x0: (a + b) / 2 - 0.05, x1: (a + b) / 2 + 0.05, y0: fixed - 0.05, y1: fixed + 0.05, z0: CAFE_SOUTH - 0.1, z1: CAFE_SOUTH }) : -1;
    const sheet = new THREE.PlaneGeometry(b - a, slope);
    sheet.rotateX(-Math.PI / 2 + tilt);
    sheet.translate((a + b) / 2, 3.52 - drop / 2, top + run / 2);
    stripeU(sheet);
    // The valance: a hanging flap along the front edge.
    const valance = new THREE.PlaneGeometry(b - a, 0.32);
    valance.translate((a + b) / 2, 3.52 - drop - 0.14, top + run);
    stripeU(valance);
    parts.push(sheet, valance);
    keys.push(owner, owner);
  }
  // Parasols: eight-sided cones (one stripe pair per two sides) over each terrace table.
  for (const t of CAFE_TERRACE_TABLES) {
    const cone = new THREE.ConeGeometry(1.45, 0.45, 8, 1, true);
    cone.translate(t.x, 2.45, t.z);
    const cu = cone.attributes.uv!;
    for (let i = 0; i < cu.count; i++) cu.setX(i, cu.getX(i) * 4);
    parts.push(cone);
    keys.push(-1);
  }
  return mergeKeyed(parts, keys);
}

interface SignQuad {
  region: Region;
  x: number;
  y: number;
  z: number;
  w: number;
  h: number;
  /** The way the sign faces: s is +z. */
  face: 'n' | 's' | 'e' | 'w';
  /** 0 for a painted board, 1 for neon and lamplit lettering. */
  glow: number;
}

const FACE_YAW = { s: 0, n: Math.PI, e: Math.PI / 2, w: -Math.PI / 2 } as const;

function buildSigns(chunks: readonly Chunk[]): { geometry: THREE.BufferGeometry; runs: KeyedRuns | null } {
  const S = CAFE_SOUTH;
  const quads: SignQuad[] = [
    // The fascia band on the parapet, and the medallion on the tower's second tier.
    { region: 'fascia', x: 25, y: 5.11, z: S + 0.1, w: 16, h: 1.25, face: 's', glow: 0.35 },
    { region: 'medal', x: 25, y: 7.12, z: S + 0.2, w: 0.85, h: 0.85, face: 's', glow: 0.3 },
    // The same medallion big on both ends, where the avenue sees it, between the windows.
    { region: 'medal', x: CAFE_WEST - 0.06, y: 2.1, z: -413.95, w: 1.7, h: 1.7, face: 'w', glow: 0.3 },
    { region: 'medal', x: CAFE_EAST + 0.06, y: 2.1, z: -413.95, w: 1.7, h: 1.7, face: 'e', glow: 0.3 },
    // Neon in the bays: OPEN, and gelato, hung just inside the glass.
    { region: 'open', x: 21.2, y: 2.0, z: S - CAFE_WALL - 0.12, w: 0.95, h: 0.48, face: 's', glow: 1 },
    { region: 'gelato', x: 28.8, y: 2.1, z: S - CAFE_WALL - 0.12, w: 1.2, h: 0.6, face: 's', glow: 1 },
    // The A-frame menu by the door.
    { region: 'menu', x: 28.4, y: 0.85, z: S + 0.92, w: 0.88, h: 0.7, face: 's', glow: 0 },
    // Inside: the menu boards over the mirror, and the medallion over the banquette.
    { region: 'menu', x: 28.6, y: 3.9, z: CAFE_NORTH + CAFE_WALL + 0.06, w: 1.5, h: 1.2, face: 's', glow: 0 },
    { region: 'menu', x: 33.2, y: 3.9, z: CAFE_NORTH + CAFE_WALL + 0.06, w: 1.5, h: 1.2, face: 's', glow: 0 },
    { region: 'medal', x: 18.3, y: 3.2, z: CAFE_NORTH + CAFE_WALL + 0.06, w: 1.2, h: 1.2, face: 's', glow: 0.3 },
  ];
  const parts = quads.map((q) => {
    const [x, y, w, h] = REGION[q.region];
    const g = new THREE.PlaneGeometry(q.w, q.h);
    const uvs = g.attributes.uv!;
    for (let i = 0; i < uvs.count; i++) {
      uvs.setXY(i, (x + uvs.getX(i) * w) / ATLAS_W, 1 - (y + (1 - uvs.getY(i)) * h) / ATLAS_H);
    }
    g.rotateY(FACE_YAW[q.face]).translate(q.x, q.y, q.z);
    g.setAttribute('glow', new THREE.BufferAttribute(new Float32Array(g.attributes.position!.count).fill(q.glow), 1));
    return g;
  });
  return mergeKeyed(parts, parts.map((g) => ownerOf(chunks, g)));
}

/** The paved terrace along the front: a slab 3 cm above the lawn, as wide as the building plus a metre and a half each side. */
const TERRACE = { x0: CAFE_WEST - 1.5, x1: CAFE_EAST + 1.5, z1: -402.2 };

function buildFloor(): { floor: THREE.BufferGeometry; terrace: THREE.BufferGeometry } {
  const w = CAFE_EAST - CAFE_WEST - CAFE_WALL * 2;
  const d = CAFE_SOUTH - CAFE_NORTH - CAFE_WALL * 2;
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(CAFE.x, 0.062, CAFE.z);
  const terrace = new THREE.PlaneGeometry(TERRACE.x1 - TERRACE.x0, TERRACE.z1 - CAFE_SOUTH);
  terrace.rotateX(-Math.PI / 2).translate((TERRACE.x0 + TERRACE.x1) / 2, 0.062, (CAFE_SOUTH + TERRACE.z1) / 2);
  for (const q of [g, terrace]) {
    const qu = q.attributes.uv!;
    const qp = q.attributes.position!;
    for (let i = 0; i < qu.count; i++) qu.setXY(i, (qp.getX(i) - CAFE_WEST) / 0.9, (qp.getZ(i) - CAFE_NORTH) / 0.9);
  }
  return { floor: g, terrace };
}

/** Soil level in the terrace troughs and the end-window boxes. */
const TROUGH_SOIL = 0.755;
const WINDOW_BOX_SOIL = 0.835;
/** Build the planting (and start its downloads) once the camera is this close: it is all small, near-field detail. */
const PLANT_RANGE = 220;

/**
 * The café's planting: in each terrace trough a clipped boxwood hedge (the casino's and Casa Luma's leaf-card boxwood)
 * with two red hibiscus standing up out of it; ixora in the end-window boxes; monstera in the indoor pots. Model ids,
 * placements and fitted heights (the hibiscus, ixora and monstera are Lantern Park's, so no new downloads), and the hedges.
 */
export function cafePlanting(): {
  models: [string, Placement[], number][];
  hedges: { x: number; z: number; hx: number; hz: number; y0: number; y1: number }[];
  roses: { x: number; y: number; z: number; scale: number }[];
} {
  const hibiscus: Placement[] = [];
  const ixora: Placement[] = [];
  const hedges = CAFE_PLANTERS.map((pl) => ({ x: pl.x, z: pl.z, hx: pl.w / 2 - 0.02, hz: pl.d / 2 - 0.02, y0: TROUGH_SOIL - 0.02, y1: TROUGH_SOIL + 0.34 }));
  const roses: { x: number; y: number; z: number; scale: number }[] = [];
  CAFE_PLANTERS.forEach((pl, i) => {
    // Two rose shrubs breaking out of the hedge's crown, for blossom colour along its length.
    for (const t of [-0.28, 0.28]) roses.push({ x: pl.x + t * pl.w, y: TROUGH_SOIL + 0.1, z: pl.z + (t < 0 ? 0.05 : -0.05), scale: 0.72 });
    // A hibiscus standing up in the middle, ixora mounding out of the hedge either side and at the ends. Fixed turns and
    // a little size variety, so the row doesn't read as copies.
    hibiscus.push({ x: pl.x + (i % 2 ? 0.08 : -0.08), y: TROUGH_SOIL, z: pl.z, yaw: (i * 2.4) % (Math.PI * 2), scale: 0.95 + (i % 3) * 0.05 });
    [-0.4, -0.15, 0.15, 0.4].forEach((t, k) => {
      ixora.push({ x: pl.x + t * pl.w, y: TROUGH_SOIL, z: pl.z + (k % 2 ? 0.08 : -0.08), yaw: (i * 1.9 + k * 2.3) % (Math.PI * 2), scale: 0.9 + ((i * 5 + k * 3) % 4) * 0.06 });
    });
  });
  for (const x of [CAFE_WEST - 0.4, CAFE_EAST + 0.4]) {
    for (const [a, b] of CAFE_END_WINDOWS) {
      for (const t of [0.18, 0.5, 0.82]) ixora.push({ x, y: WINDOW_BOX_SOIL, z: a + (b - a) * t, yaw: (a * 3 + t * 5) % (Math.PI * 2), scale: 0.9 });
    }
  }
  const monstera: Placement[] = INDOOR_POTS.map((p, i) => ({ x: p.x, y: 0.63, z: p.z, yaw: i * 2.1, scale: p.r / 0.45 }));
  return {
    models: [
      ['props/park/hibiscus', hibiscus, 1.15],
      ['props/park/ixora', ixora, 0.62],
      ['props/park/monstera', monstera, 1.25],
    ],
    hedges,
    roses,
  };
}

export class LanternCafeView {
  readonly group = new THREE.Group();
  private readonly night = uniform(0);
  private readonly disposables: { dispose(): void }[] = [];
  private pendingPlants: (() => void) | null = null;
  private foliage: FoliageView | null = null;
  private readonly plants: THREE.Group[] = [];
  private disposed = false;
  /** The café's chunks (empty without a Destruction: nothing falls). */
  private readonly chunks: readonly Chunk[];
  private readonly keyed: KeyedIndex[] = [];
  private readonly alive: (id: number) => boolean;

  /** `lod` 0 on High, 1 otherwise (the foliage's and the models' detail). Without assets there's no planting. */
  constructor(shadows: boolean, assets: AssetLibrary | null = null, lod = 1, destruction: Destruction | null = null) {
    this.group.name = 'lantern-cafe';
    const b = destruction?.buildings.find((x) => x.bespoke === 'cafe');
    this.chunks = b ? destruction!.chunks.slice(b.first, b.first + b.count) : [];
    this.alive = (id) => !destruction || destruction.isAlive(id);
    const keyed = (built: { geometry: THREE.BufferGeometry; runs: KeyedRuns | null }): THREE.BufferGeometry => {
      if (built.runs) this.keyed.push(new KeyedIndex(built.geometry, built.runs));
      return built.geometry;
    };
    if (assets) this.pendingPlants = () => void this.addPlants(shadows, assets, lod);

    // The solid parts: vertex colours, with glow, metalness and roughness per vertex.
    const solidGeo = keyed(buildSolid(this.chunks));
    const shade = attribute<'vec3'>('shade', 'vec3');
    const solidMat = new THREE.MeshStandardNodeMaterial();
    solidMat.colorNode = vertexColor();
    solidMat.roughnessNode = shade.z;
    solidMat.metalnessNode = shade.y;
    solidMat.emissiveNode = vertexColor().mul(shade.x.mul(this.night.mul(2.6).add(0.45)));
    const solid = new THREE.Mesh(solidGeo, solidMat);
    solid.name = 'lantern-cafe:solid';
    solid.castShadow = shadows;
    solid.receiveShadow = shadows;
    this.group.add(solid);
    this.disposables.push(solidGeo, solidMat);

    // The glass: faintly tinted, mostly clear, so the room shows through.
    const glassGeo = keyed(buildGlass(this.chunks));
    const glassMat = new THREE.MeshStandardNodeMaterial({ color: 0xcfeeee, roughness: 0.06, metalness: 0.15, transparent: true, opacity: 0.1, depthWrite: false });
    const glass = new THREE.Mesh(glassGeo, glassMat);
    glass.name = 'lantern-cafe:glass';
    glass.renderOrder = 1;
    this.group.add(glass);
    this.disposables.push(glassGeo, glassMat);

    // The striped cloth.
    const stripes = stripeTexture();
    const clothGeo = keyed(buildCloth(this.chunks));
    const clothMat = new THREE.MeshStandardNodeMaterial({ map: stripes, roughness: 0.85, side: THREE.DoubleSide });
    const cloth = new THREE.Mesh(clothGeo, clothMat);
    cloth.name = 'lantern-cafe:cloth';
    cloth.castShadow = shadows;
    cloth.receiveShadow = shadows;
    this.group.add(cloth);
    this.disposables.push(clothGeo, clothMat, stripes);

    // Signs: lamplit by day a little, bright at night; neon fully.
    const atlas = atlasTexture();
    const signGeo = keyed(buildSigns(this.chunks));
    const signMat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.55, metalness: 0 });
    const art = texture(atlas, uv());
    const glow = attribute<'float'>('glow', 'float');
    signMat.colorNode = art.rgb;
    signMat.opacityNode = art.a;
    signMat.emissiveNode = art.rgb.mul(glow.mul(this.night.mul(2.8).add(0.35)));
    const signs = new THREE.Mesh(signGeo, signMat);
    signs.name = 'lantern-cafe:signs';
    signs.renderOrder = 2;
    this.group.add(signs);
    this.disposables.push(signGeo, signMat, atlas);

    // The terrazzo floor.
    const floorTex = floorTexture();
    const { floor: floorGeo, terrace: terraceGeo } = buildFloor();
    const floorMat = new THREE.MeshStandardNodeMaterial({ map: floorTex, roughness: 0.3, metalness: 0 });
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.name = 'lantern-cafe:floor';
    floor.receiveShadow = shadows;
    this.group.add(floor);
    this.disposables.push(floorGeo, floorMat, floorTex);

    // The terrace paving.
    const paverTex = paverTexture();
    const paverMat = new THREE.MeshStandardNodeMaterial({ map: paverTex, roughness: 0.85, metalness: 0 });
    const paving = new THREE.Mesh(terraceGeo, paverMat);
    paving.name = 'lantern-cafe:terrace';
    paving.receiveShadow = shadows;
    this.group.add(paving);
    this.disposables.push(terraceGeo, paverMat, paverTex);
  }

  /** The planting: the boxwood hedges (built here), and the flowering plants (one instanced draw per kind). */
  private async addPlants(shadows: boolean, assets: AssetLibrary, lod: number): Promise<void> {
    const { models, hedges, roses } = cafePlanting();
    const foliage = new FoliageView('lantern-cafe:hedges', { shadows, lod, assets }, 41);
    for (const h of hedges) foliage.hedge(h.x, h.z, h.hx, h.hz, h.y0, h.y1);
    for (const r of roses) foliage.rose(r.x, r.y, r.z, r.scale);
    foliage.build();
    this.foliage = foliage;
    this.group.add(foliage.group);
    await Promise.all(
      models.map(async ([id, places, height]) => {
        const group = await instanceModel(assets, id, places, { height }, lod).catch(() => null);
        if (!group) return;
        if (this.disposed) {
          disposeInstances(group);
          return;
        }
        group.name = `lantern-cafe:${id.split('/').pop()}`;
        // Each plant goes with what it stands in or on: an end window's box with the wall under it, a pot with the roof.
        const owners = places.map((q) => (this.chunks.length ? cafeOwner(this.chunks, { x0: q.x - 0.3, x1: q.x + 0.3, y0: (q.y ?? 0) - 0.3, y1: (q.y ?? 0) + 0.4, z0: q.z - 0.3, z1: q.z + 0.3 }) : -1));
        group.traverse((o) => {
          o.castShadow = false;
          o.receiveShadow = shadows;
          if ((o as THREE.InstancedMesh).isInstancedMesh) o.userData.owners = owners;
        });
        this.plants.push(group);
        hideFallenInstances(group, this.alive);
        this.group.add(group);
      }),
    );
  }

  /** The café's chunks changed (some fell, or it was rebuilt): leave out what went with the fallen ones. */
  refresh(): void {
    for (const k of this.keyed) k.write(this.alive);
    for (const p of this.plants) hideFallenInstances(p, this.alive);
  }

  /** How much of it is drawn: the share of its keyed triangles left standing (1 when whole). */
  get drawn(): number {
    return drawnShare(this.keyed);
  }

  /** Builds the planting once the camera comes near. */
  update(camera: THREE.Vector3): void {
    if (this.pendingPlants && Math.hypot(camera.x - CAFE.x, camera.z - CAFE.z) < PLANT_RANGE) {
      const load = this.pendingPlants;
      this.pendingPlants = null;
      load();
    }
  }

  /** 0 by day to 1 at night. */
  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    this.disposed = true;
    this.pendingPlants = null;
    this.foliage?.dispose();
    for (const p of this.plants) disposeInstances(p);
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
  }
}
