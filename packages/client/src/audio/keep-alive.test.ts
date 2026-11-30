import { describe, expect, it } from 'vitest';
import { hasAudioSession, silentWav } from './keep-alive';

describe('silentWav', () => {
  it('writes a valid, silent PCM WAV of the asked length', () => {
    const wav = silentWav(1);
    const view = new DataView(wav.buffer);
    expect(String.fromCharCode(...wav.slice(0, 4))).toBe('RIFF');
    expect(String.fromCharCode(...wav.slice(8, 12))).toBe('WAVE');
    expect(view.getUint32(4, true)).toBe(wav.length - 8);
    expect(view.getUint32(24, true)).toBe(8000);
    expect(view.getUint32(40, true)).toBe(8000);
    expect(wav.length).toBe(44 + 8000);
    expect(wav.slice(44).every((b) => b === 128)).toBe(true);
  });
});

describe('hasAudioSession', () => {
  it('detects the audio session API', () => {
    expect(hasAudioSession({ audioSession: { type: 'auto' } })).toBe(true);
    expect(hasAudioSession({})).toBe(false);
  });
});
