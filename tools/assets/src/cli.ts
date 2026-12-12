import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { Logger, NodeIO, type Document } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { assetId, isFlatNormal, lodError, lodTextureSize, LOCK_BORDERS, LOD_ERRORS, LOD_RATIOS, NEAR_LOD_ERRORS, modelLodRatios, STREET_LOD, MATERIAL_SIZES, outputName, type Manifest, type MaterialEntry } from './manifest';
import { buildAircraftParts } from './aircraft-parts';
import { kitDocument } from './kit-gltf';
import { buildAudio } from './audio';
import { buildMenu } from './menu';
import { buildClipSet, clipSetKey, listClipSets } from './animations';
import { precompress } from './precompress';
import { buildMiamiTables } from './miami/build';
import { Ktx2Cache } from './ktx2-cache';
import { nameTexturesByContent } from './texture-names';
import { FAR_LOD_ERRORS, FAR_LODS, sloppySimplify } from './sloppy-lod';
import { bodyNormals, RENORMAL_MODELS } from './body-normals';
import { encoderPool, KTX2_VERSION, SAME_DETAIL_DB, upscaleFidelity } from './ktx2';
import { MAX_KTX2_GROWTH, originalImages, texturesToKtx2 } from './ktx2-gltf';

const repo = resolve(import.meta.dirname, '../../..');
const modelsRoot = join(repo, 'assets/models');
const outRoot = join(repo, 'dist-assets');
const cacheFile = join(outRoot, '.cache.json');
/** Bump to rebuild everything after a pipeline change. */
const PIPELINE_VERSION = 8;
/** Bump to re-encode the material maps only. */
const MATERIAL_VERSION = 5;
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

async function io(): Promise<NodeIO> {
  await MeshoptEncoder.ready;
  return new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': (await import('meshoptimizer')).MeshoptDecoder });
}

