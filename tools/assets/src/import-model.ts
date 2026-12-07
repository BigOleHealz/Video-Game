/**
 * Prepare a downloaded model for assets/models/: bake any skin to its rest pose, drop animations and lamps,
 * flatten the node tree into world space, orient and size it, merge primitives that share a material, decimate to a
 * triangle budget and downscale textures. This is a conversion of someone else's model, not authoring: nothing is
 * modelled or repainted here. The pipeline (`pnpm assets`) still builds the LODs and compressed textures from the
 * result.
 *
 *   tsx src/import-model.ts <in.glb> <out.glb> [--tris 12000] [--error 0.02] [--tex 1024] [--length 5.8] [--rx 0] [--ry 0] [--rz 0]
 *                           [--ground] [--no-join] [--car [--prefix Name_]] [--mirror [--flip-u]] [--color-only] [--paint Material:#rrggbb ...]
 *                           [--bake-colors]
 *
 * --drop Mat_6,Mat_7: drop every primitive with one of those materials first (a parked helicopter, a display stand).
 * --rx/--ry/--rz: rotations in degrees (applied X, then Y, then Z) to put the model's nose on -Z (or -X for the
 * reef fish: see packages/client/src/reef-fish.ts) and its up on +Y. --length scales the longest axis to that many
 * metres. --ground sits the lowest point at y = 0; without it the model is centred on its bounding box.
 * --car: the layout of packages/client/src/car-fleet.ts. The four wheels (nodes named Wheel_FL, _FR, _RL, _RR, tyre
 * and rim meshes alike) move under a `Wheel_XX` pivot at the hub, as `Wh_XX`; parts nobody sees from the street (the
 * engine, underbody gear, door cards, plates, badges) are dropped to save draws and textures. A six-wheeler's middle
 * axle is ML and MR. Nodes named `Pod_N` (a launcher pod, split-wheels --box) move under a `Pod` pivot at the middle
 * of their rear bottom edge (+Z, lowest y), the hinge the pod raises its front about.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { Logger, NodeIO, type Document, type Node, type Primitive } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join, prune, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import sharp from 'sharp';
import { bodyNormals } from './body-normals';

type Mat = number[];
const IDENTITY: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];

/** Column-major 4x4 product a * b. */
function mul(a: ArrayLike<number>, b: ArrayLike<number>): Mat {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r]! += a[k * 4 + r]! * b[c * 4 + k]!;
  return o;
}

function rotation(axis: 0 | 1 | 2, degrees: number): Mat {
  const a = (degrees * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  if (axis === 0) return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 0, 0, 1];
  if (axis === 1) return [c, 0, -s, 0, 0, 1, 0, 0, s, 0, c, 0, 0, 0, 0, 1];
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
}

function apply(m: ArrayLike<number>, x: number, y: number, z: number): [number, number, number] {
  return [m[0]! * x + m[4]! * y + m[8]! * z + m[12]!, m[1]! * x + m[5]! * y + m[9]! * z + m[13]!, m[2]! * x + m[6]! * y + m[10]! * z + m[14]!];
}

/** Inverse-transpose's rotation part is enough for normals once the matrix has no shear: re-normalise after. */
function applyNormal(m: ArrayLike<number>, x: number, y: number, z: number): [number, number, number] {
  const sx = Math.hypot(m[0]!, m[1]!, m[2]!) || 1;
  const sy = Math.hypot(m[4]!, m[5]!, m[6]!) || 1;
  const sz = Math.hypot(m[8]!, m[9]!, m[10]!) || 1;
  const nx = (m[0]! * x) / (sx * sx) + (m[4]! * y) / (sy * sy) + (m[8]! * z) / (sz * sz);
  const ny = (m[1]! * x) / (sx * sx) + (m[5]! * y) / (sy * sy) + (m[9]! * z) / (sz * sz);
  const nz = (m[2]! * x) / (sx * sx) + (m[6]! * y) / (sy * sy) + (m[10]! * z) / (sz * sz);
  const l = Math.hypot(nx, ny, nz) || 1;
  return [nx / l, ny / l, nz / l];
}

