import { describe, expect, it } from 'vitest';
import { MessageType, TICK_HZ, type ZombieStateMessage } from '@game/shared';
import { zombieHud } from './zombie-ui';

const state = (over: Partial<ZombieStateMessage> = {}): ZombieStateMessage => ({ type: MessageType.ZombieState, phase: 'idle', wave: 0, left: 0, nextAt: 0, kills: 0, joined: false, board: [], ...over });

describe('Zombie Survival overlay', () => {
  it('says nothing outside a Zombie Survival room (no game state)', () => {
    expect(zombieHud(null, 0)).toBeNull();
  });

  it('between games, says the next one is starting and shows the best games', () => {
    expect(zombieHud(state(), 0)?.lines).toEqual(['The next game is starting']);
    const hud = zombieHud(state({ board: [{ wave: 6, kills: 120, players: 3 }, { wave: 4, kills: 40, players: 1 }] }), 0)!;
    expect(hud.lines).toEqual(['The next game is starting', 'Best games', '1. wave 6, 120 kills, 3 players', '2. wave 4, 40 kills']);
  });

  it('counts down, then shows the wave, what is left and the kills', () => {
    expect(zombieHud(state({ phase: 'countdown', joined: true, nextAt: 100 + 4 * TICK_HZ }), 100)?.title).toBe('Zombies in 4');
    const wave = zombieHud(state({ phase: 'wave', joined: true, wave: 3, left: 14, kills: 22 }), 0)!;
    expect(wave.title).toBe('Wave 3: 14 left');
    expect(wave.lines).toEqual(['22 kills']);
  });

  it('announces a cleared wave with the time to the next, and the game over screen to everyone', () => {
    const rest = zombieHud(state({ phase: 'breather', joined: true, wave: 2, nextAt: 10 * TICK_HZ, kills: 9 }), 5 * TICK_HZ)!;
    expect(rest.title).toBe('Wave 2 cleared');
    expect(rest.lines[0]).toBe('Next wave in 5');
    // The last one down isn't in the game any more, but sees how it went.
    const over = zombieHud(state({ phase: 'over', joined: false, wave: 5, kills: 70, board: [{ wave: 5, kills: 70, players: 1 }] }), 0)!;
    expect(over.title).toBe('Game over: wave 5, 70 kills');
    expect(over.lines).toContain('1. wave 5, 70 kills');
  });

  it('tells a player who went down that they sit out until the next game', () => {
    const hud = zombieHud(state({ phase: 'wave', wave: 4, left: 5 }), 0)!;
    expect(hud.title).toBe('Wave 4: 5 left');
    expect(hud.lines[0]).toMatch(/back in the next game/);
  });
});
