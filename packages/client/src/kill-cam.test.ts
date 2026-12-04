import { describe, expect, it } from 'vitest';
import { DeathCause, NO_WEAPON, Weapon, type DeathMessage } from '@game/shared';
import { KILL_CAM_DELAY_S, KILL_CAM_FULL_S, KILL_CAM_REAL_S, KILL_CAM_SPAN_S, KillCam, killCamShot, killCaption, replayGameSeconds } from './kill-cam';

const death = (over: Partial<DeathMessage> = {}): DeathMessage => ({ type: 60, killer: 7, cause: DeathCause.Player, weapon: Weapon.Shotgun, name: 'Yossi', ...over });

describe('kill cam timing', () => {
  it('runs the first 1.5 s at full speed and the last second at half', () => {
    expect(replayGameSeconds(0)).toBe(0);
    expect(replayGameSeconds(1)).toBe(1);
    expect(replayGameSeconds(KILL_CAM_FULL_S)).toBe(KILL_CAM_FULL_S);
    // One real second later only half a game second has passed.
    expect(replayGameSeconds(KILL_CAM_FULL_S + 1)).toBeCloseTo(KILL_CAM_FULL_S + 0.5);
    expect(replayGameSeconds(KILL_CAM_REAL_S)).toBeCloseTo(KILL_CAM_SPAN_S);
    expect(replayGameSeconds(99)).toBe(KILL_CAM_SPAN_S);
    // It all fits before the respawn, 4 s after the death.
    expect(KILL_CAM_DELAY_S + KILL_CAM_REAL_S).toBeLessThanOrEqual(4);
  });

  it('waits for the delay and for the snapshot that shows them dead, then plays the last 2.5 s of the buffer', () => {
    const kc = new KillCam();
    kc.begin(death(), 10_000, 400);
    // Still alive in the snapshots: nothing yet, however long it waits.
    expect(kc.update(10_100, 100, 200, 400)).toBeNull();
    expect(kc.update(11_000, 100, 200, 400)).toBeNull();
    expect(kc.pending).toBe(true);
    expect(kc.playing).toBe(false);
    // Dead, but the delay has not passed.
    const early = new KillCam();
    early.begin(death(), 10_000, 400);
    expect(early.update(10_200, 0, 200, 400)).toBeNull();
    // Dead and past the delay: it starts, 75 ticks before the newest frame.
    const first = kc.update(11_000, 0, 200, 400);
    expect(first).toEqual({ tick: 325, progress: 0, started: true });
    expect(kc.playing).toBe(true);
    const mid = kc.update(11_000 + 1000, 0, 200, 410)!;
    expect(mid.started).toBe(false);
    expect(mid.tick).toBeCloseTo(325 + 30, 5);
    // The end: past the span it stops, back to the game.
    expect(kc.update(11_000 + KILL_CAM_REAL_S * 1000 + 50, 0, 200, 400)).toBeNull();
    expect(kc.pending).toBe(false);
  });

  it('never starts before the oldest frame, and not at all with too little history', () => {
    const kc = new KillCam();
    kc.begin(death(), 0, 400);
    expect(kc.update(1000, 0, 380, 400)).toMatchObject({ tick: 380, started: true });
    const short = new KillCam();
    short.begin(death(), 0, 400);
    expect(short.update(1000, 0, 395, 400)).toBeNull();
    expect(short.pending).toBe(false);
  });

  it('ends a moment after the death however late the frame came in', () => {
    const kc = new KillCam();
    kc.begin(death(), 0, 400);
    // The newest frame is 100 ticks past the death (a slow frame): the replay still ends on the death, not the present.
    const first = kc.update(1000, 0, 200, 500)!;
    expect(first.tick).toBe(410 - 75);
    kc.update(1000 + KILL_CAM_REAL_S * 1000 - 10, 0, 200, 500);
    expect(kc.playing).toBe(true);
    expect(kc.update(1000 + KILL_CAM_REAL_S * 1000 + 50, 0, 200, 500)).toBeNull();
  });

  it('ends the moment the player is back on their feet, but not on the health from before the shot arrived', () => {
    const kc = new KillCam();
    kc.begin(death(), 0, 200);
    // The notice can beat the snapshot: still full health at first is not a respawn.
    expect(kc.update(100, 100, 0, 200)).toBeNull();
    expect(kc.pending).toBe(true);
    kc.update(1000, 0, 0, 200);
    expect(kc.playing).toBe(true);
    expect(kc.update(1500, 100, 0, 210)).toBeNull();
    expect(kc.pending).toBe(false);
  });

  it('skips and cancels', () => {
    const kc = new KillCam();
    kc.begin(death(), 0, 200);
    kc.cancel();
    expect(kc.pending).toBe(false);
    expect(kc.update(5000, 0, 0, 200)).toBeNull();
  });
});