async function build(): Promise<void> {
  const nodeIO = await io();
  await MeshoptSimplifier.ready;
  mkdirSync(outRoot, { recursive: true });
  const cache: Record<string, { key: string; entry: Manifest['models'][string] }> = existsSync(cacheFile) ? JSON.parse(readFileSync(cacheFile, 'utf8')) : {};
  const manifest: Manifest = { version: 1, models: {} };
  const files = listModels(modelsRoot);
  let built = 0;
  // Started on the first encode the cache doesn't have, so a build that reads every encode from it starts no workers.
  const encoders: { pool?: ReturnType<typeof encoderPool> } = {};
  const ktx2Cache = new Ktx2Cache(join(repo, 'assets/ktx2-cache'), (job) => (encoders.pool ??= encoderPool()).encode(job));
  const ktxTotals = { converted: 0, kept: 0, webpBytes: 0, ktx2Bytes: 0, texels: 0 };
  for (const file of files) {
    const id = assetId(modelsRoot, file);
    const source = readFileSync(file);
    const key = createHash('sha256').update(source).update(`v${PIPELINE_VERSION} ktx2=false${FAR_LODS[id] ? ` far=${FAR_LODS[id]}` : ''}${FAR_LOD_ERRORS[id] ? ` farError=${FAR_LOD_ERRORS[id]}` : ''}${LOD_ERRORS[id] ? ` error=${LOD_ERRORS[id]}` : ''}${NEAR_LOD_ERRORS[id] ? ` near=${NEAR_LOD_ERRORS[id]}` : ''}${id.startsWith('props/street/') ? ` street=${STREET_LOD}` : ''}${RENORMAL_MODELS.has(id) ? ' renormal' : ''}${LOD_RATIOS[id] ? ` ratios=${LOD_RATIOS[id].join('/')}` : ''}${LOCK_BORDERS.has(id) ? ' lockBorder' : ''}`).digest('hex');
    const cached = cache[id];
    if (cached?.key === key && cached.entry.lods.every((l) => existsSync(join(outRoot, l.file)))) {
      manifest.models[id] = cached.entry;
      continue;
    }
    const lods: Manifest['models'][string]['lods'] = [];
    const sourceTriangles = triangles(await nodeIO.readBinary(source));
    const ratios = modelLodRatios(id, sourceTriangles);
    const far = FAR_LODS[id];
    for (const [lod, ratio] of [...ratios, ...(far ? [far] : [])].entries()) {
      const doc = await nodeIO.readBinary(source);
      const originals = originalImages(doc);
      const steps = [dedup(), prune(), weld()];
      // A model whose regular LODs stall gets one more, sloppy simplified (sloppy-lod.ts).
      if (lod >= ratios.length) steps.push(sloppySimplify(MeshoptSimplifier, ratio, FAR_LOD_ERRORS[id]));
      // The last LOD is only seen from far away, so it may drift further from the source to reach its ratio (lodError).
      else if (ratio < 1) steps.push(simplify({ simplifier: MeshoptSimplifier, ratio, error: lodError(id, lod), ...(LOCK_BORDERS.has(id) ? { lockBorder: true } : {}) }));
      // A car's paint shells need their normals worked out again once simplified (body-normals.ts).
      if (ratio < 1 && RENORMAL_MODELS.has(id)) steps.push(bodyNormals());
      // Lower LODs are seen from further away, so they get smaller textures.
      const size = lodTextureSize(id, lod, MAX_TEXTURE);
      steps.push(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size] }));
      await doc.transform(...steps);
      // Large textures that don't grow much as KTX2 become GPU-compressed (ktx2-gltf.ts).
      const k = await texturesToKtx2(doc, originals, ktx2Cache);
      for (const key of Object.keys(ktxTotals) as (keyof typeof ktxTotals)[]) ktxTotals[key] += k[key];
      await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
      nameTexturesByContent(doc);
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
  await buildAircraftParts(nodeIO, outRoot, manifest, cache);
  await encoders.pool?.close();
  ktx2Cache.save(built === files.length);
  if (ktx2Cache.misses) console.log(`${ktx2Cache.misses} model texture encodes were new: commit assets/ktx2-cache so deploys reuse them`);
  if (ktxTotals.converted || ktxTotals.kept) {
    const t = ktxTotals;
    console.log(`model textures as KTX2: ${t.converted} (${(t.webpBytes / 1e6).toFixed(1)} MB WebP -> ${(t.ktx2Bytes / 1e6).toFixed(1)} MB, ${(t.texels / 1e6).toFixed(0)} Mtexels), ${t.kept} left WebP (KTX2 would grow them past ${MAX_KTX2_GROWTH}x)`);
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
  // The building kit, generated from code (kit.ts) rather than read from a source GLB.
  const kitKey = createHash('sha256')
    .update(readFileSync(join(import.meta.dirname, 'kit.ts')))
    .update(readFileSync(join(import.meta.dirname, 'kit-gltf.ts')))
    .update(`v${PIPELINE_VERSION}`)
    .digest('hex');
  const cachedKit = cache[KIT_ID];
  if (cachedKit?.key === kitKey && cachedKit.entry.lods.every((l) => existsSync(join(outRoot, l.file)))) {
    manifest.models[KIT_ID] = cachedKit.entry;
  } else {
    const doc = kitDocument();
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'medium' }));
    const bytes = await nodeIO.writeBinary(doc);
    const name = outputName(KIT_ID, 0, bytes);
    mkdirSync(dirname(join(outRoot, name)), { recursive: true });
    writeFileSync(join(outRoot, name), bytes);
    manifest.models[KIT_ID] = { lods: [{ file: name, triangles: triangles(doc), bytes: bytes.byteLength }] };
    cache[KIT_ID] = { key: kitKey, entry: manifest.models[KIT_ID] };
    console.log(`${KIT_ID}: ${(bytes.byteLength / 1e3).toFixed(0)} KB / ${triangles(doc)} tris, ${doc.getRoot().listNodes().length} pieces`);
  }
  manifest.materials = await buildMaterials(cache as unknown as Record<string, { key: string; entry: MaterialEntry }>);
  manifest.audio = buildAudio(repo, outRoot);
  manifest.menu = buildMenu(repo, outRoot);
  manifest.environments = buildEnvironments();
  manifest.miami = buildMiamiTables(repo, outRoot, cache as unknown as Parameters<typeof buildMiamiTables>[2]);
  writeFileSync(join(outRoot, 'manifest.json'), JSON.stringify(manifest, null, 2));
  const packed = precompress(outRoot);
  if (packed.files) console.log(`brotli: ${packed.files} files, ${(packed.raw / 1e6).toFixed(1)} → ${(packed.compressed / 1e6).toFixed(1)} MB`);
  writeFileSync(cacheFile, JSON.stringify(cache));
  const total = Object.values(manifest.models).reduce((sum, m) => sum + (m.lods[0]?.bytes ?? 0), 0);
  console.log(`${files.length} models (${built} rebuilt), LOD0 total ${(total / 1e6).toFixed(1)} MB`);
}

const KIT_ID = 'kit/building-kit';

