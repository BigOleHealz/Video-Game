import { describe, expect, it } from 'vitest';
import { MessageType, type BankStateMessage } from '@game/shared';
import { bankStatus } from './bank-ui';

const quiet: BankStateMessage = {
  type: MessageType.BankState, revision: 1, teller: 'ready', tellerDeadline: 0, claimant: 0, outcome: 'none', vault: 'sealed', vaultDeadline: 0, method: 'none',
  drilled: 0, drillSince: 0, loot: 0, alarm: false, silent: false, hostages: 'calm', carriers: [], you: { bag: 0, bagging: -1 },
};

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
