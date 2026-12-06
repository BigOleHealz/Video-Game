import { describe, expect, it } from 'vitest';
import { IDEAL, Quality, serviceSpot, SPIKE_WINDUP, tickAtHeight, VOLLEY_COURT as C, VOLLEY_STATE_TYPE, VolleyPhase, type VolleyShot, type VolleyStateMessage } from '@game/shared';
import { netHeading, ringFor, servePower, servingBall, timingCue, touchCall, DIG_FADE, DIG_HOLD, volleyMotion, volleyNews, volleyAlertsVisible, VOLLEY_ALERT_RADIUS, VOLLEY_WATCH_RADIUS, volleyPrompt, volleyStatus, VOLLEY_CLIP_LENGTH, VOLLEY_CONTACT } from './volley';

const base = (over: Partial<VolleyStateMessage> = {}): VolleyStateMessage => ({
  type: VOLLEY_STATE_TYPE,
  tick: 100,
  phase: VolleyPhase.Serve,
  scores: [0, 0],
  players: [0, 0, 0, 0],
  athletes: [1000, 1001, 1002, 1003],
  server: 0,
  swapped: false,
  until: 160,
  hits: 0,
  touches: 0,
  flight: null,
  windup: null,
  point: null,
  final: null,
  ...over,
});

/** A Surf ball over the net, coming down in Coral's east half. */
const shot = (over: Partial<VolleyShot> = {}): VolleyShot => ({ serial: 1, tick: 100, duration: 51, from: [C.x, 2, C.z - 5], to: [C.x + 2, 0.125, C.z + 5], lift: 2.24, slot: 0, kind: 'shot', quality: Quality.Good, dive: false, ...over });

