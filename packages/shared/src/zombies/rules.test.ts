import { describe, expect, it } from 'vitest';
import { isBitingLook, isCrawlingLook, runnerShare, ZOMBIE_BREATHER_TICKS, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_ID_BASE, ZOMBIE_LOOK, ZOMBIE_LOOK_BITING, ZOMBIE_MAX_ALIVE, ZOMBIE_OVER_TICKS, zombieLook, zombiesInWave, ZombieWaves } from './rules';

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
  it('waves grow, and runners only appear from wave 3', () => {
    expect(zombiesInWave(2)).toBeGreaterThan(zombiesInWave(1));
    expect(zombiesInWave(1000)).toBeLessThanOrEqual(80);
    expect(runnerShare(1)).toBe(0);
    expect(runnerShare(2)).toBe(0);
    expect(runnerShare(3)).toBeGreaterThan(0);
    expect(runnerShare(50)).toBe(0.5);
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

describe('zombie look flags', () => {
  it('carry the body, crawling and biting without disturbing each other', () => {
    for (const id of [ZOMBIE_ID_BASE, ZOMBIE_ID_BASE + 1, ZOMBIE_ID_BASE + 6, ZOMBIE_ID_BASE + 7]) {
      for (const crawling of [false, true]) {
        for (const biting of [false, true]) {
          const look = zombieLook(id, crawling, biting);
          expect(look).toBeGreaterThanOrEqual(ZOMBIE_LOOK);
          expect(isCrawlingLook(look)).toBe(crawling);
          expect(isBitingLook(look)).toBe(biting);
          expect(look & 3).toBe(id & 3);
        }
      }
    }
    expect(isCrawlingLook(130)).toBe(false);
    expect(isBitingLook(130 + ZOMBIE_LOOK_BITING)).toBe(false);
  });
});
