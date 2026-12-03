import { describe, expect, it } from 'vitest';
import { COURT, COURT_STATE_TYPE, CourtEvent, CourtPhase, DUNK_LANDING, DUNK_RELEASE, HOOP, HoopShot, PASS_WINDUP, ResultFlag, TICK_DT, type CourtStateMessage } from '@game/shared';
import { bounceAt, bounceY, contestLabel, courtNews, courtPrompt, courtStatus, DRIBBLE, dribblePhase, DUNK_CLIP, guarding, heldBall, Hoops, liftFor, PASS_CLIP } from './hoops';

/** The six regulars: Maya, Andre and Jules on Tide (1000-1002), Nico, Lena and Rosa on Sunset (1003-1005). */
const base = (over: Partial<CourtStateMessage> = {}): CourtStateMessage => ({
  type: COURT_STATE_TYPE,
  tick: 100,
  phase: CourtPhase.Held,
  turn: 0,
  scores: [0, 0],
  players: [0, 0, 0, 0, 0, 0],
  regulars: [1000, 1001, 1002, 1003, 1004, 1005],
  holder: 1000,
  charge: 0,
  contest: 0,
  clock: 14,
  cleared: true,
  shot: null,
  pass: null,
  result: null,
  event: null,
  final: null,
  ...over,
});

/** Just enough DOM for the overlay the Hoops class builds (the tests here use its game logic, not its HUD). */
function stubDocument(): void {
  const el = (): unknown => ({ style: {}, className: '', textContent: '', append() {}, remove() {}, classList: { toggle() {} } });
  (globalThis as { document?: unknown }).document ??= { createElement: el, head: { append() {} }, body: { append() {} } };
}

/** A player (7) on Tide with their regulars Andre (1001) and Jules (1002). */
const me = (over: Partial<CourtStateMessage> = {}): CourtStateMessage => base({ players: [7, 0, 0, 0, 0, 0], regulars: [0, 1001, 1002, 1003, 1004, 1005], holder: 7, ...over });

const shotOf = (over: Partial<NonNullable<CourtStateMessage['shot']>> = {}): NonNullable<CourtStateMessage['shot']> => ({
  serial: 5, side: 0, by: 7, tick: 90, x: 0, y: 2, z: 0, vx: 0, vy: 0, vz: 0, points: 2, timing: 'Perfect', kind: HoopShot.Shot, ...over,
});

