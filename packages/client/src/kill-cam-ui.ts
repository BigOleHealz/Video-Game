import { killCaption } from './kill-cam';
import type { DeathMessage } from '@game/shared';

const CSS = `.kc{position:fixed;inset:0;z-index:24;display:none;pointer-events:none;font:700 16px/1.3 system-ui,sans-serif;color:#fff;letter-spacing:.06em;text-transform:uppercase}
.kc.on{display:block}
.kc-bar{position:absolute;left:0;right:0;background:#000;height:10vh}
.kc-top{top:0}.kc-bottom{bottom:0;display:flex;align-items:center;justify-content:center}
.kc-caption{font-size:clamp(15px,3.2vw,26px);text-shadow:0 2px 6px rgba(0,0,0,.8)}
.kc-skip{position:absolute;right:calc(env(safe-area-inset-right,0px) + 14px);bottom:calc(10vh + 10px);padding:8px 14px;border-radius:18px;border:2px solid rgba(255,255,255,.6);background:rgba(16,20,26,.6);color:#fff;font:600 12px system-ui,sans-serif;letter-spacing:.04em;text-transform:none;pointer-events:auto;cursor:pointer;touch-action:manipulation}
.kc-tag{position:absolute;left:calc(env(safe-area-inset-left,0px) + 14px);top:calc(10vh + 10px);font-size:12px;opacity:.85}
body.kill-cam > :not(canvas):not(.kc):not(script):not(style){visibility:hidden!important}`;

/**
 * The kill cam's letterbox, caption and skip button (kill-cam.ts has the timing). Plain DOM over the canvas: the HUD is
 * hidden for its length, and any key or tap skips it.
 */
export class KillCamUi {
  readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private readonly caption = document.createElement('div');
  private readonly skip = document.createElement('button');
  private onSkip: (() => void) | null = null;

  constructor(touch: boolean) {
    this.style.textContent = CSS;
    this.root.className = 'kc';
    this.root.setAttribute('aria-live', 'polite');
    const top = document.createElement('div');
    top.className = 'kc-bar kc-top';
    const bottom = document.createElement('div');
    bottom.className = 'kc-bar kc-bottom';
    this.caption.className = 'kc-caption';
    bottom.append(this.caption);
    const tag = document.createElement('div');
    tag.className = 'kc-tag';
    tag.textContent = 'Replay';
    this.skip.type = 'button';
    this.skip.className = 'kc-skip';
    this.skip.textContent = touch ? 'Tap to skip' : 'Press any key to skip';
    this.skip.addEventListener('click', () => this.end());
    this.root.append(top, bottom, tag, this.skip);
    document.head.appendChild(this.style);
    document.body.appendChild(this.root);
  }

  get shown(): boolean {
    return this.root.classList.contains('on');
  }

  /** The caption now showing (tests). */
  get text(): string {
    return this.caption.textContent ?? '';
  }

  show(death: DeathMessage, onSkip: () => void): void {
    this.caption.textContent = killCaption(death);
    this.onSkip = onSkip;
    this.root.classList.add('on');
    document.body.classList.add('kill-cam');
    window.addEventListener('keydown', this.onKey, true);
    window.addEventListener('pointerdown', this.onPointer, true);
  }

  hide(): void {
    this.root.classList.remove('on');
    document.body.classList.remove('kill-cam');
    window.removeEventListener('keydown', this.onKey, true);
    window.removeEventListener('pointerdown', this.onPointer, true);
    this.onSkip = null;
  }

  dispose(): void {
    this.hide();
    this.root.remove();
    this.style.remove();
  }

  private end(): void {
    const done = this.onSkip;
    this.hide();
    done?.();
  }

  // A key or a tap skips it. Modifier keys alone and browser shortcuts don't (Cmd+R should reload, not skip).
  private onKey = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.key === 'Shift' || e.key === 'Control' || e.key === 'Alt' || e.key === 'Meta') return;
    this.end();
  };
  private onPointer = (): void => this.end();
}
