import { describe, expect, it } from 'vitest';
import { TOWERS } from '@game/shared';
import { towerPrompt } from './tower-room';

describe('towerPrompt', () => {
  const [hotel, b810] = TOWERS;
  it('offers the door from the sidewalk and nothing elsewhere outside', () => {
    expect(towerPrompt(hotel!.door.x, hotel!.door.z, false)).toBe('Press E to enter Hotel Maravela');
    expect(towerPrompt(b810!.door.x, b810!.door.z, true)).toBe('Tap ENTER to enter 810 Brickell');
    expect(towerPrompt(0, 0, false)).toBeNull();
  });
  it('names the next floor at a lift, and the street at the lobby doors', () => {
    const lobby = hotel!.rooms[0]!;
    expect(towerPrompt(lobby.lift.x, lobby.lift.z, false)).toBe('Press E to take the lift to Floor 18');
    const top = hotel!.rooms.at(-1)!;
    expect(towerPrompt(top.lift.x, top.lift.z, false)).toBe('Press E to take the lift to the lobby');
    expect(towerPrompt(lobby.exit!.x, lobby.exit!.z, false)).toBe('Press E to go out to the street');
    expect(towerPrompt(lobby.x, lobby.z, false)).toBeNull();
  });
});
