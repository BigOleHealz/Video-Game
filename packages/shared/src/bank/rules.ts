import { ALARM_PANEL, BANK_DESK, DROP_OFFS, DROP_RADIUS, inBankLobby, inVault, VAULT_DOOR_SPOT, VAULT_LOOT, type LootItem } from './geometry';

/**
 * The bank robbery's rules, ported from the old game (bank-rules.js and bank-vault.js). The server owns every
 * transition; clients read the same constants and prompts. Times are in seconds, at 30 ticks per second.
 *
 * Two jobs share the branch. The teller job: rob the counter, wait out the alarm while the teller gets the cash,
 * then collect it. The vault job: drill the door (it jams twice and needs restarting) or plant a charge, bag cash
 * carts and gold bars, and carry the bag to a drop-off. Cutting the alarm panel first keeps a drill quiet for a
 * while. Hostages lie down while the alarm sounds, and bolt if no robber watches the lobby.
 */
export const TELLER_PAYOUT = 150;
export const TELLER_ALARM_SECONDS = 8;
export const TELLER_HANDOFF_SECONDS = 25;
export const TELLER_COOLDOWN_SECONDS = 90;
/** After an interrupted teller job. */
export const TELLER_ABORT_SECONDS = 12;

export const DRILL_SECONDS = 36;
/** The drill jams at these fractions of the way through. */
export const DRILL_JAMS = [0.34, 0.68] as const;
export const FUSE_SECONDS = 5;
export const VAULT_OPEN_SECONDS = 120;
export const VAULT_LOCK_SECONDS = 150;
export const GRAB_SECONDS = 1.5;
export const BAG_CAPACITY = 2000;
export const CHARGE_RADIUS = 3.4;
export const CHARGE_DAMAGE = 70;
/** A drill after the alarm is cut stays quiet this long. */
export const SILENT_SECONDS = 30;
/** Hostages left unwatched this long while the alarm sounds run for it. */
export const HOSTAGE_SECONDS = 20;
/** While the vault job is loud, every robber still inside takes more heat this often. */
export const ESCALATE_SECONDS = 30;

export type TellerPhase = 'ready' | 'alarm' | 'handoff' | 'cooldown';
export type TellerOutcome = 'none' | 'collected' | 'aborted';
export type VaultPhase = 'sealed' | 'drilling' | 'jammed' | 'fuse' | 'open' | 'locked';
export type VaultMethod = 'none' | 'drill' | 'charge';
export type Hostages = 'calm' | 'down' | 'fled';

export const TELLER_PHASES: readonly TellerPhase[] = ['ready', 'alarm', 'handoff', 'cooldown'];
export const TELLER_OUTCOMES: readonly TellerOutcome[] = ['none', 'collected', 'aborted'];
export const VAULT_PHASES: readonly VaultPhase[] = ['sealed', 'drilling', 'jammed', 'fuse', 'open', 'locked'];
export const VAULT_METHODS: readonly VaultMethod[] = ['none', 'drill', 'charge'];
export const HOSTAGE_STATES: readonly Hostages[] = ['calm', 'down', 'fled'];

/** What the whole branch looks like. Everyone gets the same one; `BankYou` is per player. */
export interface BankView {
  teller: TellerPhase;
  /** Tick the teller phase ends (alarm, handoff, cooldown), 0 for none. */
  tellerDeadline: number;
  /** Player robbing the teller, 0 for none. */
  claimant: number;
  outcome: TellerOutcome;
  vault: VaultPhase;
  /** Tick the vault phase ends (fuse, open, locked), 0 for none. */
  vaultDeadline: number;
  method: VaultMethod;
  /** Ticks drilled so far, and the tick the current stretch started (drilling only), so clients count the drill on their own. */
  drilled: number;
  drillSince: number;
  /** Bit i set: VAULT_LOOT[i] is gone. */
  loot: number;
  alarm: boolean;
  /** The alarm panel was cut. */
  silent: boolean;
  hostages: Hostages;
  /** Players carrying a heist bag, and what is in it. */
  carriers: { id: number; value: number }[];
}

export interface BankYou {
  /** Value of the bag on your back. */
  bag: number;
  /** The loot id you are bagging, -1 for none. */
  bagging: number;
}

export const DRILL_TICKS = DRILL_SECONDS * 30;

/** Drill progress, 0 to 99 while drilling (100 is open), at server tick `tick`. */
export function drillPercent(view: Pick<BankView, 'vault' | 'drilled' | 'drillSince'>, tick: number): number {
  const ticks = view.drilled + (view.vault === 'drilling' ? Math.max(0, tick - view.drillSince) : 0);
  return Math.min(99, Math.floor((ticks / DRILL_TICKS) * 100));
}

export const withinReach = (x: number, z: number, spot: { x: number; z: number; reach: number }): boolean => Math.hypot(x - spot.x, z - spot.z) <= spot.reach;
export const atBankDesk = (x: number, z: number): boolean => withinReach(x, z, BANK_DESK) && inBankLobby(x, z);
export const atAlarmPanel = (x: number, z: number): boolean => withinReach(x, z, ALARM_PANEL);
export const atVaultDoor = (x: number, z: number): boolean => withinReach(x, z, VAULT_DOOR_SPOT);

