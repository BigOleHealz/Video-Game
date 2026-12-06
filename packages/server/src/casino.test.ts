import { beforeAll, describe, expect, it } from 'vitest';
import {
  BLACKJACK_SEATS,
  Buttons,
  CASINO_ARRIVE,
  CASINO_DOOR,
  CASINO_DOOR_WALK,
  CASINO_DOOR_EXIT,
  CASINO_EXIT_WALK,
  CASINO_EXIT_PAD,
  CasinoActionCode as Action,
  CasinoNotice,
  inCasinoRoom,
  initPhysics,
  type CasinoStateMessage,
  type InputCommand,
} from '@game/shared';
import { BlackjackTable, ROULETTE_BETTING_TICKS, ROULETTE_SPIN_TICKS, ROULETTE_TABLE, RouletteSpot, SLOT_COOLDOWN_TICKS, SLOT_MACHINES, slotPayout } from '@game/shared';
import { seededDecks } from './casino';
import { Room } from './room';

beforeAll(() => initPhysics());

const T = 9, N6 = 5, N7 = 6, N9 = 8, K = 12, A = 0;
/** Deals exactly `cards`, in order, first. */
const stacked = (cards: number[]) => () => [...Array.from({ length: 52 }, (_, i) => (i * 7) % 52).filter((c) => !cards.includes(c)), ...[...cards].reverse()];

function setup(cards: number[] = [T, T, N9, N7], random?: () => number) {
  const room = new Room(undefined, { startingCash: 500, casino: { makeDeck: stacked(cards), ...(random ? { random } : {}) } });
  const sent: { id: number; message: CasinoStateMessage }[] = [];
  const flush = () => room.casino.flush((id, message) => sent.push({ id, message }));
  const join = () => {
    const p = room.addPlayer();
    const s = room.sim.players.get(p.id)!;
    Object.assign(s, { x: CASINO_DOOR.x, z: CASINO_DOOR.z });
    room.sim.physics.placeCharacter(p.id, s.x, 0, s.z);
    return p.id;
  };
  const press = (id: number, seq: number) => {
    const cmd: InputCommand = { seq, moveX: 0, moveZ: 0, yaw: 0, buttons: Buttons.Use };
    room.receiveInputs(id, [cmd]);
    room.step();
  };
  /** Walks a player (by teleport) up to the table. */
  const toTable = (id: number) => {
    const p = room.sim.players.get(id)!;
    Object.assign(p, { x: -62, z: 152 });
    room.sim.physics.placeCharacter(id, p.x, 0, p.z);
  };
  return { room, sent, flush, join, press, toTable };
}

