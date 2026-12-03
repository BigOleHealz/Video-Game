import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { mantaLoop, RAYS, RayKind, rayPose, seaRays } from './sea-rays';
import { insideWreck } from './shipwreck';
import { onLandOrWall, seabedY, WATER_LEVEL } from './water';

const lands = CITY_WITH_BASE.lands;
const rays = seaRays(lands);

describe('sea rays', () => {
  it('places every kind, the same way each time', () => {
    const count = (k: RayKind) => rays.filter((r) => r.kind === k).length;
    expect(count(RayKind.Manta)).toBe(3);
    expect(count(RayKind.EagleRay)).toBeGreaterThanOrEqual(9);
    expect(count(RayKind.Stingray)).toBeGreaterThanOrEqual(10);
    expect(seaRays(lands)).toEqual(rays);
    for (const r of RAYS) expect(r.spearable).toBe(false);
  });

  it('sizes mantas as the giants they are: wingspans of 4.5 to 6.5 m, no two alike', () => {
    const spans = rays.filter((r) => r.kind === RayKind.Manta).map((r) => RAYS[RayKind.Manta]!.width * r.scale);
    for (const w of spans) {
      expect(w).toBeGreaterThanOrEqual(4.5);
      expect(w).toBeLessThanOrEqual(6.5);
    }
    expect(new Set(spans.map((w) => w.toFixed(2))).size).toBe(spans.length);
  });

  it('keeps every ray in open water for ten minutes: under the surface, over the sand, out of the wreck and off the land', () => {
    for (const r of rays) {
      const half = (RAYS[r.kind]!.width * r.scale) / 2;
      for (let t = 0; t < 600; t += 0.5) {
        const p = rayPose(r, t);
        const name = `${RAYS[r.kind]!.name} at ${t}s (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)})`;
        // Wingtips stay under the surface even banked.
        expect(p.y + half * Math.abs(Math.sin(p.roll)) + 0.3, name).toBeLessThan(WATER_LEVEL);
        expect(p.y, name).toBeGreaterThan(seabedY(lands, p.x, p.z) + (r.kind === RayKind.Stingray ? 0.03 : r.kind === RayKind.Manta ? 2.5 : 1.2));
        expect(onLandOrWall(lands, p.x, p.z, 1), name).toBe(false);
        expect(insideWreck(p.x, p.y, p.z), name).toBe(false);
      }
    }
  });

  it('lets a manta somersault now and then, the whole loop under water', () => {
    const m = rays.find((r) => r.kind === RayKind.Manta)!;
    let flipped = false;
    for (let t = 0; t < 200; t += 0.25) {
      const p = rayPose(m, t);
      if (p.pitch > Math.PI) flipped = true;
      expect(p.y).toBeLessThan(WATER_LEVEL - 1);
    }
    expect(flipped).toBe(true);
    for (const r of rays.filter((a) => a.kind === RayKind.Manta)) expect(r.y + 2 * mantaLoop(r)).toBeLessThan(WATER_LEVEL - 1.5);
  });

  it('moves smoothly: no jumps in place or heading from one frame to the next', () => {
    for (const r of rays) {
      let last = rayPose(r, 0);
      for (let t = 1 / 30; t < 240; t += 1 / 30) {
        const p = rayPose(r, t);
        expect(Math.hypot(p.x - last.x, p.y - last.y, p.z - last.z)).toBeLessThan(0.25);
        const dyaw = Math.atan2(Math.sin(p.yaw - last.yaw), Math.cos(p.yaw - last.yaw));
        expect(Math.abs(dyaw)).toBeLessThan(0.1);
        last = { ...p };
      }
    }
  });

  it('lays stingrays in the sand most of the time and glides them between their spots', () => {
    const s = rays.filter((r) => r.kind === RayKind.Stingray);
    let resting = 0;
    let gliding = 0;
    for (const r of s) {
      for (let t = 0; t < 300; t += 1) {
        const p = rayPose(r, t);
        if (p.beat < 0.1) resting++;
        else gliding++;
      }
    }
    expect(resting).toBeGreaterThan(gliding * 2);
    expect(gliding).toBeGreaterThan(0);
  });
});
