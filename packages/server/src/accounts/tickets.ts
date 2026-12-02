import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isRole, MAX_PLAYER_NAME, MAX_TICKET, type Role } from '@game/shared';

/**
 * Join tickets (docs/ONLINE.md): the directory signs who a player is, the game server checks the signature without a
 * database call. Every game service shares the secret. A ticket lives 5 minutes and works once; it travels in the Join
 * message, never in a URL.
 */
export interface Ticket {
  /** The account id (our UUID). */
  account: string;
  name: string;
  role: Role;
  /** Expiry, ms since the epoch. */
  exp: number;
  nonce: string;
}

/** Long enough for a client to fetch one as the player picks a room and use it once the world has loaded. */
export const TICKET_TTL_MS = 5 * 60_000;

const b64 = (data: Buffer | string): string => Buffer.from(data).toString('base64url');

export function signTicket(secret: string, who: { account: string; name: string; role: Role }, now: number): string {
  const body: Ticket = { account: who.account, name: who.name, role: who.role, exp: now + TICKET_TTL_MS, nonce: randomBytes(9).toString('base64url') };
  const payload = b64(JSON.stringify(body));
  const ticket = `${payload}.${b64(createHmac('sha256', secret).update(payload).digest())}`;
  if (ticket.length > MAX_TICKET) throw new Error('ticket too long');
  return ticket;
}

/**
 * Checks tickets for one game server: signature, expiry and single use. Remembers each used nonce until its ticket
 * would have expired anyway, so the memory it holds is bounded by joins per minute.
 */
export class TicketChecker {
  private readonly used = new Map<string, number>();

  constructor(private readonly secret: string) {}

  check(ticket: string, now: number): Ticket | null {
    const dot = ticket.indexOf('.');
    if (dot <= 0 || ticket.length > MAX_TICKET) return null;
    const payload = ticket.slice(0, dot);
    const given = Buffer.from(ticket.slice(dot + 1), 'base64url');
    const want = createHmac('sha256', this.secret).update(payload).digest();
    if (given.length !== want.length || !timingSafeEqual(given, want)) return null;
    let body: Partial<Ticket>;
    try {
      body = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Partial<Ticket>;
    } catch {
      return null;
    }
    if (typeof body.account !== 'string' || typeof body.name !== 'string' || body.name.length > MAX_PLAYER_NAME || !isRole(body.role) || typeof body.exp !== 'number' || typeof body.nonce !== 'string') return null;
    if (now >= body.exp || body.exp > now + TICKET_TTL_MS * 2) return null;
    for (const [nonce, exp] of this.used) if (exp <= now) this.used.delete(nonce);
    if (this.used.has(body.nonce)) return null;
    this.used.set(body.nonce, body.exp);
    return body as Ticket;
  }
}
