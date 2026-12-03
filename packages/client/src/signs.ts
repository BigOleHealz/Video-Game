import * as THREE from 'three/webgpu';
import { texture, uniform, uv, vertexColor } from 'three/tsl';
import { venueOf, type BlockLayout } from '@game/shared';
import { GROUND, MODULE, sides, storeys, styleFor, type Style } from './kit/plan';

/**
 * One name sign. A `face` sign is a flat panel of cut-out letters on the facade, centred at
 * (x, y, z) and facing along yaw's local +Z. A `blade` sign is the Miami Deco kind: letters stacked
 * down a vertical panel that sticks straight out from the wall, read from along the street; (x, y, z)
 * is the centre of its wall edge and `w` how far it reaches out.
 */
export interface SignPose {
  kind: 'face' | 'blade';
  id: string;
  text: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Panel width and height in metres; the letters fit inside it at their own aspect. */
  w: number;
  h: number;
  /** Paint colour (sRGB hex) and how hard it glows at night. */
  paint: number;
  glow: number;
}

/** Letter colour and night glow per landmark style: neon for the night spots, lit metal for the rest. */
const LOOK: Partial<Record<Style, { paint: number; glow: number; size?: number }>> = {
  casino: { paint: 0xffcf6a, glow: 4 },
  hotel: { paint: 0x7ff3e4, glow: 4 },
  glass: { paint: 0xf2f2ee, glow: 2.2 },
  // Dark bronze letters read against the pale limestone by day.
  bank: { paint: 0x5a4122, glow: 6 },
  garage: { paint: 0xd8352a, glow: 2.5 },
  cafe: { paint: 0x2f7f73, glow: 1.5 },
};

/** Face-sign atlas rows. */
const ROW_W = 1024;
const ROW_H = 128;

/**
 * Where each named building shows its name. Buildings up to 20 m carry it on the sign band over
 * the ground floor, on their longest street front; taller ones stand it on the roof edge of every
 * street front, so the skyline reads from a distance. A destructible building's sign comes down while the building is
 * damaged (Signs.setHidden) and goes back up with its rebuild.
 */
export function signPoses(layout: BlockLayout): SignPose[] {
  const out: SignPose[] = [];
  for (const b of layout.buildings) {
    // The resort (bespoke casino buildings) carries its own lettering; a generic blade on its gold glass looks cheap. The
    // military base's buildings carry their own plates (base-view.ts), not shop signs. Club Lucero has its own neon (club-lucero.ts).
    // The walk-in bank carries its own bronze lettering (bank-building.ts).
    // A venue's sign carries the venue's name (venues.ts), not the building's.
    const name = (b.destructible && venueOf(b.id)?.name) || b.name;
    const openSide = b.destructible ? venueOf(b.id)?.openFront : undefined;
    if (!name || b.bespoke || b.kind === 'base' || b.kind === 'club' || (b.kind === 'bank' && b.open)) continue;
    const style = styleFor(b);
    const venue = b.destructible ? venueOf(b.id) : null;
    const look: { paint: number; glow: number; size?: number } = venue?.sign ?? LOOK[style] ?? { paint: 0xf2f2ee, glow: 2 };
    const street = sides(b, layout).filter((s) => s.street);
    if (!street.length) continue;
    const s = storeys(b.h);
    const gsy = s.ground / GROUND;
    const longest = street.reduce((a, f) => (f.length > a.length ? f : a));
    const tall = b.h > 20;
    // Finned Deco fronts carry a blade on the central fin; it would clash with a roof sign.
    const finned = style === 'hotel' || style === 'casino' || style === 'deco';
    for (const side of tall ? street : [longest]) {
      const nx = -side.dz;
      const nz = side.dx;
      const yaw = Math.atan2(-side.dz, side.dx);
      const n = Math.max(1, Math.round(side.length / MODULE));
      if (tall && finned && n >= 3) {
        if (side !== longest) continue;
        const along = (Math.floor(n / 2) + 0.5) * (side.length / n);
        const h = Math.min(14, s.roof * 0.4);
        out.push({ kind: 'blade', id: b.id, text: name.replace(/^Hotel\s+/i, ''), x: side.ox + side.dx * along + nx * 0.82, y: s.roof - 0.6 - h / 2, z: side.oz + side.dz * along + nz * 0.82, yaw, w: 1.3, h, paint: look.paint, glow: look.glow });
        continue;
      }
      // On a tall building, standing on the roof just behind the parapet's face; otherwise on the sign band over the ground floor.
      // A shop front's awning (kit-plan, 'shops' style) reaches 0.7 m up the wall from 3.45 m (scaled): the sign goes
      // between its top and the top of the ground storey, not behind it.
      const awningTop = style === 'shops' && !tall ? 3.45 * gsy + 0.75 : 0;
      const h = tall ? Math.min(3.2, Math.max(1.8, b.h * 0.06)) : Math.min(0.62 * gsy * (look.size ?? 1), awningTop ? s.ground - awningTop - 0.08 : Infinity);
      // Clear of the roll-up shutter boxes on a venue's open front.
      const facing = nz < 0 ? 'n' : nz > 0 ? 's' : nx > 0 ? 'e' : 'w';
      const off = tall ? -0.2 : openSide === facing ? 0.4 : 0.16;
      out.push({
        kind: 'face',
        id: b.id,
        text: name,
        x: side.ox + side.dx * (side.length / 2) + nx * off,
        y: tall ? b.h + h / 2 + 0.05 : Math.max(3.82 * gsy, 3.5 * gsy + h / 2, awningTop + h / 2),
        z: side.oz + side.dz * (side.length / 2) + nz * off,
        yaw,
        w: Math.min(side.length - 2, tall ? side.length * 0.8 : 12),
        h,
        paint: look.paint,
        glow: look.glow,
      });
    }
  }
  return out;
}

