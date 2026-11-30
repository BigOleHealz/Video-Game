import { pickTake } from './spatial';

export interface SoundFile {
  ogg?: string;
  m4a?: string;
  mp3?: string;
}

/** The `audio` section the asset build writes into manifest.json (see tools/assets/src/audio.ts). */
export interface AudioManifest {
  sounds: Record<string, { gain: number; files: SoundFile[] }>;
  music: { id: string; file: string; duration?: number }[];
}

export const AUDIO_BASE = `${import.meta.env.BASE_URL}game-assets/`;

/** Loads the audio manifest, or null when the asset build has not been run. */
export async function loadAudioManifest(fetchFn: typeof fetch = fetch): Promise<AudioManifest | null> {
  try {
    const res = await fetchFn(`${AUDIO_BASE}manifest.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    return ((await res.json()) as { audio?: AudioManifest }).audio ?? null;
  } catch {
    return null;
  }
}

/** Decoded recordings by sound name. Ogg Opus first; browsers that cannot decode it fall back to the AAC copies. */
export class SoundBank {
  private buffers = new Map<string, AudioBuffer[]>();
  private recent = new Map<string, number>();
  private loading = new Map<string, Promise<void>>();
  private preferM4a: boolean;
  private disposed = false;

  constructor(
    private ctx: BaseAudioContext,
    private manifest: AudioManifest,
    canPlayOpus: boolean = typeof Audio !== 'undefined' && new Audio().canPlayType('audio/ogg; codecs="opus"') !== '',
  ) {
    this.preferM4a = !canPlayOpus;
  }

  private async decode(file: SoundFile): Promise<AudioBuffer> {
    const order = file.mp3 ? [file.mp3] : this.preferM4a ? [file.m4a, file.ogg] : [file.ogg, file.m4a];
    let last: unknown = new Error('no file');
    for (const path of order) {
      if (!path) continue;
      try {
        const res = await fetch(AUDIO_BASE + path);
        if (!res.ok) throw new Error(`missing ${path}`);
        const buffer = await this.ctx.decodeAudioData(await res.arrayBuffer());
        if (path.endsWith('.m4a')) this.preferM4a = true;
        return buffer;
      } catch (e) {
        last = e;
      }
    }
    throw last;
  }

  /** Loads and decodes every take of these sounds once; a take that fails is left out. */
  load(names: readonly string[]): Promise<void> {
    return Promise.all(
      names.map((name) => {
        const entry = this.manifest.sounds[name];
        if (!entry) return Promise.resolve();
        let job = this.loading.get(name);
        if (!job) {
          job = Promise.all(entry.files.map((f) => this.decode(f).catch(() => null))).then((takes) => {
            const ready = takes.filter((b): b is AudioBuffer => b !== null);
            if (ready.length && !this.disposed) this.buffers.set(name, ready);
          });
          this.loading.set(name, job);
        }
        return job;
      }),
    ).then(() => undefined);
  }

  has(name: string): boolean {
    return this.buffers.has(name);
  }

  get loaded(): string[] {
    return [...this.buffers.keys()];
  }

  gain(name: string): number {
    return this.manifest.sounds[name]?.gain ?? 1;
  }

  /** A take that is not the one just played. */
  pick(name: string, seed: number): AudioBuffer | null {
    const takes = this.buffers.get(name);
    if (!takes) return null;
    const index = pickTake(takes.length, seed, this.recent.get(name) ?? -1);
    this.recent.set(name, index);
    return takes[index]!;
  }

  /** The first take, for loops. */
  loop(name: string): AudioBuffer | null {
    return this.buffers.get(name)?.[0] ?? null;
  }

  dispose(): void {
    this.disposed = true;
    this.buffers.clear();
    this.loading.clear();
    this.recent.clear();
  }
}
