import { CastMode, FISH, FISHING_NOTICES, FishingActionCode, FishingPhase, fishWeightKg, GROUND_NAMES, type FishingFightView, type FishingStateMessage } from '@game/shared';
import { holdHint, keyTag, pressHint } from './input-hints';

const CSS = `
.fu{position:fixed;inset:0;z-index:27;pointer-events:none;font:600 13px system-ui,sans-serif;color:#eaf6f8;text-shadow:0 1px 2px rgba(0,0,0,.65)}
.fu button{pointer-events:auto;font:inherit;color:#8fd8e8;background:rgba(6,22,30,.72);border:1px solid rgba(143,216,232,.5);border-radius:8px;padding:6px 12px;min-height:40px;touch-action:manipulation;cursor:pointer}
.fu-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 132px);transform:translateX(-50%);background:rgba(6,22,30,.7);border-radius:999px;padding:7px 16px;white-space:nowrap;display:none;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis}
.fu-prompt.strike{background:rgba(190,60,30,.85);font-size:16px;animation:fu-pulse .35s ease-in-out infinite alternate}
@keyframes fu-pulse{from{transform:translateX(-50%) scale(1)}to{transform:translateX(-50%) scale(1.08)}}
.fu-meter{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 174px);transform:translateX(-50%);width:min(300px,70vw);display:none;flex-direction:column;gap:4px;align-items:stretch}
.fu-bar{position:relative;height:14px;border-radius:7px;background:rgba(6,22,30,.7);border:1px solid rgba(255,255,255,.35);overflow:hidden}
.fu-fill{position:absolute;left:0;top:0;bottom:0;width:0;border-radius:7px}
.fu-zone{position:absolute;top:0;bottom:0;right:0;width:15%;background:repeating-linear-gradient(45deg,rgba(255,60,40,.45) 0 4px,transparent 4px 8px)}
.fu-row{display:flex;justify-content:space-between;font-size:12px}
.fu-run{color:#ffb347;font-weight:800;letter-spacing:.06em}
.fu-rig{position:absolute;left:calc(env(safe-area-inset-left) + 14px);bottom:calc(env(safe-area-inset-bottom) + 210px);display:none}
.fu-rig.touch{left:auto;right:calc(env(safe-area-inset-right) + 14px);bottom:auto;top:calc(env(safe-area-inset-top,0px) + 128px)}
.fu-banner{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 86px);transform:translateX(-50%);background:rgba(6,22,30,.82);border:1px solid rgba(143,216,232,.6);border-radius:12px;padding:10px 18px;text-align:center;display:none;max-width:calc(100vw - 24px)}
.fu-banner b{display:block;font-size:18px;color:#ffe08a}
.fu-banner .rec{color:#ff8a5c;font-weight:800;letter-spacing:.08em}
.fu-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 52px);transform:translateX(-50%);background:rgba(6,22,30,.78);border-radius:10px;padding:6px 12px;display:none;white-space:nowrap}
`;

/** What the HUD needs each frame. */
export interface FishingHud {
  /** A rod out where the player can fish. */
  ready: boolean;
  phase: FishingPhase;
  /** Fire held to charge a cast: how far charged (0..1), or null. */
  charge: number | null;
  fight: FishingFightView | null;
  mode: number;
  /** The fishing ground under the lure, and its water depth, while it waits. */
  ground: number | null;
  water: number;
}

/** The line under the crosshair: what to do next. Pure, for tests (and the phone rule: no key names on touch). */
export function fishingPrompt(h: FishingHud, touch: boolean): string {
  if (!h.ready) return '';
  if (h.phase === FishingPhase.Strike) return `Strike! ${pressHint('reel', touch)} to set the hook`;
  if (h.phase === FishingPhase.Fight) {
    if (h.fight?.running || h.fight?.warning) return 'It’s running: let go!';
    return `${holdHint('reel', touch)} to reel in, let go when it runs`;
  }
  if (h.phase === FishingPhase.Out) {
    const where = h.ground !== null ? `${GROUND_NAMES[h.ground]}, ${Math.round(h.water)} m · ` : '';
    return `${where}Waiting for a bite · ${holdHint('reel', touch)} to reel in`;
  }
  if (h.charge !== null) return 'Let go to cast';
  return `${holdHint('cast', touch)} to cast, let go to throw`;
}

/** The rig button's label. */
export const rigLabel = (mode: number, touch: boolean): string => (touch ? (mode === CastMode.Mid ? 'RIG: MID-WATER' : 'RIG: BOTTOM') : `Rig: ${mode === CastMode.Mid ? 'mid-water' : 'bottom'}${keyTag('I', touch)}`);

/** A landing's banner: the species, its size and weight, and what it's worth. */
export function landedLine(l: NonNullable<FishingStateMessage['landed']>): { title: string; detail: string } {
  const f = FISH[l.kind]!;
  const kg = fishWeightKg(l.kind as never, l.lengthCm);
  return { title: f.name, detail: `${l.lengthCm} cm · ${kg.toFixed(1)} kg · ${l.kept ? `+$${l.value.toLocaleString('en-US')}` : 'let go: bag full'}` };
}

/** Tension's colour: green, through amber, to red near breaking. */
export function tensionColour(t: number): string {
  const hue = Math.round(120 * Math.max(0, Math.min(1, 1 - (t - 0.2) / 0.7)));
  return `hsl(${hue} 85% 50%)`;
}

/**
 * The fishing HUD: the prompt, the cast's power and the fight's tension bar, the rig switch, the landing banner and the
 * server's replies. Plain DOM; the rig switch is a button on touch and I on a keyboard.
 */
