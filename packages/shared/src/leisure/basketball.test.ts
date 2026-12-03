import { describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { BALL_GRAVITY, beyondArc, blockedBall, contestOf, CONTEST_SHRINK, COURT, outOfBounds, sideSlots, teammatesOf, teamOf, regularName, SLOTS, DRIVE_SPOT, DUNK_LANDING, DUNK_RELEASE, dunkFeet, dunkLaunch, flightOver, HOOP, hoopHeading, inDunkRange, launch, LONG_SHOT, onCourt, passTicks, PASS_SPEED, PASS_WINDUP, rimBounce, shotWindow, startFlight, stepFlight, type Ball, type Contact } from './basketball';

/** Free flight for one 30 Hz tick (no contacts). */
function stepBall(b: Ball): void {
  const dt = 1 / 30;
  b.x += b.vx * dt;
  b.z += b.vz * dt;
  b.y += b.vy * dt - BALL_GRAVITY * dt * dt * 0.5;
  b.vy -= BALL_GRAVITY * dt;
}

/** Plays a shot out at the server's step; returns whether it went in and every contact. */
function play(x: number, z: number, power: number, yawOffset = 0) {
  const l = launch(x, 0, z, hoopHeading(x, z) + yawOffset, power);
  const f = startFlight(l);
  const contacts: Contact[] = [];
  while (!flightOver(f)) contacts.push(...stepFlight(f, TICK_DT));
  return { made: f.made, contacts, l };
}

const SPOTS: [number, number][] = [
  [COURT.x, HOOP.z + 1.5],
  [COURT.x, HOOP.z + 4.6],
  [COURT.x - 4, HOOP.z + 3],
  [COURT.x + 5, HOOP.z + 1],
  [COURT.x - 1.5, HOOP.z + 6.6],
  [COURT.x + 4.5, HOOP.z + 6],
];

describe('basketball shots', () => {
  it('a shot in the middle of the window drops through the rim from anywhere on the court', () => {
    for (const [x, z] of SPOTS) {
      const { center } = shotWindow(x, z);
      const r = play(x, z, center);
      expect(r.made, `${x},${z}`).toBe(true);
      expect(r.contacts).toContain('swish');
      expect(r.l.timing).toBe('Perfect');
    }
  });

  it('well early or well late misses', () => {
    for (const [x, z] of SPOTS) {
      const { center, halfWidth } = shotWindow(x, z);
      expect(play(x, z, center - halfWidth * 2.5).made, `early ${x},${z}`).toBe(false);
      expect(play(x, z, center + halfWidth * 2.5).made, `late ${x},${z}`).toBe(false);
      expect(launch(x, 0, z, 0, center - halfWidth * 2).timing).toBe('Early');
      expect(launch(x, 0, z, 0, center + halfWidth * 2).timing).toBe('Late');
    }
  });

  it('facing well away from the hoop pulls the shot wide', () => {
    const [x, z] = SPOTS[1]!;
    const { center } = shotWindow(x, z);
    expect(play(x, z, center, 0.1).made).toBe(true);
    expect(play(x, z, center, 0.6).made).toBe(false);
    expect(play(x, z, center, -0.6).made).toBe(false);
  });

  it('scores 3 from outside the long line and 2 inside it', () => {
    expect(launch(COURT.x, 0, HOOP.z + LONG_SHOT + 0.2, 0, 0.5).points).toBe(3);
    expect(launch(COURT.x, 0, HOOP.z + LONG_SHOT - 0.2, 0, 0.5).points).toBe(2);
  });

  it('the window is narrower and higher further out', () => {
    const near = shotWindow(COURT.x, HOOP.z + 1);
    const far = shotWindow(COURT.x, HOOP.z + 7);
    expect(far.center).toBeGreaterThan(near.center);
    expect(far.halfWidth).toBeLessThan(near.halfWidth);
  });

  it('a rim-out bounces back off the hoop', () => {
    const [x, z] = SPOTS[1]!;
    const { center, halfWidth } = shotWindow(x, z);
    const found = [1.05, 1.2, 1.35, 1.5, -1.05, -1.2, -1.35, -1.5].some((k) => play(x, z, center + halfWidth * k).contacts.includes('rim'));
    expect(found).toBe(true);
  });

  it('a ball coming down on the front of the rim kicks back out, and one on the back kicks long', () => {
    // Dropping 5 cm outside the front of the rim (the shooter's side, +z), moving towards the board.
    const front = { x: HOOP.x, y: HOOP.y + 0.2, z: HOOP.z + HOOP.radius + 0.05, vx: 0, vy: -3, vz: -1 };
    let hit = false;
    for (let i = 0; i < 20 && !hit; i++) hit = rimBounce(front, false) || (stepBall(front), false);
    expect(hit).toBe(true);
    expect(front.vy).toBeGreaterThan(0);
    expect(front.vz).toBeGreaterThan(-1);
    // On the back iron, from above, it goes on towards the board and up.
    const back = { x: HOOP.x, y: HOOP.y + 0.2, z: HOOP.z - HOOP.radius - 0.02, vx: 0, vy: -3, vz: 0 };
    hit = false;
    for (let i = 0; i < 20 && !hit; i++) hit = rimBounce(back, false) || (stepBall(back), false);
    expect(hit).toBe(true);
    expect(back.vz).toBeLessThan(0);
    expect(back.vy).toBeGreaterThan(0);
  });

  it('never touches a shot that is dropping cleanly through', () => {
    const clean = { x: HOOP.x, y: HOOP.y + 0.15, z: HOOP.z + 0.02, vx: 0, vy: -4, vz: -0.3 };
    for (let i = 0; i < 10; i++) {
      expect(rimBounce(clean, true)).toBe(false);
      stepBall(clean);
    }
  });

  it('knows where the court is', () => {
    expect(onCourt(COURT.x, COURT.z)).toBe(true);
    expect(onCourt(COURT.x + COURT.width / 2 + 0.5, COURT.z)).toBe(false);
    expect(onCourt(COURT.x + COURT.width / 2 + 0.5, COURT.z, 1)).toBe(true);
  });
});

describe('basketball dunks and passes', () => {
  it('a dunk is from close in front of the rim, on the floor', () => {
    expect(inDunkRange(COURT.x + DRIVE_SPOT[0], 0, COURT.z + DRIVE_SPOT[1])).toBe(true);
    expect(inDunkRange(HOOP.x, 0, HOOP.z + 3)).toBe(false);
    expect(inDunkRange(HOOP.x, 1, HOOP.z + 1)).toBe(false);
    // Behind the board isn't in range, however close.
    expect(inDunkRange(HOOP.x, 0, HOOP.boardZ - 0.2)).toBe(false);
  });

  it('a dunk in the window drops through the rim; outside it, it comes off the iron', () => {
    const play = (power: number): { made: boolean | null; contacts: Contact[] } => {
      const x = HOOP.x + 0.3;
      const z = HOOP.z + 1.2;
      const f = startFlight(dunkLaunch(x, z, power));
      const contacts: Contact[] = [];
      while (!flightOver(f)) contacts.push(...stepFlight(f, TICK_DT));
      return { made: f.made, contacts };
    };
    const { center, halfWidth } = shotWindow(HOOP.x + 0.3, HOOP.z + 1.2);
    expect(play(center).made).toBe(true);
    expect(play(center + halfWidth * 0.9).made).toBe(true);
    const late = play(center + halfWidth * 3);
    expect(late.made).toBe(false);
    expect(late.contacts).toContain('rim');
    expect(dunkLaunch(HOOP.x, HOOP.z + 1, center).points).toBe(2);
  });

  it("the dunker's feet rise toward the rim by the release and come back down to where they took off", () => {
    const base = { x: HOOP.x, z: HOOP.z + 1.5 };
    const release = { x: HOOP.x, z: HOOP.z };
    expect(dunkFeet(base, release, 0)).toMatchObject({ x: base.x, z: base.z, lift: 0 });
    const top = dunkFeet(base, release, DUNK_RELEASE);
    expect(top.z).toBeCloseTo(HOOP.z + 0.32);
    expect(top.lift).toBeGreaterThan(0.5);
    const down = dunkFeet(base, release, DUNK_LANDING);
    expect(down.z).toBeCloseTo(base.z);
    expect(down.lift).toBeCloseTo(0);
  });

  it('a pass takes its wind-up plus its flight', () => {
    expect(passTicks(5) * TICK_DT).toBeCloseTo(PASS_WINDUP + 5 / PASS_SPEED, 1);
    expect(passTicks(0)).toBeGreaterThan(0);
    expect(passTicks(10)).toBeGreaterThan(passTicks(4));
  });
});

describe('three on three', () => {
  it('has three slots a side, each with a named regular', () => {
    expect(SLOTS).toBe(6);
    expect(sideSlots(0)).toEqual([0, 1, 2]);
    expect(sideSlots(1)).toEqual([3, 4, 5]);
    expect([0, 1, 2, 3, 4, 5].map(teamOf)).toEqual([0, 0, 0, 1, 1, 1]);
    expect(teammatesOf(4)).toEqual([3, 5]);
    expect(new Set([0, 1, 2, 3, 4, 5].map(regularName)).size).toBe(6);
  });

  it('the arc: past it clears a new possession, inside it does not', () => {
    expect(beyondArc(COURT.x, HOOP.z + LONG_SHOT + 0.1)).toBe(true);
    expect(beyondArc(COURT.x, HOOP.z + 3)).toBe(false);
  });

  it('a defender squarely in the shooter\'s face contests fully; off to the side, behind or far away barely or not at all', () => {
    const shooter = { x: COURT.x, z: HOOP.z + 4 };
    expect(contestOf(shooter, [{ x: shooter.x, z: shooter.z - 0.6 }])).toBeGreaterThan(0.9);
    expect(contestOf(shooter, [{ x: shooter.x + 1.4, z: shooter.z }])).toBeLessThan(0.15);
    expect(contestOf(shooter, [{ x: shooter.x, z: shooter.z + 1 }])).toBe(0);
    expect(contestOf(shooter, [{ x: shooter.x, z: shooter.z - 2.5 }])).toBe(0);
    // A hand up in a jump adds to it.
    const standing = contestOf(shooter, [{ x: shooter.x, z: shooter.z - 1.4 }]);
    expect(contestOf(shooter, [{ x: shooter.x, z: shooter.z - 1.4, air: 0.5 }])).toBeGreaterThan(standing);
  });

  it('a contest narrows the window, so a shot that falls open rims out with a hand in the face', () => {
    const [x, z] = SPOTS[1]!;
    const open = shotWindow(x, z);
    const guarded = shotWindow(x, z, 1);
    expect(guarded.center).toBe(open.center);
    expect(guarded.halfWidth).toBeCloseTo(open.halfWidth * (1 - CONTEST_SHRINK));
    const power = open.center + open.halfWidth * 0.8;
    expect(launch(x, 0, z, hoopHeading(x, z), power).timing).toBe('Perfect');
    const l = launch(x, 0, z, hoopHeading(x, z), power, false, 1);
    expect(l.timing).toBe('Late');
    const f = startFlight(l);
    while (!flightOver(f)) stepFlight(f, TICK_DT);
    expect(f.made).toBe(false);
  });

  it('a blocked ball goes back out the way it came and can never score', () => {
    const b = { x: COURT.x, y: 2.8, z: HOOP.z + 3, vx: 0, vy: 4, vz: -5 };
    const loose = blockedBall(b, 0);
    expect(loose.vz).toBeGreaterThan(0);
    const f = startFlight(loose, true);
    expect(f.made).toBe(false);
    const contacts: Contact[] = [];
    while (!flightOver(f)) contacts.push(...stepFlight(f, TICK_DT));
    expect(contacts).not.toContain('swish');
  });

  it('off the court the ball dies in the sand, and past the pad it is out of bounds', () => {
    const court = startFlight({ x: COURT.x, y: 2, z: COURT.z, vx: 2, vy: 0, vz: 0 });
    const sand = startFlight({ x: COURT.x + COURT.width / 2 + 0.6, y: 2, z: COURT.z, vx: 2, vy: 0, vz: 0 });
    for (let i = 0; i < 30; i++) {
      stepFlight(court, TICK_DT);
      stepFlight(sand, TICK_DT);
    }
    expect(Math.hypot(sand.ball.vx, sand.ball.vz)).toBeLessThan(Math.hypot(court.ball.vx, court.ball.vz) * 0.6);
    expect(outOfBounds({ x: COURT.x + COURT.width / 2 + 2, y: 0.2, z: COURT.z, vx: 0, vy: 0, vz: 0 })).toBe(true);
    expect(outOfBounds({ x: COURT.x + COURT.width / 2 + 0.5, y: 0.2, z: COURT.z, vx: 0, vy: 0, vz: 0 })).toBe(false);
    expect(outOfBounds({ x: COURT.x + COURT.width / 2 + 2, y: 2.5, z: COURT.z, vx: 0, vy: 0, vz: 0 })).toBe(false);
  });
});
