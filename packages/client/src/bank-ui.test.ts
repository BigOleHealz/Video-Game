import { describe, expect, it } from 'vitest';
import { BANK_DOOR, BANK_EXIT_PAD, MessageType, type BankStateMessage } from '@game/shared';
import { bankDoorPrompt, bankStatus } from './bank-ui';

const quiet: BankStateMessage = {
  type: MessageType.BankState, revision: 1, teller: 'ready', tellerDeadline: 0, claimant: 0, outcome: 'none', vault: 'sealed', vaultDeadline: 0, method: 'none',
  drilled: 0, drillSince: 0, loot: 0, alarm: false, silent: false, hostages: 'calm', carriers: [], you: { bag: 0, bagging: -1 },
};

describe('bankDoorPrompt', () => {
  it('offers the street door only when standing at it, and names ENTER on phones', () => {
    expect(bankDoorPrompt(BANK_DOOR.x, BANK_DOOR.z, false)).toBe('Press E to enter Biscayne Mutual Bank');
    expect(bankDoorPrompt(BANK_DOOR.x, BANK_DOOR.z, true)).toMatch(/^Tap ENTER/);
    expect(bankDoorPrompt(BANK_DOOR.x + 8, BANK_DOOR.z, false)).toBeNull();
  });

  it('offers the way out on the pad inside, and nothing elsewhere in the branch', () => {
    expect(bankDoorPrompt(BANK_EXIT_PAD.x, BANK_EXIT_PAD.z, false)).toBe('Press E to leave the bank');
    expect(bankDoorPrompt(BANK_EXIT_PAD.x, BANK_EXIT_PAD.z - 5, false)).toBeNull();
  });
});

describe('bankStatus', () => {
  it('is empty while the bank is quiet', () => {
    expect(bankStatus(quiet, 0)).toBe('');
  });

  it('shows the alarm, the vault and the hostages', () => {
    expect(bankStatus({ ...quiet, alarm: true, vault: 'open', vaultDeadline: 3600, hostages: 'down' }, 0)).toBe('ALARM · Vault open · time lock in 120s · Hostages down');
    expect(bankStatus({ ...quiet, teller: 'alarm' }, 0)).toBe('ALARM');
    expect(bankStatus({ ...quiet, silent: true }, 0)).toBe('Vault alarm cut');
  });
});
