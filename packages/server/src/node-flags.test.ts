import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The production server's node flags (Dockerfile CMD) are tuned for Render's half CPU and 512 MB, and measured: losing
 * one silently brings back what it fixed.
 */
describe('production node flags', () => {
  const dockerfile = readFileSync(join(import.meta.dirname, '../../../Dockerfile'), 'utf8');
  const cmd = dockerfile.match(/^CMD \[(.*)\]$/m)?.[1] ?? '';
  const flags = [...cmd.matchAll(/"([^"]+)"/g)].map((m) => m[1]!);

  it('runs the server bundle', () => {
    expect(flags[0]).toBe('node');
    expect(flags.at(-1)).toBe('server.mjs');
  });

  it('keeps one V8 helper thread (start-up peak, #1189)', () => {
    expect(flags).toContain('--v8-pool-size=1');
  });

  it('keeps a 16 MB young generation (full-GC tick stalls while Miami fills in, #1663)', () => {
    // V8 gives a 512 MB box a 1 MB young generation: tick garbage was promoted, the old generation filled every second
    // or two and each full GC stalled ticks for 30-100 ms at half a CPU. 8 and 12 MB still stalled 1-2 fills in 10.
    const semi = flags.find((f) => f.startsWith('--max-semi-space-size='));
    expect(semi, 'the Dockerfile CMD sets --max-semi-space-size').toBeDefined();
    expect(Number(semi!.split('=')[1])).toBeGreaterThanOrEqual(16);
  });
});
