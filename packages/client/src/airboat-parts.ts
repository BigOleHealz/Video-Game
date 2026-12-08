import * as THREE from 'three/webgpu';
import { rotorDiscMaterial, ROTOR_BLADES_UNTIL, ROTOR_DISC_FROM, ROTOR_SMEAR_REV } from './aircraft-look';

/**
 * Sawgrass Island's airboat fitted for the game (#1074): its three-bladed fan comes merged into the hull scan, so it
 * sat still as a dark star in the cage while the boat flew. `fitAirboat` cuts the blades out (by position, in the
 * model's own frame: bow -Z, its flat bottom at y 0) into a group that turns about the fan's shaft, and lays a blur disc
 * in the blades' plane that stands in for them once the fan is turning fast, as the helicopters' rotors do
 * (aircraft-look.ts). `spinAirboatFan` runs them from the boat's speed each frame.
 */

/** The fan's hub (model metres), measured off the scan: the shaft runs along z. */
export const FAN_HUB: readonly [number, number, number] = [0, 1.1, 1.43];
/** The blades' disc: radius and how far either side of the hub's plane (along z) a blade triangle may reach (m). */
export const FAN_RADIUS = 0.97;
const FAN_BAND = 0.12;
/** Below this height the disc is the cage's lower frame bar, not a blade (the lowest tips are at ~0.6 m). */
const FAN_FLOOR = 0.5;
export const FAN_BLADES = 3;
/** The airboat's finish in place of the scan's MR map: metalness, roughness, and a linear shade on its base colour. */
export const AIRBOAT_FINISH = { metalness: 0.15, roughness: 0.75, shade: 0.4 } as const;

export const AIRBOAT_FAN = 'airboat fan';
export const AIRBOAT_FAN_DISC = 'airboat fan disc';
export const AIRBOAT_CAGE = 'airboat cage';

/** The fan's guard cage (rings, struts and wire screens), measured off the scan: the span along z round its middle. */
const CAGE_Z = 1.32;
const CAGE_HALF_DEPTH = 0.47;
const CAGE_RADIUS = 1.2;
/** A cage triangle reaches out past this from the shaft; the engine and its mounts stay inside it. */
const CAGE_REACH = 0.6;

/** Whether a triangle (model frame) belongs to the fan's guard cage: in its span, above the floor, out past the engine. */
export function inCage(t: readonly { x: number; y: number; z: number }[]): boolean {
  let reach = false;
  for (const q of t) {
    const r2 = (q.x - FAN_HUB[0]) ** 2 + (q.y - FAN_HUB[1]) ** 2;
    if (Math.abs(q.z - CAGE_Z) > CAGE_HALF_DEPTH || q.y < FAN_FLOOR - 0.05 || r2 > CAGE_RADIUS * CAGE_RADIUS) return false;
    if (r2 >= CAGE_REACH * CAGE_REACH) reach = true;
  }
  return reach;
}

/** Whether a point (model frame) is inside the blades' disc. */
export function inFan(x: number, y: number, z: number): boolean {
  const dx = x - FAN_HUB[0];
  const dy = y - FAN_HUB[1];
  return Math.abs(z - FAN_HUB[2]) <= FAN_BAND && dx * dx + dy * dy <= FAN_RADIUS * FAN_RADIUS && y >= FAN_FLOOR;
}

/**
 * Cuts the fan's blades out of model `m` (as placed by MarineView: scaled, turned and sat) into a group named
 * AIRBOAT_FAN at the hub, and adds the blur disc (AIRBOAT_FAN_DISC). What it makes is freed with disposeAirboatParts.
 */
