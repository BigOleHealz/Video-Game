/**
 * assets/miami/water/delta-7c.json (tools/miami/py/codex_water_7c.py, Codex 7c deltas, #1343/#1347): the measured crest
 * steps carry a vertical allowance and a packet-local trace, unresolved items stay null (no invented numbers), the
 * berth 8/9 caps keep their unstated datum with no NAVD88 value, and no county source URL ships.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIAMI_DATA_DIR } from './data';

const raw = readFileSync(join(MIAMI_DATA_DIR, 'water', 'delta-7c.json'), 'utf8');
const d = JSON.parse(raw);

describe('water/delta-7c.json', () => {
  it('has the 14 measured crest steps with allowance and trace', () => {
    expect(d.crestSteps.outcomes).toEqual({ measured: 14, non_wall: 1, unmeasured: 585 });
    expect(d.crestSteps.measured).toHaveLength(14);
    for (const s of d.crestSteps.measured) {
      expect(s.crestM).toBeGreaterThan(-1);
      expect(s.crestM).toBeLessThan(6);
      expect(s.allowanceM).toBeGreaterThan(0);
      expect(s.trace.length).toBeGreaterThanOrEqual(2);
    }
  });
  it('keeps the berth 8 and 9 caps datum-unconfirmed', () => {
    const caps = d.berthCaps.filter((c: { berth: string }) => ['8', '9'].includes(c.berth));
    expect(caps).toHaveLength(2);
    for (const c of caps) {
      expect(c.capNavd88M).toBeNull();
      expect(c.datum).toMatch(/unstated/);
    }
  });
  it('leaves unresolved cranes and the X44 as-built crest empty', () => {
    expect(d.cranes.every((c: { x: number | null }) => c.x === null)).toBe(true);
    expect(d.x44Permit.find((r: { control: string }) => r.control === 'current_as_built_crest').valueM).toBeNull();
  });
  it('ships no county source', () => {
    expect(raw).not.toMatch(/miamidade\.gov|miami-dade\.gov|arcgis\.com|documents\.miamidade/i);
  });
});
