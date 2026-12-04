import { describe, expect, it } from 'vitest';
import { PHOTO_FOV_MAX, PHOTO_FOV_MIN, PHOTO_LEASH, PHOTO_ROLL_MAX, PhotoCamera, photoFileName, photoShouldEnd } from './photo-camera';

const idle = { forward: 0, right: 0, up: 0, fast: false, slow: false };
const start = (cam: PhotoCamera, over: Partial<{ x: number; y: number; z: number; yaw: number; pitch: number; fov: number }> = {}) =>
  cam.start({ x: 0, y: 5, z: 0, yaw: 0, pitch: 0, fov: 60, ...over }, { x: 0, y: 2, z: 0 });

describe('photo camera', () => {
  it('starts where the game camera was', () => {
    const cam = new PhotoCamera();
    start(cam, { x: 3, y: 4, z: -2, yaw: 1, pitch: 0.2, fov: 70 });
    expect([cam.x, cam.y, cam.z, cam.yaw, cam.pitch, cam.fov]).toEqual([3, 4, -2, 1, 0.2, 70]);
    expect(cam.roll).toBe(0);
  });

  it('flies forward along the view and sideways across it', () => {
    const cam = new PhotoCamera();
    start(cam);
    for (let i = 0; i < 60; i++) cam.step(1 / 60, { ...idle, forward: 1 });
    // Yaw 0 looks down -Z.
    expect(cam.z).toBeLessThan(-3);
    expect(Math.abs(cam.x)).toBeLessThan(1e-9);
    const b = new PhotoCamera();
    start(b);
    for (let i = 0; i < 60; i++) b.step(1 / 60, { ...idle, right: 1 });
    expect(b.x).toBeGreaterThan(3);
    expect(Math.abs(b.z)).toBeLessThan(1e-9);
  });

  it('forward follows the pitch, so looking up and pushing forward climbs', () => {
    const cam = new PhotoCamera();
    start(cam, { pitch: 0.8 });
    for (let i = 0; i < 60; i++) cam.step(1 / 60, { ...idle, forward: 1 });
    expect(cam.y).toBeGreaterThan(5 + 2);
  });

  it('a diagonal is no faster than a straight line', () => {
    const a = new PhotoCamera();
    const b = new PhotoCamera();
    start(a);
    start(b);
    for (let i = 0; i < 30; i++) {
      a.step(1 / 60, { ...idle, forward: 1 });
      b.step(1 / 60, { ...idle, forward: 1, right: 1 });
    }
    expect(Math.hypot(b.x, b.z)).toBeCloseTo(Math.hypot(a.x, a.z), 5);
  });

  it('fast is quicker and slow is slower', () => {
    const run = (extra: Partial<typeof idle>): number => {
      const c = new PhotoCamera();
      start(c);
      for (let i = 0; i < 30; i++) c.step(1 / 60, { ...idle, forward: 1, ...extra });
      return -c.z;
    };
    expect(run({ fast: true })).toBeGreaterThan(run({}) * 3);
    expect(run({ slow: true })).toBeLessThan(run({}) / 3);
  });

  it('stays on its leash, sideways and up and down', () => {
    const cam = new PhotoCamera();
    start(cam);
    for (let i = 0; i < 600; i++) cam.step(1 / 30, { ...idle, forward: 1, up: 1, fast: true });
    expect(Math.hypot(cam.x - 0, cam.z - 0)).toBeLessThanOrEqual(PHOTO_LEASH + 1e-9);
    expect(cam.y).toBeLessThanOrEqual(2 + PHOTO_LEASH + 1e-9);
    for (let i = 0; i < 600; i++) cam.step(1 / 30, { ...idle, up: -1, fast: true });
    expect(cam.y).toBeGreaterThanOrEqual(2 - PHOTO_LEASH - 1e-9);
  });

  it('a camera that starts outside the leash is pulled in', () => {
    const cam = new PhotoCamera();
    cam.start({ x: 200, y: 5, z: 0, yaw: 0, pitch: 0, fov: 60 }, { x: 0, y: 2, z: 0 });
    expect(cam.x).toBeCloseTo(PHOTO_LEASH);
  });

  it('glides to a stop rather than halting', () => {
    const cam = new PhotoCamera();
    start(cam);
    for (let i = 0; i < 60; i++) cam.step(1 / 60, { ...idle, forward: 1 });
    const z = cam.z;
    cam.step(1 / 60, idle);
    expect(cam.z).toBeLessThan(z);
    for (let i = 0; i < 120; i++) cam.step(1 / 60, idle);
    const rest = cam.z;
    cam.step(1 / 60, idle);
    expect(Math.abs(cam.z - rest)).toBeLessThan(1e-4);
  });

  it('looks, with the pitch held short of straight up and the look slower when zoomed in', () => {
    const cam = new PhotoCamera();
    start(cam);
    cam.look(0.1, 0);
    expect(cam.yaw).toBeCloseTo(-0.1);
    cam.look(0, -100);
    expect(cam.pitch).toBeLessThan(Math.PI / 2);
    expect(cam.pitch).toBeGreaterThan(1.4);
    const zoomed = new PhotoCamera();
    start(zoomed, { fov: 15 });
    zoomed.look(0.1, 0);
    expect(Math.abs(zoomed.yaw)).toBeLessThan(0.05);
  });

  it('keeps the field of view and the roll in range', () => {
    const cam = new PhotoCamera();
    start(cam);
    cam.zoom(0.0001);
    expect(cam.fov).toBe(PHOTO_FOV_MIN);
    cam.zoom(1e6);
    expect(cam.fov).toBe(PHOTO_FOV_MAX);
    cam.zoom(-2);
    cam.zoom(Number.NaN);
    expect(cam.fov).toBe(PHOTO_FOV_MAX);
    cam.setRoll(5);
    expect(cam.roll).toBe(PHOTO_ROLL_MAX);
    cam.setRoll(-5);
    expect(cam.roll).toBe(-PHOTO_ROLL_MAX);
  });

  it('names the file by the local time', () => {
    expect(photoFileName(new Date(2026, 11, 4, 5, 13, 9))).toBe('game-photo-20261204-051309.png');
  });
});

describe('photo mode ends when the player is hurt', () => {
  it('on damage, death or no body, but not on healing', () => {
    expect(photoShouldEnd(100, 100)).toBe(false);
    expect(photoShouldEnd(120, 100)).toBe(false);
    expect(photoShouldEnd(99, 100)).toBe(true);
    expect(photoShouldEnd(0, 100)).toBe(true);
    expect(photoShouldEnd(undefined, 100)).toBe(true);
    // Rounding in the snapshot's health byte is not a hit.
    expect(photoShouldEnd(99.995, 100)).toBe(false);
  });
});
