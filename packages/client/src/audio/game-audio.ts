import { carSpec, isAircraft, isBoat, CLUB_DJ, CLUB_TEMPO, FLARE_RIPPLE_TICKS, FLARES_PER_SALVO, ROCKET_SPEED, ROBOT_SHOT_PERIOD, TICK_DT, WATER_LEVEL, WEAPONS, type BlastEvent, type PlayerSnapshot, type ShotEvent, VehicleModel } from '@game/shared';
import { Chain, type Bus } from './chain';
import { robotSlot } from './robot-cadence';
import { ClubMusic } from './club-music';
import { FireSounds } from './fires';
import { GunBursts } from './gun-bursts';
import { gunVoices, type AircraftGunner, type GunKind } from './aircraft-guns';
import { RocketSounds, ROCKET_LOOP, type RocketSound } from './rockets';
import { Screams, type Screamer } from './screams';
import { RotorSounds, type RotorSound } from './rotors';
import { DroneSounds, type DroneSound } from './drone-buzz';
import { PlaneSounds, type PlaneSound } from './plane-drone';
import { WindRush, type WindSound } from './wind-rush';
import { ScooterWhine, type ScooterSound } from './scooter-whine';
import { JetWingSounds, type JetWingSound } from './jet-wing-sound';
import { JetpackSounds, type JetpackSound } from './jetpack-roar';
import { JetSounds, type JetSound } from './jets';
import { LockTone } from './lock-tone';
import { ballHitBuffer, crowdBuffer, sandThudBuffer, whistleBuffer } from './volley-sounds';
import { EngineSounds, type CarSound } from './engines';
import { StepTracker, type Walker } from './footsteps';
import { Radio } from './radio';
import { SirenSounds } from './sirens';
import { HornSounds } from './horns';
import { CarDoorWatch } from './car-doors';
import { crashLayers } from './car-crash';
import { AUDIO_BASE, loadAudioManifest, SoundBank } from './sound-bank';
import { distantBlend, nearestApproach, outdoorImpulse, roomImpulse, PROFILES, placement, unit, type Listener, type Profile } from './spatial';
import { hasAudioSession, SilentKeepAlive } from './keep-alive';
import { casingSound, handlingFor, HandlingTracker, impactLevel, impactSound, rings, shotLanded, shotSurface, type GroundProbe, type Surface } from './gun-handling';

export interface AudioOptions {
  /** Outdoor reverb costs a convolver, so the Low tier goes without it. */
  reverb: boolean;
  /** Most one-shot sounds playing at once. */
  maxVoices: number;
  /** Shows the audio context's state and what loaded under the sound button (`?audio`), for reports from players. */
  debug?: boolean;
  /** Touch screens get no key hint on the button. */
  touch?: boolean;
  /** Footstep sounds, for everyone walking. Off unless asked for (`?footsteps`): the owner found them annoying. */
  footsteps?: boolean;
  /** Traffic engines as an idle and a run layer with tyre roll (not Low: there a traffic car keeps one loop; your own car always gets them). */
  layeredCars?: boolean;
}

/**
 * The gun-handling set (reloads, dry clicks, draws, casings, and the landings by surface). Not in SOUND_NAMES: it is
 * fetched the first time a gun is heard or handled, so a player who never meets a gun never downloads it.
 */
export const HANDLING_SOUNDS = ['reload-carbine', 'reload-sidearm', 'reload-shotgun', 'reload-rifle', 'dry-sidearm', 'dry-carbine', 'dry-shotgun', 'dry-rifle', 'draw', 'casing-hard', 'casing-metal', 'casing-wood', 'casing-soft', 'water-pop', 'bullet-concrete', 'bullet-dirt', 'bullet-wood', 'ricochet'];

/**
 * The dogs' barks, growls, whimpers, yelps and bites. Not in SOUND_NAMES: fetched when the first dog comes within
 * earshot (`wantDogs`), with the dog model, so they stay out of the first download.
 */
export const DOG_SOUNDS = ['dog-bark', 'dog-growl', 'dog-whimper', 'dog-yelp', 'dog-bite'];
/** Beach volleyball's recordings, fetched when the court first comes near (see GameAudio.wantVolley). */
export const VOLLEY_SOUNDS = ['volley-bump', 'volley-set', 'volley-serve', 'volley-spike', 'volley-block', 'volley-sand', 'volley-whistle', 'volley-final', 'volley-clap', 'volley-cheer'];

/** The car door clips are fetched once the listener is this close (m) to a car. */
const DOOR_FETCH_RANGE = 15;

/** Share of a gunshot or blast sent to the room reverb while the listener is inside a building. */
const ROOM_SEND = 0.5;

/** Low-pass cutoff (Hz) for a sound heard through water. */
const UNDERWATER_CUTOFF = 800;

/** The key that mutes and unmutes. Not M: that's the map, and sharing it muted the game every time the map opened. */
export const MUTE_KEY_CODE = 'KeyN';

/** What the sound button says, from the context's state and the mute setting. */
export function soundLabel(state: string, muted: boolean, touch: boolean): string {
  if (state === 'none') return 'NO SOUND (browser has no Web Audio)';
  if (state !== 'running') return touch ? 'TAP FOR SOUND' : 'CLICK FOR SOUND';
  return muted ? 'SOUND OFF' : 'SOUND ON';
}

/** The key that changes the car radio's station, the last press turning it off. Only while driving. */
export const RADIO_KEY_CODE = 'KeyO';
/** The car radio's stations. One for now: the artist-supplied songs on shuffle. */
export const RADIO_STATIONS = ['BAY FM'] as const;
/** Off, as a station index. */
export const RADIO_OFF = -1;

/** The station after `station`: through each one in turn, then off, then back to the first. */
export function nextStation(station: number, count: number = RADIO_STATIONS.length): number {
  return station === RADIO_OFF ? (count > 0 ? 0 : RADIO_OFF) : station + 1 < count ? station + 1 : RADIO_OFF;
}

/** What the radio button says. */
export function radioLabel(station: number, touch: boolean): string {
  const name = station === RADIO_OFF ? 'RADIO OFF' : `RADIO: ${RADIO_STATIONS[station] ?? RADIO_STATIONS[0]}`;
  return touch ? name : `${name} · O`;
}

/**
 * Whether a vehicle starts with the radio playing, by VehicleModel: only where a music radio is realistic. Cars (every
 * Cheetah-model car, police cars, the taxi, pickup and cash van included), the Paloma cruiser and the speedboat do; the
 * open jet ski and RIB, the military vehicles, the aircraft, the sub and the destroyer don't. O (or RADIO) still turns it on anywhere.
 * Jetpack, jet wing and diver scooter aren't vehicles: the radio never starts there.
 */
export const RADIO_BY_DEFAULT: Record<keyof typeof VehicleModel, boolean> = {
  Cheetah: true,
  Paloma: true,
  JetSki: false,
  Speedboat: true,
  Rib: false,
  Humvee: false,
  Tank: false,
  Apache: false,
  BlackHawk: false,
  F35B: false,
  Himars: false,
  Sub: false,
  Destroyer: false,
  // Out in the open under an aircraft engine: no radio to hear.
  Airboat: false,
  // A battery gun on Turtle Rocks: no radio in a gun pit.
  CoastalGun: false,
  // A shuttle bus's driver works with the radio off; the open baggage truck has none.
  Bus: false,
  BaggageTruck: false,
};

/** Whether a vehicle model starts with the radio on (an unknown or missing model is a car). */
export function radioOnByDefault(model: number | undefined): boolean {
  const name = (Object.keys(VehicleModel) as (keyof typeof VehicleModel)[]).find((k) => VehicleModel[k] === model);
  return name ? RADIO_BY_DEFAULT[name] : true;
}

/**
 * The station a ride starts on: the player's saved one ("music or not") in a vehicle that has a radio by default,
 * otherwise off.
 */
export function rideStartStation(saved: number, model: number | undefined): number {
  return radioOnByDefault(model) ? saved : RADIO_OFF;
}

/**
 * A press of O (or RADIO) during a ride: the ride's next station, and the station to remember for the browser session.
 * In a vehicle with a radio by default that's the same (turning it off there keeps it off in the next car); in one
 * without, the choice lasts until the player gets out, and turning it on there starts the saved station if it has one.
 */
export function pressRadio(ride: number, saved: number, model: number | undefined): { ride: number; saved: number } {
  if (radioOnByDefault(model)) {
    const next = nextStation(ride);
    return { ride: next, saved: next };
  }
  if (ride === RADIO_OFF) return { ride: saved !== RADIO_OFF ? saved : nextStation(RADIO_OFF), saved };
  return { ride: nextStation(ride), saved };
}

/** Where the station is kept: for the browser session, so a rejoin or a new car keeps it, and a new visit starts with music. */
const RADIO_KEY = 'audio.radio';

function readStation(): number {
  try {
    const v = sessionStorage.getItem(RADIO_KEY);
    const n = v === null ? 0 : Number(v);
    return Number.isInteger(n) && n >= RADIO_OFF && n < RADIO_STATIONS.length ? n : 0;
  } catch { return 0; }
}

const BUTTON_CSS = `
.snd{position:fixed;right:calc(env(safe-area-inset-right) + 20px);top:calc(env(safe-area-inset-top) + 104px);z-index:12;font:600 11px system-ui,sans-serif;letter-spacing:.06em;color:#fff;background:rgba(20,34,44,.7);border:1px solid rgba(255,255,255,.35);border-radius:14px;padding:5px 10px;cursor:pointer;touch-action:manipulation;user-select:none;-webkit-user-select:none;text-shadow:0 1px 2px rgba(0,0,0,.8)}
.snd.off{color:#ffd27a;border-color:#ffd27a}
.snd.icon{padding:3px 7px;font-size:13px;opacity:.6}
.snd.radio{top:calc(env(safe-area-inset-top) + 134px)}
.snd.radio[hidden]{display:none}
@media (pointer:coarse) and (max-height:500px){.snd{top:calc(env(safe-area-inset-top) + 20px);right:calc(env(safe-area-inset-right) + 80px)}.snd.radio{top:calc(env(safe-area-inset-top) + 52px)}}
.snd-debug{position:fixed;right:calc(env(safe-area-inset-right) + 20px);top:calc(env(safe-area-inset-top) + 164px);z-index:12;max-width:300px;font:500 10px ui-monospace,monospace;color:#fff;background:rgba(0,0,0,.6);padding:6px;border-radius:6px;white-space:pre-wrap;pointer-events:none}
`;

