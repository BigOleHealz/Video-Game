import { describe, expect, it } from 'vitest';
import { CITY_WITH_BASE, Destruction } from '@game/shared';
import type { KitPieces } from './assemble';
import { buildCaps, chunkPart } from './chunk-skin';
import { buildingShell, chunkedPlacements, mergeByMaterial, mergeCaps } from './skin-data';
import { SkinStore, type ShellReply, type SkinRequest } from './skin-store';
import { assemble } from './assemble';
// The real kit, generated the way the asset build generates it.
import { buildKit } from '../../../../tools/assets/src/kit';

const kit: KitPieces = new Map(
  [...buildKit()].map(([id, piece]) => [id, new Map([...piece.parts].map(([m, p]) => [m, { position: new Float32Array(p.position), normal: new Float32Array(p.normal), uv: new Float32Array(p.uv), index: p.index }]))]),
);
const destruction = new Destruction(CITY_WITH_BASE);
const find = (id: string) => destruction.buildings.find((b) => b.id === id)!;
const triangles = (keys: number[], count: number[]) => {
  const per = new Map<number, number>();
  keys.forEach((k, i) => per.set(k, (per.get(k) ?? 0) + count[i]!));
  return per;
};

describe('a walk-in cell drawn from per-building skins', () => {
  it("gives every chunk the same triangles as cutting the whole cell at once (a tower beside a shop row)", () => {
    const cell = [find('tower-c2'), find('shops-c1')];
    // The old way: every building's walls in one merge, cut against all their chunks.
    const outer = cell.flatMap((b) => destruction.chunks.slice(b.first, b.first + b.count)).filter((c) => c.kind === 'wall' || c.kind === 'roof');
    const whole = assemble(kit, cell.flatMap((b) => chunkedPlacements(b, CITY_WITH_BASE)).filter((p) => !p.interior));
    const merged = mergeByMaterial(cell.map((b) => buildingShell(kit, CITY_WITH_BASE, b, destruction.chunksOf(b)).shell));
    expect([...merged.keys()].sort()).toEqual([...whole.keys()].sort());
    // (With the stairwells' openings through the roof decks cut out, as ChunkSkin did.)
    const holes = cell.flatMap((b) => (b.plan.stairwell?.roof ? [{ hole: b.plan.stairwell.hole, roof: b.plan.storeys.roof }] : []));
    const inHole = (x: number, y: number, z: number) => holes.some((r) => x > r.hole.x0 && x < r.hole.x1 && z > r.hole.z0 && z < r.hole.z1 && y > r.roof - 0.32 && y < r.roof + 0.02);
    for (const [name, part] of whole) {
      const before = chunkPart(part, outer, inHole);
      const after = merged.get(name)!;
      expect(after.vertices.length, name).toBe(before.vertices.length);
      expect(triangles(after.keys, after.count), name).toEqual(triangles(before.keys, before.count));
    }
    const caps = mergeCaps(cell.map((b) => buildingShell(kit, CITY_WITH_BASE, b, destruction.chunksOf(b)).caps));
    const all = buildCaps(cell.flatMap((b) => destruction.chunks.slice(b.first, b.first + b.count)).filter((c) => c.kind !== 'partition'));
    expect(caps.part.vertices.length).toBe(all.part.vertices.length);
    expect(new Map([...caps.across].sort())).toEqual(new Map([...all.across].sort()));
  });

  it('re-points the inputs at views into the merged buffer, so a cache of them costs no memory of its own', () => {
    const maps = [find('tower-c2'), find('shops-c1')].map((b) => buildingShell(kit, CITY_WITH_BASE, b, destruction.chunksOf(b)).shell);
    const merged = mergeByMaterial(maps);
    for (const [name, part] of merged) for (const m of maps) if (m.has(name) && part !== m.get(name)) expect(m.get(name)!.vertices.buffer).toBe(part.vertices.buffer);
  });
});

describe('SkinStore', () => {
  it('works each building out once and forgets the ones no loaded cell draws', () => {
    const store = new SkinStore(kit, CITY_WITH_BASE, destruction);
    const shop = find('shops-c1');
    const a = store.shell(shop);
    expect(store.shell(shop)).toBe(a);
    store.interiors(shop);
    store.interiors(shop);
    expect(store.counts).toEqual({ worker: 0, main: 1, rooms: 1 });
    store.retain(new Set());
    expect(store.cached.shells + store.cached.rooms).toBe(0);
    store.dispose();
  });

  it("has a hit tower's walls cut by the worker, and goes ahead on the main thread when there is none or it fails", async () => {
    const tower = find('tower-c2');
    // A stand-in worker that answers the way skin-worker.ts does.
    const sent: SkinRequest[] = [];
    const fake = {
      onmessage: null as ((e: MessageEvent<ShellReply>) => void) | null,
      onerror: null as (() => void) | null,
      postMessage(msg: SkinRequest) {
        sent.push(msg);
        if (msg.kind !== 'shell') return;
        const r = buildingShell(kit, CITY_WITH_BASE, destruction.buildings[msg.index]!, destruction.chunksOf(destruction.buildings[msg.index]!));
        setTimeout(() => this.onmessage?.({ data: { kind: 'shell', index: msg.index, shell: [...r.shell], caps: { part: r.caps.part, across: [...r.caps.across] } } } as MessageEvent<ShellReply>));
      },
      terminate() {},
    };
    let started = 0;
    const store = new SkinStore(kit, CITY_WITH_BASE, destruction, undefined, () => (started++, fake as unknown as Worker));
    // Nothing starts the worker until a tower needs it.
    expect(started).toBe(0);
    expect(store.async).toBe(true);
    expect(store.ready(tower)).toBe(false);
    const [first, again] = await Promise.all([store.prepare(tower), store.prepare(tower)]);
    expect([first, again]).toEqual([true, true]);
    expect(started).toBe(1);
    expect(sent.map((m) => m.kind)).toEqual(['init', 'shell']);
    expect(store.ready(tower)).toBe(true);
    // The cell rebuild then finds it there: no cutting on the main thread.
    store.shell(tower);
    expect(store.counts).toMatchObject({ worker: 1, main: 0 });
    // A failed worker: prepare says so, and the walls are cut on the main thread as before.
    fake.onerror?.();
    expect(store.async).toBe(false);
    expect(await store.prepare(find('hero-810'))).toBe(false);
    store.dispose();
    expect(await new SkinStore(kit, CITY_WITH_BASE, destruction).prepare(tower)).toBe(false);
  });
});
