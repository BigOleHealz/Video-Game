import { DEFAULT_LOOK, lookFromHex, lookToHex, normalizeLook, PLAYER_BODIES, type Look, type PlayerBody } from '@game/shared';

/** Where a guest's look lives in the browser (an account's is saved on the server too). */
export const LOOK_KEY = 'look';

/** Where the owner's code lives in this browser, once entered with `?owner=` (see loadOwnerCode). */
export const OWNER_CODE_KEY = 'owner-code';

/** Longest code the server takes; a longer one from the address bar is ignored. */
const MAX_OWNER_CODE = 64;

/**
 * The owner code this browser sends on each join. Open the game once with `?owner=<code>`: the code is stored on this
 * device and dropped from the address bar. Without one, hidden bodies are simply unavailable.
 */
export function loadOwnerCode(search = '', storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): string | null {
  const flag = new URLSearchParams(search).get('owner');
  if (flag && flag.length <= MAX_OWNER_CODE) {
    try {
      storage?.setItem(OWNER_CODE_KEY, flag);
    } catch {
      /* storage off: the code lasts this page */
      return flag;
    }
  }
  try {
    return storage?.getItem(OWNER_CODE_KEY) || null;
  } catch {
    return null;
  }
}

/** Drops `?owner=` from the address bar, so the code is not left in a bookmark or the history. */
export function stripOwnerCodeFlag(href: string): string | null {
  const url = new URL(href);
  if (!url.searchParams.has('owner')) return null;
  url.searchParams.delete('owner');
  return url.toString();
}

/**
 * The look this browser plays as: `?look=` (a body index, or 16 hex characters) for tests and screenshots, else the one
 * saved by the editor, else the default body.
 */
/**
 * A new guest's look: a random street-clothed body from the picker (never a hidden or sporty one), so a room of guests isn't a row of identical
 * twins (#956). Kept in the browser like a chosen look, so it stays the same until the player changes it.
 */
export function guestLook(random: () => number = Math.random): Look {
  // Street clothes only: the sporty bodies include beachwear (a shirtless man in swim trunks on a city street read odd).
  const open = PLAYER_BODIES.map((b, i) => (b.hidden || b.style === 'sporty' ? -1 : i)).filter((i) => i >= 0);
  return { ...DEFAULT_LOOK, body: open[Math.min(open.length - 1, Math.floor(random() * open.length))] ?? 0 };
}

export function loadLook(search = '', storage: Pick<Storage, 'getItem'> | (Pick<Storage, 'getItem'> & Partial<Pick<Storage, 'setItem'>>) | null = safeStorage(), random: () => number = Math.random): Look {
  // A browser with the owner code may wear the hidden bodies; the server checks the code itself.
  const allowHidden = ownerUnlockedHere(storage);
  const flag = new URLSearchParams(search).get('look');
  if (flag !== null) {
    const fromHex = lookFromHex(flag, allowHidden);
    if (fromHex) return fromHex;
    if (/^\d{1,3}$/.test(flag)) return normalizeLook({ body: Number(flag) }, allowHidden);
  }
  try {
    const saved = lookFromHex(storage?.getItem(LOOK_KEY), allowHidden);
    if (saved) return saved;
    const fresh = guestLook(random);
    if (storage && 'setItem' in storage && storage.setItem) storage.setItem(LOOK_KEY, lookToHex(fresh));
    return fresh;
  } catch {
    return { ...DEFAULT_LOOK };
  }
}

export function saveLook(look: Look, storage: Pick<Storage, 'getItem' | 'setItem'> | null = safeStorage()): void {
  try {
    storage?.setItem(LOOK_KEY, lookToHex(normalizeLook(look, ownerUnlockedHere(storage))));
  } catch {
    /* storage off: the look lasts this session */
  }
}

/** True when this browser holds an owner code (the editor offers the hidden bodies then). */
export function ownerUnlockedHere(storage: Pick<Storage, 'getItem'> | null = safeStorage()): boolean {
  try {
    return !!storage?.getItem(OWNER_CODE_KEY);
  } catch {
    return false;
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
