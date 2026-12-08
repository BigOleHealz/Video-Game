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
  /** Real firearm recordings. Carbine: M16/M4 live fire from US military training footage (qubodup, CC0). Sidearm: 9 mm on a range and a Beretta M9 (johanwestling, vabadus, CC0). Rifle: Tikka T3 (Free Firearms SFX Library, CC0). `-far` is the distant take, `-own` the close one with the shooter's own reflections, `-room` the reverberant tail of an indoor range, added when the listener is indoors. See CREDITS.md. */
  carbine: { files: n('weapons', 'carbine', 8), gain: 1.4 },
  'carbine-far': { files: n('weapons', 'carbine-far', 4), gain: 1.2 },
  'carbine-own': { files: n('weapons', 'carbine-own', 8), gain: 1.4 },
  'carbine-room': { files: n('weapons', 'carbine-room', 3), gain: 0.9 },
  /** The tank's coax machine gun: the AR-15 (Free Firearms SFX Library, CC0) takes the carbine used before its real-recording rework, kept for the tank. */
  coax: { files: n('weapons', 'coax', 5), gain: 1.4 },
  'coax-far': { files: n('weapons', 'coax-far', 4), gain: 1.2 },
  'coax-own': { files: n('weapons', 'coax-own', 5), gain: 1.4 },
  sidearm: { files: n('weapons', 'sidearm', 7), gain: 1.4 },
  'sidearm-far': { files: n('weapons', 'sidearm-far', 4), gain: 1.3 },
  'sidearm-own': { files: n('weapons', 'sidearm-own', 7), gain: 1.4 },
  'sidearm-room': { files: n('weapons', 'sidearm-room', 3), gain: 0.9 },
  rifle: { files: n('weapons', 'rifle', 4), gain: 1.5 },
  'rifle-far': { files: n('weapons', 'rifle-far', 4), gain: 1.3 },
  'rifle-own': { files: n('weapons', 'rifle-own', 4), gain: 1.5 },
  /** The shotgun's report: the old heavy-rifle recording, played pitched down (see GameAudio.gunshot). Unchanged. */
  'shotgun-boom': { files: n('weapons', 'shotgun-boom', 4), gain: 1.7 },
  'shotgun-boom-far': { files: n('weapons', 'shotgun-boom-far', 1) },
  'bat-swing': { files: n('melee', 'bat-swing', 4) },
  'bat-hit': { files: n('melee', 'bat-hit', 4), gain: 1.3 },
  'sword-swing': { files: n('melee', 'sword-swing', 4) },
  'sword-hit': { files: n('melee', 'sword-hit', 4), gain: 1.3 },
  'metal-hit': { files: n('impacts', 'metal', 5) },
  explosion: { files: n('weapons', 'explosion', 5), gain: 1.5 },
  'explosion-far': { files: n('weapons', 'explosion-far', 3) },
  /** The rocket launcher's report: the RPG launch recording (credited under weapons). */
  launch: { files: n('weapons', 'launch', 1), gain: 1.4 },
  /** The mortar firing: a real M224 60 mm mortar (Nanashi, CC BY 4.0), and a shell coming down, the incoming rush and whistle that end at its impact (built by tools/audio/mortar-sounds.py; see CREDITS.md). */
  mortar: { files: n('weapons', 'mortar', 1), gain: 1.5 },
  'mortar-incoming': { files: n('weapons', 'mortar-incoming', 1), gain: 1.3 },
  /** A rocket motor in flight, a seamless loop (synthesized in-house, see assets/audio/sfx/CREDITS.md). */
  rocket: { files: n('weapons', 'rocket', 1), gain: 1.2 },
  /** The flamethrower's roar while it sprays, a seamless loop (Nox_Sound, credited under ambience). */
  flamethrower: { files: ['ambience/flamethrower'], gain: 1.6 },
  /** The flamethrower catching as it starts, and sputtering out as it stops (built from that roar, see tools/audio/flame-edges.py). */
  'flame-ignite': { files: n('weapons', 'flame-ignite', 1), gain: 1.5 },
  'flame-tail': { files: n('weapons', 'flame-tail', 1), gain: 1.4 },
  /** One round of an aircraft's gun (the Apache's 30 mm chain gun, the F-35's cannon): a heavy machine gun's report, played pitched down, once per round at the gun's real rate. `-far` is its long distant take. */
  /** The Apache's M230 30 mm chain gun: one real recording of a burst (supplied by the owner, see CREDITS.md), the start plus a steady stretch that loops while it fires (loop points in client/src/audio/gun-bursts.ts), and its tail. The F-35B's cannon: real recordings (CC0), one clip per round, plus a far-field take with its outdoor tail. */
  chain: { files: n('weapons', 'chain', 1), gain: 1.4 },
  'chain-tail': { files: n('weapons', 'chain-tail', 1), gain: 1.4 },
  cannon: { files: n('weapons', 'cannon', 8), gain: 1.6 },
  'cannon-far': { files: n('weapons', 'cannon-far', 1), gain: 1.3 },
  /** Where a round lands: in dirt or concrete, and in a body. */
  'bullet-ground': { files: n('impacts', 'bullet-ground', 6), gain: 1.4 },
  'bullet-body': { files: n('impacts', 'bullet-body', 4), gain: 1.3 },
  /** Someone crushed under falling rubble: a wet bone crunch over a flesh thud and a splat (three takes mixed from CC0 recordings, see CREDITS.md). */
  'body-crush': { files: n('impacts', 'body-crush', 3), gain: 1.5 },
  /** A tower giving way as it starts to topple: the frame groaning, the structure cracking apart, the ground rumbling (CC0 mix, see sfx/CREDITS.md). */
  'topple-creak': { files: n('impacts', 'topple-creak', 2), gain: 1.4 },
  'bullet-flyby': { files: n('impacts', 'bullet-flyby', 6) },
  'bullet-metal': { files: n('impacts', 'bullet-metal', 4) },
  'bullet-glass': { files: n('impacts', 'bullet-glass', 3), gain: 1.2 },
  /** Where a round lands, by surface. Concrete and dirt are the two halves of the old ground set (FilmmakersManual, CC0), wood is new, and a ricochet sings off hard surfaces now and then. */
  'bullet-concrete': { files: n('impacts', 'bullet-ground', 3), gain: 1.4 },
  'bullet-dirt': { files: ['impacts/bullet-ground-4', 'impacts/bullet-ground-5', 'impacts/bullet-ground-6'], gain: 1.4 },
  'bullet-wood': { files: n('impacts', 'bullet-wood', 3), gain: 1.3 },
  ricochet: { files: n('impacts', 'ricochet', 5), gain: 0.8 },
  'water-pop': { files: n('impacts', 'water-pop', 2), gain: 1 },
  /** Gun handling (CC0, see CREDITS.md): reloads by weapon class, the dry click, the draw, and casings by ground. Loaded the first time a gun is heard. */
  'reload-carbine': { files: n('weapons', 'reload-carbine', 2), gain: 1.2 },
  'reload-sidearm': { files: n('weapons', 'reload-sidearm', 2), gain: 1.2 },
  'reload-shotgun': { files: n('weapons', 'reload-shotgun', 2), gain: 1.2 },
  'reload-rifle': { files: n('weapons', 'reload-rifle', 2), gain: 1.2 },
  'dry-sidearm': { files: n('weapons', 'dry-sidearm', 1), gain: 1.5 },
  'dry-carbine': { files: n('weapons', 'dry-carbine', 1), gain: 1.5 },
  'dry-shotgun': { files: n('weapons', 'dry-shotgun', 1), gain: 1.3 },
  'dry-rifle': { files: n('weapons', 'dry-rifle', 1), gain: 1.4 },
  draw: { files: n('weapons', 'draw', 4), gain: 1.1 },
  'casing-hard': { files: n('weapons', 'casing-hard', 4), gain: 1.3 },
  'casing-metal': { files: n('weapons', 'casing-metal', 4), gain: 1.2 },
  'casing-wood': { files: n('weapons', 'casing-wood', 3), gain: 1.4 },
  'casing-soft': { files: n('weapons', 'casing-soft', 4), gain: 1.6 },
  crash: { files: n('vehicles', 'crash', 3) },
  /** A heavier crash over the crunch from about 30 km/h, a side-swipe's scrape, and the windows going in a hard hit (CC0, see sfx/CREDITS.md). Fetched the first time one plays. */
  'crash-heavy': { files: ['vehicles/crash-4', 'vehicles/crash-5'], gain: 1.3 },
  'car-scrape': { files: n('impacts', 'car-scrape', 2), gain: 1.2 },
  'car-glass': { files: n('impacts', 'car-glass', 4), gain: 1.1 },
  /** Car doors (Nox_Sound, CC0): opening and slamming as people get in and out, and in a carjack. Fetched the first time one plays. */
  'car-door-open': { files: n('vehicles', 'door-open', 3), gain: 1.2 },
  'car-door-close': { files: n('vehicles', 'door-close', 4), gain: 1.3 },
  /** Car horns: each one's steady note, looped while it's held (client/src/audio/horns.ts picks one per model). Fetched the first time a horn sounds. */
  'horn-car': { files: ['vehicles/horn-car'], gain: 1.2 },
  'horn-truck': { files: ['vehicles/horn-truck'], gain: 1.2 },
  'horn-compact': { files: ['vehicles/horn-compact'], gain: 1.2 },
  /**
   * Each car model's engine (client/src/audio/car-voices.ts): an idle per engine family and an on-load run, pitched by the
   * gear and revs (CC0, see sfx/CREDITS.md). Fetched the first time a car of that model is heard; the saloon stands in until then.
   */
  'engine-idle-four': { files: ['vehicles/engine-idle-four'], gain: 1.6 },
  'engine-idle-v8': { files: ['vehicles/engine-idle-v8'], gain: 1.6 },
  'engine-idle-muscle': { files: ['vehicles/engine-idle-muscle'], gain: 1.6 },
  'engine-idle-sport': { files: ['vehicles/engine-idle-sport'], gain: 1.6 },
  'engine-run-six': { files: ['vehicles/engine-run-six'], gain: 1.8 },
  'engine-run-v8': { files: ['vehicles/engine-run-v8'], gain: 1.8 },
  /** Tyres rolling: a gravel road, played low-passed as the road's roar on paving and full on sand and grass (CC0). */
  'tyre-gravel': { files: ['vehicles/tyre-gravel'], gain: 1.3 },
  'engine-sedan': { files: ['vehicles/civilian-car'], gain: 2 },
  'engine-supercar': { files: ['vehicles/supercar-engine'], gain: 1.6 },
  'engine-supercar-high': { files: ['vehicles/supercar-engine-high'], gain: 1.6 },
  /** Boats: an outboard (speedboat and RIB, and the jet ski pitched up), the cruiser's diesel inboard (a truck's diesel idle), and the hull's wash. */
  'engine-outboard': { files: ['vehicles/outboard'], gain: 1.8 },
  'engine-inboard': { files: ['vehicles/civilian-truck'], gain: 1.8 },
  /** The jet ski: a real two-stroke PWC (jetski by sagetyrtle, CC0; see CREDITS.md) as an idle, a steady run and a harder, brighter run, crossfaded by the throttle. */
  'jetski-idle': { files: ['vehicles/jetski-idle'], gain: 1.9 },
  'jetski-run': { files: ['vehicles/jetski-run'], gain: 1.9 },
  'jetski-hard': { files: ['vehicles/jetski-hard'], gain: 1.9 },
  /** The tank: a Leopard 2A4's diesel and its tracks rattling, a seamless loop (JoniHeinonen, CC BY 3.0; see CREDITS.md). */
  'engine-tank': { files: ['vehicles/tank-engine'], gain: 2.4 },
  /** The tank's other layers, all real tracked armour (CC0, see CREDITS.md): an M1A1's gas turbine whine, track clatter, and the squeal of tracks under a turn. */
  'tank-turbine': { files: ['vehicles/tank-turbine'], gain: 2.2 },
  'tank-tracks': { files: ['vehicles/tank-tracks'], gain: 2.2 },
  'tank-squeal': { files: ['vehicles/tank-squeal'], gain: 2.0 },
  /** A Chieftain tank crushing a car (nicStage, CC BY 4.0; see CREDITS.md). */
  'tank-crush': { files: ['vehicles/tank-crush'], gain: 1.5 },
  /** Steel folding and scraping under the tank, layered over it (mixed from Freesound recordings, see CREDITS.md). */
  'car-crush-metal': { files: ['vehicles/car-crush-metal'], gain: 1.6 },
  'boat-wash': { files: ['vehicles/wake'], gain: 1.4 },
  /** The destroyer's engines: a diesel's drone slowed and low-passed for a big ship (FillSoko, CC0), and her horn (tierrafilm, CC0). The Sawgrass airboat: a propeller aircraft's drone over an unmuffled engine (77Pacer and Mozfoo, CC0). See CREDITS.md. */
  'engine-ship': { files: ['vehicles/ship-engine'], gain: 2 },
  'engine-airboat': { files: ['vehicles/airboat-run'], gain: 2 },
  'ship-horn': { files: ['vehicles/ship-horn'], gain: 1.5 },
  /** The destroyer's 5-inch Mk 45 (howitzer recordings by qubodup and a big-reverb gun, CC0), the Phalanx's Gatling burst (mikewest, CC0) and a vertical-launch missile's ignition (qubodup, CC0). */
  'naval-gun': { files: n('weapons', 'naval-gun', 3), gain: 1.5 },
  'naval-gun-far': { files: n('weapons', 'naval-gun-far', 1), gain: 1.4 },
  phalanx: { files: ['weapons/phalanx'], gain: 1.4 },
  'phalanx-tail': { files: ['weapons/phalanx-tail'], gain: 1.4 },
  'vls-launch': { files: ['weapons/vls-launch'], gain: 1.5 },
  /** Alligators (craigsmith and Tmd17, CC0): bellowing growls, and a hiss for a warning. Fetched the first time one is heard. */
  'gator-growl': { files: n('animals', 'gator-growl', 3), gain: 1.4 },
  'gator-hiss': { files: n('animals', 'gator-hiss', 1), gain: 1.4 },
  /** Whales (CC0, see CREDITS.md): humpback song phrases heard underwater, a blow at the surface, a breach's crash and a sperm whale's clicks (synthesised). Fetched the first time a whale is heard. */
  'whale-song': { files: n('animals', 'whale-song', 4), gain: 1.2 },
  'whale-blow': { files: n('animals', 'whale-blow', 2), gain: 1.4 },
  'whale-breach': { files: n('animals', 'whale-breach', 1), gain: 1.6 },
  'sperm-clicks': { files: n('animals', 'sperm-clicks', 1), gain: 1 },
  'step/concrete': { files: n('footsteps', 'concrete', 8) },
  'amb/neighborhood': { files: ['ambience/neighborhood'] },
  /** Sawgrass Island by day (kvgarlic's swamp soundscape, CC0): insects, songbirds and a woodpecker, in place of the town's hum out on the marsh. Fetched on the way there. */
  'amb/marsh': { files: ['ambience/marsh-day'], gain: 3.5 },
  fire: { files: ['ambience/fire'], gain: 3 },
  /** The police helicopter's main rotor, a seamless loop. */
  rotor: { files: ['vehicles/rotor'], gain: 1.4 },
  /** The Apache's and the Black Hawk's rotor: an MH-60S Sea Hawk (the Black Hawk's navy twin) in flight, a seamless loop. */
  'rotor-military': { files: ['vehicles/military-rotor'], gain: 1.5 },
  /** Their turbines: a helicopter's cabin with the rotor out of earshot, all turbine whine, a seamless loop. */
  'heli-turbine': { files: ['vehicles/heli-turbine'], gain: 1 },
  /** The F-35B's engine: its own roar in the hover (a seamless loop), a turbine's whine, and a fighter's pass for the afterburner. */
  'jet-f35': { files: ['vehicles/jet-f35'], gain: 1.6 },
  'jet-whine': { files: ['vehicles/jet-whine'], gain: 1 },
  'jet-roar': { files: ['vehicles/jet-roar'], gain: 1.3 },
  /** Herring gulls: everyday calls, and the shriek a flock gives when gunfire scatters it. */
  gull: { files: n('birds', 'gull', 3) },
  'gull-alarm': { files: ['birds/gull-alarm'], gain: 1.2 },
  /** Dogs (CC0, see CREDITS.md): single barks, growls and a snarling lunge from SpaceJoe's dog-fight takes, whimpers from aunrea, yelps from unfa. */
  'dog-bark': { files: n('animals', 'dog-bark', 4), gain: 1.1 },
  'dog-growl': { files: n('animals', 'dog-growl', 2) },
  'dog-bite': { files: n('animals', 'dog-bite', 1), gain: 1.1 },
  'dog-whimper': { files: n('animals', 'dog-whimper', 2), gain: 0.8 },
  'dog-yelp': { files: n('animals', 'dog-yelp', 3), gain: 1.1 },
  /** A swimmer screaming as a shark takes them, and the water bubbling out over it. */
  'drown-scream': { files: n('voice', 'drown-scream', 3) },
  /** People on fire screaming as they run (loaded the first time anyone burns): six men's takes and five women's. */
  'burn-scream-m': { files: n('voice', 'burn-scream-m', 6) },
  'burn-scream-f': { files: n('voice', 'burn-scream-f', 5) },
  gurgle: { files: n('water', 'gurgle', 2) },
  /** Water splashes (credited under impacts/): pitched down for big ones. (Bullets landing in the bay plop through the gun-handling set.) */
  splash: { files: n('impacts', 'splash', 2) },
  /** Beach volleyball (CC0, see CREDITS.md): real ball touches, from a soft bump to a hard spike; the ball into the sand; the referee's whistle; the crowd. */
  'volley-bump': { files: n('volley', 'bump', 2) },
  'volley-set': { files: n('volley', 'set', 2), gain: 0.9 },
  'volley-serve': { files: n('volley', 'serve', 2), gain: 1.1 },
  'volley-spike': { files: n('volley', 'spike', 2), gain: 1.3 },
  'volley-block': { files: n('volley', 'block', 1), gain: 1.2 },
  'volley-sand': { files: n('volley', 'sand', 3), gain: 1.2 },
  'volley-whistle': { files: n('volley', 'whistle', 1), gain: 0.6 },
  'volley-final': { files: n('volley', 'whistle-long', 1), gain: 0.6 },
  'volley-clap': { files: n('volley', 'clap', 1), gain: 0.9 },
  'volley-cheer': { files: n('volley', 'cheer', 1) },
};

