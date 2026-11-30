import { TICK_HZ } from '../constants';

/**
 * Zombie Survival: co-op waves on Harbor Key, solo-capable. Pure and deterministic (the clock is the server tick),
 * so the server owns one `ZombieWaves` per room and tests drive it with plain numbers.
 *
 * It is played in Zombie Survival rooms, where everyone takes part: the first player in starts a short countdown, then
 * waves of the infected come for everyone. A few police officers fight on the players' side (no wanted level in these
 * rooms); the infected go for them too, and one who falls is replaced after a while. A wave ends when the last one is down, there is a breather, and the next is bigger. The
 * game is over when every player who joined is down or gone. Zombies ride the pedestrian snapshot (their `look`
 * is ZOMBIE_LOOK or more), so there is no per-zombie wire format.
 */

/** Zombie ids: clear of players, traffic, patrol boats and helicopters (people share one id space on the wire). */
export const ZOMBIE_ID_BASE = 0xea00;
export const ZOMBIE_ID_END = 0xef00;
/** Allied officers in a zombie game: the ids between the infected's and the police's. */
export const ZOMBIE_ALLY_ID_BASE = ZOMBIE_ID_END;
export const ZOMBIE_ALLY_ID_END = 0xf000;
/** A snapshot `look` at or above this is an infected body (officers start at POLICE_LOOK = 128). */
export const ZOMBIE_LOOK = 192;

/**
 * What a snapshot `look` of ZOMBIE_LOOK and up says about an infected body: the low two bits pick which street body it
 * wears, and two flags ride above them (the wire has no per-zombie format, so the look carries what the client draws).
 */
export const ZOMBIE_LOOK_CRAWLING = 4;
export const ZOMBIE_LOOK_BITING = 8;
export const zombieLook = (id: number, crawling: boolean, biting: boolean): number => ZOMBIE_LOOK + (id & 3) + (crawling ? ZOMBIE_LOOK_CRAWLING : 0) + (biting ? ZOMBIE_LOOK_BITING : 0);
export const isCrawlingLook = (look: number): boolean => look >= ZOMBIE_LOOK && ((look - ZOMBIE_LOOK) & ZOMBIE_LOOK_CRAWLING) !== 0;
export const isBitingLook = (look: number): boolean => look >= ZOMBIE_LOOK && ((look - ZOMBIE_LOOK) & ZOMBIE_LOOK_BITING) !== 0;

/** The start marker, on the plaza crossing of Harbor Key's east avenue and middle street. */
export const ZOMBIE_ZONE = { x: 30, z: -216, radius: 4 } as const;

export const ZOMBIE_WALK_SPEED = 1.7;
export const ZOMBIE_RUN_SPEED = 3.4;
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
export const ZOMBIE_MAX_ALIVE = 20;
export const ZOMBIE_COUNTDOWN_TICKS = 6 * TICK_HZ;
export const ZOMBIE_BREATHER_TICKS = 12 * TICK_HZ;
export const ZOMBIE_OVER_TICKS = 10 * TICK_HZ;
/** One to a few zombies come in per spawn, this often. */
export const ZOMBIE_SPAWN_EVERY = Math.round(0.6 * TICK_HZ);
export const ZOMBIE_BOARD_SIZE = 5;
/** Officers on the players' side at once, while a game is on. */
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
/** Cash to each player still up when a wave is cleared, times the wave number. */
export const ZOMBIE_WAVE_BONUS = 40;

export type ZombiePhase = 'idle' | 'countdown' | 'wave' | 'breather' | 'over';
export const ZOMBIE_PHASES: readonly ZombiePhase[] = ['idle', 'countdown', 'wave', 'breather', 'over'];

/** How many zombies a wave brings. */
export const zombiesInWave = (wave: number): number => Math.min(80, 4 + wave * 3);
/** The share of a wave that runs instead of shambling: none until wave 3, then one more in ten each wave up to half. */
export const runnerShare = (wave: number): number => (wave < 3 ? 0 : Math.min(0.5, (wave - 2) * 0.1));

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
    if (this.toSpawn > 0 && tick >= this.nextAt && alive < ZOMBIE_MAX_ALIVE) {
      out.spawn = Math.min(this.toSpawn, ZOMBIE_MAX_ALIVE - alive, 1 + Math.floor(this.wave / 4));
      this.toSpawn -= out.spawn;
      this.nextAt = tick + ZOMBIE_SPAWN_EVERY;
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
