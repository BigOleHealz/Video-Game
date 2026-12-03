import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { DOG_SOUNDS, HANDLING_SOUNDS, LATE_SOUNDS, LOOP_SOUNDS, SOUND_NAMES, VOLLEY_SOUNDS } from './game-audio';
import { TANK_ENGINE_SOUNDS } from './engines';

describe('sound names', () => {
  // The rocket launch played nothing because 'launch' was never in the load list: a sound that is played must be loaded.
  it('loads every sound that game-audio plays by name', () => {
    const source = readFileSync(new URL('./game-audio.ts', import.meta.url), 'utf8');
    const played = new Set([...source.matchAll(/this\.play\('([a-z0-9/-]+)'/g)].map((m) => m[1]!));
    expect(played.has('launch')).toBe(true);
    const missing = [...played].filter((n) => !SOUND_NAMES.includes(n) && !HANDLING_SOUNDS.includes(n) && !DOG_SOUNDS.includes(n) && !LATE_SOUNDS.includes(n) && !TANK_ENGINE_SOUNDS.includes(n) && !LOOP_SOUNDS.includes(n));
    expect(missing).toEqual([]);
  });

  it('every volleyball recording is a sound the asset build ships', () => {
    const audio = readFileSync(new URL('../../../../tools/assets/src/audio.ts', import.meta.url), 'utf8');
    for (const name of VOLLEY_SOUNDS) expect(audio).toContain(`'${name}':`);
  });
});
