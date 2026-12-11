import { describe, expect, it } from 'vitest';
import { MessageType, type BankStateMessage } from '@game/shared';
import { bankStatus, dialFeel } from './bank-ui';

const quiet: BankStateMessage = {
  type: MessageType.BankState, site: 0, revision: 1, teller: 'ready', tellerDeadline: 0, claimant: 0, outcome: 'none', vault: 'sealed', vaultDeadline: 0, method: 'none',
  drilled: 0, drillSince: 0, loot: 0, alarm: false, silent: false, hostages: 'calm', holdup: false, keycard: 0, dial: 0, carriers: [], you: { bag: 0, bagging: -1, dialTarget: -1 },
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

  it('shows a hold-up, the dial and a time lock in minutes', () => {
    expect(bankStatus({ ...quiet, holdup: true, hostages: 'down' }, 0)).toBe('Hold-up · Hostages down');
    expect(bankStatus({ ...quiet, holdup: true, vault: 'dialing', dial: 2 }, 0)).toBe('Cracking the dial · 2 of 3 · Hold-up');
    expect(bankStatus({ ...quiet, vault: 'locked', vaultDeadline: 30 * 425 }, 0)).toBe('Vault time-locked · 7:05');
  });
});

describe('dialFeel', () => {
  it('clicks harder the closer the dial is to the next number, across zero too, and not at all far off or with no target', () => {
    expect(dialFeel(40, 40)).toBe(1);
    expect(dialFeel(43, 40)).toBeGreaterThan(dialFeel(46, 40));
    expect(dialFeel(46, 40)).toBeGreaterThan(0);
    expect(dialFeel(60, 40)).toBe(0);
    expect(dialFeel(98, 1)).toBeGreaterThan(0);
    expect(dialFeel(40, -1)).toBe(0);
  });
});
