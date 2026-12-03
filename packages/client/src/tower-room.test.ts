import { describe, expect, it } from 'vitest';
import { TOWERS } from '@game/shared';
import { towerPrompt, viewOf, viewsOf } from './tower-room';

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

describe('viewOf', () => {
  it('looks east out of the hotel guest room, south out of the penthouse and the high office floors, and nowhere else', () => {
    const rooms = new Map(TOWERS.flatMap((t) => t.rooms).map((r) => [r.key, r]));
    expect(viewOf(rooms.get('maravela:18')!)?.face).toBe('east');
    expect(viewOf(rooms.get('maravela:41')!)?.face).toBe('south');
    expect(viewOf(rooms.get('b810:30')!)?.face).toBe('south');
    expect(viewOf(rooms.get('b810:12')!)?.face).toBe('south');
  });
});

describe('viewsOf', () => {
  it('gives every hotel room a window: the guest floor east and down the corridor, the penthouse round its corner', () => {
    const rooms = new Map(TOWERS.flatMap((t) => t.rooms).map((r) => [r.key, r]));
    expect(viewsOf(rooms.get('maravela:18')!).map((v) => v.face)).toEqual(['east', 'south']);
    expect(viewsOf(rooms.get('maravela:41')!).map((v) => v.face)).toEqual(['south', 'west']);
    for (const room of TOWERS.find((t) => t.id === 'maravela')!.rooms) expect(viewsOf(room).length).toBeGreaterThan(0);
  });
});
