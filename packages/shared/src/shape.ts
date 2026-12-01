/**
 * Stable object shapes for the simulation's hot objects (players and vehicles).
 *
 * V8 compiles a hot function against the hidden classes ("maps") of the objects it sees. A player or vehicle whose
 * optional fields come and go with `delete` changes map every time, and deleting a field that isn't the newest one
 * drops the object into slow dictionary mode for good. Every function that reads players or cars then keeps
 * deoptimizing, runs in unoptimized code that boxes each number it computes, and the garbage it leaves triggers GC
 * pauses mid-tick: on the server that was most of the tick's tail (p99 about three times the mean).
 *
 * So these objects are made with every field present, in one order (`shaped`), and an optional field is cleared by
 * setting it to undefined (`unset`), never deleted. Reading code is unchanged: a field that is undefined reads the
 * same as one that is missing. Don't use `in` or `Object.keys` on them to ask whether a field is set.
 */

/**
 * Every key of T: the template a shaped object starts from, keys in one fixed order. Optional fields hold undefined;
 * required ones hold a value of their type (0 for a number), so V8 keeps numbers unboxed in place there rather than
 * allocating a fresh box for every write.
 */
export type Fields<T> = { [K in keyof T]-?: undefined extends T[K] ? undefined : T[K] };

/** The optional keys of T (the ones `unset` may clear). */
export type OptionalKeys<T> = { [K in keyof T]-?: object extends Pick<T, K> ? K : never }[keyof T];

/** A copy of `o` that starts from `fields`, so every object made this way has the same keys in the same order. */
export function shaped<T extends object>(fields: Fields<T>, o: T): T {
  return Object.assign({ ...fields }, o) as T;
}

/** Clears an optional field without changing the object's shape (in place of `delete o[key]`). */
export function unset<T extends object>(o: T, key: OptionalKeys<T>): void {
  (o as Record<PropertyKey, unknown>)[key as PropertyKey] = undefined;
}