describe('basketball overlay', () => {
  it('offers a game on the court with a free slot, and says how to play from where you are in it', () => {
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, true, false)).toBe('Press E to play 3-on-3 basketball');
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, true, true)).toBe('Tap PLAY to play 3-on-3 basketball');
    expect(courtPrompt(base(), 7, COURT.x + 20, COURT.z, true, false)).toBeNull();
    expect(courtPrompt(base(), 7, COURT.x, COURT.z, false, false)).toBeNull();
    expect(courtPrompt(base({ players: [3, 4, 5, 6, 8, 9] }), 7, COURT.x, COURT.z, true, false)).toBeNull();
    expect(courtPrompt(me(), 7, COURT.x, COURT.z, true, true)).toContain('SHOOT');
    expect(courtPrompt(me(), 7, COURT.x, COURT.z, true, false)).toContain('R to pass');
    expect(courtPrompt(me(), 7, HOOP.x, HOOP.z + 1, true, false)).toContain('dunk');
    // Before the ball is taken back past the arc there's no shot to take.
    expect(courtPrompt(me({ cleared: false }), 7, COURT.x, COURT.z, true, false)).toContain('Take it back past the arc');
    // Off the ball: call for it. On defence: reach and block.
    expect(courtPrompt(me({ holder: 1001 }), 7, COURT.x, COURT.z, true, false)).toContain('call for the ball');
    expect(courtPrompt(me({ turn: 1, holder: 1003 }), 7, COURT.x, COURT.z, true, false)).toContain('Space to block');
    expect(courtPrompt(me({ turn: 1, holder: 1003 }), 7, COURT.x, COURT.z, true, true)).toContain('STEAL');
  });

  it('the status line says whose ball it is and what to do', () => {
    expect(courtStatus(base(), 7)).toBeNull();
    expect(courtStatus(me(), 7)).toEqual({ text: 'YOUR BALL', kind: 'off' });
    expect(courtStatus(me({ cleared: false }), 7)!.text).toBe('TAKE IT BACK');
    expect(courtStatus(me({ holder: 1002 }), 7)!.text).toBe('OFFENCE');
    expect(courtStatus(me({ turn: 1, holder: 1004 }), 7)).toEqual({ text: 'DEFENCE', kind: 'def' });
    expect(courtStatus(me({ phase: CourtPhase.Flight, holder: 0, shot: shotOf({ kind: HoopShot.Loose }) }), 7)!.text).toBe('LOOSE BALL');
    expect(contestLabel(0).text).toBe('OPEN');
    expect(contestLabel(0.4).text).toBe('CONTESTED');
    expect(contestLabel(0.9).text).toBe('HEAVILY CONTESTED');
  });

  it('the defending side sits down in its stance while the other side has the ball', () => {
    const s = me({ turn: 1, holder: 1003 });
    expect(guarding(s, 7)).toBe(true);
    expect(guarding(s, 1002)).toBe(true);
    expect(guarding(s, 1003)).toBe(false);
    expect(guarding(me({ phase: CourtPhase.Flight, holder: 0 }), 1004)).toBe(false);
  });

  it('tells a player how their shot went, about assists, steals, blocks and rebounds, and who won', () => {
    const shot = shotOf();
    const flying = me({ phase: CourtPhase.Flight, holder: 0, shot });
    const made = { serial: 5, points: 2, flags: ResultFlag.Made, assist: 0 };
    expect(courtNews(flying, me({ phase: CourtPhase.Flight, holder: 0, shot, result: made }), 7)).toEqual(['Perfect · +2']);
    const early = { ...shot, timing: 'Early' as const };
    expect(courtNews({ ...flying, shot: early }, me({ phase: CourtPhase.Flight, shot: early, result: { ...made, points: 0, flags: 0 } }), 7)).toEqual(['Early · no good']);
    const dunk = { ...shot, kind: HoopShot.Dunk };
    expect(courtNews({ ...flying, shot: dunk }, me({ phase: CourtPhase.Flight, shot: dunk, result: made }), 7)).toEqual(['Dunk · +2']);
    const three = { ...shot, points: 3 };
    expect(courtNews({ ...flying, shot: three }, me({ phase: CourtPhase.Flight, shot: three, result: { ...made, points: 3 } }), 7)).toEqual(['Perfect three · +3']);
    // Our regular scores off our pass.
    const theirs = { ...shot, by: 1001 };
    expect(courtNews({ ...flying, shot: theirs }, me({ phase: CourtPhase.Flight, shot: theirs, result: { ...made, assist: 7 } }), 7)).toEqual(['Assist · Andre +2']);
    // The other side scores.
    const sunset = { ...shot, side: 1, by: 1004 };
    expect(courtNews({ ...flying, shot: sunset }, me({ phase: CourtPhase.Flight, shot: sunset, result: made }), 7)).toEqual(['Lena scores 2 for Sunset']);
    const ev = (kind: CourtEvent, side: number, by: number) => ({ serial: 1, kind, side, by });
    expect(courtNews(me(), me({ turn: 1, event: ev(CourtEvent.Steal, 1, 1003) }), 7)).toEqual(['Nico stole it']);
    expect(courtNews(me(), me({ event: ev(CourtEvent.Steal, 0, 7) }), 7)).toEqual(['Steal! Take it back past the arc']);
    expect(courtNews(me(), me({ turn: 1, event: ev(CourtEvent.Intercept, 1, 1005) }), 7)).toEqual(['Picked off by Rosa']);
    expect(courtNews(me(), me({ event: ev(CourtEvent.Rebound, 0, 7) }), 7)).toEqual(['Rebound · take it back past the arc']);
    expect(courtNews(me(), me({ event: ev(CourtEvent.OffensiveRebound, 0, 1002) }), 7)).toEqual(['Offensive rebound · Jules']);
    expect(courtNews(me(), me({ event: ev(CourtEvent.ShotClock, 0, 1003) }), 7)).toEqual(['Shot clock! Your ball']);
    // A block: only the block says so, not the miss it caused.
    const blocked = me({ phase: CourtPhase.Flight, holder: 0, shot: { ...shot, serial: 6, kind: HoopShot.Loose, by: 1003 }, result: { ...made, points: 0, flags: 0 }, event: ev(CourtEvent.Block, 0, 1003) });
    expect(courtNews(flying, blocked, 7)).toEqual(['Blocked by Nico']);
    expect(courtNews(me(), me({ phase: CourtPhase.Final, final: { serial: 1, winner: 0, scores: [21, 14], prize: 40, paid: 1 } }), 7)).toEqual(['You win 21–14 · +$40']);
    // Not paid (too few points of our own): no prize shown.
    expect(courtNews(me(), me({ phase: CourtPhase.Final, final: { serial: 1, winner: 0, scores: [21, 14], prize: 40, paid: 2 } }), 7)).toEqual(['You win 21–14']);
    // Nothing for someone watching from the side, or for news that was already there.
    expect(courtNews(flying, base({ phase: CourtPhase.Flight, shot, result: made }), 7)).toEqual([]);
    const done = me({ event: ev(CourtEvent.Steal, 1, 1003) });
    expect(courtNews(done, done, 7)).toEqual([]);
  });

  it("plays a regular's pass from its wind-up, and flies the ball from the passer to the catch", () => {
    stubDocument();
    const hoops = new Hoops(false, () => {});
    const pass = { serial: 3, from: 1003, to: 1004, tick: 100, ticks: 20 };
    hoops.update(base({ turn: 1, phase: CourtPhase.Pass, holder: 0, pass }), 7);
    expect(hoops.poseFor(1003, 99, 7)).toMatchObject({ dribble: true });
    expect(hoops.poseFor(1003, 100, 7)!.pass).toBeCloseTo(PASS_CLIP.release - PASS_WINDUP);
    expect(hoops.poseFor(1003, 100 + PASS_WINDUP / TICK_DT, 7)!.pass).toBeCloseTo(PASS_CLIP.release);
    const poses: Record<number, { x: number; y: number; z: number; yaw: number }> = { 1003: { x: 0, y: 0, z: 0, yaw: 0 }, 1004: { x: 4, y: 0, z: 0, yaw: 0 } };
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
    const shot = shotOf({ serial: 9, side: 1, by: 1003, tick: 200, x: HOOP.x, y: HOOP.y + 0.18, z: HOOP.z, vx: 0, vy: -3.9, vz: 0, kind: HoopShot.Dunk });
    hoops.update(base({ turn: 1, phase: CourtPhase.Flight, holder: 0, shot }), 7);
    const at = { x: HOOP.x, z: HOOP.z + 1.4 };
    expect(hoops.poseFor(1003, 200, 7)!.dunk).toBeCloseTo(DUNK_CLIP.release - DUNK_RELEASE);
    expect(hoops.poseFor(1003, 200 + DUNK_RELEASE / TICK_DT, 7)!.dunk).toBeCloseTo(DUNK_CLIP.release);
    const top = hoops.dunkOffset(1003, at, 200 + DUNK_RELEASE / TICK_DT, 7)!;
    expect(top.y).toBeGreaterThan(0.5);
    expect(top.z).toBeLessThan(-0.9);
    expect(hoops.dunkOffset(1003, at, 200 + DUNK_LANDING / TICK_DT - 0.01, 7)!.y).toBeLessThan(0.05);
    expect(hoops.dunkOffset(1004, at, 210, 7)).toBeNull();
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
