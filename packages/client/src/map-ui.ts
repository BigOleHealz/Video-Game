import { CHANNEL, POCKET_ZONE, landBounds, mapPois, miamiCoastReady, mapRoadGraph, routeTo, type BlockLayout, type MapPoi, type MiamiBlockout, type Route } from '@game/shared';
import type { MiamiCrossing } from '@game/shared/miami-crossings-code';
import { bakeMap, bakeMiami, disposeBake, drawMiamiBlockout, drawMiamiCrossings, MAP_COLOURS, miamiMapLands, type BakedMap } from './map-bake';
import { clampToRim, fitView, formatDistance, hitPoi, minimapPoint, minimapShown, minimapRadius, poiStyle, screenToWorld, worldToScreen, zoomAt, type MapView } from './map-math';

const CSS = `
.mm{position:fixed;left:calc(env(safe-area-inset-left) + 12px);top:calc(env(safe-area-inset-top) + 12px);z-index:11;font:600 11px system-ui,sans-serif;color:#fff;text-shadow:0 0 2px rgba(0,0,0,.9),0 0 2px rgba(0,0,0,.9),0 1px 3px rgba(0,0,0,.8),0 0 12px rgba(0,0,0,.35);transition:opacity .2s;user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:none}
.mm.off{opacity:0;pointer-events:none}
.mm canvas{display:block;border-radius:50%;border:2px solid rgba(255,255,255,.55);background:#16394f;box-shadow:0 2px 8px rgba(0,0,0,.5)}
.mm-label{max-width:150px;margin-top:3px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.mm-hint{margin-top:3px;color:rgba(255,255,255,.82);letter-spacing:.06em}
@media (pointer:coarse){.mm-hint{display:none}}
@media (max-width:420px){.mm{display:none}}
.mp{position:fixed;inset:0;z-index:25;display:none;background:#0d2433;font:600 14px system-ui,sans-serif;color:#fff;touch-action:none;user-select:none;-webkit-user-select:none}
.mp.on{display:block}
.mp canvas{position:absolute;inset:0;width:100%;height:100%;touch-action:none}
.mp-bar{position:absolute;left:0;right:0;top:0;display:flex;gap:8px;align-items:center;padding:calc(env(safe-area-inset-top) + 8px) calc(env(safe-area-inset-right) + 12px) 8px calc(env(safe-area-inset-left) + 12px);background:linear-gradient(rgba(5,14,20,.85),rgba(5,14,20,0));pointer-events:none}
.mp-bar b{font-size:15px;letter-spacing:.1em;margin-right:auto}
.mp-bar button,.mp-chips button{pointer-events:auto;font:inherit;color:#fff;background:rgba(20,34,44,.85);border:1px solid rgba(255,255,255,.35);border-radius:16px;min-height:34px;padding:0 12px;cursor:pointer;touch-action:manipulation}
.mp-bar button.go{background:#b72a52;border-color:#ff8aa8}
.mp-bar button[hidden]{display:none}
.mp-chips{position:absolute;left:0;right:0;bottom:0;display:flex;gap:8px;overflow-x:auto;padding:24px calc(env(safe-area-inset-right) + 12px) calc(env(safe-area-inset-bottom) + 10px) calc(env(safe-area-inset-left) + 12px);background:linear-gradient(rgba(5,14,20,0),rgba(5,14,20,.88));-webkit-overflow-scrolling:touch;scrollbar-width:none}
.mp-chips::-webkit-scrollbar{display:none}
.mp-chips button{flex:none;white-space:nowrap}
.mp-chips button.on{background:#b72a52;border-color:#ff8aa8}
`;

export interface MapFrame {
  x: number;
  z: number;
  /** The camera's heading: the minimap's up. */
  yaw: number;
  driving: boolean;
  speed: number;
}

/** The cash truck on the move (armored-truck): a disc, a glyph and a name. */
export interface TruckMarker {
  x: number;
  z: number;
  colour: string;
  glyph: string;
  /** Shown beside it on the full map. */
  name: string;
}

/**
 * Something on the map that moves or comes and goes, set by the game each frame it changes (setLive): the smuggling
 * run's drop zone (a pulsing circle, `r` metres across), its plane, and its buyer.
 */
export interface LiveMarker {
  kind: 'zone' | 'plane' | 'buyer';
  x: number;
  z: number;
  r?: number;
}

const LIVE_STYLE = {
  zone: { colour: '#ff7a1a', glyph: '📦' },
  plane: { colour: '#5a6470', glyph: '✈' },
  buyer: { colour: '#1f9d55', glyph: '💰' },
} as const;

export interface Waypoint {
  x: number;
  z: number;
  name: string;
  /** The place it was set on, when it was one. */
  poi?: string;
  sea?: boolean;
}

const ARRIVE = 10;
const ROUTE_EVERY = 0.5;
const ROUTE_MOVED = 6;
const BOUNTY_COLOUR = '#ffc21a';
const WAYPOINT_COLOUR = '#ff3d6e';
const MINI_FPS = 30;

/**
 * The minimap (a circle top-left that turns with the camera), the full-screen map (M, or the MAP button on a phone:
 * drag to pan, pinch or wheel to zoom, tap a place or a chip to set a waypoint), and the route line along the roads.
 * Client-only: nothing here goes to the server. Drawn from the layout, so it follows the world. dispose() removes it all.
 */
