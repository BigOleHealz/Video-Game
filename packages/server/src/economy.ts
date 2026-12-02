import {
  DROP_LIFETIME_TICKS,
  DROP_VIEW_RADIUS,
  isDead,
  MAX_DROPS,
  MAX_DROPS_PER_SNAPSHOT,
  NPC_CASH_MIN,
  NPC_CASH_SPREAD,
  PICKUP_HEIGHT,
  PICKUP_RADIUS,
  STARTING_CASH,
  type CashDrop,
  type Inventory,
  type Rng,
  type Simulation,
} from '@game/shared';

interface Drop extends CashDrop {
  cash: number;
  /** Market goods dropped with the cash (a dead player's inventory). */
  items?: Partial<Inventory>;
  expires: number;
}

export interface LedgerEntry {
  id: number;
  amount: number;
  reason: string;
}

/**
 * Server-side cash: one wallet per player, in memory while they play (a signed-in player's is restored on joining and saved by the
 * game server's write-behind saver, accounts/sessions.ts), and bags of cash on
 * the ground. It has the casino's Wallet shape (`cash`, `pay`, `give`), so anything that charges
 * or pays talks to it the same way.
 */
export class Economy {
  private balances = new Map<number, number>();
  readonly drops: Drop[] = [];
  /** Recent movements, newest last, for tests and later for stats. Trimmed to the last 256. */
  readonly ledger: LedgerEntry[] = [];
  private nextDrop = 1;
  /** Hands the goods in a picked-up bag to the taker (the market's inventories). */
  onItems?: (id: number, items: Partial<Inventory>) => void;

  constructor(
    private sim: Simulation,
    private rng: Rng,
    private startingCash = STARTING_CASH,
  ) {}

  cash(id: number): number {
    return this.balances.get(id) ?? 0;
  }

  /** Takes `amount` if the player has it. Returns false, and takes nothing, otherwise. */
  pay(id: number, amount: number, reason: string): boolean {
    if (!Number.isInteger(amount) || amount < 0 || this.cash(id) < amount) return false;
    this.balances.set(id, this.cash(id) - amount);
    if (amount > 0) this.log(id, -amount, reason);
    return true;
  }

  /** Adds `amount` (a whole number of dollars). */
  give(id: number, amount: number, reason: string): void {
    if (!Number.isInteger(amount) || amount <= 0) return;
    this.balances.set(id, this.cash(id) + amount);
    this.log(id, amount, reason);
  }

  /** A new player: their starting cash. */
  join(id: number): void {
    this.give(id, this.startingCash, 'starting cash');
  }

  /** A signed-in player's saved cash, on joining: replaces the starting cash. */
  restore(id: number, amount: number): void {
    const cash = Math.max(0, Math.floor(amount));
    this.balances.set(id, cash);
    this.log(id, cash, 'saved cash');
  }

  /** Forget a player who left (their cash goes with them until accounts keep it). */
  remove(id: number): void {
    this.balances.delete(id);
  }

  /** A player died at (x, y, z): all their cash, and the goods they carried, drop in a bag. */
  playerDied(id: number, x: number, y: number, z: number, tick: number, items?: Partial<Inventory>): void {
    const cash = this.cash(id);
    const goods = items && Object.values(items).some((n) => n) ? items : undefined;
    if (!cash && !goods) return;
    this.pay(id, cash, 'dropped on death');
    this.drop(x, y, z, cash, tick, goods);
  }

  /** A pedestrian or officer died: they leave the little cash they carried. */
  npcDied(x: number, y: number, z: number, tick: number): void {
    this.drop(x, y, z, NPC_CASH_MIN + this.rng.int(0, NPC_CASH_SPREAD), tick);
  }

  /** Loose cash on the ground (a dropped bag, later a heist bag). */
  drop(x: number, y: number, z: number, cash: number, tick: number, items?: Partial<Inventory>): void {
    if (cash <= 0 && !items) return;
    if (this.drops.length >= MAX_DROPS) this.drops.shift();
    this.drops.push({ id: this.nextDrop, x, y, z, cash, expires: tick + DROP_LIFETIME_TICKS, ...(items && { items }) });
    this.nextDrop = (this.nextDrop % 0xffff) + 1;
  }

  /** Expires old bags and hands each bag to the nearest player on foot standing on it. */
  step(tick: number): void {
    for (let i = this.drops.length - 1; i >= 0; i--) {
      const d = this.drops[i]!;
      if (tick >= d.expires) {
        this.drops.splice(i, 1);
        continue;
      }
      let taker = 0;
      let nearest = PICKUP_RADIUS;
      for (const [id, p] of this.sim.players) {
        if (isDead(p) || p.vehicle || Math.abs(p.y - d.y) > PICKUP_HEIGHT) continue;
        const dist = Math.hypot(p.x - d.x, p.z - d.z);
        if (dist < nearest || (taker && dist === nearest && id < taker)) {
          taker = id;
          nearest = dist;
        }
      }
      if (!taker) continue;
      this.give(taker, d.cash, 'picked up');
      if (d.items) this.onItems?.(taker, d.items);
      this.drops.splice(i, 1);
    }
  }

  /** The bags a client at (x, z) is sent: the nearest within view, capped. */
  near(x: number, z: number): CashDrop[] {
    return this.drops
      .map((d) => ({ d, dist: Math.hypot(d.x - x, d.z - z) }))
      .filter((e) => e.dist < DROP_VIEW_RADIUS)
      .sort((a, b) => a.dist - b.dist)
      .slice(0, MAX_DROPS_PER_SNAPSHOT)
      .map(({ d }) => ({ id: d.id, x: d.x, y: d.y, z: d.z }));
  }

  private log(id: number, amount: number, reason: string): void {
    this.ledger.push({ id, amount, reason });
    if (this.ledger.length > 256) this.ledger.splice(0, this.ledger.length - 256);
  }
}
