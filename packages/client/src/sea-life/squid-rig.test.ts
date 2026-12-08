import { describe, expect, it } from 'vitest';
import { GIANT_SQUID, giantSquidPose, newWhalePose, nextFight, SPERM_WHALE, spermHeadReach, spermWhalePose, squidFight, whaleToBody } from '@game/shared';
import { armRadius, newChains, poseArms, SQUID_ARMS } from './squid-rig';

describe('giant squid arms (bone chains)', () => {
  const start = nextFight(20000);

  it('has eight arms and two much longer tentacles, the whole squid as long as GIANT_SQUID.length', () => {
    const arms = SQUID_ARMS.filter((a) => !a.tentacle);
    const tentacles = SQUID_ARMS.filter((a) => a.tentacle);
    expect(arms).toHaveLength(8);
    expect(tentacles).toHaveLength(2);
    for (const t of tentacles) expect(t.length).toBeGreaterThan(2.5 * Math.max(...arms.map((a) => a.length)));
    expect(GIANT_SQUID.body + tentacles[0]!.length).toBeCloseTo(GIANT_SQUID.length, 5);
    // The club swells past the stalk.
    const t = tentacles[0]!;
    expect(armRadius(t, 0.9)).toBeGreaterThan(armRadius(t, 0.6) * 1.5);
  });

  it('keeps every bone length as it bends (no stretching)', () => {
    const q = giantSquidPose(start - 60);
    const chains = newChains();
    poseArms(q, { clock: 37, swim: 0.05, fight: 0, grip: 0, whale: null }, chains);
    SQUID_ARMS.forEach((a, i) => {
      const p = chains[i]!.p;
      for (let j = 0; j < a.bones; j++) {
        const d = Math.hypot(p[j * 3 + 3]! - p[j * 3]!, p[j * 3 + 4]! - p[j * 3 + 1]!, p[j * 3 + 5]! - p[j * 3 + 2]!);
        expect(d).toBeCloseTo(a.length / a.bones, 3);
      }
    });
  });

  it('wraps his head in the fight, on his skin and never inside him', () => {
    const chains = newChains();
    for (let f = 14; f < 58; f += 3.7) {
      const t = start + f;
      const w = spermWhalePose(t, newWhalePose());
      const q = giantSquidPose(t, newWhalePose());
      poseArms(q, { clock: t % 1000, swim: 0.05, fight: q.fight, grip: squidFight(t).grip, whale: w }, chains);
      let onSkin = 0;
      let rings = 0;
      SQUID_ARMS.forEach((a, i) => {
        const p = chains[i]!.p;
        for (let j = 0; j <= a.bones; j++) {
          const b = whaleToBody(p[j * 3]! - w.x, p[j * 3 + 1]! - w.y, p[j * 3 + 2]! - w.z, w.pitch, w.yaw, w.roll);
          if (b[2] < -SPERM_WHALE.length / 2) continue;
          const skin = spermHeadReach(b[2], Math.atan2(b[1], b[0]));
          const gap = Math.hypot(b[0], b[1]) - skin;
          expect(gap).toBeGreaterThan(armRadius(a, j / a.bones) * 0.8);
          rings++;
          if (gap < 0.25) onSkin++;
        }
      });
      // Most of the arms' length lies on him.
      expect(onSkin / rings).toBeGreaterThan(0.6);
    }
  });

  it('writhes: the arms move from moment to moment', () => {
    const q = giantSquidPose(start - 60);
    const a = newChains();
    const b = newChains();
    poseArms(q, { clock: 10, swim: 0.05, fight: 0, grip: 0, whale: null }, a);
    poseArms(q, { clock: 13, swim: 0.05, fight: 0, grip: 0, whale: null }, b);
    const tip = (c: ReturnType<typeof newChains>, i: number): number[] => Array.from(c[i]!.p.subarray(SQUID_ARMS[i]!.bones * 3));
    const moved = Math.hypot(...tip(a, 2).map((v, k) => v - tip(b, 2)[k]!));
    expect(moved).toBeGreaterThan(0.1);
  });
});