export interface AudioFrame {
  dt: number;
  /** The local player's position and the camera's yaw. */
  listener: Listener;
  walkers: readonly Walker[];
  cars: readonly CarSound[];
  /** Other things that burn like a car (aircraft): only their fire crackle is heard. */
  aircraftFires?: readonly CarSound[];
  /** Id of the car the local player drives, 0 on foot. */
  driving: number;
  /** That car's predicted state, which is drawn instead of the snapshot's. */
  own?: CarSound | undefined;
  /** The world clock in seconds (server ticks), for music that everyone hears in step. */
  clock?: number;
  /** Police helicopters in the air. */
  helis?: readonly RotorSound[];
  /** Drones in the air (drone-buzz.ts), ours in the feed included. */
  drones?: readonly DroneSound[];
  /** The smuggling run's drop plane on its pass (plane-drone.ts), or null. */
  plane?: PlaneSound | null;
  /** The local player's own airspeed falling or flying a wingsuit (wind-rush.ts). Left out on the ground. */
  wind?: WindSound | null;
  /** The local player's diver scooter (scooter-whine.ts). Left out when it isn't out. */
  scooter?: ScooterSound | null;
  /** Jet wings with their turbines running (jet-wing-sound.ts), ours included. */
  jetWings?: readonly JetWingSound[];
  /** Everyone flying on a jetpack (jetpack-roar.ts), ourselves included. */
  jetpacks?: readonly JetpackSound[];
  /** How far out into the wild the listener is (0 in town, 1 out on Sawgrass Island): the town's hum gives way to the marsh's. */
  wild?: number;
  /** The listener is inside a building (a house, the bank, the club, the casino): gunfire gets a real indoor range's reverberant tail. */
  indoors?: boolean;
  /** The F-35 pilot's seeker (0 searching, 1 acquiring, 2 locked), and whether a missile is coming at us: the cockpit's tones. */
  lock?: 0 | 1 | 2;
  incoming?: boolean;
  /** Someone's seeker on the vehicle we're in (lock-hud.ts WarnLevel): 1 looking, 2 locked, 3 a missile tracking us. */
  warning?: 0 | 1 | 2 | 3;
  /** The F-35Bs about, for the engine's roar. */
  jets?: readonly JetSound[];
  /** Rockets in flight, for the motor's roar. */
  rockets?: readonly RocketSound[];
  /** Flamethrowers spraying, at the nozzle (no direction needed), and people on fire. */
  flames?: readonly RocketSound[];
  burning?: readonly RocketSound[];
  /** People on fire who are still on their feet: they scream as they run. */
  screamers?: readonly Screamer[];
  /** Everyone and the vehicle they're in (0 on foot), for car doors opening and shutting as people get in and out. */
  riders?: readonly { id: number; vehicle: number }[];
  /** Cars being carjacked, and how far each one's driver's door is drawn open (0..1). */
  jackDoors?: ReadonlyMap<number, number>;
}

/** What the audio reads from a snapshot. */
export interface SnapshotAudio {
  players: readonly PlayerSnapshot[];
  shots: readonly ShotEvent[];
  /** Pilots firing an aircraft's gun this snapshot, by player id: their rounds sound like it, not like the carbine in their hands. */
  gunners?: ReadonlyMap<number, AircraftGunner>;
  /** Players firing a tank's coax machine gun this snapshot: their rounds keep the coax's own sound. */
  coaxGunners?: ReadonlySet<number>;
  /** Players walking a robot dog who fired its machine gun (robot.ts): a belt-fed gun's sound, where its rounds land. */
  robotGunners?: ReadonlySet<number>;
  blasts: readonly BlastEvent[];
}

/** Beyond this (m) nobody hears a sniper's bolt being worked, only the shot. */
const SNIPER_BOLT_HEARD = 25;
/**
 * The bolt's four knocks after a sniper shot: when (s, matching SNIPER_BOLT in weapons.ts: up, back, home, down), the
 * playback rate of the light metal knock (higher is smaller and sharper), and the level of each.
 */
const SNIPER_BOLT_SOUNDS: readonly (readonly [number, number, number])[] = [
  [0.5, 2.6, 0.7],
  [0.66, 1.8, 1],
  [0.9, 2.0, 1],
  [1.04, 2.9, 0.8],
];

/** The mortar's incoming recording's length (s): it ends on the bomb's impact (tools/audio/mortar-sounds.py). */
const MORTAR_INCOMING_LENGTH = 2.4;

/** Guns that borrow another's recordings (by WEAPONS name). */
const GUN_VOICES: Readonly<Record<string, string>> = { smg: 'sidearm', lmg: 'carbine' };

export const SOUND_NAMES = ['carbine', 'carbine-far', 'carbine-own', 'carbine-room', 'coax', 'coax-far', 'coax-own', 'sidearm', 'sidearm-far', 'sidearm-own', 'sidearm-room', 'rifle', 'rifle-far', 'rifle-own', 'shotgun-boom', 'shotgun-boom-far', 'bat-swing', 'bat-hit', 'sword-swing', 'sword-hit', 'metal-hit', 'explosion', 'explosion-far', 'bullet-flyby', 'bullet-metal', 'chain', 'chain-tail', 'cannon', 'cannon-far', 'bullet-ground', 'bullet-body', 'crash', 'engine-sedan', 'engine-supercar', 'engine-supercar-high', 'tire-squeal', 'step/concrete', 'amb/neighborhood', 'gull', 'gull-alarm', 'bullet-glass', 'splash'];

/**
 * Sounds fetched the first time they are played (`play` loads them, then plays once they land) rather than in the first
 * download: one-shots most sessions hear late or never. A heist alarm, a collapse, a mortar. Each is a few kB to ~150 kB.
 */
export const LATE_SOUNDS = ['car-door-open', 'car-door-close', 'crash-heavy', 'car-scrape', 'car-glass', 'naval-gun', 'naval-gun-far', 'vls-launch', 'gator-growl', 'gator-hiss', 'whale-song', 'whale-blow', 'whale-breach', 'sperm-clicks', 'bank-robbery', 'rubble', 'plate-glass', 'concrete-break', 'concrete-settle', 'ball-net', 'mortar', 'mortar-incoming', 'launch', 'flame-ignite', 'flame-tail', 'car-crush-metal', 'tank-crush', 'drown-scream', 'gurgle', 'body-crush', 'topple-creak'];

/** Loops fetched when their source first appears (rotors, rockets, flames, fires); see RocketSounds, FireSounds, RotorSounds. */
export const LOOP_SOUNDS = ['rotor', 'rocket', 'flamethrower', 'fire'];
/**
 * Where the mute setting is kept. A new key: the old one ('audio.muted') was flipped by every press of M (the map),
 * so players who opened the map an odd number of times were left muted with no idea why. Everyone starts with sound.
 */
const MUTE_KEY = 'audio.muted.v2';

/** Whether the player muted the game (shared with the home screen's music button). */
export function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) === '1'; } catch { return false; }
}

export function saveMuted(muted: boolean): void {
  try { localStorage.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* private mode */ }
}

/**
 * All of the game's sound: positional gunshots and explosions, car engines and tyres, footsteps,
 * city ambience and the car radio. It reacts only to what the client already receives and plays
 * nothing until the first tap (browsers, iOS Safari above all, keep audio locked until then).
 */
export class GameAudio {
  private ctx: AudioContext | null = null;
  private bank: SoundBank | null = null;
  private bus: Bus | null = null;
  private master: GainNode | null = null;
  private engines: EngineSounds | null = null;
  private fires: FireSounds | null = null;
  private gunRounds = 0;
  private roundHits = 0;
  private rotors: RotorSounds | null = null;
  private droneSounds: DroneSounds | null = null;
  private planeSounds: PlaneSounds | null = null;
  private wind: WindRush | null = null;
  private scooterWhine: ScooterWhine | null = null;
  private jetWings: JetWingSounds | null = null;
  private jetpackSounds: JetpackSounds | null = null;
  private jets: JetSounds | null = null;
  private lockTone: LockTone | null = null;
  private rockets: RocketSounds | null = null;
  private flames: RocketSounds | null = null;
  /** Our own player id, from the latest snapshot (our flames are heard without travel time). */
  private selfId = -1;
  private gunBursts: GunBursts | null = null;
  private burning: RocketSounds | null = null;
  private screams: Screams | null = null;
  private sirens: SirenSounds | null = null;
  private horns: HornSounds | null = null;
  private radio: Radio | null = null;
  /** Only where the page can't set its own audio session: see keep-alive.ts. */
  private keepAlive = hasAudioSession() ? null : new SilentKeepAlive();
  private club: ClubMusic | null = null;
  private ambience: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** The marsh's loop, started the first time the listener heads out to Sawgrass Island. */
  private marsh: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private wild = 0;
  private listener: Listener | null = null;
  private indoors = false;
  private handling = new HandlingTracker();
  private ground: GroundProbe = () => 'concrete';
  private handlingLoading = false;
  private dogsLoading = false;
  private crushLoading = false;
  private lateAsked = new Set<string>();
  /** A casing that fell into the bay at (x, z), told as it lands (the picture of the splash; its sound is the casing's own). */
  onCasingWater: ((x: number, z: number) => void) | null = null;
  /** Seconds (audio clock) a casing last landed, so a full-auto burst tinkles instead of roaring. */
  private lastCasing = -1;
  private impactsThisSnapshot = 0;
  private steps = new StepTracker();
  private muted = readMuted();
  private button = document.createElement('button');
  /** Shown while driving: the station, and a tap changes it (touch has no O key). */
  private radioButton = document.createElement('button');
  /** The player's station for the browser session ("music or not"). */
  private station = readStation();
  /** The station of the ride we're on (rideStartStation, then O presses), and that vehicle's model. */
  private rideStation = RADIO_OFF;
  private rideModel: number | undefined;
  private rideId = 0;
  private rideKnown = false;
  private driving = false;
  private buttonStyle = document.createElement('style');
  private debugBox: HTMLDivElement | null = null;
  private debugTimer = 0;
  private active = 0;
  private counter = 0;
  private disposed = false;
  private health = new Map<number, { health: number; speed: number; before: number; acc: number; cool: number; crushed: boolean }>();
  private doors = new CarDoorWatch();
  private doorsAsked = false;
  private played: Record<string, number> = {};
  private unlockEvents = ['pointerup', 'touchend', 'click', 'keydown'] as const;
  private onGesture = (): void => this.unlock();
  private onKey = (e: KeyboardEvent): void => {
    if (e.code === MUTE_KEY_CODE && !e.repeat) this.setMuted(!this.muted);
    if (e.code === RADIO_KEY_CODE && !e.repeat && this.driving) this.cycleRadio();
  };
  private onVisibility = (): void => {
    if (!this.ctx) return;
    if (document.hidden) void this.ctx.suspend().catch(() => undefined);
    else void this.ctx.resume().catch(() => undefined);
  };

  constructor(private options: AudioOptions) {
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    // Without this, iOS mutes Web Audio whenever the ring switch is on silent.
    try {
      const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
      if (session) session.type = 'playback';
    } catch { /* unsupported */ }
    this.ctx = new Ctor({ latencyHint: 'interactive' });
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 1;
    // Explosions are far louder than footsteps; the limiter keeps a blast from clipping everything else.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -10;
    limiter.ratio.value = 6;
    this.master.connect(limiter).connect(ctx.destination);
    let reverb: AudioNode | null = null;
    if (options.reverb) {
      const [l, r] = outdoorImpulse(ctx.sampleRate);
      const impulse = ctx.createBuffer(2, l.length, ctx.sampleRate);
      impulse.copyToChannel(l as Float32Array<ArrayBuffer>, 0);
      impulse.copyToChannel(r as Float32Array<ArrayBuffer>, 1);
      const convolver = ctx.createConvolver();
      convolver.buffer = impulse;
      convolver.connect(this.master);
      reverb = convolver;
    }
    // Inside a building gunfire and blasts also feed a short room reverb (every tier: it is a small impulse).
    const [rl, rr] = roomImpulse(ctx.sampleRate, options.reverb ? 0.7 : 0.4);
    const roomImpulseBuffer = ctx.createBuffer(2, rl.length, ctx.sampleRate);
    roomImpulseBuffer.copyToChannel(rl as Float32Array<ArrayBuffer>, 0);
    roomImpulseBuffer.copyToChannel(rr as Float32Array<ArrayBuffer>, 1);
    const room = ctx.createConvolver();
    room.buffer = roomImpulseBuffer;
    const roomOut = ctx.createGain();
    roomOut.gain.value = 0.9;
    room.connect(roomOut).connect(this.master);
    this.bus = { ctx, dry: this.master, reverb, room };
    ctx.addEventListener('statechange', () => this.refreshButton());
    this.mountButton();
    for (const e of this.unlockEvents) window.addEventListener(e, this.onGesture, { capture: true, passive: true });
    window.addEventListener('keydown', this.onKey);
    document.addEventListener('visibilitychange', this.onVisibility);
    Object.defineProperty(window, '__audio', { configurable: true, get: () => this.stats });
    void this.prepare();
  }