/** Image-based lighting for interiors (assets/environments/*.hdr), copied under content-hashed names. */
function buildEnvironments(): Record<string, string> {
  const root = join(repo, 'assets/environments');
  const out: Record<string, string> = {};
  if (!existsSync(root)) return out;
  mkdirSync(join(outRoot, 'environments'), { recursive: true });
  for (const f of readdirSync(root).filter((n) => n.endsWith('.hdr'))) {
    const bytes = readFileSync(join(root, f));
    const name = `environments/${f.replace(/\.hdr$/, '')}.${createHash('sha256').update(bytes).digest('hex').slice(0, 10)}.hdr`;
    writeFileSync(join(outRoot, name), bytes);
    out[f.replace(/\.hdr$/, '')] = name;
  }
  return out;
}
const materialsRoot = join(repo, 'assets/materials');

/** Resizes each material's color, normal and ORM maps to every tier size, as mipmapped KTX2 GPU textures (ktx2.ts). */
async function buildMaterials(cache: Record<string, { key: string; entry: MaterialEntry }>): Promise<Record<string, MaterialEntry>> {
  const config = JSON.parse(readFileSync(join(materialsRoot, 'materials.json'), 'utf8')) as Record<string, { tile: number }>;
  const out: Record<string, MaterialEntry> = {};
  let pool: ReturnType<typeof encoderPool> | null = null;
  const builds: Promise<void>[] = [];
  for (const [id, { tile }] of Object.entries(config)) {
    const flatNormal = isFlatNormal((await sharp(join(materialsRoot, id, 'normal.jpg')).stats()).channels);
    const maps = flatNormal ? (['color', 'orm'] as const) : (['color', 'normal', 'orm'] as const);
    const hash = createHash('sha256').update(`v${PIPELINE_VERSION}.${MATERIAL_VERSION}.ktx${KTX2_VERSION} tile=${tile}`);
    for (const m of maps) hash.update(readFileSync(join(materialsRoot, id, `${m}.jpg`)));
    const key = hash.digest('hex');
    const cached = cache[`material:${id}`];
    if (cached?.key === key && Object.values(cached.entry.sizes).every((s) => Object.values(s).every((f) => existsSync(join(outRoot, f))))) {
      out[id] = cached.entry;
      continue;
    }
    pool ??= encoderPool();
    const encoder = pool;
    // Every map encodes at once on the pool; a larger size whose map has no detail beyond the smaller one reuses its file.
    const ascending = [...MATERIAL_SIZES].sort((a, b) => a - b);
    const jobs: Promise<{ size: number; m: (typeof maps)[number]; file: string; bytes: number; reused: boolean }>[] = [];
    for (const m of maps) {
      const source = join(materialsRoot, id, `${m}.jpg`);
      const files = new Map<number, Promise<{ file: string; bytes: number }>>();
      for (const [i, size] of ascending.entries()) {
        const reuse = i > 0 && (await upscaleFidelity(source, size)) >= SAME_DETAIL_DB;
        const file = reuse
          ? files.get(ascending[i - 1]!)!.then((f) => ({ file: f.file, bytes: 0 }))
          : encoder.encode({ source, width: size, height: size, kind: m, flip: true }).then((ktx2) => {
              const name = `materials/${id}.${m}.${size}.${createHash('sha256').update(ktx2).digest('hex').slice(0, 10)}.ktx2`;
              mkdirSync(join(outRoot, 'materials'), { recursive: true });
              writeFileSync(join(outRoot, name), ktx2);
              return { file: name, bytes: ktx2.byteLength };
            });
        files.set(size, file);
        jobs.push(file.then((f) => ({ size, m, ...f, reused: reuse })));
      }
    }
    builds.push(
      Promise.all(jobs).then((done) => {
        const sizes = Object.fromEntries(MATERIAL_SIZES.map((size) => [size, Object.fromEntries(done.filter((d) => d.size === size).map((d) => [d.m, d.file]))])) as MaterialEntry['sizes'];
        out[id] = { tile, sizes };
        cache[`material:${id}`] = { key, entry: out[id] };
        const bytes = done.reduce((sum, d) => sum + d.bytes, 0);
        const halved = done.filter((d) => d.reused).map((d) => `${d.m} ${d.size}`);
        console.log(`material ${id}: ${(bytes / 1e3).toFixed(0)} KB across ${MATERIAL_SIZES.join(' and ')} px${flatNormal ? ' (flat normal map left out)' : ''}${halved.length ? ` (half size, no finer detail: ${halved.join(', ')})` : ''}`);
      }),
    );
  }
  try {
    await Promise.all(builds);
  } finally {
    await pool?.close();
  }
  // Same key order as materials.json, so the manifest doesn't reshuffle with encode timing.
  return Object.fromEntries(Object.keys(config).filter((id) => out[id]).map((id) => [id, out[id]!]));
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
