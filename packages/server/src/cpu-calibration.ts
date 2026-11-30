/**
 * A fixed CPU workload for timing tests. A wall-clock budget in a unit test fails whenever the machine is slower or
 * busier than the one it was tuned on (another test file on the same cores, typecheck and lint beside it in CI). Timing
 * this workload next to the code under test, block by block, and comparing the two cancels most of that: a busy core
 * slows both. Budgets are then stated in "calibration units": how many runs of this workload one tick may cost.
 *
 * The workload mixes what a tick does: float math, short-lived objects, Map lookups and array writes.
 */
export function calibrationWork(): number {
  const map = new Map<number, { x: number; z: number }>();
  const out: number[] = [];
  let acc = 0;
  for (let i = 0; i < 2000; i++) {
    const p = { x: Math.sin(i * 0.37) * 50, z: Math.cos(i * 0.11) * 50 };
    map.set(i & 127, p);
    const q = map.get((i * 7) & 127) ?? p;
    const d = Math.hypot(p.x - q.x, p.z - q.z);
    out[i & 255] = d;
    acc += Math.sqrt(d + 1) * Math.atan2(p.z, p.x);
  }
  return acc + out.length;
}

/**
 * Runs `step` `blocks * perBlock` times, alternating each block with as many calibration runs, and returns the median
 * over blocks of (time per step) / (time per calibration run). The median ignores the blocks a GC pause or a
 * neighbouring process hit.
 */
export function relativeCost(step: (i: number) => void, blocks = 30, perBlock = 10): number {
  const now = () => performance.now();
  let sink = 0;
  for (let i = 0; i < 20; i++) sink += calibrationWork(); // warm up the JIT
  const ratios: number[] = [];
  let i = 0;
  for (let b = 0; b < blocks; b++) {
    const t0 = now();
    for (let k = 0; k < perBlock; k++) step(i++);
    const t1 = now();
    for (let k = 0; k < perBlock; k++) sink += calibrationWork();
    const t2 = now();
    ratios.push((t1 - t0) / Math.max(t2 - t1, 1e-3));
  }
  if (Number.isNaN(sink)) throw new Error('calibration workload returned NaN');
  ratios.sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length / 2)]!;
}
