import * as THREE from 'three/webgpu';
import { attribute, color, cos, dot, exp, float, fract, max, mix, normalWorld, positionWorld, smoothstep, texture, uv, vec2, vec3, vertexColor } from 'three/tsl';
import { checkFacade, placeFacade, placeFootprint, type FacadeRecord } from '@game/shared/miami-heroes';
import { DecoBuilder, DECO_EXTRA, DECO_SLOTS, PLAIN_ATLAS, SHOP_LIT, type DecoAtlas, type DecoPalm, type DecoPart, type DecoSignArt, type DecoSlot } from './deco-kit';
import { PALM_FAR_MODEL, PALM_MODEL } from '../props';

/**
 * Real Miami's hero hotels (docs/MIAMI-ISLAND.md MI5, docs/miami/facades.md): every facade record in
 * assets/miami/facades/*.json built by the Deco kit on its real footprint, all heroes merged into one mesh per material
 * (8 draws for every hero, plus the palms: two on Low). Part of MiamiView's lazy chunk: built near Miami, freed with it.
 *
 * Adding a hero is adding its JSON (and its id to MIAMI_HEROES, then `pnpm --filter @game/miami hero-footprints`): no
 * code change. The records and the heroes' footprints (assets/miami/hero-footprints.json) are bundled into this chunk.
 * Both are in packet-local metres as shipped; the build places each (placeFacade, placeFootprint) and works in the world.
 *
 * Neon is emissive, never a light. By day the tubes read as coloured glass and signs as painted channel letters; at night
 * they glow in their own colour, with additive halo cards on every tier (and bloom on Medium and High). A share of windows light up at night (the record's litShare), the ground
 * floor's café or bar glows, and light pools under canopies and porches.
 */

/** A hero's footprint as hero-footprints.json has it (buildings.json's, copied; packet-local until placed). */
export interface HeroFootprint {
  id: string;
  outline: [number, number][];
  roofM: number;
}

/** What the view borrows from the city kit (kit/kit-view.ts `Kit`): its surfaces and its night uniform. Not ours to free. */
export interface DecoKitSource {
  material(name: string): THREE.Material;
  readonly night: THREE.UniformNode<'float', number>;
}

/** Where the palm model comes from (the AssetLibrary: models are shared, never ours to free). */
export interface DecoModelSource {
  has(id: string): boolean;
  gltf(id: string, lod?: number): Promise<{ scene: THREE.Object3D }>;
}

export interface DecoContext {
  kit: DecoKitSource;
  /** The game's models (for the site's palms: the city's own palm). Absent: no palms. */
  models?: DecoModelSource | null;
  /** The quality tier (the settings object's): Low gets halo cards (no bloom) and drops detail past 150 m. */
  tier: 'low' | 'medium' | 'high';
  bloom: boolean;
  /**
   * Builds an object's shaders off the frame (the renderer's compileAsync against the world scene and camera): the
   * heroes' meshes join the scene only after it, so their first draw doesn't compile them. Absent (tests): they join at once.
   */
  compile?: (object: THREE.Object3D) => Promise<unknown>;
}

export interface DecoHeroesOptions {
  /** Records to build, as shipped: packet-local (default: every assets/miami/facades/*.json). */
  records?: readonly FacadeRecord[];
  /** Footprints by id, as shipped: packet-local (default: assets/miami/hero-footprints.json). */
  footprints?: (ids: readonly string[]) => Promise<Map<string, HeroFootprint>>;
  groundY?: (x: number, z: number) => number;
  /** Paints signs on a canvas (default when there's a DOM). Off: a plain stand-in texture (tests). */
  canvas?: boolean;
  /** Waits between heroes so a build never holds one frame long (default: a macrotask). */
  pause?: () => Promise<void>;
}

/**
 * Every facade record shipped (assets/miami/facades/<key>.json), bundled into this lazy chunk. In dev only, records
 * set on `window.__decoRecords` before the page loads replace (by key) or join them: the screenshot script
 * (tools/miami/deco-shots.mjs --record) previews a record that isn't in the folder yet.
 */
export function loadFacadeRecords(): FacadeRecord[] {
  const mods = import.meta.glob<FacadeRecord>('../../../../assets/miami/facades/*.json', { eager: true, import: 'default' });
  const records = Object.keys(mods)
    .sort()
    .map((k) => mods[k]!);
  const extra = import.meta.env.DEV ? (globalThis as { __decoRecords?: FacadeRecord[] }).__decoRecords : undefined;
  if (!Array.isArray(extra)) return records;
  const keys = new Set(extra.map((r) => r.key));
  const ids = new Set(extra.map((r) => r.buildingId));
  return [...records.filter((r) => !keys.has(r.key) && !ids.has(r.buildingId)), ...extra];
}

