import { BOAT_ID_BASE, boatSpec, isSub, RENTAL_BERTHS, RENTAL_DEPOSIT, RENTAL_FEE, RENTAL_RETURN_RADIUS, SUB_BERTHS, SUB_DEPOSIT, SUB_FEE, type Mooring } from '@game/shared';
import { pressHint } from './input-hints';

/** What boarding a hire boat costs, and what comes back on return (the server charges the same, in marina.ts). */
const terms = (berth: Mooring): { price: number; deposit: number; what: string } =>
  isSub(berth) ? { price: SUB_FEE + SUB_DEPOSIT, deposit: SUB_DEPOSIT, what: 'submarine' } : { price: RENTAL_FEE + RENTAL_DEPOSIT, deposit: RENTAL_DEPOSIT, what: 'boat' };
/**
 * On foot the prompt shows within the hull's own boarding reach (boat.ts boardRange, what the server checks), so it
 * never offers a hire E can't take (#957: it used a flat 3 m, twice the jet ski's 1.4 m). At the helm: this close to
 * its berth (the server's RETURN_RADIUS) and this slow.
 */
const BERTH = RENTAL_RETURN_RADIUS;
const STILL = 1;

export interface RentalBoat {
  id: number;
  x: number;
  z: number;
  yaw: number;
  speed: number;
  berth: Mooring;
}

/** The rental boats' ids and berths in a layout's mooring list. */
export function rentalBerths(boats: readonly Mooring[] | undefined): { id: number; berth: Mooring }[] {
  const out: { id: number; berth: Mooring }[] = [];
  (boats ?? []).forEach((pose, i) => {
    if ([...RENTAL_BERTHS, ...SUB_BERTHS].some((b) => b.x === pose.x && b.z === pose.z)) out.push({ id: BOAT_ID_BASE + i, berth: pose });
  });
  return out;
}

const atBerth = (b: RentalBoat): boolean => Math.hypot(b.x - b.berth.x, b.z - b.berth.z) <= BERTH;

/** Distance from (x, z) to boat `b`'s hull box. */
function toHull(b: RentalBoat, x: number, z: number): number {
  const dx = x - b.x;
  const dz = z - b.z;
  const c = Math.cos(b.yaw);
  const s = Math.sin(b.yaw);
  // The hull is the berth's kind (shared boat spec).
  const spec = boatSpec(b.berth);
  const side = Math.abs(dx * c - dz * s) - spec.halfWidth;
  const along = Math.abs(dx * s + dz * c) - spec.halfLength;
  return Math.hypot(Math.max(0, side), Math.max(0, along));
}

/**
 * The rental dock's line for the player at (x, z): the price beside a hire boat at its berth, or, at the
 * helm of one stopped at its berth, how to hand it in. Pure, for tests.
 */
export function dockPrompt(x: number, z: number, driving: number, cash: number, boats: readonly RentalBoat[], touch: boolean): string | null {
  if (driving) {
    const b = boats.find((r) => r.id === driving);
    if (!b || !atBerth(b) || Math.abs(b.speed) > STILL) return null;
    return `${pressHint('leave', touch)} to tie up here and get your $${terms(b.berth).deposit} deposit back`;
  }
  const b = boats.find((r) => atBerth(r) && toHull(r, x, z) < boatSpec(r.berth).boardRange);
  if (!b) return null;
  const t = terms(b.berth);
  if (cash < t.price) return `${t.what === 'boat' ? 'Boat' : 'Submarine'} hire $${t.price} (you have $${cash}). Taking it unpaid is theft.`;
  return `${pressHint('use', touch)} to hire this ${t.what}: $${t.price}, $${t.deposit} back when you bring it here`;
}

const CSS = `.dk-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 172px);transform:translateX(-50%);background:rgba(8,14,16,.7);color:#f2f4f0;border-radius:999px;padding:6px 14px;display:none;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;font:600 14px system-ui,sans-serif;pointer-events:none;z-index:5}
@media (pointer:coarse){.dk-prompt{left:calc(env(safe-area-inset-left) + 12px);transform:none;max-width:calc(100vw - 250px);bottom:calc(env(safe-area-inset-bottom) + 172px)}}`;

/** The rental dock's prompt: plain DOM, one line. */
export class DockUi {
  readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  /** The line on screen, for tests. */
  prompting: string | null = null;

  constructor(private touch: boolean) {
    this.style.textContent = CSS;
    this.root.className = 'dk-prompt';
    document.head.append(this.style);
    document.body.append(this.root);
  }

  update(x: number, z: number, driving: number, cash: number, boats: readonly RentalBoat[]): void {
    const line = dockPrompt(x, z, driving, cash, boats, this.touch);
    if (line === this.prompting) return;
    this.prompting = line;
    this.root.style.display = line ? 'block' : 'none';
    if (line) this.root.textContent = line;
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
