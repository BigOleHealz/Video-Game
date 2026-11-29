import { mkdtempSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildAudio, missingSources, SOUNDS } from './audio';

const repo = resolve(import.meta.dirname, '../../..');

describe('audio build', () => {
  it('finds every recording the sound table names', () => {
    expect(missingSources(repo)).toEqual([]);
  });

  it('ships each sound under hashed names and lists them in the manifest', () => {
    const out = mkdtempSync(join(tmpdir(), 'audio-'));
    const manifest = buildAudio(repo, out);
    expect(Object.keys(manifest.sounds).sort()).toEqual(expect.arrayContaining([...Object.keys(SOUNDS), 'tire-squeal']));
    expect(manifest.sounds.carbine!.files).toHaveLength(6);
    for (const s of Object.values(manifest.sounds)) for (const f of s.files) for (const file of Object.values(f)) expect(existsSync(join(out, file))).toBe(true);
    // Opus plus an AAC copy for Safari on every SFX-library sound.
    expect(manifest.sounds['step/concrete']!.files.every((f) => f.ogg && f.m4a)).toBe(true);
    expect(manifest.music.map((m) => m.id)).toHaveLength(5);
  });
});
