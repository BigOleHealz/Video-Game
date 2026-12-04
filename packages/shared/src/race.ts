import { TICK_HZ } from './constants';
import { isAircraft } from './aircraft';
import { isBoat } from './boat';
import type { RaceClass } from './world/races';

/**
 * Checkpoint race rules (the server's `Races` runs them): the phases, the payouts and who may race what. Pure.
 */

export const RacePhase = { Idle: 0, Lobby: 1, Countdown: 2, Running: 3, Done: 4 } as const;
export type RacePhaseCode = (typeof RacePhase)[keyof typeof RacePhase];
export const RACE_PHASE_COUNT = 5;

/** What a player asks of a race they are in. */
export const RaceActionCode = { Quit: 1, Reset: 2 } as const;

export const RACE_MAX_RACERS = 8;
/** The lobby waits this long after the first racer joins, and each later joiner keeps at least RACE_LOBBY_MIN_TICKS on it. */
export const RACE_LOBBY_TICKS = 30 * TICK_HZ;
export const RACE_LOBBY_MIN_TICKS = 10 * TICK_HZ;
export const RACE_COUNTDOWN_TICKS = 3 * TICK_HZ;
/** A race ends this long after the first finisher, whoever is still out is DNF. */
export const RACE_GRACE_TICKS = 30 * TICK_HZ;
/** A race nobody finishes ends after this long. */
export const RACE_LIMIT_TICKS = 5 * 60 * TICK_HZ;
/** Out of an eligible vehicle for this long and a racer is out. */
export const RACE_OUT_TICKS = 10 * TICK_HZ;
/** Reset puts the car back at the last gate and costs this much time; it can't be used again for RACE_RESET_COOLDOWN_TICKS. */
export const RACE_RESET_PENALTY_TICKS = 5 * TICK_HZ;
export const RACE_RESET_COOLDOWN_TICKS = 10 * TICK_HZ;

/** Purse by finishing place (dollars), and what anyone else who finishes gets. */
export const RACE_PURSE: readonly number[] = [1000, 500, 250];
export const RACE_FINISH_PAY = 50;
/** A time trial that beats the route's target pays this, once per route per RACE_TRIAL_COOLDOWN_TICKS. */
export const RACE_TRIAL_PAY = 200;
export const RACE_TRIAL_COOLDOWN_TICKS = 5 * 60 * TICK_HZ;

/** The class of vehicle a vehicle is, for entry. */
export function raceClassOf(v: Pick<{ model?: number }, 'model'>): RaceClass {
  return isAircraft(v) ? 'air' : isBoat(v) ? 'boat' : 'car';
}

/** What a finisher is paid. `racers` is how many started: alone it is a time trial. */
export function racePay(place: number, racers: number, seconds: number, targetSeconds: number): number {
  if (racers <= 1) return seconds <= targetSeconds ? RACE_TRIAL_PAY : 0;
  return RACE_PURSE[place - 1] ?? RACE_FINISH_PAY;
}

/** Ticks as m:ss.t, the way a lap time reads. */
export function formatRaceTime(ticks: number): string {
  const tenths = Math.floor((ticks / TICK_HZ) * 10);
  const m = Math.floor(tenths / 600);
  const s = Math.floor((tenths % 600) / 10);
  return `${m}:${String(s).padStart(2, '0')}.${tenths % 10}`;
}
