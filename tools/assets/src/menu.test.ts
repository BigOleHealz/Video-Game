import { existsSync, mkdtempSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { buildMenu, missingMenuSources } from './menu';

const repo = resolve(import.meta.dirname, '../../..');

describe('home screen files', () => {
  it('has every source it names', () => {
    expect(missingMenuSources(repo)).toEqual([]);
  });

  it('ships them under hashed names', () => {
    const out = mkdtempSync(join(tmpdir(), 'menu-'));
    const menu = buildMenu(repo, out);
    for (const file of Object.values(menu)) {
      expect(file).toMatch(/^menu\/[\w-]+\.[0-9a-f]{10}\.(webm|mp4|jpg|mp3)$/);
      expect(existsSync(join(out, file))).toBe(true);
    }
  });

  it('keeps the streamed backdrop and music small', () => {
    // They stream after the home screen has drawn, but a phone on a slow line still waits for them.
    expect(statSync(join(repo, 'assets/video/menu-flight.webm')).size).toBeLessThan(4.5e6);
    expect(statSync(join(repo, 'assets/video/menu-flight.mp4')).size).toBeLessThan(4.5e6);
    expect(statSync(join(repo, 'assets/video/menu-flight.jpg')).size).toBeLessThan(250e3);
    expect(statSync(join(repo, 'assets/audio/menu-final-stand.mp3')).size).toBeLessThan(3.5e6);
  });
});
