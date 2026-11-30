import { clubSlot } from '@game/shared';
import { Chain, type Bus } from './chain';
import { placement, PROFILES, type Listener } from './spatial';

/** Beyond this (m) the club's music is off and its voice released. */
const RANGE = 75;

/**
 * Four bars of original house music at `tempo`, rendered once at 16 kHz (ported from the old game's
 * beach-club-music.js): kick, clap, hats, a sub bass line and stabbed chords. Deterministic: no randomness but a
 * seeded LCG for the noise, so it renders the same everywhere.
 */
export function renderHouseLoop(ctx: BaseAudioContext, tempo: number): AudioBuffer {
  const rate = 16000;
  const beat = 60 / tempo;
  const tau = 2 * Math.PI;
  const buffer = ctx.createBuffer(1, Math.round(rate * beat * 16), rate);
  const samples = buffer.getChannelData(0);
  const bass = [55, 43.65, 65.41, 49];
  const third = [1.189, 1.26, 1.26, 1.189];
  let seed = 19;
  let previous = 0;
  for (let i = 0; i < samples.length; i++) {
    const t = i / rate;
    const b = t / beat;
    const bar = Math.floor(b / 4) % 4;
    const quarter = (b % 1) * beat;
    const eighth = (b % 0.5) * beat;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    const high = noise - previous;
    previous = noise;
    const kick = 0.46 * Math.sin(tau * (50 * quarter + 2 * (1 - Math.exp(-quarter * 42)))) * Math.exp(-quarter * 18);
    const clap = Math.floor(b) % 2 ? 0.15 * high * Math.exp(-quarter * 28) : 0;
    const hat = (b % 1 > 0.5 ? 0.09 : 0.038) * high * Math.exp(-eighth * 65);
    const pulse = ((b + 0.5) % 1) * beat;
    const hz = bass[bar]!;
    const phase = tau * hz * pulse;
    const sub = 0.26 * Math.sin(phase) * Math.exp(-pulse * 9) * Math.min(1, pulse * 140);
    const keys = (Math.sin(phase * 4) + Math.sin(phase * 4 * third[bar]!) + Math.sin(phase * 6)) * 0.052 * Math.exp(-pulse * 12) * Math.min(1, pulse * 90);
    samples[i] = (kick + sub + clap + hat + keys) * Math.min(1, i / 60, (samples.length - 1 - i) / 60);
  }
  return buffer;
}

/** A 1-sample silent WAV. Playing it inside a tap marks the element as allowed to play later on iOS. */
const SILENT_WAV = 'data:audio/wav;base64,UklGRiYAAABXQVZFZm10IBAAAAABAAEAESsAABErAAABAAgAZGF0YQIAAACA';
/** A listener's song may drift this far (s) from the world clock before it is pulled back. */
const DRIFT = 0.7;

export interface ClubTrack {
  url: string;
  /** Seconds. */
  duration: number;
}

/**
 * The Beach Club's DJ, placed like any other sound (distance, panning, air, the outdoor reverb). With a playlist it
 * streams the artist's songs through one media element, scheduled from the world clock (`clubSlot`) so everyone in the
 * room hears the same song at the same second; without one, or if streaming fails, it plays the synthesized house
 * loop, started in step with the same clock so the lights still pulse to the beat.
 */
export class ClubMusic {
  private buffer: AudioBuffer | null = null;
  private voice: { src: AudioBufferSourceNode; gain: GainNode; chain: Chain } | null = null;
  private stream: { el: HTMLAudioElement; source: MediaElementAudioSourceNode; gain: GainNode; chain: Chain } | null = null;
  private streamFailed = false;
  private track = -1;
  private ready = false;
  private clock = 0;
  private checked = -1;
  private releaseTimer: ReturnType<typeof setTimeout> | null = null;
  /** The song now playing (its url), for tests and the debug state. */
  current = '';

  constructor(
    private bus: Bus,
    private tempo: number,
    private at: { x: number; y: number; z: number },
    private level = 0.9,
    private playlist: ClubTrack[] = [],
  ) {}

  get streaming(): boolean {
    return !!this.stream && this.ready && !this.stream.el.paused;
  }

  /** Call inside a user gesture: lets the element start later without one (iOS). */
  prime(): void {
    if (this.playlist.length === 0 || this.streamFailed) return;
    const el = this.ensureStream().el;
    if (el.src) return;
    el.src = SILENT_WAV;
    void el.play().then(() => el.pause()).catch(() => undefined);
  }

