import * as THREE from 'three/webgpu';
import { attribute, cos, float, materialColor, mix, mx_noise_float, normalLocal, positionLocal, select, sin, smoothstep, uv, vec3 } from 'three/tsl';

/**
 * The motor pool's finish, on top of its models (the close-up pass after the F-35's, #1026):
 *
 * - The HIMARS's model is untextured: flat olive and flat black, so up close it read as a toy. Its paint is weathered
 *   in soft patches, streaked down its sides, and dusty low down and on its upward faces, as a truck parked on a base
 *   in the sun; its tyres pick up the same dust. All in the model's own metres (a baked `paintAt` attribute), so it
 *   never swims as the truck drives and the dust on a tyre turns with it.
 * - The tank's textures carry a metalness map at full metal factor: it mirrored the sky as chrome. Painted armour is
 *   dielectric, so its metal is cut to a trace.
 * - The Humvee's tyres are a light grey in its texture atlas and drew near white in the sun. Rubber is near black.
 *
 * Each restyle keeps the material's own colour as a factor (materialColor), so armor-view's charred wrecks still darken.
 */

/** The name of the attribute holding each vertex's place in the model's frame (metres), baked by bakePaintFrame. */
export const PAINT_AT = 'paintAt';

/** Dust (linear): a pale khaki, the base's sand and concrete dust. */
const DUST = vec3(0.16, 0.14, 0.1);

/**
 * Bakes each mesh's vertices, in the model's own frame (metres, wheels at y 0), into a `paintAt` attribute for the
 * weathered paint. Meshes under a moving node (a wheel, the pod) are baked at rest, so their dirt moves with them.
 */
export function bakePaintFrame(model: THREE.Object3D): void {
  model.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
  const m = new THREE.Matrix4();
  const v = new THREE.Vector3();
  model.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh || mesh.geometry.getAttribute(PAINT_AT)) return;
    const pos = mesh.geometry.getAttribute('position');
    m.multiplyMatrices(toModel, mesh.matrixWorld);
    const out = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i).applyMatrix4(m);
      out[i * 3] = v.x;
      out[i * 3 + 1] = v.y;
      out[i * 3 + 2] = v.z;
    }
    mesh.geometry.setAttribute(PAINT_AT, new THREE.BufferAttribute(out, 3));
  });
}

/**
 * Weathered vehicle paint over a flat material (the HIMARS's): soft patches of fade, rain streaks down the sides,
 * dust rising from the ground and lying on the upward faces. `dust` scales the dust (tyres take it heavier).
 */
export function weatheredPaint(base: THREE.MeshStandardMaterial, dust = 1): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = `${base.name} (weathered)`;
  m.color.copy(base.color);
  m.side = base.side;
  const p = attribute(PAINT_AT, 'vec3');
  // Sun fade and touched-up panels: broad patches a metre or two across, a finer mottle on top.
  const broad = mx_noise_float(p.mul(0.7));
  const fine = mx_noise_float(p.mul(3.3).add(4.1));
  const fade = broad.mul(0.26).add(fine.mul(0.1)).add(1);
  // Rain streaks: noise stretched tall, darker down the vertical faces.
  const side = float(1).sub(normalLocal.y.abs());
  const streak = mx_noise_float(vec3(p.x.mul(7), p.y.mul(0.45), p.z.mul(7))).max(0).mul(side).mul(0.45);
  // Dust: thick at the wheels, gone by the cab's waist, patchy; and on faces that look up.
  const patch = mx_noise_float(p.mul(1.9).add(11)).mul(0.35).add(0.65);
  const low = smoothstep(1.6, 0.1, p.y);
  const up = smoothstep(0.55, 0.95, normalLocal.y).mul(0.45);
  const dusty = low.mul(0.9).add(up).mul(patch).mul(dust).min(0.9);
  const paint = materialColor.rgb.mul(fade).mul(float(1).sub(streak));
  // The dust darkens with the paint when a wreck is charred (its colour scaled down from the model's).
  const charred = materialColor.g.div(Math.max(base.color.g, 1e-3)).min(1);
  m.colorNode = mix(paint, DUST.mul(charred), dusty);
  // Matt paint, chalkier where dusty.
  m.roughnessNode = float(0.72).add(dusty.mul(0.2)).sub(broad.mul(0.06));
  m.metalnessNode = float(0);
  return m;
}

/**
 * The tank's paint with its metal cut to a trace (painted armour, not chrome), and its track links' see-through gaps
 * cut out (alpha test) rather than blended, so the belts sort and shadow as solid steel (they keep their metal).
 */
export function tankMaterial(m: THREE.Material): THREE.Material {
  const base = m as THREE.MeshStandardMaterial;
  if (!('metalness' in base)) return m;
  const out = base.clone();
  out.name = `${base.name} (painted)`;
  // The track links are bare steel (alpha-cut), and keep their metal.
  if (!out.transparent) out.metalness = 0.08;
  if (out.transparent) {
    out.transparent = false;
    out.alphaTest = 0.5;
    out.depthWrite = true;
  }
  return out;
}

/** Where the Humvee atlas's tyres are: the column of wheel pictures down its right side. */
const HUMVEE_TYRES_FROM_U = 0.815;
/** The tyres' share of their texture's brightness: from a light grey to dark rubber. */
const HUMVEE_RUBBER = 0.36;

