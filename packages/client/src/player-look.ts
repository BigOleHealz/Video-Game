import { DEFAULT_LOOK, lookFromHex, lookToHex, normalizeLook, PLAYER_BODIES, type Look, type PlayerBody } from '@game/shared';

/** Where a guest's look lives in the browser (an account's is saved on the server too). */
export const LOOK_KEY = 'look';

/**
 * The look this browser plays as: `?look=` (a body index, or 16 hex characters) for tests and screenshots, else the one
 * saved by the editor, else the default body.
 */
export function loadLook(search = '', storage: Pick<Storage, 'getItem'> | null = safeStorage()): Look {
  const flag = new URLSearchParams(search).get('look');
  if (flag !== null) {
    const fromHex = lookFromHex(flag);
    if (fromHex) return fromHex;
    if (/^\d{1,3}$/.test(flag)) return normalizeLook({ body: Number(flag) });
  }
  try {
    return lookFromHex(storage?.getItem(LOOK_KEY)) ?? { ...DEFAULT_LOOK };
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

export function saveLook(look: Look, storage: Pick<Storage, 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(LOOK_KEY, lookToHex(normalizeLook(look)));
  } catch {
    /* storage off: the look lasts this session */
  }
}

/** The body a look draws (the default one for anything unknown). */
export const bodyOf = (look: Look): PlayerBody => PLAYER_BODIES[look.body] ?? PLAYER_BODIES[0]!;

/** The clip set a body's skeleton plays. */
export const clipsOf = (body: PlayerBody): 'rocketbox/female' | 'rocketbox/male' => (body.sex === 'male' ? 'rocketbox/male' : 'rocketbox/female');

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}
