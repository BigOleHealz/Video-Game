import * as THREE from 'three/webgpu';
import { attribute, color, float, fract, mix, smoothstep, texture, uv, vertexColor } from 'three/tsl';
import { checkFacade, type FacadeRecord } from '@game/shared';
import { DecoBuilder, DECO_EXTRA, DECO_SLOTS, PLAIN_ATLAS, type DecoAtlas, type DecoPart, type DecoSignArt, type DecoSlot } from './deco-kit';

/**
 * Real Miami's hero hotels (docs/MIAMI-ISLAND.md MI5, docs/miami/facades.md): every facade record in
 * assets/miami/facades/*.json built by the Deco kit on its real footprint, all heroes merged into one mesh per material
 * (about 8 draws for every hero on Low). Part of MiamiView's lazy chunk: built near Miami, freed with it.
 *
 * Adding a hero is adding its JSON (and its id to MIAMI_HEROES): no code change. The records are bundled into this
 * chunk; the footprints come from buildings.json, imported lazily here (its own chunk, fetched only near Miami).
 *
 * Neon is emissive, never a light. By day the tubes read as coloured glass; at night Medium and High get their glow from
 * bloom and Low from additive halo cards. A share of windows light up at night (the record's litShare), the ground
 * floor's café or bar glows, and light pools under canopies and porches.
 */

/** A footprint as buildings.json has it. */
export interface HeroFootprint {
  id: string;
  outline: [number, number][];
  roofM: number;
}

/** What the view borrows from the city kit (kit/kit-view.ts `Kit`): its surfaces and its night uniform. Not ours to free. */
export interface DecoKitSource {
  material(name: string): THREE.Material;
  roomMaterial(name: 'plaster' | 'tile'): THREE.Material;
  readonly night: THREE.UniformNode<'float', number>;
}

export interface DecoContext {
  kit: DecoKitSource;
  /** The quality tier (the settings object's): Low gets halo cards (no bloom) and drops detail past 150 m. */
  tier: 'low' | 'medium' | 'high';
  bloom: boolean;
}

export interface DecoHeroesOptions {
  /** Records to build (default: every assets/miami/facades/*.json). */
  records?: readonly FacadeRecord[];
  /** Footprints by id (default: the lazily imported buildings.json). */
  footprints?: (ids: readonly string[]) => Promise<Map<string, HeroFootprint>>;
  groundY?: (x: number, z: number) => number;
  /** Paints signs on a canvas (default when there's a DOM). Off: a plain stand-in texture (tests). */
  canvas?: boolean;
  /** Waits between heroes so a build never holds one frame long (default: a macrotask). */
  pause?: () => Promise<void>;
}

/** Every facade record shipped (assets/miami/facades/<key>.json), bundled into this lazy chunk. */
export function loadFacadeRecords(): FacadeRecord[] {
  const mods = import.meta.glob<FacadeRecord>('../../../../assets/miami/facades/*.json', { eager: true, import: 'default' });
  return Object.keys(mods)
    .sort()
    .map((k) => mods[k]!);
}

const BUILDINGS = import.meta.glob<{ items: HeroFootprint[] }>('../../../../assets/miami/buildings.json', { import: 'default' });

/** The hero footprints from buildings.json (imported on first use; its chunk is fetched only near Miami). */
export async function loadHeroFootprints(ids: readonly string[]): Promise<Map<string, HeroFootprint>> {
  const load = Object.values(BUILDINGS)[0];
  const out = new Map<string, HeroFootprint>();
  if (!load) return out;
  const doc = await load();
  const want = new Set(ids);
  for (const b of doc.items) if (want.has(b.id)) out.set(b.id, { id: b.id, outline: b.outline, roofM: b.roofM });
  return out;
}

/** Detail (frames, rails, furniture, rooftop units) drawn within this far of a hero (m). */
const DETAIL_RANGE = { low: 150, medium: 300, high: 450 } as const;
const ATLAS = 1024;

/**
 * The sign atlas: a white texel for tubes, a soft bar and spot for halos and light pools, and each sign's lettering
 * shelf-packed in. One 1024 px canvas texture for every hero.
 */
class SignAtlas implements DecoAtlas {
  readonly white: [number, number] = [4 / ATLAS, 1 - 4 / ATLAS];
  readonly bar: [number, number, number, number];
  readonly spot: [number, number, number, number];
  private x = 0;
  private y = 0;
  private row = 0;
  private readonly g: CanvasRenderingContext2D;
  readonly canvas: HTMLCanvasElement;

