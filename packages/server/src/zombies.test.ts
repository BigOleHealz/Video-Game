import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, initPhysics, isBitingLook, isCrawlingLook, MAX_HEALTH, ZOMBIE_DAMAGE, ZOMBIE_LUNGE_TICKS, MessageType, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_LOOK, ZOMBIE_SPAWN_NEAR, ZOMBIE_WALKER_HEALTH, ZOMBIE_ZONE, type ZombieStateMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A room with a player standing on the start marker (peds off, so only the infected are about). */
function setup(options: { police?: boolean } = {}) {
  const room = new Room(CITY, { peds: 0, ...options });
  const player = room.addPlayer();
  const put = (x: number, z: number): void => room.sim.setPlayer(player.id, { ...room.state(player.id)!, x, y: 0, z, vx: 0, vz: 0, vehicle: 0 });
  put(ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
  const run = (ticks: number): void => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  const mine = () => room.sim.players.get(player.id)!;
  return { room, player, put, run, mine };
}

describe('Zombie Survival in a Room', () => {
  it('starts a countdown when someone steps on the marker, then sends the infected', () => {
    const { room, player, run } = setup();
    expect(room.zombies.waves.phase).toBe('idle');
    run(1);
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(room.zombies.isPlaying(player.id)).toBe(true);
    expect(room.zombies.zombies.size).toBe(0);
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    expect(room.zombies.waves.phase).toBe('wave');
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
  });

  it('drops them in at a distance on the street, wearing an infected look on the pedestrian snapshot', () => {
    const { room, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 60);
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
    for (const z of room.zombies.zombies.values()) expect(Math.hypot(z.x - mine().x, z.z - mine().z)).toBeGreaterThanOrEqual(ZOMBIE_SPAWN_NEAR - 1);
    const seen = room.snapshotPeds().filter((p) => p.look >= ZOMBIE_LOOK);
    expect(seen.length).toBe(room.zombies.zombies.size);
    expect(seen.every((p) => p.health === ZOMBIE_WALKER_HEALTH)).toBe(true);
  });

  it('they come for the player and bite, and a player who stays put goes down', () => {
    const { room, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    const gap = () => Math.min(...[...room.zombies.zombies.values()].map((z) => Math.hypot(z.x - mine().x, z.z - mine().z)));
    const start = gap();
    run(30 * 8);
    expect(gap()).toBeLessThan(start);
    // Left alone long enough, the horde gets them.
    for (let i = 0; i < 30 * 90 && (mine().health ?? MAX_HEALTH) > 0; i++) room.step();
    expect(mine().health ?? 1).toBeLessThanOrEqual(0);
  });

  it('a kill counts, costs the killer no heat, and a wave cleared pays the player who is still up', () => {
    const { room, player, run, mine } = setup({ police: true });
    room.police.sessions.get(player.id)!.enabled = true;
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const before = room.economy.cash(player.id);
    for (let guard = 0; guard < 4000 && room.zombies.waves.phase !== 'breather'; guard++) {
      room.step();
      // Keep the player healthy and kill whatever has spawned, credited to the player.
      mine().health = MAX_HEALTH;
      for (const z of room.zombies.zombies.values()) if (z.health > 0) room.combat.hurt(z.id, 999, room.tick, player.id);
    }
    expect(room.zombies.waves.phase).toBe('breather');
    expect(room.zombies.waves.kills).toBeGreaterThan(0);
    expect(room.police.heat(player.id)).toBe(0);
    expect(room.economy.cash(player.id)).toBeGreaterThan(before);
  });

  it('a car or blast knocks one down without killing the game, and the dead stay on the snapshot as bodies, then go', () => {
    const { room, player, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const z = [...room.zombies.zombies.values()][0]!;
    room.combat.hurt(z.id, 999, room.tick, player.id);
    expect(room.zombies.isAlive(z.id)).toBe(false);
    expect(room.snapshotPeds().find((p) => p.id === z.id)?.health).toBe(0);
    run(30 * 7);
    expect(room.zombies.zombies.has(z.id)).toBe(false);
  });

  it('is over when the player is down, records the game, then clears the street for the next one', () => {
    const { room, player, run, mine, put } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
    room.combat.hurt(player.id, 999, room.tick);
    run(2);
    expect(room.zombies.waves.phase).toBe('over');
    run(30 * 11);
    expect(room.zombies.waves.phase).toBe('idle');
    expect(room.zombies.zombies.size).toBe(0);
    // Back on the marker, alive again: a new game.
    mine().health = MAX_HEALTH;
    put(ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    run(2);
    expect(room.zombies.waves.phase).toBe('countdown');
  });

  it('players who are not in the game are left alone', () => {
    const { room, run } = setup();
    const bystander = room.addPlayer();
    room.sim.setPlayer(bystander.id, { ...room.state(bystander.id)!, x: -40, y: 0, z: -216, vx: 0, vz: 0, vehicle: 0 });
    run(ZOMBIE_COUNTDOWN_TICKS + 30 * 20);
    expect(room.zombies.isPlaying(bystander.id)).toBe(false);
    expect(room.sim.players.get(bystander.id)!.health ?? MAX_HEALTH).toBe(MAX_HEALTH);
  });

  it('tells a newcomer the state once, and everyone when it changes; rooms are separate', () => {
    const { room, player, run } = setup();
    const other = new Room(CITY, { peds: 0 });
    const sent: { id: number; m: ZombieStateMessage }[] = [];
    const send = (id: number, m: ZombieStateMessage): void => void sent.push({ id, m });
    room.zombies.flush(room.players.keys(), send);
    expect(sent.map((s) => s.id)).toEqual([player.id]);
    expect(sent[0]!.m.type).toBe(MessageType.ZombieState);
    sent.length = 0;
    room.zombies.flush(room.players.keys(), send);
    expect(sent).toEqual([]);
    run(1);
    room.zombies.flush(room.players.keys(), send);
    expect(sent[0]!.m.phase).toBe('countdown');
    expect(sent[0]!.m.joined).toBe(true);
    expect(other.zombies.waves.phase).toBe('idle');
  });

  it('a zombie hurt badly drops and crawls, slower, and shows it on its look; a healthy one does not', () => {
    const { room, player, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 60);
    const [a, b] = [...room.zombies.zombies.values()];
    expect(isCrawlingLook(room.snapshotPeds().find((p) => p.id === a!.id)!.look)).toBe(false);
    room.combat.hurt(a!.id, a!.maxHealth * 0.7, room.tick, player.id);
    expect(room.zombies.isAlive(a!.id)).toBe(true);
    expect(a!.crawling).toBe(true);
    const seen = room.snapshotPeds();
    expect(isCrawlingLook(seen.find((p) => p.id === a!.id)!.look)).toBe(true);
    expect(isCrawlingLook(seen.find((p) => p.id === b!.id)!.look)).toBe(false);
    // A light hit leaves it on its feet.
    room.combat.hurt(b!.id, 1, room.tick, player.id);
    expect(b!.crawling).toBe(false);
  });

  it('a bite is a lunge you can see coming: it shows first, then lands for its damage', () => {
    const { room, player, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const z = [...room.zombies.zombies.values()][0]!;
    // Stand the zombie next to the player and hold it still.
    Object.assign(z, { x: mine().x + 0.8, z: mine().z, nextBite: 0, biteAt: 0 });
    mine().health = MAX_HEALTH;
    run(1);
    expect(z.biteAt).toBeGreaterThan(0);
    expect(isBitingLook(room.snapshotPeds().find((p) => p.id === z.id)!.look)).toBe(true);
    const before = mine().health!;
    run(ZOMBIE_LUNGE_TICKS - 2);
    expect(mine().health).toBe(before);
    run(4);
    expect(mine().health).toBeLessThanOrEqual(before - ZOMBIE_DAMAGE + 1);
    expect(isBitingLook(room.snapshotPeds().find((p) => p.id === z.id)!.look)).toBe(false);
    expect(player.id).toBeGreaterThan(0);
  });

  it('a player still on the marker when the result screen ends starts the next game on a clean street', () => {
    const { room, player, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 60);
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
    // Down, and straight back up on the marker: the player is there when the game resets.
    room.combat.hurt(player.id, 999, room.tick);
    run(2);
    expect(room.zombies.waves.phase).toBe('over');
    for (let i = 0; i < 30 * 12 && room.zombies.waves.phase === 'over'; i++) {
      room.step();
      mine().health = MAX_HEALTH;
      room.sim.setPlayer(player.id, { ...room.state(player.id)!, x: ZOMBIE_ZONE.x, z: ZOMBIE_ZONE.z, vehicle: 0 });
    }
    run(3);
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(room.zombies.zombies.size).toBe(0);
    expect(room.zombies.isPlaying(player.id)).toBe(true);
  });
  it('shooting in a zombie game is not phoned in to the police; the same shot off the marker is', () => {
    // A witness stands 6 m from the shooter, who fires into the air.
    const shoot = (onMarker: boolean) => {
      const room = new Room(CITY, { peds: 16, police: true });
      const a = room.addPlayer();
      room.police.sessions.get(a.id)!.enabled = true;
      const x = ZOMBIE_ZONE.x;
      const z = onMarker ? ZOMBIE_ZONE.z : ZOMBIE_ZONE.z + 12;
      room.sim.setPlayer(a.id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      for (let i = 0; i < 30; i++) room.step();
      const witness = [...room.peds.peds.values()][0]!;
      witness.x = x + 6;
      witness.z = z;
      room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 1.2, view: room.tick, buttons: Buttons.Fire }]);
      room.step();
      room.receiveInputs(a.id, [{ seq: 2, moveX: 0, moveZ: 0, yaw: 0, pitch: 1.2, view: room.tick, buttons: 0 }]);
      const callers = room.peds.callers();
      for (let i = 0; i < 30 * 8; i++) room.step();
      return { playing: room.zombies.isPlaying(a.id), callers, stars: room.police.view(a.id, room.tick).stars };
    };
    const off = shoot(false);
    expect(off.playing).toBe(false);
    expect(off.callers.length).toBe(1);
    expect(off.stars).toBe(1);
    const on = shoot(true);
    expect(on.playing).toBe(true);
    expect(on.callers).toEqual([]);
    expect(on.stars).toBe(0);
  });
});

