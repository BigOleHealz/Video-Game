import { existsSync, mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EncodeJob } from './ktx2';
import { jobKey, Ktx2Cache } from './ktx2-cache';

const job = (n: number, width = 512): EncodeJob => ({ source: new Uint8Array([n]), width, height: width, kind: 'color', flip: false });

describe('Ktx2Cache', () => {
  it('keys a job by its picture, size and settings', () => {
    expect(jobKey(job(1))).toBe(jobKey(job(1)));
    expect(jobKey(job(1))).not.toBe(jobKey(job(2)));
    expect(jobKey(job(1))).not.toBe(jobKey(job(1, 1024)));
    expect(jobKey(job(1))).not.toBe(jobKey({ ...job(1), kind: 'orm' }));
  });

  it('reads kept encodes and remembers the size of thrown-away ones, across builds', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ktx2-cache-'));
    let encodes = 0;
    const encode = async (j: EncodeJob) => {
      encodes++;
      return new Uint8Array((j.source as Uint8Array)[0]! * 10);
    };
    const first = new Ktx2Cache(dir, encode);
    const kept = await first.get(job(1));
    first.keep(job(1), kept);
    await first.get(job(2)); // thrown away: not kept
    first.save(true);
    expect(encodes).toBe(2);

    const second = new Ktx2Cache(dir, encode);
    expect(second.knownSize(job(2))).toBe(20);
    expect((await second.get(job(1))).byteLength).toBe(10);
    second.keep(job(1), kept);
    expect(encodes).toBe(2);
    expect(second.misses).toBe(0);
    second.save(true);
    expect(readdirSync(dir).filter((f) => f.endsWith('.ktx2'))).toHaveLength(1);

    // A build that no longer uses an encode drops it when it looked at every model.
    const third = new Ktx2Cache(dir, encode);
    third.save(false);
    expect(existsSync(join(dir, `${jobKey(job(1))}.ktx2`))).toBe(true);
    third.save(true);
    expect(readdirSync(dir).filter((f) => f.endsWith('.ktx2'))).toHaveLength(0);
    expect(new Ktx2Cache(dir, encode).knownSize(job(2))).toBeUndefined();
  });
});