  constructor() {
    this.canvas = document.createElement('canvas');
    this.canvas.width = this.canvas.height = ATLAS;
    this.g = this.canvas.getContext('2d')!;
    const g = this.g;
    g.fillStyle = '#fff';
    g.fillRect(0, 0, 8, 8);
    // A soft bar: gaussian across, fading at the ends.
    const bar = this.alloc(256, 64, 8)!;
    const img = g.createImageData(256, 64);
    for (let y = 0; y < 64; y++)
      for (let x = 0; x < 256; x++) {
        const ay = Math.exp(-(((y - 31.5) / 14) ** 2));
        const ax = Math.min(1, x / 40, (255 - x) / 40);
        const v = Math.round(255 * ay * Math.max(0, ax));
        img.data.set([v, v, v, 255], (y * 256 + x) * 4);
      }
    g.putImageData(img, bar[0], bar[1]);
    this.bar = this.rect(bar[0] + 1, bar[1] + 1, 254, 62);
    const spot = this.alloc(128, 128, 0)!;
    const s = g.createImageData(128, 128);
    for (let y = 0; y < 128; y++)
      for (let x = 0; x < 128; x++) {
        const r2 = ((x - 63.5) ** 2 + (y - 63.5) ** 2) / 64 ** 2;
        const v = Math.round((255 * Math.max(0, Math.exp(-r2 * 4) - Math.exp(-4))) / (1 - Math.exp(-4)));
        s.data.set([v, v, v, 255], (y * 128 + x) * 4);
      }
    g.putImageData(s, spot[0], spot[1]);
    this.spot = this.rect(spot[0] + 1, spot[1] + 1, 126, 126);
  }

  /** A uv rect for a pixel rect (v up). */
  private rect(x: number, y: number, w: number, h: number): [number, number, number, number] {
    return [x / ATLAS, 1 - (y + h) / ATLAS, (x + w) / ATLAS, 1 - y / ATLAS];
  }

  /** Shelf packing with a 4 px gutter; null when full. */
  private alloc(w: number, h: number, minX = 0): [number, number] | null {
    if (this.x === 0) this.x = minX;
    if (this.x + w > ATLAS) {
      this.x = 0;
      this.y += this.row + 4;
      this.row = 0;
    }
    if (this.y + h > ATLAS) return null;
    const at: [number, number] = [this.x, this.y];
    this.x += w + 4;
    this.row = Math.max(this.row, h);
    return at;
  }

  sign(art: DecoSignArt, wM: number, hM: number): [number, number, number, number] {
    // About 90 px a metre, no side over 1000 px.
    let pw = Math.max(16, wM * 90);
    let ph = Math.max(16, hM * 90);
    const k = Math.min(1, 1000 / Math.max(pw, ph));
    pw = Math.round(pw * k);
    ph = Math.round(ph * k);
    const at = this.alloc(pw, ph);
    if (!at) {
      console.warn(`deco signs: atlas full, "${art.text}" drawn blank`);
      return [this.white[0], this.white[1], this.white[0], this.white[1]];
    }
    paintSign(this.g, art, at[0], at[1], pw, ph);
    return this.rect(at[0], at[1], pw, ph);
  }
}

const FONT = (px: number) => `800 ${px}px "Futura", "Century Gothic", "Avenir Next", "Josefin Sans", "Trebuchet MS", sans-serif`;

/** Lettering into a cell: channel letters (a darker face with a neon tube and hot core when lit), or on a panel. */
function paintSign(g: CanvasRenderingContext2D, art: DecoSignArt, x: number, y: number, w: number, h: number): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  if (art.style === 'panel') {
    g.fillStyle = art.panel;
    g.fillRect(x, y, w, h);
  }
  const text = art.text.toUpperCase();
  const glyph = (ch: string, cx: number, cy: number, px: number, maxW: number) => {
    g.font = FONT(px);
    const m = g.measureText(ch).width;
    if (m > maxW) {
      px = Math.floor((px * maxW) / m);
      g.font = FONT(px);
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    if (art.glow > 0) {
      // The tube: its colour, then a pale hot core.
      g.fillStyle = shadeHex(art.colour, art.style === 'panel' ? 1 : 0.55);
      g.fillText(ch, cx, cy);
      g.strokeStyle = art.colour;
      g.lineWidth = Math.max(2, px * 0.09);
      g.strokeText(ch, cx, cy);
      g.strokeStyle = 'rgba(255,246,250,0.95)';
      g.lineWidth = Math.max(1, px * 0.03);
      g.strokeText(ch, cx, cy);
    } else {
      g.fillStyle = art.colour;
      g.fillText(ch, cx, cy);
    }
  };
  if (art.vertical) {
    const letters = [...text.replace(/\s+/g, '')];
    const pitch = h / Math.max(1, letters.length);
    const px = Math.floor(Math.min(w * 0.8, pitch * 0.86));
    letters.forEach((ch, i) => glyph(ch, x + w / 2, y + pitch * (i + 0.5), px, w * 0.9));
  } else {
    g.font = FONT(100);
    g.letterSpacing = '4px';
    const m = g.measureText(text).width;
    const px = Math.floor(Math.min(h * 0.78, (100 * w * 0.92) / Math.max(1, m)));
    glyph(text, x + w / 2, y + h / 2 + px * 0.04, px, w * 0.94);
    g.letterSpacing = '0px';
  }
  g.restore();
}