export function fitAirboat(m: THREE.Object3D): void {
  m.updateMatrixWorld(true);
  const toModel = new THREE.Matrix4().copy(m.matrixWorld).invert();
  const made = new Set<{ dispose(): void }>();
  const fan = new THREE.Group();
  fan.name = AIRBOAT_FAN;
  fan.position.set(FAN_HUB[0], FAN_HUB[1], FAN_HUB[2]);
  const meshes: THREE.Mesh[] = [];
  m.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) meshes.push(o as THREE.Mesh);
  });
  // The scan's MR map is glossy (roughness ~0.4-0.7) and ~0.75 metal nearly everywhere (painted hull, seat, deck and
  // cage alike), and its deck and cage are a light grey: in the game's sky light every part mirrored the sky and the boat
  // read as a pale glass box. Painted, scuffed aluminium instead: one matte, mostly dielectric finish, a shade darker.
  for (const mesh of meshes) {
    const mat = mesh.material as THREE.MeshStandardMaterial;
    if (!mat.isMeshStandardMaterial || mat.userData.airboatFinish) continue;
    mat.userData.airboatFinish = true;
    mat.metalnessMap = null;
    mat.roughnessMap = null;
    mat.metalness = AIRBOAT_FINISH.metalness;
    mat.roughness = AIRBOAT_FINISH.roughness;
    mat.color.setScalar(AIRBOAT_FINISH.shade);
    mat.needsUpdate = true;
  }
  for (const mesh of meshes) {
    const rel = new THREE.Matrix4().multiplyMatrices(toModel, mesh.matrixWorld);
    const g = mesh.geometry;
    const pos = g.getAttribute('position');
    const index = g.getIndex();
    const count = index ? index.count : pos.count;
    const body: number[] = [];
    const blades: number[] = [];
    const cage: number[] = [];
    const v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    for (let t = 0; t < count; t += 3) {
      const ids = [0, 1, 2].map((k) => (index ? index.getX(t + k) : t + k));
      ids.forEach((id, k) => v[k]!.fromBufferAttribute(pos, id).applyMatrix4(rel));
      const list = v.every((q) => inFan(q.x, q.y, q.z)) ? blades : inCage(v) ? cage : body;
      list.push(...ids);
    }
    if (!blades.length && !cage.length) continue;
    const part = (ids: number[]): THREE.BufferGeometry => {
      const geometry = g.clone();
      geometry.setIndex(ids);
      made.add(geometry);
      return geometry;
    };
    mesh.geometry = part(body);
    // Placed as the mesh was in the model, less `origin` (where the piece's parent stands in the model).
    const piece = (ids: number[], origin: THREE.Vector3 | null): THREE.Mesh => {
      const it = new THREE.Mesh(part(ids), mesh.material);
      rel.decompose(it.position, it.quaternion, it.scale);
      if (origin) it.position.sub(origin);
      it.receiveShadow = true;
      return it;
    };
    // The blades hang from the hub. No shadow: the hull's merged shadow proxy would freeze theirs in one place.
    if (blades.length) {
      const it = piece(blades, fan.position);
      it.castShadow = false;
      fan.add(it);
    }
    // The cage casts none either: the merged proxy draws every triangle solid, and its wire-mesh screens are cut-out
    // texture, so they cast a solid black block on the water beside the boat.
    if (cage.length) {
      const it = piece(cage, null);
      it.name = AIRBOAT_CAGE;
      it.castShadow = false;
      m.add(it);
    }
  }
  if (!fan.children.length) {
    if (made.size) m.userData.airboatParts = made;
    return;
  }
  m.add(fan);
  // The disc faces along the shaft (a circle lies in its xy plane), a hair aft of the blades so it sorts behind them.
  const discGeometry = new THREE.CircleGeometry(1, 48);
  const discMaterial = rotorDiscMaterial(FAN_BLADES);
  const disc = new THREE.Mesh(discGeometry, discMaterial);
  disc.name = AIRBOAT_FAN_DISC;
  disc.position.set(FAN_HUB[0], FAN_HUB[1], FAN_HUB[2] + 0.02);
  // Mirrored, so its smears trail blades that turn clockwise seen from astern (rotorDiscMaterial's trail the other way).
  disc.scale.set(-FAN_RADIUS * 0.93, FAN_RADIUS * 0.93, FAN_RADIUS * 0.93);
  disc.visible = false;
  disc.castShadow = false;
  disc.renderOrder = 1;
  m.add(disc);
  made.add(discGeometry).add(discMaterial);
  m.userData.airboatParts = made;
}

/** Frees what fitAirboat made for model `m` (nothing if it wasn't a fitted airboat). */
export function disposeAirboatParts(m: THREE.Object3D): void {
  const made = m.userData.airboatParts as Set<{ dispose(): void }> | undefined;
  if (!made) return;
  for (const thing of made) thing.dispose();
  made.clear();
  delete m.userData.airboatParts;
}

/** One drawn airboat's fan, found by name on its model's clone. */
export interface AirboatFan {
  blades: THREE.Object3D | null;
  disc: THREE.Object3D | null;
  /** The fan's speed now (0 stopped .. 1 flat out), eased toward the throttle's. */
  rpm: number;
}

export function airboatFan(hull: THREE.Object3D): AirboatFan {
  return { blades: hull.getObjectByName(AIRBOAT_FAN) ?? null, disc: hull.getObjectByName(AIRBOAT_FAN_DISC) ?? null, rpm: 0 };
}

/** The fan's speed at idle (manned, still) and its turn rate flat out (rad/s, at which the disc has long taken over). */
export const FAN_IDLE = 0.3;
const FAN_SPIN = 40;

/** The fan speed the boat asks for: idling while manned, up with its speed (forward or astern), stopped unmanned. */
export function fanTarget(speed: number, ahead: number, manned: boolean): number {
  if (!manned) return 0;
  return Math.min(1, FAN_IDLE + (1 - FAN_IDLE) * Math.min(1, Math.abs(speed) / ahead) * 1.4);
}

/**
 * Turns the fan for a boat going `speed` of `ahead` m/s: it spools up and down over about half a second, the blades give
 * way to the blur disc once fast (screen captures strobe real blades into looking still), and the disc drifts slowly.
 */
export function spinAirboatFan(f: AirboatFan, speed: number, ahead: number, manned: boolean, dt: number): void {
  const target = fanTarget(speed, ahead, manned);
  f.rpm += (target - f.rpm) * (1 - Math.exp(-dt * (target > f.rpm ? 2.5 : 1.2)));
  if (f.blades) {
    // Seen from astern the fan turns clockwise (the disc is mirrored to match).
    f.blades.rotation.z = (f.blades.rotation.z - f.rpm * FAN_SPIN * dt) % (Math.PI * 2);
    f.blades.visible = f.rpm < ROTOR_BLADES_UNTIL;
  }
  if (f.disc) {
    f.disc.visible = f.rpm > ROTOR_DISC_FROM;
    f.disc.rotation.z = (f.disc.rotation.z - dt * Math.PI * 2 * ROTOR_SMEAR_REV * f.rpm) % (Math.PI * 2);
  }
}
