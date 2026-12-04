import { cutToFall, gearSoldAt, inWater, isJetting, unset, GEAR, GEAR_INFO, GEAR_STATE_TYPE, GearActionCode, gearBit, gearNotice, isDead, type GearItem, type GearNotice, type GearStateMessage, type Simulation } from '@game/shared';

/**
 * What each player owns. Ownership is an unlock that should outlive a session, so it lives behind this one
 * interface: in memory for now, an account-backed store once accounts land (docs/ONLINE.md, O2).
 */
export interface GearLocker {
  owned(id: number): number;
  grant(id: number, item: GearItem): void;
  forget(id: number): void;
}

/** The in-memory locker: forgotten when the player leaves. */
export class MemoryLocker implements GearLocker {
  private readonly masks = new Map<number, number>();
  owned(id: number): number {
    return this.masks.get(id) ?? 0;
  }
  grant(id: number, item: GearItem): void {
    this.masks.set(id, this.owned(id) | gearBit(item));
  }
  forget(id: number): void {
    this.masks.delete(id);
  }
}

export interface GearHooks {
  pay(id: number, amount: number, reason: string): boolean;
}

/** Per-room gear rules. */
export interface GearOptions {
  /** Everyone owns a jetpack from joining (the testing armory). */
  freeJetpack?: boolean;
  /** The jetpack can be had at all (not in Zombie Survival). */
  jetpack?: boolean;
  /** Everyone owns these from joining (STARTING_GEAR, for local testing). */
  starting?: readonly GearItem[];
}

interface Kit {
  worn: number;
  notice: number;
  noticeSeq: number;
  dirty: boolean;
}

/**
 * Server side of gear (shared/gear.ts): buying at the dive desk, wearing and taking off, and the scuba and scooter flags on
 * the wearer's PlayerState that the swim sim breathes by. Each player hears only about their own gear, and only
 * when it changes; what's worn reaches everyone in the snapshot.
 */
export class Gear {
  private readonly kits = new Map<number, Kit>();

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: GearHooks,
    private readonly locker: GearLocker = new MemoryLocker(),
    private readonly options: GearOptions = {},
  ) {}

  join(id: number): void {
    // Scuba is automatic: owning it is enough, and it goes on whenever the player is in the water.
    this.kits.set(id, { worn: this.locker.owned(id) & (gearBit('scuba') | gearBit('scooter')), notice: 0, noticeSeq: 0, dirty: true });
    if (this.options.freeJetpack && this.options.jetpack !== false) this.locker.grant(id, 'jetpack');
    for (const item of this.options.starting ?? []) if (item !== 'jetpack' || this.options.jetpack !== false) this.restore(id, item);
  }

  remove(id: number): void {
    this.kits.delete(id);
    this.locker.forget(id);
  }

  owned(id: number): number {
    return this.locker.owned(id);
  }

  /** A signed-in player's saved unlock, on joining. */
  restore(id: number, item: GearItem): void {
    this.locker.grant(id, item);
    const kit = this.kits.get(id);
    if (kit) {
      if (item === 'scuba' || item === 'scooter') kit.worn |= gearBit(item);
      kit.dirty = true;
    }
  }

  worn(id: number): number {
    return this.kits.get(id)?.worn ?? 0;
  }

  /** One player's request: a GearActionCode and the item's index in GEAR. Anything malformed is ignored. */
  action(id: number, code: number, index: number): void {
    const kit = this.kits.get(id);
    const item = GEAR[index];
    const p = this.sim.players.get(id);
    if (!kit || !item || !p || isDead(p)) return;
    const bit = gearBit(item);
    const owned = (this.locker.owned(id) & bit) !== 0;
    const jet = item === 'jetpack';
    if (jet && this.options.jetpack === false) return this.reply(kit, 'Not sold in this room.');
    if (code === GearActionCode.Buy) {
      if (owned) return this.reply(kit, 'You already own that.');
      if (p.vehicle || !gearSoldAt(item, p.x, p.z)) return this.reply(kit, jet ? 'Walk up to the quartermaster’s hatch.' : 'Walk up to the dive desk.');
      if (!this.hooks.pay(id, GEAR_INFO[item].price, `bought ${GEAR_INFO[item].name}`)) return this.reply(kit, 'You need more cash for that.');
      this.locker.grant(id, item);
      kit.worn |= bit;
      this.apply(id, kit);
      if (item === 'rod') return this.reply(kit, 'Bought a rod. Hold fire to cast into the water.');
      return this.reply(kit, jet ? 'Bought it. Space lifts off. Refuel at a fuel station.' : item === 'scooter' ? 'Bought it. Push forward in the water to ride it.' : 'Bought it. It goes on when you enter the water.');
    }
    if (code === GearActionCode.Wear || code === GearActionCode.TakeOff) {
      if (!owned) return this.reply(kit, 'You don’t own that.');
      kit.worn = code === GearActionCode.Wear ? kit.worn | bit : kit.worn & ~bit;
      this.apply(id, kit);
      const on = code === GearActionCode.Wear;
      if (jet) return this.reply(kit, on ? 'Jetpack on. Space lifts off.' : 'Jetpack off. Stowed in your kit.');
      if (item === 'scooter') return this.reply(kit, on ? 'Scooter on. It comes out in the water.' : 'Scooter off. Stowed in your kit.');
      if (item === 'rod') return this.reply(kit, on ? 'Rod out. Hold fire to cast.' : 'Rod away.');
      return this.reply(kit, on ? 'Scuba on. It goes on in the water.' : 'Scuba off. Stowed in your kit.');
    }
  }

  /** Keeps each wearer's scuba flag on their state: set in the water, cleared on land, and rebuilt after a respawn. */
  step(): void {
    for (const [id, kit] of this.kits) if (kit.worn || this.sim.players.get(id)?.jetpack) this.apply(id, kit);
  }

  flush(players: Iterable<number>, send: (id: number, message: GearStateMessage) => void): void {
    for (const id of players) {
      const kit = this.kits.get(id);
      if (!kit?.dirty) continue;
      kit.dirty = false;
      send(id, { type: GEAR_STATE_TYPE, owned: this.locker.owned(id), worn: kit.worn, notice: kit.notice, noticeSeq: kit.noticeSeq });
    }
  }

  private apply(id: number, kit: Kit): void {
    const p = this.sim.players.get(id);
    if (!p) return;
    // Worn is the wearer's choice; the set itself is only on in the water. On land it's stowed, and it goes
    // back on by itself the moment they swim, climb out via a ladder, or dive in (a respawn starts a fresh state).
    if (kit.worn & gearBit('scuba') && inWater(p) && !isDead(p)) p.scuba = true;
    else unset(p, 'scuba');
    // So is the diver scooter: out in the water, stowed on land (its battery stays with the player, charging).
    if (kit.worn & gearBit('scooter') && inWater(p) && !isDead(p) && !p.vehicle) p.scooter = true;
    else {
      unset(p, 'scooter');
      unset(p, 'motor');
    }
    // The jetpack is on the back whenever it's worn. Taken off in flight, the body falls.
    if (kit.worn & gearBit('jetpack') && !isDead(p)) p.jetpack = true;
    else if (p.jetpack) {
      if (isJetting(p)) cutToFall(p);
      unset(p, 'jetpack');
    }
  }

  private reply(kit: Kit, text: GearNotice): void {
    kit.notice = gearNotice(text);
    kit.noticeSeq = (kit.noticeSeq + 1) & 0xff;
    kit.dirty = true;
  }
}
