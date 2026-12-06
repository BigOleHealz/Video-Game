import {
  atCounter,
  finiteAmmo,
  inGunStore,
  isDead,
  refillRounds,
  soakArmor,
  storeQuote,
  weaponBit,
  FREE_RELOADS,
  GUN_STORE,
  GUN_STORE_STATE_TYPE,
  GUN_STORE_WEAPONS,
  STORE_ARMOR_MAX,
  STORE_BAN_TICKS,
  StoreNotice,
  WEAPONS,
  type Armory,
  type GunStoreCounter,
  type GunStoreStateMessage,
  type Simulation,
} from '@game/shared';

/** What the store needs from the room: cash (through the Wallet), the buyer's weapons, and whether the clerk is in. */
export interface GunStoreHooks {
  cash(id: number): number;
  pay(id: number, amount: number, reason: string): boolean;
  /** Back to the buyer: a purchase that couldn't be handed over after all. */
  refund(id: number, amount: number, reason: string): void;
  kit(id: number): { owned: number; bought: number; reserve: readonly number[] | null } | null;
  buy(id: number, weapon: number, tick: number): boolean;
  addSpare(id: number, weapon: number, rounds: number): number;
  staffed(): boolean;
}

export interface GunStoreOptions {
  armory: Armory;
  /** Free Roam rooms sell; Zombie Survival rooms keep their points shop instead. */
  enabled: boolean;
  /** The counter in this room's layout (shared gunStoreCounter), null if the layout has no store. */
  counter: GunStoreCounter | null;
}

interface Customer {
  armor: number;
  notice: number;
  noticeSeq: number;
  /** The last request served, by its seq (-1 for none), and the tick it was served on. */
  lastSeq: number;
  lastTick: number;
  bannedUntil: number;
  receiptItem: number;
  receiptPrice: number;
  /** What they were last sent, as a short key: a state goes out only when it changes. */
  sent: string;
}

/**
 * The gun store's counter (shared/gun-store.ts): the server decides every sale. A buy is checked (at the counter, on
 * foot, alive, not shut out, the clerk in, the price in hand) and then paid and handed over in one go, between ticks,
 * so it either happens whole or not at all; each request's seq is served once, and one request per player per tick,
 * so a double tap or a replay can't spend twice. Also holds Free Roam body armor, which soaks rounds before health.
 */
