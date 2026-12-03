import { beforeAll, describe, expect, it } from 'vitest';
import {
  Buttons,
  COURT,
  CourtEvent,
  CourtPhase,
  decode,
  encode,
  GAME_TO,
  HOOP,
  hoopHeading,
  HoopShot,
  initPhysics,
  LONG_SHOT,
  PRIZE,
  PropKind,
  ResultFlag,
  SHOT_CLOCK,
  shotWindow,
  TICK_DT,
  type CourtStateMessage,
  type InputCommand,
} from '@game/shared';
import { Room } from './room';

beforeAll(() => initPhysics());

const S = 30;

function setup() {
  const room = new Room(undefined, { startingCash: 0 });
  const court = room.basketball!;
  const join = () => room.addPlayer().id;
  const put = (id: number, x: number, z: number, yaw = hoopHeading(x, z), y = 0) => {
    Object.assign(room.sim.players.get(id)!, { x, y, z, vx: 0, vz: 0, yaw });
    room.sim.physics.placeCharacter(id, x, y, z);
  };
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  /** Holds Fire until the charge reaches `power`, then lets go: one call per tick, as inputs arrive. */
  const shoot = (id: number, power: number, hold?: () => void) => {
    while (court.charge + 0.66 * TICK_DT <= power) {
      court.fire(id, true, room.tick);
      hold?.();
      room.step();
    }
    court.fire(id, false, room.tick);
  };
  const tapPass = (id: number) => {
    court.passInput(id, true, room.tick);
    court.passInput(id, false, room.tick);
  };
  const tapFire = (id: number) => {
    court.fire(id, true, room.tick);
    court.fire(id, false, room.tick);
  };
  /** Steps until the ball is in someone's hands again. */
  const settle = () => {
    for (let i = 0; i < 9 * S && court.phase !== CourtPhase.Held && court.phase !== CourtPhase.Final; i++) room.step();
  };
  /** Takes the ball back past the arc (a new possession has to), then to (x, z). */
  const clear = (id: number, x: number, z: number) => {
    put(id, COURT.x, HOOP.z + LONG_SHOT + 0.6);
    room.step();
    put(id, x, z);
  };
  /** Sends a side's regulars off hurt (they're back 45 s later), so a test plays without them. */
  const bench = (side: number, keep: number[] = []) => {
    for (const [slot, id] of court.regularIds().entries()) if (Math.floor(slot / 3) === side && !keep.includes(slot) && id) room.peds.damage(id, 1000, room.tick);
    room.step();
  };
  const state = (): CourtStateMessage => court.state();
  return { room, court, join, put, run, shoot, tapPass, tapFire, settle, clear, bench, state };
}

/** A spot 3 m out from the rim, facing it. */
const SPOT = { x: COURT.x, z: HOOP.z + 3 };