/** Bake a primitive into `target` space: skinned primitives through their joints, the rest through the node's world matrix. */
function bake(node: Node, prim: Primitive, extra: Mat): void {
  const position = prim.getAttribute('POSITION')!;
  const normal = prim.getAttribute('NORMAL');
  const skin = node.getSkin();
  const joints = prim.getAttribute('JOINTS_0');
  const weights = prim.getAttribute('WEIGHTS_0');
  let jointMats: Mat[] | null = null;
  if (skin && joints && weights) {
    const ibm = skin.getInverseBindMatrices();
    jointMats = skin.listJoints().map((j, i) => {
      const inv = ibm ? (ibm.getElement(i, new Array<number>(16).fill(0)) as number[]) : IDENTITY;
      return mul(j.getWorldMatrix(), inv);
    });
  }
  const world = jointMats ? IDENTITY : (node.getWorldMatrix() as number[]);
  const p = [0, 0, 0];
  const w = [0, 0, 0, 0];
  const j = [0, 0, 0, 0];
  for (let i = 0; i < position.getCount(); i++) {
    position.getElement(i, p);
    let out: [number, number, number];
    let nout: [number, number, number] | null = null;
    const n = [0, 0, 1];
    if (normal) normal.getElement(i, n);
    if (jointMats && joints && weights) {
      joints.getElement(i, j);
      weights.getElement(i, w);
      const blend = new Array<number>(16).fill(0);
      for (let k = 0; k < 4; k++) if (w[k]! > 0) for (let e = 0; e < 16; e++) blend[e]! += jointMats[j[k]!]![e]! * w[k]!;
      out = apply(blend, p[0]!, p[1]!, p[2]!);
      if (normal) nout = applyNormal(blend, n[0]!, n[1]!, n[2]!);
    } else {
      out = apply(world, p[0]!, p[1]!, p[2]!);
      if (normal) nout = applyNormal(world, n[0]!, n[1]!, n[2]!);
    }
    out = apply(extra, out[0], out[1], out[2]);
    position.setElement(i, out);
    if (normal && nout) normal.setElement(i, applyNormal(extra, nout[0], nout[1], nout[2]));
  }
  if (jointMats) {
    prim.setAttribute('JOINTS_0', null);
    prim.setAttribute('WEIGHTS_0', null);
  }
}

/** Parts of a car nobody sees from the street. */
const CAR_HIDDEN = /^(Door_?inner|Door_.*_Inner|Doorcard|Hood_?inner|Trunk_?(door|lid)?_?inner|Trunkdoor_(inner|card)|Engine|Transfer|Sweepers|pusher|Exhaust|Suspension|Brakes?_|Numberplate|Front_plate|Rear_plate|Badge|.*badges?_|Body_badge|Grill_badge|gearknob|Steering_column|Rarview|Rearview|Front_Splitter|Lightbar|Anthena|Antenna)/i;
const WHEEL = /^Wheel(?:Stock)?_(FL|FR|ML|MR|RL|RR)(_|$)/;
/** A launcher pod cut out by split-wheels --box (nodes Pod_N): it goes under a `Pod` hinge at its rear bottom edge. */
const POD = /^Pod(_|$)/;

export interface ImportOptions {
  tris: number;
  /** Most simplification error, relative to the model's size (default 0.02): raise it for a dense source that stalls above `tris`. */
  error?: number;
  tex: number;
  length: number;
  rx: number;
  ry: number;
  rz: number;
  ground: boolean;
  join: boolean;
  car?: boolean;
  /** With `car`: a prefix the source puts on every node name ("Negotiator80_"), cut off so the part names below match. */
  prefix?: string | undefined;
  /** Mirror the model left to right (a right-hand-drive car becomes left-hand drive): positions, normals, tangents and winding. */
  mirror?: boolean;
  /** With `mirror`: also flip the texture coordinates of the body paint (the material named like "body"), which reads mirrored text the right way round. */
  flipU?: boolean;
  /** Keep only each material's colour texture (flat roughness): for foliage seen from a distance, to save download. */
  colorOnly?: boolean;
  /**
   * Material name to an sRGB colour: its colour texture is dropped for that flat colour. For a source whose colour maps
   * are a single flat tone (the HIMARS ships grey 1024 px fills under its paint): the paint it should be, and no texture.
   */
  paint?: Record<string, string>;
  /** Materials whose primitives are dropped before anything else (a parked helicopter on a destroyer's flight deck). */
  drop?: string[];
  /**
   * Every opaque material without a colour texture becomes a vertex colour on one shared material, so a model built
   * from dozens of flat-coloured parts (a parked airliner: 21 materials) draws in one or two calls. Metalness and
   * roughness go to one plain value; textured and see-through materials keep their own.
   */
  bakeColors?: boolean;
}

