import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE } from './world/military';
import { CAVE_SITE } from './sea-caves';
import { DEBRIS_SITE } from './debris-field';
import { onLandOrWall, seabedY, inBay, WATER_LEVEL } from './water';
import {
  ESCAPE_AT, FIGHT_AT, FIGHT_EVERY, FIGHT_FOR, GIANT_SQUID, HUMPBACK, HUMPBACK_COUNT, HUMPBACK_CYCLE, SPERM_CYCLE, SPERM_WHALE,
  fightOutcome, fightSite, giantSquidPose, spermHeadReach, squidFight, whaleToBody, whaleToWorld, humpbackBreach, humpbackPose, newWhalePose, nextFight, spermCycle, spermWhalePose, type WhalePose,
} from './whales';

const lands = CITY_WITH_BASE.lands;
const animals: [string, (t: number, out: WhalePose) => WhalePose][] = [
  ...Array.from({ length: HUMPBACK_COUNT }, (_, i) => [`humpback ${i}`, (t: number, o: WhalePose) => humpbackPose(i, t, o)] as [string, (t: number, out: WhalePose) => WhalePose]),
  ['sperm whale', (t, o) => spermWhalePose(t, o)],
  ['giant squid', (t, o) => giantSquidPose(t, o)],
];
/** Two of the bull's cycles either side of a fight, so every leg is sampled. */
const firstFight = nextFight(0);
const span = [firstFight - SPERM_CYCLE.period, firstFight + SPERM_CYCLE.period] as const;

