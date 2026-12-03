/**
 * The home screen's theme. Streamed by an <audio> element (never decoded whole), looped, and started by the first tap
 * or key if the browser won't autoplay it (most won't before the page has been touched; iOS never does).
 * Muting here is the game's own mute (N in game), so a player who silenced the game isn't greeted by music.
 */
export class MenuMusic {
  readonly audio: HTMLAudioElement;
  private muted: boolean;
  private fade = 0;
  private disposed = false;
  private readonly unlock = (): void => this.tryPlay();

  constructor(
    url: string,
    muted: boolean,
    private readonly volume = 0.55,
  ) {
    this.muted = muted;
    this.audio = new Audio();
    this.audio.loop = true;
    this.audio.preload = 'auto';
    this.audio.volume = volume;
    this.audio.src = url;
    for (const type of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(type, this.unlock, { capture: true, passive: true });
    this.tryPlay();
  }

  get isMuted(): boolean {
    return this.muted;
  }

  /** Whether the music is audibly playing (for the button's state and tests). */
  get playing(): boolean {
    return !this.audio.paused && !this.muted;
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.audio.pause();
    else this.tryPlay();
  }

  /** Fades out over `ms`, then stops and lets the stream go. */
  stop(ms = 900): void {
    if (this.disposed) return;
    this.disposed = true;
    this.removeUnlock();
    clearInterval(this.fade);
    const from = this.audio.volume;
    const start = performance.now();
    const end = (): void => {
      clearInterval(this.fade);
      this.audio.pause();
      this.audio.removeAttribute('src');
      this.audio.load();
    };
    if (this.audio.paused || ms <= 0) {
      end();
      return;
    }
    this.fade = window.setInterval(() => {
      const t = Math.min(1, (performance.now() - start) / ms);
      this.audio.volume = from * (1 - t);
      if (t >= 1) end();
    }, 40);
  }

  private tryPlay(): void {
    if (this.disposed || this.muted || !this.audio.paused) return;
    this.audio.volume = this.volume;
    this.audio.play().then(() => this.removeUnlock(), () => { /* not yet allowed: the next tap tries again */ });
  }

  private removeUnlock(): void {
    for (const type of ['pointerdown', 'keydown', 'touchend'] as const) window.removeEventListener(type, this.unlock, { capture: true });
  }
}
