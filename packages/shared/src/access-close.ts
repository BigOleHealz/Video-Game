/**
 * The WebSocket close code for a missing or wrong access code (GAME_ACCESS_CODE): ask the player for it. Next to the
 * `CloseCode`s (4000 to 4008) but kept out of the wire format's folder, so it needs no protocol version bump (a close code is
 * not part of any message).
 */
export const ACCESS_CODE_CLOSE = 4009;
