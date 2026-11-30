import { beforeAll, describe, expect, it } from 'vitest';
import {
  Buttons,
  decode,
  encode,
  HUMAN_SERVE_DELAY,
  initPhysics,
  PropKind,
  rallyContact,
  restSpot,
  serviceSpot,
  slotSide,
  VOLLEY_COURT,
  VOLLEY_PRIZE,
  VolleyPhase,
  type InputCommand,
  type VolleyStateMessage,
} from '@game/shared';
import { Room } from './room';
import { benchSpot } from './volleyball';

beforeAll(() => initPhysics());

const S = 30;
const C = VOLLEY_COURT;

function setup() {
  const room = new Room(undefined, { startingCash: 0 });
  const court = room.volleyball!;
  const join = () => room.addPlayer().id;
  const put = (id: number, x: number, z: number, yaw = 0) => {
    Object.assign(room.sim.players.get(id)!, { x, y: 0, z, vx: 0, vz: 0, yaw });
    room.sim.physics.placeCharacter(id, x, 0, z);
  };
  const run = (ticks: number) => {
    for (let i = 0; i < ticks; i++) room.step();
  };
  let seq = 0;
  /** Presses Fire for one input (and lets go on the next), as a client would, drawing the ball at `view`. */
  const press = (id: number, view = 0) => {
    const inputs: InputCommand[] = [
      { seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view, buttons: Buttons.Fire },
      { seq: ++seq, moveX: 0, moveZ: 0, yaw: 0, view, buttons: 0 },
    ];
    room.receiveInputs(id, inputs);
  };
  /** A player on the south half's east lane (slot 3) who serves the first ball. */
  const serveAsSlot3 = () => {
    const a = join();
    put(a, C.x + 2, C.z + 4);
    court.use(a, room.tick);
    const spot = serviceSpot(3);
    put(a, spot.x, spot.z);
    press(a);
    run(3);
    return a;
  };
  return { room, court, join, put, run, press, serveAsSlot3 };
}

