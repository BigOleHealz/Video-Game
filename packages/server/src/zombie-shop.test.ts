import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, CRATE_ROLL_TICKS, initPhysics, MAX_HEALTH, MessageType, reserveFull, reserveStart, Weapon, WEAPONS, weaponBit, ZOMBIE_ARMOR_MAX, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_DAMAGE, ZOMBIE_HIT_POINTS, ZOMBIE_KILL_POINTS, ZOMBIE_SHOP, ZOMBIE_ZONE, ZombieNotice, catchUpPoints, crateRoll, createRng, LOADOUTS, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup(options: { armory?: 'testing' | 'street' } = {}) {
  const room = new Room(CITY, { peds: 0, mode: 'zombies', ...options });
  const player = room.addPlayer();
  const put = (x: number, z: number): void => room.sim.setPlayer(player.id, { ...room.state(player.id)!, x, y: 0, z, vx: 0, vz: 0, vehicle: 0 });
  put(ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  const arms = () => room.combat.arms.get(player.id)!;
  const spot = (pred: (s: (typeof ZOMBIE_SHOP)[number]) => boolean): number => ZOMBIE_SHOP.findIndex(pred);
  const goTo = (i: number): void => put(ZOMBIE_SHOP[i]!.x, ZOMBIE_SHOP[i]!.z);
  return { room, player, put, run, arms, spot, goTo };
}

const input = (seq: number, buttons: number): InputCommand => ({ seq, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, buttons }) as InputCommand;

describe('Zombie Survival progression', () => {
  it('starts everyone with the sidearm and a bat, whatever the server armory, and Free Roam keeps its armory', () => {
    for (const armory of ['testing', 'street'] as const) {
      const { arms } = setup({ armory });
      expect(arms().owned).toBe(LOADOUTS.zombies.owned);
      expect(arms().weapon).toBe(Weapon.Sidearm);
      expect(arms().reserve?.[Weapon.Sidearm]).toBe(reserveStart(Weapon.Sidearm));
    }
    const free = new Room(CITY, { peds: 0, armory: 'testing' });
    const p = free.addPlayer();
    expect(free.combat.arms.get(p.id)!.owned).toBe(LOADOUTS.testing.owned);
    // Free Roam's testing kit reloads free (only the gun store's stock outside the kit has finite spare rounds).
    expect(free.combat.finite(Weapon.Carbine)).toBe(false);
    expect(free.combat.finite(Weapon.Sidearm)).toBe(false);
    // No free guns lying about in a zombie room.
    expect(setup().room.pickups.list().length).toBe(0);
  });

  it('pays points per hit and a bonus by how the kill was made', () => {
    const { room, player, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    const [a, b] = [...room.zombies.zombies.values()];
    room.combat.hurt(a!.id, 5, room.tick, player.id, 'body');
    expect(room.zombies.points(player.id)).toBe(ZOMBIE_HIT_POINTS);
    room.combat.hurt(a!.id, 999, room.tick, player.id, 'head');
    expect(room.zombies.points(player.id)).toBe(2 * ZOMBIE_HIT_POINTS + ZOMBIE_KILL_POINTS.head);
    // Killed by someone else (an officer, nobody): nothing for the player.
    room.combat.hurt(b!.id, 999, room.tick, 0);
    expect(room.zombies.points(player.id)).toBe(2 * ZOMBIE_HIT_POINTS + ZOMBIE_KILL_POINTS.head);
  });

  it('reloads draw on finite spare rounds: dry, the gun only clicks', () => {
    const { room, player, run, arms } = setup();
    run(2);
    arms().reserve![Weapon.Sidearm] = 5;
    arms().ammo[Weapon.Sidearm] = 0;
    room.combat.input(player.id, input(1, Buttons.Reload), room.tick);
    run(WEAPONS[Weapon.Sidearm]!.reloadTicks + 2);
    expect(arms().ammo[Weapon.Sidearm]).toBe(5);
    expect(arms().reserve![Weapon.Sidearm]).toBe(0);
    arms().ammo[Weapon.Sidearm] = 0;
    room.combat.input(player.id, input(2, Buttons.Reload), room.tick);
    expect(arms().reloadUntil).toBe(0);
  });

  it('a wall buy sells its gun for points, then its ammo at half price; short of points it says so', () => {
    const { room, player, run, arms, spot, goTo } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    const shotgun = spot((s) => s.weapon === Weapon.Shotgun);
    goTo(shotgun);
    expect(room.zombies.buy(player.id, shotgun, room.tick)).toBe(false);
    expect(room.zombies.stateFor(player.id).notice).toBe(ZombieNotice.Poor);
    (room.zombies as unknown as { purse(id: number): { points: number } }).purse(player.id).points = 1000;
    expect(room.zombies.buy(player.id, shotgun, room.tick)).toBe(true);
    expect(arms().owned & weaponBit(Weapon.Shotgun)).toBeTruthy();
    expect(arms().weapon).toBe(Weapon.Shotgun);
    expect(room.zombies.points(player.id)).toBe(500);
    // Full of ammo: no sale. Spent some: half price.
    expect(room.zombies.buy(player.id, shotgun, room.tick)).toBe(false);
    expect(room.zombies.stateFor(player.id).notice).toBe(ZombieNotice.AmmoFull);
    arms().reserve![Weapon.Shotgun] = 3;
    expect(room.zombies.buy(player.id, shotgun, room.tick)).toBe(true);
    expect(arms().reserve![Weapon.Shotgun]).toBe(reserveFull(Weapon.Shotgun));
    expect(room.zombies.points(player.id)).toBe(250);
    // Out of reach: refused without a word.
    room.sim.setPlayer(player.id, { ...room.state(player.id)!, x: ZOMBIE_ZONE.x, z: ZOMBIE_ZONE.z });
    expect(room.zombies.buy(player.id, shotgun, room.tick)).toBe(false);
  });

  it('armor soaks zombie bites before health, and a bought gun is lost when you go down', () => {
    const { room, player, run, arms, spot, goTo } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    const armor = spot((s) => s.kind === 'armor');
    goTo(armor);
    const purse = (room.zombies as unknown as { purse(id: number): { points: number } }).purse(player.id);
    purse.points = 5000;
    expect(room.zombies.buy(player.id, armor, room.tick)).toBe(true);
    expect(room.zombies.armor(player.id)).toBe(ZOMBIE_ARMOR_MAX);
    (room.zombies as unknown as { bite(t: object, tick: number): void }).bite({ id: player.id, x: 0, y: 0, z: 0, vehicle: false, kind: 'player' }, room.tick);
    expect(room.zombies.armor(player.id)).toBe(ZOMBIE_ARMOR_MAX - ZOMBIE_DAMAGE);
    expect(room.sim.players.get(player.id)!.health).toBe(MAX_HEALTH);
    const carbine = spot((s) => s.weapon === Weapon.Carbine);
    goTo(carbine);
    expect(room.zombies.buy(player.id, carbine, room.tick)).toBe(true);
    room.combat.hurt(player.id, 999, room.tick);
    expect(arms().owned & weaponBit(Weapon.Carbine)).toBe(0);
  });

  it('the mystery crate rolls a gun you lack and hands it over once the roll settles', () => {
    const { room, player, run, arms, spot, goTo } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    const crate = spot((s) => s.kind === 'crate');
    goTo(crate);
    (room.zombies as unknown as { purse(id: number): { points: number } }).purse(player.id).points = 2000;
    const before = arms().owned;
    expect(room.zombies.buy(player.id, crate, room.tick)).toBe(true);
    const roll = room.zombies.stateFor(player.id).roll;
    expect(roll.weapon).toBeGreaterThanOrEqual(0);
    expect(before & weaponBit(roll.weapon)).toBe(0);
    // One roll at a time.
    expect(room.zombies.buy(player.id, crate, room.tick)).toBe(false);
    run(CRATE_ROLL_TICKS + 1);
    expect(arms().owned & weaponBit(roll.weapon)).toBeTruthy();
  });

  it('crate rolls skip guns already carried; late joiners get half the median', () => {
    const rng = createRng(4);
    const all = weaponBit(Weapon.Shotgun) | weaponBit(Weapon.Carbine) | weaponBit(Weapon.Rifle) | weaponBit(Weapon.Flamethrower) | weaponBit(Weapon.Smg) | weaponBit(Weapon.Lmg);
    for (let i = 0; i < 50; i++) expect(crateRoll(rng, all)).toBe(Weapon.Launcher);
    expect(crateRoll(rng, all | weaponBit(Weapon.Launcher))).toBe(-1);
    expect(catchUpPoints([])).toBe(0);
    expect(catchUpPoints([1000, 3000, 2600])).toBe(1300);
  });

  it('sends the player their points, armor and spare rounds', () => {
    const { room, player, run } = setup();
    const sent: { id: number; m: ReturnType<Room['zombies']['stateFor']> }[] = [];
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    room.zombies.flush([player.id], (id, m) => sent.push({ id, m }));
    const last = sent.at(-1)!.m;
    expect(last.type).toBe(MessageType.ZombieState);
    expect(last.reserve).toContainEqual({ weapon: Weapon.Sidearm, rounds: reserveStart(Weapon.Sidearm) });
    sent.length = 0;
    room.zombies.flush([player.id], (id, m) => sent.push({ id, m }));
    expect(sent.length).toBe(0);
    room.combat.arms.get(player.id)!.reserve![Weapon.Sidearm] = 10;
    room.zombies.flush([player.id], (id, m) => sent.push({ id, m }));
    expect(sent.length).toBe(1);
  });

  it('shows a player their starting points before they buy anything, and a late joiner gets a catch-up start', () => {
    const room = new Room(CITY, { peds: 0, mode: 'zombies', zombieStartPoints: 2000 });
    const a = room.addPlayer();
    room.step();
    expect(room.zombies.stateFor(a.id).points).toBe(2000);
    for (let i = 0; i < ZOMBIE_COUNTDOWN_TICKS + 2; i++) room.step();
    expect(room.zombies.waves.phase).toBe('wave');
    const b = room.addPlayer();
    room.step();
    expect(room.zombies.isPlaying(b.id)).toBe(true);
    expect(room.zombies.points(b.id)).toBe(2000);
  });
});
