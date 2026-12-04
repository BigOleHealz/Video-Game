import { describe, expect, it } from 'vitest';
import { subDrive } from './sub-hum';

describe('the submarine drive sound', () => {
  it('hums deeper and chops slower than it whirs at full ahead', () => {
    const idle = subDrive(0, true, true);
    const full = subDrive(7, true, true);
    expect(idle.hum).toBeLessThan(full.hum);
    expect(idle.blade).toBeLessThan(full.blade);
    expect(full.wash).toBeGreaterThan(idle.wash);
    expect(idle.hum).toBeLessThan(80);
  });
  it('is muffled under water and brighter on the surface, and quieter when empty', () => {
    expect(subDrive(4, true, true).tone).toBeLessThan(subDrive(4, true, false).tone);
    expect(subDrive(0, false, true).level).toBeLessThan(subDrive(0, true, true).level);
  });
});