  update(listener: Listener, seconds: number): void {
    const d = Math.hypot(this.at.x - listener.x, this.at.z - listener.z);
    if (d > RANGE) {
      this.release();
      return;
    }
    if (this.releaseTimer) {
      clearTimeout(this.releaseTimer);
      this.releaseTimer = null;
    }
    this.clock = seconds;
    const p = placement(listener, this.at, PROFILES.music);
    if (this.playlist.length > 0 && !this.streamFailed) {
      this.updateStream(seconds);
      this.stream?.chain.place(p, 1, 0.1);
      return;
    }
    if (!this.voice) {
      this.buffer ??= renderHouseLoop(this.bus.ctx, this.tempo);
      const chain = new Chain(this.bus, PROFILES.music.echo);
      const gain = this.bus.ctx.createGain();
      gain.gain.value = 0;
      const src = this.bus.ctx.createBufferSource();
      src.buffer = this.buffer;
      src.loop = true;
      src.connect(gain).connect(chain.input);
      src.start(0, seconds % this.buffer.duration);
      gain.gain.setTargetAtTime(this.level, this.bus.ctx.currentTime, 0.8);
      this.voice = { src, gain, chain };
    }
    this.voice.chain.place(p, 1, 0.1);
  }

  private ensureStream(): NonNullable<ClubMusic['stream']> {
    if (this.stream) return this.stream;
    const el = new Audio();
    el.preload = 'none';
    el.crossOrigin = 'anonymous';
    el.addEventListener('error', () => {
      if (!el.src || el.src.startsWith('data:')) return;
      // A song that will not load: fall back to the house loop rather than leave the club silent.
      this.streamFailed = true;
      this.disposeStream();
    });
    el.addEventListener('loadedmetadata', () => {
      if (el.src.startsWith('data:')) return;
      this.ready = true;
      this.seek(el);
      void el.play().catch(() => undefined);
    });
    const gain = this.bus.ctx.createGain();
    gain.gain.value = 0;
    const source = this.bus.ctx.createMediaElementSource(el);
    const chain = new Chain(this.bus, PROFILES.music.echo);
    source.connect(gain).connect(chain.input);
    this.stream = { el, source, gain, chain };
    return this.stream;
  }

  /** Puts the element where the world clock says the song is now (the clock has moved on while it loaded). */
  private seek(el: HTMLAudioElement): void {
    const slot = clubSlot(this.clock, this.playlist.map((t) => t.duration));
    if (slot && slot.track === this.track) el.currentTime = slot.offset;
  }

  private updateStream(clock: number): void {
    const slot = clubSlot(clock, this.playlist.map((t) => t.duration));
    if (!slot) {
      this.streamFailed = true;
      return;
    }
    const { el, gain } = this.ensureStream();
    if (slot.track !== this.track) {
      this.track = slot.track;
      this.ready = false;
      this.current = this.playlist[slot.track]!.url;
      el.src = this.current;
      el.load();
      gain.gain.setTargetAtTime(this.level, this.bus.ctx.currentTime, 0.8);
      return;
    }
    if (!this.ready) return;
    if (el.paused) void el.play().catch(() => undefined);
    // Check the drift about once a second; a seek is audible, so only correct a real difference.
    if (Math.floor(clock) !== this.checked) {
      this.checked = Math.floor(clock);
      if (Math.abs(el.currentTime - slot.offset) > DRIFT) el.currentTime = slot.offset;
    }
    gain.gain.setTargetAtTime(this.level, this.bus.ctx.currentTime, 0.8);
  }

  private release(): void {
    const v = this.voice;
    if (v) {
      this.voice = null;
      v.gain.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.3);
      setTimeout(() => {
        try { v.src.stop(); } catch { /* already stopped */ }
        v.src.disconnect();
        v.gain.disconnect();
        v.chain.dispose();
      }, 1500);
    }
    // Out of earshot the song stops downloading and playing; the element stays so iOS keeps its permission.
    const st = this.stream;
    if (st && !this.releaseTimer && this.track >= 0) {
      st.gain.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.3);
      this.releaseTimer = setTimeout(() => {
        this.releaseTimer = null;
        st.el.pause();
        st.el.removeAttribute('src');
        st.el.load();
        this.track = -1;
        this.ready = false;
        this.current = '';
      }, 1500);
    }
  }

  private disposeStream(): void {
    const st = this.stream;
    this.stream = null;
    this.track = -1;
    this.ready = false;
    this.current = '';
    if (!st) return;
    st.el.pause();
    st.el.removeAttribute('src');
    st.el.load();
    st.source.disconnect();
    st.gain.disconnect();
    st.chain.dispose();
  }

  dispose(): void {
    if (this.releaseTimer) clearTimeout(this.releaseTimer);
    this.releaseTimer = null;
    this.disposeStream();
    const v = this.voice;
    this.voice = null;
    if (!v) return;
    try { v.src.stop(); } catch { /* already stopped */ }
    v.src.disconnect();
    v.gain.disconnect();
    v.chain.dispose();
  }
}
