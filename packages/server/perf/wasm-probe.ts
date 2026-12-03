/**
 * Records every WebAssembly memory instantiated after this module loads (Rapier's), so the load test can report how
 * big it has grown: a wasm memory never shrinks, and it sits outside V8's heap and process.memoryUsage().external.
 * Import it before anything that loads wasm. (The server's lib has no WebAssembly types, hence the local ones.)
 */
interface WasmMemory { buffer: ArrayBuffer }
interface Wasm {
  instantiate(...args: unknown[]): Promise<unknown>;
  Instance: new (...args: unknown[]) => { exports: Record<string, unknown> };
  Memory: new (...args: unknown[]) => WasmMemory;
}
const wasm = (globalThis as unknown as { WebAssembly: Wasm }).WebAssembly;
const memories: WasmMemory[] = [];
const instantiate = wasm.instantiate.bind(wasm);
wasm.instantiate = async (...args: unknown[]) => {
  const result = await instantiate(...args);
  const instance = result instanceof wasm.Instance ? result : (result as { instance: InstanceType<Wasm['Instance']> }).instance;
  for (const v of Object.values(instance.exports)) if (v instanceof wasm.Memory) memories.push(v);
  return result;
};

/** Total bytes of the wasm memories seen so far. */
export function wasmBytes(): number {
  return memories.reduce((sum, m) => sum + m.buffer.byteLength, 0);
}
