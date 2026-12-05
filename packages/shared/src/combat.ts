import { PLAYER_RADIUS } from './physics';
import { TICK_HZ } from './constants';

/**
 * Guns fire hitscan rounds; melee weapons swing at whoever is in front of you. A launcher fires a rocket the server
 * flies tick by tick (rockets.ts) that bursts as a blast. Thrown weapons (grenades, Molotovs) are held ready on Fire and
 * thrown on its release (throwables.ts).
 */
/** `charge`: C4 or a landmine (charges.ts), thrown or laid rather than fired. */
export type WeaponKind = 'gun' | 'melee' | 'launcher' | 'flame' | 'charge' | 'throw' | 'drone';

/** Weapons a player carries. Damage is per hit; headshots multiply it. Times are in ticks. */
export interface WeaponDef {
  name: string;
  kind: WeaponKind;
  damage: number;
  headshot: number;
  /** Ticks between shots (or swings) while the trigger is held. */
  interval: number;
  /** Rounds per magazine; 0 for melee. */
  magazine: number;
  reloadTicks: number;
  /** Gun range, or melee reach measured from the attacker's centre to the target's body surface. */
  range: number;
  /** Melee only: ticks from the start of a swing to the moment it lands. */
  windup?: number;
  /** Melee only: half-angle (radians) either side of the aim the swing sweeps through. */
  arc?: number;
  /** Melee only: damage to a car the swing lands on. */
  vehicleDamage?: number;
  /** Guns you can aim down (right-click, or the touch AIM button): how the view changes. Melee weapons have none. */
  /** Shotguns: pellets per shot, each a round of `damage`, spread in a cone of `spread` radians (half-angle). */
  pellets?: number;
  spread?: number;
  /** Shotguns: pellets lose damage past this distance, down to a quarter at `range`. */
  falloff?: number;
  ads?: AdsDef;
  /** Flamethrower only: half-angle (radians) of the cone of fire either side of the aim. */
  cone?: number;
  /** Flamethrower only: damage to a car in the fire, per pulse. */
  vehicleBurn?: number;
  /**
   * Launchers with a seeker (the Stinger): aiming down it (right-click) on an aircraft or a tank locks it after a
   * short hold, and a missile fired with a lock homes (homing.ts). Fired with no lock it flies straight.
   */
  seeker?: boolean;
  /** The mortar: its shell lobs onto a spot picked by the aim's pitch (mortar.ts) instead of flying along the aim. */
  mortar?: boolean;
  /** Thrown weapons: what leaves the hand (throwables.ts ThrownKind). The magazine is the one in hand; the next comes out over the reload. */
  throws?: number;
}

/**
 * Aiming down a gun's sights. `sights`: first person, the eye behind the gun's own iron sights or optic (the client
 * lines the model's sight up with the screen centre). `scope`: first person through a magnified scope, drawn as the
 * full-screen scope picture. `shoulder`: no sights to look through (a flamethrower), so the third-person camera just
 * comes in tighter over the shoulder. `mortar`: the mortar is laid, and the camera rises behind it to look out over the
 * spot its shell will land on (mortar.ts). `fov` is the camera's field of view (degrees) while aiming; the usual view is 60.
 */
export interface AdsDef {
  fov: number;
  view: 'sights' | 'scope' | 'shoulder' | 'mortar';
  /**
   * Scopes with a magnification ring: the field of view (degrees) at each step, `fov` first. The mouse wheel (or the
   * touch ZOOM button) steps through them while looking through the scope. Client only: the server's ray is the aim.
   */
  zooms?: readonly number[];
}

/** Index into WEAPONS for each weapon, so code never relies on the list's order by number. */
export const Weapon = {
  Carbine: 0,
  Sidearm: 1,
  Rifle: 2,
  Bat: 3,
  Sword: 4,
  Fists: 5,
  Shotgun: 6,
  Launcher: 7,
  Flamethrower: 8,
  Stinger: 9,
  Mortar: 10,
  C4: 11,
  Mine: 12,
  Grenade: 13,
  Molotov: 14,
  CameraDrone: 15,
  BombDrone: 16,
  RobotDog: 17,
  Smg: 18,
  Lmg: 19,
} as const;

/**
 * Ticks from a street fighter starting a punch to it landing (0.27 s): the contact frame of the Quaternius cross the
 * client plays. Stepping out of reach in that time makes it miss.
 */
export const PUNCH_WINDUP = 8;

