import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { abs, attribute, float, instancedBufferAttribute, max, mix, mx_noise_float, normalWorld, positionWorld, select, smoothstep, step, vec3 } from 'three/tsl';
import { CONTAINER, CONTAINER_PAINTS, CoralKind, createRng, DEBRIS_SITE, debrisBoxes, PLANE, seabedY, type DebrisBox, type Land, type OutcropGrowth } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { scanMaterial } from './reef-view';
import { causticLight, throughWater } from './water-light';

/**
 * The debris field drawn: the shipping containers (a box each, the corrugation, rails, door bars, paint, rust and
 * fouling all in the shader, one draw for the lot, nothing to download), the loose doors, and the sunken plane (a
 * scan, fetched only once the camera comes within PLANE_RANGE).
 */

/** The plane's model is fetched once the camera is this close (m) to it. */
export const PLANE_RANGE = 260;

type FloatNode = THREE.Node<'float'>;

/**
 * Painted steel, as a container's is (the ribs and rails are in the geometry, containerGeometry). In the box's own
 * frame (attribute position: y up from the base, z along, `hl` its half length): rust bleeds from the bottom and in
 * streaks and patches, silt and algae lie on what faces up, and an open container's door end shows its dark inside.
 */
function steelMaterial(hw: number, height: number, hl: number, paint: THREE.InstancedBufferAttribute, open: THREE.InstancedBufferAttribute | null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.75, metalness: 0.2 });
  m.name = 'debris steel';
  const p = attribute<'vec3'>('position', 'vec3');
  const coat = instancedBufferAttribute(paint, 'vec3' as const) as unknown as ReturnType<typeof vec3>;
  const w = positionWorld;
  // Paint, faded and chalky in patches.
  const fade = mx_noise_float(w.mul(0.35)).mul(0.18).add(0.88);
  let color = coat.mul(fade);
  // Rust: up from the bottom edge, in streaks running down the walls, and in patches.
  const streak = smoothstep(0.25, 0.7, mx_noise_float(vec3(w.x.mul(2.2), w.y.mul(0.25), w.z.mul(2.2)).add(7)));
  const patch = smoothstep(0.35, 0.6, mx_noise_float(w.mul(0.7).add(3)));
  const low = float(1).sub(smoothstep(0, 0.45, p.y));
  const rust = max(max(low, streak.mul(0.6)), patch).clamp(0, 1).mul(0.75);
  const rustColor = mix(vec3(0.2, 0.075, 0.03), vec3(0.42, 0.17, 0.06), smoothstep(-0.3, 0.4, mx_noise_float(w.mul(2.5))));
  color = mix(color, rustColor, rust);
  // On the roof (and anything facing up): silt and a turf of algae, broken up.
  const up = smoothstep(0.55, 0.9, normalWorld.y);
  const turf = smoothstep(-0.25, 0.35, mx_noise_float(w.mul(0.9).add(19)));
  const fouling = mix(vec3(0.26, 0.25, 0.19), vec3(0.17, 0.21, 0.09), smoothstep(-0.2, 0.3, mx_noise_float(w.mul(2.1).add(5))));
  color = mix(color, fouling, up.mul(turf).mul(0.8));
  // An open container: its doors' panel (at the +z end, facing out) is a dark hold; the doors are drawn swung back.
  if (open) {
    const isOpen = instancedBufferAttribute(open, 'float' as const) as unknown as FloatNode;
    // Everything in the door opening (the panel and its bars, inside the frame) reads as the dark hold.
    const inside = step(abs(p.x), hw - 0.17).mul(step(0.17, p.y)).mul(step(p.y, height - 0.17)).mul(step(hl - 0.07, p.z));
    const hold = inside.mul(isOpen);
    color = select(hold.greaterThan(0.5), vec3(0.012, 0.014, 0.015), color);
  }
  // The light comes down: undersides dark.
  const lit = color.mul(smoothstep(-0.9, 0.6, normalWorld.y).mul(0.55).add(0.45));
  m.colorNode = throughWater(lit);
  m.emissiveNode = causticLight(1.1).mul(lit).mul(up.mul(0.8).add(0.2));
  return m;
}

/** A box, its corners at (x0, y0, z0) and (x1, y1, z1). */
function block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0).toNonIndexed();
  g.translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
  g.deleteAttribute('uv');
  return g;
}

/**
 * A ribbed panel in the plane x = `x` (facing `side`, +1 or -1), from z0 to z1 and y0 to y1: trapezoid ribs `period`
 * apart, `depth` deep (pressed in, away from the face). Flat-shaded.
 */
