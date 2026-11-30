import { beforeAll, describe, expect, it } from 'vitest';
import { Buttons, COURT, CourtPhase, decode, encode, GAME_TO, HOOP, hoopHeading, initPhysics, PRIZE, PropKind, ResultFlag, shotWindow, TICK_DT, type CourtStateMessage, type InputCommand } from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const S = 30;

function setup() {
  const room = new Room(undefined, { startingCash: 0 });
  const court = room.basketball!;
  const join = () => room.addPlayer().id;
  const put = (id: number, x: number, z: number, yaw = hoopHeading(x, z)) => {
    Object.assign(room.sim.players.get(id)!, { x, y: 0, z, vx: 0, vz: 0, yaw });
    room.sim.physics.placeCharacter(id, x, 0, z);
  };
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  /** Holds Fire until the charge reaches `power`, then lets go: one call per tick, as inputs arrive. */
  const shoot = (id: number, power: number) => {
    while (court.charge + 0.66 * TICK_DT <= power) {
      court.fire(id, true, room.tick);
      room.step();
    }
    court.fire(id, false, room.tick);
  };
  /** Steps until the shot in the air is over and the ball is held again. */
  const settle = () => {
    for (let i = 0; i < 5 * S && court.phase !== CourtPhase.Held; i++) room.step();
  };
  const state = (): CourtStateMessage => court.state();
  return { room, court, join, put, run, shoot, settle, state };
}

/** A spot 3 m out from the rim, facing it. */
const SPOT = { x: COURT.x, z: HOOP.z + 3 };