export const WEAPONS: readonly WeaponDef[] = [
  // Field carbine: 10 rounds a second, 5 body hits or 2 headshots to kill.
  { name: 'carbine', kind: 'gun', damage: 22, headshot: 2.5, interval: 3, magazine: 30, reloadTicks: Math.round(2.2 * TICK_HZ), range: 250, ads: { fov: 42, view: 'sights' } },
  // Police sidearm: slower and shorter, a little harder hitting.
  { name: 'sidearm', kind: 'gun', damage: 28, headshot: 2.2, interval: 7, magazine: 12, reloadTicks: Math.round(1.5 * TICK_HZ), range: 120, ads: { fov: 50, view: 'sights' } },
  // Bolt-action sniper rifle (an Accuracy International Arctic Warfare in .308 under a 5-25x scope): 2 body hits or
  // any headshot (225) to kill, through the zoom steps of its scope out to 900 m, a five-round box and a bolt to work
  // between shots (1.5 s, SNIPER_BOLT in the client). Its id stays Rifle: it's the scoped rifle the street armory
  // leaves on the map, and the 3 key.
  { name: 'sniper', kind: 'gun', damage: 90, headshot: 2.5, interval: 45, magazine: 5, reloadTicks: Math.round(3.4 * TICK_HZ), range: 900, ads: { fov: 14, view: 'scope', zooms: [14, 7, 3.6] } },
  // Baseball bat: 3 hits to drop someone, a slow wind-up you can see coming.
  { name: 'bat', kind: 'melee', damage: 34, headshot: 1, interval: 22, magazine: 0, reloadTicks: 0, range: 1.5, windup: 8, arc: 0.95, vehicleDamage: 10 },
  // Arcade sword: quicker and longer than the bat, 2 hits.
  { name: 'sword', kind: 'melee', damage: 52, headshot: 1, interval: 18, magazine: 0, reloadTicks: 0, range: 1.75, windup: 6, arc: 1.05, vehicleDamage: 14 },
  // Bare fists, always to hand: a jab or a cross every half second, 10 to put someone down. Lands on the same
  // wind-up as a street fighter's punch, so the client's jab and cross clips meet it on time.
  { name: 'fists', kind: 'melee', damage: 10, headshot: 1, interval: 14, magazine: 0, reloadTicks: 0, range: 1.0, windup: PUNCH_WINDUP, arc: 0.8, vehicleDamage: 1 },
  // 12-gauge pump shotgun (a Remington 870): nine 00-buckshot pellets in a 3.4-degree cone, a pump a second, five in
  // the tube. Point blank all nine put anyone down; past 12 m they spread and weaken (a quarter at 45 m).
  { name: 'shotgun', kind: 'gun', damage: 16, headshot: 1.5, interval: 27, magazine: 5, reloadTicks: Math.round(2.8 * TICK_HZ), range: 45, pellets: 9, spread: 0.06, falloff: 12, ads: { fov: 48, view: 'sights' } },
  // Shoulder-fired rocket launcher (an RPG-7): one rocket, then a long reload. The rocket does its damage as an
  // explosion (BLAST_*); `range` is how far it flies before it bursts in the air.
  { name: 'rpg', kind: 'launcher', damage: 0, headshot: 1, interval: 20, magazine: 1, reloadTicks: Math.round(2.6 * TICK_HZ), range: 300, ads: { fov: 46, view: 'shoulder' } },
  // Flamethrower: a pulse of fire every other tick (15 a second) out to 9 m in a narrow cone. A pulse scorches whoever
  // it touches for a little `damage` and sets them alight: it's the fire on them (burnDamage) that kills, slowly enough
  // that they run about screaming first. Cars in it take `vehicleBurn` until they catch fire.
  // The magazine is its fuel: 8 seconds of fire, then a refill.
  { name: 'flamethrower', kind: 'flame', damage: 1, headshot: 1, interval: 2, magazine: 120, reloadTicks: Math.round(2.4 * TICK_HZ), range: 9, cone: 0.2, vehicleBurn: 5, ads: { fov: 52, view: 'shoulder' } },
  // Shoulder-fired lock-on launcher (an FIM-92 Stinger): aim down it at an aircraft or a tank and hold until the
  // seeker's tone goes steady, then fire a homing missile (homing.ts SHOULDER_*). One missile, then a long reload.
  // Found on the military base, not carried from the start (pickups.ts BASE_PICKUP_SPOTS).
  { name: 'stinger', kind: 'launcher', damage: 0, headshot: 1, interval: 20, magazine: 1, reloadTicks: Math.round(3.5 * TICK_HZ), range: 1600, ads: { fov: 34, view: 'shoulder' }, seeker: true },
  // Portable 60 mm mortar: set down in front of you, it lobs a shell up a high arc onto a spot 25 to 320 m away that the
  // aim's pitch picks (mortar.ts). A round dropped down the tube every couple of seconds; the shell bursts as a blast
  // (MORTAR_POWER). Found on the military base (pickups.ts BASE_PICKUP_SPOTS).
  { name: 'mortar', kind: 'launcher', damage: 0, headshot: 1, interval: 20, magazine: 1, reloadTicks: Math.round(2.2 * TICK_HZ), range: 320, ads: { fov: 50, view: 'mortar' }, mortar: true },
  // C4 (charges.ts): the trigger lobs a brick that sticks to whatever it meets; the detonator (G) sets off every one
  // you have out. The magazine is how many you can have out at once (MAX_C4): one comes back with each that goes off.
  { name: 'c4', kind: 'charge', damage: 0, headshot: 1, interval: 18, magazine: 5, reloadTicks: 0, range: 0 },
  // Landmine (charges.ts): the trigger lays one at your feet; it arms after a moment and goes off under the next foot
  // or wheel. Up to MAX_MINES out at once; laying another past that takes up your oldest.
  { name: 'mine', kind: 'charge', damage: 0, headshot: 1, interval: 24, magazine: 5, reloadTicks: 0, range: 0 },
  // Frag grenade (an M67): hold Fire to pull the pin and cook it (4 s fuse, throwables.ts GRENADE_FUSE_TICKS), let go to
  // throw. It bounces and rolls, then goes off as a blast (BLAST_* times GRENADE_POWER). The next one is in hand a second later.
  { name: 'grenade', kind: 'throw', damage: 0, headshot: 1, interval: 15, magazine: 1, reloadTicks: Math.round(1 * TICK_HZ), range: 0, throws: 0 },
  // Molotov cocktail: hold Fire to light the rag, let go to throw. It breaks on whatever it hits and splashes burning
  // fuel that spreads across the ground (throwables.ts FirePool), setting people and cars alight.
  { name: 'molotov', kind: 'throw', damage: 0, headshot: 1, interval: 15, magazine: 1, reloadTicks: Math.round(1.2 * TICK_HZ), range: 0, throws: 1 },
  // Camera drone (drones.ts): J launches it from the remote and the view becomes its camera; J or Escape comes back.
  { name: 'camera drone', kind: 'drone', damage: 0, headshot: 1, interval: 15, magazine: 1, reloadTicks: 0, range: 0 },
  // Bomb drone (drones.ts): K launches it; Fire sets its charge off, and so does flying it into something.
  { name: 'bomb drone', kind: 'drone', damage: 0, headshot: 1, interval: 15, magazine: 1, reloadTicks: 0, range: 0 },
  // Robot dog (robot.ts): L walks it out from the remote; Fire works its machine gun, L or Escape comes back.
  { name: 'robot dog', kind: 'drone', damage: 0, headshot: 1, interval: 15, magazine: 1, reloadTicks: 0, range: 0 },
  // Submachine gun (an HK MP5): the cheap step up from the sidearm in Zombie Survival. 15 rounds a second of light
  // 9 mm, so it shreds the early waves up close and falls off at range. Bought, never carried from the start.
  { name: 'smg', kind: 'gun', damage: 15, headshot: 2.2, interval: 2, magazine: 30, reloadTicks: Math.round(1.9 * TICK_HZ), range: 110, ads: { fov: 48, view: 'sights' } },
  // Light machine gun (an FN M249): a 100-round box at 10 rounds a second, hits like the carbine, and a long reload
  // to change the belt. The late-wave gun in Zombie Survival (crate only).
  { name: 'lmg', kind: 'gun', damage: 24, headshot: 2.2, interval: 3, magazine: 100, reloadTicks: Math.round(4.2 * TICK_HZ), range: 220, ads: { fov: 44, view: 'sights' } },
];

