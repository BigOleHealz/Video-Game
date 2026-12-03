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

/** A body's number among its sex's bodies, from 1 (the editor's tiles). */
export function bodyNumber(index: number): number {
  const body = PLAYER_BODIES[index] ?? PLAYER_BODIES[0]!;
  return PLAYER_BODIES.filter((b) => b.sex === body.sex).indexOf(body) + 1;
}

/** A body's name in the editor and on the home screen: "Woman 3 · Business". */
export function lookLabel(index: number): string {
  const body = PLAYER_BODIES[index] ?? PLAYER_BODIES[0]!;
  return `${body.sex === 'male' ? 'Man' : 'Woman'} ${bodyNumber(index)} · ${body.style[0]!.toUpperCase()}${body.style.slice(1)}`;
}

/** The clip set a body's skeleton plays. */
export const clipsOf = (body: PlayerBody): 'rocketbox/female' | 'rocketbox/male' => (body.sex === 'male' ? 'rocketbox/male' : 'rocketbox/female');

function safeStorage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/**
 * On sign-in: an account's saved look replaces the browser's; with none saved, the browser's look (if it has one) is
 * saved to the account. Returns which way it went.
 */
export function syncAccountLook(
  accountLook: string | null | undefined,
  saveToAccount: (hex: string) => Promise<unknown>,
  storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage(),
): 'account' | 'browser' | 'none' {
  const saved = lookFromHex(accountLook);
  if (saved) {
    saveLook(saved, storage);
    return 'account';
  }
  let local: string | null = null;
  try { local = storage?.getItem(LOOK_KEY) ?? null; } catch { /* storage off */ }
  const mine = lookFromHex(local);
  if (!mine) return 'none';
  void saveToAccount(lookToHex(mine)).catch(() => { /* tried again next sign-in */ });
  return 'browser';
}
