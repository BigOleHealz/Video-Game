import { describe, expect, it } from 'vitest';
import { BLACKJACK_SEATS, CASINO_DOOR, CASINO_EXIT_PAD, ROULETTE_TABLE, SLOT_MACHINES } from '@game/shared';
import { casinoPrompt } from './casino-ui';

const free = [false, false, false, false];

describe('casinoPrompt', () => {
  it('offers the door only when standing at it', () => {
    expect(casinoPrompt({ x: CASINO_DOOR.x, z: CASINO_DOOR.z, inside: false, seated: false, taken: free, touch: false })).toBe('Press E to enter Palma de Sal');
    expect(casinoPrompt({ x: CASINO_DOOR.x, z: CASINO_DOOR.z + 6, inside: false, seated: false, taken: free, touch: false })).toBeNull();
  });

  it('names the ENTER button on phones', () => {
    expect(casinoPrompt({ x: CASINO_DOOR.x, z: CASINO_DOOR.z, inside: false, seated: false, taken: free, touch: true })).toMatch(/^Tap ENTER/);
  });

  it('offers a free seat, not a taken one, and nothing once seated', () => {
    const seat = BLACKJACK_SEATS[2]!;
    const at = { x: seat.x, z: seat.z, inside: true, seated: false, touch: false };
    expect(casinoPrompt({ ...at, taken: free })).toBe('Press E to sit at the blackjack table');
    expect(casinoPrompt({ ...at, taken: [true, true, true, true] })).toBeNull();
    expect(casinoPrompt({ ...at, taken: free, seated: true })).toBeNull();
  });

  it('offers the exit at the back door', () => {
    expect(casinoPrompt({ x: CASINO_EXIT_PAD.x, z: CASINO_EXIT_PAD.z, inside: true, seated: false, taken: free, touch: false })).toBe('Press E to leave the casino');
  });

  it('offers the slots at a machine and nowhere else on the floor', () => {
    const front = SLOT_MACHINES[0]!.front;
    expect(casinoPrompt({ x: front.x, z: front.z, inside: true, seated: false, taken: free, touch: false })).toBe('Pick a stake to spin the slots');
    expect(casinoPrompt({ x: front.x, z: front.z + 1.7, inside: true, seated: false, taken: free, touch: false })).toBeNull();
  });

  it('offers roulette chips beside the roulette table, not across the room', () => {
    const near = { x: ROULETTE_TABLE.x, z: ROULETTE_TABLE.z + ROULETTE_TABLE.hz + 1, inside: true, seated: false, taken: free, touch: false };
    expect(casinoPrompt(near)).toBe('Tap a spot to put a chip on the roulette table');
    expect(casinoPrompt({ ...near, z: near.z - 8 })).toBeNull();
  });

  it('calls the salon\'s machines high limit', () => {
    const front = SLOT_MACHINES.find((m) => m.salon)!.front;
    expect(casinoPrompt({ x: front.x, z: front.z, inside: true, seated: false, taken: free, touch: false })).toBe('High-limit slots: pick a stake');
  });
});
