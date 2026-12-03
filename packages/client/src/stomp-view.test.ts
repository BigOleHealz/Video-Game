import { describe, expect, it } from 'vitest';
import { STOMP_IMPACT_TICKS, TICK_DT } from '@game/shared';
import { BEATS, StompDirector, STOMP_CONTACT, STOMP_SECONDS, bootGoal, gripWeight, lean, poseWeight, shotWeight, stompShot } from './stomp-view';

describe('stomp timeline', () => {
  it('lands the boot just before the server kills the dog, inside the whole finisher', () => {
    expect(STOMP_CONTACT).toBeLessThan(STOMP_IMPACT_TICKS * TICK_DT);
    expect(STOMP_CONTACT).toBeGreaterThan(STOMP_IMPACT_TICKS * TICK_DT - 0.1);
    expect(STOMP_SECONDS).toBeGreaterThan(BEATS.release);
  });

  it('eases the pose and the camera cut in at the start and out at the end, and has neither outside the stomp', () => {
    for (const weight of [poseWeight, shotWeight]) {
      expect(weight(-0.1)).toBe(0);
      expect(weight(0)).toBe(0);
      expect(weight(0.5)).toBe(1);
      expect(weight(STOMP_SECONDS)).toBe(0);
      expect(weight(STOMP_SECONDS + 1)).toBe(0);
    }
  });

  it('grips the dog only before the boot goes up', () => {
    expect(gripWeight(0)).toBe(0);
    expect(gripWeight(0.34)).toBeGreaterThan(0.95);
    expect(gripWeight(BEATS.lift + 0.2)).toBe(0);
  });

  it('lifts the boot over the head, drives it down onto it, and takes it back', () => {
    const rest = bootGoal(0);
    const raised = bootGoal(BEATS.poise + 0.02);
    const landed = bootGoal(STOMP_CONTACT);
    expect(raised.up).toBeGreaterThan(rest.up + 0.5);
    expect(landed.up).toBeLessThan(raised.up - 0.4);
    // On the dog's head, ahead of them (the server's pinned head: STOMP_HEAD_DISTANCE).
    expect(landed.fwd).toBeGreaterThan(0.5);
    const back = bootGoal(STOMP_SECONDS);
    expect(back.up).toBeCloseTo(rest.up, 3);
    expect(back.fwd).toBeCloseTo(rest.fwd, 3);
    // The drop is quick: most of it in the last third of the slam.
    const third = (STOMP_CONTACT - BEATS.slam) * 0.67 + BEATS.slam;
    expect(bootGoal(third).up - landed.up).toBeLessThan((raised.up - landed.up) * 0.6);
  });

  it('folds over the dog for the grab, rocks back for the lift and drives down on it', () => {
    expect(lean(0)).toBe(0);
    expect(lean(BEATS.lift)).toBeGreaterThan(0.5);
    expect(lean(BEATS.poise)).toBeLessThan(0.1);
    expect(lean(STOMP_CONTACT)).toBeGreaterThan(0.4);
    expect(lean(STOMP_SECONDS)).toBeCloseTo(0, 5);
  });

  it('cuts in close and low on the head at the landing, and shakes only just after it', () => {
    const wide = stompShot(0.05);
    const close = stompShot(STOMP_CONTACT);
    const dist = (s: ReturnType<typeof stompShot>): number => Math.hypot(s.eye[0] - s.look[0], s.eye[1] - s.look[1], s.eye[2] - s.look[2]);
    expect(dist(close)).toBeLessThan(dist(wide));
    expect(close.eye[1]).toBeLessThan(0.6);
    expect(stompShot(STOMP_CONTACT - 0.05).shake).toBe(0);
    expect(stompShot(STOMP_CONTACT + 0.02).shake).toBeGreaterThan(0.03);
    expect(stompShot(STOMP_CONTACT + 0.4).shake).toBe(0);
  });
});

describe('stomp director', () => {
  it('runs a stomp from the start event, reports the landing once, and drops it at the end', () => {
    const d = new StompDirector();
    d.start(3, 0xe881);
    expect(d.has(3)).toBe(true);
    expect(d.dogOf(3)).toBe(0xe881);
    expect(d.timeOf(3)).toBe(0);
    let landed = 0;
    for (let t = 0; t < STOMP_CONTACT + 0.1; t += 1 / 30) {
      d.update(1 / 30);
      landed += d.takeLanded().length;
    }
    expect(landed).toBe(1);
    expect(d.has(3)).toBe(true);
    d.update(STOMP_SECONDS);
    expect(d.has(3)).toBe(false);
    expect(d.timeOf(3)).toBeNull();
    expect(d.size).toBe(0);
  });

  it('forgets a stomper who leaves and everything when cleared', () => {
    const d = new StompDirector();
    d.start(1, 0xe880);
    d.start(2, 0xe881);
    d.remove(1);
    expect([...d.players]).toEqual([2]);
    d.clear();
    expect(d.size).toBe(0);
  });
});
