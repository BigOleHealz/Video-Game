import { DroneKind } from '@game/shared';
import { fillStatic, picturePull, staticLevel, STATIC_H, STATIC_W } from './drone-static';

/** What the drone feed's overlay shows. */
export interface DroneFeed {
  kind: DroneKind;
  /** Height over the ground under it (m). */
  altitude: number;
  /** From the pilot (m). */
  distance: number;
  /** Ground speed (m/s). */
  speed: number;
  /** 1 to 0. */
  battery: number;
  signal: number;
  /** Seconds in the air, for the recording clock. */
  seconds: number;
  /** The camera's tilt (rad, up positive) and the drone's roll, for the gimbal readout and the horizon. */
  pitch: number;
  roll: number;
  touch: boolean;
  /** A robot dog's: rounds left in its box, and its health (1 to 0). */
  ammo?: number;
  health?: number;
}

const CSS = `
body.drone-feed .hud,body.drone-feed .mm,body.drone-feed .mm-label,body.drone-feed .mm-hint,body.drone-feed .rb,body.drone-feed .snd{visibility:hidden!important}
.drone-osd{position:fixed;inset:0;pointer-events:none;z-index:15;font:600 13px/1.25 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;color:#f4f7f2;text-shadow:0 1px 2px #000,0 0 4px #0008;letter-spacing:.04em}
.drone-osd .row{position:absolute;display:flex;gap:18px;align-items:center}
.drone-osd .tl{top:max(14px,env(safe-area-inset-top));left:max(16px,env(safe-area-inset-left))}
.drone-osd .tr{top:max(14px,env(safe-area-inset-top));right:max(16px,env(safe-area-inset-right))}
.drone-osd .bl{bottom:max(18px,env(safe-area-inset-bottom));left:max(16px,env(safe-area-inset-left));flex-direction:column;align-items:flex-start;gap:4px}
.drone-osd .br{bottom:max(18px,env(safe-area-inset-bottom));right:max(16px,env(safe-area-inset-right));flex-direction:column;align-items:flex-end;gap:4px}
.drone-osd .hint{bottom:max(18px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);opacity:.85;font-weight:500;font-size:12px}
.drone-osd .rec{display:inline-flex;align-items:center;gap:6px}
.drone-osd .rec i{width:9px;height:9px;border-radius:50%;background:#ff3b30;box-shadow:0 0 6px #ff3b30}
.drone-osd .bars{display:inline-flex;gap:2px;align-items:flex-end;height:12px}
.drone-osd .bars b{width:3px;background:#f4f7f2;opacity:.25}
.drone-osd .bars b.on{opacity:1}
.drone-osd .batt{display:inline-block;width:26px;height:11px;border:1.5px solid #f4f7f2;border-radius:2px;position:relative;vertical-align:-1px}
.drone-osd .batt::after{content:'';position:absolute;right:-4px;top:2.5px;width:2px;height:4px;background:#f4f7f2}
.drone-osd .batt s{position:absolute;left:1px;top:1px;bottom:1px;background:#f4f7f2;text-decoration:none}
.drone-osd .low{color:#ff5a4f}
.drone-osd .low .batt,.drone-osd .low .batt::after{border-color:#ff5a4f}
.drone-osd .low .batt s{background:#ff5a4f}
.drone-osd .frame{position:absolute;inset:12%;border:0}
.drone-osd .frame span{position:absolute;width:26px;height:26px;border-color:#f4f7f2cc;border-style:solid;border-width:0}
.drone-osd .frame span:nth-child(1){left:0;top:0;border-left-width:2px;border-top-width:2px}
.drone-osd .frame span:nth-child(2){right:0;top:0;border-right-width:2px;border-top-width:2px}
.drone-osd .frame span:nth-child(3){left:0;bottom:0;border-left-width:2px;border-bottom-width:2px}
.drone-osd .frame span:nth-child(4){right:0;bottom:0;border-right-width:2px;border-bottom-width:2px}
.drone-osd .center{position:absolute;left:50%;top:50%;width:0;height:0}
.drone-osd .center::before,.drone-osd .center::after{content:'';position:absolute;background:#f4f7f2;box-shadow:0 0 2px #000}
.drone-osd .center::before{left:-12px;top:-1px;width:24px;height:2px}
.drone-osd .center::after{left:-1px;top:-12px;width:2px;height:24px}
.drone-osd .horizon{position:absolute;left:50%;top:50%;width:46vmin;height:0;border-top:2px solid #f4f7f2aa;transform-origin:center}
.drone-osd .horizon::before,.drone-osd .horizon::after{content:'';position:absolute;top:-6px;width:2px;height:10px;background:#f4f7f2aa}
.drone-osd .horizon::before{left:0}.drone-osd .horizon::after{right:0}
.drone-osd .sink{position:absolute;inset:0;background:#05070a;opacity:0}
.drone-osd .scan{position:absolute;inset:0;background:repeating-linear-gradient(0deg,#0000 0 2px,#0006 2px 3px);opacity:0}
.drone-osd .snow{position:absolute;inset:0;width:100%;height:100%;image-rendering:pixelated;opacity:0}
.drone-osd .lost{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);padding:10px 26px;background:#05070aee;border:2px solid #ff5a4f;color:#ff5a4f;font-size:26px;white-space:nowrap;letter-spacing:.2em;opacity:0}
.drone-osd .lost small{display:block;font-size:12px;letter-spacing:.12em;color:#f4f7f2;text-align:center;margin-top:2px}
.drone-osd.nosig .row,.drone-osd.nosig .frame,.drone-osd.nosig .center,.drone-osd.nosig .horizon{opacity:.25}
.drone-osd.fpv{color:#fff;text-shadow:0 0 3px #000,0 0 1px #000}
.drone-osd.fpv .vignette{position:absolute;inset:0;background:radial-gradient(ellipse at center,#0000 55%,#000a 100%)}
.drone-osd.robot .rec i{display:none}
.drone-osd.robot .center::before{left:-16px;width:32px}
.drone-osd.robot .center::after{top:-16px;height:32px}
.drone-osd .warn{position:absolute;top:22%;left:50%;transform:translateX(-50%);color:#ff5a4f;font-size:15px;opacity:0}
`;