describe('volleyball overlay', () => {
  it('offers a game on the sand with a free slot, and says how to play once in', () => {
    expect(volleyPrompt(base(), 7, C.x, 0, C.z + 3, true, false)).toBe('Press E to play beach volleyball');
    expect(volleyPrompt(base(), 7, C.x, 0, C.z + 3, true, true)).toBe('Tap PLAY to play beach volleyball');
    expect(volleyPrompt(base(), 7, C.x + 10, 0, C.z, true, false)).toBeNull();
    expect(volleyPrompt(base(), 7, C.x, 0, C.z, false, false)).toBeNull();
    expect(volleyPrompt(base({ players: [1, 2, 3, 4] }), 7, C.x, 0, C.z, true, false)).toBeNull();
    expect(volleyPrompt(base({ players: [0, 7, 0, 0] }), 7, C.x, 0, C.z, true, true)).toContain('OVER');
    expect(volleyPrompt(base({ players: [0, 7, 0, 0] }), 7, C.x, 0, C.z, true, false)).toContain('Space at the net: block');
  });

  it('tells a server where to stand, how to serve and how long they have', () => {
    const s = base({ players: [7, 0, 0, 0], server: 0, until: 100 + 30 * 12 });
    expect(volleyStatus(s, 7, C.x, 0, C.z - 3, 100)).toBe('Step behind your back line to serve · 12s');
    const spot = serviceSpot(0);
    expect(volleyStatus(s, 7, spot.x, 0, spot.z, 100)).toBe('Your serve · Hold click, let go in the gold · 12s');
    expect(volleyStatus(s, 7, spot.x, 0, spot.z, 100, true)).toContain('Hold SERVE');
    expect(volleyStatus({ ...s, server: 1 }, 7, spot.x, 0, spot.z, 100)).toContain('Partner serving');
    expect(volleyStatus({ ...s, server: 2 }, 7, spot.x, 0, spot.z, 100)).toContain('Other team serving');
    expect(volleyStatus({ ...s, server: 2, scores: [20, 4] }, 7, spot.x, 0, spot.z, 100)).toMatch(/^Game point Surf · /);
    // After changing ends, a player still on their old half is told to walk round.
    expect(volleyStatus({ ...s, swapped: true, server: 2 }, 7, spot.x, 0, spot.z, 100)).toBe('Change ends · walk round to the other half');
  });

  it('in a rally, shows the timing ring for your touch and says when to press', () => {
    const f = shot();
    const s = base({ phase: VolleyPhase.Rally, players: [0, 0, 0, 7], flight: f, hits: 4, touches: 1 });
    const ideal = tickAtHeight(f, IDEAL.pass)!;
    const cue = timingCue(s, 7, C.x + 2, 0, C.z + 5, 110)!;
    expect(cue.kind).toBe('pass');
    expect(cue.left).toBe(ideal - 110);
    expect(volleyStatus(s, 7, cue.x, 0, cue.z, 110)).toBe('Bump it to your partner · click as the ring closes');
    expect(volleyStatus(s, 7, cue.x, 0, cue.z, ideal)).toBe('Bump it to your partner · NOW');
    expect(volleyStatus(s, 7, C.x - 3.5, 0, C.z + 1, 110)).toBe('Bump it to your partner · get to the ring');
    expect(volleyStatus(s, 7, f.to[0], 0, C.z - 3, 110)).toBe('Back to your half');
    // The other side's ball: no ring.
    expect(timingCue({ ...s, players: [7, 0, 0, 0] }, 7, C.x, 0, C.z - 3, 110)).toBeNull();
    expect(volleyStatus({ ...s, players: [7, 0, 0, 0] }, 7, C.x, 0, C.z - 3, 110)).toBe('Ball across the net');
  });

  it('shows the ring for a flight decoded again from a later state message, but not while an older ball is drawn', () => {
    const f = shot();
    const s = base({ phase: VolleyPhase.Rally, players: [0, 0, 0, 7], flight: f, hits: 4, touches: 1 });
    // A later message carries an equal flight in a new object.
    expect(ringFor(s, { ...f }, 7, C.x + 2, 0, C.z + 5, 110)?.kind).toBe('pass');
    expect(ringFor(s, { ...f, serial: 0 }, 7, C.x + 2, 0, C.z + 5, 110)).toBeNull();
    expect(ringFor(s, null, 7, C.x + 2, 0, C.z + 5, 110)).toBeNull();
  });

  it('the second touch is the set, the third the spike (pressed a jump early), never a fourth', () => {
    const pass = shot({ slot: 2, kind: 'pass', from: [C.x + 2, 0.8, C.z + 5], to: [C.x + 0.7, 0.125, C.z + 1.7], lift: 3.3, duration: 46 });
    const s = base({ phase: VolleyPhase.Rally, players: [0, 0, 0, 7], flight: pass, touches: 1 });
    expect(timingCue(s, 7, C.x + 0.7, 0, C.z + 1.7, 110)?.kind).toBe('set');
    // The passer can't play their own pass.
    expect(timingCue({ ...s, players: [0, 0, 7, 0] }, 7, C.x + 0.7, 0, C.z + 1.7, 110)).toBeNull();
    const set = shot({ slot: 2, kind: 'set', from: [C.x + 0.7, 2, C.z + 1.7], to: [C.x + 1.5, 0.125, C.z + 1], lift: 2.9, duration: 40 });
    const spike = timingCue({ ...s, flight: set, touches: 2 }, 7, C.x + 1.4, 0, C.z + 1.2, 110)!;
    expect(spike.kind).toBe('spike');
    expect(spike.left).toBe(tickAtHeight(set, IDEAL.spike)! - 9 - 110);
    expect(timingCue({ ...s, flight: set, touches: 3 }, 7, C.x + 1.4, 0, C.z + 1.2, 110)).toBeNull();
  });

  it('calls each point and the final score for a player in the game', () => {
    const prev = base({ players: [7, 0, 0, 0] });
    const point = { serial: 1, winner: 0, reason: 'Ball down' as const, callout: 'Ace' as const, touches: 1, x: C.x, y: 0.125, z: C.z + 4 };
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point }), 7)).toEqual(['Ace!']);
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point: { ...point, winner: 1, callout: 'Stuff block' } }), 7)).toEqual(['Coral stuff block']);
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point: { ...point, callout: 'Long rally', touches: 9 } }), 7)).toEqual(['Long rally · 9 touches']);
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point: { ...point, callout: '', reason: 'Four hits', winner: 1 } }), 7)).toEqual(['Four hits · point Coral']);
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point, swapped: true }), 7)).toEqual(['Ace!', 'Change ends']);
    const final = { serial: 1, winner: 0, scores: [21, 17] as [number, number], prize: 50 };
    expect(volleyNews(prev, base({ players: [7, 0, 0, 0], phase: VolleyPhase.Game, point, final }), 7)).toEqual(['You win 21–17 · +$50']);
    // The line under the board doesn't repeat the toast for a player: it says who serves next.
    expect(volleyStatus(base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point }), 7, C.x, 0, C.z - 3, 100)).toBe('Your point · your side serves');
    expect(volleyStatus(base({ players: [7, 0, 0, 0], phase: VolleyPhase.Point, point: { ...point, winner: 1 } }), 7, C.x, 0, C.z - 3, 100)).toBe('Point Coral · their serve');
    expect(volleyStatus(base({ phase: VolleyPhase.Point, point }), 7, C.x, 0, C.z - 3, 100)).toBe('Ace! Ball down · Point Surf');
    // Watchers get no toasts.
    expect(volleyNews(base(), base({ phase: VolleyPhase.Point, point }), 7)).toEqual([]);
  });

  it('calls our own touches by how well they were timed', () => {
    expect(touchCall(shot({ kind: 'pass', quality: Quality.Perfect }))).toBe('PERFECT BUMP');
    expect(touchCall(shot({ kind: 'spike', quality: Quality.Poor }))).toBe('POOR SPIKE');
    expect(touchCall(shot({ kind: 'dig', quality: Quality.Good, dive: true }))).toBe('DIVE! GOOD DIG');
    expect(touchCall(shot({ kind: 'block' }))).toBe('BLOCK!');
  });

  it('a server holds the ball in front, tossing it up as the serve charges, and faces the net from their half', () => {
    const b = servingBall({ x: 0, y: 0, z: 0, yaw: netHeading(0) });
    expect(b.z).toBeGreaterThan(0);
    expect(b.y).toBeCloseTo(1.15);
    expect(servingBall({ x: 0, y: 0, z: 0, yaw: netHeading(0) }, 1).y).toBeCloseTo(2.5);
    expect(servingBall({ x: 0, y: 0, z: 0, yaw: netHeading(1) }).z).toBeLessThan(0);
    expect(servePower(18)).toBeCloseTo(0.5);
    expect(servePower(999)).toBeCloseTo(1.25);
  });
});