/**
 * The hero footprints (assets/miami/hero-footprints.json: each MIAMI_HEROES id's outline and roof, about 1 KB, written
 * from buildings.json by tools/miami/src/hero-footprints.ts), bundled into this lazy chunk. Not buildings.json itself: as
 * a module it would stay in the heap (3.4 MB of JSON) after Miami is freed.
 */
const HERO_FOOTPRINTS = import.meta.glob<{ items: HeroFootprint[] }>('../../../../assets/miami/hero-footprints.json', { eager: true, import: 'default' });

/** The hero footprints by id (those of `ids` in hero-footprints.json), as shipped (packet-local metres). */
export function loadHeroFootprints(ids: readonly string[]): Promise<Map<string, HeroFootprint>> {
  const doc = Object.values(HERO_FOOTPRINTS)[0];
  const out = new Map<string, HeroFootprint>();
  const want = new Set(ids);
  for (const b of doc?.items ?? []) if (want.has(b.id)) out.set(b.id, { id: b.id, outline: b.outline, roofM: b.roofM });
  return Promise.resolve(out);
}

/** Detail (frames, rails, furniture, rooftop units) drawn within this far of a hero (m). */
const DETAIL_RANGE = { low: 150, medium: 300, high: 450 } as const;
const ATLAS = 1024;

/** Atlas items that are not signs: the white patch, the bar, the spot and a blank cell (a dropped sign maps there). */
const FIXED_ITEMS = 4;
/** The smallest the signs are shrunk to before one is dropped instead. */
const MIN_SIGN_SCALE = 0.3;

/**
 * How an atlas's items were placed: a rect per item in atlas pixels (x, y, w, h as placed; null: dropped), whether it
 * was turned a quarter (a tall sign lies on its side, so the fins' long strips pack as rows), and the signs' scale.
 */
export interface AtlasLayout {
  rects: ([number, number, number, number] | null)[];
  turned: boolean[];
  scale: number;
  /** Items that didn't fit even at MIN_SIGN_SCALE (their signs are left out). */
  dropped: number[];
}

/**
 * The sign atlas: a white patch for tubes, a soft bar and spot for halos and light pools, and each sign's lettering.
 * One 1024 px canvas texture for every hero. Signs are collected while the heroes build (each gets a provisional uv
 * rect: u in [2 id, 2 id + 1]), then packed largest first and painted, and the neon and halo uvs remapped (`remap`).
 * A tall sign (a fin's) is packed on its side. If they don't fit they are all shrunk (to MIN_SIGN_SCALE at most); a sign that still doesn't fit is left out (its
 * quads map to a blank cell and the alpha test drops them) and named in `dropped`, so one sign too many never costs the
 * other heroes theirs.
 */
export class SignAtlas implements DecoAtlas {
  readonly white: [number, number] = [0.5, 0.5];
  readonly bar: [number, number, number, number] = [2, 0, 3, 1];
  readonly spot: [number, number, number, number] = [4, 0, 5, 1];
  private readonly items: { w: number; h: number; text?: string; paint: (g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number) => void }[] = [];
  /** Signs already asked for, by art and size (a fin's two flanks share one). */
  private readonly ids = new Map<string, number>();
  /** Final uv rect per item, once laid out, and whether it lies on its side. */
  private rects: [number, number, number, number][] = [];
  private turned: boolean[] = [];
  /** The signs left out (their text), once laid out. */
  readonly dropped: string[] = [];

  constructor(private readonly size = ATLAS) {
    // Big enough that the tubes' texel stays white (and opaque) down the mip chain.
    this.items.push({
      w: 32,
      h: 32,
      paint: (g, x, y, w, h) => {
        g.fillStyle = '#fff';
        g.fillRect(x, y, w, h);
      },
    });
    this.items.push({ w: 256, h: 64, paint: (g, x, y) => paintBar(g, x, y) });
    this.items.push({ w: 128, h: 128, paint: (g, x, y) => paintSpot(g, x, y) });
    // Left transparent.
    this.items.push({ w: 8, h: 8, paint: () => {} });
  }

  /** Signs asked for so far. */
  get signs(): number {
    return this.items.length - FIXED_ITEMS;
  }

  sign(art: DecoSignArt, wM: number, hM: number): [number, number, number, number] {
    // About 90 px a metre, no side over 960 px.
    let pw = Math.max(16, wM * 90);
    let ph = Math.max(16, hM * 90);
    const k = Math.min(1, 960 / Math.max(pw, ph));
    pw = Math.round(pw * k);
    ph = Math.round(ph * k);
    const key = `${art.text}|${art.colour}|${art.style}|${art.glow}|${art.vertical}|${art.panel}|${art.day}|${pw}x${ph}`;
    let id = this.ids.get(key);
    if (id === undefined) {
      id = this.items.length;
      this.ids.set(key, id);
      this.items.push({ w: pw, h: ph, text: art.text, paint: (g, x, y, w, h) => paintSign(g, art, x, y, w, h) });
    }
    return [2 * id, 0, 2 * id + 1, 1];
  }

