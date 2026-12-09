/**
 * Camera zoom: how far the third-person camera sits, set by the scroll wheel, a trackpad's two-finger scroll or pinch,
 * or a pinch on a touch screen. Each way of getting about has its own default, nearest and furthest distance (m) and
 * remembers where the player left it.
 */

export type ZoomMode = 'foot' | 'indoor' | 'car' | 'armor' | 'tank' | 'boat' | 'airboat' | 'ship' | 'naval' | 'heli' | 'jet' | 'gunner' | 'cave';

/** Default distance (what the camera did before zoom existed), and how near and far it may go, per mode. */
export const ZOOM_RANGES: Record<ZoomMode, { base: number; min: number; max: number }> = {
  foot: { base: 5, min: 2, max: 12 },
  indoor: { base: 3.6, min: 1.6, max: 6 },
  car: { base: 7.5, min: 4, max: 18 },
  armor: { base: 8.5, min: 5, max: 20 },
  tank: { base: 11, min: 7, max: 24 },
  boat: { base: 13, min: 7, max: 30 },
  // The airboat is a small 4.4 m hull: at a cruiser's distance she was about 100 px wide on screen (#1074). Nearer in,
  // over her fan cage (the boats' orbit rides 3 m up, so even at its nearest the view passes over the 2.3 m cage).
  airboat: { base: 8, min: 6, max: 24 },
  // At the destroyer's helm: back over her stern so the whole 150 m ship and her wake are in view, or in over the bridge.
  ship: { base: 165, min: 30, max: 320 },
  // At the destroyer's 5-inch: over the gun mount on the foredeck, looking out along the barrel.
  naval: { base: 26, min: 10, max: 90 },
  heli: { base: 19, min: 10, max: 45 },
  jet: { base: 21, min: 11, max: 50 },
  // A Black Hawk's door gunner: close behind their head, over the minigun.
  gunner: { base: 2.4, min: 1.2, max: 14 },
  // Diving in Blackwater Caves: close over the shoulder, so the camera stays in the tunnel ahead of its walls.
  cave: { base: 2.4, min: 1.2, max: 4 },
};

const STORAGE_KEY = 'camera-zoom';
/** How quickly the drawn distance catches up with the chosen one (1/s). */
const EASE_RATE = 12;

/** The distance to use for a mode at a zoom factor, kept within the mode's range. */
export function zoomedDistance(mode: ZoomMode, factor: number): number {
  const r = ZOOM_RANGES[mode];
  return Math.max(r.min, Math.min(r.max, r.base * factor));
}

/** Turns a wheel event into a zoom factor: scrolling down (or pinching in) pulls the camera back. */
export function wheelFactor(deltaY: number, deltaMode: number, pinch: boolean): number {
  const px = deltaMode === 1 ? deltaY * 16 : deltaMode === 2 ? deltaY * 400 : deltaY;
  // A trackpad pinch arrives as ctrl+wheel with small deltas; a mouse notch is about 100 px.
  const clamped = Math.max(-300, Math.min(300, px));
  return Math.exp(clamped * (pinch ? 0.012 : 0.0012));
}

export class CameraZoom {
  private factor: Record<ZoomMode, number> = { foot: 1, indoor: 1, car: 1, armor: 1, tank: 1, boat: 1, airboat: 1, ship: 1, naval: 1, heli: 1, jet: 1, gunner: 1, cave: 1 };
  /** The factor as drawn, easing toward the chosen one. */
  private shown: Record<ZoomMode, number> = { ...this.factor };
  private lastMode: ZoomMode | null = null;
  private dirty = false;

  constructor(private readonly store: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()) {
    try {
      const saved = JSON.parse(store?.getItem(STORAGE_KEY) ?? '{}') as Record<string, unknown>;
      for (const mode of Object.keys(ZOOM_RANGES) as ZoomMode[]) {
        const v = saved[mode];
        if (typeof v === 'number' && Number.isFinite(v)) this.factor[mode] = this.shown[mode] = this.clampFactor(mode, v);
      }
    } catch {
      /* storage off or unreadable: defaults */
    }
  }

  /** Multiplies the chosen distance for this mode (above 1 pulls back, below 1 comes in). */
  zoom(mode: ZoomMode, by: number): void {
    if (!(by > 0) || !Number.isFinite(by) || by === 1) return;
    this.factor[mode] = this.clampFactor(mode, this.factor[mode] * by);
    this.dirty = true;
  }

  /** The distance to draw this frame. `dt` is the frame time (s). A changed mode starts from its own remembered setting. */
  distance(mode: ZoomMode, dt: number): number {
    if (mode !== this.lastMode) {
      this.lastMode = mode;
      this.shown[mode] = this.factor[mode];
    }
    const k = 1 - Math.exp(-EASE_RATE * dt);
    this.shown[mode] += (this.factor[mode] - this.shown[mode]) * k;
    if (Math.abs(this.shown[mode] - this.factor[mode]) < 1e-4) this.shown[mode] = this.factor[mode];
    if (this.dirty) this.save();
    return zoomedDistance(mode, this.shown[mode]);
  }

  /** The chosen factor for a mode (tests, and the camera's collision which only matters when zoomed out). */
  factorOf(mode: ZoomMode): number {
    return this.shown[mode];
  }

  private clampFactor(mode: ZoomMode, f: number): number {
    const r = ZOOM_RANGES[mode];
    return Math.max(r.min / r.base, Math.min(r.max / r.base, f));
  }

  private save(): void {
    this.dirty = false;
    try {
      this.store?.setItem(STORAGE_KEY, JSON.stringify(this.factor));
    } catch {
      /* storage off */
    }
  }
}

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
