import {
  atAlarmPanel,
  atBankDesk,
  atManager,
  atVaultDoor,
  BAG_CAPACITY,
  BANK_PED_ID_BASE,
  BANK_PEOPLE,
  BANK_TELLER_INDEX,
  BankActionCode,
  CHARGE_DAMAGE,
  CHARGE_RADIUS,
  DIAL_MISSES,
  DIAL_RANGE,
  DIAL_START,
  DIAL_STEPS,
  DIAL_TOLERANCE,
  dialDistance,
  DRILL_JAMS,
  DRILL_TICKS,
  dropOffAt,
  ESCALATE_SECONDS,
  FUSE_SECONDS,
  GRAB_SECONDS,
  HOLDUP_ALARM_SECONDS,
  HOLDUP_CLEAR_SECONDS,
  HOSTAGE_SECONDS,
  inBankLobby,
  inBankRoom,
  inVault,
  inVaultDoorway,
  VAULT_DOOR,
  isDead,
  lootInReach,
  MessageType,
  SILENT_SECONDS,
  TELLER_ABORT_SECONDS,
  TELLER_ALARM_SECONDS,
  TELLER_COOLDOWN_SECONDS,
  TELLER_HANDOFF_SECONDS,
  TELLER_PAYOUT,
  VAULT_LOCK_SECONDS,
  VAULT_LOOT,
  VAULT_OPEN_SECONDS,
  type BankStateMessage,
  type BankView,
  type Crime,
  type Hostages,
  type LootItem,
  type SimPlayer,
  type Simulation,
  type TellerOutcome,
  type TellerPhase,
  type VaultMethod,
  type VaultPhase,
} from '@game/shared';

const SECOND = 30;

/** What the bank does to the rest of the world. The room wires these to the police, combat and economy. */
export interface BankHooks {
  /** A crime on a player's record (police heat, if they have it on). */
  record(player: number, crime: Crime, tick: number): void;
  /** The police know this player is inside: keep them in pursuit, waiting at the door. */
  hold(player: number, tick: number): void;
  /** Damage from the vault charge, credited to whoever planted it. */
  hurt(player: number, amount: number, tick: number, attacker: number): void;
  /** The charge going off, for the explosion effect. */
  blast(x: number, y: number, z: number): void;
  /** Money for the player. */
  give(player: number, amount: number, reason: string): void;
  /** Loose cash on the ground: a dead robber's bag. */
  spill(x: number, y: number, z: number, cash: number, tick: number): void;
  /** The branch's people are server pedestrians: post one at its spot under its fixed id, ask if it is alive or about at all, take it off the floor. */
  people: {
    post(id: number, x: number, z: number, yaw: number, look: number): void;
    alive(id: number): boolean;
    exists(id: number): boolean;
    take(id: number): void;
  };
}

/** Seconds after a bank employee or customer is killed before a replacement turns up (nobody may be inside by then). */
export const BANK_RESPAWN_SECONDS = 90;

type Send = (player: number, message: BankStateMessage) => void;

/**
 * Biscayne Mutual Bank, ported from the old game's bank-claim.js: the teller job and the vault heist, between the
 * world and the wallet. One per room. The branch is a walk-in building on Harbor Key, so nobody is moved through a
 * door. The rules and places live in shared/bank; this owns every transition and tells every client when the branch
 * changes. Costs a few comparisons per tick while
 * the bank is quiet.
 */
export class Bank {
  // The teller job.
  teller: TellerPhase = 'ready';
  tellerDeadline = 0;
  claimant = 0;
  outcome: TellerOutcome = 'none';
  // The vault job. Anyone may restart the drill or bag loot.
  vault: VaultPhase = 'sealed';
  vaultDeadline = 0;
  method: VaultMethod = 'none';
  drilled = 0;
  drillSince = 0;
  loot = 0;
  alarm = false;
  silent = false;
  hostages: Hostages = 'calm';
  holdup = false;
  keycard = 0;
  dial = 0;
  /** Bumps on every change everyone sees, so flush only sends when something happened. */
  revision = 0;