  /** Places every item (no canvas needed): see the class comment. Sets the uv rects `remap` uses. */
  layout(): AtlasLayout {
    const out = layoutAtlas(this.items.map((it) => [it.w, it.h]), FIXED_ITEMS, this.size);
    const blank = out.rects[FIXED_ITEMS - 1]!;
    const S = this.size;
    this.rects = out.rects.map((r) => {
      const [x, y, w, h] = r ?? blank;
      // Inset half a texel so filtering never reaches the neighbour.
      return [(x + 0.5) / S, 1 - (y + h - 0.5) / S, (x + w - 0.5) / S, 1 - (y + 0.5) / S];
    });
    this.turned = out.turned;
    this.dropped.length = 0;
    for (const i of out.dropped) this.dropped.push(this.items[i]!.text ?? `item ${i}`);
    return out;
  }

  /** Lays out and paints every item onto a new canvas. */
  bake(): HTMLCanvasElement {
    const out = this.layout();
    if (out.scale < 1) console.warn(`deco signs: atlas shrunk to ${Math.round(out.scale * 100)}%`);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = this.size;
    const g = canvas.getContext('2d')!;
    out.rects.forEach((r, i) => {
      if (!r) return;
      if (!out.turned[i]) return this.items[i]!.paint(g, r[0], r[1], r[2], r[3]);
      // On its side: the art's top runs down the rect's left edge (art (px, py) lands at (x + py, y + w - px)).
      g.save();
      g.setTransform(0, -1, 1, 0, r[0], r[1] + r[3]);
      this.items[i]!.paint(g, 0, 0, r[3], r[2]);
      g.restore();
    });
    return canvas;
  }

  /** Maps a part's provisional uvs onto the laid-out atlas. */
  remap(uvs: Float32Array): void {
    for (let i = 0; i < uvs.length; i += 2) {
      const id = Math.min(this.rects.length - 1, Math.max(0, Math.floor(uvs[i]! / 2)));
      const r = this.rects[id]!;
      const lu = uvs[i]! - 2 * id;
      const lv = uvs[i + 1]!;
      if (this.turned[id]) {
        uvs[i] = r[0] + (r[2] - r[0]) * (1 - lv);
        uvs[i + 1] = r[1] + (r[3] - r[1]) * lu;
      } else {
        uvs[i] = r[0] + (r[2] - r[0]) * lu;
        uvs[i + 1] = r[1] + (r[3] - r[1]) * lv;
      }
    }
  }
}

/**
 * Lays items (w, h px) out in a `size` square: the first `fixed` at full size, the rest (signs; a tall one on its side,
 * so the long strips stack as rows instead of fighting for the full height) shrunk together until
 * they all fit, down to MIN_SIGN_SCALE; past that the signs that still don't fit are dropped (null), largest first.
 */
export function layoutAtlas(given: readonly (readonly [number, number])[], fixed: number, size = ATLAS): AtlasLayout {
  const turned = given.map(([w, h], i) => i >= fixed && h > w);
  const sizes = given.map(([w, h], i): [number, number] => (turned[i] ? [h, w] : [w, h]));
  const big = (i: number) => Math.max(sizes[i]![0], sizes[i]![1]);
  // Largest first, the fixed items among them (put first, the spot's square split the full-width rows the fins need).
  const order = [...sizes.keys()].sort((a, b) => big(b) - big(a) || a - b);
  const at = (scale: number) => order.map((i): [number, number] => (i < fixed ? [sizes[i]![0], sizes[i]![1]] : [Math.ceil(sizes[i]![0] * scale), Math.ceil(sizes[i]![1] * scale)]));
  let scale = 1;
  for (;;) {
    const placed = packGuillotine(at(scale), size);
    if (placed.every((r) => r !== null)) return { rects: unorder(order, placed), turned, scale, dropped: [] };
    if (scale * 0.85 < MIN_SIGN_SCALE) break;
    scale *= 0.85;
  }
  // Still too many at the smallest: drop the largest sign that didn't fit (or, if only a fixed item missed, the largest
  // sign), one at a time, until the rest do.
  const smallest = new Map(at(scale).map((wh, k) => [order[k]!, wh]));
  const kept = [...order];
  for (;;) {
    const placed = packGuillotine(kept.map((i) => smallest.get(i)!), size);
    const missed = kept.filter((_, k) => placed[k] === null);
    if (!missed.length) {
      const rects: ([number, number, number, number] | null)[] = sizes.map(() => null);
      kept.forEach((i, k) => (rects[i] = placed[k]!));
      return { rects, turned, scale, dropped: order.filter((i) => !kept.includes(i)) };
    }
    // kept is in size order: the first sign is the largest.
    const victim = missed.find((i) => i >= fixed) ?? kept.find((i) => i >= fixed);
    if (victim === undefined) throw new Error('deco signs: the atlas is too small for its fixed items');
    kept.splice(kept.indexOf(victim), 1);
  }
}

