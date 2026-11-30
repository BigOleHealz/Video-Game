import {
  atAlarmPanel,
  atBankDesk,
  atVaultDoor,
  BAG_CAPACITY,
  BANK_ARRIVE,
  BANK_DOOR,
  BANK_DOOR_EXIT,
  BANK_EXIT_PAD,
  BankActionCode,
  CHARGE_DAMAGE,
  CHARGE_RADIUS,
  DRILL_JAMS,
  DRILL_TICKS,
  dropOffAt,
  ESCALATE_SECONDS,
  FUSE_SECONDS,
  GRAB_SECONDS,
  HOSTAGE_SECONDS,
  inBankLobby,
  inBankRoom,
  inVault,
  isDead,
  lootInReach,
  MessageType,
  SILENT_SECONDS,
  TELLER_ABORT_SECONDS,
  TELLER_ALARM_SECONDS,
  TELLER_COOLDOWN_SECONDS,
  TELLER_HANDOFF_SECONDS,
  TELLER_PAYOUT,
  VAULT_DOOR,
  VAULT_LOCK_SECONDS,
  VAULT_LOOT,
  VAULT_OPEN_SECONDS,
  VAULT_WALL_X,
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
}

type Send = (player: number, message: BankStateMessage) => void;

/**
 * Biscayne Mutual Bank, ported from the old game's bank-claim.js: the teller job and the vault heist, between the
 * world and the wallet. One per room. The rules and places live in shared/bank; this owns every transition, moves
 * players through the door, and tells every client when the branch changes. Costs a few comparisons per tick while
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
  /** Bumps on every change everyone sees, so flush only sends when something happened. */
  revision = 0;

  private opener = 0;
  /** A quiet drill trips the alarm at this tick. */
  private alarmAt = 0;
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
  private sentRevision = -1;
  /** Players whose own part (bag, bagging) changed, or who just joined. */
  private readonly dirty = new Set<number>();

  constructor(
    private readonly sim: Simulation,
    private readonly hooks: BankHooks,
  ) {}

  /** True while the vault job has the alarm or the door to deal with. */
  get vaultActive(): boolean {
    return this.vault === 'drilling' || this.vault === 'jammed' || this.vault === 'fuse' || this.vault === 'open';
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

  /** The Use button: through the street door, or back out from the pad inside. */
  use(id: number): void {
    const p = this.sim.players.get(id);
    if (!p || p.vehicle !== 0 || isDead(p)) return;
    if (inBankRoom(p.x, p.z)) {
      if (Math.hypot(p.x - BANK_EXIT_PAD.x, p.z - BANK_EXIT_PAD.z) <= BANK_EXIT_PAD.radius) this.place(p, id, BANK_DOOR_EXIT.x, BANK_DOOR_EXIT.z, BANK_DOOR_EXIT.yaw);
      return;
    }
    if (Math.hypot(p.x - BANK_DOOR.x, p.z - BANK_DOOR.z) <= BANK_DOOR.radius) this.place(p, id, BANK_ARRIVE.x, BANK_ARRIVE.z, BANK_ARRIVE.yaw);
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
        this.robbers.add(id);
        this.revision++;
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
  }

  /** A disconnect. The bag goes with them, as in the old game. */
  remove(id: number, tick: number): void {
    if (this.claimant === id) this.endTeller('aborted', tick);
    this.clearBag(id);
    this.grabs.delete(id);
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
      carriers: [...this.bags].map(([id, value]) => ({ id, value })),
    };
  }

  stateFor(id: number): BankStateMessage {
    return { type: MessageType.BankState, revision: this.revision, ...this.view(), you: { bag: this.bag(id), bagging: this.grabs.get(id)?.item.id ?? -1 } };
  }

  private stepTeller(tick: number): void {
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
    if (!p || isDead(p) || p.vehicle || !inBankLobby(p.x, p.z)) return this.endTeller('aborted', tick);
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
      if (inVault(p.x, p.z) || (Math.abs(p.x - VAULT_WALL_X) < 0.7 && Math.abs(p.z - VAULT_DOOR.z) < VAULT_DOOR.halfWidth + 0.4)) return true;
    }
    return false;
  }

  private stepHostages(tick: number): void {
    const tellerLoud = this.teller === 'alarm' || this.teller === 'handoff';
    const loud = (this.vaultActive && this.alarm) || tellerLoud;
    if (!loud) {
      // Calm again once both jobs are over.
      if (this.hostages !== 'calm' && !this.vaultActive && !tellerLoud) this.setHostages('calm');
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

  private place(p: SimPlayer, id: number, x: number, z: number, yaw: number): void {
    Object.assign(p, { x, y: 0, z, vx: 0, vz: 0, yaw });
    this.sim.physics.placeCharacter(id, x, 0, z);
  }
}
