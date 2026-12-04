import * as THREE from "three/webgpu";

/**
 * The submarine's model fitted for the game (shared/sub.ts), in the imported model's own frame (metres before
 * SUB_SCALE, nose -Z, keel at y = 0). The Atlantic Explorer came double-ended, a glass dome at each end, and reduced
 * to a fifth of its triangles those domes had gone to grey facets. So both domes' shells come out of its glass:
 * the bow gets a smooth dome of its own, and the stern is closed with a painted tail cone carrying a ducted propeller,
 * with a small ducted thruster either side of the aft frame. The props are named so each drawn sub can spin its own
 * (`subProps`), with the throttle, the turn and the ballast.
 */

/** The two domes' sphere, measured off the model's glass: centre height, centre distance from amidships, radius. */
const DOME_Y = 1.15;
const DOME_Z = 2.1;
const DOME_R = 0.69;
/** The stern's tail cone (an ellipsoid half over the old dome) and its duct. */
const TAIL_R = 0.74;
const TAIL_LENGTH = 1.0;
const DUCT_Z = DOME_Z + TAIL_LENGTH + 0.12;
const DUCT_R = 0.4;
const DUCT_LENGTH = 0.32;
/** The side thrusters: out from the middle, height and place along. */
const THRUSTER = { x: 1.12, y: 0.82, z: 2.25, r: 0.16, length: 0.24 };

export const SUB_PROP = "sub prop";
export const SUB_THRUSTER_L = "sub thruster L";
export const SUB_THRUSTER_R = "sub thruster R";

/** Drops each glass triangle lying on a dome's shell (both ends) from `mesh`'s geometry, in place. */
function dropDomeGlass(mesh: THREE.Mesh, toModel: THREE.Matrix4): void {
  const g = mesh.geometry;
  const pos = g.getAttribute("position");
  const index = g.getIndex();
  const count = index ? index.count : pos.count;
  const keep: number[] = [];
  const p = new THREE.Vector3();
  const onShell = (i: number): boolean => {
    p.fromBufferAttribute(pos, i).applyMatrix4(toModel);
    const d = Math.hypot(p.x, p.y - DOME_Y, Math.abs(p.z) - DOME_Z);
    return (
      Math.abs(p.z) > DOME_Z - 0.45 && d > DOME_R - 0.16 && d < DOME_R + 0.1
    );
  };
  for (let t = 0; t < count; t += 3) {
    const a = index ? index.getX(t) : t;
    const b = index ? index.getX(t + 1) : t + 1;
    const c = index ? index.getX(t + 2) : t + 2;
    if (onShell(a) && onShell(b) && onShell(c)) continue;
    keep.push(a, b, c);
  }
  const next = g.clone();
  next.setIndex(keep);
  mesh.geometry = next;
}

/** A thin-walled duct round the z axis (a lathed ring with a rounded lip), `r` inside, `length` long. */
function ductGeometry(
  r: number,
  length: number,
  wall: number,
): THREE.BufferGeometry {
  const h = length / 2;
  const pts: THREE.Vector2[] = [];
  const seg = 24;
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    // A rounded-rectangle section: flat inside, bellied outside, round lips.
    const x = r + wall * 0.5 - Math.cos(a) * wall * 0.5;
    const y = -Math.sin(a) * h;
    pts.push(new THREE.Vector2(x, y));
  }
  const g = new THREE.LatheGeometry(pts, 40);
  // Lathe turns about y: lay it along z.
  g.rotateX(Math.PI / 2);
  return g;
}

/** A propeller of `blades` twisted blades round a hub, spinning about z, reaching `r`. */
function propGeometry(
  r: number,
  blades: number,
  hub: number,
): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < blades; i++) {
    // A blade: a thin plate widest two thirds out, pitched about its own length.
    const shape = new THREE.Shape();
    const root = hub * 0.8;
    shape.moveTo(root, -0.05 * r);
    shape.quadraticCurveTo(r * 0.75, -0.42 * r, r * 0.96, -0.08 * r);
    shape.quadraticCurveTo(r, 0.08 * r, r * 0.8, 0.2 * r);
    shape.quadraticCurveTo(r * 0.45, 0.22 * r, root, 0.06 * r);
    shape.closePath();
    const blade = new THREE.ExtrudeGeometry(shape, {
      depth: r * 0.035,
      bevelEnabled: false,
      curveSegments: 8,
    });
    blade.translate(0, 0, -r * 0.0175);
    blade.rotateX(0.55);
    blade.rotateZ((i / blades) * Math.PI * 2);
    parts.push(blade.toNonIndexed());
  }
  const cap = new THREE.SphereGeometry(hub, 16, 10);
  cap.scale(1, 1, 1.6);
  parts.push(cap.toNonIndexed());
  const merged = mergeNonIndexed(parts);
  for (const p of parts) p.dispose();
  return merged;
}