function ribbed(x: number, side: number, z0: number, z1: number, y0: number, y1: number, period: number, depth: number): THREE.BufferGeometry {
  const pos: number[] = [];
  // One period's profile: out, slope in, in, slope out (fractions of the period, inset).
  const profile: [number, number][] = [[0, 0], [0.3, 0], [0.4, depth], [0.9, depth], [1, 0]];
  const count = Math.max(1, Math.round((z1 - z0) / period));
  const step = (z1 - z0) / count;
  const pts: [number, number][] = [];
  for (let i = 0; i < count; i++) for (let k = i === 0 ? 0 : 1; k < profile.length; k++) pts.push([z0 + (i + profile[k]![0]) * step, profile[k]![1]]);
  for (let i = 0; i + 1 < pts.length; i++) {
    const [za, da] = pts[i]!;
    const [zb, db] = pts[i + 1]!;
    const xa = x - side * da;
    const xb = x - side * db;
    // Two triangles, wound to face +x * side.
    if (side < 0) pos.push(xa, y0, za, xb, y0, zb, xb, y1, zb, xa, y0, za, xb, y1, zb, xa, y1, za);
    else pos.push(xa, y0, za, xb, y1, zb, xb, y0, zb, xa, y0, za, xa, y1, za, xb, y1, zb);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * A 40 ft container, its base at y 0, length along z (doors at +z): corner posts, top and bottom rails, ribbed long
 * sides and front end, a roof, and the doors with their four locking bars. About a thousand triangles.
 */
export function containerGeometry(w: number = CONTAINER.w, h: number = CONTAINER.h, l: number = CONTAINER.l): THREE.BufferGeometry {
  const hw = w / 2;
  const hl = l / 2;
  const r = 0.16;
  const parts: THREE.BufferGeometry[] = [];
  // The frame: four corner posts, the four long rails and the end rails.
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) parts.push(block(sx > 0 ? hw - r : -hw, 0, sz > 0 ? hl - r : -hl, sx > 0 ? hw : -hw + r, h, sz > 0 ? hl : -hl + r));
  for (const sx of [-1, 1]) for (const y of [0, h - r]) parts.push(block(sx > 0 ? hw - r : -hw, y, -hl + r, sx > 0 ? hw : -hw + r, y + r, hl - r));
  for (const sz of [-1, 1]) for (const y of [0, h - r]) parts.push(block(-hw + r, y, sz > 0 ? hl - r : -hl, hw - r, y + r, sz > 0 ? hl : -hl + r));
  // The long sides, ribbed, set a little in from the frame.
  for (const sx of [-1, 1]) parts.push(ribbed(sx * (hw - 0.03), sx, -hl + r, hl - r, r, h - r, 0.28, 0.04));
  // The front end, ribbed vertically: turned from a side panel.
  const front = ribbed(hl - 0.03, 1, -hw + r, hw - r, r, h - r, 0.28, 0.04);
  front.rotateY(Math.PI / 2);
  parts.push(front);
  // The roof, a little under the top rails, and the floor.
  parts.push(block(-hw + 0.05, h - 0.06, -hl + 0.05, hw - 0.05, h - 0.03, hl - 0.05));
  parts.push(block(-hw + 0.05, 0.02, -hl + 0.05, hw - 0.05, 0.08, hl - 0.05));
  // The doors: a panel just inside the end frame, a seam down the middle, and four vertical locking bars.
  parts.push(block(-hw + r, r, hl - 0.06, hw - r, h - r, hl - 0.03));
  for (const x of [-0.92, -0.33, 0.33, 0.92]) parts.push(block(x - 0.03, r, hl - 0.03, x + 0.03, h - r, hl + 0.01));
  parts.push(block(-0.012, r, hl - 0.03, 0.012, h - r, hl - 0.015));
  const g = mergeGeometries(parts);
  for (const p of parts) p.dispose();
  return g;
}

/** A box `w` x `h` x `l` standing on its base (y 0 .. h), its own frame centred across and along. */
function boxGeometry(w: number, h: number, l: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, l);
  g.translate(0, h / 2, 0);
  g.deleteAttribute('uv');
  return g;
}

export class DebrisFieldView {
  readonly group = new THREE.Group();
  private readonly meshes: THREE.InstancedMesh[] = [];
  private readonly materials: THREE.Material[] = [];
  private plane: THREE.Mesh | null = null;
  private requested = false;
  private disposed = false;

  constructor(
    private readonly lands: readonly Land[],
    private readonly assets: AssetLibrary | null = null,
    private readonly lod = 1,
  ) {
    this.group.name = 'debris field';
    const boxes = debrisBoxes(lands);
    const containers = boxes.filter((b) => b.h > 1);
    const loose = boxes.filter((b) => b.h <= 1);
    // The doors of the open containers: two leaves each, hinged at the door end's corners and swung out past square.
    const leaves: DebrisBox[] = [];
    for (const b of containers) {
      if (!b.open) continue;
      const c = Math.cos(b.yaw);
      const sn = Math.sin(b.yaw);
      const world = (u: number, v: number) => ({ x: b.x + u * c + v * sn, z: b.z - u * sn + v * c });
      for (const s of [-1, 1]) {
        // Closed, a leaf runs from its hinge toward the middle (local -s x); open by `t` it turns out past the end.
        const t = 1.75 + s * 0.3;
        const dx = -s * Math.cos(t);
        const dz = Math.sin(t);
        const at = world((s * b.w) / 2 + dx * 0.6, b.l / 2 + dz * 0.6);
        leaves.push({ x: at.x, y: b.y + 0.04, z: at.z, yaw: b.yaw + Math.atan2(-dz, dx), w: 1.2, l: 0.06, h: 2.45, paint: b.paint, open: false });
      }
    }
    this.add('debris containers', containers, CONTAINER.w, CONTAINER.h, CONTAINER.l, true);
    this.add('debris doors', [...loose, ...leaves], 1, 1, 1, false);
  }