  /** Fetches the manifest and decodes the sounds. Decoding works while the context is still locked. */
  private async prepare(): Promise<void> {
    const manifest = await loadAudioManifest();
    if (!manifest || this.disposed || !this.ctx || !this.bus) return;
    this.bank = new SoundBank(this.ctx, manifest);
    this.engines = new EngineSounds(this.bus, this.bank, { layered: this.options.layeredCars ?? true });
    this.fires = new FireSounds(this.bus, this.bank);
    this.rotors = new RotorSounds(this.bus, this.bank);
    this.droneSounds = new DroneSounds(this.bus);
    this.planeSounds = new PlaneSounds(this.bus);
    this.wind = new WindRush(this.bus);
    this.scooterWhine = new ScooterWhine(this.bus);
    this.jetWings = new JetWingSounds(this.bus);
    this.jetpackSounds = new JetpackSounds(this.bus, this.bank);
    this.jets = new JetSounds(this.bus, this.bank);
    this.lockTone = new LockTone(this.bus);
    this.rockets = new RocketSounds(this.bus, this.bank, ROCKET_LOOP(ROCKET_SPEED));
    this.flames = new RocketSounds(this.bus, this.bank, {
      name: 'flamethrower', max: 2, range: 90, profile: PROFILES.flame, speed: 0, attack: 0.45, lazy: ['flamethrower', 'flame-ignite', 'flame-tail'],
      // The pilot catching as the trigger goes down, and the fuel sputtering out as it comes up: both at the nozzle.
      onStart: (r) => this.play('flame-ignite', r, PROFILES.flame, { level: 1.1, own: r.id === this.selfId }),
      onStop: (r) => this.play('flame-tail', r, PROFILES.flame, { level: 1, own: r.id === this.selfId }),
    });
    this.burning = new RocketSounds(this.bus, this.bank, { name: 'fire', max: 3, range: 40, profile: PROFILES.fire, speed: 0 });
    this.screams = new Screams(this.bus, this.bank);
    this.gunBursts = new GunBursts(this.bus, this.bank);
    this.sirens = new SirenSounds(this.bus);
    // The club streams the same songs as the car radio, scheduled from the world clock; no durations means the house loop.
    const playlist = manifest.music.every((m) => m.duration && m.duration > 0) ? manifest.music.map((m) => ({ url: AUDIO_BASE + m.file, duration: m.duration! })) : [];
    this.club = new ClubMusic(this.bus, CLUB_TEMPO, CLUB_DJ, 0.9, playlist);
    this.horns = new HornSounds(this.bus, this.bank);
    this.radio = new Radio(this.ctx, this.master!, manifest.music.map((m) => ({ id: m.id, url: AUDIO_BASE + m.file })));
    await this.bank.load(SOUND_NAMES);
    if (this.running) this.startAmbience();
  }

  /** Runs inside a tap or key press: starts the context, and primes the radio's element for iOS. */
  private unlock(): void {
    const ctx = this.ctx;
    if (!ctx || this.disposed) return;
    this.keepAlive?.start();
    if (ctx.state !== 'running') {
      void ctx.resume().then(() => {
        // A silent one-sample buffer finishes the unlock on older iOS.
        const b = ctx.createBuffer(1, 1, ctx.sampleRate);
        const s = ctx.createBufferSource();
        s.buffer = b;
        s.connect(ctx.destination);
        s.start(0);
        this.startAmbience();
        this.refreshButton();
      }).catch(() => undefined);
    }
    this.radio?.prime();
    this.club?.prime();
  }

  private get running(): boolean {
    return !!this.ctx && this.ctx.state === 'running' && !this.disposed;
  }

  private startAmbience(): void {
    const buffer = this.bank?.loop('amb/neighborhood');
    if (this.ambience || !buffer || !this.ctx || !this.master) return;
    const gain = this.ctx.createGain();
    gain.gain.value = 0;
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(gain).connect(this.master);
    src.start();
    gain.gain.setTargetAtTime(0.32, this.ctx.currentTime, 1.5);
    this.ambience = { src, gain };
  }

