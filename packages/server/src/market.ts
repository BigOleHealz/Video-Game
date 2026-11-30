import {
  emptyInventory,
  GOOD_INFO,
  GOODS,
  HEAL,
  isDead,
  MARKET_STATE_TYPE,
  KEEPER_RETURN_SECONDS,
  MarketActionCode,
  MAX_CARRY,
  MAX_HEALTH,
  notice,
  REPAIR,
  REPAIR_REACH,
  REPAIR_STILL,
  RESTOCK_SECONDS,
  stallAt,
  STALLS,
  TICK_DT,
  VEHICLE_HEALTH,
  type Good,
  type Inventory,
  type MarketStateMessage,
  type MarketNotice,
  type Simulation,
  type Stall,
  type StallView,
} from '@game/shared';

const SECOND = Math.round(1 / TICK_DT);

/** What the market needs from the rest of the room. */
export interface MarketHooks {
  /** Puts a shopkeeper at their post; returns their id. */
  post(x: number, z: number, yaw: number, look: number): number;
  isAlive(id: number): boolean;
  pay(id: number, amount: number, reason: string): boolean;
}

interface Counter {
  keeper: number;
  /** Tick a new keeper arrives, 0 while one is there. */
  returnAt: number;
  view: StallView;
}

interface Shopper {
  items: Inventory;
  notice: number;
  /** Bumped on each reply, so the same notice twice still shows twice. */
  noticeSeq: number;
  dirty: boolean;
}

/**
 * Server side of Harbor Key Market (shared/market): stock per counter, the shopkeepers, and each player's
 * inventory. State goes to everyone when a counter changes and to a player when their own inventory or reply
 * does, so a quiet market sends nothing.
 */
export class Market {
  private counters: Counter[];
  /** The counters this layout has: none without the market halls (the mainland on its own). */
  private stalls: readonly Stall[];
  private shoppers = new Map<number, Shopper>();
  private revision = 1;
  private sentRevision = 0;
  private nextRestock = RESTOCK_SECONDS * SECOND;

  constructor(
    private sim: Simulation,
    private hooks: MarketHooks,
  ) {
    this.stalls = sim.layout.buildings.some((b) => b.kind === 'market') ? STALLS : [];
    this.counters = this.stalls.map((s) => ({ keeper: hooks.post(s.keeper.x, s.keeper.z, s.keeper.yaw, s.look), returnAt: 0, view: { down: false, stock: { ...s.stock } } }));
  }

  join(id: number): void {
    this.shoppers.set(id, { items: emptyInventory(), notice: 0, noticeSeq: 0, dirty: true });
  }

  remove(id: number): void {
    this.shoppers.delete(id);
  }

  items(id: number): Inventory {
    return this.shoppers.get(id)?.items ?? emptyInventory();
  }

  /** Empties a player's inventory and returns what they had (it goes in the bag they drop on death). */
  takeAll(id: number): Partial<Inventory> {
    const s = this.shoppers.get(id);
    if (!s) return {};
    const out: Partial<Inventory> = {};
    for (const g of GOODS) if (s.items[g]) out[g] = s.items[g];
    s.items = emptyInventory();
    s.dirty = true;
    return out;
  }

  /** Adds goods to a player's inventory (a picked-up bag). */
  give(id: number, items: Partial<Inventory>): void {
    const s = this.shoppers.get(id);
    if (!s) return;
    for (const g of GOODS) if (items[g]) s.items[g] = Math.min(MAX_CARRY, s.items[g] + items[g]!);
    s.dirty = true;
  }

  stall(index: number): StallView | undefined {
    return this.counters[index]?.view;
  }

  keeper(index: number): number {
    return this.counters[index]?.keeper ?? 0;
  }

