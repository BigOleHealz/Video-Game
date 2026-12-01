import { describe, expect, it } from 'vitest';
import { aimedZone, ELBOW_Y, HEAD_Y, HIT_ZONES, HitZone, hitZone, KNEE_Y, severs, swordCut, zonePoint, type HitZone as Zone } from './combat';

describe('hit zones', () => {
  // Facing -Z (yaw 0): their right is +X.
  const t = { id: 1, x: 10, y: 0, z: 5, yaw: 0 };

  it('reads head, torso, arms and legs off the hit point against the facing', () => {
    expect(hitZone(t, 10, HEAD_Y, 5, true)).toBe(HitZone.Head);
    expect(hitZone(t, 10.05, 1.3, 5, false)).toBe(HitZone.Torso);
    expect(hitZone(t, 10.3, 1.3, 5, false)).toBe(HitZone.RUpperArm);
    expect(hitZone(t, 9.7, 1.3, 5, false)).toBe(HitZone.LUpperArm);
    expect(hitZone(t, 10.3, ELBOW_Y - 0.1, 5, false)).toBe(HitZone.RForearm);
    expect(hitZone(t, 9.9, 0.7, 5, false)).toBe(HitZone.LThigh);
    expect(hitZone(t, 10.1, KNEE_Y - 0.1, 5, false)).toBe(HitZone.RCalf);
  });

  it('turns with the body: facing the other way swaps the sides', () => {
    expect(hitZone({ ...t, yaw: Math.PI }, 10.3, 1.3, 5, false)).toBe(HitZone.LUpperArm);
  });

  it('without a facing, assumes they face the shooter', () => {
    // Shot along -Z (shooter to the +Z side, target facing +Z toward them): +X is their left.
    const noYaw = { id: 1, x: 10, y: 0, z: 5 };
    expect(hitZone(noYaw, 10.3, 1.3, 5, false, { dx: 0, dz: -1 })).toBe(HitZone.LUpperArm);
  });

  it('prone bodies lie along their facing (arms ahead, legs behind); crouched ones scale the heights down', () => {
    // Facing -Z: ahead is -Z, their right +X.
    const prone = { ...t, stance: 2 };
    expect(hitZone(prone, 10, 0.2, 5, false)).toBe(HitZone.Torso);
    expect(hitZone(prone, 10.1, 0.2, 5 - 0.5, false)).toBe(HitZone.RForearm);
    expect(hitZone(prone, 9.9, 0.2, 5 - 0.35, false)).toBe(HitZone.LUpperArm);
    expect(hitZone(prone, 9.9, 0.2, 5 + 0.3, false)).toBe(HitZone.LThigh);
    expect(hitZone(prone, 10.1, 0.2, 5 + 0.7, false)).toBe(HitZone.RCalf);
    expect(hitZone({ ...t, stance: 1 }, 10.01, 0.2, 5, false)).toBe(HitZone.RCalf);
    expect(hitZone({ ...t, stance: 1 }, 10.01, 0.5, 5, false)).toBe(HitZone.RThigh);
  });

  it('everything but the torso comes off on a kill', () => {
    expect(severs(HitZone.Torso)).toBe(false);
    for (const z of [HitZone.Head, HitZone.LCalf, HitZone.RUpperArm]) expect(severs(z)).toBe(true);
  });

  it('sword cuts are the same for everyone and take heads about half the time', () => {
    expect(swordCut(3, 1004, 500)).toBe(swordCut(3, 1004, 500));
    let heads = 0;
    for (let tick = 0; tick < 400; tick++) {
      const z = swordCut(3, 1004, tick);
      expect(z).not.toBe(HitZone.Torso);
      if (z === HitZone.Head) heads++;
    }
    expect(heads).toBeGreaterThan(120);
    expect(heads).toBeLessThan(280);
  });

  it('an aimed point reads back as its zone, standing, crouched, prone and turned', () => {
    for (const stance of [undefined, 1, 2]) {
      for (const yaw of [0, 1.1, -2.5]) {
        const body = stance === undefined ? { id: 1, x: 3, y: 0.5, z: -4, yaw } : { id: 1, x: 3, y: 0.5, z: -4, yaw, stance };
        for (let zone = 0 as Zone; zone < HIT_ZONES; zone++) {
          const [x, y, z] = zonePoint(body, zone);
          expect(hitZone(body, x, y, z, zone === HitZone.Head)).toBe(zone);
        }
      }
    }
  });

  it('NPC rounds land mostly on the torso, often on a limb, sometimes the head, the same every time', () => {
    const seen = new Map<HitZone, number>();
    for (let tick = 0; tick < 2000; tick++) {
      const zone = aimedZone(5003, 2, tick);
      seen.set(zone, (seen.get(zone) ?? 0) + 1);
    }
    expect(seen.size).toBe(HIT_ZONES);
    expect(seen.get(HitZone.Torso)!).toBeGreaterThan(500);
    expect(seen.get(HitZone.Head)!).toBeGreaterThan(120);
    expect(seen.get(HitZone.Head)!).toBeLessThan(400);
    expect(aimedZone(5003, 2, 77)).toBe(aimedZone(5003, 2, 77));
  });
});
