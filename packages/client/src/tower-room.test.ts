import { describe, expect, it } from 'vitest';
import { TOWERS } from '@game/shared';
import { towerPrompt } from './tower-room';

describe('towerPrompt', () => {
  const [hotel, b810] = TOWERS;
  it('offers the lift at a lobby core and nothing at the street door, upstairs over it or elsewhere outside', () => {
    expect(towerPrompt(hotel!.lift.x, hotel!.lift.z, false)).toBe('Press E to take the lift to Floor 18');
    expect(towerPrompt(b810!.lift.x, b810!.lift.z, true)).toBe('Tap ENTER to take the lift to Floor 12');
    expect(towerPrompt(hotel!.lift.x, hotel!.lift.z, false, 4.5)).toBeNull();
    expect(towerPrompt(hotel!.door.x, hotel!.door.z, false)).toBeNull();
    expect(towerPrompt(0, 0, false)).toBeNull();
  });
  it('names the next floor at a room lift, and the lobby from the top', () => {
    const first = hotel!.rooms[0]!;
    expect(towerPrompt(first.lift.x, first.lift.z, false)).toBe('Press E to take the lift to Penthouse');
    const top = hotel!.rooms.at(-1)!;
    expect(towerPrompt(top.lift.x, top.lift.z, false)).toBe('Press E to take the lift to the lobby');
    expect(towerPrompt(first.x, first.z, false)).toBeNull();
  });
});
