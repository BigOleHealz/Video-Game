import { parentPort } from 'node:worker_threads';
import { encodeMap, type MapKind } from './ktx2';

// One Basis encoder per thread (it is single-threaded WASM), so the build encodes several maps at once.
// Its per-mip log lines go to this thread's stdout, which is swallowed here.
process.stdout.write = (() => true) as typeof process.stdout.write;
parentPort!.on('message', async (job: { id: number; source: string; size: number; kind: MapKind }) => {
  try {
    const bytes = await encodeMap(job.source, job.size, job.kind);
    parentPort!.postMessage({ id: job.id, bytes }, [bytes.buffer as ArrayBuffer]);
  } catch (e) {
    parentPort!.postMessage({ id: job.id, error: String(e) });
  }
});
