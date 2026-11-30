/**
 * iOS plays Web Audio in the "ambient" category, which the ring/silent switch mutes. Safari 16.4+
 * lets a page opt out with `navigator.audioSession.type = 'playback'`; where that API is missing
 * (older iOS, and browsers that wrap WebKit without exposing it), a media element that is playing
 * moves the page into the playback category instead. This keeps a silent clip looping in one,
 * started inside the first tap, so the game's Web Audio is heard with the switch on silent.
 */

/** A silent 8 kHz, 8-bit mono WAV `seconds` long (long enough that looping it costs nothing). */
export function silentWav(seconds: number, rate = 8000): Uint8Array<ArrayBuffer> {
  const samples = Math.max(1, Math.round(seconds * rate));
  const bytes = new Uint8Array(44 + samples);
  const view = new DataView(bytes.buffer);
  const text = (at: number, s: string): void => {
    for (let i = 0; i < s.length; i++) bytes[at + i] = s.charCodeAt(i);
  };
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples, true);
  text(8, 'WAVE');
  text(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, rate, true);
  view.setUint32(28, rate, true); // byte rate
  view.setUint16(32, 1, true); // block align
  view.setUint16(34, 8, true); // bits per sample
  text(36, 'data');
  view.setUint32(40, samples, true);
  bytes.fill(128, 44); // 8-bit PCM is unsigned: 128 is silence
  return bytes;
}

/** Whether the page can set its own audio session (and so doesn't need the silent element). */
export function hasAudioSession(nav: object = navigator): boolean {
  return (nav as { audioSession?: unknown }).audioSession !== undefined;
}

export class SilentKeepAlive {
  private el: HTMLAudioElement | null = null;
  private url = '';

  /** Call inside a tap or key press. Safe to call on every gesture: it only (re)starts a paused element. */
  start(): void {
    if (!this.el) {
      this.url = URL.createObjectURL(new Blob([silentWav(1)], { type: 'audio/wav' }));
      const el = new Audio(this.url);
      el.loop = true;
      el.setAttribute('playsinline', '');
      this.el = el;
    }
    if (this.el.paused) void this.el.play().catch(() => undefined);
  }

  get playing(): boolean {
    return !!this.el && !this.el.paused;
  }

  dispose(): void {
    if (this.el) {
      this.el.pause();
      this.el.removeAttribute('src');
      this.el.load();
      this.el = null;
    }
    if (this.url) URL.revokeObjectURL(this.url);
    this.url = '';
  }
}