  /** Cross-fades the town's hum and the marsh's insects and birds as the listener heads out (the marsh loads on the way). */
  private blendWild(wild: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.bank || !this.master) return;
    if (wild > 0 && !this.marsh) {
      const buffer = this.bank.loop('amb/marsh');
      if (!buffer) {
        void this.bank.load(['amb/marsh']);
        return;
      }
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.connect(gain).connect(this.master);
      src.start();
      this.marsh = { src, gain };
      this.wild = -1;
    }
    if (Math.abs(wild - this.wild) < 0.02) return;
    this.wild = wild;
    this.ambience?.gain.gain.setTargetAtTime(0.32 * (1 - wild), ctx.currentTime, 1.5);
    this.marsh?.gain.gain.setTargetAtTime(0.38 * wild * this.bank.gain('amb/marsh'), ctx.currentTime, 1.5);
  }

  private mountButton(): void {
    this.buttonStyle.textContent = BUTTON_CSS;
    document.head.appendChild(this.buttonStyle);
    this.button.className = 'snd';
    this.button.type = 'button';
    // The tap itself unlocks the context (the window listeners see it first); then it mutes or unmutes.
    this.button.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.button.addEventListener('click', (e) => {
      e.stopPropagation();
      if (this.running) this.setMuted(!this.muted);
      else if (this.muted) this.setMuted(false);
    });
    document.body.appendChild(this.button);
    this.refreshButton();
    this.radioButton.className = 'snd radio';
    this.radioButton.type = 'button';
    this.radioButton.hidden = true;
    this.radioButton.addEventListener('pointerdown', (e) => e.stopPropagation());
    this.radioButton.addEventListener('click', (e) => {
      e.stopPropagation();
      this.cycleRadio();
    });
    document.body.appendChild(this.radioButton);
    this.refreshRadio();
    if (this.options.debug) {
      this.debugBox = document.createElement('div');
      this.debugBox.className = 'snd-debug';
      document.body.appendChild(this.debugBox);
      this.debugTimer = window.setInterval(() => {
        const s = this.stats;
        this.debugBox!.textContent = `context: ${s.state} @ ${this.ctx?.sampleRate ?? 0} Hz\nmuted: ${s.muted}\nloaded: ${s.loaded.length} sounds\nplayed: ${Object.values(s.played).reduce((a, b) => a + b, 0)}  voices: ${s.voices}\nkeep-alive: ${s.keepAlive}  session: ${(navigator as Navigator & { audioSession?: { type: string } }).audioSession?.type ?? 'n/a'}`;
        this.refreshButton();
      }, 500);
    }
  }

  private refreshButton(): void {
    const state = this.ctx?.state ?? 'none';
    const label = soundLabel(state, this.muted, !!this.options.touch);
    const text = this.options.touch || state !== 'running' ? label : `${label} · N`;
    // A phone shows a bare speaker once the sound is unlocked: the long label only matters until the first tap.
    const shown = this.options.touch && state === 'running' ? (this.muted ? '🔇' : '🔊') : text;
    if (this.button.textContent !== shown) this.button.textContent = shown;
    this.button.classList.toggle('off', state !== 'running' || this.muted);
    this.button.classList.toggle('icon', !!this.options.touch && state === 'running');
  }

  /** The next station, or off after the last one. Remembered for the browser session. */
  cycleRadio(): void {
    const next = pressRadio(this.rideStation, this.station, this.rideModel);
    this.rideStation = next.ride;
    if (next.saved !== this.station) {
      this.station = next.saved;
      try { sessionStorage.setItem(RADIO_KEY, String(this.station)); } catch { /* private mode */ }
    }
    this.refreshRadio();
  }

  private refreshRadio(): void {
    this.radioButton.hidden = !this.driving;
    const text = radioLabel(this.rideStation, !!this.options.touch);
    if (this.radioButton.textContent !== text) this.radioButton.textContent = text;
    this.radioButton.classList.toggle('off', this.rideStation === RADIO_OFF);
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    this.refreshButton();
    saveMuted(muted);
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.05);
  }

  /** One positional sound. Returns false when it was skipped (not loaded, too many voices, out of earshot). */
  private play(name: string, point: { x: number; y?: number; z: number }, profile: Profile, opts: { level?: number; rate?: number; own?: boolean; muffle?: number; after?: number; fit?: number; offset?: number; cut?: number } = {}): boolean {
    const bank = this.bank;
    const bus = this.bus;
    const listener = this.listener;
    if (!bank || !bus || !listener || !this.running || this.active >= this.options.maxVoices) return false;
    const seed = ++this.counter;
    const buffer = bank.pick(name, seed);
    if (!buffer) {
      // A late sound plays once it has landed, if that is soon enough to still match what happened.
      if (LATE_SOUNDS.includes(name) && !this.lateAsked.has(name)) {
        this.lateAsked.add(name);
        const at = point.y === undefined ? { x: point.x, z: point.z } : { x: point.x, y: point.y, z: point.z };
        const asked = performance.now();
        void bank.load([name]).then(() => { if (!this.disposed && performance.now() - asked < 2500) this.play(name, at, profile, opts); });
      }
      return false;
    }
    // Your own gun is at your shoulder: no travel time, no distance.
    const p = placement(listener, opts.own ? { x: listener.x, y: listener.y, z: listener.z } : point, profile);
    // Under water: everything above the cutoff is gone.
    if (opts.muffle) p.air = Math.min(p.air, opts.muffle);
    const level = (opts.level ?? 1) * bank.gain(name);
    if (level * p.gain < 0.004) return false;
    // Indoors a shot's report rings in the room; the outdoor tail it would otherwise send is mostly gone.
    const inRoom = this.indoors && (profile === PROFILES.gun || profile === PROFILES.blast);
    if (inRoom) p.wet *= 0.4;
    const chain = new Chain(bus, profile.echo, inRoom ? ROOM_SEND : 0);
    chain.place(p, level);
    const src = bus.ctx.createBufferSource();
    src.buffer = buffer;
    // A reload is fitted to the time the weapon takes (a little faster or slower), whatever the take's length.
    const fit = opts.fit ? Math.max(0.85, Math.min(1.3, buffer.duration / opts.fit)) : 1;
    // A small random pitch keeps repeated takes from sounding cloned. A voice keeps its own.
    src.playbackRate.value = (opts.rate ?? 1) * fit * (1 + (profile === PROFILES.voice ? 0 : 0.045) * (2 * unit(seed) - 1));
    const startAt = bus.ctx.currentTime + (opts.own ? 0 : p.delay) + (opts.after ?? 0);
    // A take cut short fades out over its last third, so a fast burst is a run of cracks, not a pile of overlapping tails.
    let cutGain: GainNode | undefined;
    if (opts.cut && opts.cut < buffer.duration) {
      cutGain = bus.ctx.createGain();
      cutGain.gain.setValueAtTime(1, startAt + opts.cut * 0.6);
      cutGain.gain.linearRampToValueAtTime(0, startAt + opts.cut);
      src.connect(cutGain);
      cutGain.connect(chain.input);
    } else src.connect(chain.input);
    this.active++;
    src.onended = () => {
      this.active--;
      src.disconnect();
      cutGain?.disconnect();
      chain.dispose();
    };
    src.start(startAt, Math.min(opts.offset ?? 0, buffer.duration));
    if (cutGain) src.stop(startAt + opts.cut!);
    this.played[name] = (this.played[name] ?? 0) + 1;
    return true;
  }

  private gunshot(weapon: number, from: { x: number; y: number; z: number }, own: boolean, sound?: string, timing: { after?: number; cut?: number; level?: number } = {}): void {
    const name = sound ?? WEAPONS[weapon]?.name ?? 'carbine';
    const listener = this.listener;
    if (!listener) return;
    const d = own ? 0 : Math.hypot(from.x - listener.x, from.y - listener.y, from.z - listener.z);
    // The close recording fades into the far one with range.
    const far = distantBlend(d);
    if (name === 'mortar') {
      this.mortarFire(from, own);
      return;
    }
    this.wantHandling();
    if (!sound && d < 40) this.eject(weapon, from, own);
    if (name === 'rpg' || name === 'stinger') {
      this.launch(from, own, name === 'stinger');
      return;
    }
    // The flamethrower's roar is a loop on whoever sprays (flames in the frame), not a report per pulse.
    if (name === 'flamethrower') return;
    if (name === 'shotgun') {
      // No 12-gauge recording yet: the heavy rifle's report pitched down reads as a shotgun's deeper boom, and the
      // pump's clack-clack (a light metal knock, twice) follows it. A stand-in until a CC0 take is added.
      if (far < 1) this.play('shotgun-boom', from, PROFILES.gun, { own, level: (1 - far) * 1.1, rate: 0.74 });
      if (far > 0) this.play('shotgun-boom-far', from, PROFILES.gun, { own, level: far, rate: 0.8 });
      if (far < 0.7) {
        this.play('metal-hit', from, PROFILES.melee, { own, level: 0.18 * (1 - far), rate: 2.2, after: 0.42 });
        this.play('metal-hit', from, PROFILES.melee, { own, level: 0.2 * (1 - far), rate: 1.9, after: 0.6 });
      }
      return;
    }
    if (name === 'sniper') {
      this.sniperShot(from, own, far, d);
      return;
    }
    // Each shot gets its own small level change on top of the take and pitch variation, so a run of shots never repeats exactly.
    const jitter = 0.89 + 0.22 * unit(this.counter * 7 + 3);
    // Guns without recordings of their own borrow the nearest we hold: the SMG fires the sidearm's 9 mm, the LMG the carbine's 5.56.
    const voice = GUN_VOICES[name] ?? name;
    // Your own gun uses the take recorded behind the shooter (with its close room reflections) when there is one.
    const near = own && this.bank?.has(`${voice}-own`) ? `${voice}-own` : voice;
    const t = { ...(timing.after && { after: timing.after }), ...(timing.cut && { cut: timing.cut }) };
    const lvl = jitter * (timing.level ?? 1);
    if (far < 1) this.play(near, from, PROFILES.gun, { own, level: (1 - far) * lvl, ...t });
    if (far > 0) this.play(`${voice}-far`, from, PROFILES.gun, { own, level: far * lvl, ...t });
    // Indoors the walls ring: a real indoor range's reverb tail, a few ms behind the crack, over the close take.
    if (this.indoors && far < 0.8 && this.bank?.has(`${voice}-room`)) this.play(`${voice}-room`, from, PROFILES.gun, { own, level: (1 - far) * lvl * 0.7, after: 0.012 + (timing.after ?? 0), ...(timing.cut && { cut: timing.cut }) });
  }

  /** Per robot dog pilot: when its next round's report is due (audio clock), and the last muzzle for the burst's tail. */
  private robotGuns = new Map<number, { next: number; at: { x: number; y: number; z: number }; tail: boolean }>();

  /**
   * One round from a robot dog's machine gun. Snapshots bring its rounds in lumps (15 Hz against a 720 rpm gun), so a
   * report played as each arrives would stutter. Each is laid on a steady cadence instead, a little behind the news,
   * and cut short so a burst is a run of cracks that never starves the voice pool. The tail rolls out once it stops.
   */
  private robotRound(shooter: number, from: { x: number; y: number; z: number }): void {
    const ctx = this.bus?.ctx;
    if (!ctx) return;
    const now = ctx.currentTime;
    const g = this.robotGuns.get(shooter) ?? { next: 0, at: from, tail: false };
    const slot = robotSlot(g.next, now, ROBOT_SHOT_PERIOD);
    this.gunshot(0, from, false, 'coax', { after: slot.start - now, cut: ROBOT_SHOT_PERIOD * 2.2, level: 0.9 });
    g.next = slot.next;
    g.at = from;
    g.tail = true;
    this.robotGuns.set(shooter, g);
  }

  /** A burst over: one round's full take and its distant roll, once, as the last report dies. */
  private robotTails(): void {
    const ctx = this.bus?.ctx;
    if (!ctx) return;
    for (const g of this.robotGuns.values()) {
      if (!g.tail || ctx.currentTime < g.next + 0.05) continue;
      g.tail = false;
      this.gunshot(0, g.at, false, 'coax', { level: 0.45 });
    }
  }

  /**
   * The sniper rifle's report: the Tikka T3 bolt-action takes (rifle-*), with the distant take slowed underneath as the
   * .308's heavier boom rolling off the buildings, so it reads well over the carbine at any range. Then the bolt, worked
   * as the client animates it (SNIPER_BOLT in weapons.ts): lifted, drawn back, run home and turned down, four light
   * metal knocks. The bolt only carries a short way, so far shots are the report alone.
   */
  private sniperShot(from: { x: number; y: number; z: number }, own: boolean, far: number, d: number): void {
    const jitter = 0.94 + 0.12 * unit(this.counter * 7 + 3);
    const near = own && this.bank?.has('rifle-own') ? 'rifle-own' : 'rifle';
    if (far < 1) this.play(near, from, PROFILES.gun, { own, level: (1 - far) * 1.25 * jitter });
    this.play('rifle-far', from, PROFILES.gun, { own, level: (0.45 + 0.75 * far) * jitter, rate: 0.72 });
    if (this.indoors && far < 0.8 && this.bank?.has('carbine-room')) this.play('carbine-room', from, PROFILES.gun, { own, level: (1 - far) * 0.9, rate: 0.8, after: 0.012 });
    if (d > SNIPER_BOLT_HEARD) return;
    const bolt = own ? 0.32 : 0.22 * (1 - d / SNIPER_BOLT_HEARD);
    for (const [at, rate, level] of SNIPER_BOLT_SOUNDS) this.play('metal-hit', from, PROFILES.melee, { own, level: bolt * level, rate, after: at });
  }

  /** The robber's line at the teller counter, as the teller job starts. */
  bankRobbery(at: { x: number; z: number }): void {
    this.play('bank-robbery', { x: at.x, y: 1.6, z: at.z }, PROFILES.voice, {});
  }

  /**
   * The vault dial under your hand: a faint tick for each number, a crisper click the closer it is to the next number of
   * the combination (`strength` 0 to 1), and a heavy clunk as a tumbler falls into place.
   */
  dialTick(at: { x: number; y: number; z: number }, strength: number, found = false): void {
    if (!this.listener) return;
    if (found) this.play('metal-hit', at, PROFILES.melee, { own: true, level: 0.55, rate: 1.3 });
    else this.play('metal-hit', at, PROFILES.melee, { own: true, level: 0.05 + 0.4 * strength, rate: 3.4 - strength * 0.8 });
  }

  /** A gull calling from where it is: its everyday cry, or the alarm of a flock scattering. */
  /** A shark kill: the victim's scream, muffled by the water, with a gurgle of bubbles under it. */
  drownScream(at: { x: number; y: number; z: number }): void {
    if (!this.listener) return;
    this.play('drown-scream', at, PROFILES.voice, { level: 1.3, rate: 0.94, muffle: UNDERWATER_CUTOFF });
    this.play('gurgle', at, PROFILES.voice, { level: 1.1, rate: 0.85, muffle: UNDERWATER_CUTOFF * 1.5 });
  }

  gull(at: { x: number; y: number; z: number }, alarm: boolean): void {
    if (this.listener) this.play(alarm ? 'gull-alarm' : 'gull', at, PROFILES.bird, { level: alarm ? 1 : 0.8 });
  }

  /** Fetches the dog sounds, once: called when a dog first comes within earshot. */
  wantDogs(): void {
    if (this.dogsLoading || !this.bank) return;
    this.dogsLoading = true;
    void this.bank.load(DOG_SOUNDS);
  }

  /** A dog's bark, growl, whimper or yelp (see audio/dog-voices.ts for when). */
  dog(at: { x: number; y: number; z: number }, kind: 'bark' | 'growl' | 'whimper' | 'yelp'): void {
    this.wantDogs();
    if (!this.listener) return;
    if (kind === 'bark') this.play('dog-bark', at, PROFILES.dog, { level: 1 });
    else if (kind === 'growl') this.play('dog-growl', at, PROFILES.voice, { level: 0.9 });
    else if (kind === 'whimper') this.play('dog-whimper', at, PROFILES.voice, { level: 0.7 });
    else this.play('dog-yelp', at, PROFILES.dog, { level: 1 });
  }

  /** A dog's jaws closing on someone: the snap and a snarl. */
  dogBite(at: { x: number; y: number; z: number }): void {
    this.wantDogs();
    if (!this.listener) return;
    this.play('dog-bite', at, PROFILES.voice, { level: 1 });
  }

  /**
   * A rocket leaving the tube: the launch's whoosh and bang (ours at once, others' as their rocket appears). The
   * Stinger's is the same recording a little higher and sharper: its small eject motor kicks the missile out before the
   * flight motor lights.
   */
  launch(at: { x: number; y: number; z: number }, own = false, stinger = false): void {
    if (this.listener) this.play('launch', at, PROFILES.gun, { own, level: stinger ? 1 : 1.1, ...(stinger ? { rate: 1.18 } : {}) });
  }

  /** A HIMARS rocket leaving its pod: the launcher's roar, slowed and louder for a 227 mm motor, carried far. */
  himarsLaunch(at: { x: number; y: number; z: number }, own = false): void {
    if (this.listener) this.play('launch', at, PROFILES.blast, { own, level: 1.5, rate: 0.68 });
  }

  /** A mortar firing: the deep, hollow report of the bomb leaving the tube (a real M224), ours at once. */
  mortarFire(at: { x: number; y: number; z: number }, own = false): void {
    if (this.listener) this.play('mortar', at, PROFILES.gun, { own, level: 1.1 });
  }

  /**
   * A mortar bomb coming down near us: the rush and whistle of its fall, started `left` seconds before it lands so it
   * ends on the blast (the recording is MORTAR_INCOMING_LENGTH long; less time left starts it part-way in).
   */
  mortarIncoming(at: { x: number; y: number; z: number }, left: number): void {
    if (this.listener) this.play('mortar-incoming', at, PROFILES.blast, { level: 1.2, offset: Math.max(0, MORTAR_INCOMING_LENGTH - left) });
  }

  /** A tank's smoke dischargers going off: the grenades' pops (the flares' rendered salvo), from the turret. */
  smokeLaunch(at: { x: number; y: number; z: number }): void {
    this.flares(at);
  }

  /**
   * The destroyer's 5-inch Mk 45: a real howitzer's report with a heavier body under it, and a long distant take
   * past a few hundred metres. Its own gunner hears it at the shoulder.
   */
  navalGun(at: { x: number; y: number; z: number }, own = false): void {
    const l = this.listener;
    if (!l) return;
    const d = own ? 0 : Math.hypot(at.x - l.x, at.y - l.y, at.z - l.z);
    const far = distantBlend(d, 250, 900);
    if (far < 1) this.play('naval-gun', at, PROFILES.blast, { own, level: 1.3 * (1 - far) });
    if (far > 0) this.play('naval-gun-far', at, PROFILES.blast, { level: 1.4 * far });
  }

  /** A missile climbing out of the destroyer's vertical launch cell: a booster's ignition and roar that carries across the bay. */
  vlsLaunch(at: { x: number; y: number; z: number }, own = false): void {
    if (this.listener) this.play('vls-launch', at, PROFILES.blast, { own, level: own ? 1.1 : 1.3 });
  }

  /** A torpedo leaving its tube: the compressed-air thump and the slap on the water, low and short. */
  torpedoLaunch(at: { x: number; y: number; z: number }): void {
    if (!this.listener) return;
    this.play('naval-gun', at, PROFILES.blast, { level: 0.5, rate: 0.6 });
    this.splash(at, 0.8);
  }

  /** An alligator's bellow or hiss (Sawgrass): a growl for a lunge or a roar, a hiss when it is warning something off. */
  gatorCall(at: { x: number; y: number; z: number }, kind: 'growl' | 'hiss' = 'growl'): void {
    if (this.listener) this.play(kind === 'hiss' ? 'gator-hiss' : 'gator-growl', at, PROFILES.impact, { level: kind === 'hiss' ? 1.2 : 1.4 });
  }

  /** A whale breathing out at the surface: the humpback's deep whoosh carries a few hundred metres over flat water. */
  whaleBlow(at: { x: number; y: number; z: number }, size = 1): void {
    if (this.listener) this.play('whale-blow', at, PROFILES.rotor, { level: 1.2 * size, rate: 1.05 - 0.15 * size });
  }

  /** A humpback crashing back after a breach: thirty tonnes hitting the water, then the splash. */
  whaleBreach(at: { x: number; z: number }): void {
    if (!this.listener) return;
    this.play('whale-breach', { x: at.x, y: WATER_LEVEL, z: at.z }, PROFILES.blast, { level: 1.1 });
    this.splash(at, 1.2);
  }

  /** Under the sea: a humpback's song phrase or a sperm whale's clicks, carried far by the water and dulled by it. */
  whaleCall(at: { x: number; y: number; z: number }, kind: 'song' | 'clicks'): void {
    if (!this.listener) return;
    if (kind === 'song') this.play('whale-song', at, PROFILES.jet, { level: 1.3, muffle: UNDERWATER_CUTOFF * 3 });
    else this.play('sperm-clicks', at, PROFILES.rotor, { level: 1, muffle: UNDERWATER_CUTOFF * 6 });
  }

  /** A tank's main gun: the explosion recording pitched down, a deep crack and boom heard across the base. */
  cannon(at: { x: number; y: number; z: number }, own = false): void {
    if (this.listener) this.play('explosion', at, PROFILES.blast, { own, level: 1.2, rate: 0.8 });
  }

  /**
   * One round of an aircraft's gun: a heavy thump at the gun's real rate (the server fires one every few ticks), heard
   * by whoever flies it at once, and by everyone else from the muzzle with distance falloff, travel delay and the
   * aircraft's doppler shift.
   */
  aircraftRound(from: { x: number; y: number; z: number }, gunner: AircraftGunner, own: boolean): void {
    const listener = this.listener;
    if (!listener || !this.running) return;
    const d = own ? 0 : Math.hypot(from.x - listener.x, from.y - listener.y, from.z - listener.z);
    const closing = own || d < 0.5 ? 0 : (gunner.vx * (listener.x - from.x) + gunner.vy * (listener.y - from.y) + gunner.vz * (listener.z - from.z)) / d;
    this.gunRounds++;
    if (gunner.gun === 'chain' || gunner.gun === 'phalanx') {
      this.gunBursts?.round(own ? -1 : gunner.id ?? 0, from, { x: gunner.vx, y: gunner.vy, z: gunner.vz }, own, listener, gunner.gun);
      this.played[gunner.gun] = (this.played[gunner.gun] ?? 0) + 1;
      return;
    }
    for (const v of gunVoices(gunner.gun, d, closing, this.gunRounds)) this.play(v.name, from, PROFILES.gun, { own, level: v.level * (0.9 + 0.2 * unit(this.gunRounds * 5 + 1)), rate: v.rate });
  }

  /** The pilot's own gun, the moment they fire it (the server's echo of the round arrives a round trip later and is not heard twice). */
  localAircraftShot(gun: GunKind): void {
    const l = this.listener;
    if (l) this.aircraftRound({ x: l.x, y: l.y, z: l.z }, { gun, vx: 0, vy: 0, vz: 0 }, true);
  }

  /** Where a round of an aircraft's gun lands: a thud in a body, a clang in a car, a crack in dirt or concrete. Every other round, so a burst isn't a roar of clicks. */
  private roundLands(shot: ShotEvent, own: boolean): void {
    if (!this.listener || ++this.roundHits % 2 !== 0) return;
    const at = { x: shot.to[0], y: shot.to[1], z: shot.to[2] };
    const name = shot.target || shot.seated ? 'bullet-body' : shot.car !== undefined ? 'bullet-metal' : 'bullet-ground';
    this.play(name, at, PROFILES.impact, { level: own ? 1.1 : 1, rate: 0.95 });
  }

  /** Our own shot, the moment we fire it (the server's echo of it arrives a round trip later). */
  localShot(weapon: number): void {
    const l = this.listener;
    if (l) this.gunshot(weapon, { x: l.x, y: l.y + 1.4, z: l.z }, true);
  }

  /** Something hitting the water at `at`: a splash that is deeper and louder the bigger it is. */
  splash(at: { x: number; z: number }, size: number): void {
    const point = { x: at.x, y: WATER_LEVEL, z: at.z };
    const big = Math.min(1, size / 1.2);
    this.play('splash', point, PROFILES.impact, { level: 0.35 + 0.65 * big, rate: 1.25 - 0.55 * big });
  }

  /** Fetches the gun-handling sounds, once, the first time a gun is heard or handled. */
  private wantHandling(): void {
    if (this.handlingLoading || !this.bank) return;
    this.handlingLoading = true;
    void this.bank.load(HANDLING_SOUNDS);
  }

  /**
   * Tells the audio what the ground is made of at a point (the client wires this to the layout once). Casings and
   * landing rounds use it. Any new weapon that wants surface-aware sound can call `impact` and `casing` below.
   */
  setGround(probe: GroundProbe): void {
    this.ground = probe;
  }

  /** A casing hits the ground a moment after a shot (a pump or bolt gun drops it when the action is worked). */
  private eject(weapon: number, from: { x: number; y: number; z: number }, own: boolean): void {
    const h = handlingFor(weapon);
    if (!h.casing) return;
    this.casing({ x: from.x, y: from.y - 1.35, z: from.z }, own, typeof h.casing === 'object' ? h.casing.rack : 0.32 + 0.1 * unit(this.counter * 13 + 5));
  }

  /**
   * One casing landing at `at` (the shooter's feet), `delay` seconds from now, with the sound of what it lands on.
   * At most one per 80 ms: a full-auto burst tinkles rather than roars.
   */
  casing(at: { x: number; y: number; z: number }, own: boolean, delay = 0.35): void {
    const ctx = this.ctx;
    if (!ctx || !this.listener) return;
    const when = ctx.currentTime + delay;
    if (when - this.lastCasing < 0.08) return;
    this.lastCasing = when;
    const ground = this.ground(at.x, at.y, at.z);
    const c = casingSound(ground);
    // Dropped into the bay: a plink and a small ring where it lands (the shooter's feet, a stride to one side).
    if (ground === 'water' && this.onCasingWater) {
      const fall = this.onCasingWater;
      const x = at.x + 0.4;
      const z = at.z + 0.3;
      setTimeout(() => { if (!this.disposed) fall(x, z); }, delay * 1000);
    }
    // A casing lands a stride from the shooter's feet, to one side; your own is right beside you.
    const spot = own ? { x: this.listener.x + 0.5, y: this.listener.y, z: this.listener.z + 0.3 } : at;
    this.play(c.name, spot, PROFILES.step, { level: 0.55 * c.level, rate: c.rate * (0.92 + 0.16 * unit(this.counter * 3 + 1)), own: false, after: delay });
  }

  /** A weapon's reload sound, fitted to the time it takes. `weapon` is a WEAPONS index or a weapon name. */
  reload(weapon: number | string, at: { x: number; y: number; z: number }, own: boolean): void {
    const h = handlingFor(weapon);
    const def = typeof weapon === 'number' ? WEAPONS[weapon] : WEAPONS.find((w) => w.name === weapon);
    this.wantHandling();
    if (h.reload) this.play(h.reload, at, PROFILES.melee, { own, level: own ? 0.9 : 0.8, ...(def?.reloadTicks ? { fit: def.reloadTicks * TICK_DT } : {}) });
  }

  /** The empty click when the trigger is pulled with nothing to fire (our own gun only: nobody else's trigger is seen). */
  dryFire(weapon: number | string): void {
    const h = handlingFor(weapon);
    const l = this.listener;
    this.wantHandling();
    if (l && h.dry) this.play(h.dry, { x: l.x, y: l.y + 1.2, z: l.z }, PROFILES.melee, { own: true, level: 0.9 });
  }

  /** A weapon coming out: holster leather and metal, heavier for a long gun. */
  draw(weapon: number | string, at: { x: number; y: number; z: number }, own: boolean): void {
    const h = handlingFor(weapon);
    this.wantHandling();
    if (h.draw) this.play('draw', at, PROFILES.melee, { own, level: h.draw.level, rate: h.draw.rate });
  }

  /**
   * A round (or a shard, a dropped grenade) landing on a surface at `at`. Hard surfaces now and then throw a
   * ricochet. At most a handful a snapshot, so a shotgun's nine pellets or a burst never become a wall of noise.
   */
  impact(surface: Surface, at: { x: number; y?: number; z: number }, level = 1): void {
    if (!this.listener || this.impactsThisSnapshot >= 6) return;
    this.wantHandling();
    this.impactsThisSnapshot++;
    this.roundHits++;
    if (this.play(impactSound(surface), at, PROFILES.impact, { level: level * impactLevel(surface) }) && rings(surface) && this.roundHits % 5 === 0) {
      this.play('ricochet', at, PROFILES.impact, { level: 0.55 * level, after: 0.03 });
    }
  }

  /** The tank's coax machine gun, the moment we fire it. */
  localCoax(): void {
    const l = this.listener;
    if (l) this.gunshot(0, { x: l.x, y: l.y + 1.4, z: l.z }, true, 'coax');
  }

  /**
   * C4 and landmines (charges.ts), from the sounds we have: the whoosh of a throw (or the scrape of a mine set down),
   * a brick slapping onto what it hit, and the click of a mine going live.
   */
  charge(kind: 'throw' | 'stick' | 'arm', at: { x: number; y: number; z: number }, own = false): void {
    if (!this.listener) return;
    if (kind === 'throw') this.play('bat-swing', at, PROFILES.melee, { own, level: 0.45, rate: 1.35 });
    else if (kind === 'stick') this.play('metal-hit', at, PROFILES.melee, { level: 0.3, rate: 0.7 });
    else this.play('metal-hit', at, PROFILES.melee, { level: 0.22, rate: 2.6 });
  }

  /** A melee weapon whooshing through the air: ours at once, others' as their swing arrives. */
  swing(weapon: number, at: { x: number; y: number; z: number }, own: boolean): void {
    if (WEAPONS[weapon]?.kind === 'charge') return this.charge('throw', at, own);
    const name = WEAPONS[weapon]?.name;
    if (name && this.listener) this.play(`${name}-swing`, at, PROFILES.melee, { own, level: 0.8 });
  }

  /** A melee hit landing on a person, or on a car's bodywork. */
  /**
   * The basketball meeting something. The swish is the recorded net; the rim rings like light metal. We have no
   * ball-bounce recording yet, so the floor and backboard borrow a concrete footstep's thud.
   */
  ball(contact: 'swish' | 'rim' | 'backboard' | 'floor', at: { x: number; y: number; z: number }): void {
    if (!this.listener) return;
    if (contact === 'swish') this.play('ball-net', at, PROFILES.melee);
    else if (contact === 'rim') this.play('metal-hit', at, PROFILES.melee, { level: 0.45, rate: 1.5 });
    else this.play('step/concrete', at, PROFILES.step, { level: contact === 'backboard' ? 1.2 : 1.6, rate: 0.8 });
  }

  /** Fetches the volleyball recordings, once: called when the court first comes near. */
  wantVolley(): void {
    if (this.volleyLoading || !this.bank) return;
    this.volleyLoading = true;
    void this.bank.load(VOLLEY_SOUNDS);
  }

  /**
   * Beach volleyball: a touch on the ball (soft forearm bump to an open-hand spike), the ball into the sand, the
   * referee's whistle, and the crowd's reaction to a point (`cheer` for an ace, a kill, a stuff block or a long rally).
   * Recordings (CC0, see CREDITS.md) once they're in; until then, or if they fail to load, the rendered stand-ins
   * (volley-sounds.ts).
   */
  volley(kind: VolleySoundKind, at: { x: number; y: number; z: number }): void {
    this.wantVolley();
    const bus = this.bus;
    if (!bus || !this.listener) return;
    const recorded = VOLLEY_RECORDINGS[kind];
    if (this.bank?.pick(recorded.name, 0)) {
      this.play(recorded.name, at, recorded.profile, { level: recorded.level });
      return;
    }
    const v = (this.volleyBuffers ??= {});
    const make = (key: string, render: () => AudioBuffer): AudioBuffer => (v[key] ??= render());
    switch (kind) {
      case 'bump':
        return this.playBuffer(make('bump', () => ballHitBuffer(bus.ctx, 0.1)), at, PROFILES.melee, 0.7);
      case 'set':
        return this.playBuffer(make('set', () => ballHitBuffer(bus.ctx, 0.35)), at, PROFILES.melee, 0.6);
      case 'serve':
        return this.playBuffer(make('serve', () => ballHitBuffer(bus.ctx, 0.7)), at, PROFILES.melee, 0.85);
      case 'spike':
        return this.playBuffer(make('spike', () => ballHitBuffer(bus.ctx, 1)), at, PROFILES.impact, 1);
      case 'block':
        return this.playBuffer(make('block', () => ballHitBuffer(bus.ctx, 0.85)), at, PROFILES.impact, 0.9);
      case 'land':
        return this.playBuffer(make('land', () => sandThudBuffer(bus.ctx)), at, PROFILES.step, 1.4);
      case 'whistle':
        return this.playBuffer(make('whistle', () => whistleBuffer(bus.ctx)), at, PROFILES.bird, 0.5);
      case 'final':
        return this.playBuffer(make('final', () => whistleBuffer(bus.ctx, 2)), at, PROFILES.bird, 0.55);
      case 'clap':
        return this.playBuffer(make('clap', () => crowdBuffer(bus.ctx, 9, 0)), at, PROFILES.fire, 0.8);
      case 'cheer':
        return this.playBuffer(make('cheer', () => crowdBuffer(bus.ctx, 22, 0.8)), at, PROFILES.fire, 1);
    }
  }

  private volleyLoading = false;
  private volleyBuffers: Record<string, AudioBuffer> | undefined;

  /** A skateboard's or bike's wheels coming down (the old game's skate-touchdown.js clack), louder for a bigger drop. */
  rideLanding(bike: boolean, at: { x: number; y: number; z: number }, impact: number): void {
    const bus = this.bus;
    if (!bus) return;
    const key = bike ? 1 : 0;
    this.landings[key] ??= wheelLandingBuffer(bus.ctx, bike);
    this.playBuffer(this.landings[key], at, PROFILES.step, 0.35 + 0.65 * Math.max(0, Math.min(1, impact)));
  }

  private landings: (AudioBuffer | undefined)[] = [];
  private flareSalvo: AudioBuffer | undefined;

  /**
   * A salvo of flares: the dispenser's cartridges going off one after another (a hard pyrotechnic pop each, in step
   * with flares.ts's ripple) and the hiss of magnesium burning away behind. Rendered here; no recording yet.
   */
  flares(at: { x: number; y: number; z: number }): void {
    const bus = this.bus;
    if (!bus) return;
    this.flareSalvo ??= flareSalvoBuffer(bus.ctx);
    this.playBuffer(this.flareSalvo, at, PROFILES.gun, 0.9);
  }

  /** One positional sound from a buffer rendered here (no bank entry). */
  private playBuffer(buffer: AudioBuffer, point: { x: number; y?: number; z: number }, profile: Profile, level: number): void {
    const bus = this.bus;
    const listener = this.listener;
    if (!bus || !listener || !this.running || this.active >= this.options.maxVoices) return;
    const p = placement(listener, point, profile);
    if (level * p.gain < 0.004) return;
    const chain = new Chain(bus, profile.echo);
    chain.place(p, level);
    const src = bus.ctx.createBufferSource();
    src.buffer = buffer;
    src.connect(chain.input);
    this.active++;
    src.onended = () => {
      this.active--;
      src.disconnect();
      chain.dispose();
    };
    src.start(bus.ctx.currentTime + p.delay);
  }

  meleeHit(weapon: number, at: { x: number; y: number; z: number }, vehicle: boolean): void {
    const name = WEAPONS[weapon]?.name;
    if (!name || !this.listener) return;
    if (name === 'fists' && !vehicle) return this.punch(at);
    this.play(vehicle ? 'metal-hit' : `${name}-hit`, at, PROFILES.melee);
  }

  /**
   * A bare-fist punch landing on someone. There's no punch recording yet: the bat's hit on a body, quieter and pitched
   * up, reads as a fist (a stand-in until a CC0 punch take is added).
   */
  punch(at: { x: number; y: number; z: number }): void {
    if (this.listener) this.play('bat-hit', at, PROFILES.melee, { level: 0.55, rate: 1.4 });
  }

  /**
   * A car hitting someone: a dull body thud (the bat's hit on a body, pitched down) over a light knock of the bodywork,
   * louder the faster the car. No dedicated recording yet; this pairing is the stand-in.
   */
  personHit(at: { x: number; y?: number; z: number }, speed: number): void {
    if (!this.listener) return;
    const hard = Math.max(0, Math.min(1, speed / 20));
    this.play('bat-hit', at, PROFILES.impact, { level: 0.6 + 0.6 * hard, rate: 0.7 });
    this.play('metal-hit', at, PROFILES.impact, { level: 0.2 + 0.3 * hard, rate: 0.8 });
  }

  /** Fetches the body-crush takes ahead of need: called as a building starts coming down, before any rubble lands. */
  wantCrush(): void {
    if (this.crushLoading || !this.bank) return;
    this.crushLoading = true;
    void this.bank.load(['body-crush', 'topple-creak']);
  }

  /**
   * A tower giving way at the start of its topple (docs/DESTRUCTION.md): the steel frame groaning and the structure
   * cracking apart through the slow first lean, the ground rumbling under it, before the block picks up speed and comes
   * down (the landing has its own rumble). Heard across the city: a building going is the loudest thing in it.
   */
  toppleCreak(at: { x: number; y?: number; z: number }): void {
    this.wantCrush();
    if (!this.listener) return;
    // Carried like a blast: a building giving way is heard blocks off, not just across the street.
    this.play('topple-creak', at, PROFILES.blast, { level: 0.8 });
    this.play('topple-creak', at, PROFILES.blast, { level: 0.35, rate: 0.7, after: 0.15 });
    this.play('concrete-break', at, PROFILES.impact, { level: 1.1, rate: 0.6 });
  }

  /**
   * Someone crushed under falling rubble: the wet crunch of bone giving way and flesh bursting (three takes, built from
   * CC0 recordings, see sfx/CREDITS.md), under a heavy masonry thud and a second, lower crunch a beat later as the rest
   * of the weight settles on them.
   */
  bodyCrush(at: { x: number; y?: number; z: number }): void {
    this.wantCrush();
    if (!this.listener) return;
    this.play('body-crush', at, PROFILES.impact, { level: 1.5 });
    this.play('body-crush', at, PROFILES.impact, { level: 0.7, rate: 0.72, after: 0.16 });
    this.play('bat-hit', at, PROFILES.impact, { level: 0.9, rate: 0.45 });
  }

  /** Someone who fell too far landing: a heavy wet thud of the body hitting the ground, the crunch of bone a beat behind it. */
  bodySplat(at: { x: number; y?: number; z: number }): void {
    this.wantCrush();
    if (!this.listener) return;
    this.play('bat-hit', at, PROFILES.impact, { level: 1.1, rate: 0.38 });
    this.play('body-crush', at, PROFILES.impact, { level: 1.3, rate: 0.85, after: 0.05 });
    this.play('body-crush', at, PROFILES.impact, { level: 0.6, rate: 0.65, after: 0.2 });
  }

  /**
   * A car crushed flat under a tank: mostly metal. The Chieftain recording (the long crunch and groan) over a deep
   * layer of folding and scraping steel, and the glass only a faint, late accent.
   */
  carCrush(at: { x: number; y?: number; z: number }): void {
    if (!this.listener) return;
    this.play('tank-crush', at, PROFILES.impact, { level: 1.3 });
    this.play('car-crush-metal', at, PROFILES.impact, { level: 1.2, rate: 0.95 });
    this.play('metal-hit', at, PROFILES.impact, { level: 0.55, rate: 0.5, after: 0.12 });
    this.play('plate-glass', at, PROFILES.impact, { level: 0.14, rate: 0.8, after: 0.25 });
  }

  /**
   * Masonry breaking (a wall panel, a pillar, a chunk of building, whatever brought it down): the crack as it goes, the
   * blocks landing and settling a moment later, and for several panels at once the long rumble of a collapse. `panels`
   * is how many broke together; `force` (0..1) is how hard they were hit.
   */
  masonryBreak(at: { x: number; y?: number; z: number }, panels: number, force: number): void {
    if (!this.listener) return;
    const hard = Math.max(0, Math.min(1, force));
    this.play('concrete-break', at, PROFILES.impact, { level: 0.8 + 0.5 * hard, rate: 1.05 - 0.2 * hard });
    this.play('concrete-break', at, PROFILES.impact, { level: 0.4 + 0.3 * hard, rate: 0.75, after: 0.09 });
    this.play('concrete-settle', at, PROFILES.impact, { level: 0.6 + 0.3 * hard, rate: 0.9, after: 0.45 });
    if (panels > 1) this.play('concrete-settle', at, PROFILES.impact, { level: 0.5, rate: 0.75, after: 0.85 });
    if (panels > 2) this.play('rubble', at, PROFILES.impact, { level: Math.min(1, 0.5 + panels * 0.1), after: 0.12 });
  }

  /** A tyre shot out: a sharp bang and the rim's clank. No dedicated recording yet; a sped-up blast is the stand-in. */
  tyrePop(at: { x: number; y?: number; z: number }): void {
    if (!this.listener) return;
    this.play('explosion', at, PROFILES.impact, { level: 0.32, rate: 2.8 });
    this.play('metal-hit', at, PROFILES.impact, { level: 0.25, rate: 1.3 });
  }

  /**
   * A car landing on its wheels: the bodywork's thump on the springs, and past about 9 m/s the floor striking the road.
   * `impact` is how fast it came down (m/s).
   */
  carLanding(at: { x: number; y?: number; z: number }, impact: number): void {
    if (!this.listener) return;
    const hard = Math.max(0, Math.min(1, (impact - 5) / 10));
    this.play('bat-hit', at, PROFILES.impact, { level: 0.5 + 0.6 * hard, rate: 0.4 });
    this.play('metal-hit', at, PROFILES.impact, { level: 0.15 + 0.35 * hard, rate: 0.6 });
    if (impact > 9) this.play('crash', at, PROFILES.impact, { level: 0.25 + 0.5 * hard, rate: 1.15 });
  }

  /** A wheel rolling over a body: a dull, heavy thump, louder the faster the car (once per axle: thump-thump). */
  bodyBump(at: { x: number; y?: number; z: number }, speed: number): void {
    if (!this.listener) return;
    const hard = Math.max(0, Math.min(1, speed / 15));
    this.play('bat-hit', at, PROFILES.impact, { level: 0.35 + 0.5 * hard, rate: 0.45 });
  }

  /**
   * Panes breaking this snapshot: one sound per spot (a blast takes out dozens at once, and they'd pile up into noise).
   * A single pane is a bullet or a blow through it; several together are a whole window wall coming down.
   */
  glass(spots: readonly { x: number; y: number; z: number; panes: number }[]): void {
    if (!this.listener) return;
    for (const s of spots.slice(0, 4)) {
      this.play('plate-glass', s, PROFILES.impact, { level: Math.min(1.3, 0.75 + s.panes * 0.1), rate: 0.95 + (s.panes % 3) * 0.05 });
      if (s.panes === 1) this.play('bullet-glass', s, PROFILES.impact, { level: 0.8 });
    }
  }

  /** A round holing a window (or spidering it): a sharp tick of glass, no shatter. */
  glassHit(at: { x: number; y: number; z: number }): void {
    if (!this.listener) return;
    this.play('bullet-glass', at, PROFILES.impact, { level: 0.7, rate: 0.95 });
  }

  /**
   * A car window hit: a round holing it is a sharp tick of glass; one going (a pane shattering) is the crunch of
   * tempered glass falling in, smaller than a shopfront's.
   */
  carGlass(at: { x: number; y: number; z: number }, shattered: boolean): void {
    if (!this.listener) return;
    this.play('bullet-glass', at, PROFILES.impact, { level: shattered ? 0.8 : 0.65, rate: 1.1 });
    if (shattered) this.play('plate-glass', at, PROFILES.impact, { level: 0.7, rate: 1.35 });
  }

  /**
   * Someone going out through a windscreen: the laminated glass tearing (a dull crunch, lower than a side window's
   * tempered burst) and the thud of the body against it.
   */
  windscreenThrow(at: { x: number; y: number; z: number }): void {
    if (!this.listener) return;
    this.play('plate-glass', at, PROFILES.impact, { level: 1.1, rate: 0.72 });
    this.play('bullet-glass', at, PROFILES.impact, { level: 0.9, rate: 0.6 });
    this.play('bullet-body', at, PROFILES.impact, { level: 1.2, rate: 0.7 });
  }

  /** The seatbelt buckling itself once we've sat still in a car for a moment (eject.ts BELT_TICKS): a quiet latch click. */
  buckle(): void {
    const l = this.listener;
    if (!l) return;
    this.play('metal-hit', { x: l.x, y: l.y + 0.9, z: l.z }, PROFILES.melee, { own: true, level: 0.22, rate: 3.1 });
  }

  /** Other players' shots and every explosion in a snapshot. */
  snapshot(snap: SnapshotAudio, selfId: number): void {
    this.selfId = selfId;
    const listener = this.listener;
    if (!listener || !this.running) return;
    // A player holding a gun fetches the handling sounds up front, so the first reload or switch is not lost to the download.
    if (!this.handlingLoading) {
      const mine = snap.players.find((p) => p.id === selfId);
      if (mine && WEAPONS[mine.weapon]?.kind !== 'melee') this.wantHandling();
    }
    // Reloads starting and weapons coming out, for everyone in the snapshot.
    for (const e of this.handling.update(snap.players)) {
      const p = snap.players.find((q) => q.id === e.id);
      if (!p) continue;
      const own = e.id === selfId;
      const at = { x: p.x, y: p.y + 1.1, z: p.z };
      if (own || Math.hypot(at.x - listener.x, at.z - listener.z) < 30) {
        if (e.kind === 'reload') this.reload(e.weapon, at, own);
        else this.draw(e.weapon, at, own);
      }
    }
    this.impactsThisSnapshot = 0;
    let lastShooter = -1;
    let pellets = 0;
    for (const shot of snap.shots) {
      const gunner = snap.gunners?.get(shot.shooter);
      if (gunner) {
        this.roundLands(shot, shot.shooter === selfId);
        if (shot.shooter !== selfId) {
          this.aircraftRound({ x: shot.from[0], y: shot.from[1], z: shot.from[2] }, gunner, false);
          const near = nearestApproach(listener, shot.from, shot.to);
          if (near.distance < 6 && Math.hypot(shot.from[0] - listener.x, shot.from[2] - listener.z) > 12) {
            this.play('bullet-flyby', { x: shot.from[0] + (shot.to[0] - shot.from[0]) * near.t, y: shot.from[1] + (shot.to[1] - shot.from[1]) * near.t, z: shot.from[2] + (shot.to[2] - shot.from[2]) * near.t }, PROFILES.flyby, { level: 1 - near.distance / 7 });
          }
        }
        continue;
      }
      // A robot dog's gun lands its rounds like a rifle's (the remote is what's in its pilot's hands).
      const robot = !!snap.robotGunners?.has(shot.shooter);
      const weapon = robot ? 0 : snap.players.find((p) => p.id === shot.shooter)?.weapon ?? 0;
      // Where the round landed: concrete, dirt, wood, metal, water or flesh (a miss into the open air makes no sound).
      // A shotgun's pellets arrive as a run of shots: the first three are heard.
      const pelletRun = !!WEAPONS[weapon]?.pellets;
      if (WEAPONS[weapon]?.kind === 'gun' && shotLanded(shot.from, shot.to, WEAPONS[weapon]!.range) && (!pelletRun || ++pellets <= 3)) {
        const surface = shotSurface(shot, this.ground);
        this.impact(surface, { x: shot.to[0], y: shot.to[1], z: shot.to[2] });
      }
      const from = { x: shot.from[0], y: shot.from[1], z: shot.from[2] };
      // The robot's gun is heard from the robot, whoever walks it.
      if (robot) {
        this.robotRound(shot.shooter, from);
        continue;
      }
      if (shot.shooter === selfId) continue;
      // A shotgun's pellets arrive as a run of shots from one shooter: one bang for them all.
      const pellet = !!WEAPONS[weapon]?.pellets && shot.shooter === lastShooter;
      lastShooter = shot.shooter;
      if (!pellet) this.gunshot(weapon, from, false, snap.coaxGunners?.has(shot.shooter) ? 'coax' : undefined);
      // A bullet passing close by cracks over you before the report arrives.
      const near = nearestApproach(listener, shot.from, shot.to);
      if (near.distance < 5 && Math.hypot(from.x - listener.x, from.z - listener.z) > 12) {
        const at = { x: from.x + (shot.to[0] - from.x) * near.t, y: from.y + (shot.to[1] - from.y) * near.t, z: from.z + (shot.to[2] - from.z) * near.t };
        this.play('bullet-flyby', at, PROFILES.flyby, { level: 1 - near.distance / 6 });
      }
    }
    for (const b of snap.blasts) {
      const far = distantBlend(Math.hypot(b.x - listener.x, b.z - listener.z), 60, 220);
      if (far < 1) this.play('explosion', b, PROFILES.blast, { level: 1 - far });
      if (far > 0) this.play('explosion-far', b, PROFILES.blast, { level: far });
    }
  }

  /** Once a frame. */
  update(frame: AudioFrame): void {
    this.listener = frame.listener;
    this.indoors = !!frame.indoors;
    const driving = frame.driving !== 0;
    // A new ride (getting in, or straight from one vehicle into another) starts on that vehicle's default, once its
    // predicted state (and so its model) is here: until then it stays quiet rather than blip on in an aircraft.
    if (frame.driving !== this.rideId) {
      this.rideId = frame.driving;
      this.rideKnown = false;
      this.rideStation = RADIO_OFF;
      this.driving = driving;
      this.refreshRadio();
    }
    if (driving && !this.rideKnown && frame.own) {
      this.rideKnown = true;
      this.rideModel = frame.own.model;
      this.rideStation = rideStartStation(this.station, this.rideModel);
      this.refreshRadio();
    }
    if (!this.running || !this.bank) return;
    this.startAmbience();
    this.blendWild(frame.wild ?? 0);
    this.robotTails();
    for (const s of this.options.footsteps ? this.steps.update(frame.walkers, frame.listener, frame.dt) : []) {
      const own = Math.hypot(s.x - frame.listener.x, s.z - frame.listener.z) < 0.5;
      this.play('step/concrete', s, PROFILES.step, { level: s.gain * 0.8, own });
    }
    this.engines?.update(frame.cars, frame.driving, frame.own, frame.listener, frame.dt);
    this.fires?.update(frame.aircraftFires?.length ? [...frame.cars, ...frame.aircraftFires] : frame.cars, frame.listener);
    this.rotors?.update(frame.helis ?? [], frame.listener);
    this.droneSounds?.update(frame.drones ?? [], frame.listener);
    this.planeSounds?.update(frame.plane ?? null, frame.listener);
    this.wind?.update(frame.wind ?? null);
    this.scooterWhine?.update(frame.scooter ?? null);
    this.jetWings?.update(frame.jetWings ?? [], frame.listener);
    this.jetpackSounds?.update(frame.jetpacks ?? [], frame.listener);
    this.jets?.update(frame.jets ?? [], frame.listener);
    this.lockTone?.update(frame.lock ?? 0, frame.warning ?? (frame.incoming ? 3 : 0), frame.dt);
    this.rockets?.update(frame.rockets ?? [], frame.listener);
    this.flames?.update(frame.flames ?? [], frame.listener);
    this.gunBursts?.update(frame.listener);
    this.burning?.update(frame.burning ?? [], frame.listener);
    this.screams?.update(frame.screamers ?? [], frame.listener);
    this.sirens?.update(frame.cars, frame.listener);
    this.horns?.update(frame.cars, frame.listener, this.ctx?.currentTime ?? 0);
    this.radio?.setOn(driving && this.rideStation !== RADIO_OFF);
    if (frame.clock !== undefined) this.club?.update(frame.listener, frame.clock);
    this.crashes(frame);
    this.carDoors(frame);
  }

  /** Doors opening and shutting as people get in and out of cars, and a carjack's door wrenched open and slammed. */
  private carDoors(frame: AudioFrame): void {
    if (!frame.riders) return;
    const byId = new Map(frame.cars.map((c) => [c.id, c]));
    const hasDoors = (id: number): boolean => {
      const c = byId.get(id);
      return !!c && !c.wrecked && !isBoat(c) && !isAircraft(c) && c.model !== VehicleModel.Tank && c.model !== VehicleModel.CoastalGun;
    };
    // The door clips are fetched once the listener is near a car, so the first one opened isn't lost to the download.
    if (!this.doorsAsked && this.bank && frame.cars.some((c) => hasDoors(c.id) && Math.hypot(c.x - frame.listener.x, c.z - frame.listener.z) < DOOR_FETCH_RANGE)) {
      this.doorsAsked = true;
      void this.bank.load(['car-door-open', 'car-door-close']);
    }
    for (const e of this.doors.update(frame.riders, frame.jackDoors ?? new Map(), hasDoors, this.ctx?.currentTime ?? 0)) {
      const c = byId.get(e.car);
      if (!c) continue;
      const at = { x: c.x, y: (c.y ?? 0) + 0.9, z: c.z };
      const own = e.car === frame.driving;
      if (e.kind === 'open') this.play('car-door-open', at, PROFILES.impact, { level: 0.8, after: e.after, own });
      else this.play('car-door-close', at, PROFILES.impact, { level: 1.1, after: e.after, own });
    }
  }

  /** A car that loses health while its speed collapses has hit something; losing health at speed is gunfire. */
  private crashes(frame: AudioFrame): void {
    const seen = new Set<number>();
    for (const c of frame.cars) {
      const v = c;
      if (v.health === undefined) continue;
      seen.add(c.id);
      const prev = this.health.get(c.id);
      const state = prev ?? { health: v.health, speed: Math.abs(c.speed), before: Math.abs(c.speed), acc: 0, cool: 0, crushed: !!c.crushed };
      state.cool = Math.max(0, state.cool - frame.dt);
      const drop = state.health - v.health;
      // The speed it had going in, from the first frame of damage: a collision's slowdown can span a few frames.
      if (drop > 0 && !c.wrecked && state.acc === 0) state.before = state.speed;
      if (drop > 0 && !c.wrecked) state.acc += drop;
      if (state.acc >= 6 && state.cool === 0) {
        const mass = isBoat(c) ? 1500 : carSpec(c).mass;
        for (const l of crashLayers(state.before, c.speed, mass, state.acc)) this.play(l.sound, c, PROFILES.impact, { level: l.level, rate: l.rate, after: l.after });
        state.acc = 0;
        state.cool = 0.3;
      }
      // Seen whole and now flat: a tank just rolled onto it.
      if (c.crushed && !state.crushed) this.carCrush(c);
      state.crushed = !!c.crushed;
      state.health = v.health;
      state.speed = Math.abs(c.speed);
      this.health.set(c.id, state);
    }
    for (const id of this.health.keys()) if (!seen.has(id)) this.health.delete(id);
  }

  get stats(): { state: string; loaded: string[]; voices: number; engines: number; cars: { id: number; voice: string; gear: number; rpm: number; load: number; complete: boolean }[]; airboats: { id: number; load: number; rate: number; level: number }[]; fires: number; rotors: number; jets: number; rockets: number; flames: number; burning: number; screams: number; sirens: number; horns: number; played: Record<string, number>; muted: boolean; radio: boolean; club: string; keepAlive: boolean | null; indoors: boolean; wild: number } {
    return {
      state: this.ctx?.state ?? 'none',
      loaded: this.bank?.loaded ?? [],
      voices: this.active,
      engines: this.engines?.active ?? 0,
      cars: this.engines?.playing ?? [],
      airboats: this.engines?.airboats ?? [],
      fires: this.fires?.active ?? 0,
      rotors: this.rotors?.active ?? 0,
      jets: this.jets?.active ?? 0,
      rockets: this.rockets?.active ?? 0,
      flames: this.flames?.active ?? 0,
      burning: this.burning?.active ?? 0,
      screams: this.screams?.started ?? 0,
      sirens: this.sirens?.active ?? 0,
      horns: this.horns?.active ?? 0,
      played: this.played,
      muted: this.muted,
      radio: this.radio?.playing ?? false,
      club: this.club?.current ?? '',
      keepAlive: this.keepAlive ? this.keepAlive.playing : null,
      indoors: this.indoors,
      wild: this.marsh ? Math.max(0, this.wild) : 0,
    };
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.keepAlive?.dispose();
    this.robotGuns.clear();
    window.clearInterval(this.debugTimer);
    this.button.remove();
    this.radioButton.remove();
    this.buttonStyle.remove();
    this.debugBox?.remove();
    for (const e of this.unlockEvents) window.removeEventListener(e, this.onGesture, { capture: true });
    window.removeEventListener('keydown', this.onKey);
    document.removeEventListener('visibilitychange', this.onVisibility);
    this.engines?.dispose();
    this.fires?.dispose();
    this.rotors?.dispose();
    this.droneSounds?.dispose();
    this.planeSounds?.dispose();
    this.wind?.dispose();
    this.scooterWhine?.dispose();
    this.jetWings?.dispose();
    this.jetpackSounds?.dispose();
    this.jets?.dispose();
    this.lockTone?.dispose();
    this.rockets?.dispose();
    this.flames?.dispose();
    this.gunBursts?.dispose();
    this.burning?.dispose();
    this.screams?.dispose();
    this.sirens?.dispose();
    this.horns?.dispose();
    this.radio?.dispose();
    this.club?.dispose();
    try { this.ambience?.src.stop(); } catch { /* not started */ }
    this.ambience?.src.disconnect();
    this.ambience?.gain.disconnect();
    this.ambience = null;
    try { this.marsh?.src.stop(); } catch { /* not started */ }
    this.marsh?.src.disconnect();
    this.marsh?.gain.disconnect();
    this.marsh = null;
    this.bank?.dispose();
    this.master?.disconnect();
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.steps.reset();
    this.handling.reset();
    this.health.clear();
    delete (window as unknown as { __audio?: unknown }).__audio;
  }
}

