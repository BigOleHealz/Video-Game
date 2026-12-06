import { describe, expect, it } from 'vitest';
import { STARTING_WEAPONS, Weapon, WEAPONS, weaponBit } from '@game/shared';
import { ammoBadge, ammoDetail, CATEGORIES, categoryOf, cycleIn, FLICK_OUT, FLICK_RELAX, FlickStick, shownCategories, startCell, stepCell, usable } from './weapon-select';
import { WEAPON_ICONS } from './weapon-icons';
import { wornAt } from './draw-pose';

const col = (id: string) => CATEGORIES.findIndex((c) => c.id === id);

describe('weapon selector grid', () => {
  it('puts every weapon in exactly one column, each with an icon', () => {
    for (let i = 0; i < WEAPONS.length; i++) {
      const homes = CATEGORIES.filter((c) => c.items.some((it) => it.kind === 'weapon' && it.weapon === i));
      expect(homes, WEAPONS[i]!.name).toHaveLength(1);
      // And every weapon has a place on the body to be drawn from.
      expect(wornAt(i), WEAPONS[i]!.name).not.toBeNull();
    }
    for (const c of CATEGORIES) for (const it of c.items) expect(WEAPON_ICONS[it.icon]).toContain('<path');
    expect(CATEGORIES.map((c) => c.id)).toEqual(['pistols', 'smgs', 'rifles', 'heavy', 'melee', 'throwables', 'gear']);
    expect(categoryOf(Weapon.Sidearm)).toBe(col('pistols'));
    expect(categoryOf(Weapon.Rifle)).toBe(col('rifles'));
    expect(categoryOf(Weapon.Lmg)).toBe(col('heavy'));
    expect(categoryOf(Weapon.RobotDog)).toBe(col('gear'));
    // Number keys reach every weapon in a column: nine at most.
    for (const c of CATEGORIES) expect(c.items.length).toBeLessThanOrEqual(9);
  });

  it('dims what you do not carry instead of hiding it, and in a seat shows only the window weapons', () => {
    const owned = weaponBit(Weapon.Carbine) | weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Grenade) | weaponBit(Weapon.C4);
    const body = shownCategories('body');
    expect(body).toHaveLength(CATEGORIES.length);
    const rifles = body[col('rifles')]!.items;
    expect(rifles.map((i) => i.name)).toEqual(['Carbine', 'Sniper']);
    expect(rifles.map((i) => usable(i, owned, 'body', false))).toEqual([true, false]);
    const seat = shownCategories('compact');
    expect(seat.map((c) => CATEGORIES[c.index]!.id)).toEqual(['pistols', 'throwables']);
    expect(seat[1]!.items.map((i) => i.name)).toEqual(['Grenade', 'Molotov']);
    expect(usable(seat[0]!.items[0]!, owned, 'compact', false)).toBe(true);
    expect(usable(rifles[0]!, owned, 'compact', false)).toBe(false);
    const jetpack = CATEGORIES[col('gear')]!.items[0]!;
    expect(usable(jetpack, owned, 'body', true)).toBe(true);
    expect(usable(jetpack, owned, 'body', false)).toBe(false);
    expect(usable(jetpack, owned, 'compact', true)).toBe(false);
    expect(shownCategories('off')).toEqual([]);
    expect(usable(rifles[0]!, owned, 'off', true)).toBe(false);
  });

  it('a number key with the menu closed jumps to its column, and again cycles through what you carry there', () => {
    const owned = STARTING_WEAPONS;
    // 4 is Heavy: the shotgun first, then the RPG and the flamethrower (the LMG, Stinger and mortar aren't carried).
    expect(cycleIn(4, owned, Weapon.Carbine, 'body')).toBe(Weapon.Shotgun);
    expect(cycleIn(4, owned, Weapon.Shotgun, 'body')).toBe(Weapon.Launcher);
    expect(cycleIn(4, owned, Weapon.Launcher, 'body')).toBe(Weapon.Flamethrower);
    expect(cycleIn(4, owned, Weapon.Flamethrower, 'body')).toBe(Weapon.Shotgun);
    // 3 is Rifles; holding the carbine takes the sniper, the only one carried stays put.
    expect(cycleIn(3, owned, Weapon.Carbine, 'body')).toBe(Weapon.Rifle);
    expect(cycleIn(1, owned, Weapon.Sidearm, 'body')).toBe(Weapon.Sidearm);
    // Nothing carried there, past the last column, or the selector off: nothing.
    expect(cycleIn(2, owned, Weapon.Carbine, 'body')).toBeNull();
    expect(cycleIn(8, owned, Weapon.Carbine, 'body')).toBeNull();
    expect(cycleIn(1, owned, Weapon.Carbine, 'off')).toBeNull();
    // 7 is Gear: the drones, never the jetpack (V switches it).
    expect(cycleIn(7, owned, Weapon.Carbine, 'body')).toBe(Weapon.CameraDrone);
    // In a seat only the window weapons: 6 takes the grenade, then the Molotov, never C4.
    expect(cycleIn(6, owned, Weapon.Sidearm, 'compact')).toBe(Weapon.Grenade);
    expect(cycleIn(6, owned, Weapon.Grenade, 'compact')).toBe(Weapon.Molotov);
    expect(cycleIn(6, owned, Weapon.Molotov, 'compact')).toBe(Weapon.Grenade);
    expect(cycleIn(3, owned, Weapon.Sidearm, 'compact')).toBeNull();
  });

  it('starts on what is in hand and steps round the grid, wrapping', () => {
    const cols = shownCategories('body');
    expect(startCell(cols, Weapon.Rifle)).toEqual({ col: col('rifles'), row: 1 });
    expect(startCell(cols, -1)).toEqual({ col: 0, row: 0 });
    const heavyLast = { col: col('heavy'), row: 5 };
    // Right from the sixth heavy weapon to melee lands on melee's last (it has three).
    expect(stepCell(cols, heavyLast, 1, 0)).toEqual({ col: col('melee'), row: 2 });
    expect(stepCell(cols, heavyLast, 0, 1)).toEqual({ col: col('heavy'), row: 0 });
    expect(stepCell(cols, { col: 0, row: 0 }, -1, 0)).toEqual({ col: cols.length - 1, row: 0 });
    expect(stepCell(cols, { col: 0, row: 0 }, 0, -1)).toEqual({ col: 0, row: 0 });
  });

  it('turns mouse flicks into one step each, the stick springing back between them', () => {
    const s = new FlickStick();
    expect(s.move(10, 0)).toBeNull();
    expect(s.move(FLICK_OUT, 5)).toEqual({ dx: 1, dy: 0 });
    // Further out the same way doesn't count again until the stick has come back.
    expect(s.move(30, 0)).toBeNull();
    s.relax(1);
    expect(s.move(5, FLICK_OUT)).toEqual({ dx: 0, dy: 1 });
    s.relax(1);
    expect(s.move(0, -FLICK_OUT - 1)).toEqual({ dx: 0, dy: -1 });
    s.relax(1);
    expect(s.move(-FLICK_OUT - 1, 0)).toEqual({ dx: -1, dy: 0 });
    const r = new FlickStick();
    r.move(80, 0);
    r.relax(1 / FLICK_RELAX);
    expect(r.x).toBeCloseTo(80 / Math.E, 3);
  });
});

describe('ammo on the tiles', () => {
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