export class FishingUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly prompt = document.createElement('div');
  private readonly meter = document.createElement('div');
  private readonly bar = document.createElement('div');
  private readonly fill = document.createElement('div');
  private readonly zone = document.createElement('div');
  private readonly row = document.createElement('div');
  private readonly left = document.createElement('span');
  private readonly right = document.createElement('span');
  private readonly rig = document.createElement('button');
  private readonly banner = document.createElement('div');
  private readonly toast = document.createElement('div');
  private state: FishingStateMessage | null = null;
  private noticeSeq = -1;
  private landedSeq = -1;
  private bannerUntil = 0;
  private toastUntil = 0;
  private shown = '';
  private ready = false;
  /** Shown lines, for tests and the debug hook. */
  promptText = '';

  constructor(
    private readonly send: (action: number, power: number, mode: number) => void,
    private readonly touch: boolean,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'fu';
    this.prompt.className = 'fu-prompt';
    this.meter.className = 'fu-meter';
    this.bar.className = 'fu-bar';
    this.fill.className = 'fu-fill';
    this.zone.className = 'fu-zone';
    this.row.className = 'fu-row';
    this.rig.className = touch ? 'fu-rig touch' : 'fu-rig';
    this.banner.className = 'fu-banner';
    this.toast.className = 'fu-toast';
    this.bar.append(this.fill, this.zone);
    this.row.append(this.left, this.right);
    this.meter.append(this.bar, this.row);
    this.root.append(this.prompt, this.meter, this.rig, this.banner, this.toast);
    document.body.appendChild(this.root);
    this.rig.addEventListener('click', this.switchRig);
    window.addEventListener('keydown', this.onKey);
  }

  get latest(): FishingStateMessage | null {
    return this.state;
  }

  /** The banner's text while it shows, '' otherwise (tests). */
  get bannerText(): string {
    return this.banner.style.display === 'block' ? this.banner.textContent ?? '' : '';
  }

  update(message: FishingStateMessage): void {
    const first = this.noticeSeq < 0;
    this.state = message;
    if (message.noticeSeq !== this.noticeSeq) {
      this.noticeSeq = message.noticeSeq;
      const text = FISHING_NOTICES[message.notice] ?? '';
      // The landing has its own banner; the prompt line says "Fish on".
      if (!first && text && text !== 'Landed!' && text !== 'Fish on! Hold to reel.') this.showToast(text);
    }
    if (message.landedSeq !== this.landedSeq) {
      const wasFirst = this.landedSeq < 0;
      this.landedSeq = message.landedSeq;
      if (!wasFirst && message.landed) {
        const { title, detail } = landedLine(message.landed);
        this.banner.replaceChildren();
        const b = document.createElement('b');
        b.textContent = title;
        this.banner.append(b, document.createTextNode(detail));
        if (message.landed.record) {
          const rec = document.createElement('div');
          rec.className = 'rec';
          rec.textContent = 'RECORD FISH';
          this.banner.append(rec);
        }
        this.banner.style.display = 'block';
        this.bannerUntil = performance.now() + 4000;
      }
    }
  }

  frame(h: FishingHud): void {
    this.ready = h.ready;
    const text = fishingPrompt(h, this.touch);
    this.promptText = text;
    const strike = h.ready && h.phase === FishingPhase.Strike;
    const key = `${text}|${strike}`;
    if (key !== this.shown) {
      this.shown = key;
      this.prompt.textContent = text;
      this.prompt.style.display = text ? 'block' : 'none';
      this.prompt.classList.toggle('strike', strike);
    }
    // The bar: a cast's power while charging, the line's tension in a fight.
    const f = h.ready && h.phase === FishingPhase.Fight ? h.fight : null;
    const charging = h.ready && h.phase === FishingPhase.Idle && h.charge !== null;
    this.meter.style.display = f || charging ? 'flex' : 'none';
    if (f) {
      this.fill.style.width = `${Math.round(f.tension * 100)}%`;
      this.fill.style.background = tensionColour(f.tension);
      this.zone.style.display = 'block';
      this.left.textContent = f.running || f.warning ? 'RUN!' : 'Tension';
      this.left.className = f.running || f.warning ? 'fu-run' : '';
      this.right.textContent = `${Math.round(f.lineOut)} m of line`;
    } else if (charging) {
      this.fill.style.width = `${Math.round((h.charge ?? 0) * 100)}%`;
      this.fill.style.background = '#8fd8e8';
      this.zone.style.display = 'none';
      this.left.textContent = 'Cast';
      this.left.className = '';
      this.right.textContent = '';
    }
    const rigShown = h.ready && (h.phase === FishingPhase.Idle || h.phase === FishingPhase.Out);
    this.rig.style.display = rigShown ? 'block' : 'none';
    const label = rigLabel(this.state?.mode ?? h.mode, this.touch);
    if (this.rig.textContent !== label) this.rig.textContent = label;
    const now = performance.now();
    if (this.bannerUntil && now > this.bannerUntil) {
      this.bannerUntil = 0;
      this.banner.style.display = 'none';
    }
    if (this.toastUntil && now > this.toastUntil) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.rig.removeEventListener('click', this.switchRig);
    this.root.remove();
    this.style.remove();
  }

  private showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.style.display = 'block';
    this.toastUntil = performance.now() + 2600;
  }

  private switchRig = (): void => {
    const mode = (this.state?.mode ?? CastMode.Bottom) === CastMode.Mid ? CastMode.Bottom : CastMode.Mid;
    this.send(FishingActionCode.Mode, 0, mode);
  };

  private onKey = (e: KeyboardEvent): void => {
    if (e.code !== 'KeyI' || e.repeat || !this.ready) return;
    this.switchRig();
  };
}
