import { CUL_DE_SAC_RADIUS, type BlockLayout, type Land } from '@game/shared';

/** The map's palette. Water is the background, so a bay shows as the dark between the islands. */
export const MAP_COLOURS = {
  water: '#16394f',
  shore: '#235a78',
  land: '#4a574d',
  sand: '#a39b78',
  bridge: '#7d848b',
  road: '#c9ced4',
  building: '#2a3135',
} as const;

export interface BakedMap {
  canvas: HTMLCanvasElement;
  /** World corner of the image's top-left pixel, and image pixels per metre. */
  x0: number;
  z0: number;
  scale: number;
}

const PAD = 40;

function coastPath(ctx: CanvasRenderingContext2D, land: Land): void {
  const vertices = land.coast!.vertices;
  ctx.beginPath();
  ctx.moveTo(vertices[0]!.x, vertices[0]!.z);
  for (let i = 1; i < vertices.length; i++) ctx.lineTo(vertices[i]!.x, vertices[i]!.z);
  ctx.closePath();
}

/**
 * The layout drawn once to a canvas, top-down with north up: lands, roads and building footprints, straight from
 * the layout's own data so it can't drift from the world. The minimap and the full map both draw from this image.
 */
export function bakeMap(layout: BlockLayout, scale = 2): BakedMap {
  const { west, east, north, south } = layout.bounds;
  const x0 = west - PAD;
  const z0 = north - PAD;
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil((east - west + PAD * 2) * scale);
  canvas.height = Math.ceil((south - north + PAD * 2) * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return { canvas, x0, z0, scale };
  ctx.fillStyle = MAP_COLOURS.water;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(scale, 0, 0, scale, -x0 * scale, -z0 * scale);

  // A lighter band in the shallows round every shore.
  ctx.fillStyle = MAP_COLOURS.shore;
  for (const l of layout.lands) {
    if (l.coast) {
      coastPath(ctx, l);
      ctx.lineWidth = 6;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = MAP_COLOURS.shore;
      ctx.fill();
      ctx.stroke();
    } else ctx.fillRect(l.west - 3, l.north - 3, l.east - l.west + 6, l.south - l.north + 6);
  }
  for (const l of layout.lands) {
    ctx.fillStyle = l.kind === 'sand' ? MAP_COLOURS.sand : l.kind === 'bridge' ? MAP_COLOURS.bridge : MAP_COLOURS.land;
    if (l.coast) {
      coastPath(ctx, l);
      ctx.fill();
    } else ctx.fillRect(l.west, l.north, l.east - l.west, l.south - l.north);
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

/** Frees the bitmap. */
export function disposeBake(b: BakedMap): void {
  b.canvas.width = b.canvas.height = 0;
}
