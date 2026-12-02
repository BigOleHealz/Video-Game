/**
 * Account rules both sides agree on (docs/ONLINE.md, O2). The server is the judge: the client checks a username's
 * shape only to answer as the player types. The profanity filter and the reserved list live on the server.
 */

/** 3 to 16 letters, digits and underscores. Unique ignoring case. */
export const USERNAME_PATTERN = /^[A-Za-z0-9_]{3,16}$/;
export const USERNAME_MIN = 3;
export const USERNAME_MAX = 16;
/** A username can be changed once in this many days (the first pick is free). */
export const USERNAME_CHANGE_DAYS = 30;

/** Account roles, lowest first. Only the owner changes roles (O5 uses them for free feature requests). */
export const ROLES = ['player', 'tester', 'admin', 'owner'] as const;
export type Role = (typeof ROLES)[number];
export const isRole = (value: unknown): value is Role => typeof value === 'string' && (ROLES as readonly string[]).includes(value);

/** Longest name on the wire: a username, or a guest's generated name ("Guest4821"). */
export const MAX_PLAYER_NAME = 24;

/** Why a username's shape is wrong, in words for the player, or null when it's fine. */
export function usernameShapeProblem(name: string): string | null {
  if (name.length < USERNAME_MIN) return `At least ${USERNAME_MIN} characters`;
  if (name.length > USERNAME_MAX) return `At most ${USERNAME_MAX} characters`;
  if (!USERNAME_PATTERN.test(name)) return 'Letters, numbers and _ only';
  if (/^_|_$/.test(name)) return 'Can’t start or end with _';
  if (/^guest/i.test(name)) return 'Names starting with “Guest” are for guests';
  return null;
}