/**
 * The drone feed's on-screen display: the camera drone's (recording dot and clock, altitude, distance, speed, battery,
 * signal bars, a framing guide and the centre mark) and the FPV bomb drone's (the same numbers over a rougher
 * picture, with a horizon line, the charge armed, and the trigger to set it off). DOM over the canvas, nothing drawn.
 */
export class DroneHud {
  private root = document.createElement('div');
  private style = document.createElement('style');
  private el: Record<string, HTMLElement> = {};
  private shown = false;
  private kind: DroneKind | null = null;
  private snow: ImageData | null = null;
  private lastNoise = 0;
  /** The last frame's signal and kind, to hold a dead screen when the link drops and the feed ends. */
  private lastSignal = 1;
  private lastKindOf: DroneKind = DroneKind.Camera;
  private holdUntil = 0;

  constructor(parent: HTMLElement = document.body) {
    this.style.textContent = CSS;
    document.head.append(this.style);
    this.root.className = 'drone-osd';
    this.root.hidden = true;
    this.root.innerHTML = `
      <div class="vignette" data-k="vignette"></div>
      <div class="frame" data-k="frame"><span></span><span></span><span></span><span></span></div>
      <div class="horizon" data-k="horizon"></div>
      <div class="center"></div>
      <div class="sink" data-k="sink"></div>
      <canvas class="snow" data-k="snow" width="${STATIC_W}" height="${STATIC_H}"></canvas>
      <div class="scan" data-k="scan"></div>
      <div class="lost" data-k="lost">NO SIGNAL<small data-k="lostText"></small></div>
      <div class="row tl"><span class="rec" data-k="rec"><i></i><span data-k="clock">00:00</span></span><span data-k="mode">4K 30</span></div>
      <div class="row tr"><span data-k="signalText">SIGNAL</span><span class="bars" data-k="bars"><b style="height:4px"></b><b style="height:6px"></b><b style="height:8px"></b><b style="height:10px"></b><b style="height:12px"></b></span><span data-k="battWrap"><span class="batt"><s data-k="batt"></s></span> <span data-k="battText">100%</span></span></div>
      <div class="row bl"><span data-k="alt">H 0.0 m</span><span data-k="dist">D 0 m</span></div>
      <div class="row br"><span data-k="spd">0.0 m/s</span><span data-k="tilt">GIMBAL 0°</span></div>
      <div class="warn" data-k="warn">WEAK SIGNAL</div>
      <div class="row hint" data-k="hint"></div>`;
    for (const n of this.root.querySelectorAll<HTMLElement>('[data-k]')) this.el[n.dataset.k!] = n;
    parent.append(this.root);
  }