export type VolleySoundKind = 'bump' | 'set' | 'serve' | 'spike' | 'block' | 'land' | 'whistle' | 'final' | 'clap' | 'cheer';

/** Each volleyball sound's recording, how it carries, and its level. */
const VOLLEY_RECORDINGS: Record<VolleySoundKind, { name: string; profile: Profile; level: number }> = {
  bump: { name: 'volley-bump', profile: PROFILES.melee, level: 0.8 },
  set: { name: 'volley-set', profile: PROFILES.melee, level: 0.7 },
  serve: { name: 'volley-serve', profile: PROFILES.melee, level: 0.9 },
  spike: { name: 'volley-spike', profile: PROFILES.impact, level: 1 },
  block: { name: 'volley-block', profile: PROFILES.impact, level: 0.9 },
  land: { name: 'volley-sand', profile: PROFILES.step, level: 1.3 },
  whistle: { name: 'volley-whistle', profile: PROFILES.bird, level: 0.8 },
  final: { name: 'volley-final', profile: PROFILES.bird, level: 0.8 },
  clap: { name: 'volley-clap', profile: PROFILES.fire, level: 0.9 },
  cheer: { name: 'volley-cheer', profile: PROFILES.fire, level: 1 },
};

/**
 * A flare salvo, rendered once: FLARES_PER_SALVO cartridge pops FLARE_RIPPLE_TICKS apart (a sharp crack over a low
 * thump, a little different each) and a fizzing hiss that swells as they light and dies away over a second and a half.
 */
