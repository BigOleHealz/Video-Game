import { beforeAll, describe, expect, it } from 'vitest';
import {
  Buttons,
  decode,
  encode,
  initPhysics,
  gunStoreCounter,
  weaponBit,
  FREE_RELOADS,
  GUN_STORE,
  GUN_STORE_AMMO_BOX,
  GUN_STORE_ARMOR,
  GUN_STORE_WEAPONS,
  LOADOUTS,
  CITY,
  MAX_HEALTH,
  MessageType,
  STORE_ARMOR_MAX,
  STORE_BAN_TICKS,
  StoreAction,
  StoreNotice,
  Weapon,
  WEAPONS,
  type Armory,
  type GunStoreStateMessage,
} from '@game/shared';
import { Room } from './room';
import { reserveFull } from '@game/shared';

beforeAll(() => initPhysics());

const item = (weapon: number): number => GUN_STORE.findIndex((i) => i.weapon === weapon);

function setup(options: { armory?: Armory; cash?: number; mode?: 'zombies' } = {}) {
  const room = new Room(CITY, { peds: 0, police: false, cruisers: false, armory: options.armory ?? 'street', startingCash: options.cash ?? 0, ...(options.mode ? { mode: options.mode } : {}) });
  const counter = gunStoreCounter(CITY)!;
  const p = room.addPlayer();
  const id = p.id;
  const at = { x: (counter.x0 + counter.x1) / 2, z: (counter.z0 + counter.z1) / 2 };
  room.sim.setPlayer(id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
  let seq = 0;
  const buy = (index: number, action: number = StoreAction.Buy): number => {
    room.gunStore.action(id, action, index, ++seq, room.tick);
    room.step();
    return room.gunStore.stateFor(id, room.tick)!.notice;
  };
  const arms = () => room.combat.arms.get(id)!;
  let input = 0;
  const hold = (buttons: number, ticks: number) => {
    for (let t = 0; t < ticks; t++) {
      room.receiveInputs(id, [{ seq: ++input, moveX: 0, moveZ: 0, yaw: 0, buttons }]);
      room.step();
    }
  };
  return { room, id, counter, at, buy, arms, hold, nextSeq: () => ++seq };
}

describe('gun store', () => {
  it('stands at the Ocean Deco counter, with its clerk behind it', () => {
    const { room, counter } = setup();
    expect(counter).not.toBeNull();
    expect(room.clerks.staffed('deco-w1')).toBe(true);
  });

  it('a new street player has a bat and $0, and cannot buy a gun until they have the cash', () => {
    const { room, id, buy, arms } = setup();
    expect(arms().owned).toBe(LOADOUTS.street.owned);
    expect(room.economy.cash(id)).toBe(0);
    expect(buy(item(Weapon.Sidearm))).toBe(StoreNotice.Poor);
    expect(arms().owned & weaponBit(Weapon.Sidearm)).toBe(0);
    room.economy.give(id, 600, 'test');
    expect(buy(item(Weapon.Sidearm))).toBe(StoreNotice.Bought);
    expect(room.economy.cash(id)).toBe(0);
    expect(arms().owned & weaponBit(Weapon.Sidearm)).not.toBe(0);
    expect(arms().weapon).toBe(Weapon.Sidearm);
  });

  it('sells every gun, throwable, armor and ammo, charging exactly the price', () => {
    const { room, id, buy, arms } = setup({ cash: 100_000 });
    for (const [i, it] of GUN_STORE.entries()) {
      if (it.kind !== 'gun' && it.kind !== 'throw') continue;
      const before = room.economy.cash(id);
      expect(buy(i)).toBe(StoreNotice.Bought);
      expect(before - room.economy.cash(id)).toBe(it.price);
      expect(arms().owned & weaponBit(it.weapon)).not.toBe(0);
      expect(arms().bought & weaponBit(it.weapon)).not.toBe(0);
    }
    const before = room.economy.cash(id);
    expect(buy(GUN_STORE_ARMOR)).toBe(StoreNotice.Armored);
    expect(before - room.economy.cash(id)).toBe(GUN_STORE[GUN_STORE_ARMOR]!.price);
    expect(room.gunStore.armor(id)).toBe(STORE_ARMOR_MAX);
  });

  it('refuses when too far, in a vehicle, dead or already owned, with no state change', () => {
    const { room, id, buy, arms, at } = setup({ cash: 10_000 });
    const still = () => ({ cash: room.economy.cash(id), owned: arms().owned });
    room.sim.setPlayer(id, { ...room.sim.players.get(id)!, x: at.x + 8 });
    let s = still();
    expect(buy(item(Weapon.Smg))).toBe(StoreNotice.TooFar);
    expect(still()).toEqual(s);
    room.sim.setPlayer(id, { ...room.sim.players.get(id)!, x: at.x, z: at.z });
    room.sim.players.get(id)!.vehicle = 999;
    s = still();
    expect(buy(item(Weapon.Smg))).toBe(StoreNotice.InVehicle);
    expect(still()).toEqual(s);
    room.sim.players.get(id)!.vehicle = 0;
    expect(buy(item(Weapon.Smg))).toBe(StoreNotice.Bought);
    s = still();
    expect(buy(item(Weapon.Smg))).toBe(StoreNotice.Owned);
    expect(still()).toEqual(s);
    // Dead: nothing happens at all.
    room.sim.players.get(id)!.health = 0;
    const seqBefore = room.gunStore.stateFor(id, room.tick)!.noticeSeq;
    room.gunStore.action(id, StoreAction.Buy, item(Weapon.Carbine), 999, room.tick);
    expect(room.gunStore.stateFor(id, room.tick)!.noticeSeq).toBe(seqBefore);
    expect(still()).toEqual(s);
  });

  it('a request replayed, or two in the same tick, spends once', () => {
    const { room, id, arms, nextSeq } = setup({ cash: 10_000 });
    const grenade = item(Weapon.Grenade);
    const seq = nextSeq();
    expect(room.gunStore.action(id, StoreAction.Buy, grenade, seq, room.tick)).toBe(true);
    expect(room.gunStore.action(id, StoreAction.Buy, grenade, seq, room.tick)).toBe(false);
    expect(room.gunStore.action(id, StoreAction.Buy, grenade, nextSeq(), room.tick)).toBe(false);
    expect(room.economy.cash(id)).toBe(10_000 - GUN_STORE[grenade]!.price);
    room.step();
    // The same seq again on a later tick is still a replay.
    expect(room.gunStore.action(id, StoreAction.Buy, grenade, seq, room.tick)).toBe(false);
    expect(arms().reserve![Weapon.Grenade]).toBe(0);
    expect(room.economy.cash(id)).toBe(10_000 - GUN_STORE[grenade]!.price);
  });

  it('ammo refills only to the cap and charges for what it adds; a full reserve charges nothing', () => {
    const { room, id, buy, arms } = setup({ cash: 10_000 });
    buy(item(Weapon.Sidearm));
    const cap = reserveFull(Weapon.Sidearm);
    // A bought gun comes loaded with one spare magazine.
    expect(arms().reserve![Weapon.Sidearm]).toBe(12);
    const before = room.economy.cash(id);
    expect(buy(item(Weapon.Sidearm), StoreAction.Ammo)).toBe(StoreNotice.AmmoBought);
    expect(arms().reserve![Weapon.Sidearm]).toBe(cap);
    // 36 rounds at $60 a 12-round magazine.
    expect(before - room.economy.cash(id)).toBe(((cap - 12) / 12) * 60);
    const full = room.economy.cash(id);
    expect(buy(item(Weapon.Sidearm), StoreAction.Ammo)).toBe(StoreNotice.AmmoFull);
    expect(room.economy.cash(id)).toBe(full);
    expect(buy(GUN_STORE_AMMO_BOX)).toBe(StoreNotice.AmmoFull);
    expect(room.economy.cash(id)).toBe(full);
  });

  it('the ammo box fills every owned gun at 10% off', () => {
    const { room, id, buy, arms } = setup({ cash: 20_000 });
    buy(item(Weapon.Sidearm));
    buy(item(Weapon.Shotgun));
    const before = room.economy.cash(id);
    expect(buy(GUN_STORE_AMMO_BOX)).toBe(StoreNotice.AmmoBought);
    expect(arms().reserve![Weapon.Sidearm]).toBe(reserveFull(Weapon.Sidearm));
    expect(arms().reserve![Weapon.Shotgun]).toBe(reserveFull(Weapon.Shotgun));
    const single = ((reserveFull(Weapon.Sidearm) - 12) / 12) * 60 + ((reserveFull(Weapon.Shotgun) - 5) / 5) * 120;
    expect(before - room.economy.cash(id)).toBe(Math.ceil(single * 0.9));
  });

  it('Free Roam guns have a finite reserve: firing runs it dry, and the reload stops there', () => {
    const { room, id, buy, arms, hold, at } = setup({ cash: 10_000 });
    buy(item(Weapon.Sidearm));
    // Out of the store, so the drawn gun doesn't shut the counter.
    room.sim.setPlayer(id, { ...room.sim.players.get(id)!, x: at.x + 30 });
    arms().reserve![Weapon.Sidearm] = 3;
    arms().ammo[Weapon.Sidearm] = 0;
    hold(Buttons.Reload, 1);
    hold(0, WEAPONS[Weapon.Sidearm]!.reloadTicks + 2);
    expect(arms().ammo[Weapon.Sidearm]).toBe(3);
    expect(arms().reserve![Weapon.Sidearm]).toBe(0);
    arms().ammo[Weapon.Sidearm] = 0;
    hold(Buttons.Reload, 1);
    hold(0, WEAPONS[Weapon.Sidearm]!.reloadTicks + 2);
    expect(arms().ammo[Weapon.Sidearm]).toBe(0);
    const state = room.gunStore.stateFor(id, room.tick)!;
    expect(state.spare[GUN_STORE_WEAPONS.indexOf(Weapon.Sidearm)]).toBe(0);
  });

  it("the testing loadout keeps its free reloads; the store won't sell its ammo", () => {
    const { room, id, buy, arms } = setup({ armory: 'testing', cash: 10_000 });
    expect(buy(item(Weapon.Carbine), StoreAction.Ammo)).toBe(StoreNotice.FreeAmmo);
    expect(buy(item(Weapon.Carbine))).toBe(StoreNotice.Owned);
    expect(room.economy.cash(id)).toBe(10_000);
    // The SMG isn't in the testing kit: it can be bought, and its ammo is finite.
    expect(buy(item(Weapon.Smg))).toBe(StoreNotice.Bought);
    const state = room.gunStore.stateFor(id, room.tick)!;
    expect(state.spare[GUN_STORE_WEAPONS.indexOf(Weapon.Carbine)]).toBe(FREE_RELOADS);
    expect(state.spare[GUN_STORE_WEAPONS.indexOf(Weapon.Smg)]).toBe(30);
    expect(arms().ammo[Weapon.Carbine]).toBe(30);
  });

  it('armor soaks bullet damage until it is used up, then breaks', () => {
    const { room, id, buy } = setup({ cash: 10_000 });
    buy(GUN_STORE_ARMOR);
    expect(room.combat.armored(id, 30, room.tick)).toBe(0);
    expect(room.gunStore.armor(id)).toBe(STORE_ARMOR_MAX - 30);
    expect(room.combat.armored(id, 30, room.tick)).toBe(10);
    expect(room.gunStore.armor(id)).toBe(0);
    expect(room.gunStore.stateFor(id, room.tick)!.notice).toBe(StoreNotice.ArmorBroken);
    expect(room.combat.armored(id, 30, room.tick)).toBe(30);
    // A worn plate is repaired at the repair price; a full one can't be bought again.
    buy(GUN_STORE_ARMOR);
    expect(room.gunStore.armor(id)).toBe(STORE_ARMOR_MAX);
    room.combat.armored(id, 5, room.tick);
    const before = room.economy.cash(id);
    expect(buy(GUN_STORE_ARMOR)).toBe(StoreNotice.Repaired);
    expect(before - room.economy.cash(id)).toBe(GUN_STORE[GUN_STORE_ARMOR]!.ammoPrice);
    expect(buy(GUN_STORE_ARMOR)).toBe(StoreNotice.ArmorFull);
  });

  it('bought guns survive death and come back with one magazine each; picked-up guns and armor are lost', () => {
    const { room, id, buy, arms } = setup({ cash: 10_000 });
    buy(item(Weapon.Shotgun));
    buy(GUN_STORE_ARMOR);
    room.combat.give(id, Weapon.Lmg, room.tick);
    expect(arms().owned & weaponBit(Weapon.Lmg)).not.toBe(0);
    room.combat.hurt(id, MAX_HEALTH * 2, room.tick);
    expect(arms().owned & weaponBit(Weapon.Shotgun)).not.toBe(0);
    expect(arms().owned & weaponBit(Weapon.Lmg)).toBe(0);
    expect(room.gunStore.armor(id)).toBe(0);
    for (let t = 0; t < 30 * 12 && (room.sim.players.get(id)!.health ?? 0) <= 0; t++) room.step();
    expect(room.sim.players.get(id)!.health).toBe(MAX_HEALTH);
    expect(arms().ammo[Weapon.Shotgun]).toBe(WEAPONS[Weapon.Shotgun]!.magazine);
    expect(arms().reserve![Weapon.Shotgun]).toBe(0);
  });

  it('drawing a gun in the store shuts the counter to that player for a minute', () => {
    const { room, id, buy, arms, hold } = setup({ cash: 10_000 });
    buy(item(Weapon.Sidearm));
    expect(arms().weapon).toBe(Weapon.Sidearm);
    hold(Buttons.Aim, 1);
    expect(buy(item(Weapon.Grenade))).toBe(StoreNotice.Banned);
    expect(room.gunStore.stateFor(id, room.tick)!.closed).toBe(true);
    for (let t = 0; t < STORE_BAN_TICKS; t++) room.step();
    expect(buy(item(Weapon.Grenade))).not.toBe(StoreNotice.Banned);
  });

  it('is closed in Zombie Survival rooms, whose loadouts the armory never changes', () => {
    const { room, id, buy, arms } = setup({ mode: 'zombies', cash: 10_000 });
    expect(buy(item(Weapon.Smg))).toBe(StoreNotice.Closed);
    expect(room.economy.cash(id)).toBe(10_000);
    expect(arms().owned).toBe(LOADOUTS.zombies.owned);
    const street = new Room(CITY, { peds: 0, police: false, cruisers: false, armory: 'street', mode: 'zombies' });
    const p = street.addPlayer();
    expect(street.combat.arms.get(p.id)!.owned).toBe(LOADOUTS.zombies.owned);
  });

  it('sends each player their state through the codec', () => {
    const { room, id, buy } = setup({ cash: 10_000 });
    buy(item(Weapon.Molotov));
    const sent: GunStoreStateMessage[] = [];
    room.gunStore.flush([id], room.tick, (_, m) => sent.push(m));
    expect(sent).toHaveLength(1);
    const back = decode(encode(sent[0]!));
    expect(back).toEqual({ ...sent[0]!, type: MessageType.GunStoreState });
    // Unchanged: nothing more goes out.
    room.gunStore.flush([id], room.tick, (_, m) => sent.push(m));
    expect(sent).toHaveLength(1);
  });
});