/** Joins non-indexed geometries that share position and normal (and drops the rest). */
function mergeNonIndexed(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  let n = 0;
  for (const p of parts) n += p.getAttribute("position").count;
  const position = new Float32Array(n * 3);
  const normal = new Float32Array(n * 3);
  let o = 0;
  for (const p of parts) {
    if (!p.getAttribute("normal")) p.computeVertexNormals();
    position.set(p.getAttribute("position").array as Float32Array, o * 3);
    normal.set(p.getAttribute("normal").array as Float32Array, o * 3);
    o += p.getAttribute("position").count;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.BufferAttribute(position, 3));
  g.setAttribute("normal", new THREE.BufferAttribute(normal, 3));
  return g;
}

/** A thruster: its duct (fixed) and its prop (named, to spin), round an axis along z at `at`. */
function thruster(
  name: string,
  at: THREE.Vector3,
  r: number,
  length: number,
  metal: THREE.Material,
  dark: THREE.Material,
): THREE.Group {
  const group = new THREE.Group();
  group.userData.subThruster = true;
  group.position.copy(at);
  const duct = new THREE.Mesh(ductGeometry(r, length, r * 0.22), metal);
  group.add(duct);
  const prop = new THREE.Mesh(propGeometry(r * 0.94, 4, r * 0.22), dark);
  prop.name = name;
  group.add(prop);
  // Stator struts from the hub to the duct, a cross behind the prop.
  for (let i = 0; i < 3; i++) {
    const strut = new THREE.Mesh(
      new THREE.BoxGeometry(r * 0.08, r * 1.05, r * 0.06),
      metal,
    );
    strut.position.set(0, 0, length * 0.32);
    strut.rotation.z = (i / 3) * Math.PI * 2;
    strut.geometry.translate(0, r * 0.5, 0);
    group.add(strut);
  }
  return group;
}

/**
 * Fits the sub's model (already placed and scaled; `m` is its root): the dome glass replaced, the stern closed with a
 * tail cone and a ducted propeller, and side thrusters. What it makes is freed with disposeSubParts.
 */
export function fitSub(m: THREE.Object3D, shadows: boolean): void {
  m.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(m.matrixWorld).invert();
  const glassMeshes: THREE.Mesh[] = [];
  m.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    const name = (mesh.material as THREE.Material).name ?? "";
    if (/transparent/i.test(name)) glassMeshes.push(mesh);
  });
  for (const mesh of glassMeshes) {
    const rel = new THREE.Matrix4().multiplyMatrices(toModel, mesh.matrixWorld);
    dropDomeGlass(mesh, rel);
  }

  // The bow dome: a smooth clear cap over the front of the sphere, the frame's ring hiding its back edge.
  const glass = new THREE.MeshStandardNodeMaterial({
    color: 0xc8dde6,
    roughness: 0.04,
    metalness: 0,
    transparent: true,
    opacity: 0.16,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  glass.name = "sub dome glass";
  const domeGeometry = new THREE.SphereGeometry(
    DOME_R,
    48,
    32,
    0,
    Math.PI * 2,
    0,
    Math.PI * 0.56,
  );
  // The cap opens along +y: turn it to face the bow (-z).
  domeGeometry.rotateX(-Math.PI / 2);
  const dome = new THREE.Mesh(domeGeometry, glass);
  dome.name = "sub dome";
  dome.position.set(0, DOME_Y, -DOME_Z);
  dome.renderOrder = 3;
  dome.castShadow = false;
  m.add(dome);

  // The stern: a painted tail cone over the old dome, tapering to the propeller's shaft.
  // Plain paint, the hull's yellow: the hull's own texture is laid out for the hull and smears over a new shape.
  const hullPaint = new THREE.MeshStandardNodeMaterial({
    color: 0xc7a646,
    roughness: 0.62,
    metalness: 0.05,
  });
  hullPaint.name = "sub tail paint";
  const tailGeometry = new THREE.SphereGeometry(
    TAIL_R,
    40,
    24,
    0,
    Math.PI * 2,
    0,
    Math.PI / 2,
  );
  tailGeometry.rotateX(Math.PI / 2);
  tailGeometry.scale(1, 1, TAIL_LENGTH / TAIL_R);
  const tail = new THREE.Mesh(tailGeometry, hullPaint);
  tail.name = "sub tail";
  tail.position.set(0, DOME_Y, DOME_Z - 0.05);
  m.add(tail);

  const metal = new THREE.MeshStandardNodeMaterial({
    color: 0x8e979f,
    roughness: 0.4,
    metalness: 0.8,
  });
  metal.name = "sub duct";
  const dark = new THREE.MeshStandardNodeMaterial({
    color: 0x3a3d40,
    roughness: 0.45,
    metalness: 0.7,
  });
  dark.name = "sub prop";
  const shaft = new THREE.Mesh(
    new THREE.CylinderGeometry(0.05, 0.08, 0.5, 16),
    metal,
  );
  shaft.geometry.rotateX(Math.PI / 2);
  shaft.position.set(0, DOME_Y, DOME_Z + TAIL_LENGTH - 0.05);
  m.add(shaft);
  m.add(
    thruster(
      SUB_PROP,
      new THREE.Vector3(0, DOME_Y, DUCT_Z),
      DUCT_R,
      DUCT_LENGTH,
      metal,
      dark,
    ),
  );
  for (const side of [-1, 1]) {
    m.add(
      thruster(
        side < 0 ? SUB_THRUSTER_L : SUB_THRUSTER_R,
        new THREE.Vector3(side * THRUSTER.x, THRUSTER.y, THRUSTER.z),
        THRUSTER.r,
        THRUSTER.length,
        metal,
        dark,
      ),
    );
  }
  // Everything made here, for disposeSubParts: the glass's trimmed copies, the new parts' geometry and materials.
  const made = new Set<{ dispose(): void }>([
    ...glassMeshes.map((g) => g.geometry),
    glass,
    hullPaint,
    metal,
    dark,
  ]);
  const parts = [
    dome,
    tail,
    shaft,
    ...m.children.filter((c) => c.userData.subThruster === true),
  ];
  for (const part of parts) {
    part.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      made.add(mesh.geometry);
      mesh.castShadow = shadows && mesh !== dome;
      mesh.receiveShadow = mesh !== dome;
    });
  }
  m.userData.subParts = made;
}

