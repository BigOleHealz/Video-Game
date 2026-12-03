import { beforeAll, describe, expect, it } from 'vitest';
import {
  Buttons,
  decode,
  encode,
  HUMAN_SERVE_DELAY,
  initPhysics,
  IDEAL,
  MoveMode,
  PropKind,
  Quality,
  restSpot,
  SERVE_CHARGE_TICKS,
  tickAtHeight,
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
  /** Presses Fire (or Reload) for one input (and lets go on the next), as a client would, drawing the ball at `view`. */
  const press = (id: number, view = 0, button: number = Buttons.Fire, yaw = 0) => {
    const inputs: InputCommand[] = [
      { seq: ++seq, moveX: 0, moveZ: 0, yaw, view, buttons: button },
      { seq: ++seq, moveX: 0, moveZ: 0, yaw, view, buttons: 0 },
    ];
    room.receiveInputs(id, inputs);
  };
  /** Holds Fire for `samples` inputs, then lets go: a serve with that much power. */
  const hold = (id: number, samples: number, yaw = 0) => {
    const inputs: InputCommand[] = [];
    for (let i = 0; i < samples; i++) inputs.push({ seq: ++seq, moveX: 0, moveZ: 0, yaw, buttons: Buttons.Fire });
    inputs.push({ seq: ++seq, moveX: 0, moveZ: 0, yaw, buttons: 0 });
    room.receiveInputs(id, inputs);
    run(samples + 2);
  };
  /** A player on the south half's east lane (slot 3) who serves the first ball, a good deep one. */
  const serveAsSlot3 = () => {
    const a = join();
    put(a, C.x + 2, C.z + 4);
    court.use(a, room.tick);
    const spot = serviceSpot(3);
    put(a, spot.x, spot.z);
    hold(a, Math.round(0.8 * SERVE_CHARGE_TICKS));
    return a;
  };
  return { room, court, join, put, run, press, hold, serveAsSlot3 };
}

