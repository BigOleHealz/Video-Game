/**
 * What a Miami polygon building's first hit costs the tick (F6 #1574, docs/DESTRUCTION.md "Miami's polygon buildings"):
 * the blast that cuts it (the fracture, its table, its first slice of chunk colliders) and breaks it (the neighbour
 * pass, the rules, the fallen pieces' rubble), then each later tick of the hand-over from its shared collider part.
 * A typical low-rise, 1,000-chunk towers and the worst buildings found, each cut and rebuilt several times in one
 * simulation; the first hit of the process is reported apart (cold: V8 has compiled none of it).
 *
 *   pnpm --filter @game/server perf:first-hit
 *   PERF_PRIME=1 pnpm --filter @game/server perf:first-hit   # after the warm-up's prime (miami-zone.ts primePoly)
 */
import { performance } from 'node:perf_hooks';
import { BLAST_CHUNK_RADIUS, CITY_WITH_BASE, HIMARS_REACH, initPhysics, POLY_INDEX, Simulation } from '@game/shared';
import { provideMiamiCoast } from '@game/shared/miami-crossings-code';
import { BlockoutColliders } from '@game/shared/miami-blockout-physics';
import { COAST_PIECES } from '@game/shared/miami-coast';
import { COAST_LANDINGS } from '@game/shared/miami-crossings';
import { MIAMI, outside, polyAt, SOURCE } from '../src/miami-poly-util';

await initPhysics();
provideMiamiCoast(COAST_PIECES, COAST_LANDINGS);

const BUILDINGS: [string, string][] = [
  ['bk-w640369108', 'a typical low-rise (two storeys, turned 37 degrees)'],
  ['bk-w294683622', 'a 30 m tower'],
  ['dt-w467880491', 'a 1,000-chunk tower, 54 m, no clipped tiles'],
  ['bk-w812641424', 'a 1,000-chunk tower, 77 m, 208 clipped tiles'],
  ['ot-w468023505', 'the slowest big fracture: 997 chunks, 164 m'],
  ['bk-w117631360', 'the most clipped tiles: 956 chunks, 349 clipped'],
  ['dt-w583609776', 'the most chunks: 1,017, 153 m'],
];
const REPEATS = Number(process.env.PERF_REPEATS ?? 9);

if (process.env.PERF_PRIME === '1') {
  // As the server's warm-up does it: on a throwaway simulation, before any room is made.
  const { primePoly } = await import('../src/miami-zone');
  const scratch = new Simulation(CITY_WITH_BASE);
  const t = performance.now();
  primePoly(scratch, await import('@game/shared/miami-poly'));
  console.log(`prime: ${(performance.now() - t).toFixed(1)} ms`);
  scratch.dispose();
}

const sim = new Simulation(CITY_WITH_BASE);
let tick = 0;
sim.clock = () => tick;
sim.physics.buildZone('miami');
const colliders = new BlockoutColliders(MIAMI);
const middle = (b: number) => ({ x: (SOURCE.bounds[b * 4]! + SOURCE.bounds[b * 4 + 2]!) / 2, z: (SOURCE.bounds[b * 4 + 1]! + SOURCE.bounds[b * 4 + 3]!) / 2 });
colliders.build(sim.physics, BUILDINGS.map(([id]) => middle(polyAt(id))), 0, 250);
sim.setMiamiPoly({ source: SOURCE, colliders });

interface Hit {
  cut: number;
  breakMs: number;
  first: number;
  later: number[];
  chunks: number;
  fell: number;
  /** Buildings the blast cut (its reach touches the neighbours' footprints too) and their chunks in all. */
  cutBuildings: number;
  cutChunks: number;
}
/** One first hit: a HIMARS rocket on the wall, then the hand-over's ticks, then its rebuild. */
function hit(id: string): Hit {
  const b = polyAt(id);
  const at = outside(b, 0.3, 1);
  tick++;
  const t0 = performance.now();
  const ids = sim.destruction.near(at.x, at.y, at.z, BLAST_CHUNK_RADIUS * HIMARS_REACH);
  const t1 = performance.now();
  const fell = sim.breakChunks(ids).length;
  const t2 = performance.now();
  const later: number[] = [];
  for (let i = 0; i < 20 && sim.polyPending > 0; i++) {
    tick++;
    const t = performance.now();
    sim.stepPolyHandover();
    later.push(performance.now() - t);
  }
  const chunks = sim.destruction.building(POLY_INDEX + b)!.count;
  const cutBuildings = sim.destruction.polyCounts.tables;
  const cutChunks = sim.destruction.polyCounts.chunks;
  // Everything it cut (the neighbours its reach touched too) back to prisms.
  for (const x of sim.destruction.polyBuilt()) sim.restoreBuilding(x.index);
  return { cut: t1 - t0, breakMs: t2 - t1, first: t2 - t0, later, chunks, fell, cutBuildings, cutChunks };
}
const median = (v: number[]): number => [...v].sort((p, q) => p - q)[v.length >> 1]!;
const fmt = (n: number): string => n.toFixed(2);

const cold = hit(BUILDINGS[0]![0]);
console.log(`Miami first hit${process.env.PERF_PRIME === '1' ? ' (primed)' : ''}, ms on this machine (Render is about three times slower)`);
console.log(`  the process's first (${BUILDINGS[0]![1]}): ${fmt(cold.first)} ms (cut ${fmt(cold.cut)}, break ${fmt(cold.breakMs)})`);
// Warm: every building once before any is measured.
for (const [id] of BUILDINGS) hit(id);
for (const [id, what] of BUILDINGS) {
  const runs: Hit[] = [];
  for (let i = 0; i < REPEATS; i++) runs.push(hit(id));
  const slices = runs.map((r) => r.later.length);
  const worstLater = runs.map((r) => Math.max(0, ...r.later));
  console.log(`  ${id}, ${what}: ${runs[0]!.chunks} chunks, ${runs[0]!.fell} fell; the blast cut ${runs[0]!.cutBuildings} buildings, ${runs[0]!.cutChunks} chunks in all`);
  console.log(`      first tick median ${fmt(median(runs.map((r) => r.first)))} ms, worst ${fmt(Math.max(...runs.map((r) => r.first)))} (cut ${fmt(median(runs.map((r) => r.cut)))}, break ${fmt(median(runs.map((r) => r.breakMs)))}); hand-over ${median(slices)} more ticks, worst of them median ${fmt(median(worstLater))} ms, worst ${fmt(Math.max(...worstLater))}`);
}
sim.setMiamiPoly(null);
sim.dispose();