export function flareSalvoBuffer(ctx: BaseAudioContext): AudioBuffer {
  const rate = ctx.sampleRate;
  const gap = FLARE_RIPPLE_TICKS * TICK_DT;
  const span = 1.9;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * span), rate);
  const out = buffer.getChannelData(0);
  let seed = 90211;
  let low = 0;
  let hiss = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    low += (noise - low) * 0.08;
    hiss += (noise - hiss) * 0.55;
    let pops = 0;
    for (let k = 0; k < FLARES_PER_SALVO; k++) {
      const u = t - k * gap;
      if (u < 0 || u > 0.25) continue;
      const tone = 95 + 18 * k;
      pops += Math.exp(-u * 60) * (0.75 * (noise - low) + 0.2) + 0.85 * Math.exp(-u * 18) * Math.sin(2 * Math.PI * tone * u * (1 - u * 1.5));
    }
    // The burn: bright hiss (noise minus its slow part), up as the flares light and fading as they fall away.
    const burn = Math.min(1, t / 0.25) * Math.exp(-Math.max(0, t - 0.3) * 1.9) * 0.22 * (noise - hiss * 0.6);
    out[i] = Math.max(-1, Math.min(1, 0.7 * pops + burn)) * Math.min(1, t * 2000, (span - t) * 40);
  }
  return buffer;
}

