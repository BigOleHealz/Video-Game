import { describe, expect, it } from 'vitest';
import { MessageType, TICK_HZ, ZOMBIE_ZONE, type ZombieStateMessage } from '@game/shared';
import { nearZombieMarker, zombieHud } from './zombie-ui';

const state = (over: Partial<ZombieStateMessage> = {}): ZombieStateMessage => ({ type: MessageType.ZombieState, phase: 'idle', wave: 0, left: 0, nextAt: 0, kills: 0, joined: false, board: [], ...over });

describe('Zombie Survival overlay', () => {
  it('knows when you are near the marker', () => {
    expect(nearZombieMarker(ZOMBIE_ZONE.x, ZOMBIE_ZONE.z)).toBe(true);
    expect(nearZombieMarker(ZOMBIE_ZONE.x + 100, ZOMBIE_ZONE.z)).toBe(false);
  });

  it('says nothing until there is something to say', () => {
    expect(zombieHud(null, 0, true)).toBeNull();
    expect(zombieHud(state(), 0, false)).toBeNull();
    expect(zombieHud(state(), 0, true)?.title).toMatch(/stand on the marker/);
  });

  it('shows the best games near the marker when idle', () => {
    const hud = zombieHud(state({ board: [{ wave: 6, kills: 120, players: 3 }, { wave: 4, kills: 40, players: 1 }] }), 0, true)!;
    expect(hud.lines).toEqual(['Best games', '1. wave 6, 120 kills, 3 players', '2. wave 4, 40 kills']);
  });

  it('counts down, then shows the wave, what is left and the kills', () => {
    expect(zombieHud(state({ phase: 'countdown', joined: true, nextAt: 100 + 4 * TICK_HZ }), 100, false)?.title).toBe('Zombies in 4');
    const wave = zombieHud(state({ phase: 'wave', joined: true, wave: 3, left: 14, kills: 22 }), 0, false)!;
    expect(wave.title).toBe('Wave 3: 14 left');
    expect(wave.lines).toEqual(['22 kills']);
  });

  it('announces a cleared wave with the time to the next, and the game over screen', () => {
    const rest = zombieHud(state({ phase: 'breather', joined: true, wave: 2, nextAt: 10 * TICK_HZ, kills: 9 }), 5 * TICK_HZ, false)!;
    expect(rest.title).toBe('Wave 2 cleared');
    expect(rest.lines[0]).toBe('Next wave in 5');
    const over = zombieHud(state({ phase: 'over', joined: true, wave: 5, kills: 70, board: [{ wave: 5, kills: 70, players: 1 }] }), 0, false)!;
    expect(over.title).toBe('Game over: wave 5, 70 kills');
    expect(over.lines).toContain('1. wave 5, 70 kills');
  });

  it('tells someone near the marker that a game is on, and nobody else', () => {
    const running = state({ phase: 'wave', wave: 4, left: 5 });
    expect(zombieHud(running, 0, true)?.title).toBe('Zombie Survival is on: wave 4');
    expect(zombieHud(running, 0, false)).toBeNull();
  });
});
