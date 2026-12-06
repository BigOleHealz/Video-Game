import { describe, expect, it } from 'vitest';
import { serializeCompileAsync } from './compile-queue';

/** A stand-in for three's renderer: compileAsync yields mid-way and fails like r187 when another call overlapped it. */
function fakeRenderer() {
  let active = 0;
  let overlaps = 0;
  const order: string[] = [];
  const renderer = {
    async compileAsync(scene: unknown): Promise<void> {
      active++;
      if (active > 1) overlaps++;
      order.push(`start ${String((scene as { name: string }).name)}`);
      await new Promise((r) => setTimeout(r, 1));
      active--;
      order.push(`end ${String((scene as { name: string }).name)}`);
      if ((scene as { fail?: boolean }).fail) throw new Error('boom');
    },
  };
  return { renderer, order, overlaps: () => overlaps };
}

describe('compile queue (#918)', () => {
  it('never lets two warm-ups compile at once, in call order', async () => {
    const fake = fakeRenderer();
    const q = serializeCompileAsync(fake.renderer as never);
    const c = fake.renderer.compileAsync as unknown as (s: unknown) => Promise<void>;
    await Promise.all([c({ name: 'a' }), c({ name: 'b' }), c({ name: 'c' })]);
    expect(fake.overlaps()).toBe(0);
    expect(fake.order).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
    expect(q.inFlight).toBe(0);
  });
  it('passes a failure to its own caller and carries on with the rest', async () => {
    const fake = fakeRenderer();
    serializeCompileAsync(fake.renderer as never);
    const c = fake.renderer.compileAsync as unknown as (s: unknown) => Promise<void>;
    const results = await Promise.allSettled([c({ name: 'a', fail: true }), c({ name: 'b' })]);
    expect(results.map((r) => r.status)).toEqual(['rejected', 'fulfilled']);
    expect(fake.order).toEqual(['start a', 'end a', 'start b', 'end b']);
  });
  it('runs an urgent call next, ahead of the ones still waiting, never overlapping the one compiling', async () => {
    const fake = fakeRenderer();
    const q = serializeCompileAsync(fake.renderer as never);
    const c = fake.renderer.compileAsync as unknown as (s: unknown) => Promise<void>;
    const all = [c({ name: 'a' }), c({ name: 'b' }), c({ name: 'c' }), (q.urgent as unknown as (s: unknown) => Promise<void>)({ name: 'furniture' })];
    expect(q.inFlight).toBe(4);
    await Promise.all(all);
    expect(fake.overlaps()).toBe(0);
    expect(fake.order).toEqual(['start a', 'end a', 'start furniture', 'end furniture', 'start b', 'end b', 'start c', 'end c']);
    expect(q.inFlight).toBe(0);
  });
  it('puts the original back on dispose', () => {
    const fake = fakeRenderer();
    const original = fake.renderer.compileAsync;
    const q = serializeCompileAsync(fake.renderer as never);
    expect(fake.renderer.compileAsync).not.toBe(original);
    q.dispose();
    expect(fake.renderer.compileAsync).toBe(original);
  });
});
