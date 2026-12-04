import {
  bagHauling,
  bagRefusal,
  FISH,
  FISH_MARKET_STATE_TYPE,
  FISHMONGER,
  fishNotice,
  fishStallAt,
  DEMAND_RECOVER_PER_TICK,
  DEMAND_FLOOR,
  FishSale,
  inWater,
  isHaul,
  isDead,
  priceSale,
  TICK_HZ,
  type BagFish,
  type FishKind,
  type FishMarketStateMessage,
  type Hauler,
  type FishNotice,
  type ReceiptLine,
  type Simulation,
} from '@game/shared';

export interface FishMarketHooks {
  /** Posts a standing person (a ped who stays put) and returns their id. */
  post(x: number, z: number, yaw: number, look: number): number;
  isAlive(id: number): boolean;
  give(id: number, amount: number, reason: string): void;
}

/** The fishmonger's look (a pedestrian look index) and how long a killed one stays away. */
const FISHMONGER_LOOK = 6;
const RETURN_SECONDS = 120;

interface Diver {
  bag: BagFish[];
  /** Per species' price demand, 0.5..1. */
  demand: number[];
  notice: number;
  noticeSeq: number;
  receiptSeq: number;
  receipt: ReceiptLine[];
  dirty: boolean;
}

/**
 * Server side of the fish market (shared/fish-market.ts): each diver's catch bag, the stall's prices and the fishmonger
 * behind the counter. Spearfishing asks `canStore` before a fish is taken and `store` when it is; selling at the stall
 * pays the wallet once for what the *server* holds. The bag is session-only: it goes when the diver dies or leaves.
 * Everyone is told who is hauling a heavy fish (so they can draw it); a diver alone gets their own bag and receipt.
 */
export class FishMarket {
  private readonly divers = new Map<number, Diver>();
  private monger = -1;
  private returnAt = 0;
  private haulersRevision = 0;
  private sentHaulers = -1;

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: FishMarketHooks,
    /** Whether the world has the jetty head the stall stands on. */
    readonly built = true,
  ) {
    if (built) this.monger = hooks.post(FISHMONGER.x, FISHMONGER.z, FISHMONGER.yaw, FISHMONGER_LOOK);
  }

  join(id: number): void {
    this.divers.set(id, { bag: [], demand: FISH.map(() => 1), notice: 0, noticeSeq: 0, receiptSeq: 0, receipt: [], dirty: true });
  }

  remove(id: number): void {
    const d = this.divers.get(id);
    if (d && bagHauling(d.bag)) this.haulersRevision++;
    this.divers.delete(id);
  }

  /** The fish in a player's bag (a copy), for tests and the room. */
  bag(id: number): BagFish[] {
    return [...(this.divers.get(id)?.bag ?? [])];
  }

  /** Whether the fishmonger is at the counter. */
  get present(): boolean {
    return this.monger >= 0 && this.hooks.isAlive(this.monger);
  }

  /** Whether `id`'s bag takes this fish now. A refusal is told to the diver. */
  canStore(id: number, kind: FishKind, lengthCm: number): boolean {
    const d = this.divers.get(id);
    if (!d) return false;
    const why = bagRefusal(d.bag, { kind, lengthCm });
    if (!why) return true;
    this.reply(d, why === 'full' ? 'Bag full. Sell your catch.' : 'Too heavy to carry with other fish.');
    return false;
  }

  store(id: number, fish: BagFish): boolean {
    const d = this.divers.get(id);
    if (!d || bagRefusal(d.bag, fish)) return false;
    d.bag.push(fish);
    d.dirty = true;
    if (bagHauling(d.bag)) this.haulersRevision++;
    return true;
  }

  /** One player's sale at the stall. Anything out of place is answered or ignored, never trusted. */
  sell(id: number, sale: FishSale): void {
    const d = this.divers.get(id);
    const p = this.sim.players.get(id);
    if (!d || !p || isDead(p) || p.down) return;
    if (p.vehicle || p.ride || inWater(p) || !fishStallAt(p.x, p.z) || !this.present) return this.reply(d, 'Walk up to the fish stall.');
    if (!d.bag.length) return this.reply(d, 'Nothing to sell.');
    const result = priceSale(d.bag, d.demand, sale === FishSale.KeepTrophies);
    if (!result.sold.length) return this.reply(d, 'Nothing to sell.');
    const wasHauling = bagHauling(d.bag);
    d.bag = result.kept;
    d.demand = result.demand;
    d.receipt = result.sold.map((s) => ({ fish: s.fish, price: s.price }));
    d.receiptSeq = (d.receiptSeq + 1) & 0xff;
    this.hooks.give(id, result.total, 'the fish market');
    this.reply(d, 'Sold.');
    if (wasHauling !== bagHauling(d.bag)) this.haulersRevision++;
  }

  /** Brings the fishmonger back after a while, recovers prices, and drops the bag of anyone who died. */
  step(tick: number): void {
    if (this.built) {
      if (this.monger >= 0 && !this.hooks.isAlive(this.monger)) {
        this.monger = -1;
        this.returnAt = tick + RETURN_SECONDS * TICK_HZ;
      } else if (this.monger < 0 && this.returnAt && tick >= this.returnAt) {
        this.returnAt = 0;
        this.monger = this.hooks.post(FISHMONGER.x, FISHMONGER.z, FISHMONGER.yaw, FISHMONGER_LOOK);
      }
    }
    const recover = tick % TICK_HZ === 0;
    for (const [id, d] of this.divers) {
      const p = this.sim.players.get(id);
      if (p && isDead(p) && d.bag.length) {
        if (bagHauling(d.bag)) this.haulersRevision++;
        d.bag = [];
        d.dirty = true;
      }
      if (recover) {
        for (let i = 0; i < d.demand.length; i++) if (d.demand[i]! < 1) d.demand[i] = Math.min(1, Math.max(DEMAND_FLOOR, d.demand[i]!) + DEMAND_RECOVER_PER_TICK * TICK_HZ);
      }
    }
  }

  /** The haulers' list to everyone when it changes, and a diver's own state when their bag or a stall reply changed. */
  flush(players: Iterable<number>, send: (id: number, message: FishMarketStateMessage) => void): void {
    const all = this.haulersRevision !== this.sentHaulers;
    this.sentHaulers = this.haulersRevision;
    const haulers = all ? this.haulers() : [];
    for (const id of players) {
      const d = this.divers.get(id);
      if (!d || (!all && !d.dirty)) continue;
      d.dirty = false;
      send(id, {
        type: FISH_MARKET_STATE_TYPE,
        haulers: all ? haulers : this.haulers(),
        bag: d.bag,
        demand: d.demand,
        notice: d.notice,
        noticeSeq: d.noticeSeq,
        receiptSeq: d.receiptSeq,
        receipt: d.receipt,
      });
    }
  }

  private haulers(): Hauler[] {
    const out: Hauler[] = [];
    for (const [id, d] of this.divers) {
      const haul = d.bag.find(isHaul);
      if (haul) out.push({ id, kind: haul.kind, lengthCm: haul.lengthCm });
    }
    return out;
  }

  private reply(d: Diver, text: FishNotice): void {
    d.notice = fishNotice(text);
    d.noticeSeq = (d.noticeSeq + 1) & 0xff;
    d.dirty = true;
  }
}
