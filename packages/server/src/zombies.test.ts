import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, POLICE_LOOK, ZOMBIE_ALLIES, ZOMBIE_ALLY_HEALTH, ZOMBIE_ALLY_RESPAWN_TICKS, initPhysics, isBitingLook, isCrawlingLook, MAX_HEALTH, HitZone, severs, type ShotEvent, ZOMBIE_DAMAGE, ZOMBIE_LUNGE_TICKS, MessageType, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_LOOK, ZOMBIE_SPAWN_NEAR, ZOMBIE_WALKER_HEALTH, ZOMBIE_ZONE, type ZombieStateMessage } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

/** A Zombie Survival room with a player at the plaza (peds off, so only the infected are about). */
function setup(options: { police?: boolean } = {}) {
  const room = new Room(CITY, { peds: 0, mode: 'zombies', ...options });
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
  it('starts a countdown as soon as someone is in the room, then sends the infected', () => {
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
    // Left alone long enough, the horde gets them, officers or not (it takes a few waves).
    for (let i = 0; i < 30 * 300 && (mine().health ?? MAX_HEALTH) > 0; i++) room.step();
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
    const { room, player, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
    room.combat.hurt(player.id, 999, room.tick);
    run(2);
    expect(room.zombies.waves.phase).toBe('over');
    // The result screen, then a clean street; the player has respawned by then, so a new game counts down at once.
    run(30 * 11);
    expect(room.zombies.zombies.size).toBe(0);
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(mine().health).toBeGreaterThan(0);
  });

  it('a free-roam room never plays: no game starts and nobody is bitten, even at the plaza', () => {
    const room = new Room(CITY, { peds: 0 });
    const p = room.addPlayer();
    room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: ZOMBIE_ZONE.x, y: 0, z: ZOMBIE_ZONE.z, vx: 0, vz: 0, vehicle: 0 });
    for (let i = 0; i < ZOMBIE_COUNTDOWN_TICKS + 30 * 20; i++) room.step();
    expect(room.zombies.waves.phase).toBe('idle');
    expect(room.zombies.isPlaying(p.id)).toBe(false);
    expect(room.zombies.zombies.size).toBe(0);
    // Regression: it sent its idle state on join, and the client showed "the next game is starting" for good.
    const sent: number[] = [];
    room.zombies.join(p.id);
    room.zombies.flush(room.players.keys(), (id) => sent.push(id));
    expect(sent).toEqual([]);
  });

  it('everyone in the room plays; one who goes down sits out the rest of that game and plays the next', () => {
    const { room, player, run } = setup();
    const other = room.addPlayer();
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    expect(room.zombies.isPlaying(player.id)).toBe(true);
    expect(room.zombies.isPlaying(other.id)).toBe(true);
    room.combat.hurt(other.id, 999, room.tick);
    run(2);
    expect(room.zombies.isPlaying(other.id)).toBe(false);
    // Back on their feet (respawned) while the game goes on: still sitting out.
    room.sim.players.get(other.id)!.health = MAX_HEALTH;
    run(5);
    expect(room.zombies.isPlaying(other.id)).toBe(false);
    expect(room.zombies.waves.phase).not.toBe('over');
    // The game ends when the last player goes down; the next one takes everyone in.
    room.combat.hurt(player.id, 999, room.tick);
    for (let i = 0; i < 30 * 12 && room.zombies.waves.phase !== 'countdown'; i++) {
      room.step();
      for (const id of [player.id, other.id]) room.sim.players.get(id)!.health = MAX_HEALTH;
    }
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(room.zombies.isPlaying(player.id)).toBe(true);
    expect(room.zombies.isPlaying(other.id)).toBe(true);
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

  it('when the result screen ends, the next game starts on a clean street', () => {
    const { room, player, run, mine } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 60);
    expect(room.zombies.zombies.size).toBeGreaterThan(0);
    // Down, and straight back up: the player is there when the game resets.
    room.combat.hurt(player.id, 999, room.tick);
    run(2);
    expect(room.zombies.waves.phase).toBe('over');
    for (let i = 0; i < 30 * 12 && room.zombies.waves.phase === 'over'; i++) {
      room.step();
      mine().health = MAX_HEALTH;
    }
    run(3);
    expect(room.zombies.waves.phase).toBe('countdown');
    expect(room.zombies.zombies.size).toBe(0);
    expect(room.zombies.isPlaying(player.id)).toBe(true);
  });
  it('shooting in a zombie game is not phoned in to the police; the same shot in a free-roam room is', () => {
    // A witness stands 6 m from the shooter, who fires into the air. Zombie rooms run without police on the live
    // server; this one has them on so the guard in combat is what keeps the shot quiet.
    const shoot = (zombies: boolean) => {
      const room = new Room(CITY, { peds: 16, police: true, mode: zombies ? 'zombies' : 'free' });
      const a = room.addPlayer();
      room.police.sessions.get(a.id)!.enabled = true;
      const x = ZOMBIE_ZONE.x;
      const z = ZOMBIE_ZONE.z;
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

  it('police officers fight on the players\' side: they arrive with the game, show as officers, and nobody gets a star', () => {
    const { room, player, run } = setup({ police: true });
    run(1);
    expect(room.zombies.allies.size).toBe(ZOMBIE_ALLIES);
    const officers = room.snapshotPeds().filter((p) => p.look >= POLICE_LOOK && p.look < ZOMBIE_LOOK);
    expect(officers.length).toBe(ZOMBIE_ALLIES);
    // They make their way to the player, and shoot the infected as they come.
    run(ZOMBIE_COUNTDOWN_TICKS + 30 * 40);
    for (const a of room.zombies.allies.values()) expect(Math.hypot(a.x - ZOMBIE_ZONE.x, a.z - ZOMBIE_ZONE.z)).toBeLessThan(15);
    expect(room.zombies.waves.kills).toBeGreaterThan(0);
    expect(room.police.view(player.id, room.tick).stars).toBe(0);
    expect(room.police.officers.size).toBe(0);
  });

  it('an officer shoots the nearest of the infected and kills it, with shots everyone sees', () => {
    const { room, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    const ally = [...room.zombies.allies.values()][0]!;
    const z = [...room.zombies.zombies.values()][0]!;
    // One of the infected stands 8 m off the officer on the open plaza.
    ally.x = ZOMBIE_ZONE.x;
    ally.z = ZOMBIE_ZONE.z + 2;
    z.x = ally.x;
    z.z = ally.z + 8;
    room.combat.takeShots();
    let mine = 0;
    let last: ShotEvent | undefined;
    for (let i = 0; i < 30 * 20 && z.health > 0; i++) {
      // Hold it in place so the test is about the shooting.
      z.x = ally.x;
      z.z = ally.z + 8;
      room.step();
      for (const s of room.combat.takeShots()) {
        if (s.shooter === ally.id) mine++;
        // Any officer's (another may get the kill).
        if (s.target !== z.id) continue;
        // Every hit lands on a part of the body (gore reads it).
        expect(s.zone).toBeDefined();
        expect(s.head).toBe(s.zone === HitZone.Head);
        last = s;
      }
    }
    expect(z.health).toBe(0);
    expect(mine).toBeGreaterThan(0);
    // The killing round takes off whatever it hit, unless that was the torso.
    expect(last!.sever ?? false).toBe(severs(last!.zone!));
  });

  it('the infected bite officers too; one who falls is replaced a while later, and players can hit them', () => {
    const { room, run, put } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    // The player is far off; the officer is the nearest prey for the zombie beside them.
    put(ZOMBIE_ZONE.x, ZOMBIE_ZONE.z - 60);
    const ally = [...room.zombies.allies.values()][0]!;
    expect(room.zombies.targets().some((t) => t.id === ally.id)).toBe(true);
    expect(room.zombies.owns(ally.id)).toBe(true);
    const z = [...room.zombies.zombies.values()][0]!;
    for (let i = 0; i < 30 * 60 && ally.health > 0; i++) {
      z.x = ally.x;
      z.z = ally.z + 1;
      z.health = 50;
      ally.nextShot = room.tick + 100;
      room.step();
    }
    expect(ally.health).toBe(0);
    expect(room.zombies.isAlive(ally.id)).toBe(false);
    const standing = () => [...room.zombies.allies.values()].filter((a) => a.health > 0).length;
    expect(standing()).toBe(ZOMBIE_ALLIES - 1);
    run(ZOMBIE_ALLY_RESPAWN_TICKS + 2);
    expect(standing()).toBe(ZOMBIE_ALLIES);
    // A stray bullet hurts an officer (no crime: there are no police to call here).
    const other = [...room.zombies.allies.values()].find((a) => a.health > 0)!;
    room.combat.hurt(other.id, 10, room.tick, 1);
    expect(other.health).toBe(ZOMBIE_ALLY_HEALTH - 10);
  });

  it('a free-roam room has no allied officers', () => {
    const room = new Room(CITY, { peds: 0 });
    room.addPlayer();
    for (let i = 0; i < 60; i++) room.step();
    expect(room.zombies.allies.size).toBe(0);
  });
});
