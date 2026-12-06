import { randomInt } from 'node:crypto';
import {
  BLACKJACK_SEATS,
  BLACKJACK_TABLE,
  BlackjackTable,
  CASINO_ARRIVE,
  CASINO_DOOR,
  CASINO_DOOR_WALK,
  CASINO_EXIT_WALK,
  CASINO_DOOR_EXIT,
  CASINO_EXIT_PAD,
  CasinoActionCode,
  CasinoNotice,
  distance2,
  inCasinoRoom,
  MessageType,
  ROULETTE_CHIP,
  ROULETTE_REACH,
  ROULETTE_TABLE,
  RouletteTable,
  type RouletteWire,
  SEAT_REACH,
  SLOT_COOLDOWN_TICKS,
  SLOT_MACHINES,
  slotMachineAt,
  slotStakesFor,
  slotPayout,
  spinReels,
  createRng,
  shuffledShoe,
  TABLE_REACH,
  TIP_AMOUNTS,
  type CasinoRecord,
  type CasinoStateMessage,
  type Simulation,
  type SlotSpinWire,
  type Wallet,
} from '@game/shared';

/** A seated player pushed further than this from their seat is put back. */
const SEAT_DRIFT = 0.25;

/** Unpredictable [0, 1): the deck can't be worked out from the cards on show. */
const secureRandom = (): number => randomInt(0x100000000) / 0x100000000;

/** A shoe source that shuffles from one seeded stream: the same seed deals the same rounds. For tests only; never the default. */
export function seededDecks(seed: number): () => number[] {
  const rng = createRng(seed);
  return () => shuffledShoe(() => rng.next());
}

/** A seeded source of [0, 1) for the slot reels. For tests only; never the default. */
export function seededRandom(seed: number): () => number {
  const rng = createRng(seed + 1);
  return () => rng.next();
}

export interface CasinoOptions {
  /** Shoe source (a shuffled six decks, dealt from the end). Tests hand in a stacked one. */
  makeDeck?: () => number[];
  /** Source of [0, 1) for the slot reels. Tests hand in a fixed one. */
  random?: () => number;
}

const NO_SPIN: SlotSpinWire = { seq: 0, machine: -1, reels: [0, 0, 0], stake: 0, payout: 0 };

type Send = (playerId: number, message: CasinoStateMessage) => void;

/**
 * The casino: the door, the gaming room and its blackjack table, between the world and the wallet.
 * The rules live in shared/casino; this moves players, charges and pays through the Wallet, and tells each
 * player in the room what the table looks like. Costs nothing per tick while nobody is inside.
 */
export class Casino {
  readonly table: BlackjackTable;
  readonly roulette: RouletteTable;
  private readonly inside = new Set<number>();
  private readonly records = new Map<number, CasinoRecord>();
  private readonly notices = new Map<number, number>();
  private readonly pending = new Set<number>();
  /** Players who just left: they get one last message saying so. */
  private readonly left = new Set<number>();
  /** Players inside who have walked into the lobby, past CASINO_EXIT_WALK.armed: only they walk out through the doorway. */
  private readonly armed = new Set<number>();
  /** Each player's last slot spin, and the tick they may spin again. */
  private readonly spins = new Map<number, SlotSpinWire>();
  private readonly spinAfter = new Map<number, number>();
  private readonly random: () => number;
  private sentRevision = -1;

  constructor(
    private readonly sim: Simulation,
    private readonly wallet: Wallet,
    options: CasinoOptions = {},
  ) {
    this.random = options.random ?? secureRandom;
    this.roulette = new RouletteTable(this.random);
    this.table = new BlackjackTable(options.makeDeck ?? (() => shuffledShoe(secureRandom)));
  }

  isInside(id: number): boolean {
    return this.inside.has(id);
  }

  get playersInside(): number {
    return this.inside.size;
  }

