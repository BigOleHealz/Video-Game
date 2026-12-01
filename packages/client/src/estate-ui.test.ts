import { describe, expect, it } from 'vitest';
import { ESTATES, type SafeView } from '@game/shared';
import { estatePrompt } from './estate-ui';

const CASA = ESTATES[1]!;
const safes = (casa: Partial<SafeView>): SafeView[] => [
  { phase: 'ready', progress: 0, cracker: 0, alarm: false, restockAt: 0 },
  { phase: 'ready', progress: 0, cracker: 0, alarm: false, restockAt: 0, ...casa },
];

describe('estatePrompt', () => {
  it('offers the safe, and nothing at the front door (the houses are walked into)', () => {
    expect(estatePrompt(CASA.safe.pad.x, CASA.safe.pad.z, true, 1, safes({}))).toBe('Tap ENTER to crack the safe');
    expect(estatePrompt(-20, -416, false, 1, safes({}))).toBeNull();
    expect(estatePrompt(-44, -404, false, 1, safes({}))).toBeNull();
    expect(estatePrompt(0, 0, false, 1, safes({}))).toBeNull();
  });
  it('shows the dial while you work it, and who has it otherwise', () => {
    const { x, z } = CASA.safe.pad;
    expect(estatePrompt(x, z, false, 1, safes({ phase: 'cracking', cracker: 1, progress: 0.42 }))).toBe('Working the dial… 42% · keep still · Press E to stop');
    expect(estatePrompt(x, z, false, 2, safes({ phase: 'cracking', cracker: 1 }))).toBe('Someone is working this safe');
    expect(estatePrompt(x, z, false, 1, safes({ phase: 'empty' }))).toBe('The safe is empty');
    expect(estatePrompt(-44, -404, false, 1, safes({ phase: 'cracking', cracker: 1 }))).toBe('Get back to the safe to keep working the dial');
  });
});
