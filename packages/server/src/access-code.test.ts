import { describe, expect, it } from 'vitest';
import { createAccessGate } from './access-code';

describe('access gate', () => {
  it('is open when no code is set, or the code is blank', () => {
    for (const code of [undefined, '', '   ']) {
      const gate = createAccessGate(code);
      expect(gate.required).toBe(false);
      expect(gate.check('', '1.1.1.1')).toBe('ok');
      expect(gate.check('anything', '1.1.1.1')).toBe('ok');
    }
  });

  it('accepts only the code, ignoring surrounding spaces', () => {
    const gate = createAccessGate(' sesame ');
    expect(gate.required).toBe(true);
    expect(gate.check('sesame', 'a')).toBe('ok');
    expect(gate.check(' sesame', 'a')).toBe('ok');
    expect(gate.check('Sesame', 'a')).toBe('wrong');
    expect(gate.check('', 'a')).toBe('wrong');
  });

  it('refuses an address after too many wrong guesses, then lets it try again later', () => {
    let t = 0;
    const gate = createAccessGate('sesame', () => t);
    for (let i = 0; i < 10; i++) expect(gate.check(`guess${i}`, 'a')).toBe('wrong');
    expect(gate.check('sesame', 'a')).toBe('limited');
    expect(gate.check('sesame', 'b')).toBe('ok');
    t = 61_000;
    expect(gate.check('sesame', 'a')).toBe('ok');
  });

  it('does not count an empty code (a client that has none yet) as a guess', () => {
    const gate = createAccessGate('sesame');
    for (let i = 0; i < 50; i++) gate.check('', 'a');
    expect(gate.check('sesame', 'a')).toBe('ok');
  });
});