  /** The Use button: through the street door, back out, or into a seat. */
  use(id: number, tick: number): void {
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || (p.health ?? 1) <= 0) return;
    if (!this.inside.has(id)) {
      if (distance2(p.x, p.z, CASINO_DOOR.x, CASINO_DOOR.z) <= CASINO_DOOR.radius) this.enter(id);
      return;
    }
    if (this.table.seatOf(id) >= 0) return;
    if (distance2(p.x, p.z, CASINO_EXIT_PAD.x, CASINO_EXIT_PAD.z) <= CASINO_EXIT_PAD.radius) return this.exit(id, tick, true);
    let best = -1;
    let bestDistance = SEAT_REACH;
    BLACKJACK_SEATS.forEach((seat, i) => {
      const d = distance2(p.x, p.z, seat.x, seat.z);
      if (this.table.seats[i]!.player === 0 && d <= bestDistance) {
        best = i;
        bestDistance = d;
      }
    });
    if (best >= 0) this.sit(id, best);
  }

  /** A button press from the casino panel. Ignored from anyone not in the room. */
  action(id: number, action: number, arg: number, tick: number): void {
    if (!this.inside.has(id)) return;
    const table = this.table;
    const seat = table.seatOf(id);
    switch (action) {
      case CasinoActionCode.Sit: {
        const p = this.sim.players.get(id);
        if (!p || seat >= 0) return;
        if (distance2(p.x, p.z, BLACKJACK_TABLE.x, BLACKJACK_TABLE.z) > TABLE_REACH) return this.notice(id, CasinoNotice.TooFar);
        if (!this.sit(id, arg)) this.notice(id, CasinoNotice.SeatTaken);
        return;
      }
      case CasinoActionCode.Leave:
        if (seat >= 0) this.stand(id, tick);
        return;
      case CasinoActionCode.Bet: {
        if (seat < 0) return;
        if (!table.canBet(id, arg)) return this.notice(id, CasinoNotice.Busy);
        const previous = table.betOf(id);
        // Swapping a wager only needs the difference.
        const change = arg - previous;
        if (change > 0 && !this.wallet.pay(id, change, 'Blackjack wager')) return this.notice(id, CasinoNotice.NoFunds);
        if (change < 0) this.wallet.give(id, -change, 'Blackjack wager returned');
        table.bet(id, arg, tick);
        break;
      }
      case CasinoActionCode.Spin:
        this.spin(id, arg, tick);
        return;
      case CasinoActionCode.Chip:
        this.chip(id, arg, tick);
        return;
      case CasinoActionCode.ClearChips: {
        const back = this.roulette.clear(id);
        if (back > 0) this.wallet.give(id, back, 'Roulette bets returned');
        this.pending.add(id);
        return;
      }
      case CasinoActionCode.Hit:
        if (!table.hit(id, tick)) return this.notice(id, CasinoNotice.NotYourTurn);
        break;
      case CasinoActionCode.Stand:
        if (!table.stand(id, tick)) return this.notice(id, CasinoNotice.NotYourTurn);
        break;
      case CasinoActionCode.Double: {
        if (!table.canDouble(id)) return this.notice(id, CasinoNotice.NotYourTurn);
        if (!this.wallet.pay(id, this.handBet(seat), 'Blackjack double down')) return this.notice(id, CasinoNotice.NoFunds);
        table.double(id, tick);
        break;
      }
      case CasinoActionCode.Split: {
        if (!table.canSplit(id)) return this.notice(id, CasinoNotice.NotYourTurn);
        if (!this.wallet.pay(id, this.handBet(seat), 'Blackjack split')) return this.notice(id, CasinoNotice.NoFunds);
        table.split(id, tick);
        break;
      }
      case CasinoActionCode.Surrender:
        if (!table.surrender(id, tick)) return this.notice(id, CasinoNotice.NotYourTurn);
        break;
      case CasinoActionCode.Insurance: {
        if (!table.canInsure(id)) return this.notice(id, CasinoNotice.Busy);
        if (!this.wallet.pay(id, table.insuranceCost(id), 'Blackjack insurance')) return this.notice(id, CasinoNotice.NoFunds);
        table.insure(id, tick);
        break;
      }
      case CasinoActionCode.DeclineInsurance:
        if (!table.declineInsurance(id, tick)) return this.notice(id, CasinoNotice.Busy);
        break;
      case CasinoActionCode.Tip:
        this.tip(id, arg);
        return;
      default:
        return;
    }
    this.settleMoney();
  }

  /** The wager on the hand being played (what a double or a split costs again). */
  private handBet(seat: number): number {
    return this.table.seats[seat]?.hands[this.table.activeHand]?.bet ?? 0;
  }

  /** An optional tip for the dealer, from a player at the blackjack table or the roulette rail. Nothing is owed and nothing changes at the table. */
  private tip(id: number, amount: number): void {
    const p = this.sim.players.get(id);
    if (!p || !TIP_AMOUNTS.includes(amount)) return;
    const atBlackjack = this.table.seatOf(id) >= 0;
    const atRoulette = distance2(p.x, p.z, ROULETTE_TABLE.x, ROULETTE_TABLE.z) <= ROULETTE_REACH + 0.6;
    if (!atBlackjack && !atRoulette) return this.notice(id, CasinoNotice.TooFar);
    if (!this.wallet.pay(id, amount, 'Dealer tip')) return this.notice(id, CasinoNotice.NoFunds);
    this.notice(id, CasinoNotice.Tipped);
  }

  /** One $10 chip on a roulette spot, from anyone standing at the roulette table. */
  private chip(id: number, spot: number, tick: number): void {
    const p = this.sim.players.get(id);
    if (!p || this.table.seatOf(id) >= 0) return this.notice(id, CasinoNotice.Busy);
    if (distance2(p.x, p.z, ROULETTE_TABLE.x, ROULETTE_TABLE.z) > ROULETTE_REACH) return this.notice(id, CasinoNotice.TooFar);
    if (!this.roulette.canBet(id, spot)) return this.notice(id, CasinoNotice.Busy);
    if (!this.wallet.pay(id, ROULETTE_CHIP, 'Roulette chip')) return this.notice(id, CasinoNotice.NoFunds);
    this.roulette.bet(id, spot, tick);
  }

  /** One pull of the handle at the machine the player stands in front of: the stake goes in, the payout (if any) comes back. */
  private spin(id: number, stake: number, tick: number): void {
    const p = this.sim.players.get(id);
    if (!p || this.table.seatOf(id) >= 0) return this.notice(id, CasinoNotice.Busy);
    const machine = slotMachineAt(p.x, p.z);
    if (machine < 0) return this.notice(id, CasinoNotice.TooFar);
    // The salon's machines take the salon's stakes and the floor's take the floor's.
    if (!slotStakesFor(SLOT_MACHINES[machine]!.salon).includes(stake)) return this.notice(id, CasinoNotice.Busy);
    if (tick < (this.spinAfter.get(id) ?? 0)) return this.notice(id, CasinoNotice.Busy);
    if (!this.wallet.pay(id, stake, 'Slot machine wager')) return this.notice(id, CasinoNotice.NoFunds);
    const reels = spinReels(this.random);
    const payout = slotPayout(reels, stake);
    if (payout > 0) this.wallet.give(id, payout, 'Slot machine payout');
    this.spinAfter.set(id, tick + SLOT_COOLDOWN_TICKS);
    this.spins.set(id, { seq: ((this.spins.get(id)?.seq ?? 0) + 1) & 0xffff, machine, reels: [reels[0], reels[1], reels[2]], stake, payout });
    this.pending.add(id);
  }

  /** Once per server tick, after movement. */
  step(tick: number): void {
    this.walkThroughDoors(tick);
    if (this.inside.size === 0 && this.table.phase === 'idle' && this.roulette.phase === 'idle') return;
    this.table.step(tick);
    this.roulette.step(tick);
    this.settleMoney();
    for (const id of [...this.inside]) {
      const p = this.sim.players.get(id);
      // Respawned or removed: they are no longer in the room.
      if (!p || !inCasinoRoom(p.x, p.z)) {
        this.exit(id, tick, false);
        continue;
      }
      const seat = this.table.seatOf(id);
      if (seat >= 0) {
        const at = BLACKJACK_SEATS[seat]!;
        if (distance2(p.x, p.z, at.x, at.z) > SEAT_DRIFT) this.place(id, at.x, at.z, p.yaw);
      }
    }
  }

  /** Doors that open on approach: walking into the street door goes in, walking into the lobby's doorway comes out. */
  private walkThroughDoors(tick: number): void {
    for (const [id, p] of this.sim.players) {
      if (p.vehicle !== 0 || (p.health ?? 1) <= 0) continue;
      if (!this.inside.has(id)) {
        if (p.x <= CASINO_DOOR_WALK.x && p.x > CASINO_DOOR_WALK.x - 2 && Math.abs(p.z - CASINO_DOOR.z) <= CASINO_DOOR_WALK.halfWidth && p.y < CASINO_DOOR_WALK.top) this.enter(id);
      } else {
        if (p.z <= CASINO_EXIT_WALK.armed) this.armed.add(id);
        if (this.armed.has(id) && this.table.seatOf(id) < 0 && p.z >= CASINO_EXIT_WALK.z && Math.abs(p.x - CASINO_EXIT_PAD.x) <= CASINO_EXIT_WALK.halfWidth) this.exit(id, tick, true);
      }
    }
  }

  /** Sends each player in the room the table if it changed (or they just arrived). */
  flush(send: Send): void {
    const revision = this.table.revision + this.roulette.revision;
    if (revision !== this.sentRevision) {
      this.sentRevision = revision;
      for (const id of this.inside) this.pending.add(id);
    }
    for (const id of this.pending) if (this.inside.has(id)) send(id, this.stateFor(id, true));
    for (const id of this.left) send(id, this.stateFor(id, false));
    this.pending.clear();
    this.left.clear();
    this.notices.clear();
  }

  /** A disconnect: stand up (a wager not yet dealt comes back), and forget them. */
  remove(id: number, tick: number): void {
    if (this.table.seatOf(id) >= 0) this.table.leave(id, tick);
    this.refundChips(id);
    this.settleMoney();
    this.inside.delete(id);
    this.pending.delete(id);
    this.left.delete(id);
    this.armed.delete(id);
    this.notices.delete(id);
    this.records.delete(id);
    this.spins.delete(id);
    this.spinAfter.delete(id);
  }

  private enter(id: number): void {
    this.place(id, CASINO_ARRIVE.x, CASINO_ARRIVE.z, CASINO_ARRIVE.yaw);
    this.inside.add(id);
    this.pending.add(id);
  }

  /** Chips still on the roulette table while betting is open go back to their owner (the wheel hasn't turned yet). */
  private refundChips(id: number): void {
    const back = this.roulette.clear(id);
    if (back > 0) this.wallet.give(id, back, 'Roulette bets returned');
  }

  private exit(id: number, tick: number, teleport: boolean): void {
    if (this.table.seatOf(id) >= 0) this.table.leave(id, tick);
    this.refundChips(id);
    this.settleMoney();
    if (teleport) this.place(id, CASINO_DOOR_EXIT.x, CASINO_DOOR_EXIT.z, CASINO_DOOR_EXIT.yaw);
    this.inside.delete(id);
    this.armed.delete(id);
    this.pending.delete(id);
    this.left.add(id);
  }

  private sit(id: number, index: number): boolean {
    if (!this.table.sit(id, index)) return false;
    const at = BLACKJACK_SEATS[index]!;
    this.place(id, at.x, at.z, at.yaw);
    return true;
  }

  private stand(id: number, tick: number): void {
    const seat = this.table.seatOf(id);
    this.table.leave(id, tick);
    this.settleMoney();
    // Step back from the seat so the next player can't be blocked by someone standing in it.
    const at = BLACKJACK_SEATS[seat];
    if (at) this.place(id, at.x, at.z + 0.9, 0);
    this.pending.add(id);
  }

  private place(id: number, x: number, z: number, yaw: number): void {
    const p = this.sim.players.get(id);
    if (!p) return;
    Object.assign(p, { x, y: 0, z, vx: 0, vz: 0, yaw });
    this.sim.physics.placeCharacter(id, x, 0, z);
  }

  private notice(id: number, code: number): void {
    this.notices.set(id, code);
    this.pending.add(id);
  }

  /** Pays out what the table owes and keeps each player's win/loss record. */
  private settleMoney(): void {
    for (const { player, amount } of this.table.takePayouts()) this.wallet.give(player, amount, 'Blackjack payout');
    for (const { player, amount } of this.roulette.takePayouts()) this.wallet.give(player, amount, 'Roulette payout');
    for (const r of this.table.takeResults()) {
      const rec = this.record(r.player);
      if (r.side) {
        rec.net += r.payout - r.bet;
        continue;
      }
      if (r.outcome === 'win' || r.outcome === 'blackjack') {
        rec.wins++;
        rec.streak++;
      } else if (r.outcome === 'push') rec.pushes++;
      else {
        rec.losses++;
        rec.streak = 0;
      }
      rec.net += r.payout - r.bet;
    }
  }

  private record(id: number): CasinoRecord {
    let rec = this.records.get(id);
    if (!rec) {
      rec = { wins: 0, losses: 0, pushes: 0, streak: 0, net: 0 };
      this.records.set(id, rec);
    }
    return rec;
  }

  private rouletteFor(id: number): RouletteWire {
    const r = this.roulette;
    const round = r.roundOf(id);
    return { phase: r.phase, deadline: r.deadline, winning: r.phase === 'spin' || r.phase === 'result' ? r.winning : -1, history: [...r.history], bets: r.betsOf(id), table: r.totals(), staked: round?.staked ?? 0, returned: round?.returned ?? 0 };
  }

  private stateFor(id: number, inside: boolean): CasinoStateMessage {
    const view = this.table.view();
    return {
      type: MessageType.CasinoState,
      inside,
      revision: this.table.revision + this.roulette.revision,
      phase: view.phase,
      deadline: view.deadline,
      active: view.active,
      activeHand: view.activeHand,
      dealer: view.dealer,
      seats: view.seats.map((s) => ({
        player: s.player,
        bet: s.bet,
        state: s.state,
        outcome: s.outcome,
        payout: s.payout,
        insurance: s.insurance,
        insuranceOpen: s.insuranceOpen,
        hands: s.hands.map((h) => ({ bet: h.bet, state: h.state, outcome: h.outcome, payout: h.payout, doubled: h.doubled, cards: h.cards })),
      })),
      you: { seat: this.table.seatOf(id), cash: this.wallet.cash(id), notice: this.notices.get(id) ?? CasinoNotice.None, record: { ...this.record(id) }, slot: this.spins.get(id) ?? NO_SPIN },
      roulette: this.rouletteFor(id),
    };
  }
}