export async function importModel(input: Uint8Array, opts: ImportOptions): Promise<Uint8Array> {
  await MeshoptSimplifier.ready;
  const io = new NodeIO().setLogger(new Logger(Logger.Verbosity.WARN)).registerExtensions(ALL_EXTENSIONS);
  const doc: Document = await io.readBinary(input);
  const root = doc.getRoot();
  const scene = root.listScenes()[0]!;

  if (opts.prefix) for (const n of root.listNodes()) if (n.getName().startsWith(opts.prefix)) n.setName(n.getName().slice(opts.prefix.length));

  // Parts of someone else's scene that don't belong in ours, by material (a model's parked helicopter).
  if (opts.drop?.length) {
    for (const n of root.listNodes()) {
      const mesh = n.getMesh();
      if (!mesh) continue;
      for (const prim of mesh.listPrimitives()) if (opts.drop.includes(prim.getMaterial()?.getName() ?? '')) mesh.removePrimitive(prim);
      if (!mesh.listPrimitives().length) n.setMesh(null);
    }
  }

  // Orientation first, so the bounds are measured in the final axes.
  const orient = mul(rotation(2, opts.rz), mul(rotation(1, opts.ry), rotation(0, opts.rx)));
  const nodes = root.listNodes().filter((n) => n.getMesh() && !(opts.car && CAR_HIDDEN.test(n.getName())));
  // Nodes dropped from a car go with their meshes.
  if (opts.car) for (const n of root.listNodes()) if (n.getMesh() && CAR_HIDDEN.test(n.getName())) n.setMesh(null);
  // Give every mesh node its own copy of the mesh, so shared meshes bake once per use.
  for (const node of nodes) {
    const mesh = node.getMesh()!;
    const copy = doc.createMesh(mesh.getName());
    for (const prim of mesh.listPrimitives()) {
      const p = doc.createPrimitive().setMode(prim.getMode()).setMaterial(prim.getMaterial());
      if (prim.getIndices()) p.setIndices(prim.getIndices()!.clone());
      for (const semantic of prim.listSemantics()) p.setAttribute(semantic, prim.getAttribute(semantic)!.clone());
      copy.addPrimitive(p);
    }
    node.setMesh(copy);
  }
  for (const node of nodes) for (const prim of node.getMesh()!.listPrimitives()) bake(node, prim, orient);

  // Bounds, then the normalising transform: scale to length and centre (or ground).
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  const v = [0, 0, 0];
  for (const node of nodes) {
    for (const prim of node.getMesh()!.listPrimitives()) {
      const position = prim.getAttribute('POSITION')!;
      for (let i = 0; i < position.getCount(); i++) {
        position.getElement(i, v);
        for (let a = 0; a < 3; a++) {
          min[a] = Math.min(min[a]!, v[a]!);
          max[a] = Math.max(max[a]!, v[a]!);
        }
      }
    }
  }
  const longest = Math.max(max[0]! - min[0]!, max[1]! - min[1]!, max[2]! - min[2]!);
  const k = opts.length > 0 ? opts.length / longest : 1;
  const cx = (min[0]! + max[0]!) / 2;
  const cz = (min[2]! + max[2]!) / 2;
  const cy = opts.ground ? min[1]! : (min[1]! + max[1]!) / 2;
  const fit: Mat = [k, 0, 0, 0, 0, k, 0, 0, 0, 0, k, 0, -cx * k, -cy * k, -cz * k, 1];
  for (const node of nodes) {
    for (const prim of node.getMesh()!.listPrimitives()) {
      const position = prim.getAttribute('POSITION')!;
      for (let i = 0; i < position.getCount(); i++) {
        position.getElement(i, v);
        position.setElement(i, apply(fit, v[0]!, v[1]!, v[2]!));
      }
    }
  }

  if (opts.mirror) {
    for (const node of nodes) {
      for (const prim of node.getMesh()!.listPrimitives()) {
        const flip = (name: string, w?: boolean): void => {
          const a = prim.getAttribute(name);
          if (!a) return;
          const e = a.getElementSize();
          const tmp = new Array<number>(e).fill(0);
          for (let i = 0; i < a.getCount(); i++) {
            a.getElement(i, tmp);
            tmp[0] = -tmp[0]!;
            if (w && e === 4) tmp[3] = -tmp[3]!;
            a.setElement(i, tmp);
          }
        };
        flip('POSITION');
        flip('NORMAL');
        flip('TANGENT', true);
        // Only the paint's texture: a wheel's hubcap, a grille or a lens drawn from a flipped atlas would land off centre.
        if (opts.flipU && /body/i.test(prim.getMaterial()?.getName() ?? '')) {
          const uv = prim.getAttribute('TEXCOORD_0');
          if (uv) for (let i = 0; i < uv.getCount(); i++) {
            const t = [0, 0];
            uv.getElement(i, t);
            uv.setElement(i, [1 - t[0]!, t[1]!]);
          }
        }
        const idx = prim.getIndices();
        if (idx) for (let i = 0; i + 2 < idx.getCount(); i += 3) {
          const b = idx.getScalar(i + 1);
          idx.setScalar(i + 1, idx.getScalar(i + 2));
          idx.setScalar(i + 2, b);
        }
      }
    }
  }

  // Wheels: positions are in model space now; each corner gets a hub pivot with its meshes in the hub's frame.
  const wheels = new Map<string, Node[]>();
  if (opts.car) {
    for (const node of nodes) {
      const m = WHEEL.exec(node.getName());
      if (m) wheels.set(m[1]!, [...(wheels.get(m[1]!) ?? []), node]);
    }
  }

  // Flatten: one node per mesh at the scene root with an identity transform; drop skins, animations and everything else.
  for (const a of root.listAnimations()) a.dispose();
  for (const s of root.listSkins()) s.dispose();
  for (const node of root.listNodes()) {
    if (!node.getMesh()) continue;
    node.setSkin(null);
    node.setTranslation([0, 0, 0]).setRotation([0, 0, 0, 1]).setScale([1, 1, 1]);
    node.getParentNode()?.removeChild(node);
    scene.addChild(node);
  }
  for (const node of root.listNodes()) if (!node.getMesh()) node.dispose();
  for (const c of scene.listChildren()) if (!c.getMesh()) scene.removeChild(c);
  for (const [corner, group] of wheels) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const node of group) {
      for (const prim of node.getMesh()!.listPrimitives()) {
        const position = prim.getAttribute('POSITION')!;
        for (let i = 0; i < position.getCount(); i++) {
          position.getElement(i, v);
          for (let a = 0; a < 3; a++) {
            lo[a] = Math.min(lo[a]!, v[a]!);
            hi[a] = Math.max(hi[a]!, v[a]!);
          }
        }
      }
    }
    const hub = [(lo[0]! + hi[0]!) / 2, (lo[1]! + hi[1]!) / 2, (lo[2]! + hi[2]!) / 2];
    for (const node of group) {
      for (const prim of node.getMesh()!.listPrimitives()) {
        const position = prim.getAttribute('POSITION')!;
        for (let i = 0; i < position.getCount(); i++) {
          position.getElement(i, v);
          position.setElement(i, [v[0]! - hub[0]!, v[1]! - hub[1]!, v[2]! - hub[2]!]);
        }
      }
    }
    const pivot = doc.createNode(`Wheel_${corner}`).setTranslation(hub as [number, number, number]);
    const holder = doc.createNode(`Wh_${corner}`);
    pivot.addChild(holder);
    scene.addChild(pivot);
    for (const node of group) {
      scene.removeChild(node);
      holder.addChild(node);
    }
  }

  const pod = opts.car ? scene.listChildren().filter((n) => POD.test(n.getName()) && n.getMesh()) : [];
  if (pod.length) {
    const lo = [Infinity, Infinity, Infinity];
    const hi = [-Infinity, -Infinity, -Infinity];
    for (const node of pod) for (const prim of node.getMesh()!.listPrimitives()) {
      const position = prim.getAttribute('POSITION')!;
      for (let i = 0; i < position.getCount(); i++) {
        position.getElement(i, v);
        for (let a = 0; a < 3; a++) {
          lo[a] = Math.min(lo[a]!, v[a]!);
          hi[a] = Math.max(hi[a]!, v[a]!);
        }
      }
    }
    const hinge = [(lo[0]! + hi[0]!) / 2, lo[1]!, hi[2]!];
    for (const node of pod) for (const prim of node.getMesh()!.listPrimitives()) {
      const position = prim.getAttribute('POSITION')!;
      for (let i = 0; i < position.getCount(); i++) {
        position.getElement(i, v);
        position.setElement(i, [v[0]! - hinge[0]!, v[1]! - hinge[1]!, v[2]! - hinge[2]!]);
      }
    }
    const pivot = doc.createNode('Pod').setTranslation(hinge as [number, number, number]);
    scene.addChild(pivot);
    for (const node of pod) {
      scene.removeChild(node);
      pivot.addChild(node);
    }
    console.error(`pod hinge ${hinge.map((n) => n.toFixed(3)).join(',')}, pod box ${lo.map((n) => n.toFixed(3)).join(',')} .. ${hi.map((n) => n.toFixed(3)).join(',')}`);
  }

  if (opts.car) {
    // Where the driver sits (the left seat, behind the wheel), for the fleet's seated drivers: logged, not stored.
    for (const part of ['Steering_wheel', 'Seat']) {
      const lo = [Infinity, Infinity, Infinity];
      const hi = [-Infinity, -Infinity, -Infinity];
      for (const node of nodes) {
        if (!node.getName().toLowerCase().startsWith(part.toLowerCase()) || !node.getMesh()) continue;
        for (const prim of node.getMesh()!.listPrimitives()) {
          const position = prim.getAttribute('POSITION')!;
          for (let i = 0; i < position.getCount(); i++) {
            position.getElement(i, v);
            for (let a = 0; a < 3; a++) {
              lo[a] = Math.min(lo[a]!, v[a]!);
              hi[a] = Math.max(hi[a]!, v[a]!);
            }
          }
        }
      }
      console.error(`${part} bounds (final frame): min ${lo.map((n) => n.toFixed(2)).join(',')} max ${hi.map((n) => n.toFixed(2)).join(',')}`);
    }
  }
  if (opts.car) {
    // Colour maps only: the normal, roughness and occlusion maps would triple a car's texture memory, and a phone
    // draws a car at a few dozen pixels. Plain factors stand in for them.
    for (const material of root.listMaterials()) {
      const name = material.getName();
      // Clearcoat and specular carry their own textures (100 KB each here) a phone could not tell from plain factors.
      for (const ext of material.listExtensions()) material.setExtension(ext.extensionName, null);
      material.setNormalTexture(null).setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null);
      if (/glass/i.test(name)) material.setMetallicFactor(0).setRoughnessFactor(0.05);
      else if (/body|bodycolo/i.test(name)) material.setMetallicFactor(0.3).setRoughnessFactor(0.35);
      // Bright work is a mirror and rubber is dull: plain factors that read as chrome and tyre, not grey plastic.
      else if (/chrome/i.test(name)) material.setMetallicFactor(1).setRoughnessFactor(0.18);
      else if (/tire|tyre/i.test(name)) material.setMetallicFactor(0).setRoughnessFactor(0.85);
      // A wheel rim ("Sedan_Rim"), not trim ("Sedan_Trim", black plastic that reads as polished metal if it matches).
      else if (/(^|_)rim$/i.test(name)) material.setMetallicFactor(0.9).setRoughnessFactor(0.3);
      else if (/taillight|lens/i.test(name)) material.setMetallicFactor(0).setRoughnessFactor(0.15);
      else material.setMetallicFactor(0).setRoughnessFactor(0.6);
    }
  }
  for (const [name, hex] of Object.entries(opts.paint ?? {})) {
    const material = root.listMaterials().find((m) => m.getName() === name);
    if (!material) throw new Error(`--paint: no material named ${name}`);
    const srgb = [1, 3, 5].map((i) => parseInt(hex.replace('#', '').slice(i - 1, i + 1), 16) / 255);
    const linear = srgb.map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    material.setBaseColorTexture(null).setBaseColorFactor([linear[0]!, linear[1]!, linear[2]!, material.getBaseColorFactor()[3]!]);
  }
  if (opts.bakeColors) {
    const painted = doc.createMaterial('Painted').setBaseColorFactor([1, 1, 1, 1]).setMetallicFactor(0.15).setRoughnessFactor(0.45);
    let baked = 0;
    for (const mesh of root.listMeshes()) {
      for (const prim of mesh.listPrimitives()) {
        const m = prim.getMaterial();
        if (!m || m.getBaseColorTexture() || m.getAlphaMode() === 'BLEND' || m.getBaseColorFactor()[3]! < 1) continue;
        const [r, g, b] = m.getBaseColorFactor();
        const n = prim.getAttribute('POSITION')!.getCount();
        const data = new Float32Array(n * 3);
        for (let i = 0; i < n; i++) data.set([r!, g!, b!], i * 3);
        prim.setAttribute('COLOR_0', doc.createAccessor().setType('VEC3').setArray(data).setBuffer(root.listBuffers()[0]!));
        for (const semantic of prim.listSemantics()) if (semantic.startsWith('TEXCOORD_') || semantic === 'TANGENT' || (semantic.startsWith('COLOR_') && semantic !== 'COLOR_0')) prim.setAttribute(semantic, null);
        prim.setMaterial(painted);
        baked++;
      }
    }
    console.error(`baked ${baked} flat-coloured primitives into vertex colours`);
  }
  const steps = [dedup(), prune({ keepLeaves: true }), weld()];
  if (opts.join) steps.push(join({ keepMeshes: false, keepNamed: false }));
  await doc.transform(...steps);
  const total = (): number => root.listMeshes().flatMap((m) => m.listPrimitives()).reduce((n, p) => n + Math.floor((p.getIndices()?.getCount() ?? p.getAttribute('POSITION')!.getCount()) / 3), 0);
  const before = total();
  if (before > opts.tris) {
    await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: opts.tris / before, error: opts.error ?? 0.02, lockBorder: false }));
    // A car's paint is thin shells: simplified, it needs its normals worked out again (body-normals.ts).
    if (opts.car) await doc.transform(bodyNormals());
  }
  if (opts.colorOnly) {
    for (const m of root.listMaterials()) m.setNormalTexture(null).setOcclusionTexture(null).setMetallicRoughnessTexture(null).setMetallicFactor(0).setRoughnessFactor(0.85);
  }
  for (const t of root.listTextures()) if (t.listParents().every((p) => p.propertyType === 'Root')) t.dispose();
  await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [opts.tex, opts.tex] }), prune({ keepLeaves: true }));
  console.error(`${before} -> ${total()} triangles, ${root.listMaterials().length} materials, ${root.listTextures().length} textures`);
  return io.writeBinary(doc);
}

