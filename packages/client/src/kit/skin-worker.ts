/// <reference lib="webworker" />
import { Destruction, type BlockLayout } from '@game/shared';
import type { KitPieces } from './assemble';
import { buildingShell } from './skin-data';
import type { ShellReply, SkinRequest } from './skin-store';

/**
 * Cuts a building's kit walls along its chunks off the main thread (skin-data.ts buildingShell): a tower's first damage
 * needs its upper floors drawn chunked, which took the main thread 60 to 130 ms. The page sends the kit and the layout
 * once; each request names a destructible building by index, and the reply's vertex buffers are transferred back.
 */
let kit: KitPieces | null = null;
let layout: BlockLayout | null = null;
let destruction: Destruction | null = null;

self.onmessage = (e: MessageEvent<SkinRequest>) => {
  const msg = e.data;
  if (msg.kind === 'init') {
    kit = msg.pieces;
    layout = msg.layout;
    destruction = new Destruction(layout);
    return;
  }
  if (!kit || !layout || !destruction) return;
  // A lazy district's building: the worker's own table for it is built on its first request.
  const b = destruction.ensureBuilding(msg.index);
  if (!b) return;
  const r = buildingShell(kit, layout, b, destruction.chunksOf(b));
  const reply: ShellReply = { kind: 'shell', index: msg.index, shell: [...r.shell], caps: { part: r.caps.part, across: [...r.caps.across] } };
  const buffers = [...r.shell.values(), r.caps.part].map((p) => p.vertices.buffer as ArrayBuffer);
  (self as unknown as DedicatedWorkerGlobalScope).postMessage(reply, buffers);
};