/** Recordings that exist in one format only (MP3 plays everywhere). Paths under assets/audio. */
export const SINGLE_FORMAT: Record<string, { file: string; gain?: number }> = {
  'tire-squeal': { file: 'tire-squeal-64k.mp3' },
  /** The robber's line when the teller job starts (from the old game). */
  'bank-robbery': { file: 'bank-robbery.mp3' },
  /** The nylon swish of a made basket (an MP3 copy of outdoor-net.ogg, which Safari can't play everywhere). */
  'ball-net': { file: 'outdoor-net.mp3', gain: 1.2 },
  /** A window coming out and its shards landing (an MP3 copy of plate-glass.ogg, for Safari). */
  'plate-glass': { file: 'plate-glass.mp3', gain: 1.3 },
  /** Masonry breaking: a wall panel cracking apart under a vehicle, the blocks landing and settling, and the long rumble of a bigger collapse (MP3 copies of the .ogg files for Safari; see CREDITS.md). */
  'concrete-break': { file: 'concrete-impact.mp3', gain: 1.5 },
  'concrete-settle': { file: 'concrete-settle.mp3', gain: 1.3 },
  rubble: { file: 'building-collapse-567249.mp3', gain: 0.8 },
};

/** The artist-supplied songs, streamed one at a time (never decoded whole). */
export const MUSIC = ['greatest-rhymes-ever', 'alligator-chedda', 'leaky-garbage-drip', 'country-healy-trap', 'scoopin-dung', 'trojan-magnum-opus'];