export class GunStore {
  private readonly customers = new Map<number, Customer>();

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: GunStoreHooks,
    private readonly options: GunStoreOptions,
  ) {}

  join(id: number): void {
    this.customers.set(id, { armor: 0, notice: 0, noticeSeq: 0, lastSeq: -1, lastTick: -1, bannedUntil: 0, receiptItem: -1, receiptPrice: 0, sent: '' });
  }

  remove(id: number): void {
    this.customers.delete(id);
  }

  armor(id: number): number {
    return this.customers.get(id)?.armor ?? 0;
  }

  /** A buyer's request: StoreAction `action` on catalogue item `item`, numbered `seq`. Anything malformed is ignored. */
  action(id: number, action: number, item: number, seq: number, tick: number): boolean {
    const c = this.customers.get(id);
    const p = this.sim.players.get(id);
    if (!c || !p || isDead(p) || !GUN_STORE[item]) return false;
    if (seq === c.lastSeq || c.lastTick === tick) return false;
    c.lastSeq = seq;
    c.lastTick = tick;
    const reply = (notice: number): boolean => {
      c.notice = notice;
      c.noticeSeq = (c.noticeSeq + 1) & 0xff;
      return notice === StoreNotice.Bought || notice === StoreNotice.AmmoBought || notice === StoreNotice.Armored || notice === StoreNotice.Repaired;
    };
    if (!this.options.enabled || !this.options.counter) return reply(StoreNotice.Closed);
    if (p.vehicle) return reply(StoreNotice.InVehicle);
    if (!atCounter(this.options.counter, p.x, p.y, p.z)) return reply(StoreNotice.TooFar);
    if (tick < c.bannedUntil) return reply(StoreNotice.Banned);
    if (!this.hooks.staffed()) return reply(StoreNotice.NoClerk);
    const kit = this.hooks.kit(id);
    if (!kit) return false;
    const quote = storeQuote(this.options.armory, item, action, { owned: kit.owned, reserve: kit.reserve ?? [] }, c.armor, this.hooks.cash(id));
    if (!quote.ok) return reply(quote.notice);
    const name = GUN_STORE[item]!.name;
    if (!this.hooks.pay(id, quote.price, `${GUN_STORE_NAME_SHORT}: ${name}`)) return reply(StoreNotice.Poor);
    let notice: number = StoreNotice.Bought;
    if (quote.action === 'gun' || quote.action === 'throw') {
      if (!this.hooks.buy(id, quote.weapon, tick)) {
        this.hooks.refund(id, quote.price, `${GUN_STORE_NAME_SHORT}: refund`);
        return reply(StoreNotice.Owned);
      }
    } else if (quote.action === 'ammo') {
      this.hooks.addSpare(id, quote.weapon, quote.rounds);
      notice = StoreNotice.AmmoBought;
    } else if (quote.action === 'box') {
      for (const w of GUN_STORE_WEAPONS) {
        if (WEAPONS[w]!.kind === 'throw' || !(kit.owned & weaponBit(w)) || !finiteAmmo(this.options.armory, w)) continue;
        this.hooks.addSpare(id, w, refillRounds({ owned: kit.owned, reserve: kit.reserve ?? [] }, w));
      }
      notice = StoreNotice.AmmoBought;
    } else {
      notice = quote.action === 'repair' ? StoreNotice.Repaired : StoreNotice.Armored;
      c.armor = STORE_ARMOR_MAX;
    }
    c.receiptItem = item;
    c.receiptPrice = quote.price;
    return reply(notice);
  }

  /** A gun drawn (aimed or fired) inside the store: the counter shuts to them for a minute. */
  threat(id: number, tick: number): void {
    const c = this.customers.get(id);
    const p = this.sim.players.get(id);
    if (!c || !p || !this.options.enabled || !inGunStore(this.options.counter, p.x, p.y, p.z)) return;
    c.bannedUntil = tick + STORE_BAN_TICKS;
  }

  /** A round's damage to a player: their armor takes what it can. Returns what gets through to health. */
  soak(id: number, amount: number): number {
    const c = this.customers.get(id);
    if (!c || c.armor <= 0) return amount;
    const r = soakArmor(c.armor, amount);
    c.armor = r.armor;
    if (c.armor <= 0) {
      c.notice = StoreNotice.ArmorBroken;
      c.noticeSeq = (c.noticeSeq + 1) & 0xff;
    }
    return r.through;
  }

  /** Dead: the plate goes with the body. */
  died(id: number): void {
    const c = this.customers.get(id);
    if (c) c.armor = 0;
  }

  stateFor(id: number, tick: number): GunStoreStateMessage | null {
    const c = this.customers.get(id);
    if (!c) return null;
    const kit = this.hooks.kit(id);
    const spare = GUN_STORE_WEAPONS.map((w) => (kit?.reserve && kit.owned & weaponBit(w) && finiteAmmo(this.options.armory, w) ? kit.reserve[w] ?? 0 : FREE_RELOADS));
    return { type: GUN_STORE_STATE_TYPE, armor: c.armor, bought: kit?.bought ?? 0, spare, notice: c.notice, noticeSeq: c.noticeSeq, receiptItem: c.receiptItem, receiptPrice: c.receiptPrice, closed: tick < c.bannedUntil || !this.hooks.staffed() };
  }

  /** Sends each player their own state when it changed (armor, spare rounds, a reply, the counter shut or open). */
  flush(players: Iterable<number>, tick: number, send: (id: number, message: GunStoreStateMessage) => void): void {
    if (!this.options.enabled) return;
    for (const id of players) {
      const c = this.customers.get(id);
      const m = c && this.stateFor(id, tick);
      if (!c || !m) continue;
      const key = `${m.armor}|${m.bought}|${m.spare.join(',')}|${m.noticeSeq}|${m.closed ? 1 : 0}`;
      if (key === c.sent) continue;
      c.sent = key;
      send(id, m);
    }
  }
}

const GUN_STORE_NAME_SHORT = 'Gun store';
