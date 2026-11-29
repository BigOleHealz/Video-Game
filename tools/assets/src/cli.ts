import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Logger, NodeIO, type Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { assetId, lodRatios, outputName, type Manifest } from './manifest';
import { buildClipSet, clipSetKey, listClipSets } from './animations';

const repo = resolve(import.meta.dirname, '../../..');
const modelsRoot = join(repo, 'assets/models');
const outRoot = join(repo, 'dist-assets');
const cacheFile = join(outRoot, '.cache.json');
/** Bump to rebuild everything after a pipeline change. */
const PIPELINE_VERSION = 1;
const MAX_TEXTURE = 2048;

function listModels(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return listModels(path);
    return name.toLowerCase().endsWith('.glb') ? [path] : [];
  });
}

function triangles(doc: Document): number {
  let count = 0;
  for (const mesh of doc.getRoot().listMeshes()) {
    for (const prim of mesh.listPrimitives()) {
      const indices = prim.getIndices();
      const position = prim.getAttribute('POSITION');
      count += Math.floor((indices ? indices.getCount() : position?.getCount() ?? 0) / 3);
    }
  }
  return count;
}

function hasToktx(): boolean {
  try {
    execFileSync('toktx', ['--version'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

async function io(): Promise<NodeIO> {
  await MeshoptEncoder.ready;
  return new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': (await import('meshoptimizer')).MeshoptDecoder });
}

async function build(): Promise<void> {
  const nodeIO = await io();
  await MeshoptSimplifier.ready;
  const ktx2 = hasToktx();
  if (!ktx2) console.warn('toktx (KTX-Software) not found: textures fall back to WebP. Install KTX-Software for KTX2 GPU textures.');
  mkdirSync(outRoot, { recursive: true });
  const cache: Record<string, { key: string; entry: Manifest['models'][string] }> = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  const manifest: Manifest = { version: 1, models: {} };
  const files = listModels(modelsRoot);
  let built = 0;
  for (const file of files) {
    const id = assetId(modelsRoot, file);
    const source = readFileSync(file);
    const key = createHash('sha256').update(source).update(`v${PIPELINE_VERSION} ktx2=${ktx2}`).digest('hex');
    const cached = cache[id];
    if (cached?.key === key && cached.entry.lods.every((l) => existsSync(join(outRoot, l.file)))) {
      manifest.models[id] = cached.entry;
      continue;
    }
    const lods: Manifest['models'][string]['lods'] = [];
    const sourceTriangles = triangles(await nodeIO.readBinary(source));
    for (const [lod, ratio] of lodRatios(sourceTriangles).entries()) {
      const doc = await nodeIO.readBinary(source);
      const steps = [dedup(), prune(), weld()];
      if (ratio < 1) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio, error: 0.01 }));
      // Lower LODs are seen from further away, so they get smaller textures.
      const size = Math.max(256, MAX_TEXTURE >> lod);
      steps.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size] }));
      steps.push(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
      await doc.transform(...steps);
      const bytes = await nodeIO.writeBinary(doc);
      const name = outputName(id, lod, bytes);
      mkdirSync(dirname(join(outRoot, name)), { recursive: true });
      writeFileSync(join(outRoot, name), bytes);
      lods.push({ file: name, triangles: triangles(doc), bytes: bytes.byteLength });
    }
    manifest.models[id] = { lods };
    cache[id] = { key, entry: manifest.models[id] };
    built++;
    console.log(`${id}: ${lods.map((l) => `${(l.bytes / 1e6).toFixed(2)} MB / ${l.triangles} tris`).join(' → ')}`);
  }
  // Character clip sets (in-place mocap per skeleton).
  manifest.clips = {};
  const clipCache = cache as unknown as Record<string, { key: string; entry: NonNullable<Manifest['clips']>[string] }>;
  for (const set of listClipSets(join(repo, 'assets/animations'))) {
    const key = clipSetKey(set, PIPELINE_VERSION);
    const cachedSet = clipCache[`clips:${set.id}`];
    if (cachedSet?.key === key && existsSync(join(outRoot, cachedSet.entry.file))) {
      manifest.clips[set.id] = cachedSet.entry;
      continue;
    }
    const bytes = await buildClipSet(nodeIO, set);
    const file = `animations/${set.id.replace(/\//g, '__')}.${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}.glb`;
    mkdirSync(join(outRoot, 'animations'), { recursive: true });
    writeFileSync(join(outRoot, file), bytes);
    manifest.clips[set.id] = { file, clips: set.clips };
    clipCache[`clips:${set.id}`] = { key, entry: manifest.clips[set.id]! };
    console.log(`clips ${set.id}: ${(bytes.byteLength / 1e3).toFixed(0)} KB, ${Object.entries(set.clips).map(([n, c]) => `${n} ${c.groundSpeed} m/s`).join(', ')}`);
  }
  writeFileSync(join(outRoot, 'manifest.json'), JSON.stringify(manifest, null, 2));
  writeFileSync(cacheFile, JSON.stringify(cache));
  const total = Object.values(manifest.models).reduce((sum, m) => sum + (m.lods[0]?.bytes ?? 0), 0);
  console.log(`${files.length} models (${built} rebuilt), LOD0 total ${(total / 1e6).toFixed(1)} MB`);
}

async function audit(): Promise<void> {
  const nodeIO = await io();
  const rows: { id: string; mb: number; triangles: number; textures: number; maxTexture: number; skinned: boolean; animations: number }[] = [];
  for (const file of listModels(modelsRoot)) {
    const doc = await nodeIO.read(file);
    const root = doc.getRoot();
    let maxTexture = 0;
    for (const texture of root.listTextures()) {
      const size = texture.getSize();
      if (size) maxTexture = Math.max(maxTexture, size[0], size[1]);
    }
    rows.push({
      id: assetId(modelsRoot, file),
      mb: +(statSync(file).size / 1e6).toFixed(2),
      triangles: triangles(doc),
      textures: root.listTextures().length,
      maxTexture,
      skinned: root.listSkins().length > 0,
      animations: root.listAnimations().length,
    });
  }
  rows.sort((a, b) => b.mb - a.mb);
  console.table(rows);
  mkdirSync(outRoot, { recursive: true });
  writeFileSync(join(outRoot, 'audit.json'), JSON.stringify(rows, null, 2));
}

const command = process.argv[2];
if (command === 'build') await build();
else if (command === 'audit') await audit();
else {
  console.error('usage: cli.ts build|audit');
  process.exit(1);
}
