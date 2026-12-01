import { describe, expect, it } from 'vitest';
import { ALARM_PANEL, BANK_DESK, DROP_OFFS, inBankLobby, inBankRoom, inManagerOffice, inVault, VAULT_DOOR_SPOT, VAULT_LOOT } from './geometry';
import { BAG_CAPACITY, bankPrompt, clock, dialDistance, DRILL_TICKS, drillPercent, dropOffAt, lootInReach, nearestDropOff, type BankView } from './rules';

const quiet: BankView = {
  teller: 'ready', tellerDeadline: 0, claimant: 0, outcome: 'none', vault: 'sealed', vaultDeadline: 0, method: 'none',
  drilled: 0, drillSince: 0, loot: 0, alarm: false, silent: false, hostages: 'calm', holdup: false, keycard: 0, dial: 0, carriers: [],
};
const empty = { bag: 0, bagging: -1, dialTarget: -1 };

describe('bank rules', () => {
  it('places the spots where they belong: desk and panel in the lobby, every loot reach point in the vault', () => {
    expect(inBankLobby(BANK_DESK.x, BANK_DESK.z)).toBe(true);
    expect(inBankLobby(ALARM_PANEL.x, ALARM_PANEL.z)).toBe(true);
    expect(inBankLobby(VAULT_DOOR_SPOT.x, VAULT_DOOR_SPOT.z)).toBe(true);
    for (const item of VAULT_LOOT) {
      expect(inVault(item.reachX, item.reachZ)).toBe(true);
      expect(lootInReach(item.reachX, item.reachZ, 0)).toBe(item);
    }
    expect(inBankRoom(0, 40)).toBe(false);
    for (const d of DROP_OFFS) expect(dropOffAt(d.x, d.z)).toBe(d);
    expect(nearestDropOff(15, 60).name).toBe(DROP_OFFS[0]!.name);
  });

  it('counts the drill from the server tick, and never shows 100 before it opens', () => {
    expect(drillPercent({ vault: 'drilling', drilled: 0, drillSince: 100 }, 100 + DRILL_TICKS / 2)).toBe(50);
    expect(drillPercent({ vault: 'jammed', drilled: DRILL_TICKS / 4, drillSince: 0 }, 99999)).toBe(25);
    expect(drillPercent({ vault: 'drilling', drilled: 0, drillSince: 0 }, DRILL_TICKS * 3)).toBe(99);
  });

  it('prompts by place and phase', () => {
    expect(bankPrompt(quiet, empty, 1, BANK_DESK.x, BANK_DESK.z, 0)?.action).toBe('rob');
    expect(bankPrompt({ ...quiet, teller: 'handoff', claimant: 1 }, empty, 1, BANK_DESK.x, BANK_DESK.z, 0)?.action).toBe('collect');
    expect(bankPrompt({ ...quiet, teller: 'handoff', claimant: 2 }, empty, 1, BANK_DESK.x, BANK_DESK.z, 0)?.action).toBeNull();
    expect(bankPrompt(quiet, empty, 1, VAULT_DOOR_SPOT.x, VAULT_DOOR_SPOT.z, 0)).toMatchObject({ action: 'drill', alt: 'charge' });
    expect(bankPrompt(quiet, empty, 1, ALARM_PANEL.x, ALARM_PANEL.z, 0)?.action).toBe('cut');
    expect(bankPrompt({ ...quiet, alarm: true }, empty, 1, ALARM_PANEL.x, ALARM_PANEL.z, 0)?.action).toBeNull();
    const bar = VAULT_LOOT[8]!;
    const open = { ...quiet, vault: 'open' as const };
    expect(bankPrompt(open, empty, 1, bar.reachX, bar.reachZ, 0)).toMatchObject({ action: 'grab', item: bar.id });
    expect(bankPrompt(open, { bag: BAG_CAPACITY, bagging: -1, dialTarget: -1 }, 1, bar.reachX, bar.reachZ, 0)?.action).toBeNull();
    expect(bankPrompt({ ...open, loot: 1 << bar.id }, empty, 1, bar.reachX, bar.reachZ, 0)?.item).not.toBe(bar.id);
    expect(bankPrompt(quiet, empty, 1, bar.reachX, bar.reachZ, 0)).toBeNull();
  });

  it('offers the keycard in the manager\'s office only during a hold-up, and the dial to whoever holds it', () => {
    const office = { x: -12.3, z: -182.6 };
    expect(inManagerOffice(office.x, office.z)).toBe(true);
    expect(inManagerOffice(BANK_DESK.x, BANK_DESK.z)).toBe(false);
    expect(bankPrompt(quiet, empty, 1, office.x, office.z, 0)?.action).toBeNull();
    const holdup = { ...quiet, holdup: true };
    expect(bankPrompt(holdup, empty, 1, office.x, office.z, 0)?.action).toBe('keycard');
    expect(bankPrompt({ ...holdup, keycard: 2 }, empty, 1, office.x, office.z, 0)?.action).toBeNull();
    expect(bankPrompt({ ...holdup, keycard: 1 }, empty, 1, VAULT_DOOR_SPOT.x, VAULT_DOOR_SPOT.z, 0)).toMatchObject({ action: 'dial', alt: 'charge' });
    expect(bankPrompt({ ...holdup, keycard: 2 }, empty, 1, VAULT_DOOR_SPOT.x, VAULT_DOOR_SPOT.z, 0)?.action).toBe('drill');
    const dialing = { ...holdup, keycard: 1, vault: 'dialing' as const, dial: 1 };
    expect(bankPrompt(dialing, empty, 1, VAULT_DOOR_SPOT.x, VAULT_DOOR_SPOT.z, 0)).toMatchObject({ action: 'dial', detail: 'Vault dial · Number 2 of 3' });
    expect(bankPrompt(dialing, empty, 2, VAULT_DOOR_SPOT.x, VAULT_DOOR_SPOT.z, 0)?.action).toBeNull();
  });

  it('measures the dial the short way round, and shows long waits in minutes', () => {
    expect(dialDistance(98, 2)).toBe(4);
    expect(dialDistance(10, 13)).toBe(3);
    expect(dialDistance(0, 50)).toBe(50);
    expect(clock(45)).toBe('45s');
    expect(clock(425)).toBe('7:05');
  });
});