  /** One instanced mesh of boxes (each scaled from the unit size given), with its paints (and open flags). */
  private add(name: string, boxes: readonly DebrisBox[], w: number, h: number, l: number, withOpen: boolean): void {
    if (!boxes.length) return;
    const geometry = withOpen ? containerGeometry(w, h, l) : boxGeometry(w, h, l);
    const paint = new THREE.InstancedBufferAttribute(new Float32Array(boxes.length * 3), 3);
    const open = new THREE.InstancedBufferAttribute(new Float32Array(boxes.length), 1);
    const material = steelMaterial(w / 2, h, l / 2, paint, withOpen ? open : null);
    const mesh = new THREE.InstancedMesh(geometry, material, boxes.length);
    mesh.name = name;
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    boxes.forEach((b, i) => {
      const scale = new THREE.Vector3(b.w / w, b.h / h, b.l / l);
      mesh.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(b.x, b.y, b.z), q.setFromAxisAngle(up, b.yaw), scale));
      paint.setXYZ(i, ...CONTAINER_PAINTS[b.paint]!);
      open.setX(i, b.open ? 1 : 0);
    });
    mesh.computeBoundingSphere();
    this.meshes.push(mesh);
    this.materials.push(material);
    this.group.add(mesh);
  }

  /** Fetches the plane once the camera is near. */
  update(x: number, z: number): void {
    if (this.requested || this.disposed) return;
    if (Math.hypot(x - PLANE.x, z - PLANE.z) > PLANE_RANGE) return;
    this.requested = true;
    const id = 'reef/sunken-plane';
    if (!this.assets?.has(id)) return;
    void this.assets
      .gltf(id, this.lod)
      .then((g) => {
        if (this.disposed) return;
        g.scene.updateMatrixWorld(true);
        let src: THREE.Mesh | null = null;
        g.scene.traverse((o) => {
          if (!src && (o as THREE.Mesh).isMesh) src = o as THREE.Mesh;
        });
        if (!src) return;
        const found = src as THREE.Mesh;
        const material = scanMaterial(found.material as THREE.MeshStandardMaterial);
        this.materials.push(material);
        const mesh = new THREE.Mesh(found.geometry, material);
        mesh.name = 'sunken plane';
        const at = new THREE.Matrix4().compose(new THREE.Vector3(PLANE.x, seabedY(this.lands, PLANE.x, PLANE.z) - PLANE.bed, PLANE.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), PLANE.yaw), new THREE.Vector3(1, 1, 1));
        mesh.matrixAutoUpdate = false;
        mesh.matrix.multiplyMatrices(at, found.matrixWorld);
        this.plane = mesh;
        this.group.add(mesh);
      })
      .catch((e: unknown) => console.warn('sunken plane failed to load', e));
  }

  /** Whether the plane is drawn (tests, the debug hook). */
  get planeReady(): boolean {
    return this.plane !== null;
  }

  dispose(): void {
    this.disposed = true;
    for (const m of this.meshes) {
      m.geometry.dispose();
      m.dispose();
    }
    for (const m of this.materials) m.dispose();
    this.group.clear();
  }
}

/**
 * Sea fans, sponges and rods on the containers' roofs, a couple each (none on the doors). Seeded; drawn by
 * SeabedGrowth with the rest.
 */
export function debrisGrowth(lands: readonly Land[], seed = 0xdeb6): OutcropGrowth[] {
  const rng = createRng(seed);
  const out: OutcropGrowth[] = [];
  for (const b of debrisBoxes(lands)) {
    if (b.h < 1) continue;
    const n = 1 + Math.floor(rng.next() * 3);
    const c = Math.cos(b.yaw);
    const s = Math.sin(b.yaw);
    for (let i = 0; i < n; i++) {
      const u = (rng.next() - 0.5) * (b.w - 0.5);
      const v = (rng.next() - 0.5) * (b.l - 1);
      const roll = rng.next();
      const kind = roll < 0.35 ? CoralKind.SeaFan : roll < 0.7 ? CoralKind.TubeSponge : CoralKind.SeaRod;
      const scale = kind === CoralKind.SeaFan ? 0.9 + rng.next() * 0.9 : 0.7 + rng.next() * 0.7;
      out.push({ kind, x: b.x + u * c + v * s, y: b.y + b.h - 0.04, z: b.z - u * s + v * c, yaw: rng.next() * Math.PI * 2, scale });
    }
  }
  return out;
}

/** The site's middle, for the map and the debug hook. */
export const DEBRIS_CENTRE = { x: DEBRIS_SITE.x, z: DEBRIS_SITE.z };