function hexCss(hex: number): string {
  return `#${hex.toString(16).padStart(6, '0')}`;
}

const FONT = (px: number) => `600 ${px}px "Futura", "Century Gothic", "Avenir Next", "Josefin Sans", "Trebuchet MS", sans-serif`;
const BLADE_W = 128;
const BLADE_H = 1024;

/** A quad: four corners (position, then atlas uv) in counter-clockwise order seen from the front. */
type Quad = { corners: [number, number, number, number, number][]; normal: [number, number, number]; glow: number };

/**
 * The name signs. Face lettering is drawn once into a canvas atlas (a row per sign), blade
 * lettering into a second one (a column per sign, letters stacked), and each atlas's signs are one
 * merged mesh: two draw calls for every sign in the city. Letters are alpha-tested cut-outs; at
 * night they glow at each sign's own strength.
 */
export class Signs {
  readonly group = new THREE.Group();
  private night = uniform(0);
  private disposables: { dispose(): void }[] = [];
  /** The face signs' index buffer, each quad's building, and the buildings whose signs are down. */
  private faces: { index: THREE.BufferAttribute; full: Uint32Array; ids: string[]; geometry: THREE.BufferGeometry } | null = null;
  private hidden = new Set<string>();

  constructor(poses: SignPose[]) {
    this.group.name = 'signs';
    const faces = poses.filter((p) => p.kind === 'face');
    const blades = poses.filter((p) => p.kind === 'blade');
    if (faces.length) this.addFaces(faces);
    if (blades.length) this.addBlades(blades);
  }

