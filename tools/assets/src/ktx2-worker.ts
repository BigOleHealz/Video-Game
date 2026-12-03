import { parentPort } from 'node:worker_threads';
import { encodeImage, type EncodeJob } from './ktx2';

// One Basis encoder per thread (it is single-threaded WASM), so the build encodes several maps at once.
// Its per-mip log lines go to this thread's stdout, which is swallowed here.
process.stdout.write = (() => true) as typeof process.stdout.write;
parentPort!.on('message', async ({ id, job }: { id: number; job: EncodeJob }) => {
  try {
    const bytes = await encodeImage(job);
    parentPort!.postMessage({ id, bytes }, [bytes.buffer as ArrayBuffer]);
  } catch (e) {
    parentPort!.postMessage({ id, error: String(e) });
  }
});