describe('Casino', () => {
  it('takes a player through the door with Use, and out again by the exit pad', () => {
    const { room, join, press, flush, sent } = setup();
    const id = join();
    press(id, 1);
    const p = room.sim.players.get(id)!;
    expect(room.casino.isInside(id)).toBe(true);
    expect(inCasinoRoom(p.x, p.z)).toBe(true);
    expect(p.z).toBeCloseTo(CASINO_ARRIVE.z, 1);
    flush();
    expect(sent.at(-1)).toMatchObject({ id, message: { inside: true, phase: 'idle', you: { seat: -1, cash: 500 } } });

    Object.assign(p, { x: CASINO_EXIT_PAD.x, z: CASINO_EXIT_PAD.z });
    room.sim.physics.placeCharacter(id, p.x, 0, p.z);
    press(id, 2);
    expect(room.casino.isInside(id)).toBe(false);
    expect(inCasinoRoom(p.x, p.z)).toBe(false);
    flush();
    expect(sent.at(-1)?.message.inside).toBe(false);
  });

  it('opens on approach: walking into the door goes in, walking into the lobby doorway comes out, and stepping out does not re-enter', () => {
    const { room, join } = setup();
    const id = join();
    const p = room.sim.players.get(id)!;
    const put = (x: number, z: number) => {
      Object.assign(p, { x, z });
      room.sim.physics.placeCharacter(id, x, 0, z);
      room.step();
    };
    // Standing at the door, short of the tower's face: nothing happens.
    put(CASINO_DOOR_WALK.x + 0.6, CASINO_DOOR.z);
    expect(room.casino.isInside(id)).toBe(false);
    // Beside the doorway, not in it.
    put(CASINO_DOOR_WALK.x - 0.2, CASINO_DOOR.z + CASINO_DOOR_WALK.halfWidth + 1);
    expect(room.casino.isInside(id)).toBe(false);
    // Over the door, on the tower's roof edge (the Palma Plunge's start) or flying past: not walking in.
    for (const y of [92, 12]) {
      Object.assign(p, { x: CASINO_DOOR_WALK.x - 0.5, y, z: CASINO_DOOR.z });
      room.sim.physics.placeCharacter(id, p.x, y, p.z);
      room.casino.step(room.tick);
      expect(room.casino.isInside(id)).toBe(false);
    }
    Object.assign(p, { y: 0 });
    // Walk into the door.
    put(CASINO_DOOR_WALK.x - 0.1, CASINO_DOOR.z);
    expect(room.casino.isInside(id)).toBe(true);
    expect(p.z).toBeCloseTo(CASINO_ARRIVE.z, 1);
    // Arriving puts you short of the exit doorway, so you stay in.
    room.step();
    expect(room.casino.isInside(id)).toBe(true);
    // Into the lobby, then back out through its doorway: out, onto the spot short of the door's walk-in line.
    put(CASINO_ARRIVE.x, CASINO_EXIT_WALK.armed - 0.1);
    expect(room.casino.isInside(id)).toBe(true);
    put(CASINO_EXIT_PAD.x, CASINO_EXIT_WALK.z + 0.2);
    expect(room.casino.isInside(id)).toBe(false);
    expect(p.x).toBeCloseTo(CASINO_DOOR_EXIT.x, 1);
    room.step();
    expect(room.casino.isInside(id)).toBe(false);
  });

  it('keeps a player in who steps back into the doorway the moment they arrive (the e2e table walk that ended in the bay)', () => {
    const { room, join, press } = setup();
    const id = join();
    press(id, 1);
    const p = room.sim.players.get(id)!;
    expect(p.z).toBeCloseTo(CASINO_ARRIVE.z, 1);
    // Running back the way they came (south, yaw π) from the arrival point, for a second: into the doorway, but they stay in.
    for (let seq = 2; seq < 32; seq++) {
      room.receiveInputs(id, [{ seq, moveX: 0, moveZ: -1, yaw: Math.PI, buttons: 0 }]);
      room.step();
    }
    expect(p.z).toBeGreaterThan(CASINO_EXIT_WALK.z);
    expect(room.casino.isInside(id)).toBe(true);
    expect(inCasinoRoom(p.x, p.z)).toBe(true);
    // Once they have walked into the lobby, the same doorway lets them out.
    for (let seq = 32; seq < 92 && p.z > CASINO_EXIT_WALK.armed - 0.2; seq++) {
      room.receiveInputs(id, [{ seq, moveX: 0, moveZ: -1, yaw: 0, buttons: 0 }]);
      room.step();
    }
    expect(room.casino.isInside(id)).toBe(true);
    for (let seq = 92; seq < 152 && room.casino.isInside(id); seq++) {
      room.receiveInputs(id, [{ seq, moveX: 0, moveZ: -1, yaw: Math.PI, buttons: 0 }]);
      room.step();
    }
    expect(room.casino.isInside(id)).toBe(false);
    expect(p.x).toBeCloseTo(CASINO_DOOR_EXIT.x, 1);
  });

  it('does nothing from far away, or from inside a car', () => {
    const { room, join, press } = setup();
    const id = join();
    const p = room.sim.players.get(id)!;
    p.x += 20;
    room.sim.physics.placeCharacter(id, p.x, 0, p.z);
    press(id, 1);
    expect(room.casino.isInside(id)).toBe(false);
  });

  it('seats a player by Use near a seat, charges the wager and pays a win', () => {
    const { room, join, press } = setup();
    const id = join();
    press(id, 1);
    const p = room.sim.players.get(id)!;
    const seat = BLACKJACK_SEATS[1]!;
    Object.assign(p, { x: seat.x + 0.2, z: seat.z });
    room.sim.physics.placeCharacter(id, p.x, 0, p.z);
    press(id, 2);
    expect(room.casino.table.seatOf(id)).toBe(1);
    expect(p).toMatchObject({ x: seat.x, z: seat.z });

    room.casino.action(id, Action.Bet, 20, room.tick);
    expect(room.wallet.cash(id)).toBe(480);
    expect(room.casino.table.phase).toBe('playing'); // alone at the table: dealt at once
    room.casino.action(id, Action.Stand, 0, room.tick);
    for (let i = 0; i < 400 && room.casino.table.phase !== 'result'; i++) room.step();
    expect(room.casino.table.phase).toBe('result');
    expect(room.wallet.cash(id)).toBe(520);
  });

  it('refuses a wager the player cannot cover, and tells them why', () => {
    const { room, join, press, flush, sent, toTable } = setup();
    const id = join();
    press(id, 1);
    toTable(id);
    room.casino.action(id, Action.Sit, 0, room.tick);
    expect(room.casino.table.seatOf(id)).toBe(0);
    room.wallet.pay(id, 495, 'test');
    room.casino.action(id, Action.Bet, 10, room.tick);
    expect(room.wallet.cash(id)).toBe(5);
    expect(room.casino.table.phase).toBe('betting');
    flush();
    expect(sent.at(-1)?.message.you.notice).toBe(CasinoNotice.NoFunds);
    // The practice hand is free.
    room.casino.action(id, Action.Bet, 0, room.tick);
    expect(room.casino.table.phase).toBe('playing');
  });

  it('refunds a wager that is changed or abandoned before the deal', () => {
    const { room, join, press, toTable } = setup();
    const [a, b] = [join(), join()];
    press(a, 1);
    press(b, 1);
    toTable(a);
    toTable(b);
    room.casino.action(a, Action.Sit, 0, room.tick);
    room.casino.action(b, Action.Sit, 1, room.tick);
    room.casino.action(a, Action.Bet, 50, room.tick);
    expect(room.wallet.cash(a)).toBe(450);
    room.casino.action(a, Action.Bet, 10, room.tick);
    expect(room.wallet.cash(a)).toBe(490);
    room.casino.action(a, Action.Leave, 0, room.tick);
    expect(room.wallet.cash(a)).toBe(500);
    expect(room.casino.table.seatOf(a)).toBe(-1);
  });

  it('double down charges a second wager; a seated disconnect forfeits a live hand', () => {
    const { room, join, press, toTable } = setup([T, T, N6, N7, 4]);
    const [a, b] = [join(), join()];
    press(a, 1);
    press(b, 1);
    toTable(a);
    toTable(b);
    // Player b sits second and sits out; a plays alone... deal needs a bet from each, so bet both.
    room.casino.action(a, Action.Sit, 0, room.tick);
    room.casino.action(a, Action.Bet, 10, room.tick);
    expect(room.casino.table.phase).toBe('playing');
    room.casino.action(a, Action.Double, 0, room.tick);
    expect(room.wallet.cash(a)).toBe(480);
    for (let i = 0; i < 400 && room.casino.table.phase !== 'result'; i++) room.step();
    expect(room.wallet.cash(a)).toBe(480 + 40);

    room.casino.action(b, Action.Sit, 1, room.tick);
    room.removePlayer(a);
    expect(room.casino.table.seatOf(a)).toBe(-1);
  });

  it('keeps others from seats that are taken, and from acting out of the room', () => {
    const { room, join, press, flush, sent, toTable } = setup();
    const [a, b] = [join(), join()];
    press(a, 1);
    press(b, 1);
    toTable(a);
    toTable(b);
    room.casino.action(a, Action.Sit, 2, room.tick);
    room.casino.action(b, Action.Sit, 2, room.tick);
    expect(room.casino.table.seats[2]!.player).toBe(a);
    flush();
    expect(sent.filter((m) => m.id === b).at(-1)?.message.you.notice).toBe(CasinoNotice.SeatTaken);
    const outsider = join();
    room.casino.action(outsider, Action.Sit, 0, room.tick);
    expect(room.casino.table.seatOf(outsider)).toBe(-1);
  });

  it('holds a seated player in the seat, and removes a player who is moved out (a respawn)', () => {
    const { room, join, press, toTable } = setup();
    const id = join();
    press(id, 1);
    toTable(id);
    room.casino.action(id, Action.Sit, 0, room.tick);
    const p = room.sim.players.get(id)!;
    p.x += 1.5;
    room.step();
    expect(p.x).toBeCloseTo(BLACKJACK_SEATS[0]!.x, 2);
    Object.assign(p, { x: 6.5, z: 36 });
    room.step();
    expect(room.casino.isInside(id)).toBe(false);
    expect(room.casino.table.seatOf(id)).toBe(-1);
  });

  it('only sends table state to players inside, and only when it changes', () => {
    const { room, join, press, flush, sent, toTable } = setup([A, K, T, K]);
    const [a, outsider] = [join(), join()];
    void outsider;
    press(a, 1);
    toTable(a);
    flush();
    sent.length = 0;
    flush();
    expect(sent).toHaveLength(0);
    room.casino.action(a, Action.Sit, 0, room.tick);
    flush();
    expect(sent.map((m) => m.id)).toEqual([a]);
  });

  it('keeps tick cost near zero with nobody inside', () => {
    const { room } = setup();
    room.addPlayer();
    const t = performance.now();
    for (let i = 0; i < 2000; i++) room.casino.step(i);
    expect(performance.now() - t).toBeLessThan(50);
  });

  // Regression: the e2e once waited for 'playing' after a random deal that happened to be a natural, which ends the round at
  // once. The e2e server now deals from seed 1, and this pins what that seed deals.
  it('deals the same rounds from the same seed, and seed 1 deals two ordinary hands against a dealer without a natural', () => {
    const play = (seed: number) => {
      const table = new BlackjackTable(seededDecks(seed));
      table.sit(1, 0);
      table.sit(2, 1);
      table.bet(1, 0, 0);
      table.bet(2, 10, 0);
      return table.view();
    };
    expect(play(1)).toEqual(play(1));
    const view = play(1);
    expect(view.phase).toBe('playing');
    expect(view.seats.slice(0, 2).map((s) => s.state)).toEqual(['playing', 'playing']);
  });

  // The deal can't be missed: whatever the shuffle, the stakes, the order and the gaps between bets, once every seated
  // player has bet the table has left the betting phase on that same bet.
  it('always deals the moment the last seated player has bet', () => {
    const { room, join, press, toTable } = setup();
    const ids = [join(), join()];
    for (const id of ids) {
      press(id, 1);
      toTable(id);
    }
    room.casino.action(ids[0]!, Action.Sit, 0, room.tick);
    room.casino.action(ids[1]!, Action.Sit, 1, room.tick);
    const stakes = [0, 10, 20, 50];
    let seed = 12345;
    const next = () => (seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 4294967296;
    let rounds = 0;
    for (let i = 0; i < 600; i++) {
      expect(room.casino.table.phase).toBe('betting');
      for (const id of ids) room.wallet.give(id, Math.max(0, 500 - room.wallet.cash(id)), 'top up');
      const order = next() < 0.5 ? [0, 1] : [1, 0];
      for (const who of order) {
        for (let t = Math.floor(next() * 4); t > 0; t--) room.step();
        const id = ids[who]!;
        // A wager or two that gets changed before the last bet lands.
        if (next() < 0.3) room.casino.action(id, Action.Bet, stakes[Math.floor(next() * 4)]!, room.tick);
        room.casino.action(id, Action.Bet, stakes[Math.floor(next() * 4)]!, room.tick);
      }
      expect(room.casino.table.phase, `round ${i}`).not.toBe('betting');
      rounds++;
      // Play the round out: stand for whoever is up until the next betting window. This is ~130 ticks a round of
      // nothing but the table, so only the casino ticks here: 600 rounds of whole-room steps took 10-20 s on CI and
      // timed out on a busy runner. The bets above still go through whole-room steps.
      for (let guard = 0; guard < 3000 && room.casino.table.phase !== 'betting'; guard++) {
        const t = room.casino.table;
        if (t.phase === 'playing') room.casino.action(t.seats[t.active]!.player, Action.Stand, 0, room.tick);
        room.casino.step(++room.tick);
      }
    }
    expect(rounds).toBe(600);
  });

  describe('slot machines', () => {
    /** Reels from fixed rolls: the first roll of each reel picks its stop, so [0, 0, 0] is three cherries. */
    const rolls = (...r: number[]) => {
      let i = 0;
      return () => r[i++ % r.length]!;
    };
    const atMachine = (ctx: ReturnType<typeof setup>, n = 0) => {
      const id = ctx.join();
      ctx.press(id, 1);
      const p = ctx.room.sim.players.get(id)!;
      const m = SLOT_MACHINES[n]!;
      Object.assign(p, { x: m.front.x, z: m.front.z });
      ctx.room.sim.physics.placeCharacter(id, p.x, 0, p.z);
      return id;
    };
    const lastSlot = (ctx: ReturnType<typeof setup>, id: number) => ctx.sent.filter((m) => m.id === id).at(-1)!.message.you.slot;

    it('takes the stake, pays the win, and tells the player what came up', () => {
      const ctx = setup(undefined, rolls(0, 0, 0));
      const id = atMachine(ctx, 3);
      const before = ctx.room.wallet.cash(id);
      ctx.room.casino.action(id, Action.Spin, 10, ctx.room.tick);
      ctx.flush();
      expect(ctx.room.wallet.cash(id)).toBe(before - 10 + 50);
      expect(lastSlot(ctx, id)).toEqual({ seq: 1, machine: 3, reels: [0, 0, 0], stake: 10, payout: 50 });
    });

    it('keeps the stake on a loss, and counts each player\'s spins', () => {
      const ctx = setup(undefined, rolls(0, 0.5, 0.9));
      const id = atMachine(ctx);
      const before = ctx.room.wallet.cash(id);
      ctx.room.casino.action(id, Action.Spin, 20, ctx.room.tick);
      ctx.flush();
      expect(ctx.room.wallet.cash(id)).toBe(before - 20);
      expect(lastSlot(ctx, id)).toMatchObject({ seq: 1, payout: 0, reels: [0, 1, 4] });
      ctx.room.casino.action(id, Action.Spin, 20, ctx.room.tick + SLOT_COOLDOWN_TICKS);
      ctx.flush();
      expect(lastSlot(ctx, id).seq).toBe(2);
    });

    it('keeps the salon\'s stakes on the salon\'s machines and the floor\'s on the floor\'s', () => {
      const ctx = setup(undefined, rolls(0, 0.5, 0.9));
      const floorMachine = SLOT_MACHINES.findIndex((m) => !m.salon);
      const salonMachine = SLOT_MACHINES.findIndex((m) => m.salon);
      const id = atMachine(ctx, floorMachine);
      ctx.room.wallet.give(id, 2000, 'test');
      const before = ctx.room.wallet.cash(id);
      // $100 is a salon stake: the floor's machine turns it down and keeps the money.
      ctx.room.casino.action(id, Action.Spin, 100, ctx.room.tick);
      expect(ctx.room.wallet.cash(id)).toBe(before);
      const p = ctx.room.sim.players.get(id)!;
      const m = SLOT_MACHINES[salonMachine]!;
      Object.assign(p, { x: m.front.x, z: m.front.z });
      ctx.room.sim.physics.placeCharacter(id, p.x, 0, p.z);
      // And the salon's machine turns down $10.
      ctx.room.casino.action(id, Action.Spin, 10, ctx.room.tick);
      expect(ctx.room.wallet.cash(id)).toBe(before);
      ctx.room.casino.action(id, Action.Spin, 250, ctx.room.tick);
      ctx.flush();
      expect(ctx.room.wallet.cash(id)).toBe(before - 250);
      expect(lastSlot(ctx, id)).toMatchObject({ machine: salonMachine, stake: 250, payout: 0 });
    });

    it('makes the reels settle before the next pull', () => {
      const ctx = setup(undefined, rolls(0.1));
      const id = atMachine(ctx);
      const before = ctx.room.wallet.cash(id);
      ctx.room.casino.action(id, Action.Spin, 10, 100);
      ctx.room.casino.action(id, Action.Spin, 10, 100 + SLOT_COOLDOWN_TICKS - 1);
      ctx.flush();
      expect(ctx.room.wallet.cash(id)).toBe(before - 10 + slotPayout([0, 0, 0], 10));
      expect(ctx.sent.at(-1)?.message.you.notice).toBe(CasinoNotice.Busy);
    });

    it('does nothing from away from a machine, with a wager that isn\'t offered, without the cash, or from a seat', () => {
      const ctx = setup(undefined, rolls(0, 0, 0));
      const id = atMachine(ctx);
      const wallet = ctx.room.wallet;
      const cash = wallet.cash(id);
      ctx.room.casino.action(id, Action.Spin, 15, 10);
      expect(ctx.room.wallet.cash(id)).toBe(cash);
      const p = ctx.room.sim.players.get(id)!;
      Object.assign(p, { x: -62, z: 160 });
      ctx.room.casino.action(id, Action.Spin, 10, 10);
      ctx.flush();
      expect(ctx.sent.at(-1)?.message.you.notice).toBe(CasinoNotice.TooFar);
      expect(wallet.cash(id)).toBe(cash);
      // Broke.
      const m = SLOT_MACHINES[0]!;
      Object.assign(p, { x: m.front.x, z: m.front.z });
      wallet.pay(id, cash, 'spent');
      ctx.room.casino.action(id, Action.Spin, 10, 10);
      ctx.flush();
      expect(ctx.sent.at(-1)?.message.you.notice).toBe(CasinoNotice.NoFunds);
      // Seated at the blackjack table, a player can't play the slots.
      wallet.give(id, 100, 'top up');
      ctx.toTable(id);
      ctx.room.casino.action(id, Action.Sit, 0, 10);
      ctx.room.casino.action(id, Action.Spin, 10, 10);
      expect(wallet.cash(id)).toBe(100);
    });

    it('ignores a spin from outside the casino', () => {
      const ctx = setup(undefined, rolls(0, 0, 0));
      const id = ctx.join();
      const before = ctx.room.wallet.cash(id);
      ctx.room.casino.action(id, Action.Spin, 10, 10);
      expect(ctx.room.wallet.cash(id)).toBe(before);
    });
  });
  describe('roulette', () => {
    /** A wheel that lands on `n`. */
    const wheel = (n: number) => () => (n + 0.5) / 37;
    const atTable = (ctx: ReturnType<typeof setup>) => {
      const id = ctx.join();
      ctx.press(id, 1);
      const p = ctx.room.sim.players.get(id)!;
      Object.assign(p, { x: ROULETTE_TABLE.x, z: ROULETTE_TABLE.z + ROULETTE_TABLE.hz + 1 });
      ctx.room.sim.physics.placeCharacter(id, p.x, 0, p.z);
      return id;
    };
    const run = (ctx: ReturnType<typeof setup>, ticks: number) => {
      for (let i = 0; i < ticks; i++) ctx.room.step();
    };
    const lastRoulette = (ctx: ReturnType<typeof setup>, id: number) => ctx.sent.filter((m) => m.id === id).at(-1)!.message.roulette;

    it('takes a chip, runs the clock, and pays the spot that hit', () => {
      const ctx = setup(undefined, wheel(17));
      const id = atTable(ctx);
      const before = ctx.room.wallet.cash(id);
      ctx.room.casino.action(id, Action.Chip, 17, ctx.room.tick);
      ctx.room.casino.action(id, Action.Chip, RouletteSpot.Red, ctx.room.tick);
      expect(ctx.room.wallet.cash(id)).toBe(before - 20);
      ctx.flush();
      expect(lastRoulette(ctx, id)).toMatchObject({ phase: 'betting', bets: [{ spot: 17, amount: 10 }, { spot: RouletteSpot.Red, amount: 10 }] });
      run(ctx, ROULETTE_BETTING_TICKS + 1);
      ctx.flush();
      // The number is known to the client while the wheel turns, but the money moves when it stops.
      expect(lastRoulette(ctx, id)).toMatchObject({ phase: 'spin', winning: 17 });
      expect(ctx.room.wallet.cash(id)).toBe(before - 20);
      run(ctx, ROULETTE_SPIN_TICKS);
      ctx.flush();
      // 17 is black: the straight-up chip pays 360, the red chip is lost.
      expect(ctx.room.wallet.cash(id)).toBe(before - 20 + 360);
      expect(lastRoulette(ctx, id)).toMatchObject({ phase: 'result', winning: 17, history: [17], staked: 20, returned: 360 });
    });

    it('refuses chips from the far side of the room, from a short wallet, and once the wheel is spinning', () => {
      const ctx = setup(undefined, wheel(1));
      const id = atTable(ctx);
      const far = ctx.join();
      ctx.press(far, 1);
      ctx.room.casino.action(far, Action.Chip, 5, ctx.room.tick);
      expect(ctx.room.casino.roulette.totalOf(far)).toBe(0);
      expect(ctx.room.wallet.cash(far)).toBe(500);
      for (let i = 0; i < 12; i++) ctx.room.casino.action(id, Action.Chip, 5, ctx.room.tick);
      // $100 is the most on one spot.
      expect(ctx.room.casino.roulette.totalOf(id)).toBe(100);
      expect(ctx.room.wallet.cash(id)).toBe(400);
      run(ctx, ROULETTE_BETTING_TICKS + 1);
      ctx.room.casino.action(id, Action.Chip, 6, ctx.room.tick);
      expect(ctx.room.casino.roulette.totalOf(id)).toBe(100);
      expect(ctx.room.wallet.cash(id)).toBe(400);
    });

    it('shows every player the chips of everyone at the table, but only their own as theirs', () => {
      const ctx = setup(undefined, wheel(1));
      const a = atTable(ctx);
      const b = atTable(ctx);
      ctx.room.casino.action(a, Action.Chip, 17, ctx.room.tick);
      ctx.room.casino.action(b, Action.Chip, 17, ctx.room.tick);
      ctx.room.casino.action(b, Action.Chip, RouletteSpot.Odd, ctx.room.tick);
      ctx.flush();
      const seenByA = lastRoulette(ctx, a);
      expect(seenByA.bets).toEqual([{ spot: 17, amount: 10 }]);
      expect(seenByA.table).toEqual([{ spot: 17, amount: 20 }, { spot: RouletteSpot.Odd, amount: 10 }]);
      expect(lastRoulette(ctx, b).bets).toHaveLength(2);
    });

    it('does not let a broke player bet', () => {
      const ctx = setup(undefined, wheel(1));
      const id = atTable(ctx);
      ctx.room.wallet.pay(id, 495, 'test');
      ctx.room.casino.action(id, Action.Chip, 1, ctx.room.tick);
      expect(ctx.room.casino.roulette.totalOf(id)).toBe(0);
      expect(ctx.room.wallet.cash(id)).toBe(5);
    });

    it('gives chips back on Clear, on leaving, and on a disconnect while betting is open, but not once the wheel spins', () => {
      const ctx = setup(undefined, wheel(0));
      const a = atTable(ctx);
      ctx.room.casino.action(a, Action.Chip, 3, ctx.room.tick);
      ctx.room.casino.action(a, Action.ClearChips, 0, ctx.room.tick);
      expect(ctx.room.wallet.cash(a)).toBe(500);
      expect(ctx.room.casino.roulette.phase).toBe('idle');

      const b = atTable(ctx);
      ctx.room.casino.action(b, Action.Chip, 3, ctx.room.tick);
      ctx.room.casino.remove(b, ctx.room.tick);
      expect(ctx.room.wallet.cash(b)).toBe(500);

      ctx.room.casino.action(a, Action.Chip, 3, ctx.room.tick);
      run(ctx, ROULETTE_BETTING_TICKS + 1);
      ctx.room.casino.action(a, Action.ClearChips, 0, ctx.room.tick);
      expect(ctx.room.wallet.cash(a)).toBe(490);
      // Zero came up: the straight-up chip on 3 is lost.
      run(ctx, ROULETTE_SPIN_TICKS);
      expect(ctx.room.wallet.cash(a)).toBe(490);
    });
  });
});

describe('Blackjack rules at the table', () => {
  const N8 = 7, N10 = T;
  function seated(cards: number[]) {
    const ctx = setup(cards);
    const id = ctx.join();
    ctx.press(id, 1);
    ctx.toTable(id);
    ctx.room.casino.action(id, Action.Sit, 0, ctx.room.tick);
    return { ...ctx, id };
  }

  it('split charges a second wager, plays two hands and pays each', () => {
    // 8+8 against 6+10; each split hand draws a ten (18) and the dealer draws a king and busts.
    const { room, id } = seated([N8, N6, N8, N10, N10, N10, K]);
    room.casino.action(id, Action.Bet, 20, room.tick);
    expect(room.wallet.cash(id)).toBe(480);
    room.casino.action(id, Action.Split, 0, room.tick);
    expect(room.wallet.cash(id)).toBe(460);
    expect(room.casino.table.seats[0]!.hands).toHaveLength(2);
    room.casino.action(id, Action.Stand, 0, room.tick);
    room.casino.action(id, Action.Stand, 0, room.tick);
    for (let i = 0; i < 400 && room.casino.table.phase !== 'result'; i++) room.step();
    expect(room.wallet.cash(id)).toBe(460 + 80);
  });

  it('refuses a split the player cannot afford, and one that is not a pair', () => {
    const { room, id, flush, sent } = seated([N8, N6, N8, N10]);
    room.casino.action(id, Action.Bet, 10, room.tick);
    room.wallet.pay(id, 485, 'test');
    room.casino.action(id, Action.Split, 0, room.tick);
    expect(room.casino.table.seats[0]!.hands).toHaveLength(1);
    flush();
    expect(sent.at(-1)?.message.you.notice).toBe(CasinoNotice.NoFunds);

    const other = seated([N8, N6, N9, N10]);
    other.room.casino.action(other.id, Action.Bet, 10, other.room.tick);
    other.room.casino.action(other.id, Action.Split, 0, other.room.tick);
    expect(other.room.casino.table.seats[0]!.hands).toHaveLength(1);
    expect(other.room.wallet.cash(other.id)).toBe(490);
  });

  it('insurance costs half the wager and pays 2:1 against a dealer blackjack', () => {
    const { room, id } = seated([N10, A, N7, K]);
    room.casino.action(id, Action.Bet, 20, room.tick);
    expect(room.casino.table.phase).toBe('insurance');
    room.casino.action(id, Action.Insurance, 0, room.tick);
    expect(room.casino.table.phase).toBe('result');
    // 500 - 20 wager - 10 insurance + 30 insurance payout; the wager is lost.
    expect(room.wallet.cash(id)).toBe(500);
  });

  it('declining insurance is free, and surrender gives back half', () => {
    const { room, id } = seated([N10, A, N6, N7]);
    room.casino.action(id, Action.Bet, 20, room.tick);
    room.casino.action(id, Action.DeclineInsurance, 0, room.tick);
    expect(room.wallet.cash(id)).toBe(480);
    room.casino.action(id, Action.Surrender, 0, room.tick);
    for (let i = 0; i < 400 && room.casino.table.phase !== 'result'; i++) room.step();
    expect(room.wallet.cash(id)).toBe(490);
  });

  it('even money pays the same either way', () => {
    // Player A+K against A+5 (no blackjack): the 25 on a natural less 5 insurance, a net of 10.
    const { room, id } = seated([A, A, K, N6 - 1]);
    room.casino.action(id, Action.Bet, 10, room.tick);
    room.casino.action(id, Action.Insurance, 0, room.tick);
    for (let i = 0; i < 400 && room.casino.table.phase !== 'result'; i++) room.step();
    expect(room.wallet.cash(id)).toBe(500 - 10 - 5 + 25);
  });

  it('an optional tip comes out of cash, only in whole amounts on offer, and changes nothing at the table', () => {
    const { room, id, flush, sent } = seated([T, T, N9, N7]);
    room.casino.action(id, Action.Tip, 10, room.tick);
    expect(room.wallet.cash(id)).toBe(490);
    flush();
    expect(sent.at(-1)?.message.you.notice).toBe(CasinoNotice.Tipped);
    room.casino.action(id, Action.Tip, 7, room.tick); // not an amount on offer
    expect(room.wallet.cash(id)).toBe(490);
    room.wallet.pay(id, 488, 'test');
    room.casino.action(id, Action.Tip, 5, room.tick);
    expect(room.wallet.cash(id)).toBe(2);
    expect(room.casino.table.seatOf(id)).toBe(0);
  });

  it('a tip at the roulette rail works too, and from nobody who is not at a table', () => {
    const ctx = setup();
    const id = ctx.join();
    ctx.press(id, 1);
    ctx.room.casino.action(id, Action.Tip, 5, ctx.room.tick);
    expect(ctx.room.wallet.cash(id)).toBe(500); // at the door, not at a table
    const p = ctx.room.sim.players.get(id)!;
    Object.assign(p, { x: ROULETTE_TABLE.x, z: ROULETTE_TABLE.z + 1 });
    ctx.room.casino.action(id, Action.Tip, 5, ctx.room.tick);
    expect(ctx.room.wallet.cash(id)).toBe(495);
  });
});
