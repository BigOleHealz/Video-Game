import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// Specs that start a world of their own each take a port. Two on one port means the second's health check passes against the
// first's server while it shuts down, and the page then connects to nothing (volleyball and water-police both took 8792).
describe('e2e servers', () => {
  it('every spec that starts its own server has a port of its own, apart from the shared one on 8787', () => {
    const dir = join(__dirname, '../../../e2e');
    const ports = readdirSync(dir)
      .filter((f) => f.endsWith('.spec.ts'))
      .flatMap((f) => [...readFileSync(join(dir, f), 'utf8').matchAll(/^const PORT = (\d+);/gm)].map((m) => ({ file: f, port: Number(m[1]) })));
    expect(ports.length).toBeGreaterThan(5);
    const seen = new Map<number, string>();
    for (const { file, port } of ports) {
      expect(port, `${file} and ${seen.get(port)} share port ${port}`).not.toBe(8787);
      expect(seen.has(port), `${file} and ${seen.get(port)} share port ${port}`).toBe(false);
      seen.set(port, file);
    }
  });

  // e2e/fixtures.ts closes every page a test opened, pass or fail. A spec on '@playwright/test' directly kept its pages
  // rendering after a failure (or for good, when it never closed them), and they starved every later spec on the runner.
  it('every spec takes its test from e2e/fixtures.ts, which closes the pages it opened', () => {
    const dir = join(__dirname, '../../../e2e');
    const specs = readdirSync(dir).filter((f) => f.endsWith('.spec.ts'));
    expect(specs.length).toBeGreaterThan(5);
    for (const f of specs) expect(readFileSync(join(dir, f), 'utf8'), `${f} imports '@playwright/test' directly`).not.toMatch(/from '@playwright\/test'/);
  });
});
