import { atCampStash, CAMP_STASH, PACKAGE_PRICE, SmugglePhase, TICK_HZ, type SmuggleStateMessage } from '@game/shared';
import { pressHint } from './input-hints';
import { ALERT_RADIUS, alertAt, alertPersonal, type AlertScope } from './alerts';

/** What the HUD says about the smuggling run, and how long each line stays (ms). */
export interface SmuggleNote {
  text: string;
  ms: number;
  /** Who sees it: the drop warning is local to the zone, the rest are about us. */
  alert?: AlertScope;
}

const money = (n: number): string => `$${n.toLocaleString('en-US')}`;

/**
 * The lines for a change in the run's state, from one Smuggle message to the next, as player `me` sees it: a drop's
 * warning (with the nearest place to the zone), the packages we took, and a sale. Pure, so it's tested without a page.
 * `buyerName` is where the buyer waits for this drop, `nearZone` the place named for the zone.
 */
export function smuggleNotes(prev: SmuggleStateMessage | null, next: SmuggleStateMessage, me: number, nearZone: string, buyerName: string | null, swamp = false): SmuggleNote[] {
  const out: SmuggleNote[] = [];
  if (next.phase === SmugglePhase.Warning && (!prev || prev.round !== next.round)) {
    // Over Sawgrass Island's swamp no police boat follows: the danger is the gators.
    const text = swamp
      ? 'DROP INCOMING · A plane is coming in low over the swamp on Sawgrass Island. Grab the packages, and watch for gators.'
      : `DROP INCOMING · A plane is coming in low ${nearZone}. Grab the packages before the police boats do.`;
    out.push({ text, ms: 5200, alert: alertAt(next.zone.x, next.zone.z, ALERT_RADIUS.drop) });
  }
  const had = prev?.carriers.find((c) => c.id === me)?.count ?? 0;
  const has = next.carriers.find((c) => c.id === me)?.count ?? 0;
  if (has > had) {
    const where = buyerName ? `Sell to the buyer at ${buyerName}, marked on your map` : 'Sell to the buyer, marked on your map';
    out.push({ text: `PACKAGE TAKEN · ${has} held · ${where}. The police are after anyone carrying.`, ms: 4200, alert: alertPersonal });
  }
  return out;
}

/** The sale's line, once the server took our packages at the buyer (`count` packages). */
export const soldNote = (count: number): SmuggleNote => ({ text: `SOLD ${count} PACKAGE${count === 1 ? '' : 'S'} · ${money(count * PACKAGE_PRICE)}`, ms: 3200 });

/** What the buyer says to a carrier who comes to him with the police on their tail. */
export const REFUSED_NOTE: SmuggleNote = { text: 'The buyer won’t deal while the police are on you. Lose them first.', ms: 2400 };

/** Pressing the police switch while carrying (it does nothing until the load is sold or lost). */
export const POLICE_HELD_NOTE: SmuggleNote = { text: 'Police stay on while you carry packages', ms: 2200 };

/**
 * Whether our packages were sold, not lost: they went from `had` to none while we were at the buyer and alive. (A
 * death drops them; leaving loses them; the server sends no reason, so the client tells them apart by where we were.)
 */
export const sold = (had: number, has: number, atBuyer: boolean, alive: boolean): boolean => had > 0 && has === 0 && atBuyer && alive;

/**
 * The smuggler's camp's footlocker prompt for someone on foot at (x, y, z), with the run's state at `tick`: take the
 * stash while it's full, or how long until it fills again. Null away from it (or in a vehicle, or with no state).
 */
export function stashPrompt(at: { x: number; y: number; z: number; vehicle?: number } | null, state: SmuggleStateMessage | null, tick: number, touch: boolean): string | null {
  if (!at || at.vehicle || !state || !atCampStash(at.x, at.y, at.z)) return null;
  if (!state.stash || tick >= state.stash) return `${pressHint('use', touch)} to take the stash: ${money(CAMP_STASH.cash)}`;
  const minutes = Math.max(1, Math.ceil((state.stash - tick) / TICK_HZ / 60));
  return `The footlocker's empty. Someone's back with more in about ${minutes} min.`;
}