/** Each remote's weapon slot, by drone kind (drones.ts DroneKind: camera, bomb, robot). */
export const DRONE_REMOTES: readonly number[] = [Weapon.CameraDrone, Weapon.BombDrone, Weapon.RobotDog];

/** Bit per weapon in a player's inventory. */
export const weaponBit = (weapon: number): number => 1 << weapon;
/**
 * What everyone starts (and respawns) with: the carbine, the sidearm, the sniper rifle, the shotgun, the rocket
 * launcher, the flamethrower, C4, landmines, grenades and Molotovs (kept for testing), and fists, which are never dropped. The rest are
 * picked up.
 */
export const STARTING_WEAPONS = weaponBit(Weapon.Carbine) | weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Rifle) | weaponBit(Weapon.Shotgun) | weaponBit(Weapon.Launcher) | weaponBit(Weapon.Flamethrower) | weaponBit(Weapon.Fists) | weaponBit(Weapon.C4) | weaponBit(Weapon.Mine) | weaponBit(Weapon.Grenade) | weaponBit(Weapon.Molotov) | weaponBit(Weapon.CameraDrone) | weaponBit(Weapon.BombDrone) | weaponBit(Weapon.RobotDog);

/**
 * Where guns come from. `testing` (the default, and what the live game runs) starts everyone with the carbine and the
 * sidearm. `street` is the planned launch rule: everyone starts with a bat (and fists), and guns are found: lying on
 * the map (STREET_GUN_SPOTS) or dropped by police officers who go down. Switched by the server's ARMORY env.
 */
export type Armory = 'testing' | 'street' | 'zombies';
/** The armories a server can be started with (ARMORY env). `zombies` is set per room by its mode, never by env. */
export const ARMORIES: readonly Armory[] = ['testing', 'street'];

/** What each armory starts and respawns people with, and the weapon in their hands. Fists are always carried. */
export const LOADOUTS: Record<Armory, { owned: number; weapon: number }> = {
  testing: { owned: STARTING_WEAPONS, weapon: Weapon.Carbine },
  street: { owned: weaponBit(Weapon.Bat) | weaponBit(Weapon.Fists), weapon: Weapon.Bat },
  // Zombie Survival rooms, whatever the server's ARMORY: the sidearm (with finite spare magazines) and a bat, and
  // better guns are bought with points (zombies/shop.ts).
  zombies: { owned: weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Bat) | weaponBit(Weapon.Fists), weapon: Weapon.Sidearm },
};