export interface SoundFile {
  ogg?: string;
  m4a?: string;
  mp3?: string;
}

export interface AudioManifest {
  sounds: Record<string, { gain: number; files: SoundFile[] }>;
  music: { id: string; file: string; /** Length in seconds, so the Beach Club can schedule the playlist from the world clock. */ duration: number }[];
}

const MP3_RATES: Record<number, number[]> = { 3: [44100, 48000, 32000], 2: [22050, 24000, 16000], 0: [11025, 12000, 8000] };
const MP3_KBPS_V1 = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320];
const MP3_KBPS_V2 = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160];

/** Length of an MPEG Layer III file in seconds, by walking its frame headers (no ffprobe on the build machine). */
export function mp3Seconds(bytes: Uint8Array): number {
  let pos = 0;
  if (bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) pos = 10 + ((bytes[6]! << 21) | (bytes[7]! << 14) | (bytes[8]! << 7) | bytes[9]!);
  let seconds = 0;
  while (pos + 4 <= bytes.length) {
    if (bytes[pos] !== 0xff || (bytes[pos + 1]! & 0xe0) !== 0xe0) {
      pos++;
      continue;
    }
    const h = bytes[pos + 1]!;
    const version = (h >> 3) & 3;
    const layer = (h >> 1) & 3;
    const kbpsIndex = bytes[pos + 2]! >> 4;
    const rateIndex = (bytes[pos + 2]! >> 2) & 3;
    const rate = MP3_RATES[version]?.[rateIndex];
    if (layer !== 1 || !rate || kbpsIndex === 0 || kbpsIndex === 15) {
      pos++;
      continue;
    }
    const v1 = version === 3;
    const kbps = (v1 ? MP3_KBPS_V1 : MP3_KBPS_V2)[kbpsIndex]!;
    const padding = (bytes[pos + 2]! >> 1) & 1;
    const samples = v1 ? 1152 : 576;
    const length = Math.floor(((v1 ? 144 : 72) * kbps * 1000) / rate) + padding;
    seconds += samples / rate;
    pos += length;
  }
  return seconds;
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
  const music = MUSIC.map((id) => ({ id, file: ship(audioRoot, outRoot, id, '.mp3'), duration: Math.round(mp3Seconds(readFileSync(join(audioRoot, `${id}.mp3`))) * 1000) / 1000 }));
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
