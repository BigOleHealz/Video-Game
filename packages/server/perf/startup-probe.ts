// Start-up memory probe: memory and time at each stage of building rooms (MODE=stages) or of the warm-up (MODE=warm).
//   esbuild-bundle it like the server (see package.json build) and run with node --expose-gc; prints VmHWM last.
import { performance } from 'node:perf_hooks';
const t0 = performance.now();
const mb = (n: number) => Math.round(n / 1048576);
const mark = (label: string) => { const m = process.memoryUsage(); console.log(`${label.padEnd(26)} t=${Math.round(performance.now() - t0)}ms rss=${mb(m.rss)} heap=${mb(m.heapUsed)}/${mb(m.heapTotal)} ext=${mb(m.external)} ab=${mb(m.arrayBuffers)}`); };
mark('start');
const shared = await import('@game/shared');
mark('import shared');
const { Room } = await import('../src/room');
const { TRAFFIC_COUNT } = await import('../src/traffic');
const { PED_COUNT } = await import('../src/pedestrians');
const { warmUp } = await import('../src/warmup');
mark('import server');
await shared.initPhysics();
mark('initPhysics');
const opts = { traffic: TRAFFIC_COUNT, peds: PED_COUNT, police: true, marine: true, drawbridges: true, smuggling: true, warships: 1, truck: true, startingCash: 0, startingHeat: 0 } as const;
const mode = process.env.MODE ?? 'stages';
if (mode === 'stages') {
  const a = new Room(shared.CITY_WITH_BASE, { ...opts, mode: 'free' } as never);
  mark('room 1');
  const b = new Room(shared.CITY_WITH_BASE, { ...opts, mode: 'free' } as never);
  mark('room 2');
  a.dispose(); b.dispose();
  (globalThis as { gc?: () => void }).gc?.();
  mark('disposed + gc');
} else {
  const w = warmUp((extra) => new Room(shared.CITY_WITH_BASE, { ...opts, ...extra, mode: 'free' } as never), Number(process.env.TICKS ?? 600));
  mark('warm-up ' + w.ticks);
  const r = new Room(shared.CITY_WITH_BASE, { ...opts, mode: 'free' } as never);
  mark('first room');
  (globalThis as { gc?: () => void }).gc?.();
  mark('gc');
  void r;
}
const fsx = await import('node:fs');
console.log('HWM', Math.round(Number(/VmHWM:\s+(\d+)/.exec(fsx.readFileSync('/proc/self/status', 'utf8'))![1]) / 1024));
