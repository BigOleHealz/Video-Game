import { TICK_HZ } from '../constants';
import { isMarchLook, MARCH_LOOK, MARCHER_LOOKS } from '../world/pilar-march';
import { KNOCKDOWN_TICKS } from '../combat';
import { CAMP_LOOK, isCampLook, LUCERO_LOOK, officerBody, POLICE_LOOK } from '../net/codec';

/**
 * Zombie Survival: co-op waves in a living city. Pure and deterministic (the clock is the server tick), so the server
 * owns one `ZombieWaves` per room and tests drive it with plain numbers.
 *
 * It is played in Zombie Survival rooms, which are Free Roam with an outbreak: pedestrians, traffic and the police go
 * about their business, and the wanted level works as usual, except that fighting the infected is never a crime. The
 * first player in starts a short countdown, then waves of the infected come. They go for anyone near them (players,
 * pedestrians, officers), and a pedestrian or officer they bite falls and rises as one of them; a player they kill
 * rises as one where they fell. Police fight the infected: a few officers on outbreak duty patrol near the players,
 * and any officer on the street shoots one that comes close. A wave ends when the last one is down, there is a
 * breather, and the next is bigger. The game is over when every player who joined is down or gone. Zombies ride the
 * pedestrian snapshot (their `look` is ZOMBIE_LOOK or more), so there is no per-zombie wire format.
 */

/** Zombie ids: clear of players, traffic, patrol boats and helicopters (people share one id space on the wire). */
export const ZOMBIE_ID_BASE = 0xea00;
export const ZOMBIE_ID_END = 0xef00;
/** Officers on outbreak duty in a zombie game: the ids between the infected's and the police's. */
export const ZOMBIE_ALLY_ID_BASE = ZOMBIE_ID_END;
// Stops short of the smuggling buyer (0xef80), Ephue Bank (0xefe0) and Biscayne Mutual (0xeff0) staff ids.
export const ZOMBIE_ALLY_ID_END = 0xef80;
/** A snapshot `look` at or above this is an infected body (officers start at POLICE_LOOK = 128). */
export const ZOMBIE_LOOK = 192;

/**
 * A snapshot `look` of ZOMBIE_LOOK and up is an infected body, and what's above ZOMBIE_LOOK says which body it wears,
 * so every client draws the same person (the one who was bitten, clothes and all): a street body (an index into the
 * client's street cast, like a pedestrian's look) below ZOMBIE_POLICE_BODY, an officer's from it up. Crawling and
 * biting ride in the snapshot's own flags (PedSnapshot.crawl and .bite).
 */
export const ZOMBIE_POLICE_BODY = 32;
export const zombieLook = (body: number): number => ZOMBIE_LOOK + Math.max(0, Math.min(255 - ZOMBIE_LOOK, body));
/** The body of an infected look (see zombieLook). */
export const zombieBody = (look: number): number => look - ZOMBIE_LOOK;
/** The infected body for someone who wore `look` (a pedestrian's street body, or POLICE_LOOK and up for an officer). */
export const bodyFromLook = (look: number): number =>
  look >= POLICE_LOOK ? ZOMBIE_POLICE_BODY + officerBody(look) : look >= LUCERO_LOOK ? look - LUCERO_LOOK : isCampLook(look) ? look - CAMP_LOOK : isMarchLook(look) ? MARCHER_LOOKS[look - MARCH_LOOK]!.body : look;

/** The start marker, on the plaza crossing of Harbor Key's east avenue and middle street. */
export const ZOMBIE_ZONE = { x: 30, z: -216, radius: 4 } as const;

