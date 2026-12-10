import * as THREE from 'three/webgpu';
import { PLAYER_BODIES, PROTEST_SIGNS, PROTESTERS, type Look, type ProtestBoard, type ProtestOutfit } from '@game/shared';

/**
 * The protesters outside Ephue Bank (shared/world/ephue-protest.ts): each one's body and dye, and the placard they hold
 * up over their head. A placard is a foam board with its slogan hand-lettered on both faces, drawn once per slogan on a
 * canvas and shared by whoever holds it; everything is freed with `dispose()` (the pedestrian view's).
 */

/** Board sizes (m), small, standard and wide, and how high a centre is held over the head with the arms up, and how far in front. */
const BOARDS = [
  { w: 0.6, h: 0.45, d: 0.02 },
  { w: 0.8, h: 0.54, d: 0.02 },
  { w: 1.0, h: 0.5, d: 0.02 },
] as const;
const HELD_Y = 2.2;
const HELD_FORWARD = 0.12;

/** The pink and blue of HAIR_COLOURS (shared/look.ts), as `hair` (1 + index), and the outfit's black. */
const PINK_HAIR = 10;
const BLUE_HAIR = 11;
/** OUTFIT_COLOURS as `outfit` (1 + index): black, grey, navy, olive; 0 keeps the scanned clothes. */
const OUTFITS: Record<ProtestOutfit, number> = { black: 1, grey: 3, navy: 4, olive: 9, own: 0 };

/** Each kind of board: its colour, its ink and the last line's accent, and its edge. */
const STOCK: Record<ProtestBoard, { paper: string; ink: string; accent: string; edge: number }> = {
  foam: { paper: '#f6f4ee', ink: '#141414', accent: '#c41e1e', edge: 0xf4f2ec },
  cardboard: { paper: '#b8915e', ink: '#1a1410', accent: '#1a1410', edge: 0x9c7a4c },
  yellow: { paper: '#f2d33b', ink: '#141414', accent: '#b0161e', edge: 0xe8c547 },
  pink: { paper: '#f39bc0', ink: '#141414', accent: '#141414', edge: 0xe889b0 },
};

/** A protester's body and clips. */
export function protesterCast(index: number): { model: string; clips: 'rocketbox/female' | 'rocketbox/male' } {
  const body = PLAYER_BODIES[PROTESTERS[index]?.body ?? 0] ?? PLAYER_BODIES[0]!;
  return { model: body.model, clips: body.sex === 'male' ? 'rocketbox/male' : 'rocketbox/female' };
}

/** A protester's look for the outfit dye: their outfit (mostly black), their hair as scanned, blue or pink. */
export function protesterLook(index: number): Look {
  const p = PROTESTERS[index];
  const outfit = OUTFITS[p?.outfit ?? 'black'];
  return { body: p?.body ?? 0, head: 0, outfit, outfit2: outfit, hair: p?.hair === 'pink' ? PINK_HAIR : p?.hair === 'blue' ? BLUE_HAIR : 0, hat: 0, eyes: 0, extras: 0 };
}

/** The slogan's lines: words wrapped to about `width` characters. */
export function wrapSlogan(text: string, width = 11): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(' ')) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) lines.push(line);
  return lines;
}

/** A protester's height relative to their scanned body. */
export const protesterScale = (index: number): number => PROTESTERS[index]?.scale ?? 1;

export class Placards {
  private readonly geometries = BOARDS.map((b) => new THREE.BoxGeometry(b.w, b.h, b.d));
  private readonly edges = new Map<ProtestBoard, THREE.MeshStandardNodeMaterial>();
  private readonly faces = new Map<string, { material: THREE.MeshStandardNodeMaterial; texture: THREE.CanvasTexture }>();

  /** A placard for protester `index`, positioned for the hands-up pose (a child of their root). */
  make(index: number): THREE.Mesh {
    const p = PROTESTERS[index];
    const sign = p?.sign ?? 0;
    const board = p?.board ?? 'foam';
    const size = p?.boardSize ?? 1;
    const key = `${sign}:${board}:${size}`;
    let face = this.faces.get(key);
    if (!face) {
      const b = BOARDS[size];
      const texture = new THREE.CanvasTexture(paint(PROTEST_SIGNS[sign] ?? '', STOCK[board], b.w / b.h));
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      face = { material: new THREE.MeshStandardNodeMaterial({ map: texture, roughness: 0.85 }), texture };
      this.faces.set(key, face);
    }
    let edge = this.edges.get(board);
    if (!edge) {
      edge = new THREE.MeshStandardNodeMaterial({ color: STOCK[board].edge, roughness: 0.9 });
      this.edges.set(board, edge);
    }
    // Box faces: +x, -x, +y, -y, +z, -z. The slogan on both broad faces, so it reads from the bank and the street.
    const mesh = new THREE.Mesh(this.geometries[size], [edge, edge, edge, edge, face.material, face.material]);
    mesh.name = 'protest:placard';
    mesh.position.set(0, HELD_Y * protesterScale(index), -HELD_FORWARD);
    // Held a little askew, each their own way.
    mesh.rotation.z = ((index % 5) - 2) * 0.05;
    mesh.castShadow = false;
    return mesh;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const e of this.edges.values()) e.dispose();
    this.edges.clear();
    for (const f of this.faces.values()) {
      f.material.dispose();
      f.texture.dispose();
    }
    this.faces.clear();
  }
}

/** The slogan in thick marker on its board: dark ink, the last line in the board's accent (red on white and yellow). */
function paint(text: string, stock: { paper: string; ink: string; accent: string }, aspect: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = Math.round(512 / aspect);
  const g = canvas.getContext('2d')!;
  g.fillStyle = stock.paper;
  g.fillRect(0, 0, canvas.width, canvas.height);
  const lines = wrapSlogan(text);
  const size = Math.min(110, Math.floor((canvas.height - 45) / lines.length));
  g.font = `900 ${size}px "Arial Black", Impact, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineJoin = 'round';
  const top = canvas.height / 2 - ((lines.length - 1) * size * 1.02) / 2;
  lines.forEach((line, i) => {
    g.fillStyle = i === lines.length - 1 && lines.length > 1 ? stock.accent : stock.ink;
    const w = g.measureText(line).width;
    const squeeze = Math.min(1, (canvas.width - 36) / w);
    g.save();
    g.translate(canvas.width / 2, top + i * size * 1.02);
    g.scale(squeeze, 1);
    g.fillText(line, 0, 0);
    g.restore();
  });
  return canvas;
}
