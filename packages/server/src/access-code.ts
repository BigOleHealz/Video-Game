import { createHash, timingSafeEqual } from 'node:crypto';

/** What checking a code says. `limited` means this address has guessed wrong too often for now. */
export type AccessResult = 'ok' | 'wrong' | 'limited';

export interface AccessGate {
  /** False when no code is set: the game is open to everyone. */
  readonly required: boolean;
  /** Checks a code a client sent. A wrong non-empty guess counts against `ip`. */
  check(candidate: string, ip: string): AccessResult;
}

/** Wrong guesses one address gets per window before it is refused outright. */
const MAX_WRONG = 10;
const WINDOW_MS = 60_000;
const MAX_TRACKED = 2000;

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * The invite gate (GAME_ACCESS_CODE): a shared code players enter once, checked by the server on the home screen's
 * Play and again on every socket, so the client's own UI can't be skipped. Unset or blank leaves the game open.
 * The counters belong to the gate (one per server), not the process.
 */
export function createAccessGate(code: string | undefined, now: () => number = Date.now): AccessGate {
  const secret = code?.trim() ? digest(code.trim()) : null;
  const wrong = new Map<string, { count: number; until: number }>();
  return {
    required: secret !== null,
    check(candidate, ip) {
      if (!secret) return 'ok';
      const t = now();
      const entry = wrong.get(ip);
      if (entry && entry.until <= t) wrong.delete(ip);
      const live = wrong.get(ip);
      if (live && live.count >= MAX_WRONG) return 'limited';
      // Compared as fixed-length digests, so neither the length nor the content leaks through timing.
      if (candidate && timingSafeEqual(digest(candidate.trim()), secret)) return 'ok';
      if (candidate) {
        if (live) live.count++;
        else {
          if (wrong.size >= MAX_TRACKED) wrong.delete(wrong.keys().next().value!);
          wrong.set(ip, { count: 1, until: t + WINDOW_MS });
        }
      }
      return 'wrong';
    },
  };
}
