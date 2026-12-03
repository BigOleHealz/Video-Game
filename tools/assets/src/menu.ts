import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * The home screen's backdrop and music: a camera flight round the casino and the bay rendered from the game (tools/menu/,
 * see CREDITS.md), its first frame as a still to show at once, and the owner's menu theme. The home screen streams them
 * after it has drawn, and only there: a quick join (`?play`) never fetches them.
 */
export const MENU_SOURCES = {
  /** VP9 WebM, offered first (smaller; Chromium builds without H.264 play it), looped muted behind the menu. */
  webm: 'video/menu-flight.webm',
  /** H.264 MP4, for browsers without VP9 (older iPhones). */
  video: 'video/menu-flight.mp4',
  /** The video's first frame, shown until the video plays (and instead of it with reduced motion). */
  poster: 'video/menu-flight.jpg',
  /** "Final Stand", the owner's menu theme. */
  music: 'audio/menu-final-stand.mp3',
} as const;

export interface MenuManifest {
  webm: string;
  video: string;
  poster: string;
  music: string;
}

/** Copies the home screen's files into the build under content-hashed names (in menu/) and returns their manifest entry. */
export function buildMenu(repo: string, outRoot: string): MenuManifest {
  const ship = (source: string): string => {
    const from = join(repo, 'assets', source);
    const bytes = readFileSync(from);
    const base = source.slice(source.lastIndexOf('/') + 1);
    const dot = base.lastIndexOf('.');
    const name = `menu/${base.slice(0, dot)}.${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}${base.slice(dot)}`;
    mkdirSync(join(outRoot, 'menu'), { recursive: true });
    copyFileSync(from, join(outRoot, name));
    return name;
  };
  return { webm: ship(MENU_SOURCES.webm), video: ship(MENU_SOURCES.video), poster: ship(MENU_SOURCES.poster), music: ship(MENU_SOURCES.music) };
}

/** Source files the home screen needs that are missing (the test checks this is empty). */
export function missingMenuSources(repo: string): string[] {
  return Object.values(MENU_SOURCES).filter((f) => !existsSync(join(repo, 'assets', f)));
}
