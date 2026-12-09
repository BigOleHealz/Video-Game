import { describe, expect, it } from 'vitest';
import { AIRBOAT, gladeZoneAt, GladeZone, VehicleModel } from '@game/shared';
import { MarshPress, PRESS_BOATS, PRESS_LIFE, PRESS_PER } from './marsh-press';

/** Out on the sawgrass prairie east of the boardwalk (as airboat.test.ts). */
const PRAIRIE = { x: 1840, z: -1300 };
const EAST = -Math.PI / 2;
const boat = (id: number, x: number, z: number, yaw = EAST) => ({ id, model: VehicleModel.Airboat, x, z, yaw });

describe('the sawgrass laid down by an airboat', () => {
  it('starts with nothing pressed and costs nothing', () => {
    const p = new MarshPress();
    p.update([], 1 / 60, PRAIRIE);
    expect(p.on.value).toBe(0);
    expect(p.points.every((v) => v.w === 0)).toBe(true);
    expect(p.bounds.every((b) => b.z < 0)).toBe(true);
  });

  it('lays the grass flat under her hull, bow to stern', () => {
    expect(gladeZoneAt(PRAIRIE.x, PRAIRIE.z)).toBe(GladeZone.Sawgrass);
    const p = new MarshPress();
    p.update([boat(1, PRAIRIE.x, PRAIRIE.z), { id: 2, model: VehicleModel.Rib, x: PRAIRIE.x, z: PRAIRIE.z, yaw: 0 }], 1 / 60, PRAIRIE);
    expect(p.on.value).toBe(1);
    const [bow, stern] = [p.points[0]!, p.points[1]!];
    // Heading east: the bow east of her middle, the stern west, both at full strength and wider than the hull.
    expect(bow.x).toBeGreaterThan(PRAIRIE.x);
    expect(stern.x).toBeLessThan(PRAIRIE.x);
    expect(bow.w).toBe(1);
    expect(stern.w).toBe(1);
    expect(bow.z).toBeGreaterThanOrEqual(AIRBOAT.halfWidth);
    expect(bow.x - stern.x + 2 * bow.z).toBeGreaterThanOrEqual(2 * AIRBOAT.halfLength - 1e-3);
    // The RIB presses nothing: the second slot stays empty.
    expect(p.bounds[1]!.z).toBeLessThan(0);
  });

  it('leaves a track behind her that stands up again within a few seconds', () => {
    const p = new MarshPress();
    const dt = 1 / 60;
    let x = PRAIRIE.x;
    for (let i = 0; i < 120; i++) {
      x += 15 * dt;
      p.update([boat(1, x, PRAIRIE.z)], dt, { x, z: PRAIRIE.z });
    }
    const track = p.points.slice(2, PRESS_PER);
    const laid = track.filter((v) => v.w > 0);
    expect(laid.length).toBeGreaterThanOrEqual(3);
    // Behind her, newest nearest, fading toward the tail.
    for (let i = 1; i < track.length; i++) expect(track[i]!.x).toBeLessThanOrEqual(track[i - 1]!.x);
    for (let i = 1; i < laid.length; i++) expect(laid[i]!.w).toBeLessThanOrEqual(laid[i - 1]!.w);
    expect(track[track.length - 1]!.w).toBe(0);
    expect(x - track[track.length - 1]!.x).toBeGreaterThan(15);
    expect(p.bounds[0]!.z).toBeGreaterThan(x - track[track.length - 1]!.x);
    // Stopped, the track she left stands back up, though the hull still presses what's under it.
    for (let i = 0; i < Math.ceil((PRESS_LIFE + 0.5) / dt); i++) p.update([boat(1, x, PRAIRIE.z)], dt, { x, z: PRAIRIE.z });
    expect(p.points.slice(2, PRESS_PER).every((v) => v.w === 0)).toBe(true);
    expect(p.points[0]!.w).toBe(1);
  });

  it('lays no track over open water, and starts afresh after a jump', () => {
    const p = new MarshPress();
    const dt = 1 / 60;
    let x = 0;
    for (let i = 0; i < 60; i++) p.update([boat(1, (x += 0.25), 0)], dt, { x, z: 0 });
    expect(p.points.slice(2, PRESS_PER).every((v) => v.w === 0)).toBe(true);
    p.update([boat(1, PRAIRIE.x, PRAIRIE.z)], dt, PRAIRIE);
    expect(p.points.slice(3, PRESS_PER).every((v) => v.w === 0)).toBe(true);
  });

  it('presses for the nearest airboats only, and lets go when they leave', () => {
    const p = new MarshPress();
    const boats = Array.from({ length: PRESS_BOATS + 1 }, (_, i) => boat(i + 1, PRAIRIE.x + i * 20, PRAIRIE.z));
    p.update(boats, 1 / 60, PRAIRIE);
    for (let s = 0; s < PRESS_BOATS; s++) expect(p.bounds[s]!.x).toBeCloseTo(PRAIRIE.x + s * 20);
    p.update([], 1 / 60, PRAIRIE);
    expect(p.on.value).toBe(0);
    p.dispose();
    expect(p.points.every((v) => v.w === 0)).toBe(true);
  });
});
