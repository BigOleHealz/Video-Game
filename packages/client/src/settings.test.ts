import { describe, expect, it } from 'vitest';
import { policeSyncPress, killCamAllowed } from './settings';

describe('carrying the saved police choice to a new player', () => {
  it('does nothing without a saved choice or when the server already matches', () => {
    expect(policeSyncPress(null, false)).toBe(false);
    expect(policeSyncPress(null, true)).toBe(false);
    expect(policeSyncPress(true, true)).toBe(false);
    expect(policeSyncPress(false, false)).toBe(false);
  });

  it('presses when the saved choice and the server differ, either way round', () => {
    expect(policeSyncPress(true, false)).toBe(true);
    expect(policeSyncPress(false, true)).toBe(true);
  });
});

describe('kill cam flag', () => {
  it('is off unless ?killcam is in the URL', () => {
    expect(killCamAllowed('')).toBe(false);
    expect(killCamAllowed('?play')).toBe(false);
    expect(killCamAllowed('?play&killcam')).toBe(true);
  });
});
