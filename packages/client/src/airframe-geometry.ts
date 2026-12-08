import * as THREE from 'three/webgpu';
import { labelTriangles, slideTriangles, splitGearSource, STRIPPED } from './airframe-cut';
import type { Airframe } from './airframes';
import { toFloat } from './float-geometry';

export const preparedAirframeId = (id: string): string => id + '-parts';

export interface Built {
  /**
   * Per part (0 the body as broken, then rotors, then each gear box, then each door, then each breakup piece's own
   * triangles): merged geometry per material.
   */
  parts: { geometry: THREE.BufferGeometry; material: THREE.Material }[][];
  /** The body whole (its breakup pieces still on): what's drawn until it goes up, so a whole aircraft costs no extra draws. */
  whole: { geometry: THREE.BufferGeometry; material: THREE.Material }[];
  /** Pivot of each rotor, gear box (its leg's), door hinge and breakup piece (its middle), in model metres. */
  /** Precut meshes are owned by the asset library and can be shared between LODs. */
  assetOwned?: boolean;
  pivots: THREE.Vector3[];
}

/** Cut a model once in the asset build. Older manifests can use the same cuts at load time. */
export function cutAirframe(frame: Airframe, scene: THREE.Object3D, fine?: THREE.Object3D): Built {
  scene.updateMatrixWorld(true);
  fine?.updateMatrixWorld(true);
  const point = new THREE.Vector3();
  /** The labels of the gear legs' boxes and the doors: the parts a fine source stands in for. */
  const gearFrom = 1 + frame.rotors.length;
  const gearTo = gearFrom + frame.gear.reduce((n, g) => n + g.cuts.length, 0) + frame.doors.length;
  const breakup = frame.breakup ?? [];
  const cutPieces = breakup.flatMap((brk, k) => (brk.cut ? [k] : []));
  const boxes = [...frame.gear.flatMap((g) => g.cuts), ...frame.doors.map((door) => door.cut), ...cutPieces.map((k) => breakup[k]!.cut!)];
  /** The label of the first piece box: labels from here on are breakup pieces (cutPieces' order). */
  const firstPiece = 1 + frame.rotors.length + boxes.length - cutPieces.length;
  const pieceBase = firstPiece;
  const nParts = firstPiece + breakup.length;
  // First pass: every mesh flattened into the model's frame and labelled, and each piece's extent.
  const meshes: { flat: THREE.BufferGeometry; labels: Uint8Array; material: THREE.Material }[] = [];
  const extent = breakup.map(() => new THREE.Box3());
  const visit = (fromFine: boolean) => (o: THREE.Object3D) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const whole = toFloat(mesh.geometry).applyMatrix4(mesh.matrixWorld);
    const flat = whole.index ? whole.toNonIndexed() : whole;
    if (flat !== whole) whole.dispose();
    const pos = flat.getAttribute('position');
    if (frame.slides) slideTriangles(pos.array as Float32Array, frame.slides);
    const labels = labelTriangles(pos.array, frame.rotors.map((r) => r.cut), boxes, frame.strip ?? []);
    // With a fine source, the gear comes from it alone: dropped here from the simplified LOD, and only the gear kept from it.
    if (fine) splitGearSource(labels, gearFrom, gearTo, fromFine);
    // Breakup labels move up to one per piece (by its index in breakup, not among the cut ones).
    for (let t = 0; t < labels.length; t++) {
      const l = labels[t]!;
      if (l < firstPiece || l === STRIPPED) continue;
      const k = cutPieces[l - firstPiece]!;
      labels[t] = pieceBase + k;
      for (let c = 0; c < 3; c++) extent[k]!.expandByPoint(point.fromBufferAttribute(pos, t * 3 + c));
    }
    meshes.push({ flat, labels, material: mesh.material as THREE.Material });
  };
  scene.traverse(visit(false));
  fine?.traverse(visit(true));
  const pivots: THREE.Vector3[] = [
    ...frame.rotors.map((r) => new THREE.Vector3(...r.cut.hub)),
    // A leg (every box of it) folds about the top of its first box (the bay).
    ...frame.gear.flatMap((g) => g.cuts.map(() => new THREE.Vector3((g.cuts[0]!.min[0] + g.cuts[0]!.max[0]) / 2, g.cuts[0]!.max[1], (g.cuts[0]!.min[2] + g.cuts[0]!.max[2]) / 2))),
    // A door turns about its hinge: a line along z, so its z is the door's own middle.
    ...frame.doors.map((door) => new THREE.Vector3(door.hinge[0], door.hinge[1], (door.cut.min[2] + door.cut.max[2]) / 2)),
    // A piece tumbles about its middle; a rotor on its own about its hub.
    ...breakup.map((brk, k) => (extent[k]!.isEmpty() ? new THREE.Vector3(...frame.rotors[brk.rotors?.[0] ?? 0]!.cut.hub) : extent[k]!.getCenter(new THREE.Vector3()))),
  ];
  const parts: Built['parts'] = Array.from({ length: nParts }, () => []);
  const wholeBody: Built['whole'] = [];
  for (const { flat, labels, material } of meshes) {
    for (let part = 0; part < nParts; part++) {
      const geo = pick(flat, labels, (l) => l === part);
      if (!geo) continue;
      if (part > 0) geo.translate(-pivots[part - 1]!.x, -pivots[part - 1]!.y, -pivots[part - 1]!.z);
      parts[part]!.push({ geometry: geo, material });
    }
    if (breakup.length) {
      const geo = pick(flat, labels, (l) => l === 0 || (l >= pieceBase && l !== STRIPPED));
      if (geo) wholeBody.push({ geometry: geo, material });
    }
    flat.dispose();
  }
  return { parts, whole: wholeBody, pivots };
}