describe('kill cam caption', () => {
  it('names the killer and the gun, or the cause', () => {
    expect(killCaption(death())).toBe('Killed by Yossi · Shotgun');
    expect(killCaption(death({ weapon: NO_WEAPON }))).toBe('Killed by Yossi');
    expect(killCaption(death({ name: '' }))).toBe('Killed by another player · Shotgun');
    expect(killCaption(death({ killer: 0, cause: DeathCause.Zombie, name: '' }))).toBe('Killed by the infected');
    expect(killCaption(death({ killer: 0, cause: DeathCause.Police, name: '' }))).toBe('Killed by the police');
    expect(killCaption(death({ killer: 0, cause: DeathCause.Fall, name: '' }))).toBe('The fall killed you');
    expect(killCaption(death({ killer: 0, cause: DeathCause.Other, name: '' }))).toBe('You died');
  });
});

describe('kill cam shot', () => {
  const victim = { x: 10, y: 2, z: 5, yaw: 0 };
  const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

  it('sits low behind the victim on the side away from the killer, looking toward the killer', () => {
    const killer = { x: 10, y: 2, z: -15 };
    const shot = killCamShot(victim, killer, 0.5);
    // The killer is at -Z of the victim, so the camera is at +Z of them, on the far side.
    expect(shot.eye.z).toBeGreaterThan(victim.z + 3);
    expect(shot.eye.y).toBeGreaterThan(victim.y + 1.5);
    expect(shot.eye.y).toBeLessThan(victim.y + 3);
    // Looking between them, nearer the victim.
    expect(shot.look.z).toBeLessThan(victim.z);
    expect(shot.look.z).toBeGreaterThan(killer.z);
  });

  it('pushes in over the shot', () => {
    const killer = { x: -20, y: 2, z: 5 };
    expect(dist(killCamShot(victim, killer, 1).eye, victim)).toBeLessThan(dist(killCamShot(victim, killer, 0).eye, victim));
  });

  it('with no killer sits behind where the victim faced; and a killer on top of them does not break it', () => {
    const behind = killCamShot({ ...victim, yaw: 0 }, null, 0.5);
    // Yaw 0 faces -Z, so behind is +Z.
    expect(behind.eye.z).toBeGreaterThan(victim.z + 3);
    expect(behind.look).toEqual({ x: victim.x, y: victim.y + 1.2, z: victim.z });
    const stacked = killCamShot(victim, { x: victim.x, y: victim.y, z: victim.z }, 0.3);
    for (const v of [...Object.values(stacked.eye), ...Object.values(stacked.look)]) expect(Number.isFinite(v)).toBe(true);
    expect(dist(stacked.eye, victim)).toBeGreaterThan(3);
  });

  it('clamps the progress', () => {
    expect(killCamShot(victim, null, -4)).toEqual(killCamShot(victim, null, 0));
    expect(killCamShot(victim, null, 9)).toEqual(killCamShot(victim, null, 1));
  });
});

describe('kill cam pin (screenshots)', () => {
  it('stands the replay still at a progress', () => {
    const kc = new KillCam();
    kc.begin(death(), 0, 200);
    kc.update(1000, 0, 0, 200);
    kc.pinAt = 0.5;
    const a = kc.update(2000, 0, 0, 200)!;
    const b = kc.update(3000, 0, 0, 200)!;
    expect(a.tick).toBe(b.tick);
    expect(a.progress).toBeCloseTo(0.5);
  });
});