/** The weapon a police officer drops when they go down, under the street armory. */
export const OFFICER_DROP = Weapon.Sidearm;

/**
 * The next weapon in `owned` after `current`, wrapping round; `current` if it's the only one. Throwables are left out of
 * the cycle: they have a key of their own (F), so cycling the guns doesn't stop on a grenade. Drones too (J and K).
 */
export function nextWeapon(owned: number, current: number): number {
  for (let i = 1; i <= WEAPONS.length; i++) {
    const w = (current + i) % WEAPONS.length;
    if (owned & weaponBit(w) && WEAPONS[w]!.kind !== 'throw' && WEAPONS[w]!.kind !== 'drone') return w;
  }
  return current;
}

export const MAX_HEALTH = 100;

/**
 * What a collapsing building does to anyone and anything it lands on (owner's rule): it kills a person, wrecks a car
 * at full health (VEHICLE_HEALTH), and the tank's armour takes most of it (armorFactor 'crush').
 */
export const CRUSH_DAMAGE = 250;
/** Only pieces that fall from above crush: a wall panel standing on the street isn't a weight overhead (m, its base). */
export const CRUSH_MIN_BASE = 0.5;
/** How far outside a falling piece's footprint someone is still caught (m); a vehicle adds its half width. */
export const CRUSH_MARGIN = 0.3;
/** Health comes back after this long without being hit, at REGEN_PER_SECOND. */
export const REGEN_DELAY_TICKS = 5 * TICK_HZ;
export const REGEN_PER_SECOND = 12;
export const RESPAWN_TICKS = 4 * TICK_HZ;
/**
 * The server rewinds other players at most this far to match what a shooter saw (lag compensation): one second,
 * like Source's sv_maxunlag. A shot's view tick is the shooter's round trip, the client's interpolation delay and
 * however long the input waited in the server's queue; a slow client that sends inputs in bursts measured 15 to
 * 22 ticks on CI, and at 12 a fleeing pedestrian aimed at dead on was traced half a metre to a metre ahead.
 */
export const MAX_REWIND_TICKS = 30;
/** Ticks a person hit by a car or blast (and surviving) stays on the ground before getting up. */
export const KNOCKDOWN_TICKS = Math.round(2.6 * TICK_HZ);
/** Deceleration (m/s^2) of a knocked-down body sliding along the ground. */
export const KNOCKBACK_DECEL = 7;
/** Share of a car's velocity a run-over survivor is thrown with. */
export const KNOCKBACK_CAR_FRACTION = 0.7;
/** Knockback speed (m/s) right at a blast's centre; it falls off linearly to the edge of BLAST_RADIUS. */
export const KNOCKBACK_BLAST_SPEED = 7;

/** A survivor within BLAST_RADIUS times this of a blast is knocked down. */
export const KNOCKDOWN_BLAST_FRACTION = 0.6;

/** Explosions: damage falls off linearly to zero at BLAST_RADIUS from the centre. */
export const BLAST_RADIUS = 9;
/** Damage to a person at the centre. Lethal within about 3.5 m. */
export const BLAST_PLAYER_DAMAGE = 165;
/** Damage to a vehicle at the centre, enough to set a neighbouring car alight. */
export const BLAST_VEHICLE_DAMAGE = 330;
/** Wall chunks within this distance of the centre are blown out. */
export const BLAST_CHUNK_RADIUS = 3.2;
/** A burning car caught in another car's blast goes up this many ticks later, so a row of cars ripples (a rocket, grenade or falling aircraft sets it off at once). */
export const CHAIN_DELAY_TICKS = 8;

/**
 * Blasts throw cars (server combat.ts shove): this much speed (m/s) away from the centre and this much up, at the
 * centre, falling off to the edge of BLAST_RADIUS. A rocket beside a car rolls it over away from the blast and a few
 * metres on; at the edge it only rocks.
 */
export const BLAST_CAR_PUSH = 11;
export const BLAST_CAR_LIFT = 10;
/** Share of the blast's lever on the body that turns the car (tumble.ts throwVehicle): a blast spreads over a side, it doesn't strike a point. */
export const BLAST_CAR_TWIST = 0.32;
/** A car's own tank going up throws it this fast (m/s up, and a third of it across), off the tank's corner. */
export const EXPLODE_PUSH = 8;
export const EXPLODE_TWIST = 0.3;
/** A car left lying on its side or roof catches fire after this long (4 s). */
export const FLIPPED_FIRE_TICKS = 120;
/** Standing props (sunbeds, bins, lamps) within this share of BLAST_RADIUS are thrown over by a blast. */
export const BLAST_PROP_FRACTION = 0.8;
/** People within this share of BLAST_RADIUS of a blast catch fire. */
export const BLAST_IGNITE_FRACTION = 0.5;

/**
 * A player set alight burns this long (unless they get into the water), taking burnDamage every PERSON_BURN_PERIOD
 * ticks. Everyone else (pedestrians, officers, the infected) can't put themselves out: they burn until they drop, or
 * until NPC_BURN_TICKS at the outside, or the water.
 */
