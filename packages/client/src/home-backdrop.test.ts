import { describe, expect, it } from 'vitest';
import { parseMenuFiles, wantsVideo } from './home-backdrop';

describe('home screen backdrop', () => {
  it('reads the manifest’s menu entry, and nothing from an older or broken one', () => {
    const menu = { webm: 'menu/menu-flight.0123456789.webm', video: 'menu/menu-flight.0123456789.mp4', poster: 'menu/menu-flight.0123456789.jpg', music: 'menu/menu-final-stand.0123456789.mp3' };
    expect(parseMenuFiles({ models: {}, menu })).toEqual(menu);
    expect(parseMenuFiles({ models: {} })).toBeNull();
    expect(parseMenuFiles(null)).toBeNull();
    expect(parseMenuFiles({ menu: { ...menu, webm: undefined } })).toBeNull();
    // Only files the asset build wrote under menu/: never a path out of it or another host.
    expect(parseMenuFiles({ menu: { ...menu, video: '../secrets.mp4' } })).toBeNull();
    expect(parseMenuFiles({ menu: { ...menu, music: 'https://example.com/a.mp3' } })).toBeNull();
  });

  it('holds the still instead of the video with reduced motion or Save-Data', () => {
    expect(wantsVideo(false, false)).toBe(true);
    expect(wantsVideo(true, false)).toBe(false);
    expect(wantsVideo(false, true)).toBe(false);
  });
});
