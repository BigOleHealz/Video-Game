import { STRIP_LANDS, CAY_LANDINGS, NATURAL_ISLES, NORTH_POINT_ISLE, NORTH_POINT_LANDING, NP_PIER, northPointPier, northPointWalks, walkHalf, CUL_DE_SAC_RADIUS, GLADE_BOX, GLADE_MOUND_LAND, GLADE_STEP, GLADES_LANDS, gladeField, GladeZone, landBounds, type BlockLayout, type Land } from '@game/shared';

/** The map's palette. Water is the background, so a bay shows as the dark between the islands. */
export const MAP_COLOURS = {
  water: '#16394f',
  shore: '#235a78',
  land: '#4a574d',
  sand: '#a39b78',
  bridge: '#7d848b',
  road: '#c9ced4',
  building: '#2a3135',
  trail: '#e6d7a8',
} as const;

export interface BakedMap {
  canvas: HTMLCanvasElement;
  /** World corner of the image's top-left pixel, and image pixels per metre. */
  x0: number;
  z0: number;
  scale: number;
}

const PAD = 40;

type Area = { west: number; east: number; north: number; south: number };

/** One area of the layout drawn to its own canvas at `scale` px per metre. */
function bakeArea(layout: BlockLayout, area: Area, scale: number): BakedMap {
  const x0 = area.west - PAD;
  const z0 = area.north - PAD;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((area.east - area.west + PAD * 2) * scale);
  canvas.height = Math.ceil((area.south - area.north + PAD * 2) * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, x0, z0, scale };
  ctx.fillStyle = MAP_COLOURS.water;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -z0 * scale);

  const coast = (l: Land) => {
    ctx.beginPath();
    l.outline!.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.closePath();
  };
  // A lighter band in the shallows round every shore.
  ctx.fillStyle = MAP_COLOURS.shore;
  ctx.strokeStyle = MAP_COLOURS.shore;
  for (const l of layout.lands) {
    if (!l.outline) ctx.fillRect(l.west - 3, l.north - 3, l.east - l.west + 6, l.south - l.north + 6);
    else {
      coast(l);
      ctx.lineWidth = 16;
      ctx.stroke();
    }
  }
  for (const l of layout.lands) {
    ctx.fillStyle = l.kind === 'sand' ? MAP_COLOURS.sand : l.kind === 'bridge' ? MAP_COLOURS.bridge : MAP_COLOURS.land;
    if (!l.outline) ctx.fillRect(l.west, l.north, l.east - l.west, l.south - l.north);
    else {
      // A natural island: the land, with its beach a band just inside the coast.
      coast(l);
      ctx.fillStyle = MAP_COLOURS.land;
      ctx.fill();
      ctx.save();
      ctx.clip();
      ctx.lineWidth = 18;
      ctx.strokeStyle = MAP_COLOURS.sand;
      ctx.stroke();
      ctx.restore();
    }
  }
  // The keys' walking routes (cays.ts): dashed footpaths, a loop solid-dashed and a spur finer, where the layout has the key.
  ctx.strokeStyle = MAP_COLOURS.trail;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const c of NATURAL_ISLES) {
    if (!layout.lands.some((l) => l.name === c.name)) continue;
    for (const t of c.trails) {
      ctx.lineWidth = t.kind === 'loop' ? 2.2 : 1.6;
      ctx.setLineDash(t.kind === 'loop' ? [5, 3.5] : [2.5, 3]);
      ctx.beginPath();
      t.points.forEach(([x, z], i) => (i ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);
  // North Point's walkovers and fishing pier (north-point-works.ts): timber decks, drawn as the bridges are.
  if (layout.lands.includes(NORTH_POINT_ISLE)) {
    ctx.fillStyle = MAP_COLOURS.bridge;
    for (const w of northPointWalks()) ctx.fillRect(w.west, w.z - walkHalf(w), w.east - w.west, 2 * walkHalf(w));
    const h = NP_PIER.head;
    ctx.fillRect(h.west, northPointPier().z - h.half, h.east - h.west, 2 * h.half);
  }
  ctx.fillStyle = MAP_COLOURS.road;
  for (const r of layout.roads) {
    if (r.axis === 'ns') ctx.fillRect(r.at - r.width / 2, r.from, r.width, r.to - r.from);
    else ctx.fillRect(r.from, r.at - r.width / 2, r.to - r.from, r.width);
    if (r.culDeSac) {
      const t = r.culDeSac === 'from' ? r.from + CUL_DE_SAC_RADIUS : r.to - CUL_DE_SAC_RADIUS;
      ctx.beginPath();
      ctx.arc(r.axis === 'ns' ? r.at : t, r.axis === 'ns' ? t : r.at, CUL_DE_SAC_RADIUS, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  ctx.fillStyle = MAP_COLOURS.building;
  for (const b of layout.buildings) ctx.fillRect(b.x - b.w / 2, b.z - b.d / 2, b.w, b.d);
  return { canvas, x0, z0, scale };
}

/**
 * The layout drawn once to canvases, top-down with north up: lands, roads and building footprints, straight from the
 * layout's own data so it can't drift from the world. The minimap and the full map both draw from these images.
 *
 * The city is one image; each natural island far out in the bay (Isla Larga, 4.5 km east) gets a small image of its
 * own, so the open water between doesn't cost a canvas of tens of millions of pixels (more than a phone allows).
 */
export function bakeMap(layout: BlockLayout, scale = 2): BakedMap & { tiles: BakedMap[] } {
  // Sawgrass Island's hammocks are drawn on the island's own image (bakeGlade), with its marsh and creeks.
  const isles = layout.lands.filter((l) => l.outline && !GLADES_LANDS.includes(l));
  // A key's landing jetty (cays.ts) is drawn on its key's tile, not stretching the city's image out to it.
  // The Strip (the-strip.ts) has its own tile, like an isle's.
  const core = layout.lands.filter((l) => !l.outline && !CAY_LANDINGS.includes(l) && l !== NORTH_POINT_LANDING && !STRIP_LANDS.includes(l));
  const area = core.length ? landBounds(core) : layout.bounds;
  const tiles = isles.map((l) => {
    const jetty = [...CAY_LANDINGS, NORTH_POINT_LANDING].find((j) => j.name === NATURAL_ISLES.find((c) => c.name === l.name)?.landing.name);
    const box = jetty ? landBounds([l, jetty]) : l;
    // North Point's tile reaches out over its pier's T-head.
    if (l === NORTH_POINT_ISLE) return bakeArea(layout, { west: box.west, east: Math.max(box.east, NP_PIER.head.east + 4), north: box.north, south: box.south }, scale);
    return bakeArea(layout, { west: box.west, east: box.east, north: box.north, south: box.south }, scale);
  });
  if (layout.lands.includes(GLADE_MOUND_LAND)) tiles.push(bakeGlade(layout));
  const strip = layout.lands.filter((l) => STRIP_LANDS.includes(l));
  if (strip.length) tiles.push(bakeArea(layout, landBounds(strip), scale));
  return { ...bakeArea(layout, area, scale), tiles };
}

/** Map colours of Sawgrass Island's cover. */
const GLADE_COLOURS: Record<number, [number, number, number]> = {
  [GladeZone.Mangrove]: [0x2f, 0x4a, 0x2c],
  [GladeZone.Sawgrass]: [0x8f, 0x87, 0x5a],
  [GladeZone.Cypress]: [0x48, 0x57, 0x37],
  [GladeZone.Water]: [0x23, 0x5a, 0x78],
  [GladeZone.Bank]: [0x6d, 0x63, 0x45],
};

/** The island's box on the map (its coast, islets and flats). */
const GLADE_MAP = { west: 740, east: 2260, north: -3090, south: -940 } as const;
/** Its image's pixels per metre: the island is 2 km long, so coarser than the city's. */
const GLADE_MAP_SCALE = 0.6;

/** Sawgrass Island drawn from its bed's own field: marsh, mangroves, cypress and open water, the flats, its hammocks. */
export function bakeGlade(layout: BlockLayout): BakedMap {
  const f = gladeField();
  const scale = GLADE_MAP_SCALE;
  const [x0, z0] = [GLADE_MAP.west, GLADE_MAP.north];
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((GLADE_MAP.east - GLADE_MAP.west) * scale);
  canvas.height = Math.ceil((GLADE_MAP.south - GLADE_MAP.north) * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, x0, z0, scale };
  const img = ctx.createImageData(canvas.width, canvas.height);
  const water = [0x16, 0x39, 0x4f];
  const shore = [0x23, 0x5a, 0x78];
  for (let py = 0; py < canvas.height; py++) {
    for (let px = 0; px < canvas.width; px++) {
      const x = x0 + (px + 0.5) / scale;
      const z = z0 + (py + 0.5) / scale;
      const i = Math.round((x - GLADE_BOX.west) / GLADE_STEP);
      const j = Math.round((z - GLADE_BOX.north) / GLADE_STEP);
      const k = j * f.nx + i;
      const zone = f.zones[k]!;
      const depth = -0.9 - f.heights[k]! / 100;
      const c = GLADE_COLOURS[zone] ?? (depth < 3 ? shore : water);
      const o = (py * canvas.width + px) * 4;
      img.data[o] = c[0]!;
      img.data[o + 1] = c[1]!;
      img.data[o + 2] = c[2]!;
      // Transparent over the open sea, so the image's box doesn't show on the map.
      img.data[o + 3] = zone === GladeZone.Flat && depth >= 3 ? 0 : 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -z0 * scale);
  for (const l of GLADES_LANDS) {
    if (!layout.lands.includes(l)) continue;
    ctx.beginPath();
    l.outline!.forEach(([x, z], n) => (n ? ctx.lineTo(x, z) : ctx.moveTo(x, z)));
    ctx.closePath();
    ctx.fillStyle = l === GLADE_MOUND_LAND ? MAP_COLOURS.sand : '#3d5a33';
    ctx.fill();
  }
  return { canvas, x0, z0, scale };
}

/** Frees the bitmap. */
export function disposeBake(b: BakedMap & { tiles?: BakedMap[] }): void {
  b.canvas.width = b.canvas.height = 0;
  for (const t of b.tiles ?? []) t.canvas.width = t.canvas.height = 0;
}
