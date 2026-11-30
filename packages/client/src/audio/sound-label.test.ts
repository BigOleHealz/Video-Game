import { describe, expect, it } from 'vitest';
import { MUTE_KEY_CODE, soundLabel } from './game-audio';

describe('sound button', () => {
  it('asks for a click or tap until the browser lets sound start', () => {
    expect(soundLabel('suspended', false, false)).toBe('CLICK FOR SOUND');
    expect(soundLabel('suspended', false, true)).toBe('TAP FOR SOUND');
    expect(soundLabel('interrupted', true, true)).toBe('TAP FOR SOUND');
  });

  it('says whether sound is on once it is running', () => {
    expect(soundLabel('running', false, false)).toBe('SOUND ON');
    expect(soundLabel('running', true, false)).toBe('SOUND OFF');
  });

  it('mutes on a key that is not the map key (M opened the map and muted the game at once)', () => {
    expect(MUTE_KEY_CODE).not.toBe('KeyM');
  });
});