export const PERSON_BURN_TICKS = Math.round(4 * TICK_HZ);
export const NPC_BURN_TICKS = Math.round(14 * TICK_HZ);
export const PERSON_BURN_PERIOD = 10;
/**
 * The fire alone kills someone at full health in about this long (s), whatever their health: long enough to run about
 * screaming. A player's own burn (PERSON_BURN_TICKS) is shorter, so a player who was well comes through it hurt.
 */
export const BURN_DEATH_SECONDS = 7;
/** What one PERSON_BURN_PERIOD of fire takes off someone whose full health is `maxHealth`. */
export function burnDamage(maxHealth: number): number {
  return Math.max(1, Math.round((maxHealth * PERSON_BURN_PERIOD) / (BURN_DEATH_SECONDS * TICK_HZ)));
}
/** Someone burning sets anyone they come this close to (m, centre to centre, feet within a metre) alight. */
export const BURN_SPREAD_RANGE = 0.9;
/** How often (ticks) the fire looks for people to spread to. */
export const BURN_SPREAD_EVERY = 3;
/** A body that burnt to death lies charred this long (ticks) before it's cleared, instead of the usual 20 s. */
export const CHARRED_BODY_TICKS = 60 * TICK_HZ;
/** Someone on fire runs about this fast (m/s), more or less by who they are. */
export const PANIC_SPEED = 4.2;

/**
 * How fast (rad/s) someone running about on fire is turning at `tick`: a wandering zig-zag that is different for
 * everyone (`seed`), a pure function of the tick so it needs nothing kept.
 */
export function panicTurn(seed: number, tick: number): number {
  const t = tick / TICK_HZ;
  const a = (seed * 0.6180339) % 1;
  return 2.4 * Math.sin(t * 1.9 + a * 6.28) + 1.6 * Math.sin(t * 4.3 + a * 17.1) + 0.7 * Math.sin(t * 0.7 + a * 3.3);
}
/** Most people burning at once in a room (a cap on the snapshot's list, and on the work). */
export const MAX_BURNING = 64;

/** The camera orbits a point over the right shoulder on foot, so the crosshair isn't hidden behind the head. */
export const AIM_HEIGHT = 1.5;
export const SHOULDER_OFFSET = 0.55;
export const CAMERA_DISTANCE = 5;

/** Body capsule (feet to neck) and head sphere, relative to the feet. Slightly generous, so you hit what you see. */
export const BODY_RADIUS = PLAYER_RADIUS + 0.05;
export const BODY_BOTTOM = BODY_RADIUS;
/** Top of the body segment: with the radius the body reaches the neck (about 1.45 m), below the head. */
export const BODY_TOP = 1.1;
export const HEAD_Y = 1.62;
export const HEAD_RADIUS = 0.14;

/**
 * Where the eye sits while aiming down the sights, from the feet in the body's frame (it faces the aim): a little right
 * of centre with the cheek on the stock, ahead of the neck, and this far above the stance's aim height. Shots leave
 * from here along the view, so the round goes where the sights point.
 */
export const SIGHT_EYE_RIGHT = 0.07;
export const SIGHT_EYE_FORWARD = 0.1;
export const SIGHT_EYE_LIFT = 0.08;

/** Aiming down this weapon puts the eye behind its sights (not just a closer over-the-shoulder camera). */
export const sightsAtEye = (weapon: number): boolean => {
  const view = WEAPONS[weapon]?.ads?.view;
  return view === 'sights' || view === 'scope';
};

export interface Ray {
  ox: number;
  oy: number;
  oz: number;
  dx: number;
  dy: number;
  dz: number;
}

/**
 * The ray through the crosshair: it starts at the point the camera looks at (over the shoulder)
 * and runs along the camera's forward vector, so shots land where the crosshair is.
 */
export function aimRay(x: number, y: number, z: number, yaw: number, pitch: number, height = AIM_HEIGHT, sights = false, shoulder = SHOULDER_OFFSET): Ray {
  const cp = Math.cos(pitch);
  // Down the sights the ray leaves from the eye (SIGHT_EYE_*) instead of the over-the-shoulder point.
  const right = sights ? SIGHT_EYE_RIGHT : shoulder;
  const forward = sights ? SIGHT_EYE_FORWARD : 0;
  return {
    ox: x + Math.cos(yaw) * right - Math.sin(yaw) * forward,
    oy: y + height + (sights ? SIGHT_EYE_LIFT : 0),
    oz: z - Math.sin(yaw) * right - Math.cos(yaw) * forward,
    dx: -Math.sin(yaw) * cp,
    dy: Math.sin(pitch),
    dz: -Math.cos(yaw) * cp,
  };
}

/**
 * A shotgun's pellets: `n` unit rays about `ray`, one down the middle and the rest spread over a disc of half-angle
 * `spread` (a sunflower pattern, turned by `seed` so no two shots land the same). Deterministic for a seed.
 */