function unorder<T>(order: readonly number[], placed: readonly T[]): T[] {
  const out: T[] = [];
  order.forEach((i, k) => (out[i] = placed[k]!));
  return out;
}

/** Places rects (w, h) in a `size` square with a 4 px gutter, in the order given; null for any that don't fit. */
export function packGuillotine(sizes: readonly (readonly [number, number])[], size = ATLAS): ([number, number, number, number] | null)[] {
  let free: [number, number, number, number][] = [[0, 0, size, size]];
  const out: ([number, number, number, number] | null)[] = [];
  for (const [w, h] of sizes) {
    const [gw, gh] = [w + 4, h + 4];
    let best = -1;
    let score = Infinity;
    free.forEach(([, , fw, fh], i) => {
      if (fw >= gw && fh >= gh && Math.min(fw - gw, fh - gh) < score) {
        score = Math.min(fw - gw, fh - gh);
        best = i;
      }
    });
    if (best < 0) {
      out.push(null);
      continue;
    }
    const [fx, fy, fw, fh] = free[best]!;
    free.splice(best, 1);
    // Split so the larger leftover stays whole.
    if (fw - gw > fh - gh) free.push([fx + gw, fy, fw - gw, fh], [fx, fy + gh, gw, fh - gh]);
    else free.push([fx, fy + gh, fw, fh - gh], [fx + gw, fy, fw - gw, gh]);
    free = free.filter(([, , a, b]) => a > 8 && b > 8);
    out.push([fx + 2, fy + 2, w, h]);
  }
  return out;
}

/** A soft bar: gaussian across, fading at the ends (neon tube halos). */
function paintBar(g: CanvasRenderingContext2D, x0: number, y0: number): void {
  const img = g.createImageData(256, 64);
  for (let y = 0; y < 64; y++)
    for (let x = 0; x < 256; x++) {
      const ay = Math.exp(-(((y - 31.5) / 14) ** 2));
      const ax = Math.min(1, x / 40, (255 - x) / 40);
      const v = Math.round(255 * ay * Math.max(0, ax));
      img.data.set([v, v, v, 255], (y * 256 + x) * 4);
    }
  g.putImageData(img, x0, y0);
}

/** A soft round spot with no rim (light pools, sign halos). */
function paintSpot(g: CanvasRenderingContext2D, x0: number, y0: number): void {
  const s = g.createImageData(128, 128);
  // Its radius squared (px): 64, the spot fills the square.
  const R2 = 64 * 64;
  for (let y = 0; y < 128; y++)
    for (let x = 0; x < 128; x++) {
      const r2 = ((x - 63.5) ** 2 + (y - 63.5) ** 2) / R2;
      const v = Math.round((255 * Math.max(0, Math.exp(-r2 * 4) - Math.exp(-4))) / (1 - Math.exp(-4)));
      s.data.set([v, v, v, 255], (y * 128 + x) * 4);
    }
  g.putImageData(s, x0, y0);
}

const FONT = (px: number) => `800 ${px}px "Futura", "Century Gothic", "Avenir Next", "Josefin Sans", "Trebuchet MS", sans-serif`;

/**
 * Lettering into a cell. The alpha carries what glows (neonMaterial): channel letters are painted in their day colour
 * at PAINT_ALPHA (their faces light at night), the neon tube round each letter at full alpha (it glows by day a little
 * too), and a panel at PANEL_ALPHA (never lit). What glows does so in the vertex colour: the sign's neon.
 */
