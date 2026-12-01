import { TICK_DT } from '../constants';

/**
 * A room's time of day. Every player in a room sees the same hour: it follows the server tick, from the hour the room
 * started at, so nothing about it rides in the snapshot. The room's Hello carries the clock once.
 */
export interface DayClock {
  /** Real seconds for one in-game day (24 hours). 0 stops the clock at `start`. */
  length: number;
  /** The in-game hour (0..24) at tick 0. */
  start: number;
}

/** One in-game day is 48 real minutes: two minutes an hour, so a dusk lasts a few minutes and a night about sixteen. */
export const DAY_LENGTH_S = 48 * 60;
/** Longest day the Hello can carry (u16 seconds): about 18 hours. */
export const MAX_DAY_LENGTH_S = 0xffff;
/** The hour a room starts at when none is given and there is no wall clock to follow (tests). */
export const DEFAULT_START_HOUR = 16.5;

/**
 * The hour the world is held at while the day-night cycle is switched off (the default; DAYNIGHT=1 on the server turns
 * the cycle back on). Bright afternoon, sun well up: the look the daytime colour grade was tuned for.
 */
export const FROZEN_DAY_HOUR = 14;

const wrap24 = (h: number): number => ((h % 24) + 24) % 24;

/** The in-game hour (0..24) at a server tick. */
export function hourAt(clock: DayClock, tick: number): number {
  if (clock.length <= 0) return wrap24(clock.start);
  return wrap24(clock.start + (tick * TICK_DT * 24) / clock.length);
}

/**
 * The hour that a clock of `length` seconds shows at a wall-clock time (ms since the epoch), so rooms the server makes
 * at different times, and the rooms on a fresh instance after a deploy, all keep to one sky. Server only, at room
 * creation: never inside the tick.
 */
export function hourOfEpoch(epochMs: number, length: number): number {
  if (length <= 0) return DEFAULT_START_HOUR;
  return wrap24(((epochMs / 1000) % length) / length * 24);
}

/** Clamps a clock to what the Hello can carry: whole seconds up to MAX_DAY_LENGTH_S, the hour to 0..24 in hundredths. */
export function wireDayClock(clock: DayClock): DayClock {
  const length = Math.max(0, Math.min(MAX_DAY_LENGTH_S, Math.round(clock.length) || 0));
  const start = Math.round(wrap24(clock.start) * 100) / 100;
  return { length, start: start >= 24 ? 0 : start };
}
