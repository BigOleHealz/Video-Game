/**
 * When car doors open and shut: someone getting in or out of a car, and a carjack's door swinging open and slammed after
 * the thief is in. Pure bookkeeping from what the client already has (who rides what, and each carjack's drawn door), so
 * it is tested without audio (car-doors.test.ts); GameAudio plays the clips.
 */

export interface DoorEvent {
  car: number;
  kind: 'open' | 'close';
  /** Seconds from now: getting in is the door opening, then shut behind you. */
  after: number;
}

/** Door drawn open past this (0..1) counts as open; back under SHUT, shut. */
const OPEN = 0.1;
const SHUT = 0.03;
/** A carjack's own door sounds cover the thief's way in and the driver's way out for this long after the door is still. */
const JACK_QUIET = 2;
/** Getting in: the door opens as you reach it and shuts once you're seated. Getting out: open, and shut behind you. */
const ENTER_SHUT = 0.75;
const EXIT_SHUT = 0.85;

export class CarDoorWatch {
  private riding = new Map<number, number>();
  private open = new Set<number>();
  /** When each car's carjack door last moved (seconds, the caller's clock). */
  private jacked = new Map<number, number>();

  /**
   * `riders`: everyone this frame, by player id, with the vehicle they're in (0 on foot). `jackDoors`: each car being
   * carjacked and how far its door is drawn open. `hasDoors`: whether a vehicle is a car with a door to slam (not a
   * boat, aircraft or tank). `now` is a clock in seconds.
   */
  update(riders: Iterable<{ id: number; vehicle: number }>, jackDoors: ReadonlyMap<number, number>, hasDoors: (vehicle: number) => boolean, now: number): DoorEvent[] {
    const out: DoorEvent[] = [];
    for (const [car, door] of jackDoors) {
      if (door > 0) this.jacked.set(car, now);
      if (!this.open.has(car) && door > OPEN && hasDoors(car)) {
        this.open.add(car);
        out.push({ car, kind: 'open', after: 0 });
      } else if (this.open.has(car) && door < SHUT) {
        this.open.delete(car);
        out.push({ car, kind: 'close', after: 0 });
      }
    }
    for (const car of this.open) {
      if (jackDoors.has(car)) continue;
      // The carjack's door was let go (or the car went out of sight): it swung shut.
      this.open.delete(car);
      out.push({ car, kind: 'close', after: 0 });
    }
    for (const [car, at] of this.jacked) if (now - at > JACK_QUIET) this.jacked.delete(car);
    const seen = new Set<number>();
    for (const r of riders) {
      seen.add(r.id);
      const was = this.riding.get(r.id);
      this.riding.set(r.id, r.vehicle);
      // First sight of someone already in a car (a join, coming into range) is not a door.
      if (was === undefined || was === r.vehicle) continue;
      if (was !== 0 && hasDoors(was) && !this.jacked.has(was)) out.push({ car: was, kind: 'open', after: 0 }, { car: was, kind: 'close', after: EXIT_SHUT });
      if (r.vehicle !== 0 && hasDoors(r.vehicle) && !this.jacked.has(r.vehicle)) out.push({ car: r.vehicle, kind: 'open', after: 0 }, { car: r.vehicle, kind: 'close', after: ENTER_SHUT });
    }
    for (const id of this.riding.keys()) if (!seen.has(id)) this.riding.delete(id);
    return out;
  }

  clear(): void {
    this.riding.clear();
    this.open.clear();
    this.jacked.clear();
  }
}