  private addFaces(poses: SignPose[]): void {
    const keys = [...new Set(poses.map(key))];
    const rows = 2 ** Math.ceil(Math.log2(keys.length));
    const { canvas, ctx } = makeCanvas(ROW_W, ROW_H * rows);
    ctx.textAlign = 'center';
    const widths = keys.map((k, r) => {
      const [label, paint] = unkey(k);
      ctx.font = FONT(92);
      const fit = ctx.measureText(label).width;
      const size = fit > ROW_W - 24 ? Math.floor((92 * (ROW_W - 24)) / fit) : 92;
      ctx.font = FONT(size);
      ctx.fillStyle = paint;
      ctx.fillText(label, ROW_W / 2, r * ROW_H + ROW_H / 2 + 4);
      return Math.min(ROW_W - 8, ctx.measureText(label).width + 16);
    });
    const quads = poses.map((p): Quad => {
      const r = keys.indexOf(key(p));
      const tw = widths[r]!;
      // Keep the letters' aspect: shrink the panel's height if its width can't hold them.
      const aspect = tw / ROW_H;
      const h = Math.min(p.h, p.w / aspect);
      const w = h * aspect;
      const [cos, sin] = [Math.cos(p.yaw), Math.sin(p.yaw)];
      const u0 = (ROW_W - tw) / 2 / ROW_W;
      // Canvas rows run top-down; texture v runs bottom-up.
      const vt = 1 - r / rows;
      const vb = 1 - (r + 1) / rows;
      const at = (lx: number, ly: number, u: number, v: number): [number, number, number, number, number] => [p.x + lx * cos, p.y + ly, p.z - lx * sin, u, v];
      return { corners: [at(-w / 2, -h / 2, u0, vb), at(w / 2, -h / 2, 1 - u0, vb), at(w / 2, h / 2, 1 - u0, vt), at(-w / 2, h / 2, u0, vt)], normal: [sin, 0, cos], glow: p.glow };
    });
    const g = this.addMesh(canvas, quads, 'signs:face');
    const index = g.getIndex()!;
    this.faces = { index, full: (index.array as Uint32Array).slice(), ids: poses.map((p) => p.id), geometry: g };
  }

  /** Takes a building's face sign down (it is damaged) or puts it back. */
  setHidden(id: string, hidden: boolean): void {
    if (hidden === this.hidden.has(id) || !this.faces) return;
    if (hidden) this.hidden.add(id);
    else this.hidden.delete(id);
    const { index, full, ids, geometry } = this.faces;
    const out = index.array as Uint32Array;
    let n = 0;
    ids.forEach((owner, k) => {
      if (this.hidden.has(owner)) return;
      out.set(full.subarray(k * 6, k * 6 + 6), n);
      n += 6;
    });
    index.needsUpdate = true;
    geometry.setDrawRange(0, n);
  }

  private addBlades(poses: SignPose[]): void {
    const keys = [...new Set(poses.map(key))];
    const cols = 2 ** Math.ceil(Math.log2(keys.length));
    const { canvas, ctx } = makeCanvas(BLADE_W * cols, BLADE_H);
    ctx.textAlign = 'center';
    const heights = keys.map((k, c) => {
      const [label, paint] = unkey(k);
      // Stacked letters, a full pitch each and half for a space, scaled to fit the column.
      const units = [...label].reduce((n, ch) => n + (ch === ' ' ? 0.5 : 1), 0);
      const pitch = Math.min(104, (BLADE_H - 24) / units);
      ctx.font = FONT(Math.round(pitch * 0.86));
      ctx.fillStyle = paint;
      let y = 12;
      for (const ch of label) {
        if (ch !== ' ') ctx.fillText(ch, c * BLADE_W + BLADE_W / 2, y + pitch / 2 + 2);
        y += ch === ' ' ? pitch / 2 : pitch;
      }
      return y + 12;
    });
    const quads: Quad[] = [];
    for (const p of poses) {
      const c = keys.indexOf(key(p));
      const th = heights[c]!;
      const aspect = th / BLADE_W;
      const h = Math.min(p.h, p.w * aspect);
      const w = h / aspect;
      const [dx, dz] = [Math.cos(p.yaw), -Math.sin(p.yaw)];
      const [nx, nz] = [-dz, dx];
      const [u0, u1] = [c / cols, (c + 1) / cols];
      const vb = 1 - th / BLADE_H;
      // Each face sits just off its side of the backing panel (0.12 m thick).
      const pt = (out: number, ly: number, u: number, v: number, s = 1): [number, number, number, number, number] => [p.x + nx * out + dx * 0.065 * s, p.y + ly, p.z + nz * out + dz * 0.065 * s, u, v];
      // The face looking along +d reads with the wall on its right; the face looking along -d, on its left.
      quads.push({ corners: [pt(w, -h / 2, u0, vb), pt(0, -h / 2, u1, vb), pt(0, h / 2, u1, 1), pt(w, h / 2, u0, 1)], normal: [dx, 0, dz], glow: p.glow });
      quads.push({ corners: [pt(0, -h / 2, u0, vb, -1), pt(w, -h / 2, u1, vb, -1), pt(w, h / 2, u1, 1, -1), pt(0, h / 2, u0, 1, -1)], normal: [-dx, 0, -dz], glow: p.glow });
    }
    this.addMesh(canvas, quads, 'signs:blade', poses);
  }

