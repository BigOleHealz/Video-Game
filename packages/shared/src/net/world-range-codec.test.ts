import { describe, expect, it } from 'vitest';
import { decode, encode, MessageType } from './codec';
import type { SmuggleStateMessage } from './smuggle-codec';
import type { BountyStateMessage } from './bounty-codec';
import { toCell } from './bounty-codec';
import { BOUNTY_CELL } from '../bounty';
import { MIAMI_SEA } from '../world/miami/frame';

// The world spans the original map and the bay (south to z 520) and, north of it, real Miami's sea, plus ~300 m of
// sea wall and aircraft margin. The last corner is the far north the cut segments toward Fort Lauderdale may reach
// (docs/miami/ARCHITECTURE.md section 3: nothing ever passes 32768).
const M = 300;
const CORNERS: [number, number][] = [
  [MIAMI_SEA.west, MIAMI_SEA.north], [MIAMI_SEA.east, MIAMI_SEA.south],
  [MIAMI_SEA.west - M, MIAMI_SEA.north - M], [MIAMI_SEA.east + M, 520 + M],
  [7000, -32000],
];

describe('world coordinates past the old map', () => {
  it('smuggling state keeps zone, plane pass and package x/z', () => {
    for (const [x, z] of CORNERS) {
      const m: SmuggleStateMessage = {
        type: MessageType.SmuggleState, round: 3, phase: 1, zone: { x, z }, buyer: 2, warned: 100,
        pass: { x, z, yaw: 0, start: 200 }, stash: 0,
        packages: [{ id: 1, x, z, y: 1.5, release: 210, land: 260, sinker: false }],
        carriers: [{ id: 4, count: 1 }],
      };
      const back = decode(encode(m)) as SmuggleStateMessage;
      expect(back.zone).toEqual({ x, z });
      expect(back.pass.x).toBe(x);
      expect(back.pass.z).toBe(z);
      expect(back.packages[0]!.x).toBe(x);
      expect(back.packages[0]!.z).toBe(z);
      expect(back.packages[0]!.y).toBeCloseTo(1.5, 1);
    }
  });

  it('bounty cells (4 m) hold the whole world', () => {
    for (const [x, z] of CORNERS) {
      const m: BountyStateMessage = { type: MessageType.BountyState, kind: 0, target: 5, killer: 0, amount: 1000, cx: toCell(x), cz: toCell(z), targetName: 'a', killerName: '' };
      const back = decode(encode(m)) as BountyStateMessage;
      expect(Math.abs(back.cx * BOUNTY_CELL - x)).toBeLessThanOrEqual(BOUNTY_CELL / 2);
      expect(Math.abs(back.cz * BOUNTY_CELL - z)).toBeLessThanOrEqual(BOUNTY_CELL / 2);
    }
  });
});
