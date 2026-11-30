import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Recorded sounds the game plays, by name. Each entry lists source recordings under assets/audio
 * (without extension for the SFX library, which ships Ogg Opus and an AAC copy for older Safari).
 * `gain` is the level that balances the recording against the others (from the old game's mix).
 */
export interface SoundSource {
  /** Paths under assets/audio/sfx without extension, or a single-format file under assets/audio. */
  files: string[];
  gain?: number;
}

const n = (dir: string, name: string, count: number): string[] => Array.from({ length: count }, (_, i) => `${dir}/${name}-${i + 1}`);

export const SOUNDS: Record<string, SoundSource> = {
  carbine: { files: n('weapons', 'carbine', 6), gain: 1.6 },
  'carbine-far': { files: n('weapons', 'carbine-far', 2) },
  sidearm: { files: n('weapons', 'sidearm', 6), gain: 1.6 },
  'sidearm-far': { files: n('weapons', 'sidearm-far', 2) },
  rifle: { files: n('weapons', 'rifle', 4), gain: 1.7 },
  'rifle-far': { files: n('weapons', 'rifle-far', 1) },
  'bat-swing': { files: n('melee', 'bat-swing', 4) },
  'bat-hit': { files: n('melee', 'bat-hit', 4), gain: 1.3 },
  'sword-swing': { files: n('melee', 'sword-swing', 4) },
  'sword-hit': { files: n('melee', 'sword-hit', 4), gain: 1.3 },
  'metal-hit': { files: n('impacts', 'metal', 5) },
  explosion: { files: n('weapons', 'explosion', 5), gain: 1.5 },
  'explosion-far': { files: n('weapons', 'explosion-far', 3) },
  'bullet-flyby': { files: n('impacts', 'bullet-flyby', 6) },
  'bullet-metal': { files: n('impacts', 'bullet-metal', 4) },
  'bullet-glass': { files: n('impacts', 'bullet-glass', 3), gain: 1.2 },
  crash: { files: n('vehicles', 'crash', 3) },
  'engine-sedan': { files: ['vehicles/civilian-car'], gain: 2 },
  'engine-supercar': { files: ['vehicles/supercar-engine'], gain: 1.6 },
  'engine-supercar-high': { files: ['vehicles/supercar-engine-high'], gain: 1.6 },
  'step/concrete': { files: n('footsteps', 'concrete', 8) },
  'amb/neighborhood': { files: ['ambience/neighborhood'] },
  fire: { files: ['ambience/fire'], gain: 3 },
  /** The police helicopter's main rotor, a seamless loop. */
  rotor: { files: ['vehicles/rotor'], gain: 1.4 },
};

/** Recordings that exist in one format only (MP3 plays everywhere). Paths under assets/audio. */
export const SINGLE_FORMAT: Record<string, { file: string; gain?: number }> = {
  'tire-squeal': { file: 'tire-squeal.mp3' },
  /** The robber's line when the teller job starts (from the old game). */
  'bank-robbery': { file: 'bank-robbery.mp3' },
  /** The nylon swish of a made basket (an MP3 copy of outdoor-net.ogg, which Safari can't play everywhere). */
  'ball-net': { file: 'outdoor-net.mp3', gain: 1.2 },
  /** A window coming out and its shards landing (an MP3 copy of plate-glass.ogg, for Safari). */
  'plate-glass': { file: 'plate-glass.mp3', gain: 1.3 },
};

/** The artist-supplied songs, streamed one at a time (never decoded whole). */
export const MUSIC = ['greatest-rhymes-ever', 'alligator-chedda', 'leaky-garbage-drip', 'country-healy-trap', 'scoopin-dung'];

export interface SoundFile {
  ogg?: string;
  m4a?: string;
  mp3?: string;
}

export interface AudioManifest {
  sounds: Record<string, { gain: number; files: SoundFile[] }>;
  music: { id: string; file: string }[];
}

function ship(root: string, outRoot: string, source: string, ext: string): string {
  const bytes = readFileSync(join(root, source + ext));
  const name = `audio/${source.replace(/\//g, '__')}.${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}${ext}`;
  mkdirSync(join(outRoot, 'audio'), { recursive: true });
  copyFileSync(join(root, source + ext), join(outRoot, name));
  return name;
}

/** Copies the sounds into the build output under content-hashed names and returns their manifest. */
export function buildAudio(repo: string, outRoot: string): AudioManifest {
  const sfxRoot = join(repo, 'assets/audio/sfx');
  const audioRoot = join(repo, 'assets/audio');
  const sounds: AudioManifest['sounds'] = {};
  for (const [name, def] of Object.entries(SOUNDS)) {
    sounds[name] = { gain: def.gain ?? 1, files: def.files.map((f) => ({ ogg: ship(sfxRoot, outRoot, f, '.ogg'), m4a: ship(sfxRoot, outRoot, f, '.m4a') })) };
  }
  for (const [name, def] of Object.entries(SINGLE_FORMAT)) {
    const ext = def.file.slice(def.file.lastIndexOf('.'));
    sounds[name] = { gain: def.gain ?? 1, files: [{ [ext.slice(1)]: ship(audioRoot, outRoot, def.file.slice(0, -ext.length), ext) }] };
  }
  const music = MUSIC.map((id) => ({ id, file: ship(audioRoot, outRoot, id, '.mp3') }));
  return { sounds, music };
}

/** Source files the table names that are missing on disk (the test checks this is empty). */
export function missingSources(repo: string): string[] {
  const missing: string[] = [];
  for (const def of Object.values(SOUNDS)) for (const f of def.files) for (const ext of ['.ogg', '.m4a']) if (!existsSync(join(repo, 'assets/audio/sfx', f + ext))) missing.push(f + ext);
  for (const def of Object.values(SINGLE_FORMAT)) if (!existsSync(join(repo, 'assets/audio', def.file))) missing.push(def.file);
  for (const id of MUSIC) if (!existsSync(join(repo, 'assets/audio', `${id}.mp3`))) missing.push(`${id}.mp3`);
  return missing;
}