  private opener = 0;
  /** A quiet drill or a hold-up trips the alarm at this tick (never while it's Infinity). */
  private alarmAt = Infinity;
  /** The vault dial's combination, and the wrong tries so far. */
  private combination: number[] = [];
  private misses = 0;
  /** Last tick a robber was inside during a hold-up. */
  private holdupSeen = 0;
  private nextEscalation = 0;
  /** Last tick a robber was watching the lobby while the alarm sounded. */
  private lastWatched = 0;
  /** Robbers with the job on their record (heat goes to them). */
  private readonly crews = new Set<number>();
  /** Quiet robbers whose crime is recorded when the alarm goes off. */
  private readonly pending = new Set<number>();
  /** Everyone who has taken part: hostages stay down while one of them watches. */
  private readonly robbers = new Set<number>();
  private readonly grabs = new Map<number, { item: LootItem; done: number }>();
  /** Heist bags by player: what is in each. */
  readonly bags = new Map<number, number>();
  /** People missing from their posts (killed, run off) and the tick they may be replaced. */
  private readonly missing = new Map<number, number>();
  /** The hold-up was started by someone's death rather than a robber drawing a gun: the first robber to act is adopted. */
  private panicked = false;
  private sentRevision = -1;
  /** Players whose own part (bag, bagging) changed, or who just joined. */
  private readonly dirty = new Set<number>();

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: BankHooks,
  ) {
    for (let i = 0; i < BANK_PEOPLE.length; i++) this.place(i);
  }

  /** The person at index `i` in BANK_PEOPLE, standing at their post. */
  private place(i: number): void {
    const p = BANK_PEOPLE[i]!;
    this.hooks.people.post(BANK_PED_ID_BASE + i, p.x, p.z, p.yaw, p.look);
  }

  private personAlive(i: number): boolean {
    return this.hooks.people.alive(BANK_PED_ID_BASE + i);
  }

  /** True while the vault job has the alarm or the door to deal with. */
  get vaultActive(): boolean {
    return this.vault === 'drilling' || this.vault === 'jammed' || this.vault === 'fuse' || this.vault === 'open' || this.vault === 'dialing';
  }

  isInside(id: number): boolean {
    const p = this.sim.players.get(id);
    return !!p && !p.vehicle && inBankRoom(p.x, p.z);
  }

  bag(id: number): number {
    return this.bags.get(id) ?? 0;
  }

  /** A newly connected player gets the branch as it stands. */
  join(id: number): void {
    this.dirty.add(id);
  }

  /**
   * A player aiming or firing a gun this tick. Inside the branch (not the vault) with no hold-up on, that's a hold-up:
   * everyone gets down, and the silent alarm goes off HOLDUP_ALARM_SECONDS later unless the panel has been cut.
   */
  holdUp(id: number, tick: number): void {
    if (this.holdup && this.panicked) {
      // A death set everyone down before anyone drew: whoever draws now has the bank held up.
      const p = this.sim.players.get(id);
      if (!p || p.vehicle || isDead(p) || !inBankLobby(p.x, p.z)) return;
      this.panicked = false;
      this.robbers.add(id);
      this.lastWatched = tick;
      this.report(id, tick, !this.alarm);
      return;
    }
    if (this.holdup) return;
    const p = this.sim.players.get(id);
    if (!p || p.vehicle || isDead(p) || !inBankLobby(p.x, p.z)) return;
    this.holdup = true;
    this.panicked = false;
    this.holdupSeen = tick;
    this.robbers.add(id);
    this.lastWatched = tick;
    this.report(id, tick, !this.alarm);
    if (!this.silent && !this.alarm) this.alarmAt = Math.min(this.alarmAt, tick + HOLDUP_ALARM_SECONDS * SECOND);
    this.revision++;
  }

  /** A prompt button. Each action checks where the player stands and what phase the job is in; anything else is ignored. */
  action(id: number, action: number, item: number, tick: number): void {
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || isDead(p)) return;
    switch (action) {
      case BankActionCode.Rob:
        if (this.teller !== 'ready' || !atBankDesk(p.x, p.z)) return;
        this.claimant = id;
        this.outcome = 'none';
        this.robbers.add(id);
        this.lastWatched = tick;
        this.report(id, tick, false);
        this.setTeller('alarm', tick + TELLER_ALARM_SECONDS * SECOND);
        return;
      case BankActionCode.Collect:
        if (this.teller !== 'handoff' || this.claimant !== id || !atBankDesk(p.x, p.z)) return;
        this.hooks.give(id, TELLER_PAYOUT, 'Bank teller');
        this.endTeller('collected', tick);
        return;
      case BankActionCode.Cut:
        if (!atAlarmPanel(p.x, p.z) || this.vault !== 'sealed' || this.silent || this.alarm) return;
        this.silent = true;
        this.alarmAt = Infinity;
        this.robbers.add(id);
        this.revision++;
        return;
      case BankActionCode.Keycard:
        if (!this.holdup || this.keycard || this.vault !== 'sealed' || !atManager(p.x, p.z)) return;
        this.keycard = id;
        this.robbers.add(id);
        this.revision++;
        return;
      case BankActionCode.Dial:
        this.turnDial(id, item, tick);
        return;
      case BankActionCode.Drill:
      case BankActionCode.Charge: {
        if (this.vault !== 'sealed' || !atVaultDoor(p.x, p.z)) return;
        this.opener = id;
        this.loot = 0;
        this.drilled = 0;
        this.robbers.add(id);
        this.lastWatched = tick;
        // A cut alarm keeps the drill quiet for a while; a charge is never quiet.
        const quiet = this.silent && action === BankActionCode.Drill;
        this.report(id, tick, quiet);
        if (quiet) this.alarmAt = tick + SILENT_SECONDS * SECOND;
        else this.soundAlarm(tick);
        if (action === BankActionCode.Drill) {
          this.method = 'drill';
          this.drillSince = tick;
          this.setVault('drilling', 0);
        } else {
          this.method = 'charge';
          this.setVault('fuse', tick + FUSE_SECONDS * SECOND);
        }
        return;
      }
      case BankActionCode.Restart:
        if (this.vault !== 'jammed' || !atVaultDoor(p.x, p.z)) return;
        this.drillSince = tick;
        this.robbers.add(id);
        this.setVault('drilling', 0);
        return;
      case BankActionCode.Grab: {
        const want = VAULT_LOOT[item];
        if (!want || this.vault !== 'open' || this.grabs.has(id)) return;
        if (lootInReach(p.x, p.z, this.loot) !== want || this.bag(id) + want.value > BAG_CAPACITY) return;
        this.grabs.set(id, { item: want, done: tick + Math.round(GRAB_SECONDS * SECOND) });
        this.robbers.add(id);
        this.dirty.add(id);
        return;
      }
    }
  }

  step(tick: number): void {
    this.stepPeople(tick);
    if (this.holdup) this.stepHoldup(tick);
    this.stepVault(tick);
    this.stepTeller(tick);
    this.stepHostages(tick);
    // The police keep their response on robbers still inside, waiting at the door.
    if (this.vaultActive) for (const id of this.crews) if (this.isInside(id)) this.hooks.hold(id, tick);
    if (this.grabs.size) this.stepGrabs(tick);
    if (this.bags.size && tick % 10 === 0) this.stepCarriers();
  }

  /** A player died at (x, y, z): their bag spills where they fell. */
  playerDied(id: number, x: number, y: number, z: number, tick: number): void {
    const value = this.bag(id);
    if (value) this.hooks.spill(x, y, z, value, tick);
    this.clearBag(id);
    if (this.grabs.delete(id)) this.dirty.add(id);
    this.dropKeycard(id);
  }

  /** A disconnect. The bag goes with them, as in the old game. */
  remove(id: number, tick: number): void {
    if (this.claimant === id) this.endTeller('aborted', tick);
    this.clearBag(id);
    this.grabs.delete(id);
    this.dropKeycard(id);
    this.crews.delete(id);
    this.pending.delete(id);
    this.robbers.delete(id);
    this.dirty.delete(id);
  }

  /** Sends everyone the branch if it changed, and anyone whose own bag changed their part. `players` is everyone connected. */
  flush(players: Iterable<number>, send: Send): void {
    const all = this.revision !== this.sentRevision;
    this.sentRevision = this.revision;
    if (all) {
      for (const id of players) send(id, this.stateFor(id));
    } else for (const id of this.dirty) if (this.sim.players.has(id)) send(id, this.stateFor(id));
    this.dirty.clear();
  }

  view(): BankView {
    return {
      teller: this.teller,
      tellerDeadline: this.tellerDeadline,
      claimant: this.claimant,
      outcome: this.outcome,
      vault: this.vault,
      vaultDeadline: this.vaultDeadline,
      method: this.method,
      drilled: this.drilled,
      drillSince: this.drillSince,
      loot: this.loot,
      alarm: this.alarm,
      silent: this.silent,
      hostages: this.hostages,
      holdup: this.holdup,
      keycard: this.keycard,
      dial: this.dial,
      carriers: [...this.bags].map(([id, value]) => ({ id, value })),
    };
  }

  stateFor(id: number): BankStateMessage {
    return { type: MessageType.BankState, revision: this.revision, ...this.view(), you: { bag: this.bag(id), bagging: this.grabs.get(id)?.item.id ?? -1, dialTarget: this.dialTargetFor(id) } };
  }

  private dialTargetFor(id: number): number {
    return this.vault === 'dialing' && this.keycard === id ? (this.combination[this.dial] ?? -1) : -1;
  }

  /** The keycard holder at the vault door: DIAL_START puts the card in, any other `item` is a number tried. */
  private turnDial(id: number, item: number, tick: number): void {
    const p = this.sim.players.get(id)!;
    if (this.keycard !== id || !atVaultDoor(p.x, p.z)) return;
    if (item === DIAL_START) {
      if (this.vault !== 'sealed') return;
      this.opener = id;
      this.loot = 0;
      this.drilled = 0;
      this.dial = 0;
      this.misses = 0;
      this.method = 'dial';
      // A combination of its own each time: the server's tick and the player, scrambled (not shared code, no RNG needed).
      this.combination = Array.from({ length: DIAL_STEPS }, (_, i) => scramble(tick * 31 + id * 7 + i * 101) % DIAL_RANGE);
      this.robbers.add(id);
      this.lastWatched = tick;
      this.report(id, tick, !this.alarm);
      this.dirty.add(id);
      this.setVault('dialing', 0);
      return;
    }
    if (this.vault !== 'dialing' || item >= DIAL_RANGE) return;
    const target = this.combination[this.dial]!;
    if (dialDistance(item, target) <= DIAL_TOLERANCE) {
      this.dial++;
      this.dirty.add(id);
      this.revision++;
      if (this.dial >= DIAL_STEPS) this.openVault(tick);
      return;
    }
    this.misses++;
    if (this.misses >= DIAL_MISSES) this.soundAlarm(tick);
  }

  private dropKeycard(id: number): void {
    if (this.keycard !== id) return;
    this.keycard = 0;
    // A dial half cracked resets: the card came out with them.
    if (this.vault === 'dialing') {
      this.dial = 0;
      this.method = 'none';
      this.setVault('sealed', 0);
    }
    this.revision++;
  }

  /**
   * The branch's people are pedestrians the players can kill. A death sets everyone else down (as a hold-up does, so the
   * bank's hostages cower and the silent alarm starts), and the dead are replaced a while later, once the bank is calm
   * and empty. Customers who fled come back the same way. A dead manager is no softlock: the keycard is taken from
   * their office whether they are standing or lying there.
   */
  private stepPeople(tick: number): void {
    let died = false;
    for (let i = 0; i < BANK_PEOPLE.length; i++) {
      const id = BANK_PED_ID_BASE + i;
      if (this.missing.has(id)) continue;
      if (this.hooks.people.alive(id)) continue;
      died ||= this.hooks.people.exists(id);
      this.missing.set(id, tick + BANK_RESPAWN_SECONDS * SECOND);
    }
    if (died) this.panic(tick);
    if (!this.missing.size || tick % 15) return;
    if (this.holdup || this.vaultActive || this.hostages !== 'calm' || this.teller === 'alarm' || this.teller === 'handoff') return;
    for (const p of this.sim.players.values()) if (!isDead(p) && inBankRoom(p.x, p.z)) return;
    for (const [id, at] of this.missing) {
      if (tick < at || this.hooks.people.exists(id)) continue;
      this.missing.delete(id);
      this.place(id - BANK_PED_ID_BASE);
    }
  }

  /** Someone was killed in the branch: everyone gets down, and the police are called after the usual delay. The nearest person inside is the culprit if nobody else is. */
  private panic(tick: number): void {
    if (this.holdup) {
      this.holdupSeen = tick;
      return;
    }
    this.holdup = true;
    this.panicked = true;
    this.holdupSeen = tick;
    this.lastWatched = tick;
    if (!this.silent && !this.alarm) this.alarmAt = Math.min(this.alarmAt, tick + HOLDUP_ALARM_SECONDS * SECOND);
    this.revision++;
  }

  private stepHoldup(tick: number): void {
    if (!this.alarm && tick >= this.alarmAt && !this.vaultActive) this.soundAlarm(tick);
    if (tick % 15) return;
    // Over once every robber has been gone a while and the vault isn't being worked.
    if ([...this.robbers].some((id) => this.isInside(id))) this.holdupSeen = tick;
    if (tick - this.holdupSeen < HOLDUP_CLEAR_SECONDS * SECOND || this.vaultActive || this.teller === 'alarm' || this.teller === 'handoff') return;
    this.endHoldup();
    if (this.alarm) {
      this.alarm = false;
      this.revision++;
    }
    this.pending.clear();
  }

  private endHoldup(): void {
    this.alarmAt = Infinity;
    if (!this.holdup && !this.keycard && !this.dial) return;
    this.holdup = false;
    this.keycard = 0;
    this.dial = 0;
    this.misses = 0;
    this.revision++;
  }

  private stepTeller(tick: number): void {
    // Nobody to rob while the teller is dead: the window stays shut until they are replaced.
    if (!this.personAlive(BANK_TELLER_INDEX) && (this.teller === 'ready' || this.teller === 'cooldown')) {
      if (this.teller === 'ready') {
        this.outcome = 'aborted';
        this.setTeller('cooldown', tick + 5 * SECOND);
      } else if (tick >= this.tellerDeadline) this.tellerDeadline = tick + 5 * SECOND;
      return;
    }
    if (this.teller === 'cooldown') {
      if (tick >= this.tellerDeadline) {
        this.outcome = 'none';
        this.setTeller('ready', 0);
      }
      return;
    }
    if (!this.claimant) return;
    const p = this.sim.players.get(this.claimant);
    // Walking out, dying or driving off interrupts the job.
    if (!p || isDead(p) || p.vehicle || !inBankLobby(p.x, p.z) || !this.personAlive(BANK_TELLER_INDEX)) return this.endTeller('aborted', tick);
    this.hooks.hold(this.claimant, tick);
    if (tick < this.tellerDeadline) return;
    if (this.teller === 'alarm') this.setTeller('handoff', tick + TELLER_HANDOFF_SECONDS * SECOND);
    else this.endTeller('aborted', tick);
  }

  private endTeller(outcome: TellerOutcome, tick: number): void {
    this.claimant = 0;
    this.outcome = outcome;
    this.setTeller('cooldown', tick + (outcome === 'collected' ? TELLER_COOLDOWN_SECONDS : TELLER_ABORT_SECONDS) * SECOND);
  }

  private stepVault(tick: number): void {
    switch (this.vault) {
      case 'sealed':
      case 'jammed':
      case 'dialing':
        break;
      case 'drilling': {
        const total = this.drilled + (tick - this.drillSince);
        const jam = DRILL_JAMS.map((j) => Math.round(j * DRILL_TICKS)).find((at) => this.drilled < at && at <= total);
        if (jam !== undefined) {
          this.drilled = jam;
          this.setVault('jammed', 0);
        } else if (total >= DRILL_TICKS) {
          this.drilled = DRILL_TICKS;
          this.openVault(tick);
        }
        break;
      }
      case 'fuse':
        if (tick >= this.vaultDeadline) {
          this.detonate(tick);
          this.openVault(tick);
        }
        break;
      case 'open':
        // The time lock waits for an empty vault so nobody is shut inside.
        if (tick >= this.vaultDeadline && tick % 15 === 0 && !this.anyoneInVault()) {
          this.sim.physics.setVaultOpen(false);
          this.opener = 0;
          this.alarm = false;
          this.silent = false;
          this.pending.clear();
          this.robbers.clear();
          this.crews.clear();
          this.endHoldup();
          this.setVault('locked', tick + VAULT_LOCK_SECONDS * SECOND);
        }
        break;
      case 'locked':
        if (tick >= this.vaultDeadline) {
          this.loot = 0;
          this.drilled = 0;
          this.drillSince = 0;
          this.method = 'none';
          this.setVault('sealed', 0);
        }
        break;
    }
    if (!this.vaultActive) return;
    if (!this.alarm && (tick >= this.alarmAt || this.method === 'charge')) this.soundAlarm(tick);
    if (this.alarm && tick >= this.nextEscalation) {
      this.nextEscalation = tick + ESCALATE_SECONDS * SECOND;
      // Witnesses talk: each robber still in the branch takes more heat.
      if ([...this.crews].some((id) => this.isInside(id))) for (const id of this.crews) this.hooks.record(id, 'defeat', tick);
    }
  }

  private openVault(tick: number): void {
    this.sim.physics.setVaultOpen(true);
    this.setVault('open', tick + VAULT_OPEN_SECONDS * SECOND);
  }

  private detonate(tick: number): void {
    const c = VAULT_DOOR;
    this.hooks.blast(c.x, c.y, c.z);
    for (const [id, p] of this.sim.players) {
      if (isDead(p) || p.vehicle) continue;
      const d = Math.hypot(p.x - c.x, p.y + 0.9 - c.y, p.z - c.z);
      if (d < CHARGE_RADIUS) this.hooks.hurt(id, Math.round(CHARGE_DAMAGE * (1 - d / CHARGE_RADIUS) + 15), tick, this.opener);
    }
  }

  private anyoneInVault(): boolean {
    for (const p of this.sim.players.values()) {
      if (isDead(p) || p.vehicle) continue;
      // The doorway too: the door can't shut on someone standing in it.
      if (inVault(p.x, p.z) || inVaultDoorway(p.x, p.z)) return true;
    }
    return false;
  }

  private stepHostages(tick: number): void {
    const tellerLoud = this.teller === 'alarm' || this.teller === 'handoff';
    const loud = (this.vaultActive && this.alarm) || tellerLoud || this.holdup;
    if (!loud) {
      // Calm again once both jobs are over.
      if (this.hostages !== 'calm' && !this.vaultActive && !tellerLoud && !this.holdup) this.setHostages('calm');
      return;
    }
    if (this.hostages === 'calm') {
      this.setHostages('down');
      this.lastWatched = tick;
    }
    if (this.hostages !== 'down' || tick % 15) return;
    for (const id of this.robbers) {
      const p = this.sim.players.get(id);
      if (!p) {
        this.robbers.delete(id);
        continue;
      }
      if (!isDead(p) && !p.vehicle && inBankLobby(p.x, p.z)) {
        this.lastWatched = tick;
        return;
      }
    }
    if (tick - this.lastWatched >= HOSTAGE_SECONDS * SECOND) {
      this.setHostages('fled');
      // The customers run out: they are off the floor until the bank is calm and empty.
      BANK_PEOPLE.forEach((p, i) => {
        const id = BANK_PED_ID_BASE + i;
        if (p.role !== 'customer' || !this.hooks.people.alive(id)) return;
        this.hooks.people.take(id);
        this.missing.set(id, tick);
      });
      for (const id of this.crews) this.hooks.record(id, 'defeat', tick);
    }
  }

  private stepGrabs(tick: number): void {
    for (const [id, grab] of this.grabs) {
      const p = this.sim.players.get(id);
      const taken = (this.loot & (1 << grab.item.id)) !== 0;
      if (!p || isDead(p) || p.vehicle || taken || this.vault !== 'open' || lootInReach(p.x, p.z, this.loot) !== grab.item) {
        this.grabs.delete(id);
        this.dirty.add(id);
        continue;
      }
      if (tick < grab.done) continue;
      this.grabs.delete(id);
      this.loot |= 1 << grab.item.id;
      this.bags.set(id, this.bag(id) + grab.item.value);
      this.dirty.add(id);
      this.revision++;
    }
  }

  /** Bags reaching a drop-off pay out, on foot or in a getaway car. */
  private stepCarriers(): void {
    for (const [id, value] of this.bags) {
      const p = this.sim.players.get(id);
      if (!p) {
        this.clearBag(id);
        continue;
      }
      const at = this.position(p);
      const drop = dropOffAt(at.x, at.z);
      if (!drop || isDead(p)) continue;
      this.hooks.give(id, value, `Heist payout at ${drop.name}`);
      this.clearBag(id);
    }
  }

  private position(p: SimPlayer): { x: number; z: number } {
    const v = p.vehicle ? this.sim.vehicles.get(p.vehicle) : undefined;
    return v ?? p;
  }

  private clearBag(id: number): void {
    if (!this.bags.delete(id)) return;
    this.dirty.add(id);
    this.revision++;
  }

  /** Puts the crime on a robber's record now, or (a quiet drill) when the alarm goes off. */
  private report(id: number, tick: number, quiet: boolean): void {
    if (quiet) {
      this.pending.add(id);
      return;
    }
    this.hooks.record(id, 'bank', tick);
    this.crews.add(id);
  }

  private soundAlarm(tick: number): void {
    if (this.alarm) return;
    this.alarm = true;
    this.nextEscalation = tick + ESCALATE_SECONDS * SECOND;
    for (const id of this.pending) {
      this.hooks.record(id, 'bank', tick);
      this.crews.add(id);
    }
    this.pending.clear();
    this.revision++;
  }

  private setTeller(phase: TellerPhase, deadline: number): void {
    this.teller = phase;
    this.tellerDeadline = deadline;
    this.revision++;
  }

  private setVault(phase: VaultPhase, deadline: number): void {
    this.vault = phase;
    this.vaultDeadline = deadline;
    this.revision++;
  }

  private setHostages(state: Hostages): void {
    this.hostages = state;
    this.revision++;
  }
}

/** A 32-bit integer hash (Murmur3's finaliser): spreads nearby ticks across the dial. */
function scramble(n: number): number {
  let h = n >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}
