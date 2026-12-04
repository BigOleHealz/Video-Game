import { describe, expect, it } from 'vitest';
import { bodyFromLook, runnerShare, ZOMBIE_DAMAGE, zombieBite, zombieHealthScale, zombieMaxAlive, zombieSpawnEvery, zombieWalkSpeed, ZOMBIE_BREATHER_TICKS, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_LOOK, ZOMBIE_MAX_ALIVE, ZOMBIE_OVER_TICKS, ZOMBIE_POLICE_BODY, zombieBody, zombieLook, zombiesInWave, ZombieWaves } from './rules';
import { GUARD_LOOK, isGuardLook, officerBody, POLICE_LOOK } from '../net/codec';

/** Runs the waves with `alive` zombies on the street and everyone spawned at once dying as soon as it can. */
function play(waves: ZombieWaves, from: number, until: number, up = 1): { tick: number; alive: number; spawned: number; cleared: number[] } {
  let alive = 0;
  let spawned = 0;
  const cleared: number[] = [];
  let tick = from;
  for (; tick < until; tick++) {
    const s = waves.step(tick, alive, up, 1);
    alive += s.spawn;
    spawned += s.spawn;
    if (s.cleared) cleared.push(s.cleared);
    // The player kills everything on the street each tick.
    for (; alive > 0; alive--) waves.kill();
  }
  return { tick, alive, spawned, cleared };
}

