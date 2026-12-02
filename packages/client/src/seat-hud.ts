import { seatCount, seatKeys, seatName, type DoorGun, type VehicleState } from '@game/shared';

/**
 * The seat panel in a multi-seat aircraft (the Black Hawk), as war games show it: each seat with its number key, its
 * name, and who sits there. Number keys move you to a free seat (sim.ts switchSeat); the panel greys the taken ones.
 */

type Craft = Pick<VehicleState, 'id' | 'model' | 'police' | 'driver'>;

/** Someone aboard, as the snapshot has them: in `vehicle`, at the controls (no seat) or in passenger seat `seat`. */
export interface Aboard {
  id: number;
  vehicle?: number | undefined;
  seat?: number | undefined;
}

export interface SeatRow {
  /** The number key that takes this seat. */
  key: number;
  name: string;
  /** Who's in it: 0 nobody, else their player id. */
  who: number;
  you: boolean;
}

/** Who sits where in `v`: seat → player id (seat 0 the pilot). Riders in other vehicles or on foot are skipped. */
export function crewOf(v: Craft, riders: Iterable<Aboard>): Map<number, number> {
  const crew = new Map<number, number>();
  if (v.driver) crew.set(0, v.driver);
  for (const r of riders) if (r.vehicle === v.id && r.seat) crew.set(r.seat, r.id);
  return crew;
}

/** The panel's rows for `v`, or null when it has no seat keys (one seat, or not an aircraft). */
export function seatRows(v: Craft, crew: ReadonlyMap<number, number>, me: number): SeatRow[] | null {
  if (!seatKeys(v)) return null;
  const rows: SeatRow[] = [];
  for (let seat = 0; seat < seatCount(v); seat++) {
    const who = crew.get(seat) ?? 0;
    rows.push({ key: seat + 1, name: seatName(v, seat), who, you: who === me && me !== 0 });
  }
  return rows;
}

/**
 * Whether a number key's select should go to the server as a seat move: only to a seat nobody else holds (the client
 * can't see other passengers in its own simulation, so it would predict a move into a taken seat and snap back).
 */
export function seatFree(crew: ReadonlyMap<number, number>, seat: number, me: number): boolean {
  const who = crew.get(seat) ?? 0;
  return who === 0 || who === me;
}

/** How far past the gun's forward stop the view may turn (rad): a little, so the gun reaches its stop before the view does. */
const GUNNER_VIEW_SLACK = 0.15;
/**
 * How far aft of abeam the view may turn (rad), short of the gun's own aft stop: the camera rides forward of the gunner
 * looking aft, and past this it backs into the doorway's front frame and the cabin wall.
 */
const GUNNER_VIEW_AFT = 0.6;

/**
 * A door gunner's view yaw: out of their door (abeam, `out` on taking the seat), and otherwise held within the gun's
 * arc toward the nose (door-guns.ts `fore`) and a shorter way toward the tail, so the camera stays over the gunner's
 * shoulder looking out of the doorway rather than swinging round into the cabin.
 */
export function gunnerViewYaw(craftYaw: number, gun: Pick<DoorGun, 'side' | 'fore' | 'aft'>, yaw: number, out: boolean): number {
  const abeam = craftYaw - gun.side * (Math.PI / 2);
  if (out) return abeam;
  // Toward the nose is the side's sign (a positive turn out of the right door, negative out of the left).
  const off = Math.atan2(Math.sin(yaw - abeam), Math.cos(yaw - abeam)) * gun.side;
  const held = Math.min(gun.fore + GUNNER_VIEW_SLACK, Math.max(-Math.min(gun.aft, GUNNER_VIEW_AFT), off));
  return held === off ? yaw : abeam + held * gun.side;
}

const CSS = `
.seat-hud{position:fixed;right:calc(env(safe-area-inset-right) + 20px);top:calc(env(safe-area-inset-top) + 178px);z-index:5;pointer-events:none;font:600 12px system-ui,sans-serif;color:#fff;text-shadow:0 1px 2px rgba(0,0,0,.7);display:none;min-width:168px}
.seat-hud.on{display:block}
.seat-hud h4{margin:0 0 4px;font-size:10px;letter-spacing:.12em;opacity:.7;font-weight:600}
.seat-hud div{display:flex;align-items:center;gap:7px;padding:2px 6px;margin-bottom:2px;border-radius:3px;background:rgba(0,0,0,.35)}
.seat-hud b{display:inline-block;width:16px;text-align:center;border-radius:2px;background:rgba(255,255,255,.2);font-size:11px}
.seat-hud span{flex:1}.seat-hud em{font-style:normal;opacity:.75;font-size:11px}
.seat-hud div.taken{opacity:.55}
.seat-hud div.you{background:rgba(255,255,255,.85);color:#111;text-shadow:none}.seat-hud div.you b{background:#111;color:#fff}.seat-hud div.you em{opacity:1}
@media (pointer:coarse){.seat-hud{display:none!important}}
`;

export class SeatHud {
  private readonly root = document.createElement('div');
  private readonly style = document.createElement('style');
  private shown = '';

  constructor(parent: HTMLElement = document.body) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'seat-hud';
    parent.appendChild(this.root);
  }

  /** Draws the rows (null hides the panel). Rebuilds only when something changed. */
  update(rows: readonly SeatRow[] | null): void {
    const key = rows ? rows.map((r) => `${r.who}${r.you ? '*' : ''}`).join(',') + rows.length : '';
    if (key === this.shown) return;
    this.shown = key;
    this.root.classList.toggle('on', !!rows);
    this.root.replaceChildren();
    if (!rows) return;
    const title = document.createElement('h4');
    title.textContent = 'SEATS';
    this.root.appendChild(title);
    for (const r of rows) {
      const row = document.createElement('div');
      row.className = r.you ? 'you' : r.who ? 'taken' : '';
      const k = document.createElement('b');
      k.textContent = String(r.key);
      const name = document.createElement('span');
      name.textContent = r.name;
      const who = document.createElement('em');
      who.textContent = r.you ? 'You' : r.who ? `Player ${r.who}` : '';
      row.append(k, name, who);
      this.root.appendChild(row);
    }
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
