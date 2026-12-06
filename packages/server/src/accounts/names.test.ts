import { describe, expect, it } from 'vitest';
import { usernameProblem } from './names';

describe('usernames', () => {
  it('takes ordinary names', () => {
    for (const name of ['Bay_Runner', 'matt94', 'Kat', 'ABCDEFGHIJKLMNOP', 'cassette_king']) expect(usernameProblem(name), name).toBeNull();
  });

  it('refuses the wrong shape', () => {
    for (const name of ['ab', 'ABCDEFGHIJKLMNOPQ', 'has space', 'émile', 'dash-name', '_lead', 'trail_', 'Guest1234']) expect(usernameProblem(name), name).not.toBeNull();
  });

  it('refuses names that pass for staff or the system, in any case or with underscores', () => {
    for (const name of ['Admin', 'ad_min', 'REAL_ADMIN', 'Moderator7', 'official_bay', 'Owner', 'Claude', 'Police']) expect(usernameProblem(name), name).toBe('That name is reserved');
  });

  it('refuses reserved names spelled with digits for letters', () => {
    for (const name of ['Adm1n', '0wner', 'M0d3rator', 'St4ff', 'the_0ff1c1al', 'Sy5tem']) expect(usernameProblem(name), name).toBe('That name is reserved');
    // Ordinary names with digits are fine.
    for (const name of ['Player1', 'Bay_Rider77', 'Marco2026', 'Zed_4']) expect(usernameProblem(name), name).toBeNull();
  });

  it('refuses profanity, including split by underscores and leetspeak', () => {
    for (const name of ['fuck', 'Fuck_you', 'sh1thead', 'big_cunt']) expect(usernameProblem(name), name).toBe('Pick a different name');
  });
});