export const ZOMBIE_WALK_SPEED = 1.7;
/** Runners sprint at nearly a player's sprint (SPRINT_SPEED 7.14): you can't jog away from one. */
export const ZOMBIE_RUN_SPEED = 6.2;
export const ZOMBIE_WALKER_HEALTH = 50;
/** Hurt below this share of its health, the legs go: a zombie drops and crawls, slowly, still reaching for you. */
export const ZOMBIE_CRAWL_BELOW = 0.4;
export const ZOMBIE_CRAWL_SPEED = 0.8;
/** A bite is a lunge: it shows for this long before it lands, so you can see it coming and step back. */
export const ZOMBIE_LUNGE_TICKS = Math.round(0.35 * TICK_HZ);
export const ZOMBIE_RUNNER_HEALTH = 30;
/** A zombie bites when this close to a player, once every ZOMBIE_HIT_TICKS. */
export const ZOMBIE_REACH = 1.4;
export const ZOMBIE_DAMAGE = 12;
export const ZOMBIE_HIT_TICKS = Math.round(1.2 * TICK_HZ);
/** Zombies appear this far from every player and no further than ZOMBIE_SPAWN_FAR from one. */
export const ZOMBIE_SPAWN_NEAR = 28;
export const ZOMBIE_SPAWN_FAR = 70;
/** Never more than this many alive at once; the rest of the wave waits its turn. */
export const ZOMBIE_MAX_ALIVE = 24;
export const ZOMBIE_COUNTDOWN_TICKS = 6 * TICK_HZ;
export const ZOMBIE_BREATHER_TICKS = 10 * TICK_HZ;
export const ZOMBIE_OVER_TICKS = 10 * TICK_HZ;
/** One to a few zombies come in per spawn, this often in wave 1, quicker each wave (zombieSpawnEvery). */
export const ZOMBIE_SPAWN_EVERY = Math.round(0.9 * TICK_HZ);
/** The spawn gap of a wave: 0.9 s in wave 1, shorter by 0.12 s a wave, never under 0.25 s. */
export const zombieSpawnEvery = (wave: number): number => Math.max(Math.round(0.25 * TICK_HZ), ZOMBIE_SPAWN_EVERY - Math.round(0.12 * TICK_HZ) * (wave - 1));
/** How many of a wave may be up at once: a handful in wave 1, the full ZOMBIE_MAX_ALIVE by wave 4. */
export const zombieMaxAlive = (wave: number): number => Math.min(ZOMBIE_MAX_ALIVE, 8 + wave * 4);
/** Health grows a quarter of wave 1's each wave (twice as tough by wave 5); headshots grow with it, so a head still drops one as fast. */
export const zombieHealthScale = (wave: number): number => 1 + 0.25 * Math.max(0, wave - 1);
/** A bite's damage: ZOMBIE_DAMAGE in wave 1, three more each wave, up to 30. */
export const zombieBite = (wave: number): number => Math.min(30, ZOMBIE_DAMAGE + 3 * Math.max(0, wave - 1));
/** Walkers shuffle a little faster each wave, up to 2.4 m/s. */
export const zombieWalkSpeed = (wave: number): number => Math.min(2.4, ZOMBIE_WALK_SPEED + 0.12 * Math.max(0, wave - 1));
/** Gunfire draws the infected within this many metres to the shooter (horde sense), for ZOMBIE_LURE_TICKS. */
export const ZOMBIE_HEAR_RANGE = 100;
export const ZOMBIE_LURE_TICKS = 8 * TICK_HZ;
/** The share of kills that drop ammo for the killer's gun in hand (ammo is otherwise scarce in a zombie game). */
export const ZOMBIE_AMMO_DROP = 0.45;
export const ZOMBIE_BOARD_SIZE = 5;
/** Officers on outbreak duty at once, while a game is on: they patrol near the players and hunt the infected. */
export const ZOMBIE_ALLIES = 3;
export const ZOMBIE_ALLY_HEALTH = 100;
/** An officer who falls is replaced this long after, running in from up the street. */
export const ZOMBIE_ALLY_RESPAWN_TICKS = 12 * TICK_HZ;
/** They shoot the nearest of the infected they can see within this range, once per ZOMBIE_ALLY_SHOT_TICKS. */
export const ZOMBIE_ALLY_RANGE = 20;
export const ZOMBIE_ALLY_SHOT_TICKS = Math.round(1.2 * TICK_HZ);
export const ZOMBIE_ALLY_DAMAGE = 15;
/** The share of their shots that land. */
export const ZOMBIE_ALLY_ACCURACY = 0.5;
/**
 * Never more than this many of the infected alive at once, counting the bitten who rose (the waves alone stop at
 * ZOMBIE_MAX_ALIVE). At the cap a bite mauls instead of turning, so the outbreak can't outgrow the server.
 */
export const ZOMBIE_CAP = 32;
/**
 * How many pedestrians and officers the infected may turn in one wave (a fifth of the wave, and at least two). Past it a
 * bite mauls them instead, so a crowd of bystanders can't feed the horde: the wave stays the size it was designed to be.
 */
export const zombieTurnBudget = (wave: number): number => Math.max(2, Math.floor(zombiesInWave(wave) / 5));
/** One of the infected this far from every player is let go quietly (nobody can see it, and it costs a tick). */
export const ZOMBIE_DESPAWN_FAR = 150;
/** A zombie goes for a pedestrian or officer within this many metres when they're nearer than any player. */
export const ZOMBIE_PREY_SENSE = 12;
/** Bitten, someone lies this long before they rise as one of the infected (the client's get-up timing). */
export const ZOMBIE_TURN_TICKS = KNOCKDOWN_TICKS;
/** A player killed by the infected rises as one where they fell, as their body goes (when they respawn). */
export const ZOMBIE_PLAYER_RISE_TICKS = 4 * TICK_HZ;
/** Pedestrians this close to one of the infected run from it. */
export const ZOMBIE_SCARE_RANGE = 9;
/** Any police officer turns their gun on one of the infected within this range that they can see, before their suspect. */
export const ZOMBIE_THREAT_RANGE = 12;
/** Gunfire that hits nobody, with one of the infected this close to the shooter, is someone fighting them off: nobody phones it in. */
export const ZOMBIE_CALM_RANGE = 30;

