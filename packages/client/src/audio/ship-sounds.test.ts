import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { gunVoices } from './aircraft-guns';
import { PHALANX_LOOP } from './gun-bursts';
import { SHIP_HORN_LOOP } from './horns';
import { boatEngine } from './vehicle-sound';
import { boatSounds } from './engines';
import { LATE_SOUNDS } from './game-audio';

const audioSource = readFileSync(new URL('../../../../tools/assets/src/audio.ts', import.meta.url), 'utf8');
const sfx = (f: string): string => new URL(`../../../../assets/audio/sfx/${f}`, import.meta.url).pathname;

describe('destroyer, Phalanx, airboat and gator sounds', () => {
  it('ships every recording in both formats, and registers each name the game plays', () => {
    const files = ['weapons/naval-gun-1', 'weapons/naval-gun-2', 'weapons/naval-gun-3', 'weapons/naval-gun-far-1', 'weapons/phalanx', 'weapons/phalanx-tail', 'weapons/vls-launch', 'vehicles/ship-horn', 'vehicles/ship-engine', 'vehicles/airboat-run', 'animals/gator-growl-1', 'animals/gator-growl-2', 'animals/gator-growl-3', 'animals/gator-hiss-1'];
    for (const f of files) for (const ext of ['ogg', 'm4a']) expect(existsSync(sfx(`${f}.${ext}`)), `${f}.${ext}`).toBe(true);
    for (const name of ['naval-gun', 'naval-gun-far', 'phalanx', 'phalanx-tail', 'vls-launch', 'ship-horn', 'engine-ship', 'engine-airboat', 'gator-growl', 'gator-hiss']) expect(audioSource).toContain(`'${name}':`.replace("'phalanx':", 'phalanx:'));
  });

  it('fetches the one-shots late, so the first download does not grow', () => {
    for (const n of ['naval-gun', 'naval-gun-far', 'vls-launch', 'gator-growl', 'gator-hiss']) expect(LATE_SOUNDS).toContain(n);
  });

  it('the Phalanx is a looped burst, not a clip per round', () => {
    expect(gunVoices('phalanx', 10, 0, 1)).toEqual([]);
    expect(PHALANX_LOOP.end).toBeGreaterThan(PHALANX_LOOP.start);
    expect(SHIP_HORN_LOOP.end).toBeGreaterThan(SHIP_HORN_LOOP.start);
  });

  it('the ship idles low and the airboat is always loud', () => {
    expect(boatEngine('ship', 0, true).level).toBeGreaterThan(0.3);
    expect(boatEngine('ship', 1, true).rate).toBeLessThan(boatEngine('outboard', 1, true).rate);
    expect(boatEngine('airboat', 1, true).level).toBeGreaterThan(boatEngine('airboat', 0, true).level);
    expect(boatEngine('airboat', 0, false).level).toBe(0);
    expect(boatSounds('airboat')).toContain('engine-airboat');
  });
});
