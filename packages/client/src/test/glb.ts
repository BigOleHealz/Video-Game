import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GLTFLoader, type GLTF } from 'three/examples/jsm/loaders/GLTFLoader.js';

/** Test helpers: source assets read in Node. */

export const asset = (path: string) => fileURLToPath(new URL(`../../../../assets/${path}`, import.meta.url));

/** Loads a source GLB in Node, without its textures (there's no image decoder here). */
export function loadGlb(path: string): Promise<GLTF> {
  const file = readFileSync(asset(path));
  const jsonLength = file.readUInt32LE(12);
  const json = JSON.parse(file.subarray(20, 20 + jsonLength).toString('utf8')) as Record<string, unknown> & { materials?: Record<string, unknown>[] };
  delete json.images;
  delete json.textures;
  delete json.samplers;
  for (const m of json.materials ?? []) {
    for (const k of Object.keys(m)) if (k.endsWith('Texture')) delete m[k];
    const pbr = m.pbrMetallicRoughness as Record<string, unknown> | undefined;
    if (pbr) for (const k of Object.keys(pbr)) if (k.endsWith('Texture')) delete pbr[k];
    delete m.extensions;
  }
  const text = Buffer.from(JSON.stringify(json).padEnd(Math.ceil(JSON.stringify(json).length / 4) * 4, ' '));
  const bin = file.subarray(20 + jsonLength);
  const out = Buffer.alloc(12 + 8 + text.length + bin.length);
  file.copy(out, 0, 0, 12);
  out.writeUInt32LE(out.length, 8);
  out.writeUInt32LE(text.length, 12);
  out.writeUInt32LE(0x4e4f534a, 16);
  text.copy(out, 20);
  bin.copy(out, 20 + text.length);
  return new Promise((resolve, reject) => new GLTFLoader().parse(out.buffer.slice(out.byteOffset, out.byteOffset + out.byteLength), '', resolve, reject));
}

