import { describe, expect, it } from 'vitest';
import { CITY, ESTATES, estateDoors, type SafeView } from '@game/shared';
import { estatePrompt } from './estate-ui';

const doors = estateDoors(CITY);
const casaDoor = doors.find((d) => d.estate.id === 'casa')!;
const CASA = ESTATES[1]!;
const safes = (casa: Partial<SafeView>): SafeView[] => [
  { phase: 'ready', progress: 0, cracker: 0, alarm: false, restockAt: 0 },
  { phase: 'ready', progress: 0, cracker: 0, alarm: false, restockAt: 0, ...casa },
];

describe('estatePrompt', () => {
  it('offers the front door, the safe and the way out', () => {
    expect(estatePrompt(casaDoor.x, casaDoor.z, false, 1, doors, safes({}))).toBe('Press E to go into Casa Luma');
    expect(estatePrompt(CASA.safe.pad.x, CASA.safe.pad.z, true, 1, doors, safes({}))).toBe('Tap ENTER to crack the safe');
    expect(estatePrompt(CASA.exit.x, CASA.exit.z, false, 1, doors, safes({}))).toBe('Press E to leave Casa Luma');
    expect(estatePrompt(0, 0, false, 1, doors, safes({}))).toBeNull();
  });
  it('shows the dial while you work it, and who has it otherwise', () => {
    const { x, z } = CASA.safe.pad;
    expect(estatePrompt(x, z, false, 1, doors, safes({ phase: 'cracking', cracker: 1, progress: 0.42 }))).toBe('Working the dial… 42% · keep still · Press E to stop');
    expect(estatePrompt(x, z, false, 2, doors, safes({ phase: 'cracking', cracker: 1 }))).toBe('Someone is working this safe');
    expect(estatePrompt(x, z, false, 1, doors, safes({ phase: 'empty' }))).toBe('The safe is empty');
    expect(estatePrompt(CASA.room.x, CASA.room.z, false, 1, doors, safes({ phase: 'cracking', cracker: 1 }))).toBe('Get back to the safe to keep working the dial');
  });
});
