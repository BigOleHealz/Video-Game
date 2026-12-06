import { describe, expect, it } from 'vitest';
import { seabedY, WATER_LEVEL } from '../water';
import { CITY } from './city';
import { cayBankY } from './cay-bank';
import { SPUR_CREST_DEPTH, SPUR_RISE, spurLines, spurRelief, spurSection, TURTLE_REEF, TURTLE_SPUR_BOUNDS, TURTLE_SPURS, turtleSpurRelief } from './spur-groove';

describe("Turtle Rocks' spur-and-groove relief", () => {
  it('is the same every time (every client and the server raise the same seabed)', () => {
    expect(spurLines(TURTLE_REEF.x, TURTLE_REEF.z, TURTLE_REEF.spurs)).toEqual(TURTLE_SPURS);
    expect(turtleSpurRelief(2090, -390)).toBe(turtleSpurRelief(2090, -390));
  });

  it('runs each spur as one long ridge a metre or more high, broken only by the odd gap', () => {
    for (const sp of TURTLE_SPURS) {
      const len = Math.hypot(sp.b[0] - sp.a[0], sp.b[1] - sp.a[1]);
      let standing = 0;
      let samples = 0;
      let top = 0;
      for (let s = 4; s < len - 4; s += 0.5) {
        const sec = spurSection(sp, s);
        const h = spurRelief(TURTLE_SPURS, sec.x, sec.z);
        samples++;
        if (h > 0.6) standing++;
        top = Math.max(top, h);
      }
      expect(standing / samples, `spur ${sp.i}`).toBeGreaterThan(0.75);
      expect(top).toBeGreaterThan(1.2);
      expect(top).toBeLessThan(SPUR_RISE + 0.5);
    }
  });

  it('leaves narrow sand grooves between the spurs, with steep flanks down to them', () => {
    for (let k = 0; k + 1 < TURTLE_SPURS.length; k++) {
      const [p, q] = [TURTLE_SPURS[k]!, TURTLE_SPURS[k + 1]!];
      let open = 0;
      let samples = 0;
      for (let t = 0.25; t <= 0.75; t += 0.05) {
        const [x, z] = [(p.a[0] + (p.b[0] - p.a[0]) * t + q.a[0] + (q.b[0] - q.a[0]) * t) / 2, (p.a[1] + (p.b[1] - p.a[1]) * t + q.a[1] + (q.b[1] - q.a[1]) * t) / 2];
        samples++;
        if (spurRelief(TURTLE_SPURS, x, z) < 0.15) open++;
      }
      expect(open / samples).toBeGreaterThan(0.6);
    }
    // Across a spur: from crest to sand within a couple of metres of its edge.
    const sec = spurSection(TURTLE_SPURS[2]!, 15);
    const [dx, dz] = [TURTLE_SPURS[2]!.b[0] - TURTLE_SPURS[2]!.a[0], TURTLE_SPURS[2]!.b[1] - TURTLE_SPURS[2]!.a[1]];
    const l = Math.hypot(dx, dz);
    const at = (w: number) => spurRelief(TURTLE_SPURS, sec.x - (dz / l) * w, sec.z + (dx / l) * w);
    expect(at(0)).toBeGreaterThan(0.8);
    expect(at(sec.half * 0.6)).toBeGreaterThan(at(0) * 0.6);
    expect(at(sec.half + 1.6)).toBeLessThan(0.12);
  });

  it('keeps every crest at least SPUR_CREST_DEPTH under the surface, so swimmers pass over and boats float clear', () => {
    const b = TURTLE_SPUR_BOUNDS;
    let deepest = 0;
    for (let x = b.west; x <= b.east; x += 0.5) {
      for (let z = b.north; z <= b.south; z += 0.5) {
        const bank = WATER_LEVEL - cayBankY(x, z);
        expect(bank, `${x},${z}`).toBeGreaterThanOrEqual(SPUR_CREST_DEPTH - 1e-9);
        deepest = Math.max(deepest, bank);
        // The seabed everyone stands and floats on has the spurs in it.
        if (turtleSpurRelief(x, z) > 0.5) expect(seabedY(CITY.lands, x, z)).toBeGreaterThan(cayBankY(x, z) - 1e-9);
      }
    }
    // The grooves are snorkelling depth, not deep water.
    expect(deepest).toBeLessThan(9);
  });

  it('stays inside its box (nothing raised off the reef)', () => {
    const b = TURTLE_SPUR_BOUNDS;
    expect(turtleSpurRelief(b.west - 1, (b.north + b.south) / 2)).toBe(0);
    expect(turtleSpurRelief((b.west + b.east) / 2, b.south + 1)).toBe(0);
  });
});
