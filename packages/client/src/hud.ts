import { MAX_HEALTH, WEAPONS } from '@game/shared';

const CSS = `
.hud{position:fixed;inset:0;pointer-events:none;z-index:5;font:600 14px system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.7)}
.hud-cross{position:absolute;left:50%;top:50%;width:22px;height:22px;margin:-11px 0 0 -11px}
.hud-cross i{position:absolute;background:rgba(255,255,255,.9);box-shadow:0 0 2px rgba(0,0,0,.8)}
.hud-cross i:nth-child(1){left:10px;top:0;width:2px;height:7px}.hud-cross i:nth-child(2){left:10px;bottom:0;width:2px;height:7px}
.hud-cross i:nth-child(3){top:10px;left:0;width:7px;height:2px}.hud-cross i:nth-child(4){top:10px;right:0;width:7px;height:2px}
.hud-hit{position:absolute;left:50%;top:50%;width:30px;height:30px;margin:-15px 0 0 -15px;opacity:0;transition:opacity .15s}
.hud-hit i{position:absolute;left:14px;top:0;width:2px;height:30px;background:#fff}.hud-hit i+i{transform:rotate(90deg)}
.hud-hit{transform:rotate(45deg)}.hud-hit.on{opacity:1;transition:none}.hud-hit.head i{background:#ff4b3a}
.hud-health{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 20px);width:180px;height:10px;border-radius:5px;background:rgba(0,0,0,.45);overflow:hidden}
.hud-health b{display:block;height:100%;background:#e9e6df;transition:width .12s}
.hud-health.low b{background:#ff4b3a}
.hud-car{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 36px);width:180px;height:6px;border-radius:3px;background:rgba(0,0,0,.45);overflow:hidden;display:none}
.hud-car b{display:block;height:100%;background:#7fb2e5}.hud-car.low b{background:#ff8a2a}
.hud-ammo{position:absolute;left:calc(env(safe-area-inset-left) + 20px);bottom:calc(env(safe-area-inset-bottom) + 38px);font-size:13px;letter-spacing:.04em}
.hud-ammo span{font-size:24px;margin-right:4px}
.hud-hurt{position:absolute;inset:0;box-shadow:inset 0 0 120px 30px rgba(170,0,0,.55);opacity:0;transition:opacity .4s}
.hud-hurt.on{opacity:1;transition:none}
.hud-dead{position:absolute;inset:0;display:none;align-items:center;justify-content:center;background:rgba(40,0,0,.35);font-size:28px;letter-spacing:.08em}
.hud-dead.on{display:flex}
@media (pointer:coarse){.hud-car{bottom:calc(env(safe-area-inset-bottom) + 148px)}.hud-ammo{bottom:calc(env(safe-area-inset-bottom) + 150px)}.hud-health{bottom:calc(env(safe-area-inset-bottom) + 132px)}}
`;

export interface HudState {
  health: number;
  weapon: number;
  ammo: number;
  reloading: boolean;
  driving: boolean;
  /** Health of the car being driven, 0..1. */
  car?: number | undefined;
}

/** Crosshair, health, ammo, hit markers, a damage flash and the death screen. DOM only; one dispose(). */
export class Hud {
  private root = document.createElement('div');
  private style = document.createElement('style');
  private cross: HTMLElement;
  private hit: HTMLElement;
  private bar: HTMLElement;
  private health: HTMLElement;
  private ammo: HTMLElement;
  private car: HTMLElement;
  private carBar: HTMLElement;
  private hurt: HTMLElement;
  private dead: HTMLElement;
  private lastHealth = MAX_HEALTH;
  private timers: number[] = [];

  constructor() {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'hud';
    this.root.innerHTML =
      '<div class="hud-hurt"></div><div class="hud-cross"><i></i><i></i><i></i><i></i></div><div class="hud-hit"><i></i><i></i></div>' +
      '<div class="hud-ammo"></div><div class="hud-car"><b></b></div><div class="hud-health"><b></b></div><div class="hud-dead">YOU DIED</div>';
    const q = (c: string) => this.root.querySelector<HTMLElement>(c)!;
    this.cross = q('.hud-cross');
    this.hit = q('.hud-hit');
    this.health = q('.hud-health');
    this.bar = q('.hud-health b');
    this.ammo = q('.hud-ammo');
    this.car = q('.hud-car');
    this.carBar = q('.hud-car b');
    this.hurt = q('.hud-hurt');
    this.dead = q('.hud-dead');
    document.body.appendChild(this.root);
  }

  update(s: HudState): void {
    const dead = s.health <= 0;
    this.bar.style.width = `${Math.max(0, Math.min(100, (s.health / MAX_HEALTH) * 100))}%`;
    this.health.classList.toggle('low', s.health < 35);
    this.dead.classList.toggle('on', dead);
    this.cross.style.display = dead || s.driving ? 'none' : '';
    this.ammo.style.display = dead || s.driving ? 'none' : '';
    const car = s.driving && !dead && s.car !== undefined;
    this.car.style.display = car ? 'block' : 'none';
    if (car) {
      this.carBar.style.width = `${(s.car! * 100).toFixed(1)}%`;
      this.car.classList.toggle('low', s.car! < 0.45);
    }
    const w = WEAPONS[s.weapon];
    this.ammo.innerHTML = s.reloading ? `<span>…</span>RELOADING` : `<span>${s.ammo}</span>/ ${w?.magazine ?? 0} ${(w?.name ?? '').toUpperCase()}`;
    if (s.health < this.lastHealth - 0.5 && !dead) this.flash(this.hurt, 'on', 120);
    this.lastHealth = s.health;
  }

  /** A hit marker when one of our shots lands; red for a headshot. */
  marker(head: boolean): void {
    this.hit.classList.toggle('head', head);
    this.flash(this.hit, 'on', 90);
  }

  private flash(node: HTMLElement, cls: string, ms: number): void {
    node.classList.add(cls);
    this.timers.push(window.setTimeout(() => node.classList.remove(cls), ms));
  }

  dispose(): void {
    for (const t of this.timers) clearTimeout(t);
    this.root.remove();
    this.style.remove();
  }
}
