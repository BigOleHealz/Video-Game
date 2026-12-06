import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LATE_SOUNDS } from './game-audio';

const audioSource = readFileSync(new URL('../../../../tools/assets/src/audio.ts', import.meta.url), 'utf8');
const sfx = (f: string): string => new URL(`../../../../assets/audio/sfx/${f}`, import.meta.url).pathname;
const names = ['whale-song', 'whale-blow', 'whale-breach', 'sperm-clicks'];

describe('whale sounds', () => {
  it('ships every recording in both formats, and registers each name the game plays', () => {
    const files = ['whale-song-1', 'whale-song-2', 'whale-song-3', 'whale-song-4', 'whale-blow-1', 'whale-blow-2', 'whale-breach-1', 'sperm-clicks-1'];
    for (const f of files) for (const ext of ['ogg', 'm4a']) expect(existsSync(sfx(`animals/${f}.${ext}`)), `${f}.${ext}`).toBe(true);
    for (const n of names) expect(audioSource).toContain(`'${n}':`);
  });

  it('fetches them late, so the first download does not grow', () => {
    for (const n of names) expect(LATE_SOUNDS).toContain(n);
  });
});
