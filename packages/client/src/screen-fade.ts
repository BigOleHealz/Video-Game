/** A black flash over the page that fades out: hides the cut when a door takes you somewhere else. Owned by the world session. */
export class ScreenFade {
  private readonly el = document.createElement('div');
  private timer = 0;

  constructor() {
    Object.assign(this.el.style, { position: 'fixed', inset: '0', background: '#000', opacity: '0', pointerEvents: 'none', zIndex: '40', transition: 'opacity 0.45s ease-out' });
    this.el.dataset.role = 'screen-fade';
    document.body.appendChild(this.el);
  }

  /** Snaps to black, then fades back over about half a second. */
  flash(): void {
    window.clearTimeout(this.timer);
    this.el.style.transition = 'none';
    this.el.style.opacity = '1';
    // Two frames at black before the fade starts, so the cut is never seen.
    this.timer = window.setTimeout(() => {
      this.el.style.transition = 'opacity 0.45s ease-out';
      this.el.style.opacity = '0';
    }, 120);
  }

  dispose(): void {
    window.clearTimeout(this.timer);
    this.el.remove();
  }
}