export function pelletRays(ray: Ray, n: number, spread: number, seed: number): Ray[] {
  // Two axes across the ray.
  let ux = -ray.dz;
  const uy = 0;
  let uz = ray.dx;
  let l = Math.hypot(ux, uz);
  if (l < 1e-6) {
    ux = 1;
    uz = 0;
    l = 1;
  }
  ux /= l;
  uz /= l;
  const vx = ray.dy * uz - ray.dz * uy;
  const vy = ray.dz * ux - ray.dx * uz;
  const vz = ray.dx * uy - ray.dy * ux;
  const turn = ((seed * 2654435761) >>> 0) / 4294967296 * Math.PI * 2;
  const out: Ray[] = [];
  for (let i = 0; i < n; i++) {
    const r = i === 0 ? 0 : Math.tan(spread) * Math.sqrt(i / (n - 1));
    const a = turn + i * 2.399963;
    const ox = Math.cos(a) * r;
    const oy = Math.sin(a) * r;
    const dx = ray.dx + ux * ox + vx * oy;
    const dy = ray.dy + uy * ox + vy * oy;
    const dz = ray.dz + uz * ox + vz * oy;
    const k = 1 / Math.hypot(dx, dy, dz);
    out.push({ ox: ray.ox, oy: ray.oy, oz: ray.oz, dx: dx * k, dy: dy * k, dz: dz * k });
  }
  return out;
}

/** A round's damage at `distance`: full to the weapon's falloff, then down to a quarter at its range. */
export function roundDamage(weapon: WeaponDef, distance: number): number {
  if (weapon.falloff === undefined || distance <= weapon.falloff) return weapon.damage;
  const t = Math.min(1, (distance - weapon.falloff) / Math.max(1e-6, weapon.range - weapon.falloff));
  return weapon.damage * (1 - 0.75 * t);
}

/** Distance along a unit ray to a sphere, or null. */
export function raySphere(r: Ray, cx: number, cy: number, cz: number, radius: number): number | null {
  const lx = r.ox - cx;
  const ly = r.oy - cy;
  const lz = r.oz - cz;
  const b = lx * r.dx + ly * r.dy + lz * r.dz;
  const c = lx * lx + ly * ly + lz * lz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return null;
  const t = -b - Math.sqrt(disc);
  if (t >= 0) return t;
  return c <= 0 ? 0 : null;
}

/** Distance along a unit ray to an upright capsule (segment y0..y1 at x, z), or null. */
export function rayCapsule(r: Ray, x: number, y0: number, y1: number, z: number, radius: number): number | null {
  // Infinite cylinder first, then clamp to the segment and test the end caps.
  const ox = r.ox - x;
  const oz = r.oz - z;
  const a = r.dx * r.dx + r.dz * r.dz;
  let best: number | null = null;
  if (a > 1e-9) {
    const b = ox * r.dx + oz * r.dz;
    const c = ox * ox + oz * oz - radius * radius;
    const disc = b * b - a * c;
    if (disc >= 0) {
      const t = (-b - Math.sqrt(disc)) / a;
      const y = r.oy + r.dy * t;
      if (t >= 0 && y >= y0 && y <= y1) best = t;
      else if (c <= 0 && r.oy >= y0 && r.oy <= y1) best = 0;
    }
  }
  for (const cy of [y0, y1]) {
    const t = raySphere(r, x, cy, z, radius);
    if (t !== null && (best === null || t < best)) best = t;
  }
  return best;
}

export interface Target {
  id: number;
  x: number;
  y: number;
  z: number;
  /** Crouching or prone (stance.ts Stance): a lower, or a lying, body. Missing means standing. */
  stance?: number | undefined;
  /** Facing, for a prone body (it lies along it). */
  yaw?: number | undefined;
}

/** A crouched body: the head and the top of the body segment, above the feet. */
export const CROUCH_HEAD_Y = 0.96;
export const CROUCH_BODY_TOP = 0.45;
/**
 * A prone body lies along its facing at about hip height off the ground: from the feet (PRONE_BACK behind the
 * position) to the shoulders (PRONE_FRONT ahead), with the head just beyond. Tested as a row of spheres.
 */
export const PRONE_Y = 0.2;
export const PRONE_RADIUS = 0.22;
export const PRONE_BACK = 0.85;
export const PRONE_FRONT = 0.5;
export const PRONE_HEAD = 0.62;
export const PRONE_HEAD_Y = 0.28;
const PRONE_SPHERES = 8;

/** Where a ray meets one target's head and body (distances along it, or null). */
function targetHits(r: Ray, p: Target): { head: number | null; body: number | null } {
  if (p.stance === 1) {
    return { head: raySphere(r, p.x, p.y + CROUCH_HEAD_Y, p.z, HEAD_RADIUS), body: rayCapsule(r, p.x, p.y + BODY_BOTTOM, p.y + CROUCH_BODY_TOP, p.z, BODY_RADIUS) };
  }
  if (p.stance === 2) {
    // Forward is (-sin, -cos) of the facing.
    const fx = -Math.sin(p.yaw ?? 0);
    const fz = -Math.cos(p.yaw ?? 0);
    let body: number | null = null;
    for (let i = 0; i < PRONE_SPHERES; i++) {
      const along = -PRONE_BACK + ((PRONE_BACK + PRONE_FRONT) * i) / (PRONE_SPHERES - 1);
      const t = raySphere(r, p.x + fx * along, p.y + PRONE_Y, p.z + fz * along, PRONE_RADIUS);
      if (t !== null && (body === null || t < body)) body = t;
    }
    return { head: raySphere(r, p.x + fx * PRONE_HEAD, p.y + PRONE_HEAD_Y, p.z + fz * PRONE_HEAD, HEAD_RADIUS), body };
  }
  return { head: raySphere(r, p.x, p.y + HEAD_Y, p.z, HEAD_RADIUS), body: rayCapsule(r, p.x, p.y + BODY_BOTTOM, p.y + BODY_TOP, p.z, BODY_RADIUS) };
}