  update(feed: DroneFeed | null): void {
    const now = performance.now();
    if (!feed) {
      // The link just dropped (the server let the drone down): hold a dead screen a moment before the body's view.
      if (this.shown && this.lastSignal < 0.05) this.holdUntil = now + 1600;
      if (now < this.holdUntil) {
        this.shown = true;
        this.drawStatic(1, now, true);
        return;
      }
      if (this.shown) {
        this.root.hidden = true;
        document.body.classList.remove('drone-feed');
        this.drawStatic(0, now, false);
      }
      this.shown = false;
      return;
    }
    this.holdUntil = 0;
    // The game's own HUD (map, weapons, menu) gives way to the feed's.
    if (!this.shown) {
      this.root.hidden = false;
      document.body.classList.add('drone-feed');
    }
    this.shown = true;
    const fpv = feed.kind === DroneKind.Bomb;
    const robot = feed.kind === DroneKind.Robot;
    if (this.kind !== feed.kind) {
      this.kind = feed.kind;
      this.root.classList.toggle('fpv', fpv);
      this.root.classList.toggle('robot', robot);
      this.el.frame!.hidden = fpv || robot;
      this.el.vignette!.hidden = !fpv;
      this.el.horizon!.hidden = !fpv;
      this.el.mode!.textContent = fpv ? 'CHARGE ARMED' : '4K 30';
      this.el.rec!.firstElementChild!.toggleAttribute('hidden', fpv);
      this.el.hint!.textContent = droneHint(feed.kind, feed.touch);
    }
    const t = Math.floor(feed.seconds);
    this.el.clock!.textContent = `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
    this.el.alt!.textContent = robot ? `ARMOUR ${Math.round((feed.health ?? 1) * 100)}%` : `H ${feed.altitude.toFixed(1)} m`;
    this.el.alt!.classList.toggle('low', robot && (feed.health ?? 1) < 0.3);
    if (robot) {
      this.el.mode!.textContent = (feed.ammo ?? 0) > 0 ? `7.62 · ${feed.ammo} RDS` : 'OUT OF AMMO';
      this.el.mode!.classList.toggle('low', (feed.ammo ?? 0) < 50);
    }
    this.el.dist!.textContent = `D ${Math.round(feed.distance)} m`;
    this.el.spd!.textContent = `${feed.speed.toFixed(1)} m/s`;
    this.el.tilt!.textContent = fpv ? `ROLL ${Math.round((feed.roll * 180) / Math.PI)}°` : robot ? `GUN ${Math.round((feed.pitch * 180) / Math.PI)}°` : `GIMBAL ${Math.round((feed.pitch * 180) / Math.PI)}°`;
    const pct = Math.round(feed.battery * 100);
    this.el.battText!.textContent = `${pct}%`;
    (this.el.batt as HTMLElement).style.width = `${Math.max(0, Math.min(22, feed.battery * 22))}px`;
    this.el.battWrap!.classList.toggle('low', feed.battery < 0.2);
    const lit = Math.ceil(feed.signal * 5);
    [...this.el.bars!.children].forEach((b, i) => b.classList.toggle('on', i < lit));
    this.lastSignal = feed.signal;
    this.lastKindOf = feed.kind;
    this.drawStatic(feed.signal, now, false);
    this.el.warn!.style.opacity = feed.signal < 0.5 && feed.signal >= 0.05 ? '1' : '0';
    this.el.warn!.textContent = feed.signal < 0.2 ? 'SIGNAL LOST SOON' : 'WEAK SIGNAL';
    if (fpv) this.el.horizon!.style.transform = `translate(-50%, ${(Math.tan(Math.max(-1.2, Math.min(1.2, feed.pitch))) * 40).toFixed(1)}vmin) rotate(${(-feed.roll * 180) / Math.PI}deg)`;
  }

  /** The static over the picture for a link this strong (or the dead screen when `lost`): grain, scanlines and a darkening picture. */
  private drawStatic(signal: number, now: number, lost: boolean): void {
    const level = lost ? 1 : staticLevel(signal) + (this.kind === DroneKind.Bomb ? 0.02 : 0);
    const snow = this.el.snow as HTMLCanvasElement;
    // Redrawn about 24 times a second, which is what makes it flicker rather than shimmer.
    if (level > 0 && now - this.lastNoise > 40) {
      this.lastNoise = now;
      const ctx = snow.getContext('2d');
      if (ctx) {
        this.snow ??= ctx.createImageData(STATIC_W, STATIC_H);
        fillStatic(this.snow.data, STATIC_W, STATIC_H, level, now / 1000, Math.random);
        ctx.putImageData(this.snow, 0, 0);
      }
    }
    snow.style.opacity = level > 0 ? '1' : '0';
    this.el.scan!.style.opacity = String(Math.min(1, level * 1.5));
    this.el.sink!.style.opacity = String(lost ? 1 : picturePull(signal));
    const out = lost || signal < 0.05;
    this.el.lost!.style.opacity = out ? (Math.floor(now / 450) % 2 ? '1' : '0.45') : '0';
    this.el.lostText!.textContent = out ? (this.lastKindOf === DroneKind.Bomb ? 'MOTORS CUT' : this.lastKindOf === DroneKind.Robot ? 'SITTING DOWN WHERE IT IS' : 'LANDING WHERE IT IS') : '';
    this.root.classList.toggle('nosig', out);
  }

  dispose(): void {
    document.body.classList.remove('drone-feed');
    this.root.remove();
    this.style.remove();
  }
}

/** The line under a drone feed: what the controls do. On a phone it names the buttons (touch-ui.ts), never a key. */
export function droneHint(kind: DroneKind, touch: boolean): string {
  if (kind === DroneKind.Robot) return touch ? 'FIRE: machine gun · TROT: faster · EXIT: back to body' : 'Click: fire · Shift: trot · Right-click: zoom · L: back';
  if (kind === DroneKind.Bomb) return touch ? 'FIRE: detonate · CLIMB / DESCEND: up and down · EXIT: back to body' : 'Click: detonate · Space/C: up/down · K or Esc: back to body';
  return touch ? 'CLIMB / DESCEND: up and down · BOOST: faster · EXIT: back to body' : 'Space/C: up/down · Shift: fast · J or Esc: back to body';
}
