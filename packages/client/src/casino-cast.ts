import { BLACKJACK_DEALER, BLACKJACK_TABLE, ROULETTE_TABLE, type PlayerBody } from '@game/shared';

/** The blackjack dealer is drawn with the player model under this id (player ids start at 1). */
export const DEALER_ID = -1;
/**
 * The people who are always on the gaming floor, drawn like players under negative ids while the room is loaded: the
 * staff in their own uniforms (never a player body, so nobody walks in and meets their twin dealing, #937) and a few guests
 * where a player never needs to stand (round the far side of the roulette table, in the pit, by the lobby lounge). Purely
 * cosmetic and client-only: they idle in place and nothing collides with them.
 */
export const CASINO_CAST: readonly { id: number; body: PlayerBody; x: number; z: number; yaw: number }[] = [
  // The blackjack dealer (Rocketbox business-female-01, blouse and dark suit), behind the table.
  { id: DEALER_ID, body: { model: 'characters/civilian-8', sex: 'female', style: 'business' }, x: BLACKJACK_DEALER.x, z: BLACKJACK_DEALER.z, yaw: BLACKJACK_DEALER.yaw },
  // The roulette croupier (Rocketbox business-male-02, from the street cast, not a player body), behind the wheel at the table's west end, facing the players' side.
  { id: -2, body: { model: 'characters/civilian-39', sex: 'male', style: 'business' }, x: ROULETTE_TABLE.x - ROULETTE_TABLE.hx + 0.7, z: ROULETTE_TABLE.z - ROULETTE_TABLE.hz - 0.5, yaw: Math.PI },
  // The pit boss, in the pit between the two tables, watching both.
  { id: -3, body: { model: 'characters/civilian-9', sex: 'male', style: 'business' }, x: (BLACKJACK_TABLE.x + ROULETTE_TABLE.x) / 2 + 0.4, z: BLACKJACK_DEALER.z - 0.6, yaw: Math.PI * 0.92 },
  // Two guests round the roulette table's far end, out of the players' rail.
  { id: -4, body: { model: 'characters/civilian-14', sex: 'female', style: 'business' }, x: ROULETTE_TABLE.x + ROULETTE_TABLE.hx + 0.55, z: ROULETTE_TABLE.z - 0.1, yaw: Math.PI / 2 },
  { id: -5, body: { model: 'characters/civilian-18', sex: 'male', style: 'casual' }, x: ROULETTE_TABLE.x + ROULETTE_TABLE.hx - 0.2, z: ROULETTE_TABLE.z - ROULETTE_TABLE.hz - 0.55, yaw: Math.PI * 0.85 },
  // A couple talking in the lobby, west of the medallion and clear of the walk from the doors to the archway.
  { id: -6, body: { model: 'characters/civilian-15', sex: 'female', style: 'casual' }, x: -66.2, z: 163.4, yaw: -Math.PI / 2 + 0.25 },
  { id: -7, body: { model: 'characters/civilian-13', sex: 'male', style: 'casual' }, x: -65.1, z: 163.6, yaw: Math.PI / 2 + 0.2 },
];