export interface TargetHit {
  id: number;
  t: number;
  head: boolean;
}

/** The nearest player the ray hits within `max`, head before body when both are hit at once. */
export function traceTargets(r: Ray, targets: Iterable<Target>, max: number): TargetHit | null {
  let best: TargetHit | null = null;
  for (const p of targets) {
    const { head, body } = targetHits(r, p);
    const t = head !== null && (body === null || head <= body + 0.05) ? head : body;
    if (t === null || t > max) continue;
    if (!best || t < best.t) best = { id: p.id, t, head: t === head };
  }
  return best;
}

/** Height above the feet a melee swing travels at (the chest), for wall and car checks. */
export const MELEE_HEIGHT = 1.15;
/** Targets more than this far above or below the attacker's feet are out of a swing's way. */
export const MELEE_HEIGHT_RANGE = 1.0;

export interface MeleeHit {
  id: number;
  /** Centre-to-centre distance on the ground. */
  distance: number;
}

/**
 * The target a melee swing lands on: the nearest one whose body is within the weapon's reach and
 * inside its arc either side of `yaw`, at roughly the attacker's height. The arc widens by the
 * body's own angular size, so a swing that clips someone's shoulder still connects.
 */
export function meleeTarget(x: number, y: number, z: number, yaw: number, weapon: WeaponDef, targets: Iterable<Target>): MeleeHit | null {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const arc = weapon.arc ?? 0;
  let best: MeleeHit | null = null;
  for (const t of targets) {
    if (Math.abs(t.y - y) > MELEE_HEIGHT_RANGE) continue;
    const dx = t.x - x;
    const dz = t.z - z;
    const distance = Math.hypot(dx, dz);
    if (distance - BODY_RADIUS > weapon.range) continue;
    // Bodies pressed together count whatever the angle.
    if (distance > BODY_RADIUS) {
      const angle = Math.acos(Math.max(-1, Math.min(1, (dx * fx + dz * fz) / distance)));
      if (angle > arc + Math.atan(BODY_RADIUS / distance)) continue;
    }
    if (!best || distance < best.distance) best = { id: t.id, distance };
  }
  return best;
}

/**
 * Where on the body a round landed, for gore: the head, the torso, or one segment of a limb (upper or lower). The
 * server works it out from the hit point and sends it with the shot, so every client tears off the same limb.
 */
export const HitZone = {
  Torso: 0,
  Head: 1,
  LUpperArm: 2,
  LForearm: 3,
  RUpperArm: 4,
  RForearm: 5,
  LThigh: 6,
  LCalf: 7,
  RThigh: 8,
  RCalf: 9,
} as const;
export type HitZone = (typeof HitZone)[keyof typeof HitZone];
export const HIT_ZONES = 10;

/** Arms hang this far either side of the spine (m, measured across the body): a hit further out is an arm. */
export const ARM_OUT = 0.17;
/** Heights above the feet (standing): below the hips is a leg, below the knee its calf; below the elbow, a forearm. */
export const HIP_Y = 0.92;
export const KNEE_Y = 0.5;
export const ELBOW_Y = 1.1;
/** Above the shoulders a hit is no longer an arm (the neck and the top of the chest are torso). */
export const SHOULDER_Y = 1.48;

/**
 * Which part of `t` a round hit at `(x, y, z)` (on its body; `head` when the trace said head). Across the body is
 * measured against its facing when known, else across the round's path (the side seen from the shooter). Crouched
 * bodies are scaled to their lower height; prone ones only tell head from body.
 */
export function hitZone(t: Target, x: number, y: number, z: number, head: boolean, ray?: Pick<Ray, 'dx' | 'dz'>): HitZone {
  if (head) return HitZone.Head;
  if (t.stance === 2) return proneZone(t, x - t.x, z - t.z);
  const scale = t.stance === 1 ? (CROUCH_BODY_TOP + BODY_RADIUS) / (BODY_TOP + BODY_RADIUS) : 1;
  const h = (y - t.y) / scale;
  const dx = x - t.x;
  const dz = z - t.z;
  // The body's right: (cos, -sin) of its facing (forward is (-sin, -cos)).
  let across: number;
  if (t.yaw !== undefined) across = dx * Math.cos(t.yaw) - dz * Math.sin(t.yaw);
  else if (ray) {
    // Without a facing, assume they face the shooter: their right is the shooter's left.
    const len = Math.hypot(ray.dx, ray.dz) || 1;
    across = (dx * ray.dz - dz * ray.dx) / len;
  } else across = 0;
  const right = across > 0;
  if (h < HIP_Y) {
    if (h < KNEE_Y) return right ? HitZone.RCalf : HitZone.LCalf;
    return right ? HitZone.RThigh : HitZone.LThigh;
  }
  if (Math.abs(across) >= ARM_OUT && h < SHOULDER_Y) {
    if (h < ELBOW_Y) return right ? HitZone.RForearm : HitZone.LForearm;
    return right ? HitZone.RUpperArm : HitZone.LUpperArm;
  }
  return HitZone.Torso;
}