function flag(args: string[], name: string, fallback: number): number {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? Number(args[i + 1]) : fallback;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const [input, output] = args as [string, string];
  const bytes = await importModel(readFileSync(input), {
    tris: flag(args, 'tris', 12000),
    error: flag(args, 'error', 0.02),
    tex: flag(args, 'tex', 1024),
    length: flag(args, 'length', 0),
    rx: flag(args, 'rx', 0),
    ry: flag(args, 'ry', 0),
    rz: flag(args, 'rz', 0),
    ground: args.includes('--ground'),
    join: !args.includes('--no-join'),
    car: args.includes('--car'),
    prefix: args.includes('--prefix') ? args[args.indexOf('--prefix') + 1] : undefined,
    mirror: args.includes('--mirror'),
    flipU: args.includes('--flip-u'),
    colorOnly: args.includes('--color-only'),
    drop: args.includes('--drop') ? args[args.indexOf('--drop') + 1]!.split(',') : [],
    bakeColors: args.includes('--bake-colors'),
    paint: Object.fromEntries(args.flatMap((a, i) => (a === '--paint' ? [args[i + 1]!.split(':') as [string, string]] : []))),
  });
  writeFileSync(output, bytes);
  console.error(`${output}: ${(bytes.byteLength / 1024).toFixed(0)} KB`);
}
