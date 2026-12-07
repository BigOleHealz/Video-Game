import { installIsleFields, type Land } from '@game/shared';

const prepared = new WeakSet<readonly Land[]>();

/** Fetch the build's exact island heights alongside WebGPU and Rapier startup. Rejoins reuse the simulation's cache. */
export function preloadIsleFields(lands: readonly Land[]): () => Promise<void> {
  const file = import.meta.env.ISLE_HEIGHTS_FILE as string | undefined;
  if (!file || prepared.has(lands) || typeof DecompressionStream === 'undefined') return () => Promise.resolve();
  const request = new AbortController();
  const load = fetch(import.meta.env.BASE_URL + file, { signal: request.signal }).then(async (response) => {
    if (!response.ok || !response.body) return;
    const stream = response.body.pipeThrough(new DecompressionStream('gzip'));
    const bytes = await new Response(stream).arrayBuffer();
    if (!request.signal.aborted) installIsleFields(lands, new Float32Array(bytes));
  }).catch(() => { /* Missing or interrupted: the simulation generates the same grid locally. */ });
  return async () => {
    // On a slow connection the local calculation can finish before the transfer. Bound the extra wait.
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([load, new Promise<void>((done) => { timer = setTimeout(done, 100); })]);
    clearTimeout(timer);
    request.abort();
    prepared.add(lands);
  };
}
