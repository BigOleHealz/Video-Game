import type { MapPoi, Pt } from '@game/shared';

/** What each place looks like on the map: a glyph in a coloured disc. Keyed by place id first, then by kind. */
export interface PoiStyle {
  glyph: string;
  colour: string;
}

const BY_KIND: Record<string, PoiStyle> = {
  bank: { glyph: '🏦', colour: '#3f8f5a' },
  casino: { glyph: '🎰', colour: '#b0344f' },
  estate: { glyph: '🏰', colour: '#8a6fc8' },
  marina: { glyph: '⚓', colour: '#2f7fc1' },
  rental: { glyph: '🚤', colour: '#2f9fb3' },
  jetty: { glyph: '🐟', colour: '#2f9fb3' },
  dive: { glyph: '🤿', colour: '#2f7fc1' },
  reef: { glyph: '💎', colour: '#c1893a' },
  court: { glyph: '🏀', colour: '#d1702f' },
  skate: { glyph: '🛹', colour: '#d1702f' },
  club: { glyph: '🍸', colour: '#c04fa8' },
  race: { glyph: '🏁', colour: '#d8d8d8' },
  fuel: { glyph: '⛽', colour: '#c9a227' },
  base: { glyph: '🎖️', colour: '#5b6b3a' },
  park: { glyph: '🌴', colour: '#3f8f5a' },
  stunt: { glyph: '🏍️', colour: '#e0602f' },
  airport: { glyph: '✈️', colour: '#3f6fb0' },
  town: { glyph: '🏝️', colour: '#3f8f8a' },
  ship: { glyph: '🚢', colour: '#4a5a6a' },
  guns: { glyph: '🔫', colour: '#8a5a2b' },
};
const BY_ID: Record<string, PoiStyle> = {
  // Real Miami (shared world/map.ts, MI3).
  'miami-south-beach': { glyph: '🏖️', colour: '#d1a23a' },
  'miami-ocean-drive': { glyph: '🌆', colour: '#c04fa8' },
  'miami-downtown': { glyph: '🏙️', colour: '#4f6f9a' },
  'miami-brickell': { glyph: '🏙️', colour: '#4f6f9a' },
  'miami-river': { glyph: '⛵', colour: '#2f9fb3' },
  'fish-market': { glyph: '🐠', colour: '#e0a73a' },
  volleyball: { glyph: '🏐', colour: '#d1702f' },
  'turtle-battery': { glyph: '🎖️', colour: '#5b6b3a' },
};
const FALLBACK: PoiStyle = { glyph: '•', colour: '#999' };

export const poiStyle = (p: Pick<MapPoi, 'id' | 'kind'>): PoiStyle => BY_ID[p.id] ?? BY_KIND[p.kind] ?? FALLBACK;

/** "412 m", or "1.3 km" from a kilometre out. */
export function formatDistance(m: number): string {
  return m < 1000 ? `${Math.max(1, Math.round(m / 5) * 5)} m` : `${(m / 1000).toFixed(1)} km`;
}

/** Where a world point lands on a minimap centred on (cx, cz) whose up is the heading `yaw`; px per metre `scale`. Offsets from the centre, y down. */
export function minimapPoint(x: number, z: number, cx: number, cz: number, yaw: number, scale: number): Pt {
  const dx = x - cx;
  const dz = z - cz;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  // Forward is (-sin, -cos) and right is (cos, -sin): screen x runs along right, screen up along forward.
  return { x: (dx * c - dz * s) * scale, z: (dx * s + dz * c) * scale };
}

/** Pulls a point on the minimap in to the rim of the circle of `radius` px, leaving inner points alone. */
export function clampToRim(p: Pt, radius: number): { pt: Pt; clamped: boolean } {
  const d = Math.hypot(p.x, p.z);
  if (d <= radius) return { pt: p, clamped: false };
  return { pt: { x: (p.x / d) * radius, z: (p.z / d) * radius }, clamped: true };
}

/** The visible radius in metres: wider at speed so a driver sees the turn coming. */
export function minimapRadius(speed: number, driving: boolean): number {
  return driving ? 90 + Math.min(70, Math.abs(speed) * 2.5) : 70;
}

/** The full map's view: the world point at the screen's centre and px per metre. */
export interface MapView {
  cx: number;
  cz: number;
  scale: number;
}

/** The full map's furthest zoom (px per metre): far enough out to see the city and real Miami, 4.5 km south-east, on one screen. */
export const MAP_SCALE_MIN = 0.12;
export const MAP_SCALE_MAX = 6;

export const worldToScreen = (v: MapView, w: number, h: number, x: number, z: number): Pt => ({ x: w / 2 + (x - v.cx) * v.scale, z: h / 2 + (z - v.cz) * v.scale });
export const screenToWorld = (v: MapView, w: number, h: number, sx: number, sy: number): Pt => ({ x: v.cx + (sx - w / 2) / v.scale, z: v.cz + (sy - h / 2) / v.scale });

/** Zooms by `factor` keeping the world point under screen (sx, sy) where it is. */
export function zoomAt(v: MapView, w: number, h: number, sx: number, sy: number, factor: number): MapView {
  const scale = Math.min(MAP_SCALE_MAX, Math.max(MAP_SCALE_MIN, v.scale * factor));
  const at = screenToWorld(v, w, h, sx, sy);
  return { scale, cx: at.x - (sx - w / 2) / scale, cz: at.z - (sy - h / 2) / scale };
}

/** A view that shows the whole rectangle with a margin. */
export function fitView(bounds: { west: number; east: number; north: number; south: number }, w: number, h: number, margin = 24): MapView {
  const scale = Math.min(MAP_SCALE_MAX, Math.max(MAP_SCALE_MIN * 0.5, Math.min((w - margin * 2) / (bounds.east - bounds.west), (h - margin * 2) / (bounds.south - bounds.north))));
  return { cx: (bounds.west + bounds.east) / 2, cz: (bounds.north + bounds.south) / 2, scale };
}

/** The place under a tap, nearest first, within `reach` px of its icon. */
export function hitPoi<T extends Pt>(pois: readonly T[], v: MapView, w: number, h: number, sx: number, sy: number, reach: number): T | null {
  let best: T | null = null;
  let bestD = reach;
  for (const p of pois) {
    const s = worldToScreen(v, w, h, p.x, p.z);
    const d = Math.hypot(s.x - sx, s.z - sy);
    if (d <= bestD) { best = p; bestD = d; }
  }
  return best;
}

/**
 * Whether the minimap shows at (x, z): everywhere out in the world (land, sea, the air over open water far past the
 * layout's edge) except the pocket rooms' zone, where the casino and the towers' floors stand off the map (#901: it
 * used to hide past the layout's bounds, so the whole western sea and the Arches counted as indoors).
 */
export function minimapShown(x: number, z: number, pocket: { west: number; east: number; north: number; south: number }): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  return x < pocket.west || x > pocket.east || z < pocket.north || z > pocket.south;
}
