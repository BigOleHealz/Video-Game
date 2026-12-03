import { serverOrigin } from './server-origin';

/** Where this browser keeps the invite code once the server has accepted it (a convenience: without storage it asks each visit). */
const KEY = 'access-code';

export function storedAccessCode(): string {
  try { return localStorage.getItem(KEY) ?? ''; } catch { return ''; }
}

export function saveAccessCode(code: string): void {
  try { localStorage.setItem(KEY, code); } catch { /* storage off */ }
}

export function clearAccessCode(): void {
  try { localStorage.removeItem(KEY); } catch { /* storage off */ }
}

/** Whether the server wants a code. An unreachable server says no: Play's own connection then reports what is wrong. */
export async function accessRequired(): Promise<boolean> {
  try {
    const res = await fetch(`${serverOrigin()}/api/access`, { cache: 'no-store' });
    if (!res.ok) return false;
    return (await res.json() as { required?: unknown }).required === true;
  } catch {
    return false;
  }
}

export type CodeCheck = 'ok' | 'wrong' | 'limited' | 'error';

/** Asks the server whether `code` is the one. The code goes as the body, never in a URL. */
export async function verifyAccessCode(code: string): Promise<CodeCheck> {
  try {
    const res = await fetch(`${serverOrigin()}/api/access`, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: code });
    return res.status === 200 ? 'ok' : res.status === 429 ? 'limited' : res.status === 403 ? 'wrong' : 'error';
  } catch {
    return 'error';
  }
}

/** What to tell the player about a check that didn't pass. */
export function codeProblem(check: CodeCheck): string {
  switch (check) {
    case 'wrong': return 'That code isn’t right.';
    case 'limited': return 'Too many tries. Wait a minute and try again.';
    case 'error': return 'Can’t reach the game server. Try again in a moment.';
    case 'ok': return '';
  }
}