function paintSign(g: CanvasRenderingContext2D, art: DecoSignArt, x: number, y: number, w: number, h: number): void {
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const paint = (hex: string) => hexRgba(hex, PAINT_ALPHA);
  if (art.style === 'panel') {
    g.fillStyle = hexRgba(art.panel, PANEL_ALPHA);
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
    g.fillStyle = paint(art.day);
    g.fillText(ch, cx, cy);
    if (art.glow > 0) {
      // The tube: the neon's own colour (opaque: it is what lights), a little paler down its middle.
      g.strokeStyle = art.colour;
      g.lineWidth = Math.max(2, px * 0.075);
      g.strokeText(ch, cx, cy);
      g.strokeStyle = mixHex(art.colour, '#ffffff', 0.35);
      g.lineWidth = Math.max(1, px * 0.025);
      g.strokeText(ch, cx, cy);
    }
  };
  if (art.vertical) {
    const letters = [...text.replace(/\s+/g, '')];
    const pitch = h / Math.max(1, letters.length);
    // As big as the widest letter allows: stacked letters fill the blade (a fin's name reads from down the street).
    g.font = FONT(100);
    const widest = Math.max(1, ...letters.map((ch) => g.measureText(ch).width));
    const px = Math.floor(Math.min((100 * w * 0.9) / widest, pitch * 0.86));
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

/** Alpha of a sign's letters' paint (lit at night as channel letters' faces) and of a panel behind them (never lit): both above the material's alpha test, below its tube mask. */
const PAINT_ALPHA = 0.8;
const PANEL_ALPHA = 0.6;

function hexRgba(hex: string, a: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

function mixHex(a: string, b: string, k: number): string {
  const [x, y] = [parseInt(a.slice(1), 16), parseInt(b.slice(1), 16)];
  const c = (sh: number) => Math.round(((x >> sh) & 255) * (1 - k) + ((y >> sh) & 255) * k);
  return `rgb(${c(16)},${c(8)},${c(0)})`;
}

/** Metres one repeat of the kit's stucco set covers (assets/materials/materials.json `stucco.tile`). */
const STUCCO_TILE = 2.5;
/** The stucco colour map's mean (linear): its grain is measured against it. */
const STUCCO_MEAN = 0.66;
/** The warm bounce's strength (a fraction of the wall's own colour). */
const BOUNCE = 0.7;
/** How much of the sky's image light a hero's wall takes (the rest of its view is street, sand and the building opposite). */
const SKY_SEEN = 0.5;
/**
 * The night's uplight wash on the stucco at the foot of a wall (a fraction of the wall's own colour, emissive): bright
 * enough that the stucco reads as floodlit paint, not dead grey, and well under the shopfronts and neon.
 */
const WASH = 0.26;

/**
 * The heroes' stucco: the city kit's stucco set (its maps, shared, not ours), tinted by the vertex colour that carries
 * the record's paint and the kit's baked shading (grime, the shadow under ledges, per-face jitter), and made to read at
 * street distance (MI5 review: by day the heroes read as flat, cool, untextured massing):
 *
 * - the grain is boosted (the set's own is about 7% and averages away in the mips by 20 m), and a second, coarse sample
 *   of the same map (one repeat in 12 m) mottles the paint the way sun and rain weather it, which survives distance;
 * - a warm bounce: Ocean Drive's sunlit pavement and sand throw warm light into the shaded fronts (the east faces are in
 *   shade from noon), where the sky's blue image light alone turned cream walls blue-grey. It is emissive by day only,
 *   strongest on faces turned down and sideways, about a tenth of the wall's own colour: no light, no shadow.
 *
 * - at night an uplight wash: Ocean Drive's fronts are floodlit from the pavement. Emissive (no light, no shadow), in
 *   each hotel's wash colour (the vertex attribute `wash`: a warm white tinted by its neon, deco-kit.ts washOf),
 *   strongest at the foot of the wall and fading up it, with a long faint tail so the upper storeys aren't dead grey;
 *   undersides (eyebrows, canopies) catch more of it, tops less, as light from below does.
 *
 * One material for every hero (the wall slot's single draw). Without the set's maps (tests, a build with no assets) it is
 * the flat tint. `ground` is the heroes' ground height (the wash fades up from it).
 */
function stuccoMaterial(base: THREE.Material, night: THREE.UniformNode<'float', number>, ground = 0): THREE.MeshStandardNodeMaterial {
  const src = base as THREE.MeshStandardNodeMaterial;
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  m.name = 'deco-stucco';
  let paint: THREE.Node<'vec3'> = vec3(1, 1, 1);
  if (src.map) {
    const fine = dot(texture(src.map, uv().div(STUCCO_TILE)).rgb, vec3(1 / 3)).div(STUCCO_MEAN);
    const coarse = dot(texture(src.map, uv().div(STUCCO_TILE * 4.8).add(vec2(0.37, 0.61))).rgb, vec3(1 / 3)).div(STUCCO_MEAN);
    // Grain at 1.25x the set's, mottling at 0.75x its contrast over 12 m; both about their mean so the paint keeps its value.
    const grain = fine.sub(1).mul(1.25).add(1);
    const mottle = coarse.sub(1).mul(0.6).add(1);
    paint = vec3(grain.mul(mottle).clamp(0.55, 1.3));
    m.colorNode = paint;
    if (src.normalMap) {
      m.normalMap = src.normalMap;
      m.normalScale.set(1.4, 1.4);
    }
  }
  // A wall on a street sees half the sky: the image light treats the lower half as more sky, so cut it (aoNode only
  // scales indirect light; the sun is untouched) and give the lower half back as the warm bounce off the pavement.
  m.aoNode = float(SKY_SEEN);
  const facing = float(0.75).sub(normalWorld.y.mul(0.25));
  const bounce = vertexColor().mul(paint).mul(color(0xffdcb0)).mul(max(facing, 0.4)).mul(float(1).sub(night)).mul(BOUNCE);
  const wash = attribute<'vec4'>('wash', 'vec4');
  const h = positionWorld.y.sub(ground).max(0);
  const fade = exp(h.div(-4)).mul(0.65).add(exp(h.div(-14)).mul(0.35));
  const below = float(1).sub(normalWorld.y.mul(0.6));
  const uplight = vertexColor().mul(paint).mul(wash.rgb).mul(wash.a).mul(fade).mul(below).mul(night).mul(WASH);
  m.emissiveNode = bounce.add(uplight);
  return m;
}

/**
 * The heroes' terrazzo and decks: the kit's tile set (maps shared) in the vertex colour, honed, taking the same share
 * of the sky's image light as the stucco and a little warm bounce, so a tan deck reads tan in the sun and the shade
 * instead of sky-blue (the kit's own room tile takes the full blue sky).
 */
function tileMaterial(base: THREE.Material, night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const src = base as THREE.MeshStandardNodeMaterial;
  const m = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, metalness: 0, map: src.map, normalMap: src.normalMap });
  m.name = 'deco-tile';
  m.aoNode = float(SKY_SEEN);
  m.emissiveNode = vertexColor().mul(color(0xffdcb0)).mul(float(1).sub(night)).mul(BOUNCE * 0.5);
  return m;
}

/**
 * Glass whose tint is the record's, lit at night the way the city kit's is (kit-view.ts): a lit room, a drawn curtain.
 * A lit ground-floor shopfront (red over 1.5: SHOP_LIT plus its glow, deco-kit.ts) is a café's interior instead: a warm
 * bulb held to SHOP_GLOW (full strength it read as a flat sheet of paper), a lit ceiling and a darker floor, pools under
 * pendant lamps along it and the dark shapes of tables and people low down, so it reads as a room seen through glass.
 */
function glassMaterial(night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const pane = vertexColor();
  const shop = pane.r.greaterThan(SHOP_LIT - 0.5);
  const lit = shop.select(pane.r.sub(SHOP_LIT), pane.r);
  const bulb = mix(color(0xffb566), color(0xcfe0ff), fract(lit.mul(13.7)).pow(3));
  const up = pane.g.clamp(0, 1);
  const across = pane.b.clamp(0, 1);
  const ceiling = mix(float(0.5), float(1.15), smoothstep(0.05, 0.95, up));
  const middle = float(1).sub(across.sub(0.5).abs().mul(0.6));
  const drawn = fract(lit.mul(29.3)).mul(0.85);
  const fromLeft = fract(lit.mul(7.1)).greaterThan(0.5);
  const curtained = fromLeft.select(across.lessThan(drawn), across.greaterThan(float(1).sub(drawn)));
  const room = ceiling.mul(middle).mul(curtained.select(float(0.3), float(1)));
  // The café: along the glass (uv x is metres along the face) pendant lamps every 2.4 m pool on a back wall that is
  // lit from above; tables, chairs and people make a broken dark band low down.
  const along = uv().x;
  const lamps = cos(along.mul((2 * Math.PI) / 2.4)).mul(0.5).add(0.5);
  const back = mix(float(0.16), float(0.62), smoothstep(0.12, 0.8, up)).add(lamps.pow(3).mul(smoothstep(0.3, 0.8, up)).mul(0.4));
  // The lamps' shades themselves: small bright patches just under the ceiling.
  const shades = lamps.pow(24).mul(smoothstep(0.7, 0.75, up)).mul(float(1).sub(smoothstep(0.8, 0.84, up))).mul(1.6);
  const ceilingBand = smoothstep(0.86, 0.96, up).mul(0.3);
  // Tables, chairs and people: a dark band low down, broken along the glass (a figure's head rises above it).
  const figure = fract(along.mul(0.83).add(lit.mul(3.1)));
  const top = mix(float(0.3), float(0.46), smoothstep(0.6, 0.66, figure).mul(float(1).sub(smoothstep(0.78, 0.84, figure))));
  const people = smoothstep(0.02, 0.08, up).mul(float(1).sub(smoothstep(top.sub(0.03), top, up))).mul(figure.greaterThan(0.4).select(float(0.6), float(0.35)));
  const cafe = back.add(ceilingBand).add(shades).mul(float(1).sub(people)).mul(float(1).sub(across.sub(0.5).abs().mul(0.3)));
  const shopBulb = mix(color(0xff9a48), color(0xffbe78), fract(along.mul(0.071)));
  const glow = shop.select(shopBulb.mul(cafe).mul(lit.min(1).mul(SHOP_GLOW)), bulb.mul(lit.mul(lit)).mul(room).mul(1.1));
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.08, metalness: 0.2 });
  const tint = attribute<'vec3'>('tint', 'vec3');
  // Darker low in the pane, where the room behind shows (blinds, furniture), lighter up it where it mirrors more sky, so
  // a window doesn't read as one flat painted blue tone.
  m.colorNode = tint.mul(mix(float(0.5), float(1.05), smoothstep(0, 0.9, up)));
  // Pale glass (glass block, frosted) is rough: a mirror-smooth pale pane flares in the sun and the moon.
  m.roughnessNode = mix(float(0.06), float(0.5), smoothstep(0.35, 0.6, tint.g));
  m.emissiveNode = glow.mul(night);
  m.name = 'deco-glass';
  return m;
}
/** The brightest a lit shopfront's interior glows (linear). */
const SHOP_GLOW = 0.6;