/**
 * The clack of a board's four wheels (or a bike's two tyres) meeting concrete: a strike and a second one a few
 * milliseconds later (back axle, then front), rendered once. Ported from the old game's skate-touchdown.js.
 */
function wheelLandingBuffer(ctx: BaseAudioContext, bike: boolean): AudioBuffer {
  const rate = ctx.sampleRate;
  const span = bike ? 0.19 : 0.16;
  const buffer = ctx.createBuffer(1, Math.ceil(rate * span), rate);
  const out = buffer.getChannelData(0);
  let seed = 6571;
  let low = 0;
  for (let i = 0; i < out.length; i++) {
    const t = i / rate;
    const u = t - 0.039;
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    const noise = seed / 2147483648 - 1;
    low += (noise - low) * 0.16;
    const pair = Math.exp(-t * (bike ? 28 : 46)) + (u > 0 ? 0.64 * Math.exp(-u * (bike ? 35 : 62)) : 0);
    const strike = bike ? 0.61 * Math.sin(t * (780 - 1250 * t)) + 0.24 * low : 0.38 * Math.sin(t * 2280) + 0.3 * Math.sin(t * 4370) + 0.27 * (noise - low);
    out[i] = Math.min(1, t * 1000, (span - t) * 100) * pair * strike;
  }
  return buffer;
}
