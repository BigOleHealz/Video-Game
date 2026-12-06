import { createHash, timingSafeEqual } from 'node:crypto';
import { DEFAULT_LOOK, MessageType, normalizeLook, sameLook, TICK_HZ, type Look, type LooksMessage } from '@game/shared';

/** Owner-code tries a player gets per stay in a room. */
export const MAX_UNLOCK_TRIES = 3;

/** At most one look change a second per player: the editor sends one on save, so more is a client misbehaving. */
export const LOOK_CHANGE_TICKS = TICK_HZ;

interface Entry {
  look: Look;
  /** The tick of the last change this player made, for the rate limit. */
  changedAt: number;
  /** Needs the whole room's looks (just joined or reconnected). */
  fresh: boolean;
}

/**
 * Every player's look (docs/PLAN.md, character customization). Event messages only: the whole room goes to a newcomer,
 * one entry to everyone when someone changes. Owned by the Room; nothing here outlives it.
 */
export class Looks {
  private readonly entries = new Map<number, Entry>();
  private readonly changed: number[] = [];
  /** Someone is waiting for the whole room's looks. */
  private anyFresh = false;
  /** Players who sent the right owner code: they may wear the hidden bodies. */
  private readonly unlocked = new Set<number>();
  /** Owner-code tries per player (MAX_UNLOCK_TRIES). */
  private readonly tries = new Map<number, number>();

  /**
   * The owner's unlock: true if `code` is the configured owner code (compared on digests, in constant time). With no
   * owner code configured, nobody can unlock. Only the owner's own look changes, and only from the next look they send.
   */
  unlock(id: number, code: string, expected: string | undefined): boolean {
    if (!expected || !this.entries.has(id)) return false;
    // A few tries per player in the room (the client sends one, right after joining), so the code can't be guessed
    // over a socket at thousands a second.
    const tries = (this.tries.get(id) ?? 0) + 1;
    this.tries.set(id, tries);
    if (tries > MAX_UNLOCK_TRIES) return false;
    const digest = (s: string): Buffer => createHash('sha256').update(s, 'utf8').digest();
    if (!timingSafeEqual(digest(code), digest(expected))) return false;
    this.unlocked.add(id);
    return true;
  }

  join(id: number, look: Look = DEFAULT_LOOK): void {
    this.entries.set(id, { look: normalizeLook(look), changedAt: -Infinity, fresh: true });
    this.anyFresh = true;
    this.changed.push(id);
  }

  remove(id: number): void {
    this.entries.delete(id);
    this.unlocked.delete(id);
    this.tries.delete(id);
  }

  /** A reconnecting client starts its world over: send it everyone's looks again. */
  resend(id: number): void {
    const e = this.entries.get(id);
    if (!e) return;
    e.fresh = true;
    this.anyFresh = true;
  }

  get(id: number): Look {
    return this.entries.get(id)?.look ?? DEFAULT_LOOK;
  }

  /** A player asks for a look: normalized, rate-limited; true if it took. */
  set(id: number, look: Look, tick: number): boolean {
    const e = this.entries.get(id);
    if (!e) return false;
    const next = normalizeLook(look, this.unlocked.has(id));
    if (sameLook(next, e.look)) return false;
    if (tick - e.changedAt < LOOK_CHANGE_TICKS) return false;
    e.look = next;
    e.changedAt = tick;
    if (!this.changed.includes(id)) this.changed.push(id);
    return true;
  }

  /** A signed-in player's saved look, on joining (not rate-limited). */
  restore(id: number, look: Look): void {
    const e = this.entries.get(id);
    if (!e) return;
    e.look = normalizeLook(look, this.unlocked.has(id));
    if (!this.changed.includes(id)) this.changed.push(id);
  }

  flush(players: Iterable<number>, send: (id: number, message: LooksMessage) => void): void {
    if (!this.changed.length && !this.anyFresh) return;
    this.anyFresh = false;
    const all = (): LooksMessage => ({ type: MessageType.Looks, looks: [...this.entries].map(([id, e]) => ({ id, look: e.look })) });
    const update: LooksMessage | null = this.changed.length ? { type: MessageType.Looks, looks: this.changed.filter((id) => this.entries.has(id)).map((id) => ({ id, look: this.entries.get(id)!.look })) } : null;
    let everyone: LooksMessage | null = null;
    for (const id of players) {
      const e = this.entries.get(id);
      if (!e) continue;
      if (e.fresh) {
        e.fresh = false;
        send(id, (everyone ??= all()));
      } else if (update?.looks.length) send(id, update);
    }
    this.changed.length = 0;
  }
}
