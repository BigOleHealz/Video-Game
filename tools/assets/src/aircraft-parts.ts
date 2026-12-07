import { createHash } from 'node:crypto';
import { existsSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { PropertyType, type Accessor, type Document, type Material, type NodeIO } from '@gltf-transform/core';
import { dedup, prune, weld } from '@gltf-transform/functions';
import * as THREE from 'three/webgpu';
import { AIRFRAMES, type Airframe } from '../../../packages/client/src/airframes';
import { cutAirframe, preparedAirframeId } from '../../../packages/client/src/airframe-geometry';
import { outputName, type Manifest } from './manifest';

type Entry = Manifest['models'][string];

/** Decode the final, quantized LOD in the same coordinate frame as GLTFLoader, keeping each primitive's material. */
function floatAttribute(a: Accessor): THREE.BufferAttribute {
  const size = a.getElementSize();
  const data = new Float32Array(a.getCount() * size);
  const element = new Array<number>(size);
  for (let i = 0; i < a.getCount(); i++) data.set(a.getElement(i, element), i * size);
  return new THREE.BufferAttribute(data, size);
}

export async function prepareAirframe(doc: Document, frame: Airframe): Promise<number> {
  const root = doc.getRoot();
  const scene = root.getDefaultScene() ?? root.listScenes()[0]!;
  const originalNodes = root.listNodes();
  const originalMeshes = root.listMeshes();
  const source = new THREE.Group();
  const materials = new Map<THREE.Material, Material | null>();
  scene.traverse((node) => {
    for (const prim of node.getMesh()?.listPrimitives() ?? []) {
      const geometry = new THREE.BufferGeometry();
      for (const [semantic, name] of [['POSITION', 'position'], ['NORMAL', 'normal'], ['TEXCOORD_0', 'uv']] as const) {
        const a = prim.getAttribute(semantic);
        if (a) geometry.setAttribute(name, floatAttribute(a));
      }
      const indices = prim.getIndices()?.getArray();
      if (indices) geometry.setIndex(new THREE.BufferAttribute(indices, 1));
      const material = new THREE.MeshBasicMaterial();
      materials.set(material, prim.getMaterial());
      const mesh = new THREE.Mesh(geometry, material);
      mesh.matrixAutoUpdate = false;
      mesh.matrix.fromArray(node.getWorldMatrix());
      source.add(mesh);
    }
  });
  const cut = cutAirframe(frame, source);
  for (const node of originalNodes) node.dispose();
  for (const mesh of originalMeshes) mesh.dispose();
  scene.setExtras({ ...scene.getExtras(), airframePivots: cut.pivots.map((p) => p.toArray()) });
  let triangles = 0;
  const buffer = root.listBuffers()[0]!;
  for (const [part, batch] of [...cut.parts.entries(), [-1, cut.whole] as const]) {
    for (const { geometry, material } of batch) {
      const primitive = doc.createPrimitive().setMaterial(materials.get(material) ?? null);
      for (const [semantic, name] of [['POSITION', 'position'], ['NORMAL', 'normal'], ['TEXCOORD_0', 'uv']] as const) {
        const a = geometry.getAttribute(name);
        if (a) primitive.setAttribute(semantic, doc.createAccessor().setBuffer(buffer)
          .setType(name === 'uv' ? 'VEC2' : 'VEC3').setArray(a.array));
      }
      triangles += geometry.getAttribute('position').count / 3;
      scene.addChild(doc.createNode().setExtras({ airframePart: part }).setMesh(doc.createMesh().addPrimitive(primitive)));
    }
  }
  // Index identical vertices. No simplification, refitting, or texture encoding on the prepared model.
  const geometryOnly = { propertyTypes: [PropertyType.PRIMITIVE, PropertyType.ACCESSOR] };
  await doc.transform(weld(), dedup({ propertyTypes: [PropertyType.ACCESSOR] }), prune({ ...geometryOnly, keepAttributes: true }));
  return triangles;
}

export async function buildAircraftParts(io: NodeIO, out: string, manifest: Manifest, cache: Record<string, { key: string; entry: Entry }>): Promise<void> {
  for (const frame of Object.values(AIRFRAMES)) {
    const source = manifest.models[frame.asset];
    if (!source) continue;
    const id = preparedAirframeId(frame.asset);
    const key = createHash('sha256').update(JSON.stringify(['airframe-parts-v3', frame, source.lods])).digest('hex');
    const cached = cache[id];
    if (cached?.key === key && cached.entry.lods.every((l) => existsSync(join(out, l.file)))) {
      manifest.models[id] = cached.entry;
      continue;
    }
    const lods: Entry['lods'] = [];
    for (const [lod, model] of source.lods.entries()) {
      const doc = await io.read(join(out, model.file));
      const triangles = await prepareAirframe(doc, frame);
      const bytes = await io.writeBinary(doc);
      const file = outputName(id, lod, bytes);
      writeFileSync(join(out, file), bytes);
      lods.push({ file, triangles, bytes: bytes.length });
    }
    manifest.models[id] = { lods };
    cache[id] = { key, entry: { lods } };
  }
}