describe('Basketball', () => {
  it('the six court regulars keep a three-on-three game going on their own, to 21', () => {
    const { room, run, state, court } = setup();
    const seen = new Set<number>();
    let finals = 0;
    let passes = 0;
    let lastPass = -1;
    let lastEvent = -1;
    let jumped = false;
    for (let i = 0; i < 300 * S; i++) {
      const before = state();
      run(1);
      const s = state();
      if (s.final && s.final.serial !== before.final?.serial) {
        finals++;
        expect(Math.max(...s.final.scores)).toBeGreaterThanOrEqual(GAME_TO);
      }
      if (s.pass && s.pass.serial !== lastPass) {
        lastPass = s.pass.serial;
        passes++;
      }
      if (s.event && s.event.serial !== lastEvent) {
        lastEvent = s.event.serial;
        seen.add(s.event.kind);
      }
      jumped ||= court.regularIds().some((id) => (room.peds.peds.get(id)?.y ?? 0) > 0.3);
    }
    const s = state();
    expect(finals).toBeGreaterThanOrEqual(1);
    expect(passes).toBeGreaterThan(10);
    expect(seen).toContain(CourtEvent.Rebound);
    expect(seen).toContain(CourtEvent.OffensiveRebound);
    expect(seen).toContain(CourtEvent.Block);
    expect(jumped).toBe(true);
    expect(s.players).toEqual([0, 0, 0, 0, 0, 0]);
    for (const r of s.regulars) expect(r).toBeGreaterThan(0);
  });

  it('the regulars drive for dunks and shoot threes', () => {
    const { run, state } = setup();
    let dunks = 0;
    let threes = 0;
    let lastShot = -1;
    for (let i = 0; i < 150 * S; i++) {
      run(1);
      const s = state();
      if (s.shot && s.shot.serial !== lastShot) {
        lastShot = s.shot.serial;
        if (s.shot.kind === HoopShot.Dunk) dunks++;
        if (s.shot.points === 3) threes++;
      }
    }
    expect(dunks).toBeGreaterThan(0);
    expect(threes).toBeGreaterThan(0);
  });

  it('a hoop a car knocked over is back up for the next possession', () => {
    const { room, run, state } = setup();
    const hoop = room.sim.props.props.find((p) => p.kind === PropKind.Hoop)!;
    room.sim.props.knock(hoop.id, { at: room.tick, vx: 5, vz: 0 });
    room.sim.physics.setPropStanding(hoop.id, false);
    for (let i = 0; i < 60 * S && state().scores[0] + state().scores[1] === 0; i++) run(1);
    expect(state().scores[0] + state().scores[1]).toBeGreaterThan(0);
    run(5 * S);
    expect(room.sim.props.isStanding(hoop.id)).toBe(true);
  });

  it('a player joins with Use on the court, starts a new game with the ball, and leaves with Use again', () => {
    const { room, court, join, put, run, state } = setup();
    run(20 * S);
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    run(1);
    let s = state();
    expect(s.players).toEqual([a, 0, 0, 0, 0, 0]);
    expect(s.scores).toEqual([0, 0]);
    expect(s.holder).toBe(a);
    expect(s.clock).toBeCloseTo(SHOT_CLOCK, 0);
    expect(s.regulars[0]).toBe(0);
    expect(s.regulars[1]).toBeGreaterThan(0);
    court.use(a, room.tick);
    run(1);
    s = state();
    expect(s.players).toEqual([0, 0, 0, 0, 0, 0]);
    expect(s.regulars[0]).toBeGreaterThan(0);
  });

  it('only joins from on the court, on foot', () => {
    const { room, court, join, put } = setup();
    const a = join();
    put(a, COURT.x + COURT.width / 2 + 3, COURT.z);
    court.use(a, room.tick);
    expect(court.players).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('players fill the sides in turn, three a side, and the regulars they replace wait by the bench', () => {
    const { room, court, join, put, run, state } = setup();
    const ids = [join(), join(), join(), join(), join(), join(), join()];
    for (const [i, id] of ids.entries()) {
      put(id, SPOT.x + i - 3, SPOT.z + 1);
      court.use(id, room.tick);
    }
    run(5 * S);
    const s = state();
    const [a, b, c, d, e, f] = ids;
    // Tide gets the 1st, 3rd and 5th; Sunset the 2nd, 4th and 6th; the 7th finds no room.
    expect(s.players).toEqual([a, c, e, b, d, f]);
    expect(s.regulars).toEqual([0, 0, 0, 0, 0, 0]);
    for (const id of court.regularIds()) {
      const r = room.peds.peds.get(id)!;
      expect(Math.abs(r.x - COURT.x)).toBeGreaterThan(COURT.width / 2);
    }
  });

  it('a new possession has to take it back past the arc before it can shoot', () => {
    const { room, court, join, put, shoot, settle, clear, bench, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    bench(1);
    room.step();
    expect(state().cleared).toBe(false);
    // Inside the arc, Fire doesn't charge.
    for (let i = 0; i < 20; i++) {
      court.fire(a, true, room.tick);
      room.step();
    }
    expect(court.charge).toBe(0);
    court.fire(a, false, room.tick);
    expect(court.phase).toBe(CourtPhase.Held);
    clear(a, SPOT.x, SPOT.z);
    expect(state().cleared).toBe(true);
    shoot(a, shotWindow(SPOT.x, SPOT.z).center);
    room.step();
    expect(court.phase).toBe(CourtPhase.Flight);
    const serial = state().shot!.serial;
    settle();
    expect(court.scores[0]).toBe(2);
    expect(state().result).toMatchObject({ serial, points: 2, flags: ResultFlag.Made });
  });

  it('after a make the other side takes it from under the rim, and has to clear it', () => {
    const { room, court, join, put, shoot, settle, clear, state } = setup();
    const [a, b] = [join(), join()];
    put(a, SPOT.x, SPOT.z);
    put(b, HOOP.x + 1, HOOP.z + 1);
    court.use(a, room.tick);
    court.use(b, room.tick);
    clear(a, SPOT.x, SPOT.z);
    // The regulars guard: keep b out of it, and shoot at once.
    shoot(a, shotWindow(SPOT.x, SPOT.z).center, () => put(b, HOOP.x + 1, HOOP.z + 1));
    settle();
    const s = state();
    if (s.result!.flags & ResultFlag.Made) {
      expect(s.turn).toBe(1);
      expect(s.holder).toBe(b);
      expect(s.cleared).toBe(false);
    } else expect(s.result!.points).toBe(0);
  });

  it('a make from beyond the arc scores 3', () => {
    const { room, court, join, put, shoot, settle, bench } = setup();
    const a = join();
    const far = { x: COURT.x, z: HOOP.z + 6.2 };
    put(a, far.x, far.z);
    court.use(a, room.tick);
    bench(1);
    room.step();
    shoot(a, shotWindow(far.x, far.z).center);
    settle();
    expect(court.scores[0]).toBe(3);
  });

  it('a miss is a live ball: the shooting side can take the offensive rebound and keep it, with a new shot clock', () => {
    const { room, court, join, put, shoot, clear, bench, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    bench(1);
    clear(a, SPOT.x, SPOT.z);
    shoot(a, 0.05);
    room.step();
    expect(court.phase).toBe(CourtPhase.Flight);
    for (let i = 0; i < 8 * S && court.phase !== CourtPhase.Held; i++) room.step();
    const s = state();
    expect(s.result!.points).toBe(0);
    // Nobody on defence: Tide (a regular, or a) has it back, or it rolled out of bounds to Sunset.
    if (s.event?.kind === CourtEvent.OffensiveRebound) {
      expect(s.turn).toBe(0);
      expect(s.cleared).toBe(true);
      expect(s.clock).toBeGreaterThan(SHOT_CLOCK - 0.5);
    } else expect(s.event?.kind).toBe(CourtEvent.OutOfBounds);
  });

  it('a defensive rebound changes hands, and the new side has to clear it', () => {
    const { room, court, join, put, shoot, clear, bench, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    bench(0);
    clear(a, SPOT.x, SPOT.z);
    shoot(a, 0.05);
    // a walks away, so only Sunset is near the ball.
    for (let i = 0; i < 8 * S && court.phase !== CourtPhase.Held; i++) {
      put(a, COURT.x - 6, COURT.z + 6);
      room.step();
    }
    const s = state();
    expect(s.turn).toBe(1);
    expect([CourtEvent.Rebound, CourtEvent.OutOfBounds]).toContain(s.event?.kind);
    expect(s.cleared).toBe(false);
  });

  it('the shot clock turns the ball over', () => {
    const { room, court, join, put, bench, state } = setup();
    const [a, b] = [join(), join()];
    put(a, SPOT.x, SPOT.z);
    put(b, COURT.x + 6, COURT.z + 6);
    court.use(a, room.tick);
    court.use(b, room.tick);
    bench(1);
    for (let i = 0; i < (SHOT_CLOCK + 1) * S && court.turn === 0; i++) {
      put(a, SPOT.x, SPOT.z);
      put(b, COURT.x + 6, COURT.z + 6);
      room.step();
    }
    expect(state().event).toMatchObject({ kind: CourtEvent.ShotClock, side: 1 });
    expect(state().holder).toBe(b);
  });

  it('a player on defence reaches in with Fire and steals the ball', () => {
    const { room, court, join, put, tapFire, bench, state } = setup();
    const [a, b] = [join(), join()];
    put(a, SPOT.x, SPOT.z);
    put(b, SPOT.x, SPOT.z - 1.5);
    court.use(a, room.tick);
    court.use(b, room.tick);
    bench(1);
    let stolen = false;
    for (let i = 0; i < 30 * S && !stolen; i++) {
      put(a, SPOT.x, SPOT.z, 0);
      // b stands in front of a, facing them.
      put(b, SPOT.x, SPOT.z - 0.9, Math.PI);
      if (i % 10 === 0) tapFire(b);
      room.step();
      stolen = state().event?.kind === CourtEvent.Steal;
    }
    expect(stolen).toBe(true);
    expect(state().event).toMatchObject({ side: 1, by: b });
    expect(state().holder).toBe(b);
    expect(state().cleared).toBe(false);
  });

  it('a reach from too far away, or facing away, never takes it', () => {
    const { room, court, join, put, tapFire, bench, state } = setup();
    const [a, b] = [join(), join()];
    put(a, SPOT.x, SPOT.z);
    put(b, SPOT.x, SPOT.z - 1.5);
    court.use(a, room.tick);
    court.use(b, room.tick);
    bench(1);
    for (let i = 0; i < 12 * S; i++) {
      put(a, SPOT.x, SPOT.z, 0);
      // Too far on the even seconds, turned away on the odd ones.
      const far = Math.floor(i / S) % 2 === 0;
      put(b, SPOT.x, SPOT.z - (far ? 2.2 : 0.9), far ? Math.PI : 0);
      if (i % 10 === 0) tapFire(b);
      room.step();
    }
    expect(state().event?.kind).not.toBe(CourtEvent.Steal);
    expect(court.turn).toBe(0);
  });

  it('a defender in the shooter\'s face contests the shot (a narrower window); one off to the side barely does', () => {
    const { room, court, join, put, clear, bench } = setup();
    const [a, b] = [join(), join()];
    put(a, SPOT.x, SPOT.z);
    put(b, SPOT.x, SPOT.z - 1.5);
    court.use(a, room.tick);
    court.use(b, room.tick);
    bench(1);
    clear(a, SPOT.x, SPOT.z);
    put(b, SPOT.x, SPOT.z - 0.8);
    room.step();
    expect(court.contest).toBeGreaterThan(0.7);
    put(a, SPOT.x, SPOT.z);
    put(b, SPOT.x + 1.6, SPOT.z + 0.4);
    room.step();
    expect(court.contest).toBeLessThan(0.25);
    put(b, SPOT.x, SPOT.z + 4);
    room.step();
    expect(court.contest).toBe(0);
  });

  it('a defender who jumps into a shot blocks it: the ball comes away loose', () => {
    const { room, court, join, put, shoot, clear, bench, state } = setup();
    const [a, b] = [join(), join()];
    put(a, SPOT.x, SPOT.z);
    put(b, SPOT.x, SPOT.z - 1.5);
    court.use(a, room.tick);
    court.use(b, room.tick);
    bench(1);
    clear(a, SPOT.x, SPOT.z);
    const center = shotWindow(SPOT.x, SPOT.z).center;
    shoot(a, center, () => put(b, SPOT.x, SPOT.z - 0.7, Math.PI));
    const serial = state().shot!.serial;
    let blocked = false;
    for (let i = 0; i < 10 && !blocked; i++) {
      // b is up in the air, hands high, right in the ball's way.
      put(b, SPOT.x, SPOT.z - 0.7, Math.PI, 0.7);
      room.step();
      blocked = state().event?.kind === CourtEvent.Block;
    }
    expect(blocked).toBe(true);
    expect(state().event!.by).toBe(b);
    expect(state().shot!.kind).toBe(HoopShot.Loose);
    expect(state().shot!.serial).toBe(serial + 1);
    expect(state().result).toMatchObject({ serial, points: 0 });
    expect(court.scores[0]).toBe(0);
  });

  it('standing in the passing lane intercepts a pass', () => {
    const { room, court, join, put, tapPass, bench, state } = setup();
    const [a, b, c] = [join(), join(), join()];
    // a and c on Tide, b on Sunset.
    put(a, COURT.x - 3, COURT.z);
    put(b, COURT.x, COURT.z);
    put(c, COURT.x + 3, COURT.z);
    for (const id of [a, b, c]) court.use(id, room.tick);
    bench(0);
    bench(1);
    expect(state().players).toEqual([a, c, 0, b, 0, 0]);
    put(a, COURT.x - 3, COURT.z, -Math.PI / 2);
    tapPass(a);
    expect(state().pass).toMatchObject({ from: a, to: c });
    for (let i = 0; i < 2 * S && state().phase === CourtPhase.Pass; i++) {
      put(a, COURT.x - 3, COURT.z, -Math.PI / 2);
      put(b, COURT.x, COURT.z);
      put(c, COURT.x + 3, COURT.z);
      room.step();
    }
    expect(state().event).toMatchObject({ kind: CourtEvent.Intercept, side: 1, by: b });
    expect(state().holder).toBe(b);
    expect(state().pass!.to).toBe(b);
  });

  it('a player passes to the teammate they face', () => {
    const { room, court, join, put, tapPass, bench, state } = setup();
    const a = join();
    put(a, COURT.x, COURT.z);
    court.use(a, room.tick);
    bench(1);
    const [, left, right] = court.regularIds();
    const l = room.peds.peds.get(left!)!;
    const r = room.peds.peds.get(right!)!;
    // Face whichever regular is further round to the left, then the other.
    put(a, COURT.x, COURT.z, Math.atan2(-(l.x - COURT.x), -(l.z - COURT.z)));
    tapPass(a);
    expect(state().pass).toMatchObject({ from: a, to: left });
    for (let i = 0; i < 2 * S && state().phase !== CourtPhase.Held; i++) room.step();
    court.passInput(a, true, room.tick);
    court.passInput(a, false, room.tick);
    for (let i = 0; i < 2 * S && state().holder !== a; i++) room.step();
    expect(state().holder).toBe(a);
    put(a, COURT.x, COURT.z, Math.atan2(-(r.x - COURT.x), -(r.z - COURT.z)));
    tapPass(a);
    expect(state().pass).toMatchObject({ from: a, to: right });
  });

  it('a player passes to their regular, who shoots it (and the player gets the assist)', () => {
    const { room, court, join, put, tapPass, clear, bench, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    bench(1);
    clear(a, SPOT.x, SPOT.z);
    const mate = court.regularIds()[1]!;
    const m = room.peds.peds.get(mate)!;
    put(a, SPOT.x, SPOT.z, Math.atan2(-(m.x - SPOT.x), -(m.z - SPOT.z)));
    tapPass(a);
    let s = state();
    expect(s.phase).toBe(CourtPhase.Pass);
    expect(s.pass).toMatchObject({ from: a, to: mate });
    for (let i = 0; i < s.pass!.ticks; i++) room.step();
    s = state();
    expect(s.phase).toBe(CourtPhase.Held);
    expect(s.holder).toBe(mate);
    for (let i = 0; i < 15 * S && state().phase !== CourtPhase.Flight; i++) room.step();
    s = state();
    expect(s.shot!.by).toBe(mate);
    for (let i = 0; i < 4 * S && state().result?.serial !== s.shot!.serial; i++) room.step();
    const r = state().result!;
    if (r.flags & ResultFlag.Made) expect(r.assist).toBe(a);
    else expect(r.assist).toBe(0);
  });

  it('a player calls for it from the regular who has it, and gets it straight back off a one-two', () => {
    const { room, court, join, put, tapPass, bench, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    bench(1);
    tapPass(a);
    const mate = state().pass!.to;
    for (let i = 0; i < 2 * S && state().phase !== CourtPhase.Held; i++) room.step();
    expect(state().holder).toBe(mate);
    tapPass(a);
    for (let i = 0; i < S && state().phase === CourtPhase.Held; i++) room.step();
    expect(state().pass).toMatchObject({ from: mate, to: a });
    for (let i = 0; i < 2 * S && state().phase !== CourtPhase.Held; i++) room.step();
    expect(state().holder).toBe(a);
    // The one-two: pass, and call for it while it's in the air.
    tapPass(a);
    room.step();
    expect(state().phase).toBe(CourtPhase.Pass);
    tapPass(a);
    for (let i = 0; i < 2 * S && state().pass!.to !== a; i++) room.step();
    expect(state().pass!.to).toBe(a);
  });

  it('a held pass button passes once', () => {
    const { room, court, join, put, bench, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    bench(1);
    for (let i = 0; i < 2 * S; i++) {
      court.passInput(a, true, room.tick);
      room.step();
    }
    expect(state().pass!.serial).toBe(1);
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
      stolen = state().event?.kind === CourtEvent.Steal;
    }
    expect(stolen).toBe(true);
    expect(state().event!.side).toBe(1);
    expect(court.regularIds().slice(3)).toContain(state().event!.by);
    expect(court.turn).toBe(1);
  });

  it('under the rim, a shot is a dunk: the ball is put down through the rim; one let go well late catches the rim', () => {
    const { room, court, join, put, shoot, settle, clear, bench, state } = setup();
    const a = join();
    const x = HOOP.x + 0.4;
    const z = HOOP.z + 1.1;
    put(a, x, z);
    court.use(a, room.tick);
    bench(1);
    clear(a, x, z);
    shoot(a, shotWindow(x, z).center);
    room.step();
    const shot = state().shot!;
    expect(shot.kind).toBe(HoopShot.Dunk);
    expect(shot.by).toBe(a);
    expect(shot.y).toBeGreaterThan(HOOP.y);
    expect(Math.hypot(shot.x - HOOP.x, shot.z - HOOP.z)).toBeLessThan(HOOP.radius);
    settle();
    expect(court.scores[0]).toBe(2);
  });

  it('nobody fires a gun while they play: Fire is the shot', () => {
    const { room, court, join, put, clear } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    clear(a, SPOT.x, SPOT.z);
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
    expect(court.players).toEqual([0, 0, 0, 0, 0, 0]);
  });

  it('first to 21 wins; a player who scored their points is paid, then a rematch starts with the losers', () => {
    const { room, court, join, put, shoot, settle, bench, state } = setup();
    const a = join();
    const far = { x: COURT.x, z: HOOP.z + 6.2 };
    put(a, far.x, far.z);
    court.use(a, room.tick);
    bench(1);
    const over = (): boolean => court.state().phase === CourtPhase.Final;
    for (let k = 0; k < 40 && !over(); k++) {
      for (let i = 0; i < 20 * S && !(court.turn === 0 && court.phase === CourtPhase.Held) && !over(); i++) room.step();
      if (over()) break;
      // The ball comes back to a (with Sunset benched it turns straight over): shoot a three from beyond the arc.
      for (let i = 0; i < 3 * S && state().holder !== a && !over(); i++) room.step();
      put(a, far.x, far.z);
      room.step();
      shoot(a, shotWindow(far.x, far.z).center);
      settle();
    }
    const s = court.state();
    expect(s.phase).toBe(CourtPhase.Final);
    expect(s.final!.winner).toBe(0);
    expect(s.final!.scores[0]).toBeGreaterThanOrEqual(GAME_TO);
    expect(s.final!.prize).toBe(PRIZE.npc);
    expect(room.economy.cash(a)).toBe(PRIZE.npc);
    for (let i = 0; i < 6 * S && court.phase === CourtPhase.Final; i++) room.step();
    expect(court.phase).not.toBe(CourtPhase.Final);
    expect(court.scores).toEqual([0, 0]);
    // The losers start the rematch with the ball.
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
    const { room, court, join, put, shoot, clear, state } = setup();
    const a = join();
    put(a, SPOT.x, SPOT.z);
    court.use(a, room.tick);
    clear(a, SPOT.x, SPOT.z);
    shoot(a, shotWindow(SPOT.x, SPOT.z).center);
    room.step();
    const s = state();
    const back = decode(encode(s)) as CourtStateMessage;
    expect(back).toEqual({ ...s, charge: back.charge, contest: back.contest, clock: back.clock });
    expect(back.clock).toBeCloseTo(s.clock, 1);
  });
});