describe('Basketball', () => {
  it('the two court regulars keep a game going on their own', () => {
    const { run, state } = setup();
    let finals = 0;
    let points = 0;
    for (let i = 0; i < 60 * S; i++) {
      const before = state();
      run(1);
      const s = state();
      if (s.final && s.final.serial !== before.final?.serial) finals++;
      points = Math.max(points, s.scores[0] + s.scores[1]);
    }
    const s = state();
    expect(points).toBeGreaterThan(0);
    expect(finals).toBeLessThanOrEqual(1);
    expect(s.players).toEqual([0, 0, 0, 0]);
    for (const r of s.regulars) expect(r).toBeGreaterThan(0);
  });

  it('a hoop a car knocked over is back up for the next possession', () => {
    const { room, run, state } = setup();
    const hoop = room.sim.props.props.find((p) => p.kind === PropKind.Hoop)!;
    room.sim.props.knock(hoop.id, { at: room.tick, vx: 5, vz: 0 });
    room.sim.physics.setPropStanding(hoop.id, false);
    for (let i = 0; i < 60 * S && state().scores[0] + state().scores[1] === 0; i++) run(1);
    expect(state().scores[0] + state().scores[1]).toBeGreaterThan(0);
    // The ball goes back out once the point's call is over.
    run(5 * S);
    expect(room.sim.props.isStanding(hoop.id)).toBe(true);
  });

  it('the regulars pass, and drive for dunks', () => {
    const { run, court, state } = setup();
    let passes = 0;
    let dunks = 0;
    let made = 0;
    let lastPass = -1;
    let lastShot = -1;
    for (let i = 0; i < 90 * S; i++) {
      run(1);
      const s = state();
      if (s.pass && s.pass.serial !== lastPass) {
        lastPass = s.pass.serial;
        passes++;
        expect(court.regularIds()).toContain(s.pass.from);
        expect(court.regularIds()).toContain(s.pass.to);
      }
      if (s.shot && s.shot.serial !== lastShot) {
        lastShot = s.shot.serial;
        if (s.shot.dunk) dunks++;
      }
      if (s.shot?.dunk && s.result?.serial === s.shot.serial && s.result.flags & ResultFlag.Made) made = s.shot.serial;
    }
    expect(passes).toBeGreaterThan(2);
    expect(dunks).toBeGreaterThan(0);
    expect(made).toBeGreaterThan(0);
  });

  it('a player joins with Use on the court, starts a new game with the ball, and leaves with Use again', () => {
    const { room, court, join, put, run, state } = setup();
    run(20 * S);
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    run(1);
    let s = state();
    expect(s.players).toEqual([a, 0, 0, 0]);
    expect(s.scores).toEqual([0, 0]);
    expect(s.holder).toBe(a);
    expect(s.regulars[0]).toBe(0);
    expect(s.regulars[1]).toBeGreaterThan(0);
    court.use(a, room.tick);
    run(1);
    s = state();
    expect(s.players).toEqual([0, 0, 0, 0]);
    expect(s.regulars[0]).toBeGreaterThan(0);
  });

  it('only joins from on the court, on foot', () => {
    const { room, court, join, put } = setup();
    const a = join();
    put(a, COURT.x + COURT.width / 2 + 3, COURT.z);
    court.use(a, room.tick);
    expect(court.players).toEqual([0, 0, 0, 0]);
  });

  it('a shot let go in the middle of the window scores 2; an early one misses and the ball changes hands', () => {
    const { room, court, join, put, shoot, settle } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    room.step();
    shoot(a, shotWindow(SPOT.x, SPOT.z).center);
    room.step();
    expect(court.phase).toBe(CourtPhase.Flight);
    const serial = court.state().shot!.serial;
    settle();
    expect(court.scores[0]).toBe(2);
    expect(court.state().result).toMatchObject({ serial, points: 2, flags: ResultFlag.Made });
    // Now the regular has it, shoots, and it comes back.
    expect(court.turn).toBe(1);
    for (let i = 0; i < 10 * S && court.turn !== 0; i++) room.step();
    settle();
    expect(court.turn).toBe(0);
    put(a, SPOT.x, SPOT.z);
    shoot(a, 0.05);
    settle();
    expect(court.scores[0]).toBe(2);
    expect(court.state().result!.flags & ResultFlag.Made).toBe(0);
  });

  it('a 3-pointer from outside the long line, and three makes heat a shooter up for bonus points', () => {
    const { room, court, join, put, shoot, settle } = setup();
    const a = join();
    const far = { x: COURT.x, z: HOOP.z + 6.2 };
    put(a, far.x, far.z);
    court.use(a, room.tick);
    room.step();
    const scored: number[] = [];
    for (let k = 0; k < 4; k++) {
      // Wait for the ball to come back, then shoot from the same spot.
      for (let i = 0; i < 20 * S && !(court.turn === 0 && court.phase === CourtPhase.Held); i++) room.step();
      put(a, far.x, far.z);
      const before = court.scores[0];
      shoot(a, shotWindow(far.x, far.z).center);
      settle();
      scored.push(court.scores[0] - before);
    }
    expect(scored).toEqual([3, 3, 3, 4]);
  });

  it('nobody fires a gun while they play: Fire is the shot', () => {
    const { room, court, join, put } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    room.step();
    const arms = room.combat.arms.get(a)!;
    const ammo = arms.ammo[arms.weapon];
    const yaw = hoopHeading(SPOT.x, SPOT.z);
    const inputs: InputCommand[] = [];
    for (let i = 1; i <= 20; i++) inputs.push({ seq: i, moveX: 0, moveZ: 0, yaw, buttons: Buttons.Fire });
    room.receiveInputs(a, inputs);
    for (let i = 0; i < 20; i++) room.step();
    expect(arms.ammo[arms.weapon]).toBe(ammo);
    expect(court.charge).toBeGreaterThan(0.3);
    expect(room.combat.takeShots()).toEqual([]);
  });

  it('a player who walks off the court is out of the game', () => {
    const { room, court, join, put, run } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    run(2);
    put(a, COURT.x + COURT.width / 2 + 4, COURT.z);
    run(2);
    expect(court.players).toEqual([0, 0, 0, 0]);
  });

  it('first to 11 wins; a player who scored their points is paid, then a rematch starts', () => {
    const { room, court, join, put, shoot, settle } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    room.step();
    const over = (): boolean => court.state().phase === CourtPhase.Final;
    for (let k = 0; k < 40 && !over(); k++) {
      for (let i = 0; i < 20 * S && !(court.turn === 0 && court.phase === CourtPhase.Held) && !over(); i++) room.step();
      if (over()) break;
      put(a, SPOT.x, SPOT.z);
      shoot(a, shotWindow(SPOT.x, SPOT.z).center);
      settle();
    }
    const s = court.state();
    expect(s.phase).toBe(CourtPhase.Final);
    expect(s.final!.winner).toBe(0);
    expect(s.final!.scores[0]).toBeGreaterThanOrEqual(GAME_TO);
    expect(s.final!.prize).toBe(PRIZE.npc);
    expect(room.economy.cash(a)).toBe(PRIZE.npc);
    for (let i = 0; i < 6 * S; i++) room.step();
    expect(court.phase).not.toBe(CourtPhase.Final);
    expect(court.scores).toEqual([0, 0]);
    // The loser starts the rematch.
    expect(court.turn).toBe(1);
  });

  it('players fill the sides in turn, and the regulars they replace wait by the bench', () => {
    const { room, court, join, put, run, state } = setup();
    const [a, b, c, d, e] = [join(), join(), join(), join(), join()];
    for (const [i, id] of [a, b, c, d, e].entries()) {
      put(id, SPOT.x + i - 2, SPOT.z + 1);
      court.use(id, room.tick);
    }
    run(5 * S);
    const s = state();
    // a and c on Tide, b and d on Sunset; e finds no room.
    expect(s.players).toEqual([a, c, b, d]);
    expect(s.regulars).toEqual([0, 0, 0, 0]);
    for (const id of court.regularIds()) {
      const r = room.peds.peds.get(id)!;
      expect(Math.abs(r.x - COURT.x)).toBeGreaterThan(COURT.width / 2);
    }
  });

  it('a player passes to their regular, who shoots it (and the player gets the assist)', () => {
    const { room, court, join, put, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    room.step();
    const mate = court.regularIds()[1]!;
    court.passInput(a, room.tick);
    let s = state();
    expect(s.phase).toBe(CourtPhase.Pass);
    expect(s.pass).toMatchObject({ from: a, to: mate });
    for (let i = 0; i < s.pass!.ticks; i++) room.step();
    s = state();
    expect(s.phase).toBe(CourtPhase.Held);
    expect(s.holder).toBe(mate);
    // A give-and-go: they hold it a moment, then shoot.
    for (let i = 0; i < 15 * S && state().phase === CourtPhase.Held; i++) room.step();
    s = state();
    expect(s.phase).toBe(CourtPhase.Flight);
    expect(s.shot!.by).toBe(mate);
    for (let i = 0; i < 4 * S && !state().result; i++) room.step();
    const r = state().result!;
    if (r.flags & ResultFlag.Made) expect(r.assist).toBe(a);
    else expect(r.assist).toBe(0);
  });

  it('a player calls for it back from their regular', () => {
    const { room, court, join, put, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    room.step();
    court.passInput(a, room.tick);
    for (let i = 0; i < 2 * S && state().phase !== CourtPhase.Held; i++) room.step();
    expect(state().holder).toBe(court.regularIds()[1]);
    court.passInput(a, room.tick);
    expect(state().pass).toMatchObject({ from: court.regularIds()[1], to: a });
    for (let i = 0; i < 2 * S && state().phase !== CourtPhase.Held; i++) room.step();
    expect(state().holder).toBe(a);
  });

  it('calling for it while the pass to your regular is in the air gets it straight back (a one-two)', () => {
    const { room, court, join, put, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    room.step();
    court.passInput(a, room.tick);
    room.step();
    expect(state().phase).toBe(CourtPhase.Pass);
    court.passInput(a, room.tick);
    for (let i = 0; i < 2 * S && state().pass!.to !== a; i++) room.step();
    expect(state().pass).toMatchObject({ from: court.regularIds()[1], to: a });
    for (let i = 0; i < 2 * S && state().phase !== CourtPhase.Held; i++) room.step();
    expect(state().holder).toBe(a);
  });

  it('two players on a side pass to each other', () => {
    const { room, court, join, put, state } = setup();
    const [a, b, c] = [join(), join(), join()];
    for (const id of [a, b, c]) {
      put(id, SPOT.x, SPOT.z);
      court.use(id, room.tick);
    }
    room.step();
    expect(state().players).toEqual([a, c, b, 0]);
    expect(state().holder).toBe(a);
    // Charging a shot, you can't pass; let go of nothing and pass.
    court.passInput(a, room.tick);
    expect(state().pass).toMatchObject({ from: a, to: c });
    for (let i = 0; i < 2 * S && state().phase !== CourtPhase.Held; i++) room.step();
    expect(state().holder).toBe(c);
    // The other side can't take it with the pass button.
    court.passInput(b, room.tick);
    expect(state().holder).toBe(c);
  });

  it('a regular who steals from the other side feeds the player on theirs', () => {
    const { room, court, join, put, state } = setup();
    const [a, b] = [join(), join()];
    put(a, SPOT.x - 3, SPOT.z + 3);
    put(b, SPOT.x, SPOT.z + 2);
    court.use(a, room.tick);
    court.use(b, room.tick);
    // a passes it away, so it's Sunset's (b's) ball next: let a's regular shoot it.
    for (let i = 0; i < 20 * S && !(court.turn === 1 && state().holder === b); i++) {
      put(a, SPOT.x - 3, SPOT.z + 3);
      if (state().holder === a) court.passInput(a, room.tick);
      room.step();
    }
    expect(state().holder).toBe(b);
    let stolen = false;
    for (let i = 0; i < 14 * S && !stolen; i++) {
      put(b, SPOT.x, SPOT.z + 2);
      room.step();
      stolen = !!state().steal;
    }
    expect(stolen).toBe(true);
    expect(state().steal).toMatchObject({ side: 0, by: court.regularIds()[1] });
    for (let i = 0; i < 3 * S && state().holder !== a; i++) room.step();
    expect(state().holder).toBe(a);
  });

  it('under the rim, a shot is a dunk: the ball is put down through the rim', () => {
    const { room, court, join, put, shoot, settle, state } = setup();
    const a = join();
    const x = HOOP.x + 0.4;
    const z = HOOP.z + 1.1;
    put(a, x, z);
    court.use(a, room.tick);
    room.step();
    shoot(a, shotWindow(x, z).center);
    room.step();
    const shot = state().shot!;
    expect(shot.dunk).toBe(true);
    expect(shot.by).toBe(a);
    expect(shot.y).toBeGreaterThan(HOOP.y);
    expect(Math.hypot(shot.x - HOOP.x, shot.z - HOOP.z)).toBeLessThan(HOOP.radius);
    settle();
    expect(court.scores[0]).toBe(2);
  });

  it('a dunk let go well outside the window catches the rim', () => {
    const { room, court, join, put, shoot, settle, state } = setup();
    const a = join();
    const x = HOOP.x;
    const z = HOOP.z + 1.2;
    put(a, x, z);
    court.use(a, room.tick);
    room.step();
    shoot(a, 0.95);
    room.step();
    expect(state().shot!.dunk).toBe(true);
    expect(state().shot!.timing).toBe('Late');
    settle();
    expect(court.scores[0]).toBe(0);
  });

  it('a guarding regular steals from a player who stands still in front of them', () => {
    const { room, court, join, put, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z + 2);
    court.use(a, room.tick);
    let stolen = false;
    for (let i = 0; i < 14 * S && !stolen; i++) {
      put(a, SPOT.x, SPOT.z + 2);
      room.step();
      stolen = !!state().steal;
    }
    expect(stolen).toBe(true);
    expect(state().steal!.side).toBe(1);
    expect(state().steal!.by).toBe(court.regularIds()[2]);
    expect(court.turn).toBe(1);
  });

  it('a regular who is hurt leaves the court and another walks on later', () => {
    const { room, court, run } = setup();
    const [r0] = court.regularIds();
    room.peds.damage(r0!, 1000, room.tick);
    run(2);
    expect(court.regularIds()[0]).toBe(0);
    run(46 * S);
    expect(court.regularIds()[0]).toBeGreaterThan(0);
    expect(court.regularIds()[0]).not.toBe(r0);
  });

  it('the state survives the wire', () => {
    const { room, court, join, put, shoot, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    room.step();
    shoot(a, shotWindow(SPOT.x, SPOT.z).center);
    room.step();
    const s = state();
    const back = decode(encode(s)) as CourtStateMessage;
    expect(back).toEqual({ ...s, charge: back.charge });
    expect(back.charge).toBeCloseTo(s.charge, 2);
  });
});