/** Frees what fitSub made for model `m` (nothing if it wasn't a fitted sub). */
export function disposeSubParts(m: THREE.Object3D): void {
  const made = m.userData.subParts as Set<{ dispose(): void }> | undefined;
  if (!made) return;
  for (const thing of made) thing.dispose();
  made.clear();
  delete m.userData.subParts;
}

/** One drawn sub's props, found by name on its model's clone. */
export interface SubProps {
  main: THREE.Object3D | null;
  left: THREE.Object3D | null;
  right: THREE.Object3D | null;
  /** Each prop's turn speed now (rad/s), eased toward the controls'. */
  spin: [number, number, number];
}

export function subProps(hull: THREE.Object3D): SubProps {
  return {
    main: hull.getObjectByName(SUB_PROP) ?? null,
    left: hull.getObjectByName(SUB_THRUSTER_L) ?? null,
    right: hull.getObjectByName(SUB_THRUSTER_R) ?? null,
    spin: [0, 0, 0],
  };
}

/** Top speeds of the props (rad/s): fast enough to blur, slow enough that a frame never aliases them backwards much. */
const MAIN_SPIN = 22;
const SIDE_SPIN = 28;

/**
 * Turns the props for a sub going `speed` of `ahead` m/s, turning at `spin` rad/s (positive right) and climbing at
 * `climb` m/s: the main prop with the throttle (backward astern), the side thrusters differential in a turn and
 * together in a climb or a dive. An unmanned sub's props wind down.
 */
export function spinSubProps(
  p: SubProps,
  speed: number,
  ahead: number,
  spin: number,
  climb: number,
  manned: boolean,
  dt: number,
): void {
  const k = 1 - Math.exp(-dt * 3);
  // Manned it idles over slowly; under way it runs with the throttle.
  const main = manned
    ? MAIN_SPIN * Math.max(-1, Math.min(1, speed / ahead)) +
      (Math.abs(speed) < 0.2 ? 2 : 0)
    : 0;
  const turn = Math.max(-1, Math.min(1, spin / 0.75));
  const lift = Math.max(-1, Math.min(1, climb / 2.5));
  const left = manned
    ? SIDE_SPIN * Math.max(-1, Math.min(1, turn + lift * 0.6))
    : 0;
  const right = manned
    ? SIDE_SPIN * Math.max(-1, Math.min(1, -turn + lift * 0.6))
    : 0;
  p.spin[0] += (main - p.spin[0]) * k;
  p.spin[1] += (left - p.spin[1]) * k;
  p.spin[2] += (right - p.spin[2]) * k;
  if (p.main) p.main.rotation.z += p.spin[0] * dt;
  if (p.left) p.left.rotation.z += p.spin[1] * dt;
  if (p.right) p.right.rotation.z -= p.spin[2] * dt;
}