describe('volleyMotion', () => {
  const athlete = 1002;
  it('is undefined off the court and null between moves', () => {
    expect(volleyMotion(base(), null, null, 77, 100)).toBeUndefined();
    expect(volleyMotion(base(), null, null, athlete, 100)).toBeNull();
  });
  it('lands each clip on its contact tick', () => {
    for (const [kind, clip, dive] of [['spike', 'spike', false], ['block', 'block', false], ['serve', 'serve', false]] as const) {
      const f = shot({ kind, slot: 2, dive, tick: 200 });
      expect(volleyMotion(base(), f, f, athlete, 200)).toEqual({ clip, time: VOLLEY_CONTACT[clip] });
      // Over by the clip's end.
      expect(volleyMotion(base(), f, f, athlete, 200 + 30 * VOLLEY_CLIP_LENGTH[clip])).toBeNull();
    }
  });
  it('a dive stretches out from the touch, stays down and hands back', () => {
    const f = shot({ kind: 'dig', slot: 2, dive: true, tick: 200 });
    expect(volleyMotion(base(), f, f, athlete, 200)).toEqual({ clip: 'dig', time: VOLLEY_CONTACT.dig, weight: 1 });
    const fading = volleyMotion(base(), f, f, athlete, 200 + 30 * (DIG_HOLD + DIG_FADE / 2));
    expect(fading?.weight).toBeCloseTo(0.5);
    expect(fading!.time).toBeLessThanOrEqual(VOLLEY_CLIP_LENGTH.dig);
    expect(volleyMotion(base(), f, f, athlete, 200 + 30 * (DIG_HOLD + DIG_FADE))).toBeNull();
  });
  it('a plain pass or set is the arms alone', () => {
    const f = shot({ kind: 'set', slot: 2, tick: 200 });
    expect(volleyMotion(base(), f, f, athlete, 202)).toBeNull();
  });
  it('the spike jump starts in the windup and reaches the ball when it ends', () => {
    const s = base({ windup: { slot: 2, tick: 300 } });
    const m = volleyMotion(s, null, null, athlete, 300 + SPIKE_WINDUP);
    expect(m?.clip).toBe('spike');
    expect(m?.time).toBeCloseTo(VOLLEY_CONTACT.spike);
  });
  it('a player in a slot moves too', () => {
    const f = shot({ kind: 'block', slot: 1, tick: 50 });
    expect(volleyMotion(base({ players: [0, 9, 0, 0] }), f, f, 9, 53)?.clip).toBe('block');
  });
});

describe('court alerts', () => {
  it('show to players in the match or courtside, not to anyone passing', () => {
    expect(volleyAlertsVisible(false, VOLLEY_WATCH_RADIUS - 1)).toBe(false);
    expect(volleyAlertsVisible(false, 300)).toBe(false);
    expect(volleyAlertsVisible(false, VOLLEY_ALERT_RADIUS - 1)).toBe(true);
    expect(volleyAlertsVisible(true, 300)).toBe(true);
  });
});