describe('whales and the giant squid', () => {
  it('are life size', () => {
    expect(HUMPBACK.length).toBeGreaterThanOrEqual(12);
    expect(HUMPBACK.length).toBeLessThanOrEqual(16);
    expect(SPERM_WHALE.length).toBeGreaterThanOrEqual(14);
    expect(SPERM_WHALE.length).toBeLessThanOrEqual(18);
    expect(GIANT_SQUID.length).toBeGreaterThanOrEqual(SPERM_WHALE.length);
    expect(GIANT_SQUID.length).toBeLessThanOrEqual(SPERM_WHALE.length * 1.6);
  });

  it('keep to deep open water: off the land and the walls, over the floor, clear of the ship channel, the caves and the debris field', () => {
    const p = newWhalePose();
    for (const [name, pose] of animals) {
      for (let t = span[0]; t < span[1]; t += 2) {
        pose(t, p);
        if (!p.present) continue;
        const where = `${name} at ${t}`;
        expect(inBay(p.x, p.z, 20), where).toBe(true);
        expect(onLandOrWall(lands, p.x, p.z, 40), where).toBe(false);
        const floor = seabedY(lands, p.x, p.z);
        expect(floor, where).toBeLessThan(WATER_LEVEL - 30);
        expect(p.y - floor, where).toBeGreaterThan(6);
        expect(p.x > 2350 && p.x < 2650, where).toBe(false);
        expect(Math.hypot(p.x - CAVE_SITE.x, p.z - CAVE_SITE.z), where).toBeGreaterThan(150);
        expect(Math.hypot(p.x - DEBRIS_SITE.x, p.z - DEBRIS_SITE.z), where).toBeGreaterThan(110);
      }
    }
  });

  it('move smoothly: no jumps, no snapping round (a breach and the squid jetting away are the fastest things)', () => {
    const a = newWhalePose();
    const b = newWhalePose();
    for (const [name, pose] of animals) {
      for (let t = span[0]; t < span[1]; t += 0.25) {
        pose(t, a);
        pose(t + 0.25, b);
        if (!a.present || !b.present) continue;
        const d = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
        expect(d, `${name} at ${t}`).toBeLessThan(4.5);
        const turn = Math.abs(((b.yaw - a.yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI);
        expect(turn, `${name} turning at ${t}`).toBeLessThan(0.5);
      }
    }
  });

  it('breathe: they surface and blow, then sound for minutes', () => {
    const p = newWhalePose();
    let blows = 0;
    let deep = 0;
    for (let t = 0; t < HUMPBACK_CYCLE.period; t += 0.5) {
      humpbackPose(0, t, p);
      if (p.blow > 0.5) blows++;
      if (p.y < WATER_LEVEL - 12) deep += 0.5;
    }
    expect(blows).toBeGreaterThan(2);
    expect(deep).toBeGreaterThan(150);
    let spermBlows = 0;
    for (let t = 0; t < SPERM_CYCLE.period; t += 0.5) if (spermWhalePose(t, p).blow > 0.5) spermBlows++;
    expect(spermBlows).toBeGreaterThan(5);
  });

  it('some humpback surface spells end in a breach that throws it clear of the water', () => {
    const p = newWhalePose();
    let breaches = 0;
    let highest = -Infinity;
    for (let cycle = 0; cycle < 20; cycle++) {
      if (humpbackBreach(cycle, 52) === null) continue;
      breaches++;
      for (let t = cycle * HUMPBACK_CYCLE.period + 40; t < cycle * HUMPBACK_CYCLE.period + 62; t += 0.1) highest = Math.max(highest, humpbackPose(0, t, p).y);
    }
    expect(breaches).toBeGreaterThan(3);
    expect(breaches).toBeLessThan(15);
    expect(highest).toBeGreaterThan(WATER_LEVEL + 1);
  });

  it('fight about once an hour, always at the same place, with the squid on his head', () => {
    const starts: number[] = [];
    for (let t = 0; t < 4 * 3600; ) {
      const s = nextFight(t);
      starts.push(s);
      t = s + FIGHT_FOR + 1;
    }
    const gaps = starts.slice(1).map((s, i) => s - starts[i]!);
    for (const g of gaps) expect(g).toBe(FIGHT_EVERY * SPERM_CYCLE.period);
    expect(FIGHT_EVERY * SPERM_CYCLE.period).toBeGreaterThan(40 * 60);
    expect(spermCycle(starts[0]! + 1).fight).toBe(true);
    expect(spermCycle(starts[0]! - FIGHT_AT + 1).u).toBeLessThan(2);
    const site = fightSite();
    const w = newWhalePose();
    const q = newWhalePose();
    for (const s of starts.slice(0, 3)) {
      spermWhalePose(s, w);
      expect(Math.hypot(w.x - site.x, w.z - site.z)).toBeLessThan(3);
      for (let f = 14; f < 58; f += 1) {
        spermWhalePose(s + f, w);
        giantSquidPose(s + f, q);
        expect(q.present).toBe(true);
        expect(q.fight).toBeGreaterThan(0.5);
        expect(w.fight).toBeGreaterThan(0.3);
        // Its centre within a body or so of his head.
        const head = [w.x - Math.sin(w.yaw) * Math.cos(w.pitch) * SPERM_WHALE.length * 0.45, w.z - Math.cos(w.yaw) * Math.cos(w.pitch) * SPERM_WHALE.length * 0.45];
        expect(Math.hypot(q.x - head[0]!, q.z - head[1]!)).toBeLessThan(GIANT_SQUID.length);
      }
    }
    // Both endings happen.
    const outcomes = new Set(Array.from({ length: 12 }, (_, k) => fightOutcome(firstFight + k * FIGHT_EVERY * SPERM_CYCLE.period)));
    expect(outcomes.size).toBe(2);
  });

  it('the squid is rare: about for a spell before each fight, gone the rest of the hour', () => {
    const p = newWhalePose();
    let present = 0;
    const hour = FIGHT_EVERY * SPERM_CYCLE.period;
    for (let t = firstFight + 200; t < firstFight + 200 + hour; t += 2) if (giantSquidPose(t, p).present) present += 2;
    expect(present).toBeGreaterThan(5 * 60);
    expect(present).toBeLessThan(hour / 3);
  });

  it('a squid that escapes jets well away from him', () => {
    let start = firstFight;
    while (fightOutcome(start) !== 'escape') start += FIGHT_EVERY * SPERM_CYCLE.period;
    const w = spermWhalePose(start + ESCAPE_AT + 12);
    const q = giantSquidPose(start + ESCAPE_AT + 12);
    expect(Math.hypot(q.x - w.x, q.y - w.y, q.z - w.z)).toBeGreaterThan(40);
  });

  it('turns body-frame vectors into the world and back', () => {
    for (const [p, y, r] of [[0.3, 1.2, -0.4], [-0.9, 4, 2.1], [0, 0, 0]] as const) {
      const w = whaleToWorld(1, 2, 3, p, y, r);
      const b = whaleToBody(w[0], w[1], w[2], p, y, r);
      expect(b[0]).toBeCloseTo(1, 9);
      expect(b[1]).toBeCloseTo(2, 9);
      expect(b[2]).toBeCloseTo(3, 9);
    }
  });

  it('knows the sperm whale head: a blunt box, taller than it is wide, not there off his nose', () => {
    const z = -SPERM_WHALE.length / 2 + 3;
    const side = spermHeadReach(z, 0);
    const top = spermHeadReach(z, Math.PI / 2);
    expect(side).toBeGreaterThan(0.6);
    expect(side).toBeLessThan(2);
    expect(top).toBeGreaterThan(side);
    expect(spermHeadReach(-SPERM_WHALE.length / 2 - 1, 0)).toBe(0);
  });

  it('the squid lies along his flank in the fight without sinking into his head', () => {
    const start = nextFight(firstFight);
    const w = newWhalePose();
    const q = newWhalePose();
    for (let f = 14; f < 58; f += 2.3) {
      spermWhalePose(start + f, w);
      giantSquidPose(start + f, q);
      expect(squidFight(start + f).grip).toBeGreaterThan(0.4);
      const dir = [-Math.sin(q.yaw) * Math.cos(q.pitch), Math.sin(q.pitch), -Math.cos(q.yaw) * Math.cos(q.pitch)];
      // From where its arms leave its head back along the mantle to its tip (the mantle is ~0.24 m in radius).
      for (let d = 0; d <= GIANT_SQUID.body; d += 0.25) {
        const b = whaleToBody(q.x + dir[0]! * d - w.x, q.y + dir[1]! * d - w.y, q.z + dir[2]! * d - w.z, w.pitch, w.yaw, w.roll);
        const gap = Math.hypot(b[0], b[1]) - spermHeadReach(b[2], Math.atan2(b[1], b[0]));
        expect(gap).toBeGreaterThan(d < 0.3 ? 0.1 : 0.2);
      }
    }
  });
});