function shadeHex(hex: string, k: number): string {
  const n = parseInt(hex.slice(1), 16);
  const c = (s: number) => Math.round(((n >> s) & 255) * k);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

/** Glass whose tint is the record's, lit at night the way the city kit's is (kit-view.ts): a lit room, a drawn curtain. */
function glassMaterial(night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const pane = vertexColor();
  const lit = pane.r;
  const bulb = mix(color(0xffb566), color(0xcfe0ff), fract(lit.mul(13.7)).pow(3));
  const up = pane.g.clamp(0, 1);
  const across = pane.b.clamp(0, 1);
  const ceiling = mix(float(0.5), float(1.15), smoothstep(0.05, 0.95, up));
  const middle = float(1).sub(across.sub(0.5).abs().mul(0.6));
  const drawn = fract(lit.mul(29.3)).mul(0.85);
  const fromLeft = fract(lit.mul(7.1)).greaterThan(0.5);
  const curtained = fromLeft.select(across.lessThan(drawn), across.greaterThan(float(1).sub(drawn)));
  const room = ceiling.mul(middle).mul(curtained.select(float(0.3), float(1)));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.06, metalness: 0.35 });
  m.colorNode = attribute<'vec3'>('tint', 'vec3');
  m.emissiveNode = bulb.mul(lit.mul(lit)).mul(room).mul(night).mul(1.1);
  m.name = 'deco-glass';
  return m;
}

/** Tubes and lettering: the atlas times the vertex colour, glowing a little by day and hard at night. */
function neonMaterial(atlas: THREE.Texture, night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const art = texture(atlas, uv());
  const tint = art.rgb.mul(vertexColor());
  const glow = attribute<'float'>('glow', 'float');
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0, alphaTest: 0.5, side: THREE.DoubleSide });
  m.colorNode = tint;
  m.opacityNode = art.a;
  m.emissiveNode = tint.mul(glow).mul(night.mul(3.2).add(0.6));
  m.name = 'deco-neon';
  return m;
}

function haloMaterial(atlas: THREE.Texture, night: THREE.UniformNode<'float', number>): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending });
  m.colorNode = vertexColor().mul(texture(atlas, uv()).r).mul(night);
  m.name = 'deco-halo';
  return m;
}

function waterMaterial(night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  // As the Strip's pools (strip-pools-view.ts): clear blue, lit from below after dark.
  const m = new THREE.MeshStandardNodeMaterial({ color: 0x1c86a6, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.62, depthWrite: false });
  m.emissiveNode = color(0x37c4e6).mul(night).mul(0.9);
  m.name = 'deco-water';
  return m;
}