describe('Beach volleyball', () => {
  it('the four athletes keep a game going on their own, with rallies', () => {
    const { court, run } = setup();
    let longest = 0;
    const kinds = new Set<string>();
    let lastSerial = -1;
    for (let i = 0; i < 180 * S; i++) {
      run(1);
      longest = Math.max(longest, court.hits);
      const f = court.flight;
      if (f && f.serial !== lastSerial) {
        lastSerial = f.serial;
        kinds.add(f.kind);
        // A side never takes more than three touches.
        expect(court.touches).toBeLessThanOrEqual(3);
      }
    }
    const s = court.state();
    expect(s.scores[0] + s.scores[1]).toBeGreaterThan(5);
    expect(s.players).toEqual([0, 0, 0, 0]);
    expect(s.athletes.every((id) => id > 0)).toBe(true);
    expect(longest).toBeGreaterThanOrEqual(6);
    // Real volleyball: passes, sets and spikes.
    for (const k of ['serve', 'pass', 'set', 'spike']) expect(kinds).toContain(k);
    expect(court.crowdIds().every((id) => id > 0)).toBe(true);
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

  it('a player serves by holding Fire behind their baseline, but not from inside the court; the sweet spot is perfect', () => {
    const { room, court, join, put, run, hold } = setup();
    const a = join();
    put(a, C.x + 2, C.z + 4);
    court.use(a, room.tick);
    run(1);
    expect(court.server).toBe(3);
    hold(a, 20);
    expect(court.phase).toBe(VolleyPhase.Serve);
    run(10);
    const spot = serviceSpot(3);
    put(a, spot.x, spot.z);
    hold(a, Math.round(0.82 * SERVE_CHARGE_TICKS));
    expect(court.phase).toBe(VolleyPhase.Rally);
    expect(court.flight).toMatchObject({ slot: 3, kind: 'serve', quality: Quality.Perfect });
    // It flies over the net to the other half.
    expect(court.flight!.to[2]).toBeLessThan(C.z);
  });

  it('a serve held too long sails out', () => {
    const { room, court, join, put, run, hold } = setup();
    const a = join();
    put(a, C.x + 2, C.z + 4);
    court.use(a, room.tick);
    const spot = serviceSpot(3);
    put(a, spot.x, spot.z);
    hold(a, 60);
    expect(court.flight).toMatchObject({ kind: 'serve', quality: Quality.Poor });
    for (let i = 0; i < 4 * S && court.phase === VolleyPhase.Rally; i++) run(1);
    expect(court.state().point).toMatchObject({ winner: 0, reason: 'Out' });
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
   * Waits for a ball from Surf coming down in slot 3's lane, stands where it'll be met at the ideal pass height (or
   * `offset` metres off that line), and presses Fire `early` ticks before the ideal moment (negative: after), drawing
   * the ball `lag` ticks back. Returns the ball they were meant to play and what happened to it.
   */
  function receive(opts: { early?: number; lag?: number; offset?: number; button?: number }) {
    const ctx = setup();
    const { room, court, put, run, press, serveAsSlot3 } = ctx;
    const a = serveAsSlot3();
    for (let i = 0; i < 60 * S; i++) {
      const f = court.flight;
      if (court.phase === VolleyPhase.Rally && f && slotSide(f.slot) === 0 && f.kind !== 'block' && courtSideOf(f.to[2]) === 1 && Math.abs(f.to[0] - C.x) <= C.halfWidth && f.to[2] <= C.z + C.halfLength && f.to[0] >= C.x - 0.5) {
        const ideal = tickAtHeight(f, IDEAL.pass)!;
        const b = sampleFlightAt(f, ideal);
        put(a, b.x + (opts.offset ?? 0), b.z + 0.2);
        const pressAt = ideal - (opts.early ?? 0) + (opts.lag ?? 0);
        if (room.tick + 1 >= pressAt) {
          press(a, opts.lag ? pressAt - opts.lag : 0, opts.button);
          for (let k = 0; k < 10 && court.flight === f && court.phase === VolleyPhase.Rally; k++) run(1);
          return { ...ctx, a, incoming: f, flight: court.flight, point: court.state().point, scores: [...court.scores] };
        }
      }
      run(1);
    }
    throw new Error('no ball came to slot 3');
  }

  it('a player passes a ball that comes down to them to their partner at the net; on time it is perfect', () => {
    const { incoming, flight, court } = receive({ early: 0 });
    expect(flight).not.toBe(incoming);
    expect(flight).toMatchObject({ slot: 3, quality: Quality.Perfect });
    expect(['pass', 'dig']).toContain(flight!.kind);
    // It stays on their side, near the net, for the set.
    expect(flight!.to[2]).toBeGreaterThan(C.z);
    expect(flight!.to[2] - C.z).toBeLessThan(2.6);
    expect(court.touches).toBe(1);
  });

  it('pressed early the pass is poor', () => {
    const { flight } = receive({ early: 7 });
    expect(flight).toMatchObject({ slot: 3, quality: Quality.Poor });
  });

  it('after the pass the athlete partner sets, and the player spikes the set over the net', () => {
    const { room, court, a, put, run, press } = receive({ early: 0 });
    // The athlete in slot 2 sets it.
    for (let i = 0; i < 4 * S && court.flight?.kind !== 'set'; i++) run(1);
    const set = court.flight!;
    expect(set).toMatchObject({ slot: 2, kind: 'set' });
    // The player stands under it at the net and presses as it comes down for the spike.
    const contact = tickAtHeight(set, IDEAL.spike)!;
    const b = sampleFlightAt(set, contact);
    put(a, b.x, b.z + 0.3);
    while (room.tick + 1 < contact - 9) run(1);
    press(a, 0, Buttons.Fire, 0);
    for (let i = 0; i < 14 && court.flight === set; i++) run(1);
    expect(court.flight).toMatchObject({ slot: 3, kind: 'spike' });
    expect(court.flight!.to[2]).toBeLessThan(C.z);
    expect(court.touches).toBe(3);
  });

  it('touching their own pass again is a double hit', () => {
    const { room, court, a, put, run, press } = receive({ early: 0 });
    const pass = court.flight!;
    const ideal = tickAtHeight(pass, IDEAL.set)!;
    const b = sampleFlightAt(pass, ideal);
    put(a, b.x, b.z);
    while (room.tick + 1 < ideal) run(1);
    press(a);
    run(3);
    expect(court.state().point).toMatchObject({ winner: 0, reason: 'Double hit' });
  });

  it('Reload plays the first touch straight over the net', () => {
    const { flight } = receive({ early: 0, button: Buttons.Reload });
    expect(flight).toMatchObject({ slot: 3 });
    expect(['free', 'shot']).toContain(flight!.kind);
    expect(flight!.to[2]).toBeLessThan(C.z);
  });

  it('a low ball a couple of metres away is dug with a dive', () => {
    const { flight } = receive({ early: 0, offset: 2.4 });
    expect(flight).toMatchObject({ slot: 3, dive: true });
  });

  it('a press is judged against the ball the player saw: a lagged hit still counts as on time', () => {
    const seen = receive({ early: 0, lag: 2 });
    expect(seen.flight).toMatchObject({ slot: 3, quality: Quality.Perfect });
    expect(seen.flight!.tick).toBe(tickAtHeight(seen.incoming, IDEAL.pass));
  });

  it('a player jumping at the net blocks a spike', () => {
    const { room, court, join, put, run } = setup();
    const a = join();
    put(a, C.x, C.z + 4);
    court.use(a, room.tick);
    run(1);
    // A Surf athlete spikes from their side straight at the player's lane; the player is up at the net.
    court.phase = VolleyPhase.Rally;
    court.touchSide = 0;
    court.touches = 2;
    court.flight = { serial: 900, tick: room.tick, duration: 24, from: [C.x + 2, 3, C.z - 1], to: [C.x + 2, 0.125, C.z + 6], lift: 0.3, slot: 1, kind: 'spike', quality: Quality.Good, dive: false };
    put(a, C.x + 2.1, C.z + 0.5);
    room.sim.players.get(a)!.mode = MoveMode.Jump;
    for (let i = 0; i < 10 && court.flight?.kind === 'spike'; i++) run(1);
    expect(court.flight).toMatchObject({ kind: 'block', slot: 3 });
    expect(court.touchSide).toBe(1);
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

  it('the ends change every 7 points; the winning side’s player who played 7 points is paid; then a new game starts', () => {
    const { room, court, join, put, run } = setup();
    // One player a side who never serves: they lose their serves on time violations, the athletes play the rest.
    const a = join();
    const b = join();
    put(a, restSpot(0).x, restSpot(0).z);
    put(b, restSpot(2).x, restSpot(2).z);
    court.use(a, room.tick);
    court.use(b, room.tick);
    expect(court.players).toEqual([a, 0, b, 0]);
    let swapped = false;
    for (let i = 0; i < 40 * HUMAN_SERVE_DELAY && court.scores[0] + court.scores[1] < 8; i++) {
      run(1);
      if (court.scores[0] + court.scores[1] === 7) swapped ||= court.swapped;
    }
    expect(swapped).toBe(true);
    // Keep the players on the court (the test doesn't walk them round).
    // Skip ahead: Surf at 20, so the next point Surf wins takes the game.
    court.scores[0] = 20;
    court.scores[1] = 0;
    for (let i = 0; i < 60 * HUMAN_SERVE_DELAY && court.phase !== VolleyPhase.Game; i++) run(1);
    const s = court.state();
    expect(s.phase).toBe(VolleyPhase.Game);
    expect(s.final).toMatchObject({ winner: 0, prize: VOLLEY_PRIZE });
    expect(s.final!.scores[0]).toBe(21);
    expect(room.economy.cash(a)).toBe(VOLLEY_PRIZE);
    expect(room.economy.cash(b)).toBe(0);
    run(7 * S);
    expect(court.phase).toBe(VolleyPhase.Serve);
    expect(court.scores).toEqual([0, 0]);
    expect(court.swapped).toBe(false);
    // The winners serve first.
    expect(slotSide(court.server)).toBe(0);
  });

  it('the serve alternates between partners each time a side wins it back', () => {
    const { court, run } = setup();
    const servers: number[] = [];
    let last = -1;
    for (let i = 0; i < 200 * S && servers.length < 12; i++) {
      run(1);
      if (court.phase === VolleyPhase.Serve && court.server !== last) {
        last = court.server;
        servers.push(court.server);
      }
    }
    // Each side's servers, in order, never repeat back to back across a change of serve.
    for (const side of [0, 1]) {
      const mine = servers.filter((s) => slotSide(s) === side);
      for (let i = 1; i < mine.length; i++) expect(mine[i]).not.toBe(mine[i - 1]);
    }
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

const courtSideOf = (z: number): number => (z < C.z ? 0 : 1);
const sampleFlightAt = (f: NonNullable<VolleyStateMessage['flight']>, t: number) => {
  const k = Math.max(0, Math.min(1, (t - f.tick) / f.duration));
  return { x: f.from[0] + (f.to[0] - f.from[0]) * k, z: f.from[2] + (f.to[2] - f.from[2]) * k };
};
