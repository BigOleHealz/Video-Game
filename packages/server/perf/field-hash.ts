// Hash of every isle heightfield and a grid of coast distances: start-up table speedups must leave these bit-identical.
import { CITY_WITH_BASE, isleField, polygonDistance, polygonDistanceWithin, prepareCayScrub, cayScrubDrag, archMesh, caveMesh, ARCH_COLLISION_CELL, CAVE_COLLISION_CELL } from '@game/shared';
let h = 0x811c9dc5;
const f64 = new Float64Array(1); const u32 = new Uint32Array(f64.buffer);
const mix = (n: number) => { f64[0] = n; h = Math.imul(h ^ u32[0]!, 16777619); h = Math.imul(h ^ u32[1]!, 16777619); };
const t0 = performance.now();
for (const l of CITY_WITH_BASE.lands) {
  if (!l.outline) continue;
  const f = isleField(l);
  for (let i = 0; i < f.heights.length; i++) mix(f.heights[i]!);
  for (let x = l.west - 120; x < l.east + 120; x += 7.3) for (let z = l.north - 120; z < l.south + 120; z += 7.3) { mix(polygonDistance(l.outline, x, z)); mix(polygonDistanceWithin(l.outline, x, z, 9)); }
}
const t1 = performance.now();
const a = archMesh(ARCH_COLLISION_CELL) as unknown as { positions?: Float32Array; indices?: Uint32Array };
const c = caveMesh(CAVE_COLLISION_CELL) as unknown as { positions?: Float32Array; indices?: Uint32Array };
for (const m of [a, c]) { if (m.positions) for (const v of m.positions) mix(v); if (m.indices) for (const v of m.indices) mix(v); }
prepareCayScrub();
for (const l of CITY_WITH_BASE.lands) { if (!l.outline) continue; for (let x = l.west; x < l.east; x += 2.9) for (let z = l.north; z < l.south; z += 2.9) for (const y of [0.3, 1.2, 3]) mix(cayScrubDrag(x, z, y)); }
console.log('hash', (h >>> 0).toString(16), 'fields+dist', Math.round(t1 - t0), 'ms', 'meshes+scrub', Math.round(performance.now() - t1), 'ms', Object.keys(a), Object.keys(c));
