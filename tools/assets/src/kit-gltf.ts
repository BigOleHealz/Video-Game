import { Document } from '@gltf-transform/core';
import { buildKit, KIT_MATERIALS } from './kit';

/**
 * Writes the kit as one glTF document: a node per piece (named by piece id, with its grid info
 * in `extras`) and one primitive per kit material. Materials carry only their name and base
 * factors; the client binds the PBR texture sets from the manifest's `materials` by name, so
 * texture bytes are shared across every piece instead of embedded per mesh.
 */
export function kitDocument(): Document {
  const doc = new Document();
  const buffer = doc.createBuffer();
  const scene = doc.createScene('kit');
  const materials = new Map(KIT_MATERIALS.map((m) => [m, doc.createMaterial(m).setRoughnessFactor(1).setMetallicFactor(0)]));
  for (const [id, piece] of buildKit()) {
    const mesh = doc.createMesh(id);
    for (const [m, part] of piece.parts) {
      const count = part.position.length / 3;
      const prim = doc
        .createPrimitive()
        .setMaterial(materials.get(m)!)
        .setAttribute('POSITION', doc.createAccessor().setType('VEC3').setArray(new Float32Array(part.position)).setBuffer(buffer))
        .setAttribute('NORMAL', doc.createAccessor().setType('VEC3').setArray(new Float32Array(part.normal)).setBuffer(buffer))
        .setAttribute('TEXCOORD_0', doc.createAccessor().setType('VEC2').setArray(new Float32Array(part.uv)).setBuffer(buffer))
        .setIndices(doc.createAccessor().setType('SCALAR').setArray(count > 65535 ? new Uint32Array(part.index) : new Uint16Array(part.index)).setBuffer(buffer));
      mesh.addPrimitive(prim);
    }
    scene.addChild(doc.createNode(id).setMesh(mesh).setExtras({ ...piece.info }));
  }
  return doc;
}