/**
 * Tubes and lettering. By day a tube is coloured glass and a sign its painted letters (the atlas's colours); what glows
 * is the vertex colour (the neon's), on tubes everywhere and on sign art only where the atlas's alpha marks the tube.
 * The glow is the neon's hue normalised and deepened (its brightest channel at NEON_NIGHT), so the core keeps its colour
 * through the tone mapping instead of burning white; the coloured halo cards carry the spill.
 */
function neonMaterial(atlas: THREE.Texture, night: THREE.UniformNode<'float', number>): THREE.MeshStandardNodeMaterial {
  const art = texture(atlas, uv());
  const vc = vertexColor();
  const glow = attribute<'vec2'>('glow', 'vec2');
  const onSign = glow.y;
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.3, metalness: 0, alphaTest: 0.5 });
  m.colorNode = mix(art.rgb.mul(vc), art.rgb, onSign);
  m.opacityNode = art.a;
  const hue = vc.div(max(max(vc.r, vc.g), max(vc.b, 0.001))).pow(1.5);
  // On sign art: the tube (alpha 1) and, at night, the letters' faces (lit channel letters, so a sign still reads far
  // off, where the mips blur its thin tubes into the paint); never a panel (alpha PANEL_ALPHA).
  const tube = mix(float(1), smoothstep(0.88, 0.97, art.a), onSign);
  const letter = mix(float(1), smoothstep(PANEL_ALPHA + 0.03, PAINT_ALPHA - 0.02, art.a), onSign);
  const lit = night.mul(NEON_NIGHT).mul(letter).mul(tube.mul(0.45).add(0.55)).add(tube.mul(NEON_DAY));
  m.emissiveNode = hue.mul(glow.x).mul(lit);
  m.name = 'deco-neon';
  return m;
}
/** The neon's glow at night and by day (brightest channel, linear). */
const NEON_NIGHT = 2.6;
const NEON_DAY = 0.25;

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
  if (extra && p.extra) {
    // The wall's wash is colour and strength in 0..1: a byte each (a quarter of the floats).
    const data = extra.unorm8 ? Uint8Array.from(p.extra, (v) => Math.round(Math.min(1, Math.max(0, v)) * 255)) : p.extra;
    g.setAttribute(extra.name, new THREE.BufferAttribute(data, extra.size, !!extra.unorm8));
  }
  g.setIndex(new THREE.BufferAttribute(p.index, 1));
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Slots that cast shadows (the masonry and the solid furniture; not glass, neon, halos or water). */
const CASTS = new Set<DecoSlot>(['wall', 'metal', 'paint', 'tile']);

