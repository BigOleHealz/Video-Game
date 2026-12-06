import { describe, expect, it } from 'vitest';
import { MessageType, TICK_HZ, type ZombieStateMessage } from '@game/shared';
import { Weapon, weaponBit, ZOMBIE_SHOP } from '@game/shared';
import { gunName, shopPrompt, zombieHud } from './zombie-ui';

const state = (over: Partial<ZombieStateMessage> = {}): ZombieStateMessage => ({ type: MessageType.ZombieState, phase: 'idle', wave: 0, left: 0, nextAt: 0, kills: 0, joined: false, board: [], points: 0, myKills: 0, armor: 0, reserve: [], roll: { weapon: -1, at: 0 }, notice: 0, noticeSeq: 0, ...over });

describe('Zombie Survival overlay', () => {
  it('says nothing outside a Zombie Survival room (no game state)', () => {
    expect(zombieHud(null, 0)).toBeNull();
  });

  it('between games, says the next one is starting and shows the best games', () => {
    expect(zombieHud(state(), 0)?.lines).toEqual(['The next game is starting']);
    const hud = zombieHud(state({ board: [{ wave: 6, kills: 120, players: 3 }, { wave: 4, kills: 40, players: 1 }] }), 0)!;
    expect(hud.lines).toEqual(['The next game is starting', 'Best games in this room', '1. wave 6, 120 kills, 3 players', '2. wave 4, 40 kills']);
  });

  it('counts down, then shows the wave, what is left and the kills', () => {
    expect(zombieHud(state({ phase: 'countdown', joined: true, nextAt: 100 + 4 * TICK_HZ }), 100)?.title).toBe('Zombies in 4');
    const wave = zombieHud(state({ phase: 'wave', joined: true, wave: 3, left: 14, kills: 22, myKills: 8, points: 1250 }), 0)!;
    expect(wave.title).toBe('Wave 3: 14 left');
    expect(wave.lines).toEqual(['You: 1,250 points · 8 kills (room 22)']);
  });

  it('announces a cleared wave with the time to the next, and the game over screen to everyone', () => {
    const rest = zombieHud(state({ phase: 'breather', joined: true, wave: 2, nextAt: 10 * TICK_HZ, kills: 9 }), 5 * TICK_HZ)!;
    expect(rest.title).toBe('Wave 2 cleared');
    expect(rest.lines[0]).toBe('Next wave in 5');
    // The last one down isn't in the game any more, but sees how it went.
    const over = zombieHud(state({ phase: 'over', joined: false, wave: 5, kills: 70, myKills: 0, board: [{ wave: 5, kills: 70, players: 1 }] }), 0)!;
    expect(over.title).toBe('Game over: wave 5');
    expect(over.lines[0]).toBe('Room: 70 kills · you: 0');
    expect(over.lines).toContain('1. wave 5, 70 kills');
  });

  it('tells a player who went down that they sit out until the next game', () => {
    const hud = zombieHud(state({ phase: 'wave', wave: 4, left: 5 }), 0)!;
    expect(hud.title).toBe('Wave 4: 5 left');
    expect(hud.lines[0]).toMatch(/back in the next game/);
  });

  it('offers the gun on a wall buy, then its ammo once carried, and says when points are short', () => {
    const at = ZOMBIE_SHOP.findIndex((s) => s.weapon === Weapon.Shotgun);
    const spot = ZOMBIE_SHOP[at]!;
    const live = state({ phase: 'wave', joined: true, points: 300 });
    const sidearm = weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Bat);
    expect(shopPrompt(live, spot.x, spot.z, true, sidearm, Weapon.Sidearm, false)).toEqual({ spot: at, title: 'Shotgun on the wall', label: 'Buy Shotgun · 500 · you have 300 (E)' });
    const ammo = shopPrompt(state({ phase: 'wave', joined: true, points: 900 }), spot.x, spot.z, true, sidearm | weaponBit(Weapon.Shotgun), Weapon.Sidearm, true)!;
    expect(ammo.label).toBe('Refill Shotgun ammo · 250');
    // In a car, out of the game, or away from every board: nothing.
    expect(shopPrompt(live, spot.x, spot.z, false, sidearm, Weapon.Sidearm, false)).toBeNull();
    expect(shopPrompt(state({ phase: 'wave', joined: false }), spot.x, spot.z, true, sidearm, Weapon.Sidearm, false)).toBeNull();
    expect(shopPrompt(live, spot.x + 20, spot.z, true, sidearm, Weapon.Sidearm, false)).toBeNull();
  });

  it('names the guns for the shop', () => {
    expect([gunName(Weapon.Smg), gunName(Weapon.Lmg), gunName(Weapon.Launcher), gunName(Weapon.Rifle), gunName(Weapon.Shotgun)]).toEqual(['SMG', 'LMG', 'RPG', 'Sniper rifle', 'Shotgun']);
  });
});
