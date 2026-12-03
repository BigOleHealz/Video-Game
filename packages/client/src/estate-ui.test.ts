import { describe, expect, it } from 'vitest';
import { ESTATES, WRECK_STRONGBOX, type SafeView } from '@game/shared';
import { estatePrompt } from './estate-ui';

const CASA = ESTATES[1]!;
const safes = (casa: Partial<SafeView>): SafeView[] => [
  { phase: 'ready', dial: 0, cracker: 0, alarm: false, restockAt: 0 },
  { phase: 'ready', dial: 0, cracker: 0, alarm: false, restockAt: 0, ...casa },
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
    expect(estatePrompt(x, z, false, 1, safes({ phase: 'cracking', cracker: 1, dial: 1 }))).toBe('Cracking the safe · number 2 of 3');
    expect(estatePrompt(x, z, false, 2, safes({ phase: 'cracking', cracker: 1 }))).toBe('Someone is working this safe');
    expect(estatePrompt(x, z, false, 1, safes({ phase: 'empty' }))).toBe('The safe is empty');
    expect(estatePrompt(x, z, false, 1, safes({ dial: 2 }))).toBe('Press E to crack the safe (2 of 3 found)');
    expect(estatePrompt(-44, -404, false, 1, safes({ phase: 'cracking', cracker: 1 }))).toBe('Get back to the safe to keep working the dial');
  });
  it("offers the shipwreck's strongbox to a diver at it on the bridge", () => {
    const sb = WRECK_STRONGBOX;
    const all: SafeView[] = [...safes({}), { phase: 'ready', dial: 0, cracker: 0, alarm: false, restockAt: 0 }];
    expect(estatePrompt(sb.pad.x, sb.pad.z, false, 1, all, sb.y - 0.4)).toBe('Press E to crack the strongbox');
    // Not from the deck below, nor from the surface over it.
    expect(estatePrompt(sb.pad.x, sb.pad.z, false, 1, all, sb.y - 3.5)).toBeNull();
    expect(estatePrompt(sb.pad.x, sb.pad.z, false, 1, all, 0)).toBeNull();
  });
});
