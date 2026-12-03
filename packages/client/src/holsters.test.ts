import { describe, expect, it } from 'vitest';
import { STARTING_WEAPONS, Weapon, WEAPONS, weaponBit } from '@game/shared';
import { ammoBadge, ammoDetail, available, FLICK_OUT, FLICK_RELAX, FlickPicker, HOLSTERS, holsterAt, holsterOf, pickedItem } from './holsters';
import { WEAPON_ICONS } from './weapon-icons';

const holster = (id: string) => HOLSTERS.find((h) => h.id === id)!;

describe('holsters', () => {
  it('wears every weapon in exactly one holster, each with an icon', () => {
    for (let i = 0; i < WEAPONS.length; i++) {
      const homes = HOLSTERS.filter((h) => h.items.some((it) => it.kind === 'weapon' && it.weapon === i));
      expect(homes, WEAPONS[i]!.name).toHaveLength(1);
    }
    for (const h of HOLSTERS) for (const it of h.items) expect(WEAPON_ICONS[it.icon]).toContain('<path');
    expect(holsterOf(Weapon.Carbine)).toBe('back');
    expect(holsterOf(Weapon.Sidearm)).toBe('hip');
    expect(holsterOf(Weapon.RobotDog)).toBe('wrist');
  });

  it('points each 45 degree sector at one holster and straight down at none', () => {
    expect(holsterAt(-1, -1)?.id).toBe('back');
    expect(holsterAt(0, -1)?.id).toBe('pack');
    expect(holsterAt(1, -0.9)?.id).toBe('shoulder');
    expect(holsterAt(1, 0.1)?.id).toBe('hip');
    expect(holsterAt(0.8, 1)?.id).toBe('hands');
    expect(holsterAt(-1, 1)?.id).toBe('wrist');
    expect(holsterAt(-1, 0)?.id).toBe('chest');
    expect(holsterAt(0, 1)).toBeNull();
    expect(holsterAt(0, 0)).toBeNull();
  });

  it('shows only what you carry, and in a seat only the window weapons', () => {
    const owned = weaponBit(Weapon.Carbine) | weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Grenade) | weaponBit(Weapon.C4);
    expect(available(holster('back'), owned, 'body', false).map((i) => i.name)).toEqual(['Carbine']);
    expect(available(holster('back'), owned, 'compact', false)).toEqual([]);
    expect(available(holster('hip'), owned, 'compact', false).map((i) => i.name)).toEqual(['Sidearm']);
    expect(available(holster('chest'), owned, 'compact', false).map((i) => i.name)).toEqual(['Grenade']);
    expect(available(holster('chest'), owned, 'body', false).map((i) => i.name)).toEqual(['Grenade', 'C4']);
    expect(available(holster('pack'), owned, 'body', true).map((i) => i.kind)).toEqual(['jetpack']);
    expect(available(holster('pack'), owned, 'body', false)).toEqual([]);
    expect(available(holster('pack'), owned, 'compact', true)).toEqual([]);
    expect(available(holster('hip'), owned, 'off', true)).toEqual([]);
  });

  it('flicks pick a holster, and flicking the same way again steps through it', () => {
    const items = available(holster('back'), STARTING_WEAPONS, 'body', false);
    expect(items.map((i) => i.name)).toEqual(['Carbine', 'Shotgun', 'Sniper']);
    const p = new FlickPicker();
    p.move(-10, -10);
    expect(p.holster).toBeNull(); // not far enough
    p.move(-40, -40);
    expect(p.holster).toBe('back');
    // Holding the carbine, the first flick takes the next thing on the back.
    expect(pickedItem(items, p.step, Weapon.Carbine)?.name).toBe('Shotgun');
    // Further out the same way doesn't count again until the stick has come back.
    p.move(-30, -30);
    expect(p.step).toBe(0);
    p.relax(1);
    p.move(-FLICK_OUT, -FLICK_OUT);
    expect(p.step).toBe(1);
    expect(pickedItem(items, p.step, Weapon.Carbine)?.name).toBe('Sniper');
    p.relax(1);
    p.move(-FLICK_OUT, -FLICK_OUT);
    expect(pickedItem(items, p.step, Weapon.Carbine)?.name).toBe('Carbine');
    // Another holster starts at its first.
    p.relax(1);
    p.move(FLICK_OUT + 5, 0);
    expect(p.holster).toBe('hip');
    expect(pickedItem(available(holster('hip'), STARTING_WEAPONS, 'body', false), p.step, Weapon.Carbine)?.name).toBe('Sidearm');
  });

  it('springs back to the centre when the mouse rests', () => {
    const p = new FlickPicker();
    p.move(80, 0);
    p.relax(1 / FLICK_RELAX);
    expect(p.x).toBeCloseTo(80 / Math.E, 3);
    p.relax(2);
    expect(Math.hypot(p.x, p.y)).toBeLessThan(1);
  });

  it('a flick toward an empty holster lands on nothing', () => {
    expect(pickedItem([], 0, Weapon.Carbine)).toBeNull();
    const only = available(holster('hip'), weaponBit(Weapon.Sidearm), 'body', false);
    // The one thing there, even in hand.
    expect(pickedItem(only, 0, Weapon.Sidearm)?.name).toBe('Sidearm');
  });
});

describe('ammo on the cards', () => {
  it('counts rounds for guns, fuel for the flamethrower, spares where reloads are finite, and nothing for melee or drones', () => {
    expect(ammoBadge(Weapon.Carbine, { rounds: 17 })).toBe('17');
    expect(ammoBadge(Weapon.Shotgun, { rounds: 3, reserve: 16 })).toBe('3/16');
    expect(ammoBadge(Weapon.Flamethrower, { rounds: WEAPONS[Weapon.Flamethrower]!.magazine / 2 })).toBe('50%');
    expect(ammoBadge(Weapon.Bat, { rounds: 0 })).toBeNull();
    expect(ammoBadge(Weapon.CameraDrone, { rounds: 1 })).toBeNull();
    expect(ammoBadge(Weapon.Carbine, undefined)).toBeNull();
    expect(ammoDetail(Weapon.Sidearm, { rounds: 5 })).toBe(`5 / ${WEAPONS[Weapon.Sidearm]!.magazine}`);
    expect(ammoDetail(Weapon.Sidearm, { rounds: 0, reserve: 0 })).toBe('NO AMMO');
    expect(ammoDetail(Weapon.C4, { rounds: 2 })).toBe(`2 / ${WEAPONS[Weapon.C4]!.magazine}`);
  });
});