describe('Beach volleyball', () => {
  it('the four athletes keep a game going on their own, with rallies', () => {
    const { court, run } = setup();
    let longest = 0;
    for (let i = 0; i < 150 * S; i++) {
      run(1);
      longest = Math.max(longest, court.hits);
    }
    const s = court.state();
    expect(s.scores[0] + s.scores[1]).toBeGreaterThan(3);
    expect(s.players).toEqual([0, 0, 0, 0]);
    expect(s.athletes.every((id) => id > 0)).toBe(true);
    expect(longest).toBeGreaterThanOrEqual(3);
  });

  it('a net a car knocked over is back up for the next serve', () => {
    const { room, court, run } = setup();
    const net = room.sim.props.props.find((p) => p.kind === PropKind.VolleyNet)!;
    room.sim.props.knock(net.id, { at: room.tick, vx: 0, vz: 5 });
    room.sim.physics.setPropStanding(net.id, false);
    for (let i = 0; i < 60 * S && court.state().scores[0] + court.state().scores[1] === 0; i++) run(1);
    expect(court.state().scores[0] + court.state().scores[1]).toBeGreaterThan(0);
    // The next serve is set up once the point's call is over.
    run(5 * S);
    expect(room.sim.props.isStanding(net.id)).toBe(true);
  });

  it('a player joins on their own half and lane, serves first, and leaves with Use again', () => {
    const { room, court, join, put, run } = setup();
    run(10 * S);
    const a = join();
    put(a, C.x - 2, C.z - 3);
    court.use(a, room.tick);
    run(1);
    let s = court.state();
    expect(s.players).toEqual([a, 0, 0, 0]);
    expect(s.scores).toEqual([0, 0]);
    expect(s.phase).toBe(VolleyPhase.Serve);
    expect(s.server).toBe(0);
    expect(s.athletes[0]).toBe(0);
    // Their athlete walks off to the sideline.
    run(6 * S);
    const ped = room.peds.peds.get(court.athleteIds()[0]!)!;
    expect(Math.hypot(ped.x - benchSpot(0).x, ped.z - benchSpot(0).z)).toBeLessThan(0.3);
    court.use(a, room.tick);
    run(1);
    s = court.state();
    expect(s.players).toEqual([0, 0, 0, 0]);
    expect(s.athletes[0]).toBeGreaterThan(0);
  });

  it('only joins from on the sand, on foot', () => {
    const { room, court, join, put } = setup();
    const a = join();
    put(a, C.x + C.halfWidth + 4, C.z);
    court.use(a, room.tick);
    expect(court.players).toEqual([0, 0, 0, 0]);
  });

  it('a player serves with Fire from behind their baseline, but not from inside the court', () => {
    const { room, court, join, put, run, press } = setup();
    const a = join();
    put(a, C.x + 2, C.z + 4);
    court.use(a, room.tick);
    run(1);
    expect(court.server).toBe(3);
    press(a);
    run(3);
    expect(court.phase).toBe(VolleyPhase.Serve);
    run(10);
    const spot = serviceSpot(3);
    put(a, spot.x, spot.z);
    press(a);
    run(2);
    expect(court.phase).toBe(VolleyPhase.Rally);
    expect(court.flight).toMatchObject({ slot: 3, kind: 'serve' });
    // It flies over the net to the other half.
    expect(court.flight!.to[2]).toBeLessThan(C.z);
  });

  it('a player who never serves loses the point on a time violation', () => {
    const { room, court, join, put, run } = setup();
    const a = join();
    put(a, C.x + 2, C.z + 4);
    court.use(a, room.tick);
    run(HUMAN_SERVE_DELAY + 2);
    const s = court.state();
    expect(s.scores).toEqual([1, 0]);
    expect(s.point).toMatchObject({ winner: 0, reason: 'Time violation' });
  });

  /**
   * Plays slot 3 through a rally: stands where each ball for their lane comes down, and presses Fire `early` ticks
   * after it first comes within reach (or, with `late`, at the last tick before it lands, drawing it `late` ticks
   * back). Returns the first ball they were meant to play and what happened to it.
   */
  function receive(opts: { early?: number; late?: { lag: number } }) {
    const { room, court, put, run, press, serveAsSlot3 } = setup();
    const a = serveAsSlot3();
    for (let i = 0; i < 60 * S; i++) {
      const f = court.flight;
      if (court.phase === VolleyPhase.Rally && f && slotSide(f.slot) === 0 && f.to[0] >= C.x && Math.abs(f.to[0] - C.x) <= C.halfWidth && f.to[2] <= C.z + C.halfLength) {
        put(a, f.to[0], f.to[2]);
        const end = f.tick + f.duration;
        if (opts.late) {
          if (room.tick + 1 === end) {
            press(a, end - opts.late.lag);
            run(2);
            return { incoming: f, flight: court.flight, point: court.state().point, scores: [...court.scores] };
          }
        } else if (rallyContact(1, f.to[0], 0, f.to[2], f, room.tick + 1 - (opts.early ?? 0))) {
          press(a);
          // A dig waits in the window for the ball to come down to it.
          for (let k = 0; k < 12 && court.flight === f; k++) run(1);
          return { incoming: f, flight: court.flight, point: court.state().point, scores: [...court.scores] };
        }
      }
      run(1);
    }
    throw new Error('no ball came to slot 3');
  }

  it('a player plays the ball that comes down to them back over the net', () => {
    const { incoming, flight } = receive({ early: 2 });
    expect(flight).not.toBe(incoming);
    expect(flight).toMatchObject({ slot: 3 });
    expect(['return', 'dig']).toContain(flight!.kind);
    expect(flight!.to[2]).toBeLessThan(C.z);
  });

  it('a press is judged against the ball the player saw: a lagged hit just before it lands still counts', () => {
    // Without lag compensation the press arrives as the ball lands, and the point goes to the other side.
    const late = receive({ late: { lag: 0 } });
    expect(late.flight).toBeNull();
    expect(late.point).toMatchObject({ winner: 0, reason: 'Ball down' });
    // Drawn 4 ticks back (about RTT + interpolation), the same press plays the ball, from where they saw it.
    const seen = receive({ late: { lag: 4 } });
    expect(seen.flight).toMatchObject({ slot: 3 });
    expect(seen.flight!.tick).toBe(seen.incoming.tick + seen.incoming.duration - 4);
  });

  it('nobody fires a gun while they play: Fire hits the ball', () => {
    const { room, court, join, put, run } = setup();
    const a = join();
    put(a, C.x + 2, C.z + 4);
    court.use(a, room.tick);
    run(1);
    const arms = room.combat.arms.get(a)!;
    const ammo = arms.ammo[arms.weapon];
    const inputs: InputCommand[] = [];
    for (let i = 1; i <= 20; i++) inputs.push({ seq: i, moveX: 0, moveZ: 0, yaw: 0, buttons: i % 2 ? Buttons.Fire : 0 });
    room.receiveInputs(a, inputs);
    run(20);
    expect(arms.ammo[arms.weapon]).toBe(ammo);
    expect(room.combat.takeShots()).toEqual([]);
  });

  it('a player who walks off the sand is out of the game', () => {
    const { room, court, join, put, run } = setup();
    const a = join();
    put(a, C.x, C.z + 4);
    court.use(a, room.tick);
    run(2);
    expect(court.isPlaying(a)).toBe(true);
    put(a, C.x + C.halfWidth + 5, C.z);
    run(2);
    expect(court.isPlaying(a)).toBe(false);
  });

  it('the winning side’s player who played 5 points is paid; the loser is not; then a new game starts', () => {
    const { room, court, join, put, run } = setup();
    // One player a side, neither ever serves: the points alternate on time violations, deterministically.
    const a = join();
    const b = join();
    put(a, restSpot(0).x, restSpot(0).z);
    put(b, restSpot(2).x, restSpot(2).z);
    court.use(a, room.tick);
    court.use(b, room.tick);
    expect(court.players).toEqual([a, 0, b, 0]);
    for (let i = 0; i < 20 * HUMAN_SERVE_DELAY && (court.scores[0] + court.scores[1] < 6 || court.phase !== VolleyPhase.Serve); i++) run(1);
    expect(court.scores).toEqual([3, 3]);
    // Skip ahead: the next point (to the side not serving) takes the game.
    expect(court.phase).toBe(VolleyPhase.Serve);
    const winner = 1 - slotSide(court.server);
    court.scores[winner] = 10;
    court.scores[1 - winner] = 4;
    run(HUMAN_SERVE_DELAY + 2);
    const s = court.state();
    expect(s.phase).toBe(VolleyPhase.Game);
    expect(s.final).toMatchObject({ winner, scores: winner ? [4, 11] : [11, 4], prize: VOLLEY_PRIZE });
    expect(room.economy.cash(winner ? b : a)).toBe(VOLLEY_PRIZE);
    expect(room.economy.cash(winner ? a : b)).toBe(0);
    run(6 * S);
    expect(court.phase).toBe(VolleyPhase.Serve);
    expect(court.scores).toEqual([0, 0]);
    // The winners serve first.
    expect(slotSide(court.server)).toBe(winner);
  });

  it('a hurt athlete stops the game until a replacement walks on', () => {
    const { room, court, run } = setup();
    const id = court.athleteIds()[1]!;
    room.peds.damage(id, 1000, room.tick);
    run(2);
    expect(court.phase).toBe(VolleyPhase.Interrupted);
    run(46 * S);
    expect(court.athleteIds()[1]).toBeGreaterThan(0);
    expect(court.athleteIds()[1]).not.toBe(id);
    expect(court.phase).not.toBe(VolleyPhase.Interrupted);
  });

  it('the state survives the wire', () => {
    const { court, run } = setup();
    let s: VolleyStateMessage | null = null;
    for (let i = 0; i < 120 * S; i++) {
      run(1);
      const now = court.state();
      if (now.flight && now.point) {
        s = now;
        break;
      }
    }
    expect(s).not.toBeNull();
    expect(decode(encode(s!))).toEqual(s);
  });
});
