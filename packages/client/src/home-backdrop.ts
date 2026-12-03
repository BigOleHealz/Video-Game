/** The asset manifest's home-screen entry (tools/assets/src/menu.ts): built file names under game-assets/. */
export interface MenuFiles {
  /** VP9, offered first. */
  webm: string;
  /** H.264, for browsers without VP9. */
  video: string;
  poster: string;
  music: string;
}

const BASE = `${import.meta.env.BASE_URL}game-assets/`;

/** Reads the manifest's `menu` entry defensively; null without the asset build or with an older one. */
export function parseMenuFiles(manifest: unknown): MenuFiles | null {
  const menu = (manifest as { menu?: unknown } | null)?.menu as Partial<Record<keyof MenuFiles, unknown>> | undefined;
  if (!menu || typeof menu !== 'object') return null;
  const ok = (v: unknown): v is string => typeof v === 'string' && /^menu\/[\w.-]+$/.test(v);
  return ok(menu.webm) && ok(menu.video) && ok(menu.poster) && ok(menu.music) ? { webm: menu.webm, video: menu.video, poster: menu.poster, music: menu.music } : null;
}

/** The home screen's files as URLs, or null when there are none (dev without `pnpm assets`, or offline). */
export async function loadMenuFiles(): Promise<MenuFiles | null> {
  try {
    // Revalidated, as the game does: the manifest keeps its name across builds. The world reads it again on Play (a 304).
    const res = await fetch(`${BASE}manifest.json`, { cache: 'no-cache' });
    if (!res.ok) return null;
    const files = parseMenuFiles(await res.json());
    return files && { webm: BASE + files.webm, video: BASE + files.video, poster: BASE + files.poster, music: BASE + files.music };
  } catch {
    return null;
  }
}

/** Whether to play the flight video or hold its still: not with reduced motion, nor when the browser asks to save data. */
export function wantsVideo(reducedMotion: boolean, saveData: boolean): boolean {
  return !reducedMotion && !saveData;
}

/**
 * Fills `box` with the still and, once it is playing, the looping flight over the city (muted and inline, so iOS
 * autoplays it). The still shows first and stays if the video can't play (Low Power Mode, a failed load).
 * Returns a function that stops the video and drops its stream.
 */
export function mountBackdrop(box: HTMLElement, files: MenuFiles): () => void {
  const still = document.createElement('img');
  still.className = 'home-still';
  still.alt = '';
  still.decoding = 'async';
  still.addEventListener('load', () => box.classList.add('has-still'), { once: true });
  still.src = files.poster;
  box.append(still);
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const saveData = !!(navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData;
  if (!wantsVideo(reduced, saveData)) return () => still.remove();
  const video = document.createElement('video');
  video.className = 'home-video';
  video.muted = true;
  video.defaultMuted = true;
  video.loop = true;
  video.autoplay = true;
  video.playsInline = true;
  video.setAttribute('playsinline', '');
  video.setAttribute('muted', '');
  video.preload = 'auto';
  video.disablePictureInPicture = true;
  video.setAttribute('aria-hidden', 'true');
  video.addEventListener('playing', () => box.classList.add('has-video'), { once: true });
  for (const [src, type] of [[files.webm, 'video/webm; codecs="vp9"'], [files.video, 'video/mp4']] as const) {
    const source = document.createElement('source');
    source.src = src;
    source.type = type;
    video.append(source);
  }
  box.append(video);
  void video.play().catch(() => { /* autoplay refused: the still stays */ });
  return () => {
    video.pause();
    video.replaceChildren();
    video.load();
    video.remove();
    still.remove();
  };
}
