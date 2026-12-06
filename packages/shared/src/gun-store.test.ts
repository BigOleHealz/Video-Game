import { describe, expect, it } from 'vitest';
import { LOADOUTS, Weapon, WEAPONS, weaponBit } from './combat';
import { CITY } from './world/city';
import { MAINLAND } from './world/mainland';
import {
  ammoCost,
  atCounter,
  finiteAmmo,
  gunStoreCounter,
  soakArmor,
  spareCap,
  storeQuote,
  GUN_STORE,
  GUN_STORE_AMMO_BOX,
  GUN_STORE_ARMOR,
  GUN_STORE_CATEGORIES,
  STORE_ARMOR_MAX,
  StoreAction,
  StoreNotice,
  THROW_SPARE,
} from './gun-store';
import { decode, encode, MessageType } from './net/codec';
import { reserveFull } from './zombies/shop';

const none = WEAPONS.map(() => 0);
const kit = (owned: number, reserve: number[] = none) => ({ owned, reserve });
const at = (w: number) => GUN_STORE.findIndex((i) => i.weapon === w);

describe('gun store catalogue', () => {
  it('prices every item once, in a category the menu has, and sells none of the base kit', () => {
    for (const item of GUN_STORE) {
      expect(GUN_STORE_CATEGORIES).toContain(item.category);
      if (item.kind === 'gun' || item.kind === 'throw') expect(item.price).toBeGreaterThan(0);
    }
    const sold = GUN_STORE.map((i) => i.weapon).filter((w) => w >= 0);
    expect(new Set(sold).size).toBe(sold.length);
    for (const w of [Weapon.Launcher, Weapon.Stinger, Weapon.Mortar, Weapon.Flamethrower, Weapon.C4, Weapon.Mine, Weapon.CameraDrone, Weapon.BombDrone, Weapon.RobotDog]) expect(sold).not.toContain(w);
    // The jetpack is $25,000: every gun sits well under it, and the sidearm is the cheapest gun.
    const guns = GUN_STORE.filter((i) => i.kind === 'gun');
    expect(Math.max(...guns.map((g) => g.price))).toBeLessThan(25_000);
    expect(Math.min(...guns.map((g) => g.price))).toBe(GUN_STORE[at(Weapon.Sidearm)]!.price);
  });

  it('caps spare rounds by the one shared reserve table, throwables at five carried', () => {
    expect(spareCap(Weapon.Carbine)).toBe(reserveFull(Weapon.Carbine));
    expect(spareCap(Weapon.Grenade)).toBe(THROW_SPARE);
    expect(spareCap(Weapon.Bat)).toBe(0);
  });

  it('makes the store stock finite outside the testing kit, and leaves zombie rooms as they were', () => {
    expect(finiteAmmo('street', Weapon.Sidearm)).toBe(true);
    expect(finiteAmmo('street', Weapon.Launcher)).toBe(false);
    expect(finiteAmmo('testing', Weapon.Carbine)).toBe(false);
    expect(finiteAmmo('testing', Weapon.Smg)).toBe(true);
    for (let w = 0; w < WEAPONS.length; w++) expect(finiteAmmo('zombies', w)).toBe(reserveFull(w) > 0);
  });

  it('quotes a gun, then refuses a second copy, and prices ammo by what it adds', () => {
    const smg = at(Weapon.Smg);
    expect(storeQuote('street', smg, StoreAction.Buy, kit(LOADOUTS.street.owned), 0, 2500)).toMatchObject({ ok: true, action: 'gun', price: 2500 });
    expect(storeQuote('street', smg, StoreAction.Buy, kit(LOADOUTS.street.owned), 0, 2499)).toEqual({ ok: false, notice: StoreNotice.Poor });
    const owned = LOADOUTS.street.owned | weaponBit(Weapon.Smg);
    expect(storeQuote('street', smg, StoreAction.Buy, kit(owned), 0, 1e6)).toEqual({ ok: false, notice: StoreNotice.Owned });
    const reserve = none.slice();
    reserve[Weapon.Smg] = reserveFull(Weapon.Smg) - 15;
    expect(storeQuote('street', smg, StoreAction.Ammo, kit(owned, reserve), 0, 1e6)).toMatchObject({ ok: true, action: 'ammo', rounds: 15, price: 75 });
    reserve[Weapon.Smg] = reserveFull(Weapon.Smg);
    expect(storeQuote('street', smg, StoreAction.Ammo, kit(owned, reserve), 0, 1e6)).toEqual({ ok: false, notice: StoreNotice.AmmoFull });
    expect(ammoCost(GUN_STORE[smg]!, 0)).toBe(0);
  });

  it('sells armor whole, repairs a worn plate, and refuses a full one', () => {
    expect(storeQuote('street', GUN_STORE_ARMOR, StoreAction.Buy, kit(0), 0, 1e6)).toMatchObject({ action: 'armor', price: 1500 });
    expect(storeQuote('street', GUN_STORE_ARMOR, StoreAction.Buy, kit(0), 10, 1e6)).toMatchObject({ action: 'repair', price: 500 });
    expect(storeQuote('street', GUN_STORE_ARMOR, StoreAction.Buy, kit(0), STORE_ARMOR_MAX, 1e6)).toEqual({ ok: false, notice: StoreNotice.ArmorFull });
    expect(soakArmor(20, 30)).toEqual({ armor: 0, through: 10 });
    expect(soakArmor(0, 30)).toEqual({ armor: 0, through: 30 });
  });

  it('has nothing to box for a player with no finite guns', () => {
    expect(storeQuote('street', GUN_STORE_AMMO_BOX, StoreAction.Buy, kit(LOADOUTS.street.owned), 0, 1e6)).toEqual({ ok: false, notice: StoreNotice.NothingToFill });
  });

  it('is closed in a zombie room', () => {
    expect(storeQuote('zombies', 0, StoreAction.Buy, kit(0), 0, 1e6)).toEqual({ ok: false, notice: StoreNotice.Closed });
  });
});

describe('gun store counter', () => {
  it('runs along the front of the Ocean Deco display cases, on the shop floor only', () => {
    const c = gunStoreCounter(CITY)!;
    expect(c).not.toBeNull();
    const mid = { x: (c.x0 + c.x1) / 2, z: (c.z0 + c.z1) / 2 };
    expect(atCounter(c, mid.x, 0, mid.z)).toBe(true);
    expect(atCounter(c, mid.x, 3.5, mid.z)).toBe(false);
    expect(atCounter(c, mid.x + 4, 0, mid.z)).toBe(false);
    // Inside the store's room.
    expect(mid.x).toBeGreaterThan(c.room.x0);
    expect(mid.x).toBeLessThan(c.room.x1);
    expect(gunStoreCounter(MAINLAND)).toBeNull();
  });
});

describe('gun store codec', () => {
  it('round-trips the action', () => {
    const m = { type: MessageType.GunStoreAction, action: StoreAction.Ammo, item: 3, seq: 65535 } as const;
    expect(decode(encode(m))).toEqual(m);
  });
});
