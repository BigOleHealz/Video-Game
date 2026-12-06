import type { IncomingMessage } from 'node:http';

/**
 * The caller's address, for per-address limits (sockets, access-code guesses).
 *
 * `trustedHops` says how many proxies in front of us append to X-Forwarded-For, like Express's `trust proxy` count:
 * with 1 the client is the rightmost entry (what the one proxy saw), with 2 the one before it. Entries to the left of
 * that are whatever the client sent and can't be trusted. Undefined keeps the old reading (the leftmost entry), which
 * is right only if the proxy replaces a client's header rather than appending to it.
 */
export function clientAddress(req: IncomingMessage, trustedHops?: number): string {
  const socket = req.socket.remoteAddress ?? '';
  const header = req.headers['x-forwarded-for'];
  const chain = (Array.isArray(header) ? header.join(',') : header ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (chain.length === 0) return socket;
  if (trustedHops === undefined) return chain[0]!;
  if (trustedHops <= 0) return socket;
  // Fewer entries than proxies: something reached us without going through them all; the nearest entry is the best guess.
  return chain[Math.max(0, chain.length - trustedHops)]!;
}

/** Counts live sockets per address, so one client can't take every seat in every room. */
export class AddressCounter {
  private readonly counts = new Map<string, number>();

  constructor(readonly max: number) {}

  /** Takes a slot for `address`, or returns false when it already has `max`. */
  take(address: string): boolean {
    const n = this.counts.get(address) ?? 0;
    if (n >= this.max) return false;
    this.counts.set(address, n + 1);
    return true;
  }

  release(address: string): void {
    const n = (this.counts.get(address) ?? 0) - 1;
    if (n > 0) this.counts.set(address, n);
    else this.counts.delete(address);
  }

  count(address: string): number {
    return this.counts.get(address) ?? 0;
  }
}

/**
 * A socket's message allowance: `rate` messages a second, banked up to `burst`. An honest client sends one input
 * message per frame step (30 a second, at most 8 at once after a slow frame) plus the odd button press; a client far
 * over that is flooding the server's half a CPU and gets closed.
 */
export class MessageBudget {
  private tokens: number;
  private last: number;

  constructor(private readonly rate: number, private readonly burst: number, now: number) {
    this.tokens = burst;
    this.last = now;
  }

  /** Spends one message; false once the bank is empty. */
  spend(now: number): boolean {
    this.tokens = Math.min(this.burst, this.tokens + ((now - this.last) / 1000) * this.rate);
    this.last = now;
    if (this.tokens < 1) return false;
    this.tokens -= 1;
    return true;
  }
}

/** Messages a second per socket, and the burst banked. About three times what the client sends. */
export const MESSAGE_RATE = 100;
export const MESSAGE_BURST = 300;
/** Sockets (joined or still joining) one address may hold. Generous: a household, or phones behind one carrier NAT. */
export const DEFAULT_SOCKETS_PER_ADDRESS = 8;
/** Bytes queued to a socket that isn't reading before it is cut off (a snapshot is a few KB; the client skips sends past 256 KB). */
export const MAX_BUFFERED_BYTES = 4 * 1024 * 1024;
