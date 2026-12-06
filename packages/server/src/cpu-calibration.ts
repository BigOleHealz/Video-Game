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
 * Runs `step` `blocks * perBlock` times in blocks, following each block with calibration runs for as long as the block
 * took, and returns the median over blocks of (time per step) / (time per calibration run). The median ignores the
 * blocks a GC pause or a neighbouring process hit.
 *
 * Each calibration block lasts as long as the step block before it, whatever their counts. A busy machine (2 cores on
 * a CI runner, shared by typecheck, lint and other test files) takes the CPU away from this process in slices of a few
 * milliseconds; a block that runs longer is hit by more of them. Before, a fixed count of calibration runs (well under
 * a millisecond) against a 20 ms step block made the step look 6x dearer on a busy machine than a quiet one (Destruction
 * build: 85-110 units quiet, 570-780 with four busy processes on two cores), which no budget could absorb. With the
 * blocks the same length, both sides lose the same share of their time (now 73-100 quiet, 71-94 busy).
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
    const span = Math.max(t1 - t0, 0.25);
    let runs = 0;
    let t2 = t1;
    while (t2 - t1 < span) {
      sink += calibrationWork();
      runs++;
      t2 = now();
    }
    ratios.push((t1 - t0) / perBlock / ((t2 - t1) / runs));
  }
  if (Number.isNaN(sink)) throw new Error('calibration workload returned NaN');
  ratios.sort((a, b) => a - b);
  return ratios[Math.floor(ratios.length / 2)]!;
}

