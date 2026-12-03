import { describe, expect, it } from 'vitest';
import { COURT, COURT_STATE_TYPE, CourtPhase, DUNK_LANDING, DUNK_RELEASE, HOOP, PASS_WINDUP, ResultFlag, TICK_DT, type CourtStateMessage } from '@game/shared';
import { bounceAt, bounceY, courtNews, courtPrompt, DRIBBLE, dribblePhase, DUNK_CLIP, heldBall, Hoops, liftFor, PASS_CLIP } from './hoops';

const base = (over: Partial<CourtStateMessage> = {}): CourtStateMessage => ({
  type: COURT_STATE_TYPE,
  tick: 100,
  phase: CourtPhase.Held,
  turn: 0,
  scores: [0, 0],
  streaks: [0, 0],
  players: [0, 0, 0, 0],
  regulars: [1000, 1001, 1002, 1003],
  holder: 1000,
  charge: 0,
  shot: null,
  pass: null,
  result: null,
  steal: null,
  final: null,
  ...over,
});

/** Just enough DOM for the overlay the Hoops class builds (the tests here use its game logic, not its HUD). */
function stubDocument(): void {
  const el = (): unknown => ({ style: {}, className: '', textContent: '', append() {}, remove() {} });
  (globalThis as { document?: unknown }).document ??= { createElement: el, head: { append() {} }, body: { append() {} } };
}

/** A player (7) on Tide with their regular Andre (1001). */
const me = (over: Partial<CourtStateMessage> = {}): CourtStateMessage => base({ players: [7, 0, 0, 0], regulars: [0, 1001, 1002, 1003], holder: 7, ...over });