  private addMesh(canvas: HTMLCanvasElement, quads: Quad[], name: string, blades: SignPose[] = []): THREE.BufferGeometry {
    const atlas = new THREE.CanvasTexture(canvas);
    atlas.colorSpace = THREE.SRGBColorSpace;
    atlas.anisotropy = 8;
    const position = new Float32Array(quads.length * 12);
    const normal = new Float32Array(quads.length * 12);
    const uvs = new Float32Array(quads.length * 8);
    const color = new Float32Array(quads.length * 12);
    const index = new Uint32Array(quads.length * 6);
    quads.forEach((q, k) => {
      q.corners.forEach(([x, y, z, u, v], c) => {
        const o = (k * 4 + c) * 3;
        position.set([x, y, z], o);
        normal.set(q.normal, o);
        color.set([q.glow, q.glow, q.glow], o);
        uvs.set([u, v], (k * 4 + c) * 2);
      });
      index.set([0, 1, 2, 0, 2, 3].map((i) => k * 4 + i), k * 6);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(normal, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
    g.setAttribute('color', new THREE.BufferAttribute(color, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    g.computeBoundingSphere();
    const material = new THREE.MeshStandardNodeMaterial({ map: atlas, alphaTest: 0.5, roughness: 0.45, metalness: 0.1 });
    material.emissiveNode = texture(atlas, uv()).rgb.mul(vertexColor().r).mul(this.night);
    const mesh = new THREE.Mesh(g, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.disposables.push(g, material, atlas);
    if (blades.length) this.addBladeBacking(blades);
    return g;
  }

  /** A dark painted-metal panel behind each blade's letters, so the sign reads by day too. */
  private addBladeBacking(blades: SignPose[]): void {
    const parts: THREE.BufferGeometry[] = blades.map((p) => {
      const box = new THREE.BoxGeometry(0.12, p.h + 0.4, p.w + 0.3);
      box.translate(0, 0, (p.w + 0.3) / 2 - 0.15);
      box.rotateY(p.yaw);
      box.translate(p.x, p.y, p.z);
      return box;
    });
    const g = mergeBoxes(parts);
    const material = new THREE.MeshStandardNodeMaterial({ color: 0x1c2326, roughness: 0.5, metalness: 0.4 });
    const mesh = new THREE.Mesh(g, material);
    mesh.name = 'signs:blade-backing';
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.disposables.push(g, material);
  }

  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

function key(p: SignPose): string {
  return `${p.text.toUpperCase()}\u0000${hexCss(p.paint)}`;
}

function unkey(k: string): [string, string] {
  return k.split('\u0000') as [string, string];
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  ctx.textBaseline = 'middle';
  if ('letterSpacing' in ctx) (ctx as CanvasRenderingContext2D & { letterSpacing: string }).letterSpacing = '6px';
  return { canvas, ctx };
}

function mergeBoxes(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  for (const p of parts) {
    const base = position.length / 3;
    position.push(...(p.getAttribute('position').array as Float32Array));
    normal.push(...(p.getAttribute('normal').array as Float32Array));
    for (const i of p.index!.array) index.push(i + base);
    p.dispose();
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
  g.setIndex(index);
  g.computeBoundingSphere();
  return g;
}
