import { describe, expect, it } from 'vitest';
import { FREE_RELOADS, GUN_STORE, GUN_STORE_AMMO_BOX, GUN_STORE_ARMOR, GUN_STORE_STATE_TYPE, GUN_STORE_WEAPONS, LOADOUTS, StoreAction, Weapon, weaponBit, type GunStoreStateMessage } from '@game/shared';
import { boxPrice, counterPrompt, spareOf, storeCards } from './gun-store-ui';

const at = (w: number) => GUN_STORE.findIndex((i) => i.weapon === w);
const state = (spare: Partial<Record<number, number>> = {}, armor = 0, bought = 0): GunStoreStateMessage => ({
  type: GUN_STORE_STATE_TYPE,
  armor,
  bought,
  spare: GUN_STORE_WEAPONS.map((w) => spare[w] ?? FREE_RELOADS),
  notice: 0,
  noticeSeq: 0,
  receiptItem: -1,
  receiptPrice: 0,
  closed: false,
});

describe('gun store menu', () => {
  it('shows each gun with its price, and a can’t-afford state short of cash', () => {
    const poor = storeCards({ owned: LOADOUTS.street.owned, cash: 100, state: state() });
    const side = poor[at(Weapon.Sidearm)]!;
    expect(side.price).toBe('$600');
    expect(side.buttons[0]!.price).toBeNull();
    expect(side.buttons[0]!.why).toBe('Need $600');
    const rich = storeCards({ owned: LOADOUTS.street.owned, cash: 600, state: state() });
    expect(rich[at(Weapon.Sidearm)]!.buttons[0]).toMatchObject({ action: StoreAction.Buy, price: 600 });
  });

  it('offers ammo for an owned gun, priced by what it adds, and marks bought guns as kept', () => {
    const owned = LOADOUTS.street.owned | weaponBit(Weapon.Sidearm);
    const cards = storeCards({ owned, cash: 1000, state: state({ [Weapon.Sidearm]: 12 }, 0, weaponBit(Weapon.Sidearm)) });
    const side = cards[at(Weapon.Sidearm)]!;
    expect(side.tag).toContain('kept on death');
    expect(side.buttons[0]).toMatchObject({ action: StoreAction.Ammo, price: 180 });
    expect(spareOf(state({ [Weapon.Sidearm]: 12 }), Weapon.Sidearm)).toBe(12);
    expect(spareOf(state(), Weapon.Carbine)).toBeNull();
  });

  it('says the testing loadout reloads free', () => {
    const cards = storeCards({ owned: LOADOUTS.testing.owned, cash: 1e6, state: state() });
    expect(cards[at(Weapon.Carbine)]!.buttons[0]!.price).toBeNull();
    expect(cards[at(Weapon.Carbine)]!.tag).toContain('free reloads');
  });

  it('sells armor, then repairs it, then says it is full', () => {
    expect(storeCards({ owned: 0, cash: 1e6, state: state({}, 0) })[GUN_STORE_ARMOR]!.buttons[0]!.price).toBe(1500);
    expect(storeCards({ owned: 0, cash: 1e6, state: state({}, 20) })[GUN_STORE_ARMOR]!.buttons[0]!.price).toBe(500);
    expect(storeCards({ owned: 0, cash: 1e6, state: state({}, 50) })[GUN_STORE_ARMOR]!.buttons[0]!.price).toBeNull();
  });

  it('boxes ammo for every short gun at the discount', () => {
    const owned = weaponBit(Weapon.Sidearm) | weaponBit(Weapon.Shotgun);
    const view = { owned, cash: 1e6, state: state({ [Weapon.Sidearm]: 12, [Weapon.Shotgun]: 5 }) };
    expect(boxPrice(view)).toEqual({ guns: 2, price: Math.ceil((180 + 600) * 0.9) });
    expect(storeCards(view)[GUN_STORE_AMMO_BOX]!.buttons[0]!.price).toBe(Math.ceil(780 * 0.9));
  });

  it('prompts with the phone’s SHOP button on touch and E on a keyboard', () => {
    expect(counterPrompt(true, false)).toContain('Tap SHOP');
    expect(counterPrompt(true, false)).not.toMatch(/\bPress\b|\bE\b/);
    expect(counterPrompt(false, false)).toContain('Press E');
  });
});