/** The triangles of `flat` labelled `part`, as a new geometry, or null if there are none. */
function pick(flat: THREE.BufferGeometry, labels: Uint8Array, keep: (label: number) => boolean): THREE.BufferGeometry | null {
  let n = 0;
  for (const l of labels) if (keep(l)) n++;
  if (!n) return null;
  const out = new THREE.BufferGeometry();
  for (const [name, attr] of Object.entries(flat.attributes)) {
    const a = attr as THREE.BufferAttribute;
    const size = a.itemSize;
    const src = a.array as Float32Array;
    const data = new Float32Array(n * 3 * size);
    let o = 0;
    for (let t = 0; t < labels.length; t++) {
      if (!keep(labels[t]!)) continue;
      data.set(src.subarray(t * 3 * size, (t + 1) * 3 * size), o);
      o += 3 * size;
    }
    out.setAttribute(name, new THREE.BufferAttribute(data, size));
  }
  return out;
}

/** Prepared meshes are already in their part's local frame. LOD0 can supply the exact gear for a simplified body. */
export function readAirframe(frame: Airframe, scene: THREE.Object3D, fine?: THREE.Object3D): Built {
  const pivots = (scene.userData.airframePivots as number[][]).map((v) => new THREE.Vector3().fromArray(v));
  const parts: Built['parts'] = Array.from({ length: pivots.length + 1 }, () => []);
  const whole: Built['whole'] = [];
  const gearStart = 1 + frame.rotors.length;
  const gearEnd = gearStart + frame.gear.reduce((n, g) => n + g.cuts.length, 0) + frame.doors.length;
  const collect = (root: THREE.Object3D, gearOnly: boolean): void => {
    root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const part = mesh.userData.airframePart as number;
      if (fine && (part >= gearStart && part < gearEnd) !== gearOnly) return;
      (part === -1 ? whole : parts[part]!).push({ geometry: mesh.geometry, material: mesh.material as THREE.Material });
    });
  };
  collect(scene, false);
  if (fine) collect(fine, true);
  return { parts, whole, pivots, assetOwned: true };
}
