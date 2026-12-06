/** Authoritative simulation rate. Inputs are sampled and applied at this rate on both sides. */
export const TICK_HZ = 30;
export const TICK_DT = 1 / TICK_HZ;
/** Snapshots go out every N ticks (15 Hz, the old game's proven rate). */
export const SNAPSHOT_EVERY_TICKS = 2;
/** At most this many backlogged inputs per player are applied in one server tick, so a stall catches up instead of dropping input. */
export const MAX_INPUTS_PER_TICK = 4;
/** Upper bound on a player's queued inputs before the oldest are discarded. */
export const MAX_QUEUED_INPUTS = 90;
/** Bumped on any wire-format change. Client and server refuse to talk across versions. */
export const PROTOCOL_VERSION = 126;