/** The nearest loot still in the vault within reach of a player at (x, z), if any. */
export function lootInReach(x: number, z: number, loot: number): LootItem | undefined {
  if (!inVault(x, z)) return undefined;
  let best: LootItem | undefined;
  let distance = 1.05;
  for (const item of VAULT_LOOT) {
    if (loot & (1 << item.id)) continue;
    const d = Math.hypot(x - item.reachX, z - item.reachZ);
    if (d < distance) {
      distance = d;
      best = item;
    }
  }
  return best;
}

export type DropOff = (typeof DROP_OFFS)[number];

export function dropOffAt(x: number, z: number): DropOff | undefined {
  return DROP_OFFS.find((d) => Math.hypot(x - d.x, z - d.z) <= DROP_RADIUS);
}

export function nearestDropOff(x: number, z: number): DropOff {
  let best = DROP_OFFS[0]!;
  let distance = Infinity;
  for (const d of DROP_OFFS) {
    const n = Math.hypot(x - d.x, z - d.z);
    if (n < distance) {
      distance = n;
      best = d;
    }
  }
  return best;
}

/** What the player can do where they stand. Each action has a BankActionCode on the wire. */
export type BankPromptAction = 'rob' | 'collect' | 'drill' | 'charge' | 'restart' | 'cut' | 'grab';
export interface BankPrompt {
  /** The main action, or null when there's only something to read. */
  action: BankPromptAction | null;
  /** A second choice: plant a charge instead of drilling. */
  alt?: BankPromptAction;
  /** Loot id, for grab. */
  item?: number;
  label: string;
  detail: string;
}

const secondsLeft = (deadline: number, tick: number): number => Math.max(0, Math.ceil((deadline - tick) / 30));

/** The one prompt the branch offers player `self` standing at (x, z), or null. */
export function bankPrompt(view: BankView, you: BankYou, self: number, x: number, z: number, tick: number): BankPrompt | null {
  if (atAlarmPanel(x, z)) {
    if (view.alarm) return { action: null, label: '', detail: 'Alarm panel · Alarm already tripped' };
    if (view.silent) return { action: null, label: '', detail: 'Alarm panel · Cut · Drill now for a silent head start' };
    if (view.vault === 'sealed') return { action: 'cut', label: 'Cut alarm', detail: 'Alarm panel · Cut the vault alarm' };
    return null;
  }
  if (atVaultDoor(x, z)) {
    switch (view.vault) {
      case 'sealed':
        return { action: 'drill', alt: 'charge', label: 'Drill vault', detail: 'Vault door · Drill it, or plant a charge' };
      case 'jammed':
        return { action: 'restart', label: 'Restart drill', detail: 'Drill jammed · Restart it' };
      case 'drilling':
        return { action: null, label: '', detail: `Drilling · ${drillPercent(view, tick)}%` };
      case 'fuse':
        return { action: null, label: '', detail: `Charge armed · Stand clear · ${secondsLeft(view.vaultDeadline, tick)}s` };
      case 'locked':
        return { action: null, label: '', detail: `Time lock engaged · Vault reopens in ${secondsLeft(view.vaultDeadline, tick)}s` };
      default:
        return null;
    }
  }
  if (atBankDesk(x, z)) {
    switch (view.teller) {
      case 'ready':
        return { action: 'rob', label: 'Rob teller', detail: 'Biscayne Mutual · Demand the cash' };
      case 'alarm':
        return { action: null, label: '', detail: `Alarm sounding · Teller bagging the cash · ${secondsLeft(view.tellerDeadline, tick)}s` };
      case 'handoff':
        return view.claimant === self
          ? { action: 'collect', label: `Collect $${TELLER_PAYOUT}`, detail: `Teller · Take the cash · ${secondsLeft(view.tellerDeadline, tick)}s` }
          : { action: null, label: '', detail: 'Teller handing over the cash' };
      case 'cooldown':
        return { action: null, label: '', detail: `${view.outcome === 'aborted' ? 'Robbery interrupted' : 'Cash collected'} · Teller reopens in ${secondsLeft(view.tellerDeadline, tick)}s` };
    }
  }
  if (view.vault !== 'open' || !inVault(x, z)) return null;
  if (you.bagging >= 0) return { action: null, label: '', detail: 'Bagging…' };
  const item = lootInReach(x, z, view.loot);
  if (!item) return null;
  if (you.bag + item.value > BAG_CAPACITY) return { action: null, label: '', detail: `Bag full · $${you.bag} · Get to a drop-off` };
  const what = item.kind === 'gold' ? 'gold bar' : 'cash cart';
  return { action: 'grab', item: item.id, label: `Bag ${what}`, detail: `Bag ${what} · $${item.value}` };
}