export class DecoHeroesView {
  readonly group = new THREE.Group();
  /** Resolves when every hero is built (or the view was disposed first). */
  readonly ready: Promise<void>;
  private readonly owned: { dispose(): void }[] = [];
  private readonly meshes = new Map<DecoSlot, { mesh: THREE.Mesh; base: number; all: number }>();
  /** The site's palms: one instanced mesh per sub-mesh of the game's palm model. */
  private readonly palms: THREE.InstancedMesh[] = [];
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
    /** The lowest ground under the heroes (the night wash fades up from it). */
    let ground = opts.groundY ? Infinity : 0;
    for (const shipped of records) {
      const local = footprints.get(shipped.buildingId);
      if (!local) {
        this.problems.push(`${shipped.key}: footprint ${shipped.buildingId} not found`);
        continue;
      }
      const [r, fp] = [placeFacade(shipped), placeFootprint(local)];
      const errs = checkFacade(r, fp.outline, fp.roofM);
      if (errs.length) this.problems.push(...errs);
      // A face at a time, pausing whenever a slice has run 6 ms, so no frame waits on a whole hotel.
      let slice = performance.now();
      const steps = builder.addSteps(r, fp.outline, { atlas: atlas ?? PLAIN_ATLAS, halos: true, haloGain: this.ctx.bloom ? 0.6 : 1, ...(opts.groundY ? { groundY: opts.groundY } : {}) });
      while (!steps.next().done) {
        if (performance.now() - slice < 6) continue;
        await pause();
        if (this.disposed) return;
        slice = performance.now();
      }
      if (opts.groundY) for (const [x, z] of fp.outline) ground = Math.min(ground, opts.groundY(x, z));
      const c = fp.outline.reduce((s, [x, z]) => [s[0] + x / fp.outline.length, s[1] + z / fp.outline.length], [0, 0]);
      this.centres.push([c[0]!, c[1]!]);
      this.heroes++;
      await pause();
      if (this.disposed) return;
    }
    // The rest (merging, the sign atlas, buffers, the materials' first compile) is split by pauses too, and the meshes
    // join the scene only once their shaders are built (ctx.compile), so Miami coming into range never holds a frame.
    await pause();
    if (this.disposed) return;
    const parts = builder.finish();
    let tex: THREE.Texture;
    if (atlas) {
      tex = new THREE.CanvasTexture(atlas.bake());
      for (const text of atlas.dropped) this.problems.push(`sign "${text}" left out: no room in the sign atlas`);
      for (const slot of ['neon', 'halo'] as const) {
        const p = parts.get(slot);
        if (p) atlas.remap(p.uv);
      }
    } else tex = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    tex.needsUpdate = true;
    this.owned.push(tex);
    if (this.problems.length) console.warn('Miami heroes:', this.problems.join('; '));
    await pause();
    if (this.disposed) return;
    if (!Number.isFinite(ground)) ground = 0;
    const kit = this.ctx.kit;
    const own = <M extends THREE.Material>(m: M): M => {
      this.owned.push(m);
      return m;
    };
    const materials: Record<DecoSlot, () => THREE.Material> = {
      wall: () => own(stuccoMaterial(kit.material('stucco'), kit.night, ground)),
      glass: () => own(glassMaterial(kit.night)),
      metal: () => kit.material('metal'),
      tile: () => own(tileMaterial(kit.material('tile'), kit.night)),
      paint: () => kit.material('paint'),
      neon: () => own(neonMaterial(tex, kit.night)),
      halo: () => own(haloMaterial(tex, kit.night)),
      water: () => own(waterMaterial(kit.night)),
    };
    const holder = new THREE.Group();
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
      holder.add(mesh);
    }
    if (this.ctx.compile) {
      await this.ctx.compile(holder).catch((e: unknown) => console.warn('Miami heroes warm-up failed', e));
      if (this.disposed) return;
    }
    for (const { mesh } of this.meshes.values()) this.group.add(mesh);
    this.setDetail(this.detail);
    if (builder.palms.length && this.ctx.models) await this.plantPalms(builder.palms, this.ctx.models);
  }

  /**
   * The site's palms, from the game's own palm (props.ts: the street palm; on Low its lighter cut, trunk and fronds
   * only): one instanced mesh per sub-mesh it draws. The model is the library's, shared: only the instances are ours.
   */
  private async plantPalms(palms: DecoPalm[], models: DecoModelSource): Promise<void> {
    const low = this.ctx.tier === 'low';
    const id = low && models.has(PALM_FAR_MODEL) ? PALM_FAR_MODEL : PALM_MODEL;
    if (!models.has(id)) return;
    const gltf = await models.gltf(id).catch(() => null);
    if (!gltf || this.disposed) return;
    gltf.scene.updateMatrixWorld(true);
    const height = new THREE.Box3().setFromObject(gltf.scene).getSize(new THREE.Vector3()).y || 1;
    const subs: THREE.Mesh[] = [];
    gltf.scene.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) subs.push(o as THREE.Mesh);
    });
    // Low draws two parts, so the palms cost two draws: the fronds (the most triangles) and the trunk (the tallest of
    // the rest; the small parts are the leaf bases and coconuts).
    let parts = subs;
    if (low && subs.length > 2) {
      const fronds = subs.reduce((a, b) => ((b.geometry.index?.count ?? 0) > (a.geometry.index?.count ?? 0) ? b : a));
      const tall = (m: THREE.Mesh) => new THREE.Box3().setFromObject(m).getSize(new THREE.Vector3()).y;
      const trunk = subs.filter((m) => m !== fronds).reduce((a, b) => (tall(b) > tall(a) ? b : a));
      parts = [fronds, trunk];
    }
    const place = new THREE.Matrix4();
    const turn = new THREE.Quaternion();
    const Y = new THREE.Vector3(0, 1, 0);
    for (const src of parts) {
      const inst = new THREE.InstancedMesh(src.geometry, src.material, palms.length);
      inst.name = `miami-heroes:palm-${src.name}`;
      palms.forEach((p, i) => {
        const k = p.h / height;
        place.compose(new THREE.Vector3(p.x, p.y, p.z), turn.setFromAxisAngle(Y, p.yaw), new THREE.Vector3(k, k, k)).multiply(src.matrixWorld);
        inst.setMatrixAt(i, place);
      });
      inst.instanceMatrix.needsUpdate = true;
      inst.computeBoundingSphere();
      inst.castShadow = !low;
      inst.receiveShadow = true;
      this.palms.push(inst);
      this.group.add(inst);
    }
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

  /** Draw calls this view adds (one per slot mesh, and per palm part). */
  get drawCalls(): number {
    return this.meshes.size + this.palms.length;
  }

  dispose(): void {
    this.disposed = true;
    this.group.removeFromParent();
    for (const o of this.owned) o.dispose();
    this.owned.length = 0;
    // The palms' instance buffers are ours; their geometry and material are the model's (the library's).
    for (const p of this.palms) p.dispose();
    this.palms.length = 0;
    this.meshes.clear();
    this.group.clear();
  }
}
