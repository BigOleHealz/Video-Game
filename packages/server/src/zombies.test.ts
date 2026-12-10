import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, CITY, reserveFull, reserveStart, Weapon, POLICE_LOOK, ZOMBIE_ALLIES, ZOMBIE_CAP, zombieTurnBudget, ZOMBIE_DESPAWN_FAR, ZOMBIE_PLAYER_RISE_TICKS, ZOMBIE_TURN_TICKS, ZOMBIE_ALLY_HEALTH, ZOMBIE_ALLY_RESPAWN_TICKS, initPhysics, MAX_HEALTH, HitZone, severs, type ShotEvent, ZOMBIE_POLICE_BODY, zombieBody, ZOMBIE_DAMAGE, ZOMBIE_LUNGE_TICKS, MessageType, ZOMBIE_COUNTDOWN_TICKS, ZOMBIE_LOOK, ZOMBIE_SPAWN_NEAR, ZOMBIE_RUNNER_HEALTH, ZOMBIE_WALKER_HEALTH, ZOMBIE_ZONE, type ZombieStateMessage } from '@game/shared';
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
    // Each at its own full health, walker or runner (which one a wave's first draws depends on the seeded rolls).
    expect(seen.every((p) => p.health === room.zombies.zombies.get(p.id)?.maxHealth)).toBe(true);
    expect(seen.every((p) => p.health === ZOMBIE_WALKER_HEALTH || p.health === ZOMBIE_RUNNER_HEALTH)).toBe(true);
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

  it('a kill counts, costs the killer no heat, and pays points (never cash), with a team bonus for the wave', () => {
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
    expect(room.economy.cash(player.id)).toBe(before);
    expect(room.zombies.points(player.id)).toBeGreaterThan(0);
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
    expect(room.snapshotPeds().find((p) => p.id === a!.id)!.crawl).toBe(false);
    room.combat.hurt(a!.id, a!.maxHealth * 0.7, room.tick, player.id);
    expect(room.zombies.isAlive(a!.id)).toBe(true);
    expect(a!.crawling).toBe(true);
    const seen = room.snapshotPeds();
    expect(seen.find((p) => p.id === a!.id)!.crawl).toBe(true);
    expect(seen.find((p) => p.id === b!.id)!.crawl).toBe(false);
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
    expect(room.snapshotPeds().find((p) => p.id === z.id)!.bite).toBe(true);
    const before = mine().health!;
    run(ZOMBIE_LUNGE_TICKS - 2);
    expect(mine().health).toBe(before);
    run(4);
    expect(mine().health).toBeLessThanOrEqual(before - ZOMBIE_DAMAGE + 1);
    expect(room.snapshotPeds().find((p) => p.id === z.id)!.bite).toBe(false);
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
  it('gunfire at the infected is never phoned in; the same shot with none about, or into a pedestrian, is', () => {
    // A witness stands 6 m from the shooter. Zombie rooms run the city's police like free roam now.
    const shoot = (opts: { mode: 'zombies' | 'free'; zombieAt?: number; atPed?: boolean }) => {
      const room = new Room(CITY, { peds: 16, police: true, mode: opts.mode });
      const a = room.addPlayer();
      const x = ZOMBIE_ZONE.x;
      const z = ZOMBIE_ZONE.z;
      room.sim.setPlayer(a.id, { x, y: 0, z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
      for (let i = 0; i < (opts.zombieAt === undefined ? 30 : ZOMBIE_COUNTDOWN_TICKS + 30); i++) room.step();
      const peds = [...room.peds.peds.values()];
      const near = peds[0]!;
      near.x = x + 6;
      near.z = z;
      let pitch = 1.2;
      if (opts.atPed) {
        // A second pedestrian straight ahead (north) at chest height: the round hits them.
        room.peds.post(x + 0.55, z - 4, 0, 0);
        pitch = 0;
      }
      if (opts.zombieAt !== undefined) {
        for (const zb of room.zombies.zombies.values()) zb.health = 0;
        const zb = [...room.zombies.zombies.values()][0]!;
        Object.assign(zb, { health: 50, x: x + opts.zombieAt, z: z + 5 });
        room.step();
      }
      // Whether the shot is reported to the witnesses (who then phone it in, if one sees it).
      let reported = 0;
      const witness = room.peds.witness.bind(room.peds);
      room.peds.witness = (...args) => {
        reported++;
        witness(...args);
      };
      room.receiveInputs(a.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch, view: room.tick, buttons: Buttons.Fire }]);
      room.step();
      room.receiveInputs(a.id, [{ seq: 2, moveX: 0, moveZ: 0, yaw: 0, pitch, view: room.tick, buttons: 0 }]);
      return { callers: room.peds.callers(), reported, playing: room.zombies.isPlaying(a.id) };
    };
    expect(shoot({ mode: 'free' }).callers.length).toBe(1);
    // In a zombie game with the infected 10 m off, a shot that hits nobody is someone fighting them off.
    const fighting = shoot({ mode: 'zombies', zombieAt: 10 });
    expect(fighting.playing).toBe(true);
    expect(fighting.callers).toEqual([]);
    expect(fighting.reported).toBe(0);
    // With none about (the countdown), gunfire is gunfire, as in free roam.
    expect(shoot({ mode: 'zombies' }).callers.length).toBe(1);
    // And a round into a pedestrian is phoned in even with the infected close by.
    expect(shoot({ mode: 'zombies', zombieAt: 10, atPed: true }).reported).toBe(1);
  });

  it('the city goes on in a zombie room: the wanted switch works, and killing the infected costs no heat', () => {
    const { room, player, run } = setup({ police: true });
    expect(room.police.sessions.get(player.id)!.enabled).toBe(true);
    room.receiveInputs(player.id, [{ seq: 1, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, view: room.tick, buttons: Buttons.Police }]);
    run(1);
    expect(room.police.sessions.get(player.id)!.enabled).toBe(false);
    room.receiveInputs(player.id, [{ seq: 2, moveX: 0, moveZ: 0, yaw: 0, pitch: 0, view: room.tick, buttons: Buttons.Police }]);
    run(ZOMBIE_COUNTDOWN_TICKS + 30);
    expect(room.police.sessions.get(player.id)!.enabled).toBe(true);
    for (const z of room.zombies.zombies.values()) room.combat.hurt(z.id, 999, room.tick, player.id);
    run(2);
    expect(room.police.heat(player.id)).toBe(0);
    // Killing an officer on outbreak duty is a crime like any officer.
    const ally = [...room.zombies.allies.values()][0]!;
    room.combat.hurt(ally.id, 999, room.tick, player.id);
    expect(room.police.heat(player.id)).toBeGreaterThan(0);
  });

  it('police officers on outbreak duty arrive with the game, show as officers, and shoot the infected', () => {
    const { room, player, run } = setup({ police: true });
    run(1);
    expect(room.zombies.allies.size).toBe(ZOMBIE_ALLIES);
    const officers = room.snapshotPeds().filter((p) => p.look >= POLICE_LOOK && p.look < ZOMBIE_LOOK);
    expect(officers.length).toBe(ZOMBIE_ALLIES);
    // They patrol near the player (not on their heels) and go after the infected as they come.
    run(ZOMBIE_COUNTDOWN_TICKS + 30 * 40);
    for (const a of room.zombies.allies.values()) if (a.health > 0) expect(Math.hypot(a.x - ZOMBIE_ZONE.x, a.z - ZOMBIE_ZONE.z)).toBeLessThan(60);
    expect(room.zombies.waves.kills).toBeGreaterThan(0);
    expect(room.police.view(player.id, room.tick).stars).toBe(0);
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

  it('an officer on duty who is bitten falls and rises as one of the infected, and another is sent a while later', () => {
    const { room, run, put } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 2);
    // The player is far off; the officer is the nearest prey for the zombie beside them.
    put(ZOMBIE_ZONE.x, ZOMBIE_ZONE.z - 60);
    const ally = [...room.zombies.allies.values()][0]!;
    expect(room.zombies.targets().some((t) => t.id === ally.id)).toBe(true);
    const z = [...room.zombies.zombies.values()][0]!;
    for (let i = 0; i < 30 * 10 && room.zombies.isAlly(ally.id); i++) {
      z.x = ally.x;
      z.z = ally.z + 1;
      ally.nextShot = room.tick + 100;
      room.step();
    }
    expect(room.zombies.isAlly(ally.id)).toBe(false);
    expect(room.zombies.isZombie(ally.id)).toBe(true);
    // Lying there in uniform while they turn, then up as one of the infected.
    const seen = () => room.snapshotPeds().find((p) => p.id === ally.id)!;
    expect(seen().look).toBeGreaterThanOrEqual(POLICE_LOOK);
    expect(seen().look).toBeLessThan(ZOMBIE_LOOK);
    expect(seen().down).toBe(true);
    const uniform = seen().look;
    run(ZOMBIE_TURN_TICKS + 2);
    expect(seen().look).toBeGreaterThanOrEqual(ZOMBIE_LOOK);
    expect(zombieBody(seen().look)).toBe(ZOMBIE_POLICE_BODY + (uniform - POLICE_LOOK));
    expect(seen().down).toBe(false);
    // A replacement is sent (others may have been bitten meanwhile: the risen officer goes for them too).
    const first = new Set(room.zombies.allies.keys());
    run(ZOMBIE_ALLY_RESPAWN_TICKS);
    expect([...room.zombies.allies.keys()].some((id) => !first.has(id))).toBe(true);
    const other = [...room.zombies.allies.values()].find((a) => a.health > 0)!;
    room.combat.hurt(other.id, 10, room.tick);
    expect(other.health).toBe(ZOMBIE_ALLY_HEALTH - 10);
  });

  it('a pedestrian near one of the infected is bitten, falls in their own clothes, and rises as one of them', () => {
    const room = new Room(CITY, { peds: 8, mode: 'zombies' });
    const p = room.addPlayer();
    put2(room, p.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    for (let i = 0; i < ZOMBIE_COUNTDOWN_TICKS + 5; i++) room.step();

    const z = [...room.zombies.zombies.values()][0]!;
    const ped = [...room.peds.peds.values()].find((q) => !q.posted)!;
    const look = ped.look;
    // The player stands 25 m off the pedestrian (near enough that the infected aren't let go).
    put2(room, p.id, ped.x, ped.z + 25);
    // The pedestrian is 3 m off, the player 80 m: the zombie goes for the pedestrian.
    Object.assign(z, { x: ped.x + 3, z: ped.z, y: ped.y });
    for (let i = 0; i < 30 * 6 && room.peds.isPed(ped.id); i++) {
      ped.speed = 0;
      ped.fleeUntil = 0;
      ped.cowerUntil = 0;
      calm(room);
      room.step();
    }
    expect(room.peds.isPed(ped.id)).toBe(false);
    expect(room.zombies.isZombie(ped.id)).toBe(true);
    const seen = () => room.snapshotPeds().filter((q) => q.id === ped.id);
    expect(seen().length).toBe(1);
    expect(seen()[0]!.look).toBe(look);
    expect(seen()[0]!.down).toBe(true);
    run(room, ZOMBIE_TURN_TICKS + 2);
    expect(seen()[0]!.look).toBeGreaterThanOrEqual(ZOMBIE_LOOK);
    // Wearing their own body, so a player who first sees them now draws the same person.
    expect(zombieBody(seen()[0]!.look)).toBe(look);
    expect(seen()[0]!.health).toBeGreaterThan(0);
    // Killing what they became is no crime.
    room.combat.hurt(ped.id, 999, room.tick, p.id);
    expect(room.police.heat(p.id)).toBe(0);
  });

  it('pedestrians run from the infected', () => {
    const room = new Room(CITY, { peds: 8, mode: 'zombies' });
    const p = room.addPlayer();
    room.sim.setPlayer(p.id, { ...room.state(p.id)!, x: ZOMBIE_ZONE.x, y: 0, z: ZOMBIE_ZONE.z, vx: 0, vz: 0, vehicle: 0 });
    for (let i = 0; i < ZOMBIE_COUNTDOWN_TICKS + 5; i++) room.step();
    const z = [...room.zombies.zombies.values()][0]!;
    const ped = [...room.peds.peds.values()].find((q) => !q.posted)!;
    put2(room, p.id, ped.x, ped.z + 25);
    Object.assign(z, { x: ped.x + 6, z: ped.z });
    for (let i = 0; i < 16; i++) {
      calm(room);
      room.step();
    }
    expect(ped.fleeUntil).toBeGreaterThan(room.tick);
  });

  it('a police officer after a suspect turns their gun on one of the infected that comes close', () => {
    const { room, player, run, mine } = setup({ police: true });
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    for (const a of room.zombies.allies.values()) a.health = 0;
    room.police.record(player.id, 'officer', room.tick);
    const id = room.police.deploy(player.id, mine().x + 10, mine().z, 0, room.tick);
    const officer = room.police.officers.get(id)!;
    const z = [...room.zombies.zombies.values()][0]!;
    room.combat.takeShots();
    const shots: number[] = [];
    for (let i = 0; i < 30 * 15 && z.health > 0; i++) {
      Object.assign(z, { x: officer.x, z: officer.z + 6, nextBite: room.tick + 99 });
      mine().health = MAX_HEALTH;
      // The allies hold their fire all the way: their replacements walk in from a random street corner, and one that
      // arrived early could drop the infected before the officer has turned (where they come in from moves whenever the
      // city's streets do).
      for (const a of room.zombies.allies.values()) a.nextShot = room.tick + 999;
      room.step();
      for (const s of room.combat.takeShots()) if (s.shooter === id) shots.push(s.target);
    }
    expect(z.health).toBe(0);
    expect(shots.length).toBeGreaterThan(0);
    expect(shots.every((t) => t === z.id || t === 0)).toBe(true);
  });

  it('a police officer bitten turns too', () => {
    const { room, player, run, mine } = setup({ police: true });
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    room.police.record(player.id, 'officer', room.tick);
    put2(room, player.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z - 70);
    const id = room.police.deploy(player.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z, 0, room.tick);
    const officer = room.police.officers.get(id)!;
    const z = [...room.zombies.zombies.values()][0]!;
    for (let i = 0; i < 30 * 6 && room.police.isOfficer(id); i++) {
      Object.assign(z, { x: officer.x + 1, z: officer.z });
      officer.nextShot = room.tick + 99;
      mine().health = MAX_HEALTH;
      room.step();
    }
    expect(room.police.isOfficer(id)).toBe(false);
    expect(room.zombies.isZombie(id)).toBe(true);
    expect(room.snapshotPeds().filter((q) => q.id === id).length).toBe(1);
  });

  it('at the cap a bite mauls instead of turning, so the outbreak never outgrows the server', () => {
    const room = new Room(CITY, { peds: 8, mode: 'zombies' });
    const p = room.addPlayer();
    put2(room, p.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    for (let i = 0; i < ZOMBIE_COUNTDOWN_TICKS + 5; i++) room.step();

    const living = () => [...room.zombies.zombies.values()].filter((z) => z.health > 0).length;
    // Fill the street to the cap with risen bodies held lying down out of the way.
    const ped = [...room.peds.peds.values()].find((q) => !q.posted)!;
    put2(room, p.id, ped.x, ped.z + 25);
    const z = [...room.zombies.zombies.values()][0]!;
    const filler = { ...z };
    for (let i = 0; living() < ZOMBIE_CAP && i < 100; i++) room.zombies.zombies.set(0xe000 + i, { ...filler, id: 0xe000 + i, x: ped.x + 50, z: ped.z + 50, downUntil: room.tick + 9999 });
    // The cap holds through a stretch of the game; the bite only hurts.
    Object.assign(z, { x: ped.x + 1, z: ped.z, y: ped.y });
    for (let i = 0; i < 30 * 3 && ped.health === 40; i++) {
      ped.speed = 0;
      ped.fleeUntil = 0;
      ped.cowerUntil = 0;
      Object.assign(z, { x: ped.x + 1, z: ped.z });
      calm(room);
      room.step();
    }
    expect(room.peds.isPed(ped.id)).toBe(true);
    expect(ped.health).toBeLessThan(40);
    expect(living()).toBeLessThanOrEqual(ZOMBIE_CAP);
  });

  it('once a wave has turned its share of bystanders, a bite mauls instead of turning, and the next wave has a fresh share', () => {
    const room = new Room(CITY, { peds: 8, mode: 'zombies' });
    const p = room.addPlayer();
    put2(room, p.id, ZOMBIE_ZONE.x, ZOMBIE_ZONE.z);
    for (let i = 0; i < ZOMBIE_COUNTDOWN_TICKS + 5; i++) room.step();
    const budget = zombieTurnBudget(1);
    expect(budget).toBeGreaterThanOrEqual(2);
    expect(budget).toBeLessThan(8);
    const ped = [...room.peds.peds.values()].find((q) => !q.posted)!;
    put2(room, p.id, ped.x, ped.z + 25);
    const z = [...room.zombies.zombies.values()][0]!;
    // The wave's share is already used up.
    (room.zombies as unknown as { turned: { wave: number; count: number } }).turned = { wave: 1, count: budget };
    Object.assign(z, { x: ped.x + 1, z: ped.z, y: ped.y });
    for (let i = 0; i < 30 * 3 && ped.health === 40; i++) {
      ped.speed = 0;
      ped.fleeUntil = 0;
      ped.cowerUntil = 0;
      Object.assign(z, { x: ped.x + 1, z: ped.z });
      calm(room);
      room.step();
    }
    expect(room.peds.isPed(ped.id)).toBe(true);
    expect(ped.health).toBeLessThan(40);
    expect(room.zombies.isZombie(ped.id)).toBe(false);
    // A later wave turns again.
    expect(zombieTurnBudget(5)).toBeGreaterThan(budget);
  });

  it('has no beach club party at the spawn, where a free-roam room has one', () => {
    expect(new Room(CITY, { peds: 0, mode: 'zombies' }).beachClub).toBeNull();
    expect(new Room(CITY, { peds: 0, mode: 'free' }).beachClub).not.toBeNull();
  });

  it('a player the infected kill rises as one of them where they fell, once their body goes', () => {
    const { room, run, mine } = setup();
    const other = room.addPlayer();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const z = [...room.zombies.zombies.values()][0]!;
    mine().health = 1;
    const at = { x: mine().x, z: mine().z };
    for (let i = 0; i < 30 * 3 && mine().health! > 0; i++) {
      Object.assign(z, { x: mine().x + 0.8, z: mine().z });
      room.step();
    }
    expect(mine().health).toBeLessThanOrEqual(0);
    const before = new Set(room.zombies.zombies.keys());
    run(ZOMBIE_PLAYER_RISE_TICKS + 2);
    // Waves bring more meanwhile, but only one comes up where the player fell.
    const risen = [...room.zombies.zombies.values()].filter((q) => !before.has(q.id) && Math.hypot(q.x - at.x, q.z - at.z) < 1.5);
    expect(risen.length).toBe(1);
    expect(other.id).toBeGreaterThan(0);
  });

  it('lets go of the infected far from every player', () => {
    const { room, run } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 5);
    const z = [...room.zombies.zombies.values()][0]!;
    Object.assign(z, { x: ZOMBIE_ZONE.x + ZOMBIE_DESPAWN_FAR + 20, z: ZOMBIE_ZONE.z });
    run(1);
    expect(room.zombies.zombies.has(z.id)).toBe(false);
  });

  it('a free-roam room has no officers on outbreak duty', () => {
    const room = new Room(CITY, { peds: 0 });
    room.addPlayer();
    for (let i = 0; i < 60; i++) room.step();
    expect(room.zombies.allies.size).toBe(0);
  });
});

function run(room: Room, ticks: number): void {
  for (let i = 0; i < ticks; i++) room.step();
}

/** The officers on outbreak duty hold their fire (and keep away), so a test's zombie lives to bite. */
function calm(room: Room): void {
  for (const a of room.zombies.allies.values()) {
    a.nextShot = room.tick + 999;
    a.x = ZOMBIE_ZONE.x + 40;
    a.z = ZOMBIE_ZONE.z + 40;
  }
}

function put2(room: Room, id: number, x: number, z: number): void {
  room.sim.setPlayer(id, { ...room.state(id)!, x, y: 0, z, vx: 0, vz: 0, vehicle: 0 });
}

describe('Zombie Survival difficulty', () => {
  /** A game under way at `wave`, with one zombie put down `d` metres east of the player. */
  function oneZombie(wave: number, d: number) {
    const s = setup();
    s.run(ZOMBIE_COUNTDOWN_TICKS + 1);
    s.room.zombies.waves.wave = wave;
    s.room.zombies.waves.toSpawn = 0;
    for (const z of s.room.zombies.zombies.values()) z.health = 0;
    s.room.zombies.zombies.clear();
    s.room.zombies.waves.phase = 'breather';
    s.room.zombies.waves.nextAt = s.room.tick;
    s.room.zombies.waves.wave = wave - 1;
    s.run(2);
    const zs = [...s.room.zombies.zombies.values()];
    expect(zs.length).toBeGreaterThan(0);
    const z = zs[0]!;
    for (const o of zs.slice(1)) o.health = 0;
    z.x = s.mine().x + d;
    z.z = s.mine().z;
    return { ...s, z };
  }

  it('later waves are tougher, but a headshot drops a walker as fast as in wave 1', () => {
    const { room, player, z } = oneZombie(5, 20);
    expect(z.maxHealth).toBeGreaterThan(z.runner ? 30 : ZOMBIE_WALKER_HEALTH);
    const base = z.runner ? 30 : ZOMBIE_WALKER_HEALTH;
    // A body hit worth a wave-1 kill doesn't kill now; the same as a headshot does.
    expect(room.zombies.damage(z.id, base, room.tick, player.id, 'body')).toBe(false);
    z.health = z.maxHealth;
    expect(room.zombies.damage(z.id, base, room.tick, player.id, 'head')).toBe(true);
  });

  it('bites harder in later waves', () => {
    const { room, run, mine, put } = setup();
    run(ZOMBIE_COUNTDOWN_TICKS + 1);
    room.zombies.waves.wave = 5;
    const z = [...room.zombies.zombies.values()][0]!;
    for (const o of room.zombies.zombies.values()) if (o !== z) o.health = 0;
    put(z.x + 0.5, z.z);
    const before = mine().health!;
    for (let i = 0; i < 60 && mine().health === before; i++) {
      put(z.x + 0.5, z.z);
      room.step();
    }
    expect(before - mine().health!).toBeGreaterThan(ZOMBIE_DAMAGE);
  });

  it('gunfire draws the infected within earshot to the shooter, over a nearer player', () => {
    const { room, player, z, mine } = oneZombie(1, 0);
    const other = room.addPlayer();
    room.step();
    // The other player is nearer the zombie; the shooter is 60 m off.
    room.sim.setPlayer(other.id, { ...room.state(other.id)!, x: mine().x + 20, y: 0, z: mine().z, vx: 0, vz: 0, vehicle: 0 });
    z.x = mine().x + 40;
    z.z = mine().z;
    expect(room.zombies.isPlaying(other.id)).toBe(true);
    room.zombies.hear(player.id, mine().x, mine().z, room.tick);
    expect(z.lure).toBe(player.id);
    const x0 = z.x;
    for (let i = 0; i < 30; i++) {
      room.sim.setPlayer(other.id, { ...room.state(other.id)!, x: mine().x + 20, y: 0, z: mine().z, vx: 0, vz: 0, vehicle: 0 });
      room.step();
    }
    // It walked west, past the nearer player's side, toward the shooter.
    expect(z.x).toBeLessThan(x0);
    // A shot out of earshot draws nobody.
    z.lure = 0;
    room.zombies.hear(player.id, mine().x - 500, mine().z, room.tick);
    expect(z.lure).toBe(0);
  });

  it('ammo is scarce: one spare magazine to start, and kills drop more', () => {
    const { room, player, run } = setup();
    const arms = () => room.combat.arms.get(player.id)!;
    expect(arms().reserve![Weapon.Sidearm]).toBe(reserveStart(Weapon.Sidearm));
    expect(reserveStart(Weapon.Sidearm)).toBeLessThan(reserveFull(Weapon.Sidearm));
    run(ZOMBIE_COUNTDOWN_TICKS + 1);
    const start = arms().reserve![Weapon.Sidearm]!;
    for (let i = 0; i < 400 && arms().reserve![Weapon.Sidearm]! === start; i++) {
      room.step();
      room.sim.players.get(player.id)!.health = MAX_HEALTH;
      for (const z of room.zombies.zombies.values()) if (z.health > 0) room.combat.hurt(z.id, 999, room.tick, player.id);
    }
    expect(arms().reserve![Weapon.Sidearm]!).toBeGreaterThan(start);
    // Never past full.
    for (let i = 0; i < 50; i++) room.combat.scavenge(player.id);
    expect(arms().reserve![Weapon.Sidearm]!).toBe(reserveFull(Weapon.Sidearm));
  });
});
