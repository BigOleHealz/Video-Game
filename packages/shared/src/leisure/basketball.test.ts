import { describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { BALL_GRAVITY, COURT, flightOver, HOOP, hoopHeading, launch, LONG_SHOT, onCourt, rimBounce, shotWindow, startFlight, stepFlight, type Ball, type Contact } from './basketball';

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