describe('basketball overlay', () => {
  it('offers a game on the court with a free slot, and says how to shoot and pass once playing', () => {
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, true, false)).toBe('Press E to play pickup basketball');
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, true, true)).toBe('Tap PLAY to play pickup basketball');
    expect(courtPrompt(base(), 7, COURT.x + 20, COURT.z, true, false)).toBeNull();
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, false, false)).toBeNull();
    expect(courtPrompt(base({ players: [3, 4, 5, 6] }), 7, COURT.x, COURT.z, true, false)).toBeNull();
    expect(courtPrompt(me(), 7, COURT.x, COURT.z, true, true)).toContain('SHOOT');
    expect(courtPrompt(me(), 7, COURT.x, COURT.z, true, false)).toContain('R to pass');
    expect(courtPrompt(me(), 7, HOOP.x, HOOP.z + 1, true, false)).toContain('dunk');
  });

  it('tells a player how their shot went, about assists and steals, and who won', () => {
    const shot = { serial: 5, side: 0, by: 7, tick: 90, x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 0, points: 2, timing: 'Perfect' as const, dunk: false };
    const flying = me({ phase: CourtPhase.Flight, holder: 0, shot });
    const made = { serial: 5, points: 2, flags: ResultFlag.Made, assist: 0 };
    expect(courtNews(flying, me({ phase: CourtPhase.Flight, holder: 0, shot, result: made }), 7)).toEqual(['Perfect · +2']);
    const early = { ...shot, timing: 'Early' as const };
    expect(courtNews({ ...flying, shot: early }, me({ phase: CourtPhase.Flight, shot: early, result: { ...made, points: 0, flags: 0 } }), 7)).toEqual(['Early · no good']);
    const dunk = { ...shot, dunk: true };
    expect(courtNews({ ...flying, shot: dunk }, me({ phase: CourtPhase.Flight, shot: dunk, result: made }), 7)).toEqual(['Dunk · +2']);
    // Our regular scores off our pass.
    const theirs = { ...shot, by: 1001 };
    expect(courtNews({ ...flying, shot: theirs }, me({ phase: CourtPhase.Flight, shot: theirs, result: { ...made, assist: 7 } }), 7)).toEqual(['Assist · Andre +2']);
    expect(courtNews(me(), me({ turn: 1, steal: { serial: 1, side: 1, by: 1002 } }), 7)).toEqual(['Nico stole it']);
    expect(courtNews(me(), me({ steal: { serial: 1, side: 0, by: 1001 } }), 7)).toEqual(['Steal! Andre took it']);
    expect(courtNews(me(), me({ phase: CourtPhase.Final, final: { serial: 1, winner: 0, scores: [11, 4], prize: 40, paid: 1 } }), 7)).toEqual(['You win 11–4 · +$40']);
    // Not paid (too few points of our own): no prize shown.
    expect(courtNews(me(), me({ phase: CourtPhase.Final, final: { serial: 1, winner: 0, scores: [11, 4], prize: 40, paid: 2 } }), 7)).toEqual(['You win 11–4']);
    // Nothing for someone watching from the side, or for news that was already there.
    expect(courtNews(flying, base({ phase: CourtPhase.Flight, shot, result: made }), 7)).toEqual([]);
    const done = me({ steal: { serial: 1, side: 1, by: 1002 } });
    expect(courtNews(done, done, 7)).toEqual([]);
  });

  it("plays a regular's pass from its wind-up, and flies the ball from the passer to the catch", () => {
    stubDocument();
    const hoops = new Hoops(false, () => {});
    const pass = { serial: 3, from: 1002, to: 1003, tick: 100, ticks: 20 };
    hoops.update(base({ turn: 1, phase: CourtPhase.Pass, holder: 0, pass }), 7);
    expect(hoops.poseFor(1002, 99, 7)).toMatchObject({ dribble: true });
    expect(hoops.poseFor(1002, 100, 7)!.pass).toBeCloseTo(PASS_CLIP.release - PASS_WINDUP);
    expect(hoops.poseFor(1002, 100 + PASS_WINDUP / TICK_DT, 7)!.pass).toBeCloseTo(PASS_CLIP.release);
    const poses: Record<number, { x: number; y: number; z: number; yaw: number }> = { 1002: { x: 0, y: 0, z: 0, yaw: 0 }, 1003: { x: 4, y: 0, z: 0, yaw: 0 } };
    const at = (tick: number) => hoops.ballAt(tick, 7, (id) => poses[id] ?? null)!;
    expect(at(101).x).toBeCloseTo(0);
    const mid = at(100 + (PASS_WINDUP / TICK_DT + 20) / 2);
    expect(mid.x).toBeGreaterThan(1);
    expect(mid.x).toBeLessThan(3);
    expect(at(119.9).x).toBeGreaterThan(3.5);
    hoops.dispose();
  });

  it("lifts a dunker toward the rim by the release, and back down by the landing", () => {
    stubDocument();
    const hoops = new Hoops(false, () => {});
    const shot = { serial: 9, side: 1, by: 1002, tick: 200, x: HOOP.x, y: HOOP.y + 0.18, z: HOOP.z, vx: 0, vy: -3.9, vz: 0, points: 2, timing: 'Perfect' as const, dunk: true };
    hoops.update(base({ turn: 1, phase: CourtPhase.Flight, holder: 0, shot }), 7);
    const at = { x: HOOP.x, z: HOOP.z + 1.4 };
    expect(hoops.poseFor(1002, 200, 7)!.dunk).toBeCloseTo(DUNK_CLIP.release - DUNK_RELEASE);
    expect(hoops.poseFor(1002, 200 + DUNK_RELEASE / TICK_DT, 7)!.dunk).toBeCloseTo(DUNK_CLIP.release);
    const top = hoops.dunkOffset(1002, at, 200 + DUNK_RELEASE / TICK_DT, 7)!;
    expect(top.y).toBeGreaterThan(0.5);
    expect(top.z).toBeLessThan(-0.9);
    expect(hoops.dunkOffset(1002, at, 200 + DUNK_LANDING / TICK_DT - 0.01, 7)!.y).toBeLessThan(0.05);
    expect(hoops.dunkOffset(1003, at, 210, 7)).toBeNull();
    hoops.dispose();
  });

  it('lifts the ball from the chest to over the head as the shot charges', () => {
    const p = { x: 0, y: 0, z: 0, yaw: 0 };
    const chest = heldBall(p, liftFor(0));
    const set = heldBall(p, liftFor(1));
    expect(chest.y).toBeCloseTo(1.34);
    expect(set.y).toBeGreaterThan(1.9);
    // In front of the body (yaw 0 faces -Z).
    expect(chest.z).toBeLessThan(0);
    expect(set.z).toBeLessThan(0);
  });

  it('keeps a dribbled ball in the hand from each catch to the push, and free from the push to the next catch', () => {
    expect(dribblePhase(0)).toBeNull();
    expect(dribblePhase(DRIBBLE.releases[0]! - 0.01)).toBeNull();
    expect(dribblePhase(DRIBBLE.releases[0]!)).toBe(0);
    const mid = (DRIBBLE.releases[1]! + DRIBBLE.catches[2]!) / 2;
    expect(dribblePhase(mid)).toBeCloseTo(0.5, 5);
    // Every beat lets go before it catches again, and the clip ends on a catch, so the loop is seamless.
    DRIBBLE.releases.forEach((r, i) => expect(r).toBeLessThan(DRIBBLE.catches[i + 1]!));
    expect(dribblePhase(DRIBBLE.catches[DRIBBLE.catches.length - 1]!)).toBeNull();
  });

  it('drives a dribble straight to the floor and back up to the hand', () => {
    const floor = 0.12;
    expect(bounceY(0, 0.8, 1.0, floor)).toBeCloseTo(0.8);
    expect(bounceY(1, 0.8, 1.0, floor)).toBeCloseTo(1.0);
    const hit = bounceAt(0.8, 1.0, floor);
    expect(bounceY(hit, 0.8, 1.0, floor)).toBeCloseTo(floor);
    // Down and up at the same speed: the bounce comes a little before halfway when the catch is higher than the push.
    expect(hit).toBeLessThan(0.5);
    for (let s = 0; s <= 1; s += 0.05) expect(bounceY(s, 0.8, 1.0, floor)).toBeGreaterThanOrEqual(floor - 1e-9);
  });
});
