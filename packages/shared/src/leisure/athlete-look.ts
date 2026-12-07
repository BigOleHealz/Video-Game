/**
 * The looks of the beach and court athletes: the four sports scans (civilian-19..22) in shorts and tops, which ride in
 * the club cast (LUCERO_BODIES 11..14, world/club-lucero-people.ts) so the wire needs nothing new. A leaf file with
 * plain numbers, because codec.ts and the leisure files import each other (a test pins LUCERO_BASE to LUCERO_LOOK).
 */
export const LUCERO_BASE = 112;
/** Club bodies from this index up are the outdoor athletes: no venue light. */
export const LUCERO_ATHLETE_BODY = 11;
/** The look of one of the four sports bodies, `i` 0..3: a man, a woman, a woman, a man. */
export const athleteLook = (i: number): number => LUCERO_BASE + LUCERO_ATHLETE_BODY + (i % 4);
