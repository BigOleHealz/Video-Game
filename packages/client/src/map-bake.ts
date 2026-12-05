import { CAY_LANDINGS, CAYS, cayOf, CUL_DE_SAC_RADIUS, landBounds, type BlockLayout, type Land } from '@game/shared';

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
  for (const c of CAYS) {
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
  const isles = layout.lands.filter((l) => l.outline);
  // A key's landing jetty (cays.ts) is drawn on its key's tile, not stretching the city's image out to it.
  const core = layout.lands.filter((l) => !l.outline && !CAY_LANDINGS.includes(l));
  const area = core.length ? landBounds(core) : layout.bounds;
  const tiles = isles.map((l) => {
    const jetty = CAY_LANDINGS.find((j) => j.name === cayOf(l)?.landing.name);
    const box = jetty ? landBounds([l, jetty]) : l;
    return bakeArea(layout, { west: box.west, east: box.east, north: box.north, south: box.south }, scale);
  });
  return { ...bakeArea(layout, area, scale), tiles };
}

/** Frees the bitmap. */
export function disposeBake(b: BakedMap & { tiles?: BakedMap[] }): void {
  b.canvas.width = b.canvas.height = 0;
  for (const t of b.tiles ?? []) t.canvas.width = t.canvas.height = 0;
}