export type ZombiePhase = 'idle' | 'countdown' | 'wave' | 'breather' | 'over';
export const ZOMBIE_PHASES: readonly ZombiePhase[] = ['idle', 'countdown', 'wave', 'breather', 'over'];

/** How many zombies a wave brings. */
export const zombiesInWave = (wave: number): number => Math.min(80, 4 + wave * 3 + wave * wave);
/** The share of a wave that sprints instead of shambling: one in ten in wave 1, one in five by wave 3, up to two in five. */
export const runnerShare = (wave: number): number => Math.min(0.4, 0.05 + wave * 0.05);

/** One finished game on the room's board: the wave reached, and the room's kills in it. */
export interface ZombieResult {
  wave: number;
  kills: number;
  players: number;
}

/** What `ZombieWaves.step` asks the host to do this tick. */
export interface ZombieStep {
  /** Zombies to put on the street now. */
  spawn: number;
  /** The wave just cleared (0 for none), so the host can pay the survivors. */
  cleared: number;
}

export class ZombieWaves {
  phase: ZombiePhase = 'idle';
  wave = 0;
  /** Zombies of this wave still to come on to the street. */
  toSpawn = 0;
  /** The tick the current countdown, breather or spawn gap ends, or the over screen goes. */
  nextAt = 0;
  kills = 0;
  /** The best games this room has seen, best first. */
  readonly results: ZombieResult[] = [];
  private players = 0;
  /** Bumped whenever anything a client shows changes. */
  revision = 0;

  /** Someone stepped on the marker: starts a countdown if the room is idle. True if it did. */
  start(tick: number, players: number): boolean {
    if (this.phase !== 'idle') return false;
    this.phase = 'countdown';
    this.wave = 1;
    this.kills = 0;
    this.players = players;
    this.nextAt = tick + ZOMBIE_COUNTDOWN_TICKS;
    this.revision++;
    return true;
  }

  /** A zombie went down. */
  kill(): void {
    this.kills++;
    this.revision++;
  }

  /** `alive` zombies on the street; `up` players of the game still on their feet; `joined` of them in all. */
  step(tick: number, alive: number, up: number, joined: number): ZombieStep {
    const out: ZombieStep = { spawn: 0, cleared: 0 };
    this.players = Math.max(this.players, joined);
    if (this.phase === 'idle') return out;
    if (this.phase === 'over') {
      if (tick >= this.nextAt) this.reset();
      return out;
    }
    if (up === 0) {
      this.finish(tick);
      return out;
    }
    if (this.phase === 'countdown' || this.phase === 'breather') {
      if (tick < this.nextAt) return out;
      if (this.phase === 'breather') this.wave++;
      this.phase = 'wave';
      this.toSpawn = zombiesInWave(this.wave);
      this.nextAt = tick;
      this.revision++;
    }
    const most = zombieMaxAlive(this.wave);
    if (this.toSpawn > 0 && tick >= this.nextAt && alive < most) {
      out.spawn = Math.min(this.toSpawn, most - alive, 1 + Math.floor(this.wave / 3));
      this.toSpawn -= out.spawn;
      this.nextAt = tick + zombieSpawnEvery(this.wave);
      this.revision++;
    } else if (this.toSpawn === 0 && alive === 0) {
      out.cleared = this.wave;
      this.phase = 'breather';
      this.nextAt = tick + ZOMBIE_BREATHER_TICKS;
      this.revision++;
    }
    return out;
  }

  /** Everyone who joined is down or gone: the game is over, and it goes on the board. */
  private finish(tick: number): void {
    this.phase = 'over';
    this.nextAt = tick + ZOMBIE_OVER_TICKS;
    // A game that was abandoned before anything happened isn't a result.
    if (this.wave > 1 || this.kills > 0) this.results.push({ wave: this.wave, kills: this.kills, players: this.players });
    this.results.sort((a, b) => b.wave - a.wave || b.kills - a.kills);
    this.results.length = Math.min(this.results.length, ZOMBIE_BOARD_SIZE);
    this.revision++;
  }

  private reset(): void {
    this.phase = 'idle';
    this.wave = 0;
    this.toSpawn = 0;
    this.kills = 0;
    this.players = 0;
    this.revision++;
  }
}
