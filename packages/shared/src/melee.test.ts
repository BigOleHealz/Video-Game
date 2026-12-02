import { describe, expect, it } from 'vitest';
import { BODY_RADIUS, meleeTarget, nextWeapon, STARTING_WEAPONS, Weapon, weaponBit, WEAPONS } from './combat';
import { WEAPON_PICKUP_RADIUS, PICKUP_SPOTS } from './pickups';
import { MAINLAND } from './world/mainland';

const bat = WEAPONS[Weapon.Bat]!;
const sword = WEAPONS[Weapon.Sword]!;

describe('melee reach', () => {
  // Facing -Z (yaw 0) from the origin.
  it('hits someone in front within reach of their body, and not past it', () => {
    const edge = bat.range + BODY_RADIUS;
    expect(meleeTarget(0, 0, 0, 0, bat, [{ id: 7, x: 0, y: 0, z: -(edge - 0.05) }])?.id).toBe(7);
    expect(meleeTarget(0, 0, 0, 0, bat, [{ id: 7, x: 0, y: 0, z: -(edge + 0.05) }])).toBeNull();
    // The sword reaches further than the bat.
    expect(meleeTarget(0, 0, 0, 0, sword, [{ id: 7, x: 0, y: 0, z: -(edge + 0.1) }])?.id).toBe(7);
  });

  it('misses someone behind or well off to the side, and hits inside the arc', () => {
    expect(meleeTarget(0, 0, 0, 0, bat, [{ id: 1, x: 0, y: 0, z: 1.2 }])).toBeNull();
    expect(meleeTarget(0, 0, 0, 0, bat, [{ id: 1, x: 1.4, y: 0, z: 0.2 }])).toBeNull();
    // About 45° off the aim to the right.
    expect(meleeTarget(0, 0, 0, 0, bat, [{ id: 1, x: 0.9, y: 0, z: -0.9 }])?.id).toBe(1);
  });

  it('follows the yaw: facing +X (yaw -π/2) hits someone east', () => {
    expect(meleeTarget(0, 0, 0, -Math.PI / 2, bat, [{ id: 2, x: 1.4, y: 0, z: 0 }])?.id).toBe(2);
    expect(meleeTarget(0, 0, 0, -Math.PI / 2, bat, [{ id: 2, x: -1.4, y: 0, z: 0 }])).toBeNull();
  });

  it('picks the nearest of several, ignores people on another floor, and always hits a body pressed against you', () => {
    const hit = meleeTarget(0, 0, 0, 0, bat, [{ id: 1, x: 0, y: 0, z: -1.6 }, { id: 2, x: 0.3, y: 0, z: -1.0 }, { id: 3, x: 0, y: 3, z: -0.8 }]);
    expect(hit?.id).toBe(2);
    expect(meleeTarget(0, 0, 0, 0, bat, [{ id: 4, x: 0.1, y: 0, z: 0.2 }])?.id).toBe(4);
  });
});

describe('weapon switching', () => {
  it('cycles through what you carry only, wrapping round', () => {
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Carbine)).toBe(Weapon.Sidearm);
    // Fists are always carried: the unarmed slot comes round after the guns.
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Sidearm)).toBe(Weapon.Rifle);
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Rifle)).toBe(Weapon.Fists);
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Fists)).toBe(Weapon.Shotgun);
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Shotgun)).toBe(Weapon.Launcher);
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Launcher)).toBe(Weapon.Flamethrower);
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Flamethrower)).toBe(Weapon.C4);
    expect(nextWeapon(STARTING_WEAPONS, Weapon.C4)).toBe(Weapon.Mine);
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Mine)).toBe(Weapon.Carbine);
    const all = STARTING_WEAPONS | weaponBit(Weapon.Bat);
    expect(nextWeapon(all, Weapon.Rifle)).toBe(Weapon.Bat);
    expect(nextWeapon(all, Weapon.Bat)).toBe(Weapon.Fists);
    expect(nextWeapon(weaponBit(Weapon.Sword), Weapon.Sword)).toBe(Weapon.Sword);
    // Throwables have their own key: cycling skips them, and from one goes on to the next gun.
    expect(nextWeapon(STARTING_WEAPONS, Weapon.Grenade)).toBe(Weapon.Carbine);
    expect(nextWeapon(weaponBit(Weapon.Grenade) | weaponBit(Weapon.Sidearm), Weapon.Sidearm)).toBe(Weapon.Sidearm);
  });

  it('defines melee weapons with a wind-up shorter than their swing, and guns with ammo', () => {
    for (const w of WEAPONS) {
      if (w.kind === 'melee') {
        expect(w.windup).toBeGreaterThan(0);
        expect(w.windup!).toBeLessThan(w.interval);
        expect(w.magazine).toBe(0);
      } else expect(w.magazine).toBeGreaterThan(0);
    }
    // Every weapon fits in the snapshot's 16-bit inventory.
    expect(WEAPONS.length).toBeLessThanOrEqual(16);
  });
});

describe('pickup spots', () => {
  it('lie on the mainland, off the roads, clear of buildings and lamps', () => {
    for (const s of PICKUP_SPOTS) {
      const b = MAINLAND.bounds;
      expect(s.x).toBeGreaterThan(b.west);
      expect(s.x).toBeLessThan(b.east);
      expect(s.z).toBeGreaterThan(b.north);
      expect(s.z).toBeLessThan(b.south);
      for (const r of MAINLAND.roads) {
        const across = r.axis === 'ns' ? s.x : s.z;
        expect(Math.abs(across - r.at)).toBeGreaterThanOrEqual(r.width / 2);
      }
      for (const f of MAINLAND.buildings) expect(Math.abs(s.x - f.x) < f.w / 2 + 0.5 && Math.abs(s.z - f.z) < f.d / 2 + 0.5).toBe(false);
      for (const l of MAINLAND.lamps) expect(Math.hypot(s.x - l.x, s.z - l.z)).toBeGreaterThan(1.5);
      // Not underfoot at the spawn: a new player walks to it.
      expect(Math.hypot(s.x - MAINLAND.spawn.x, s.z - MAINLAND.spawn.z)).toBeGreaterThan(WEAPON_PICKUP_RADIUS + 2);
    }
  });
});