describe('Zombie Survival waves', () => {
  it('waves grow, and runners come from wave 1, about one in five by wave 3', () => {
    expect(zombiesInWave(2)).toBeGreaterThan(zombiesInWave(1));
    expect(zombiesInWave(1000)).toBeLessThanOrEqual(80);
    expect(runnerShare(1)).toBeGreaterThan(0);
    expect(runnerShare(1)).toBeLessThan(0.15);
    expect(runnerShare(3)).toBeCloseTo(0.2);
    expect(runnerShare(50)).toBe(0.4);
  });

  it('ramps hard: wave 5 is bigger, quicker, tougher and bites harder than wave 1', () => {
    expect(zombiesInWave(1)).toBeLessThanOrEqual(10);
    expect(zombiesInWave(5)).toBeGreaterThanOrEqual(zombiesInWave(1) * 4);
    expect(zombieSpawnEvery(5)).toBeLessThan(zombieSpawnEvery(1));
    expect(zombieSpawnEvery(100)).toBeGreaterThan(0);
    expect(zombieMaxAlive(1)).toBeLessThan(zombieMaxAlive(4));
    expect(zombieMaxAlive(100)).toBe(ZOMBIE_MAX_ALIVE);
    expect(zombieHealthScale(1)).toBe(1);
    expect(zombieHealthScale(5)).toBe(2);
    expect(zombieBite(1)).toBe(ZOMBIE_DAMAGE);
    expect(zombieBite(5)).toBeGreaterThan(ZOMBIE_DAMAGE * 1.5);
    expect(zombieBite(100)).toBe(30);
    expect(zombieWalkSpeed(5)).toBeGreaterThan(zombieWalkSpeed(1));
  });

  it('stays idle until someone joins, then counts down and brings wave 1', () => {
    const w = new ZombieWaves();
    expect(w.step(0, 0, 0, 0)).toEqual({ spawn: 0, cleared: 0 });
    expect(w.phase).toBe('idle');
    expect(w.start(10, 1)).toBe(true);
    expect(w.start(11, 1)).toBe(false);
    expect(w.phase).toBe('countdown');
    expect(w.step(10 + ZOMBIE_COUNTDOWN_TICKS - 1, 0, 1, 1).spawn).toBe(0);
    expect(w.phase).toBe('countdown');
    const first = w.step(10 + ZOMBIE_COUNTDOWN_TICKS, 0, 1, 1);
    expect(w.phase).toBe('wave');
    expect(first.spawn).toBeGreaterThan(0);
    expect(first.spawn + w.toSpawn).toBe(zombiesInWave(1));
  });

  it('spawns a whole wave over time, clears it, rests, and then brings a bigger one', () => {
    const w = new ZombieWaves();
    w.start(0, 1);
    const start = ZOMBIE_COUNTDOWN_TICKS;
    const r = play(w, 0, start + 600);
    expect(r.cleared[0]).toBe(1);
    expect(r.spawned).toBeGreaterThanOrEqual(zombiesInWave(1));
    const later = play(w, r.tick, r.tick + ZOMBIE_BREATHER_TICKS + 900);
    expect(later.cleared[0]).toBe(2);
    expect(w.wave).toBeGreaterThanOrEqual(2);
  });

  it('never has more than the cap alive, and holds the rest of the wave back', () => {
    const w = new ZombieWaves();
    w.start(0, 1);
    let alive = 0;
    let peak = 0;
    // Nobody kills anything: a late wave is bigger than the cap.
    w.wave = 10;
    w.phase = 'breather';
    w.nextAt = 0;
    for (let t = 0; t < 2000; t++) {
      alive += w.step(t, alive, 1, 1).spawn;
      peak = Math.max(peak, alive);
    }
    expect(peak).toBe(ZOMBIE_MAX_ALIVE);
    expect(w.toSpawn).toBeGreaterThan(0);
  });

  it('ends when nobody is left up, records the game, and goes idle again after the result screen', () => {
    const w = new ZombieWaves();
    w.start(0, 2);
    play(w, 0, ZOMBIE_COUNTDOWN_TICKS + 100);
    expect(w.kills).toBeGreaterThan(0);
    const kills = w.kills;
    w.step(1000, 3, 0, 2);
    expect(w.phase).toBe('over');
    expect(w.results).toEqual([{ wave: 1, kills, players: 2 }]);
    w.step(1000 + ZOMBIE_OVER_TICKS - 1, 0, 0, 0);
    expect(w.phase).toBe('over');
    w.step(1000 + ZOMBIE_OVER_TICKS, 0, 0, 0);
    expect(w.phase).toBe('idle');
    expect(w.start(5000, 1)).toBe(true);
    expect(w.wave).toBe(1);
    expect(w.kills).toBe(0);
  });

  it('keeps the best five games, best wave first and kills as the tie-break', () => {
    const w = new ZombieWaves();
    let tick = 0;
    for (const [wave, kills] of [[2, 10], [5, 3], [5, 9], [1, 1], [3, 3], [4, 4], [2, 2]] as const) {
      w.start(tick, 1);
      w.wave = wave;
      w.kills = kills;
      w.phase = 'wave';
      w.step(tick, 0, 0, 1);
      tick += ZOMBIE_OVER_TICKS;
      w.step(tick, 0, 0, 0);
      tick++;
    }
    expect(w.results.map((r) => [r.wave, r.kills])).toEqual([[5, 9], [5, 3], [4, 4], [3, 3], [2, 10]]);
  });
});

describe('zombie looks', () => {
  it('name the body: a street body as it was, an officer past ZOMBIE_POLICE_BODY, and back again', () => {
    for (const look of [0, 3, 14]) {
      const z = zombieLook(bodyFromLook(look));
      expect(z).toBeGreaterThanOrEqual(ZOMBIE_LOOK);
      expect(zombieBody(z)).toBe(look);
    }
    for (const n of [0, 1]) expect(zombieBody(zombieLook(bodyFromLook(POLICE_LOOK + n)))).toBe(ZOMBIE_POLICE_BODY + n);
    // A cash truck guard is an officer underneath: bitten, they rise in that body's officer form.
    for (const n of [0, 1]) {
      expect(isGuardLook(GUARD_LOOK + n)).toBe(true);
      expect(isGuardLook(POLICE_LOOK + n)).toBe(false);
      expect(officerBody(GUARD_LOOK + n)).toBe(n);
      expect(officerBody(POLICE_LOOK + n)).toBe(n);
      expect(zombieBody(zombieLook(bodyFromLook(GUARD_LOOK + n)))).toBe(ZOMBIE_POLICE_BODY + n);
    }
    expect(GUARD_LOOK).toBeLessThan(ZOMBIE_LOOK);
    // Every body fits the snapshot's one byte.
    expect(zombieLook(999)).toBeLessThanOrEqual(255);
  });
});
