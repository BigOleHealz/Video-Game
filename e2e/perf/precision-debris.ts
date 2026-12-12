/**
 * The precision gate (#1645, docs/miami/precision.md), client debris: the pieces a broken building throws are the
 * client's own (destruction-view.ts, never synced), integrated in JS doubles and drawn through float32 instance
 * matrices. A 20-odd-piece pile from the test island's shop (shared/world/precision-island.ts) at the mainland spawn
 * (the control) and at world z -15000, -20000, -27500 and -31000, stepped at 60 fps: how long the pieces take to
 * settle, whether they jitter once asleep, and how far their drawn (float32) positions sit from the simulated ones.
 *
 *   npx tsx e2e/perf/precision-debris.ts
 *
 * Not part of any CI gate (it isn't a spec: Playwright never runs it).
 */
import { Destruction, PRECISION_DISTANCES, precisionIslandLayout } from '../../packages/shared/src/index';
import { DestructionView } from '../../packages/client/src/destruction-view';

const X = 0;
const rows: string[] = [];
for (const z0 of [0, ...PRECISION_DISTANCES]) {
  const layout = precisionIslandLayout(X, z0);
  const d = new Destruction(layout);
  // High's debris pool.
  const view = new DestructionView(d, 600);
  view.update(1 / 60, []);
  const b = d.buildings[0]!;
  // The three highest wall panels on the street (south) front: they burst into lumps that fall onto the pavement.
  const panels = d.chunks.filter((c) => c.building === b.id && c.kind === 'wall').sort((p, q) => q.z - p.z || q.y - p.y || p.x - q.x).slice(0, 3);
  d.destroy(panels.map((c) => c.id));
  view.update(1 / 60, []);
  type Piece = { pos: { x: number; y: number; z: number }; asleep: boolean; half: { x: number } };
  const pieces = (view as unknown as { pieces: Piece[] }).pieces.filter((p) => p.half.x > 0);
  const debris = (view as unknown as { debris: { instanceMatrix: { array: Float32Array } } }).debris;
  const asleepAt = pieces.map(() => -1);
  const restAt: { x: number; y: number; z: number }[] = pieces.map(() => ({ x: 0, y: 0, z: 0 }));
  let jitter = 0;
  let drawnOff = 0;
  const frames = 60 * 12;
  for (let f = 0; f < frames; f++) {
    view.update(1 / 60, []);
    pieces.forEach((p, i) => {
      if (p.asleep && asleepAt[i]! < 0) {
        asleepAt[i] = f / 60;
        restAt[i] = { ...p.pos };
      } else if (p.asleep) jitter = Math.max(jitter, Math.hypot(p.pos.x - restAt[i]!.x, p.pos.y - restAt[i]!.y, p.pos.z - restAt[i]!.z));
    });
  }
  // The drawn positions: each piece's instance matrix translation (float32) against its simulated position.
  const all = (view as unknown as { pieces: Piece[] }).pieces;
  pieces.forEach((p) => {
    const i = all.indexOf(p);
    const m = debris.instanceMatrix.array;
    drawnOff = Math.max(drawnOff, Math.hypot(m[i * 16 + 12]! - p.pos.x, m[i * 16 + 13]! - p.pos.y, m[i * 16 + 14]! - p.pos.z));
  });
  const settled = asleepAt.filter((t) => t >= 0);
  // Where they came to rest, relative to the island (the same at every position if precision doesn't matter).
  const spread = pieces.map((p) => `${(p.pos.x - X).toFixed(3)},${p.pos.y.toFixed(3)},${(p.pos.z - z0).toFixed(3)}`);
  rows.push(`| ${z0 === 0 ? 'control (z 0)' : `z ${z0}`} | ${pieces.length} | ${settled.length} | ${settled.length ? Math.max(...settled).toFixed(2) : '-'} | ${(jitter * 1000).toFixed(3)} | ${(drawnOff * 1000).toFixed(3)} | ${spread.slice(0, 2).join(' ')} |`);
  view.dispose();
}
console.log('| Position | pieces | asleep after 12 s | last to settle (s) | jitter once asleep (mm) | drawn (float32) vs simulated, worst (mm) | first two pieces at rest, island-relative x,y,z |');
console.log('| --- | --- | --- | --- | --- | --- | --- |');
console.log(rows.join('\n'));