  action(id: number, action: number, stallIndex: number, item: number): void {
    const s = this.shoppers.get(id);
    const p = this.sim.players.get(id);
    if (!s || !p || isDead(p)) return;
    const reply = (text: MarketNotice): void => {
      s.notice = notice(text);
      s.noticeSeq = (s.noticeSeq + 1) & 0xff;
      s.dirty = true;
    };
    const good: Good | undefined = GOODS[item];
    if (action === MarketActionCode.Use) {
      if (!good) return;
      if (p.vehicle) return reply('Get out of the car first.');
      return reply(this.use(id, s, good));
    }
    if (action !== MarketActionCode.Buy && action !== MarketActionCode.Take && action !== MarketActionCode.TakeAll) return;
    if (p.vehicle) return reply('Get out of the car first.');
    const at = stallAt(p.x, p.z);
    if (!at || at.id !== stallIndex) return reply('Walk up to a counter.');
    const counter = this.counters[at.id];
    if (!counter) return reply('Walk up to a counter.');
    const down = counter.view.down;
    if (action === MarketActionCode.Buy && down) return reply('The counter is unattended.');
    if (action !== MarketActionCode.Buy && !down) return reply('The shopkeeper is serving customers.');
    if (action === MarketActionCode.TakeAll) {
      if (!GOODS.some((g) => counter.view.stock[g] > 0)) return reply('Sold out.');
      for (const g of GOODS) {
        s.items[g] = Math.min(MAX_CARRY, s.items[g] + counter.view.stock[g]);
        counter.view.stock[g] = 0;
      }
      this.revision++;
      return reply('Collected the remaining stock.');
    }
    if (!good) return;
    if (counter.view.stock[good] <= 0) return reply('Sold out.');
    if (s.items[good] >= MAX_CARRY) return reply('Your pockets are full.');
    if (action === MarketActionCode.Buy && !this.hooks.pay(id, GOOD_INFO[good].price, `bought ${good}`)) return reply('You need more cash for that.');
    counter.view.stock[good]--;
    s.items[good]++;
    this.revision++;
    reply(action === MarketActionCode.Buy ? 'Bought it.' : 'Collected it.');
  }

  private use(id: number, s: Shopper, good: Good): MarketNotice {
    if (s.items[good] <= 0) return 'You do not have that.';
    const p = this.sim.players.get(id)!;
    const heal = HEAL[good];
    if (heal) {
      const health = p.health ?? MAX_HEALTH;
      if (health >= MAX_HEALTH) return 'You already have full health.';
      p.health = Math.min(MAX_HEALTH, health + heal);
    } else {
      // A repair kit: the nearest damaged, empty, nearly still car beside you.
      let best = null;
      let bestD = REPAIR_REACH;
      for (const v of this.sim.vehicles.values()) {
        const health = v.health ?? VEHICLE_HEALTH;
        if (v.wrecked || health <= 0 || health >= VEHICLE_HEALTH || v.driver || v.ai || Math.abs(v.speed) > REPAIR_STILL || Math.abs(v.y - p.y) > 2.1) continue;
        const d = Math.hypot(v.x - p.x, v.z - p.z);
        if (d < bestD) {
          best = v;
          bestD = d;
        }
      }
      if (!best) return 'Stand beside a damaged, empty car.';
      best.health = Math.min(VEHICLE_HEALTH, (best.health ?? VEHICLE_HEALTH) + REPAIR);
    }
    s.items[good]--;
    return 'Used it.';
  }

  step(tick: number): void {
    this.stalls.forEach((stall, i) => {
      const c = this.counters[i]!;
      if (!c.view.down && !this.hooks.isAlive(c.keeper)) {
        c.view.down = true;
        c.returnAt = tick + KEEPER_RETURN_SECONDS * SECOND;
        this.revision++;
      } else if (c.view.down && tick >= c.returnAt) {
        c.keeper = this.hooks.post(stall.keeper.x, stall.keeper.z, stall.keeper.yaw, stall.look);
        c.view = { down: false, stock: { ...stall.stock } };
        c.returnAt = 0;
        this.revision++;
      }
    });
    if (tick >= this.nextRestock) {
      this.nextRestock = tick + RESTOCK_SECONDS * SECOND;
      this.stalls.forEach((stall, i) => {
        const c = this.counters[i]!;
        if (!c.view.down) c.view.stock = { ...stall.stock };
      });
      this.revision++;
    }
  }

  /** The message for one player. */
  stateFor(id: number): MarketStateMessage {
    const s = this.shoppers.get(id);
    return {
      type: MARKET_STATE_TYPE,
      revision: this.revision,
      stalls: this.counters.map((c) => ({ down: c.view.down, stock: { ...c.view.stock } })),
      you: { items: { ...(s?.items ?? emptyInventory()) }, notice: s?.notice ?? 0, noticeSeq: s?.noticeSeq ?? 0 },
    };
  }

  /** Sends the state to everyone after a counter changed, and to anyone whose own part changed. */
  flush(players: Iterable<number>, send: (id: number, message: MarketStateMessage) => void): void {
    const all = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    for (const id of players) {
      const s = this.shoppers.get(id);
      if (!s || (!all && !s.dirty)) continue;
      s.dirty = false;
      send(id, this.stateFor(id));
    }
  }
}