const GLYPH_FONT = 'system-ui,"Apple Color Emoji","Segoe UI Emoji","Noto Color Emoji",sans-serif';

/** Draws a glyph centred on (x, z) whatever the canvas's current text state is.
 * Emoji ink sits off the em box differently per platform, so centre on the measured ink. */
function fillGlyph(c: CanvasRenderingContext2D, glyph: string, x: number, z: number): void {
  c.textAlign = 'left';
  c.textBaseline = 'alphabetic';
  const m = c.measureText(glyph);
  const inkW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
  const inkH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
  if (inkW > 0 && inkH > 0 && Number.isFinite(inkW + inkH)) {
    c.fillText(glyph, x - (m.actualBoundingBoxRight - m.actualBoundingBoxLeft) / 2, z + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  } else {
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(glyph, x, z);
  }
}

export class MapUi {
  private readonly style = document.createElement('style');
  private readonly mini = document.createElement('div');
  private readonly miniCanvas = document.createElement('canvas');
  private readonly miniLabel = document.createElement('div');
  private readonly overlay = document.createElement('div');
  private readonly canvas = document.createElement('canvas');
  private readonly chips = document.createElement('div');
  private readonly clearBtn = document.createElement('button');
  private readonly baked: BakedMap & { tiles: BakedMap[] };
  /**
   * Real Miami's own image (bakeMiami, 2048 px wide: ~10 MB of canvas), north of the map: baked the first time either map
   * shows any of Miami (its box, `miamiBox`) once its coast rings are in (fetched then: miami/coast.ts), and freed with
   * the session. Its streets come with the lazy blockout (addMiamiBlockout), drawn on whenever both are in.
   */
  private miami: BakedMap | null = null;
  private readonly miamiBox: { west: number; east: number; north: number; south: number } | null;
  private miamiBlockout: MiamiBlockout | null = null;
  private miamiStreets = false;
  private miamiCoastAsked = false;
  /** Miami's causeways and bridges (from the coast's chunk), drawn over its image once both are in. */
  private miamiCrossings: readonly MiamiCrossing[] | null = null;
  private miamiCrossingsAsked = false;
  private miamiCrossingsDrawn = false;
  /** Every image the maps draw, the city's first (Miami's apart: miamiImage). */
  private readonly images: BakedMap[];
  private readonly graph;
  /** Roads on structure (the highway and its ramps), drawn over the baked images: they cross open water. */
  private readonly decks: readonly MapDeck[];
  readonly pois: readonly MapPoi[];
  private readonly cleanups: (() => void)[] = [];
  private readonly chipEls = new Map<string, HTMLButtonElement>();
  private readonly dpr = Math.min(2, window.devicePixelRatio || 1);
  private mm = 104;
  private frame: MapFrame | null = null;
  private view: MapView;
  private miniClock = 0;
  private routeClock = 0;
  private chipClock = 0;
  private routeFrom: { x: number; z: number } | null = null;
  private speed = 0;
  private radius = 70;
  isOpen = false;
  waypoint: Waypoint | null = null;
  /** The player bounty's target, when there is one (set each frame by main): a gold pin on both maps. */
  bounty: { x: number; z: number } | null = null;
  /**
   * The cash truck while it carries bags, set by their systems each frame: drawn over the places, and pinned
   * to the minimap's rim when out of its view so the player can head for them.
   */
  trucks: readonly TruckMarker[] = [];
  route: Route | null = null;
  /** The live markers drawn over the places (setLive). */
  live: readonly LiveMarker[] = [];

  constructor(private readonly layout: BlockLayout) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.baked = bakeMap(layout, 2);
    const miamiLands = miamiMapLands(layout);
    this.miamiBox = miamiLands.length ? landBounds(miamiLands) : null;
    this.images = [this.baked, ...this.baked.tiles];
    this.graph = mapRoadGraph(layout);
    this.decks = mapDecks(layout);
    this.pois = mapPois(layout);
    this.view = fitView(layout.bounds, innerWidth, innerHeight);

    this.mini.className = 'mm off';
    this.miniLabel.className = 'mm-label';
    const hint = document.createElement('div');
    hint.className = 'mm-hint';
    hint.textContent = 'M · MAP';
    this.mini.append(this.miniCanvas, this.miniLabel, hint);
    this.sizeMini();

    this.overlay.className = 'mp';
    const bar = document.createElement('div');
    bar.className = 'mp-bar';
    const title = document.createElement('b');
    title.textContent = 'MAP';
    const me = this.button('Me', () => this.centreOnPlayer());
    const fit = this.button('Whole map', () => { this.view = fitView(this.layout.bounds, this.canvas.clientWidth, this.canvas.clientHeight); });
    this.clearBtn.textContent = 'Clear waypoint';
    this.clearBtn.className = 'go';
    this.clearBtn.hidden = true;
    this.clearBtn.onclick = () => this.setWaypoint(null);
    const close = this.button('✕', () => this.toggle(false));
    close.setAttribute('aria-label', 'Close map');
    bar.append(title, me, fit);
    if (this.miamiBox) {
      const box = this.miamiBox;
      bar.append(this.button('Miami', () => { this.view = fitView(box, this.canvas.clientWidth, this.canvas.clientHeight); }));
    }
    bar.append(this.clearBtn, close);
    this.chips.className = 'mp-chips';
    this.overlay.append(this.canvas, bar, this.chips);
    document.body.append(this.mini, this.overlay);
    this.buildChips();

    const on = <T extends EventTarget>(t: T, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions): void => {
      t.addEventListener(type, fn as EventListener, opts);
      this.cleanups.push(() => t.removeEventListener(type, fn as EventListener, opts));
    };
    on(window, 'keydown', (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.code === 'KeyM' && !e.repeat) this.toggle();
      else if (e.code === 'Escape' && this.isOpen) this.toggle(false);
    });
    on(window, 'resize', () => this.sizeMini());
    // Tapping the minimap opens the map (a phone has no M key).
    on(this.mini, 'pointerdown', (e: PointerEvent) => { e.stopPropagation(); this.toggle(true); });
    this.bindGestures(on);
  }

  /** A small DOM button for the map bar. */
  private button(label: string, fn: () => void): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.onclick = fn;
    return b;
  }

  private sizeMini(): void {
    this.mm = innerHeight < 430 ? 92 : 112;
    this.miniCanvas.width = this.miniCanvas.height = Math.round(this.mm * this.dpr);
    this.miniCanvas.style.width = this.miniCanvas.style.height = `${this.mm}px`;
    document.documentElement.style.setProperty('--mm', `${this.mm + 22}px`);
  }

  /**
   * Draws Miami's streets and parks onto its map image, once: main.ts calls it when the lazy Miami chunk has loaded the
   * blockout, so the data never rides in the first download. Does nothing for a layout without Miami.
   */
  addMiamiBlockout(d: MiamiBlockout): void {
    if (!this.miamiBox) return;
    this.miamiBlockout = d;
    this.paintMiami();
  }

  /**
   * Draws onto Miami's image what has come in since it was baked: its streets and parks, then its crossings over them
   * (again after the streets, which would cover their ends on land).
   */
  private paintMiami(): void {
    if (!this.miami) return;
    if (this.miamiBlockout && !this.miamiStreets) {
      this.miamiStreets = true;
      drawMiamiBlockout(this.miami, this.miamiBlockout);
      this.miamiCrossingsDrawn = false;
    }
    if (this.miamiCrossings && !this.miamiCrossingsDrawn) {
      this.miamiCrossingsDrawn = true;
      drawMiamiCrossings(this.miami, this.miamiCrossings);
    }
  }

  /** Replaces the live markers (the smuggling run's zone, plane and buyer). */
  setLive(markers: readonly LiveMarker[]): void {
    this.live = markers;
  }

  /** How strongly a zone's ring shows now: it pulses about once a second. */
  private pulse(): number {
    return 0.55 + 0.45 * Math.sin(performance.now() / 160);
  }

  /** A live marker's disc and glyph at (x, y), `r` the disc's radius. */
  private liveIcon(c: CanvasRenderingContext2D, m: LiveMarker, x: number, y: number, r: number): void {
    const st = LIVE_STYLE[m.kind];
    this.disc(c, x, y, r, st.colour);
    c.font = `${r * 1.25}px ${GLYPH_FONT}`;
    c.fillStyle = '#fff';
    fillGlyph(c, st.glyph, x, y);
  }

  /** A zone's ring and wash, `r` its radius on the canvas. */
  private zoneRing(c: CanvasRenderingContext2D, x: number, y: number, r: number, line: number): void {
    const a = this.pulse();
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = `rgba(255,122,26,${(0.16 * a).toFixed(3)})`;
    c.fill();
    c.lineWidth = line;
    c.strokeStyle = `rgba(255,150,60,${(0.55 + 0.45 * a).toFixed(3)})`;
    c.stroke();
  }

  toggle(open = !this.isOpen): void {
    if (open === this.isOpen) return;
    this.isOpen = open;
    this.overlay.classList.toggle('on', open);
    if (open) {
      document.exitPointerLock?.();
      this.sizeCanvas();
      const f = this.frame;
      this.view = f ? { cx: f.x, cz: f.z, scale: 1.1 } : fitView(this.layout.bounds, this.canvas.clientWidth, this.canvas.clientHeight);
      if (this.waypoint) this.fitBoth();
      this.updateChips();
    }
  }

  setWaypoint(w: Waypoint | null): void {
    this.waypoint = w;
    this.route = null;
    this.routeFrom = null;
    this.routeClock = ROUTE_EVERY;
    this.clearBtn.hidden = !w;
    for (const [id, el] of this.chipEls) el.classList.toggle('on', !!w && w.poi === id);
    if (w && this.isOpen) this.fitBoth();
    this.refreshRoute();
  }

  /** Waypoint to a place by its id; returns false for an id the layout lacks. */
  setWaypointTo(id: string): boolean {
    const p = this.pois.find((q) => q.id === id);
    if (!p) return false;
    this.setWaypoint({ x: p.x, z: p.z, name: p.name, poi: p.id, ...(p.sea ? { sea: true } : {}) });
    return true;
  }

  private centreOnPlayer(): void {
    if (this.frame) this.view = { ...this.view, cx: this.frame.x, cz: this.frame.z };
  }

  /** A view with the player and the waypoint both on screen. */
  private fitBoth(): void {
    const w = this.waypoint;
    if (!w) return;
    const f = this.frame ?? { x: w.x, z: w.z };
    const pad = 30;
    this.view = fitView(
      { west: Math.min(f.x, w.x) - pad, east: Math.max(f.x, w.x) + pad, north: Math.min(f.z, w.z) - pad, south: Math.max(f.z, w.z) + pad },
      this.canvas.clientWidth || innerWidth,
      this.canvas.clientHeight || innerHeight,
      70,
    );
    this.view.scale = Math.min(this.view.scale, 3);
  }

  private buildChips(): void {
    this.chips.textContent = '';
    this.chipEls.clear();
    for (const p of this.pois) {
      const b = document.createElement('button');
      b.dataset.poi = p.id;
      b.onclick = () => (this.waypoint?.poi === p.id ? this.setWaypoint(null) : this.setWaypointTo(p.id));
      this.chips.appendChild(b);
      this.chipEls.set(p.id, b);
    }
  }

  /** Chips nearest first, each with its distance from the player. */
  private updateChips(): void {
    const f = this.frame;
    const list = this.pois.map((p) => ({ p, d: f ? Math.hypot(p.x - f.x, p.z - f.z) : 0 }));
    if (f) list.sort((a, b) => a.d - b.d);
    for (const { p, d } of list) {
      const el = this.chipEls.get(p.id);
      if (!el) continue;
      el.textContent = `${poiStyle(p).glyph} ${p.name}${f ? ` · ${formatDistance(d)}` : ''}`;
      el.classList.toggle('on', this.waypoint?.poi === p.id);
      this.chips.appendChild(el);
    }
  }

  private sizeCanvas(): void {
    const w = Math.round(this.canvas.clientWidth * this.dpr);
    const h = Math.round(this.canvas.clientHeight * this.dpr);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  /** Pan with one finger, pinch with two, wheel to zoom, tap a place for its waypoint. */
  private bindGestures(on: (t: EventTarget, type: string, fn: (e: never) => void, opts?: AddEventListenerOptions) => void): void {
    const pointers = new Map<number, { x: number; y: number }>();
    let downAt = 0;
    let travelled = 0;
    let lastDist = 0;
    const local = (e: { clientX: number; clientY: number }): { x: number; y: number } => {
      const r = this.canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const size = (): [number, number] => [this.canvas.clientWidth, this.canvas.clientHeight];
    on(this.canvas, 'pointerdown', (e: PointerEvent) => {
      this.canvas.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, local(e));
      if (pointers.size === 1) { downAt = performance.now(); travelled = 0; }
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; lastDist = Math.hypot(a!.x - b!.x, a!.y - b!.y); travelled = 99; }
    });
    on(this.canvas, 'pointermove', (e: PointerEvent) => {
      const prev = pointers.get(e.pointerId);
      if (!prev) return;
      const now = local(e);
      pointers.set(e.pointerId, now);
      const [w, h] = size();
      if (pointers.size === 1) {
        travelled += Math.hypot(now.x - prev.x, now.y - prev.y);
        this.view = { ...this.view, cx: this.view.cx - (now.x - prev.x) / this.view.scale, cz: this.view.cz - (now.y - prev.y) / this.view.scale };
      } else if (pointers.size === 2) {
        const [a, b] = [...pointers.values()];
        const dist = Math.hypot(a!.x - b!.x, a!.y - b!.y);
        if (lastDist > 0 && dist > 0) this.view = zoomAt(this.view, w, h, (a!.x + b!.x) / 2, (a!.y + b!.y) / 2, dist / lastDist);
        lastDist = dist;
      }
    });
    const up = (e: PointerEvent): void => {
      const was = pointers.get(e.pointerId);
      pointers.delete(e.pointerId);
      if (!was || pointers.size > 0 || e.type === 'pointercancel') return;
      if (travelled < 8 && performance.now() - downAt < 600) this.tap(was.x, was.y);
    };
    on(this.canvas, 'pointerup', up);
    on(this.canvas, 'pointercancel', up);
    on(this.canvas, 'wheel', (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      const [w, h] = size();
      this.view = zoomAt(this.view, w, h, p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
  }

  private tap(sx: number, sy: number): void {
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const poi = hitPoi(this.pois, this.view, w, h, sx, sy, 24);
    if (poi) {
      if (this.waypoint?.poi === poi.id) this.setWaypoint(null);
      else this.setWaypointTo(poi.id);
      return;
    }
    // On the waypoint's own pin: take it off. Elsewhere on the map: a pin of the player's own.
    if (this.waypoint) {
      const s = worldToScreen(this.view, w, h, this.waypoint.x, this.waypoint.z);
      if (Math.hypot(s.x - sx, s.z - sy) < 24) { this.setWaypoint(null); return; }
    }
    const at = screenToWorld(this.view, w, h, sx, sy);
    this.setWaypoint({ x: Math.round(at.x), z: Math.round(at.z), name: 'Waypoint' });
  }

  private refreshRoute(): void {
    const f = this.frame;
    const w = this.waypoint;
    if (!f || !w) { this.route = null; return; }
    this.route = routeTo(this.graph, { x: f.x, z: f.z }, w);
    this.routeFrom = { x: f.x, z: f.z };
  }

  /** Once per frame with the local player (null when there is none yet). */
  update(frame: MapFrame | null, dt: number): void {
    this.frame = frame;
    const f = frame;
    // In the pocket rooms (the casino and the towers' floors stand off the map) there is nothing to draw.
    const inside = !!f && minimapShown(f.x, f.z, POCKET_ZONE);
    this.mini.classList.toggle('off', !inside);
    if (f) this.speed = f.speed;

    if (f && this.waypoint) {
      this.routeClock += dt;
      const moved = this.routeFrom ? Math.hypot(f.x - this.routeFrom.x, f.z - this.routeFrom.z) : Infinity;
      if (this.routeClock >= ROUTE_EVERY && moved > (this.route ? ROUTE_MOVED : 0)) { this.routeClock = 0; this.refreshRoute(); }
      if (inside && Math.hypot(f.x - this.waypoint.x, f.z - this.waypoint.z) < ARRIVE) this.setWaypoint(null);
    }
    const label = this.waypoint && f ? `${this.waypoint.name} · ${formatDistance(Math.hypot(f.x - this.waypoint.x, f.z - this.waypoint.z))}` : '';
    if (this.miniLabel.textContent !== label) this.miniLabel.textContent = label;

    if (inside && f) {
      const target = minimapRadius(this.speed, f.driving);
      this.radius += (target - this.radius) * Math.min(1, dt * 3);
      this.miniClock += dt;
      if (this.miniClock >= 1 / MINI_FPS) { this.miniClock = 0; this.drawMini(f); }
    }
    if (this.isOpen) {
      this.chipClock += dt;
      if (this.chipClock > 1) { this.chipClock = 0; this.updateChips(); }
      this.drawFull();
    }
  }

  /**
   * Miami's map image if a view over (west..east, north..south) shows any of it: baked here the first time (once the coast's
   * rings are in; until then they're fetched and the map shows open sea there for a moment). Null otherwise.
   */
  private miamiImage(west: number, east: number, north: number, south: number): BakedMap | null {
    const b = this.miamiBox;
    if (!b || west > b.east || east < b.west || north > b.south || south < b.north) return null;
    if (this.miami) return this.miami;
    if (!miamiCoastReady()) {
      if (!this.miamiCoastAsked) {
        this.miamiCoastAsked = true;
        void import('./miami/coast')
          .then(({ provideCoast }) => provideCoast())
          .catch((e: unknown) => {
            this.miamiCoastAsked = false;
            console.warn('Miami coast failed to load', e);
          });
      }
      return null;
    }
    this.miami = bakeMiami(this.layout);
    if (this.miami && !this.miamiCrossingsAsked) {
      this.miamiCrossingsAsked = true;
      void import('./miami/coast')
        .then(({ coastCrossings }) => {
          if (!this.miami) return;
          this.miamiCrossings = coastCrossings();
          this.paintMiami();
        })
        .catch((e: unknown) => {
          this.miamiCrossingsAsked = false;
          console.warn('Miami crossings failed to load', e);
        });
    }
    this.paintMiami();
    return this.miami;
  }

  private drawMini(f: MapFrame): void {
    const c = this.miniCanvas.getContext('2d');
    if (!c) return;
    const size = this.miniCanvas.width;
    const half = size / 2;
    const px = (this.mm / 2 / this.radius) * this.dpr; // canvas px per metre
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, size, size);
    c.save();
    c.translate(half, half);
    c.rotate(f.yaw);
    c.imageSmoothingQuality = 'high';
    // Only the images under the minimap (its view's radius, turned any way: up to √2 of the half-width).
    const reach = (half * Math.SQRT2) / px;
    const miami = this.miamiImage(f.x - reach, f.x + reach, f.z - reach, f.z + reach);
    for (const b of miami ? [...this.images, miami] : this.images) {
      if (b.x0 > f.x + reach || b.z0 > f.z + reach || b.x0 + b.canvas.width / b.scale < f.x - reach || b.z0 + b.canvas.height / b.scale < f.z - reach) continue;
      const k = px / b.scale;
      c.save();
      c.scale(k, k);
      c.translate(-(f.x - b.x0) * b.scale, -(f.z - b.z0) * b.scale);
      c.drawImage(b.canvas, 0, 0);
      c.restore();
    }
    c.save();
    c.scale(px, px);
    c.translate(-f.x, -f.z);
    strokeDecks(c, this.decks, 1 / px);
    c.restore();
    c.restore();

    const project = (x: number, z: number): { x: number; z: number } => minimapPoint(x, z, f.x, f.z, f.yaw, px);
    c.save();
    c.translate(half, half);
    // Route line.
    if (this.route && this.route.points.length > 1) {
      this.strokeRoute(c, this.route, project, 3.2 * this.dpr, 1.2 * this.dpr);
    }
    // Places.
    const rim = half - 7 * this.dpr;
    const icon = 7 * this.dpr;
    for (const p of this.pois) {
      const s = project(p.x, p.z);
      if (Math.hypot(s.x, s.z) > rim) continue;
      this.disc(c, s.x, s.z, icon, poiStyle(p).colour);
      c.font = `${icon * 1.25}px ${GLYPH_FONT}`;
      c.fillStyle = '#fff';
      fillGlyph(c, poiStyle(p).glyph, s.x, s.z);
    }
    // The cash truck, pinned to the rim when out of sight.
    for (const m of this.trucks) {
      const { pt, clamped } = clampToRim(project(m.x, m.z), rim);
      this.disc(c, pt.x, pt.z, (clamped ? 6 : 8) * this.dpr, m.colour);
      c.font = `${icon * (clamped ? 1 : 1.25)}px ${GLYPH_FONT}`;
      c.fillStyle = '#fff';
      fillGlyph(c, m.glyph, pt.x, pt.z);
    }
    // The smuggling run: the zone's ring (or a disc on the rim when it's off the minimap), the plane, the buyer.
    for (const m of this.live) {
      const s = project(m.x, m.z);
      const { pt, clamped } = clampToRim(s, rim);
      if (m.kind === 'zone' && m.r) {
        const r = m.r * px;
        if (Math.hypot(s.x, s.z) - r < rim) this.zoneRing(c, s.x, s.z, r, 2 * this.dpr);
        if (clamped) this.liveIcon(c, m, pt.x, pt.z, 6 * this.dpr);
        continue;
      }
      if (m.kind === 'plane' && clamped) continue;
      this.liveIcon(c, m, pt.x, pt.z, (clamped ? 6 : 7) * this.dpr);
    }
    // The waypoint, pinned to the rim when it is out of sight.
    if (this.waypoint) {
      const { pt, clamped } = clampToRim(project(this.waypoint.x, this.waypoint.z), rim);
      this.disc(c, pt.x, pt.z, (clamped ? 5 : 6) * this.dpr, WAYPOINT_COLOUR);
    }
    // The bounty target, pinned to the rim when out of range.
    if (this.bounty) {
      const { pt, clamped } = clampToRim(project(this.bounty.x, this.bounty.z), rim);
      this.disc(c, pt.x, pt.z, (clamped ? 5 : 6.5) * this.dpr, BOUNTY_COLOUR);
      c.font = `700 ${7 * this.dpr}px system-ui,sans-serif`;
      c.fillStyle = '#2a1a00';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('$', pt.x, pt.z + 0.5 * this.dpr);
    }
    // North, and the player (always facing up).
    const n = project(f.x, f.z - 1000);
    const nd = Math.hypot(n.x, n.z) || 1;
    c.font = `700 ${9 * this.dpr}px system-ui,sans-serif`;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillStyle = '#fff';
    c.strokeStyle = 'rgba(0,0,0,.7)';
    c.lineWidth = 2 * this.dpr;
    const nx = (n.x / nd) * (half - 7 * this.dpr);
    const nz = (n.z / nd) * (half - 7 * this.dpr);
    { c.strokeText('N', nx, nz); c.fillText('N', nx, nz); }
    this.arrow(c, 0, 0, 0, 6 * this.dpr);
    c.restore();
  }

  private disc(c: CanvasRenderingContext2D, x: number, y: number, r: number, colour: string): void {
    c.beginPath();
    c.arc(x, y, r, 0, Math.PI * 2);
    c.fillStyle = colour;
    c.fill();
    c.lineWidth = Math.max(1, r * 0.18);
    c.strokeStyle = 'rgba(255,255,255,.9)';
    c.stroke();
  }

  /** The player's marker: a chevron pointing along `angle` (0 = up). */
  private arrow(c: CanvasRenderingContext2D, x: number, y: number, angle: number, r: number): void {
    c.save();
    c.translate(x, y);
    c.rotate(angle);
    c.beginPath();
    c.moveTo(0, -r * 1.3);
    c.lineTo(r, r);
    c.lineTo(0, r * 0.45);
    c.lineTo(-r, r);
    c.closePath();
    c.fillStyle = '#fff';
    c.strokeStyle = '#10202b';
    c.lineWidth = Math.max(1.5, r * 0.28);
    c.lineJoin = 'round';
    c.stroke();
    c.fill();
    c.restore();
  }

  /** A route as a dark casing under a bright line; the off-road ends are dashed. */
  private strokeRoute(c: CanvasRenderingContext2D, route: Route, to: (x: number, z: number) => { x: number; z: number }, width: number, casing: number): void {
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const pts = route.points.map((p) => to(p.x, p.z));
    const run = (from: number, end: number): void => {
      c.beginPath();
      c.moveTo(pts[from]!.x, pts[from]!.z);
      for (let i = from + 1; i <= end; i++) c.lineTo(pts[i]!.x, pts[i]!.z);
    };
    // Group consecutive segments with the same on/off-road flag.
    let i = 0;
    while (i < route.off.length) {
      let j = i;
      while (j + 1 < route.off.length && route.off[j + 1] === route.off[i]) j++;
      const dashed = route.off[i]!;
      c.setLineDash(dashed ? [width * 1.6, width * 1.4] : []);
      run(i, j + 1);
      c.strokeStyle = 'rgba(0,0,0,.65)';
      c.lineWidth = width + casing * 2;
      if (!dashed) c.stroke();
      run(i, j + 1);
      c.strokeStyle = WAYPOINT_COLOUR;
      c.lineWidth = width;
      c.stroke();
      i = j + 1;
    }
    c.setLineDash([]);
  }

  private drawFull(): void {
    this.sizeCanvas();
    const c = this.canvas.getContext('2d');
    if (!c) return;
    const w = this.canvas.clientWidth;
    const h = this.canvas.clientHeight;
    const v = this.view;
    c.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    c.fillStyle = '#16394f';
    c.fillRect(0, 0, w, h);
    c.imageSmoothingQuality = 'high';
    const tl = screenToWorld(v, w, h, 0, 0);
    const br = screenToWorld(v, w, h, w, h);
    const miami = this.miamiImage(tl.x, br.x, tl.z, br.z);
    for (const b of miami ? [...this.images, miami] : this.images) {
      const o = worldToScreen(v, w, h, b.x0, b.z0);
      const k = v.scale / b.scale;
      c.drawImage(b.canvas, o.x, o.z, b.canvas.width * k, b.canvas.height * k);
    }
    if (this.decks.length) {
      const o = worldToScreen(v, w, h, 0, 0);
      c.save();
      c.translate(o.x, o.z);
      c.scale(v.scale, v.scale);
      // The cruise channel the high bridge spans: a dashed band across the bay, labelled once the map is near enough.
      if (this.layout.highways?.length) {
        c.setLineDash([12, 9]);
        c.lineWidth = 1.5 / v.scale;
        c.strokeStyle = 'rgba(160,210,240,.55)';
        for (const x of [CHANNEL.west, CHANNEL.east]) {
          c.beginPath();
          c.moveTo(x, CHANNEL_REACH.north);
          c.lineTo(x, CHANNEL_REACH.south);
          c.stroke();
        }
        c.setLineDash([]);
      }
      strokeDecks(c, this.decks, 1 / v.scale);
      c.restore();
      if (this.layout.highways?.length && v.scale > 0.12) {
        const s = worldToScreen(v, w, h, (CHANNEL.west + CHANNEL.east) / 2, CHANNEL_REACH.north + 40);
        c.save();
        c.textAlign = 'center';
        c.textBaseline = 'middle';
        c.font = '600 11px system-ui,sans-serif';
        c.fillStyle = 'rgba(190,225,245,.75)';
        c.fillText('CRUISE CHANNEL', s.x, s.z);
        c.restore();
      }
    }

    // District names, down each island's west shore.
    c.textAlign = 'right';
    c.textBaseline = 'middle';
    c.font = '700 12px system-ui,sans-serif';
    c.fillStyle = 'rgba(255,255,255,.55)';
    for (const l of this.layout.lands) {
      if (l.zone || l.kind === 'bridge' || l.west - l.east > -60 || l.south - l.north < 60 || l.name.includes('beach') || l.name.includes('lawn') || l.name.includes('landing')) continue;
      const s = worldToScreen(v, w, h, l.west - 5, (l.north + l.south) / 2);
      c.fillText(l.name.toUpperCase(), s.x, s.z);
    }

    if (this.route && this.route.points.length > 1) this.strokeRoute(c, this.route, (x, z) => { const s = worldToScreen(v, w, h, x, z); return { x: s.x, z: s.z }; }, 4, 1.5);

    c.textAlign = 'center';
    c.textBaseline = 'middle';
    const placed: { x: number; y: number; w: number; h: number }[] = [];
    // The picked place first, so its label is never the one that gives way.
    const order = [...this.pois].sort((a, b) => Number(this.waypoint?.poi === b.id) - Number(this.waypoint?.poi === a.id));
    const icons: { p: MapPoi; x: number; z: number }[] = [];
    const ir = v.scale < 0.8 ? 11 : 15;
    const discs = this.pois.map((p) => { const s = worldToScreen(v, w, h, p.x, p.z); return { id: p.id, x: s.x - ir, y: s.z - ir, w: 2 * ir, h: 2 * ir }; });
    for (const p of order) {
      const s = worldToScreen(v, w, h, p.x, p.z);
      if (s.x < -30 || s.x > w + 30 || s.z < -30 || s.z > h + 30) continue;
      icons.push({ p, x: s.x, z: s.z });
      const picked = this.waypoint?.poi === p.id;
      if (v.scale < 1 && !picked) continue;
      c.font = '600 12px system-ui,sans-serif';
      const lines = picked && p.note ? [p.name, p.note] : [p.name];
      const width = Math.max(...lines.map((t) => c.measureText(t).width));
      const box = { x: s.x - width / 2, y: s.z + 18, w: width, h: lines.length * 14 + 4 };
      const hit = (q: { x: number; y: number; w: number; h: number }) => box.x < q.x + q.w && q.x < box.x + box.w && box.y < q.y + q.h && q.y < box.y + box.h;
      if (!picked && (placed.some(hit) || discs.some((d) => d.id !== p.id && hit(d)))) continue;
      placed.push(box);
      c.strokeStyle = 'rgba(0,0,0,.8)';
      c.lineWidth = 3;
      lines.forEach((t, i) => {
        c.strokeText(t, s.x, s.z + 27 + i * 14);
        c.fillStyle = i ? '#cfe3f0' : '#fff';
        c.fillText(t, s.x, s.z + 27 + i * 14);
      });
    }
    // Icons over the labels, so a crowd of places still shows each one.
    const r = ir;
    for (const { p, x, z } of icons) {
      const st = poiStyle(p);
      this.disc(c, x, z, r, st.colour);
      c.font = `${r + 1}px ${GLYPH_FONT}`;
      c.fillStyle = '#fff';
      fillGlyph(c, st.glyph, x, z);
    }
    if (this.bounty) {
      const s = worldToScreen(v, w, h, this.bounty.x, this.bounty.z);
      c.beginPath();
      c.arc(s.x, s.z, 11, 0, Math.PI * 2);
      c.fillStyle = BOUNTY_COLOUR;
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.stroke();
      c.font = '800 14px system-ui,sans-serif';
      c.fillStyle = '#2a1a00';
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText('$', s.x, s.z + 1);
    }
    for (const m of this.trucks) {
      const s = worldToScreen(v, w, h, m.x, m.z);
      this.disc(c, s.x, s.z, r + 2, m.colour);
      c.font = `${r + 1}px ${GLYPH_FONT}`;
      c.fillStyle = '#fff';
      fillGlyph(c, m.glyph, s.x, s.z);
      c.font = '700 12px system-ui,sans-serif';
      c.strokeStyle = 'rgba(0,0,0,.8)';
      c.lineWidth = 3;
      c.strokeText(m.name, s.x, s.z + r + 14);
      c.fillStyle = '#ffd27a';
      c.fillText(m.name, s.x, s.z + r + 14);
    }
    for (const m of this.live) {
      const s = worldToScreen(v, w, h, m.x, m.z);
      if (m.kind === 'zone' && m.r) this.zoneRing(c, s.x, s.z, Math.max(10, m.r * v.scale), 2.5);
      this.liveIcon(c, m, s.x, s.z, m.kind === 'zone' ? 12 : 13);
    }
    if (this.waypoint) {
      const s = worldToScreen(v, w, h, this.waypoint.x, this.waypoint.z);
      c.beginPath();
      c.moveTo(s.x, s.z);
      c.lineTo(s.x - 9, s.z - 20);
      c.arc(s.x, s.z - 26, 11, Math.PI * 0.8, Math.PI * 0.2 + Math.PI * 2);
      c.closePath();
      c.fillStyle = WAYPOINT_COLOUR;
      c.fill();
      c.strokeStyle = '#fff';
      c.lineWidth = 2;
      c.stroke();
      c.beginPath();
      c.arc(s.x, s.z - 26, 4, 0, Math.PI * 2);
      c.fillStyle = '#fff';
      c.fill();
    }
    if (this.frame) {
      const s = worldToScreen(v, w, h, this.frame.x, this.frame.z);
      this.arrow(c, s.x, s.z, -this.frame.yaw, 8);
    }
  }

  dispose(): void {
    for (const f of this.cleanups) f();
    this.mini.remove();
    this.overlay.remove();
    this.style.remove();
    document.documentElement.style.removeProperty('--mm');
    disposeBake(this.baked);
    if (this.miami) disposeBake(this.miami);
    this.miami = null;
    this.miamiBlockout = null;
    this.miamiCrossings = null;
    this.miniCanvas.width = this.canvas.width = 0;
  }
}

/** A road on structure for the map: its centre line (thinned) and width (m). */
interface MapDeck {
  points: { x: number; z: number }[];
  width: number;
}

/** How far north and south of the highway the map's channel band runs (m). */
const CHANNEL_REACH = { north: -420, south: 400 } as const;

/** The layout's viaducts as map lines: a point every few metres where they bend, the straights in one piece. */
function mapDecks(layout: BlockLayout): MapDeck[] {
  return (layout.viaducts ?? []).map((v) => {
    const pts = v.points;
    const out = [{ x: pts[0]!.x, z: pts[0]!.z }];
    for (let i = 1; i < pts.length - 1; i++) {
      const a = out[out.length - 1]!;
      const [p, q] = [pts[i]!, pts[i + 1]!];
      // Keep a point where the line turns, or every 40 m along a curve.
      const turn = Math.abs(Math.atan2(q.z - p.z, q.x - p.x) - Math.atan2(p.z - a.z, p.x - a.x));
      if (turn > 0.02 || Math.hypot(p.x - a.x, p.z - a.z) > 40) out.push({ x: p.x, z: p.z });
    }
    const last = pts[pts.length - 1]!;
    out.push({ x: last.x, z: last.z });
    return { points: out, width: v.width };
  });
}

/**
 * Strokes the decks in world units on a context already scaled to the map: a dark casing (so they read as up on
 * structure over the streets and water), then the road. `minWidth` keeps them a hairline when zoomed far out.
 */
function strokeDecks(c: CanvasRenderingContext2D, decks: readonly MapDeck[], minWidth: number): void {
  c.lineJoin = 'round';
  c.lineCap = 'butt';
  for (const [colour, extra] of [[MAP_COLOURS.building, 2.5], [MAP_COLOURS.road, 0]] as const) {
    c.strokeStyle = colour;
    for (const d of decks) {
      c.lineWidth = Math.max(d.width + extra, minWidth * (extra ? 2.5 : 1.5));
      c.beginPath();
      d.points.forEach((p, i) => (i ? c.lineTo(p.x, p.z) : c.moveTo(p.x, p.z)));
      c.stroke();
    }
  }
}
