import { beforeAll, describe, expect, it } from 'vitest';
import { TICK_DT } from '../constants';
import { initPhysics } from '../physics';
import { Simulation } from '../sim';
import { CITY } from './city';
import { isleField, isleFieldAt } from '../viaduct-physics';
import { CAY_ISLES, CAYS, MANGROVE_KEY, PALM_CAY } from './cays';
import { cayScrubDrag, cayScrubPlan, prepareCayScrub, SCRUB_DRAG, scrubFootprint } from './cay-scrub';

beforeAll(() => initPhysics());

describe("the keys' scrub", () => {
  prepareCayScrub();

  it('plans the thickets the client drew before the plan moved to shared (Medium and High unchanged)', () => {
    // Taken from the client's floraPlan before the move (step 2.5 after Palm Cay pass 3, the medium cover).
    const palm = cayScrubPlan(PALM_CAY).scrub;
    expect(palm.length).toBe(6705);
    expect(palm[0]).toEqual({ x: 933.5125772180991, y: 1.1910838956675909, z: -419.7246584452315, yaw: 1.9547104742458474, scale: 0.5550124162225922, kind: 3, tint: 0.4786160800687751 });
    expect(palm[3352]).toEqual({ x: 1190.3649997321563, y: 1.1205714795795687, z: -202.3431499544041, yaw: 4.556140336961524, scale: 0.9065110385045408, kind: 1, tint: 0.04259250218116445 });
    const mangrove = cayScrubPlan(MANGROVE_KEY).scrub;
    expect(mangrove.length).toBe(1204);
    expect(mangrove.at(-1)).toEqual({ x: 1829.0682916561864, y: 1.1790861696957136, z: -294.16267774849894, yaw: 2.5550907241845557, scale: 0.561693974603656, kind: 1, tint: 0.5470641960525416 });
  });

  it('leaves the world off the keys alone', () => {
    for (const [x, z] of [[0, 0], [500, -300], [-800, 900], [1500, -350], [2500, -250], [1000, 2000]] as const) {
      for (const y of [-0.9, 0, 1.5]) expect(cayScrubDrag(x, z, y)).toBe(1);
    }
  });

  it('leaves the trails and the landings clear', () => {
    for (const c of CAYS) {
      for (let a = 0; a < 12; a++) {
        const [x, z] = [c.landing.x + Math.cos(a) * 8, c.landing.z + Math.sin(a) * 8];
        for (const y of [0, 1, 2]) expect(cayScrubDrag(x, z, y), `${c.id} landing`).toBe(1);
      }
      for (const t of c.trails) {
        for (let i = 1; i < t.points.length; i++) {
          const [ax, az] = t.points[i - 1]!;
          const [bx, bz] = t.points[i]!;
          for (let s = 0; s <= 1; s += 0.1) {
            const [x, z] = [ax + (bx - ax) * s, az + (bz - az) * s];
            for (const y of [0, 1, 2, 3]) expect(cayScrubDrag(x, z, y), `${c.id} ${t.id}`).toBe(1);
          }
        }
      }
    }
  });

  it("slows a walker in a thicket's heart, easing out to its edge, and not one jumping over it", () => {
    for (const c of CAYS) {
      const scrub = cayScrubPlan(c).scrub;
      for (const p of [scrub[0]!, scrub[Math.floor(scrub.length / 2)]!, scrub.at(-1)!]) {
        const { r, h } = scrubFootprint(c, p);
        expect(r).toBeGreaterThan(0.6);
        expect(h).toBeGreaterThan(0.6);
        const centre = cayScrubDrag(p.x, p.z, p.y + 0.05);
        expect(centre).toBeLessThan(0.7);
        expect(centre).toBeGreaterThanOrEqual(SCRUB_DRAG);
        // Easing out: never faster nearer the heart, along a line straight out (another thicket may take over).
        const mid = cayScrubDrag(p.x + r * 0.6, p.z, p.y + 0.05);
        expect(mid).toBeGreaterThanOrEqual(centre);
        // Over the tops of every thicket standing here (a jump, the jetpack) nothing holds anyone back.
        const top = Math.max(...scrub.filter((q) => Math.hypot(q.x - p.x, q.z - p.z) < scrubFootprint(c, q).r).map((q) => q.y + scrubFootprint(c, q).h));
        expect(top).toBeGreaterThanOrEqual(p.y + h);
        expect(cayScrubDrag(p.x, p.z, top + 0.05)).toBe(1);
        expect(cayScrubDrag(p.x, p.z, p.y + 4)).toBe(1);
      }
    }
  });

  it('takes the strongest thicket where they overlap, never a product of them', () => {
    let slowed = 0;
    const c = PALM_CAY;
    for (const p of cayScrubPlan(c).scrub.slice(0, 400)) {
      for (let a = 0; a < 8; a++) {
        const v = cayScrubDrag(p.x + Math.cos(a) * 1.1, p.z + Math.sin(a) * 1.1, p.y + 0.1);
        expect(v).toBeGreaterThanOrEqual(SCRUB_DRAG);
        expect(v).toBeLessThanOrEqual(1);
        if (v < 1) slowed++;
      }
    }
    expect(slowed).toBeGreaterThan(400);
  });

  it('is the same every time', () => {
    const at = (s: number) => [1100 + (s % 97) * 2.3, 0.5 + (s % 7) * 0.3, -420 + (s % 89) * 1.9] as const;
    const a = Array.from({ length: 500 }, (_, s) => cayScrubDrag(at(s)[0], at(s)[2], at(s)[1]));
    const b = Array.from({ length: 500 }, (_, s) => cayScrubDrag(at(s)[0], at(s)[2], at(s)[1]));
    expect(a).toEqual(b);
    expect(a.some((v) => v < 1)).toBe(true);
  });

  it('holds back a walker pushing through a thicket, through the sim (server and prediction alike)', () => {
    // A thicket on Palm Cay whose heart runs a metre and more east (the walk below stays in it).
    const c = PALM_CAY;
    const p = cayScrubPlan(c).scrub.find((q) => [0, 0.5, 1, 1.5].every((dx) => cayScrubDrag(q.x + dx, q.z, q.y + 0.05) < 0.7))!;
    expect(p).toBeDefined();
    const walk = (x: number, z: number) => {
      const sim = new Simulation(CITY);
      const y = isleFieldAt(isleField(CAY_ISLES[0]!), x, z)!;
      sim.setPlayer(1, { x, y, z, vx: 0, vz: 0, yaw: 0, vehicle: 0 });
      // yaw 0: moveX +1 is east.
      for (let seq = 1; seq <= 8; seq++) sim.applyInput(1, { seq, moveX: 1, moveZ: 0, yaw: 0, buttons: 0 }, TICK_DT);
      const q = sim.players.get(1)!;
      const out = { walked: q.x - x, drag: cayScrubDrag(q.x, q.z, q.y) };
      sim.dispose();
      return out;
    };
    const thicket = walk(p.x, p.z);
    expect(thicket.drag).toBeLessThan(0.75);
    // The same walk from the landing's clearing.
    const open = walk(c.landing.x, c.landing.z);
    expect(open.drag).toBe(1);
    expect(thicket.walked).toBeGreaterThan(0.1);
    expect(thicket.walked).toBeLessThan(open.walked * 0.8);
  });
});
