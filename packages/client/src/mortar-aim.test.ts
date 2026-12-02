import { describe, expect, it } from 'vitest';
import { MORTAR_MAX_RANGE, MORTAR_MIN_RANGE, MORTAR_TUBE_FORWARD, mortarAim, mortarAimAt } from '@game/shared';
import { MORTAR_FIRST_RANGE, MORTAR_PACK_TIME, MORTAR_SET_TIME, MortarAimer, mortarEdge, panSpot, spotterCamera } from './mortar-aim';
import { mortarReadout } from './hud';

describe('aiming the laid mortar', () => {
  it('mouse right moves the spot right on screen and mouse up moves it away, whichever way the map faces', () => {
    for (const heading of [0, 0.7, Math.PI / 2, -2.4]) {
      const spot = { x: -Math.sin(heading) * 100, z: -Math.cos(heading) * 100 };
      const right = panSpot(0, 0, spot, heading, 0.1, 0, 50);
      // Right of forward, seen from above with -Z ahead: the 2D cross of forward and the move is negative.
      const fx = -Math.sin(heading);
      const fz = -Math.cos(heading);
      const mx = right.x - spot.x;
      const mz = right.z - spot.z;
      expect(Math.hypot(mx, mz)).toBeCloseTo(5, 1);
      expect(fz * mx - fx * mz).toBeLessThan(-4.9);
      const away = panSpot(0, 0, spot, heading, 0, -0.1, 50);
      expect(Math.hypot(away.x, away.z)).toBeCloseTo(105, 1);
    }
  });

  it('stops at the edge of its reach and moves again the moment the mouse comes back (no dead zone)', () => {
    const a = new MortarAimer();
    a.update(true, 0, 0, 0, 0, 0);
    expect(Math.hypot(a.spot.x, a.spot.z)).toBeCloseTo(MORTAR_FIRST_RANGE, 3);
    // Shove it far past the end.
    for (let i = 0; i < 50; i++) a.pan(0, 0, 0, -1);
    expect(Math.hypot(a.spot.x, a.spot.z)).toBeCloseTo(MORTAR_MAX_RANGE + MORTAR_TUBE_FORWARD, 3);
    const z = a.spot.z;
    a.pan(0, 0, 0, 0.01);
    expect(a.spot.z).toBeGreaterThan(z + 0.5);
    // Pulled back in small mouse moves, it stops at the near edge in front instead of jumping behind the crew.
    for (let i = 0; i < 200; i++) a.pan(0, 0, 0, 0.05);
    expect(Math.hypot(a.spot.x, a.spot.z)).toBeCloseTo(MORTAR_MIN_RANGE + MORTAR_TUBE_FORWARD, 3);
    expect(a.spot.z).toBeLessThan(0);
  });

  it('sideways too: the ring sweeps across the ground, and the aim it sends lands it there', () => {
    const a = new MortarAimer();
    a.update(true, 10, 0, 20, 0, 0);
    a.pan(10, 20, 0.5, -0.2);
    expect(a.spot.x).toBeGreaterThan(10 + 30);
    const at = mortarAimAt(10, 20, a.spot.x, a.spot.z);
    const s = mortarAim(10, 0, 20, at.yaw, at.pitch, () => 0).spot;
    expect(Math.hypot(s.x - a.spot.x, s.z - a.spot.z)).toBeLessThan(0.01);
  });

  it('sets down over the set-up time, is ready only then, and picks up over the pack time', () => {
    const a = new MortarAimer();
    expect(a.set(0)).toBe(0);
    expect(a.update(true, 0, 0, 0, 0, 10)).toBe(true);
    expect(a.set(10 + MORTAR_SET_TIME / 2)).toBeCloseTo(0.5, 3);
    expect(a.ready(10 + MORTAR_SET_TIME / 2)).toBe(false);
    expect(a.ready(10 + MORTAR_SET_TIME + 1e-3)).toBe(true);
    a.update(false, 0, 0, 0, 0, 20);
    expect(a.ready(20)).toBe(false);
    expect(a.set(20 + MORTAR_PACK_TIME / 2)).toBeCloseTo(0.5, 3);
    expect(a.set(21)).toBe(0);
  });

  it('the spotter camera looks down on the spot from behind it, along the map heading', () => {
    const c = spotterCamera(100, 2, -50, 0, 75);
    expect(c.z).toBeGreaterThan(-50);
    expect(c.x).toBeCloseTo(100, 6);
    expect(c.y).toBeGreaterThan(50);
  });

  it('the readout says how to set it down, then setting up, then range and flight time', () => {
    expect(mortarReadout({ carried: true, range: 0, flight: 0 }).hint).toContain('LEFT-CLICK: SET IT DOWN');
    expect(mortarReadout({ range: 120.4, flight: 6.25, ready: false }).line).toContain('SETTING UP');
    const laid = mortarReadout({ range: 120.4, flight: 6.24, ready: true });
    expect(laid.line).toBe('RANGE 120 m · 6.2 s');
    expect(laid.hint).toContain('E: PICK UP');
    expect(mortarReadout({ range: 120, flight: 6, ready: true, blocked: true }).line).toContain('UNDER COVER');
  });

  it('pushed past its reach the spot stops dead at the edge, and the readout says MAX or MIN RANGE (regression: it looked like it kept going and the click did nothing)', () => {
    const m = new MortarAimer();
    m.update(true, 0, 0, 0, 0, 0);
    expect(m.edge(0, 0)).toBeNull();
    // Shove it far past the farthest: it sits on the edge and stays there however much more it's pushed.
    for (let i = 0; i < 50; i++) m.pan(0, 0, 0, -1);
    const held = { ...m.spot };
    expect(Math.hypot(held.x, held.z) - MORTAR_TUBE_FORWARD).toBeCloseTo(MORTAR_MAX_RANGE, 3);
    m.pan(0, 0, 0, -1);
    expect(m.spot.x).toBeCloseTo(held.x, 6);
    expect(m.spot.z).toBeCloseTo(held.z, 6);
    expect(m.edge(0, 0)).toBe('far');
    const at = mortarAimAt(0, 0, m.spot.x, m.spot.z);
    expect(mortarReadout({ range: at.range, flight: 10.3, ready: true, edge: m.edge(0, 0) }).line).toBe(`MAX RANGE ${MORTAR_MAX_RANGE} m · 10.3 s`);
    // And pulled back past the closest.
    for (let i = 0; i < 500; i++) m.pan(0, 0, 0, 0.01);
    expect(m.edge(0, 0)).toBe('near');
    expect(mortarEdge(0, 0, 0, -100)).toBeNull();
  });

  it("the readout turns red when it won't fire: under cover, or a click that couldn't (still loading)", () => {
    expect(mortarReadout({ range: 120, flight: 6, ready: true }).warn).toBe(false);
    expect(mortarReadout({ range: 120, flight: 6, ready: true, blocked: true }).warn).toBe(true);
    const loading = mortarReadout({ range: 120, flight: 6, ready: true, reloading: true, refused: true });
    expect(loading.line).toContain('LOADING');
    expect(loading.warn).toBe(true);
  });
});