/** A slot's geometry: position, normal, uv, colour and its extra attribute (at most five buffers, under WebGPU's 8). */
export function partGeometry(slot: DecoSlot, p: DecoPart): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(p.position, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(p.normal, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(p.color, 3));
  const extra = DECO_EXTRA[slot];
  if (extra && p.extra) g.setAttribute(extra.name, new THREE.BufferAttribute(p.extra, extra.size));
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Slots that cast shadows (the masonry and the solid furniture; not glass, neon, halos or water). */
const CASTS = new Set<DecoSlot>(['wall', 'roof', 'metal', 'paint', 'tile']);

export class DecoHeroesView {
  readonly group = new THREE.Group();
  /** Resolves when every hero is built (or the view was disposed first). */
  readonly ready: Promise<void>;
  private readonly owned: { dispose(): void }[] = [];
  private readonly meshes = new Map<DecoSlot, { mesh: THREE.Mesh; base: number; all: number }>();
  /** Hero centres in x/z, for the detail range. */
  private centres: [number, number][] = [];
  private detail = true;
  private disposed = false;
  /** Problems found building (bad records, missing footprints), for tests and the console. */
  readonly problems: string[] = [];
  triangles = 0;
  heroes = 0;

  constructor(
    private readonly ctx: DecoContext,
    opts: DecoHeroesOptions = {},
  ) {
    this.group.name = 'miami-heroes';
    this.ready = this.build(opts).catch((e: unknown) => {
      console.warn('Miami heroes failed to build', e);
    });
  }

  private async build(opts: DecoHeroesOptions): Promise<void> {
    const records = opts.records ?? loadFacadeRecords();
    if (!records.length) return;
    const footprints = await (opts.footprints ?? loadHeroFootprints)(records.map((r) => r.buildingId));
    if (this.disposed) return;
    const pause = opts.pause ?? (() => new Promise<void>((r) => setTimeout(r, 0)));
    const useCanvas = opts.canvas ?? typeof document !== 'undefined';
    const atlas = useCanvas ? new SignAtlas() : null;
    const builder = new DecoBuilder();
    for (const r of records) {
      const fp = footprints.get(r.buildingId);
      if (!fp) {
        this.problems.push(`${r.key}: footprint ${r.buildingId} not found`);
        continue;
      }
      const errs = checkFacade(r, fp.outline, fp.roofM);
      if (errs.length) this.problems.push(...errs);
      builder.add(r, fp.outline, { atlas: atlas ?? PLAIN_ATLAS, halos: !this.ctx.bloom, ...(opts.groundY ? { groundY: opts.groundY } : {}) });
      const c = fp.outline.reduce((s, [x, z]) => [s[0] + x / fp.outline.length, s[1] + z / fp.outline.length], [0, 0]);
      this.centres.push([c[0]!, c[1]!]);
      this.heroes++;
      await pause();
      if (this.disposed) return;
    }
    if (this.problems.length) console.warn('Miami heroes:', this.problems.join('; '));
    const parts = builder.finish();
    const tex = atlas ? new THREE.CanvasTexture(atlas.canvas) : new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this.owned.push(tex);
    const kit = this.ctx.kit;
    const own = <M extends THREE.Material>(m: M): M => {
      this.owned.push(m);
      return m;
    };
    const materials: Record<DecoSlot, () => THREE.Material> = {
      wall: () => kit.material('stucco'),
      roof: () => kit.material('roof'),
      glass: () => own(glassMaterial(kit.night)),
      metal: () => kit.material('metal'),
      tile: () => kit.roomMaterial('tile'),
      paint: () => kit.material('paint'),
      neon: () => own(neonMaterial(tex, kit.night)),
      halo: () => own(haloMaterial(tex, kit.night)),
      water: () => own(waterMaterial(kit.night)),
    };
    for (const slot of DECO_SLOTS) {
      const p = parts.get(slot);
      if (!p) continue;
      const geo = partGeometry(slot, p);
      this.owned.push(geo);
      const mesh = new THREE.Mesh(geo, materials[slot]());
      mesh.name = `miami-heroes:${slot}`;
      mesh.castShadow = CASTS.has(slot);
      mesh.receiveShadow = slot !== 'halo' && slot !== 'neon';
      mesh.matrixAutoUpdate = false;
      if (slot === 'halo') mesh.renderOrder = 3;
      if (slot === 'water') mesh.renderOrder = 1;
      this.meshes.set(slot, { mesh, base: p.baseCount, all: p.index.length });
      this.triangles += p.index.length / 3;
      this.group.add(mesh);
    }
    this.setDetail(this.detail);
  }

  private setDetail(on: boolean): void {
    this.detail = on;
    for (const m of this.meshes.values()) m.mesh.geometry.setDrawRange(0, on ? m.all : m.base);
  }

  /** Per frame (cheap): detail on within the tier's range of any hero. */
  update(camX: number, camZ: number): void {
    if (!this.centres.length) return;
    const range = DETAIL_RANGE[this.ctx.tier];
    let near = Infinity;
    for (const [x, z] of this.centres) near = Math.min(near, Math.hypot(x - camX, z - camZ));
    const want = near < range;
    if (want !== this.detail) this.setDetail(want);
  }

  /** Draw calls this view adds (one per slot mesh). */
  get drawCalls(): number {
    return this.meshes.size;
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    this.meshes.clear();
    this.group.clear();
  }
}