/**
 * A body lying along its facing (prone, or a crawling zombie): arms reach out past the shoulders, legs trail behind
 * the hips, the rest is torso.
 */
function proneZone(t: Target, dx: number, dz: number): HitZone {
  const yaw = t.yaw ?? 0;
  const along = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
  const right = dx * Math.cos(yaw) - dz * Math.sin(yaw) > 0;
  if (along < PRONE_HIP) return along < PRONE_KNEE ? (right ? HitZone.RCalf : HitZone.LCalf) : right ? HitZone.RThigh : HitZone.LThigh;
  if (along > PRONE_ELBOW) return right ? HitZone.RForearm : HitZone.LForearm;
  if (along > PRONE_SHOULDER) return right ? HitZone.RUpperArm : HitZone.LUpperArm;
  return HitZone.Torso;
}
/** Along a prone body from its position (forward +): knees, hips, shoulders and elbows. */
export const PRONE_KNEE = -0.5;
export const PRONE_HIP = -0.12;
export const PRONE_SHOULDER = 0.3;
export const PRONE_ELBOW = 0.45;

/** Whether a killing blow to this zone takes the part off (a limb flies, a head bursts). The torso stays whole. */
export const severs = (zone: HitZone): boolean => zone !== HitZone.Torso;

/**
 * Where an NPC's round (an officer's, an ally's) lands on a body: picked from the shooter, the target and the tick
 * so it's the same everywhere. Mostly the torso, often a limb, now and then the head; the damage doesn't change.
 */
export function aimedZone(shooter: number, target: number, tick: number): HitZone {
  const n = ((Math.imul(shooter, 2654435761) ^ Math.imul(target, 40503) ^ Math.imul(tick, 2246822519)) >>> 0) % 100;
  if (n < 12) return HitZone.Head;
  if (n < 50) return HitZone.Torso;
  const limbs = [HitZone.LUpperArm, HitZone.RUpperArm, HitZone.LForearm, HitZone.RForearm, HitZone.LThigh, HitZone.RThigh, HitZone.LCalf, HitZone.RCalf] as const;
  return limbs[n % limbs.length]!;
}

/** A point inside `zone` of a body, in the world: what an aimed shot is fired at (hitZone() reads it back). */
export function zonePoint(t: Target, zone: HitZone): [number, number, number] {
  const yaw = t.yaw ?? 0;
  const rx = Math.cos(yaw);
  const rz = -Math.sin(yaw);
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  const side = zone === HitZone.Head || zone === HitZone.Torso ? 0 : (zone === HitZone.LUpperArm || zone === HitZone.LForearm || zone === HitZone.LThigh || zone === HitZone.LCalf) ? -1 : 1;
  if (t.stance === 2) {
    const along = [0, PRONE_HEAD, 0.38, 0.55, 0.38, 0.55, -0.3, -0.7, -0.3, -0.7][zone]!;
    const out = zone === HitZone.Head ? 0 : 0.12 * side;
    return [t.x + fx * along + rx * out, t.y + (zone === HitZone.Head ? PRONE_HEAD_Y : PRONE_Y), t.z + fz * along + rz * out];
  }
  const scale = t.stance === 1 ? (CROUCH_BODY_TOP + BODY_RADIUS) / (BODY_TOP + BODY_RADIUS) : 1;
  const arm = zone >= HitZone.LUpperArm && zone <= HitZone.RForearm;
  const h = zone === HitZone.Head ? (t.stance === 1 ? CROUCH_HEAD_Y : HEAD_Y) : [1.25, 0, 1.3, 1.0, 1.3, 1.0, 0.71, 0.3, 0.71, 0.3][zone]! * scale;
  const out = arm ? (ARM_OUT + 0.05) * side : side * 0.1;
  return [t.x + rx * out, t.y + h, t.z + rz * out];
}

/**
 * A killing sword cut: which part it takes, picked from the attacker, the victim and the tick so every client
 * agrees. Half of them take the head.
 */
export function swordCut(attacker: number, target: number, tick: number): HitZone {
  const n = (Math.imul(attacker, 73856093) ^ Math.imul(target, 19349663) ^ Math.imul(tick, 83492791)) >>> 0;
  if (n % 2 === 0) return HitZone.Head;
  const limbs = [HitZone.LUpperArm, HitZone.RUpperArm, HitZone.LForearm, HitZone.RForearm, HitZone.LThigh, HitZone.RThigh] as const;
  return limbs[(n >>> 1) % limbs.length]!;
}
