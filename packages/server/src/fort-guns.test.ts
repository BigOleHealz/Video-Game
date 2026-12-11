import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, FORT_GUN_RELOAD_TICKS, FORT_GUNS, fortGunRest, fortGunStand, initPhysics, MAX_HEALTH, MessageType, RocketKind, type FortGunsMessage, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

function setup() {
  const room = new Room(undefined, {});
  const a = room.addPlayer();
  const b = room.addPlayer();
  let seq = 0;
  const seqs = new Map<number, number>();
  const send = (id: number, input: Partial<InputCommand>) => {
    seq = (seqs.get(id) ?? 0) + 1;
    seqs.set(id, seq);
    room.receiveInputs(id, [{ seq, moveX: 0, moveZ: 0, yaw: 0, buttons: 0, ...input }]);
  };
  const put = (id: number, gun: number) => {
    const s = fortGunStand(FORT_GUNS[gun]!);
    room.sim.setPlayer(id, { x: s.x, y: s.y, z: s.z, vx: 0, vz: 0, yaw: fortGunRest(FORT_GUNS[gun]!).yaw, vehicle: 0, health: MAX_HEALTH });
  };
  /** Use is edge-triggered: a tick without it, then a tick with it. */
  const use = (id: number, yaw = 0) => {
    send(id, { yaw });
    room.step();
    send(id, { yaw, buttons: Buttons.Use });
    room.step();
  };
  const cannonballs = () => room.combat.rocketList().filter((r) => r.kind === RocketKind.Cannonball);
  const sent: { id: number; message: FortGunsMessage }[] = [];
  const flush = () => room.fortGuns!.flush(room.players.keys(), room.tick, (id, message) => sent.push({ id, message }));
  return { room, a: a.id, b: b.id, send, put, use, cannonballs, sent, flush };
}

describe('Fort Boomer guns', () => {
  it('mans a gun from its spot, aims it with the view within its arc, fires a cannonball, and reloads before the next', () => {
    const { room, a, send, put, use, cannonballs } = setup();
    const gun = FORT_GUNS[0]!;
    const rest = fortGunRest(gun);
    put(a, 0);
    use(a, rest.yaw);
    expect(room.fortGuns!.gunOf(a)).toBe(0);
    // Aimed well past its arc and up: it stops at the edge.
    send(a, { yaw: rest.yaw + 1.5, pitch: 0.3, buttons: Buttons.Fire });
    room.step();
    const balls = cannonballs();
    expect(balls).toHaveLength(1);
    const ball = balls[0]!;
    expect(ball.shooter).toBe(a);
    expect(ball.dy).toBeCloseTo(Math.sin(0.3), 3);
    // Left of its rest heading by its traverse: the shot's bearing.
    expect(Math.atan2(-ball.dx, -ball.dz)).toBeCloseTo(Math.atan2(Math.sin(rest.yaw + gun.traverse), Math.cos(rest.yaw + gun.traverse)), 3);
    // Held, it doesn't fire again until it's reloaded, then does.
    const fired: number[] = [];
    const fire = room.combat.fireCannonball.bind(room.combat);
    room.combat.fireCannonball = (shooter, m, tick) => {
      fired.push(tick);
      fire(shooter, m, tick);
    };
    for (let i = 0; i < FORT_GUN_RELOAD_TICKS + 2; i++) {
      send(a, { yaw: rest.yaw, pitch: 0.3, buttons: Buttons.Fire });
      room.step();
    }
    expect(fired).toEqual([ball.tick + FORT_GUN_RELOAD_TICKS]);
  });

  it("fires a cannonball, not the hands' gun, while manned", () => {
    const { room, a, send, put, use } = setup();
    put(a, 3);
    use(a, fortGunRest(FORT_GUNS[3]!).yaw);
    const ammo = room.combat.arms.get(a)!.ammo.slice();
    send(a, { yaw: fortGunRest(FORT_GUNS[3]!).yaw, buttons: Buttons.Fire });
    room.step();
    expect(room.combat.arms.get(a)!.ammo).toEqual(ammo);
  });

  it('lets one gunner at a time work a gun, and leaves it on the use key or on walking off', () => {
    const { room, a, b, send, put, use } = setup();
    put(a, 5);
    use(a);
    put(b, 5);
    use(b);
    expect(room.fortGuns!.gunOf(a)).toBe(5);
    expect(room.fortGuns!.gunOf(b)).toBeUndefined();
    use(a);
    expect(room.fortGuns!.gunOf(a)).toBeUndefined();
    use(b);
    expect(room.fortGuns!.gunOf(b)).toBe(5);
    // Walking off leaves it.
    for (let i = 0; i < 60; i++) {
      send(b, { moveX: 0, moveZ: 1 });
      room.step();
    }
    expect(room.fortGuns!.gunOf(b)).toBeUndefined();
  });

  it('does nothing from the parade ground or away from every spot', () => {
    const { room, a, use } = setup();
    const s = fortGunStand(FORT_GUNS[0]!);
    room.sim.setPlayer(a, { x: s.x, y: 0, z: s.z, vx: 0, vz: 0, yaw: 0, vehicle: 0, health: MAX_HEALTH });
    use(a);
    expect(room.fortGuns!.gunOf(a)).toBeUndefined();
  });

  it('tells everyone which guns are manned and where they point, and a newcomer as they join', () => {
    const { room, a, b, send, put, use, sent, flush } = setup();
    flush();
    expect(sent.map((s) => s.id).sort()).toEqual([a, b].sort());
    expect(sent.every((s) => s.message.type === MessageType.FortGuns && s.message.guns.length === 0)).toBe(true);
    sent.length = 0;
    flush();
    expect(sent).toHaveLength(0);
    put(a, 7);
    const rest = fortGunRest(FORT_GUNS[7]!);
    use(a, rest.yaw);
    flush();
    expect(sent).toHaveLength(2);
    expect(sent[0]!.message.guns).toEqual([{ gun: 7, gunner: a, yaw: expect.closeTo(rest.yaw, 3), pitch: 0 }]);
    sent.length = 0;
    // The aim moves: out again a few ticks later.
    for (let i = 0; i < 4; i++) {
      send(a, { yaw: rest.yaw + 0.2, pitch: 0.2 });
      room.step();
    }
    flush();
    expect(sent).toHaveLength(2);
    expect(sent[0]!.message.guns[0]!.pitch).toBeCloseTo(0.2, 3);
    sent.length = 0;
    const c = room.addPlayer();
    flush();
    expect(sent.map((s) => s.id)).toEqual([c.id]);
    room.removePlayer(a);
    sent.length = 0;
    flush();
    expect(sent.every((s) => s.message.guns.length === 0)).toBe(true);
  });
});