/** The Humvee's model materials restyled (by name), or null to keep the model's own. */
export function humveeMaterial(m: THREE.Material): THREE.Material | null {
  if (!/HMMWV_Utility_mat3_D/.test(m.name)) return null;
  const base = m as THREE.MeshStandardMaterial;
  const out = new THREE.MeshStandardNodeMaterial();
  out.name = `${base.name} (rubber)`;
  out.map = base.map;
  out.color.copy(base.color);
  out.side = base.side;
  const tyre = uv().x.fract().greaterThan(HUMVEE_TYRES_FROM_U);
  out.colorNode = materialColor.rgb.mul(select(tyre, float(HUMVEE_RUBBER), float(1)));
  out.roughnessNode = select(tyre, float(0.88), float(base.roughness));
  out.metalness = 0;
  return out;
}

/** The name of the attribute holding a spinning wheel's hub per vertex: (hub y, hub z, 1 / radius, side: -1 left, 1 right, 0 none). */
export const WHEEL_HUB = 'wheelHub';

/**
 * Finds the tank's road wheels, idlers and drive sprockets in its hull geometry (in the hull's frame: metres, nose -Z,
 * x to the right) and bakes each vertex's hub into a `wheelHub` attribute, so the vertex shader can roll them. A wheel
 * is a connected piece, round in side view (as tall as long, 0.45-0.9 m, nothing out past its radius), thin across,
 * outboard and low. Returns how many it found.
 */
export function bakeWheelHubs(geometry: THREE.BufferGeometry): number {
  const pos = geometry.getAttribute('position');
  const n = pos.count;
  const index = geometry.getIndex();
  const parent = Int32Array.from({ length: n }, (_, i) => i);
  const find = (a: number): number => {
    while (parent[a] !== a) a = parent[a] = parent[parent[a]!]!;
    return a;
  };
  const join = (a: number, b: number): void => {
    parent[find(a)] = find(b);
  };
  // Pieces join by their triangles and by corners at the same place (split normals and UV seams).
  const seen = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = `${pos.getX(i).toFixed(4)},${pos.getY(i).toFixed(4)},${pos.getZ(i).toFixed(4)}`;
    const other = seen.get(key);
    if (other === undefined) seen.set(key, i);
    else join(i, other);
  }
  const tris = index ? index.count : n;
  for (let t = 0; t < tris; t += 3) {
    const a = index ? index.getX(t) : t;
    join(index ? index.getX(t + 1) : t + 1, a);
    join(index ? index.getX(t + 2) : t + 2, a);
  }
  const box = new Map<number, number[]>();
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const b = box.get(r) ?? [Infinity, -Infinity, Infinity, -Infinity, Infinity, -Infinity];
    const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    for (let k = 0; k < 3; k++) {
      b[k * 2] = Math.min(b[k * 2]!, p[k]!);
      b[k * 2 + 1] = Math.max(b[k * 2 + 1]!, p[k]!);
    }
    box.set(r, b);
  }
  const hubs = new Map<number, [number, number, number, number]>();
  for (const [r, b] of box) {
    const dx = b[1]! - b[0]!;
    const dy = b[3]! - b[2]!;
    const dz = b[5]! - b[4]!;
    const x = (b[0]! + b[1]!) / 2;
    const y = (b[2]! + b[3]!) / 2;
    if (dy < 0.45 || dy > 0.9 || Math.abs(dy - dz) > 0.08 || dx > 0.7 || Math.abs(x) < 0.9 || y > 1.1) continue;
    // The radius is half the mean of its height and length.
    hubs.set(r, [y, (b[4]! + b[5]!) / 2, 4 / (dy + dz), Math.sign(x)]);
  }
  // Round, not just square: a side-skirt panel as tall as it is long has corners out past its "radius".
  for (let i = 0; i < n; i++) {
    const r = find(i);
    const h = hubs.get(r);
    if (h && Math.hypot(pos.getY(i) - h[0], pos.getZ(i) - h[1]) * h[2] > 1.1) hubs.delete(r);
  }
  const out = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) {
    const h = hubs.get(find(i));
    if (h) out.set(h, i * 4);
  }
  geometry.setAttribute(WHEEL_HUB, new THREE.BufferAttribute(out, 4));
  return hubs.size;
}

/**
 * The tank's wheels rolled in the vertex shader: each vertex with a hub (bakeWheelHubs) turns about its wheel's axle
 * (x) by its side's roll (metres travelled, negative forward) over the wheel's radius. One draw for the whole hull.
 */
export function wheelSpin(left: THREE.UniformNode<"float", number>, right: THREE.UniformNode<"float", number>): THREE.Node {
  const hub = attribute(WHEEL_HUB, 'vec4');
  const angle = select(hub.w.greaterThan(0), right, left).mul(hub.z).mul(hub.w.abs());
  const p = positionLocal;
  const dy = p.y.sub(hub.x);
  const dz = p.z.sub(hub.y);
  const c = cos(angle);
  const sn = sin(angle);
  return vec3(p.x, dy.mul(c).sub(dz.mul(sn)).add(hub.x), dy.mul(sn).add(dz.mul(c)).add(hub.y));
}
