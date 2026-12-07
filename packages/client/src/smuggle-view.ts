import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  BUYER_PED_ID,
  BUYER_BOAT_ID,
  buyerSpots,
  createBoat,
  FALL_TICKS,
  landed,
  MAX_SMUGGLE_PACKAGES,
  packageY,
  passEnd,
  planeAt,
  PLANE_ALTITUDE,
  PLANE_SPEED,
  SmugglePhase,
  TICK_HZ,
  VehicleModel,
  WATER_LEVEL,
  type BuyerSpot,
  type Land,
  type PedSnapshot,
  type SmuggleStateMessage,
  type VehicleSnapshot,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import { releaseClone } from './release';

const PLANE_MODEL = 'smuggler-plane';
/** The buyer's look: one of the street cast (a man in a polo shirt), the same on every client. */
const BUYER_LOOK = 3;
/** He stands on the speedboat's deck, this high above the water. */
const BUYER_DECK = 0.45;
/** The strobe on a floater flashes this often (s), for this long. */
const STROBE_PERIOD = 1.1;
const STROBE_ON = 0.09;
/** Packages are drawn within this of the camera (m); the plane anywhere on its pass. */
const PACKAGE_RANGE = 400;

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** A bale: a block wrapped in black plastic, bound with brown packing tape both ways. Origin at its middle. */
function baleGeometry(): { wrap: THREE.BufferGeometry; tape: THREE.BufferGeometry } {
  const wrap = new THREE.BoxGeometry(0.72, 0.42, 0.5, 2, 1, 2);
  // A little sag and bulge so it reads as soft plastic, not a crate.
  const pos = wrap.getAttribute('position');
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const bulge = 1 + 0.06 * (1 - Math.abs(x) / 0.36) * (1 - Math.abs(z) / 0.25);
    pos.setXYZ(i, x * (y > 0 ? 0.97 : 1), y * bulge, z * (y > 0 ? 0.96 : 1));
  }
  wrap.computeVertexNormals();
  const tapes = [box(0.74, 0.44, 0.07, 0, 0, -0.12), box(0.74, 0.44, 0.07, 0, 0, 0.12), box(0.08, 0.44, 0.52, -0.2, 0, 0), box(0.08, 0.44, 0.52, 0.2, 0, 0)];
  const tape = mergeGeometries(tapes, false)!;
  for (const t of tapes) t.dispose();
  return { wrap, tape };
}

/** The floats lashed to a floater: an orange fender along each side of the bale (so it rides high), and the strobe's mast on top. */
function floatGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [-1, 1].map((side) => new THREE.CylinderGeometry(0.11, 0.11, 0.66, 12).rotateZ(Math.PI / 2).translate(0, 0.02, side * 0.31));
  for (const side of [-1, 1]) {
    // Rounded fender ends.
    for (const end of [-1, 1]) parts.push(new THREE.SphereGeometry(0.11, 10, 6).translate(end * 0.33, 0.02, side * 0.31));
  }
  parts.push(new THREE.CylinderGeometry(0.02, 0.025, 0.24, 6).translate(0.24, 0.33, 0));
  const g = mergeGeometries(parts, false)!;
  for (const part of parts) part.dispose();
  return g;
}

/** The chute a package hangs under on the way down: a shallow dome, its rigging lines down to the bale. */
function chuteGeometry(): { canopy: THREE.BufferGeometry; lines: THREE.BufferGeometry } {
  const canopy = new THREE.SphereGeometry(2.1, 16, 6, 0, Math.PI * 2, 0, Math.PI * 0.32).scale(1, 0.6, 1).translate(0, 3.2, 0);
  const lines: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2;
    const top = new THREE.Vector3(Math.cos(a) * 1.75, 3.55, Math.sin(a) * 1.75);
    const bottom = new THREE.Vector3(0, 0.22, 0);
    const len = top.distanceTo(bottom);
    const g = new THREE.CylinderGeometry(0.012, 0.012, len, 3).translate(0, len / 2, 0);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), top.clone().sub(bottom).normalize());
    g.applyQuaternion(q).translate(bottom.x, bottom.y, bottom.z);
    lines.push(g);
  }
  const merged = mergeGeometries(lines, false)!;
  for (const l of lines) l.dispose();
  return { canopy, lines: merged };
}

/**
 * The smuggling run drawn (shared smuggling.ts): the drop plane flying its pass, the packages falling under chutes,
 * floating with a strobe or lying on the bottom, and the buyer's speedboat with him aboard. Everything follows the
 * server's ticks in the last Smuggle message, so nothing streams. Packages are instanced (a few draws for all of them,
 * only while any are in range); the plane's model is fetched when the first warning comes and kept for the session.
 * The strobe is an emissive flash, not a light, so the light pool never re-keys.
 */
export class SmuggleView {
  readonly group = new THREE.Group();
  state: SmuggleStateMessage | null = null;
  readonly spots: BuyerSpot[];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly wraps: THREE.InstancedMesh;
  private readonly tapes: THREE.InstancedMesh;
  private readonly floats: THREE.InstancedMesh;
  private readonly strobes: THREE.InstancedMesh;
  private readonly canopies: THREE.InstancedMesh;
  private readonly rigging: THREE.InstancedMesh;
  private plane: THREE.Object3D | null = null;
  private planeRequested = false;
  private disposed = false;
  private time = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly s = new THREE.Vector3();
  private readonly p = new THREE.Vector3();
  private readonly up = new THREE.Vector3(0, 1, 0);
  /** Where the plane is this frame (for its sound and tests), or null when it isn't flying. */
  planePose: { x: number; y: number; z: number; vx: number; vz: number } | null = null;

  constructor(
    private assets: AssetLibrary | null,
    lands: readonly Land[],
    private lod = 1,
  ) {
    this.group.name = 'smuggling';
    this.spots = buyerSpots(lands);
    const bale = baleGeometry();
    const flt = floatGeometry();
    const chute = chuteGeometry();
    const strobe = new THREE.SphereGeometry(0.06, 8, 6).translate(0.24, 0.48, 0);
    this.geometries.push(bale.wrap, bale.tape, flt, chute.canopy, chute.lines, strobe);
    const wrapMat = new THREE.MeshStandardNodeMaterial({ color: 0x15171a, roughness: 0.32, metalness: 0 });
    const tapeMat = new THREE.MeshStandardNodeMaterial({ color: 0xa8854c, roughness: 0.6 });
    const floatMat = new THREE.MeshStandardNodeMaterial({ color: 0xff5a14, roughness: 0.5 });
    const strobeMat = new THREE.MeshBasicNodeMaterial({ color: 0xffffff });
    const canopyMat = new THREE.MeshStandardNodeMaterial({ color: 0x5d6b45, roughness: 0.85, side: THREE.DoubleSide });
    const lineMat = new THREE.MeshBasicNodeMaterial({ color: 0x2a2a26 });
    this.materials.push(wrapMat, tapeMat, floatMat, strobeMat, canopyMat, lineMat);
    const inst = (g: THREE.BufferGeometry, mat: THREE.Material, name: string, shadow: boolean): THREE.InstancedMesh => {
      const mesh = new THREE.InstancedMesh(g, mat, MAX_SMUGGLE_PACKAGES);
      mesh.name = name;
      mesh.count = 0;
      mesh.castShadow = shadow;
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return mesh;
    };
    this.wraps = inst(bale.wrap, wrapMat, 'smuggle-bales', true);
    this.tapes = inst(bale.tape, tapeMat, 'smuggle-tape', false);
    this.floats = inst(flt, floatMat, 'smuggle-floats', true);
    this.strobes = inst(strobe, strobeMat, 'smuggle-strobes', false);
    this.canopies = inst(chute.canopy, canopyMat, 'smuggle-chutes', true);
    this.rigging = inst(chute.lines, lineMat, 'smuggle-rigging', false);
  }

  apply(message: SmuggleStateMessage): void {
    this.state = message;
    if (message.phase !== SmugglePhase.Idle) this.loadPlane();
  }

  /** The buyer's spot while there's a drop on or anyone carries (he waits as long as there are packages to buy). */
  get buyer(): BuyerSpot | null {
    const s = this.state;
    if (!s || (s.phase === SmugglePhase.Idle && !s.carriers.length)) return null;
    return this.spots[s.buyer] ?? null;
  }

  /** His speedboat, drawn with the boats (no one aboard to the marine view; he's drawn as a pedestrian on it). */
  buyerBoat(): VehicleSnapshot | null {
    const b = this.buyer;
    if (!b) return null;
    // At the smuggler's camp he waits in an airboat (the swamp's too shallow for a speedboat).
    const v = createBoat(BUYER_BOAT_ID, b.x, b.z, b.yaw, b.swamp ? VehicleModel.Airboat : VehicleModel.Speedboat);
    return { ...v, health: 100, wrecked: false, occupant: 0, police: false, siren: false, fuel: 1 };
  }

  /** The buyer himself, standing on his deck facing the shore. */
  buyerPed(): PedSnapshot | null {
    const b = this.buyer;
    if (!b) return null;
    // A little aft of amidships (forward is (-sin, -cos) yaw), facing the land he's moored against.
    const x = b.x + Math.sin(b.yaw) * 0.6;
    const z = b.z + Math.cos(b.yaw) * 0.6;
    return { id: BUYER_PED_ID, x, y: WATER_LEVEL + BUYER_DECK, z, yaw: b.shoreYaw, health: 100, running: false, down: false, look: BUYER_LOOK };
  }

  /** The packages drawn now (tests). */
  get drawn(): number {
    return this.wraps.count;
  }

  get planeLoaded(): boolean {
    return this.plane !== null;
  }

  private loadPlane(): void {
    if (this.planeRequested || !this.assets?.has(PLANE_MODEL)) return;
    this.planeRequested = true;
    void this.assets
      .instantiate(PLANE_MODEL, this.lod)
      .then((scene) => {
        if (this.disposed) {
          releaseClone(scene);
          return;
        }
        scene.name = 'smuggler-plane';
        scene.visible = false;
        scene.traverse((o) => {
          if ((o as THREE.Mesh).isMesh) o.castShadow = false;
        });
        this.plane = scene;
        this.group.add(scene);
      })
      .catch((e: unknown) => console.warn('smuggling plane failed to load', e));
  }

  /**
   * Poses everything for server tick `tick` (fractional). `surface(x, z)` is the water's height with the swell, so
   * floaters ride it.
   */
  update(tick: number, camera: { x: number; z: number }, dt: number, surface: (x: number, z: number) => number): void {
    this.time += dt;
    const s = this.state;
    this.planePose = null;
    if (this.plane) this.plane.visible = false;
    let n = 0;
    let floats = 0;
    let chutes = 0;
    if (s) {
      // The plane, level along its pass, a gentle wobble in the gusts.
      if (s.phase !== SmugglePhase.Idle && tick >= s.pass.start && tick <= passEnd(s.pass)) {
        const at = planeAt(s.pass, tick);
        const y = WATER_LEVEL + PLANE_ALTITUDE + Math.sin(this.time * 0.7) * 0.6;
        this.planePose = { x: at.x, y, z: at.z, vx: -Math.sin(s.pass.yaw) * PLANE_SPEED, vz: -Math.cos(s.pass.yaw) * PLANE_SPEED };
        if (this.plane) {
          this.plane.visible = true;
          this.plane.position.set(at.x, y, at.z);
          this.plane.rotation.set(Math.sin(this.time * 0.9) * 0.015, s.pass.yaw, Math.sin(this.time * 0.6) * 0.03, 'YXZ');
        }
      }
      for (const p of s.packages) {
        if (tick < p.release || n >= MAX_SMUGGLE_PACKAGES) continue;
        if (Math.hypot(p.x - camera.x, p.z - camera.z) > PACKAGE_RANGE) continue;
        const down = landed(p, tick);
        const dropped = p.release === p.land;
        let y = packageY(p, tick);
        let x = p.x;
        let z = p.z;
        // Under the chute it drifts in from where it left the plane and swings a little.
        let tiltX = 0;
        let tiltZ = 0;
        const yaw = ((p.id * 2.399) % (Math.PI * 2)) - Math.PI;
        if (!down) {
          const f = (tick - p.release) / FALL_TICKS;
          const swing = Math.sin(this.time * 1.7 + p.id) * 0.12 * (1 - f);
          tiltX = swing;
          tiltZ = Math.cos(this.time * 1.3 + p.id) * 0.08 * (1 - f);
          // The first moment out of the plane it's still moving with it.
          const carry = Math.max(0, 1 - f * 8) * 18;
          x -= -Math.sin(s.pass.yaw) * carry;
          z -= -Math.cos(s.pass.yaw) * carry;
        } else if (!p.sinker && !dropped && y <= WATER_LEVEL + 0.01) {
          // Afloat: riding the swell, half under, rocking.
          y = surface(x, z) - 0.08;
          tiltX = Math.sin(this.time * 1.1 + p.id) * 0.1;
          tiltZ = Math.cos(this.time * 0.9 + p.id * 1.7) * 0.08;
        } else if (dropped && !p.sinker && p.y <= WATER_LEVEL + 0.01) {
          y = surface(x, z) - 0.08;
        } else {
          // On the bottom or the ground: lying on it, tipped a little.
          y += 0.2;
          tiltX = 0.08;
        }
        this.q.setFromEuler(new THREE.Euler(tiltX, yaw, tiltZ, 'YXZ'));
        this.p.set(x, y, z);
        this.s.set(1, 1, 1);
        this.m.compose(this.p, this.q, this.s);
        this.wraps.setMatrixAt(n, this.m);
        this.tapes.setMatrixAt(n, this.m);
        n++;
        const floater = !p.sinker && (!dropped || p.y <= WATER_LEVEL + 0.01);
        if (floater) {
          this.floats.setMatrixAt(floats, this.m);
          // The strobe flashes once it's in the water; scaled to nothing between flashes.
          const lit = down && (this.time + p.id * 0.37) % STROBE_PERIOD < STROBE_ON;
          if (!lit) this.m.scale(this.s.set(0, 0, 0));
          this.strobes.setMatrixAt(floats, this.m);
          floats++;
        }
        if (!down && !dropped) {
          this.m.compose(this.p, this.q, this.s.set(1, 1, 1));
          this.canopies.setMatrixAt(chutes, this.m);
          this.rigging.setMatrixAt(chutes, this.m);
          chutes++;
        }
      }
    }
    for (const [mesh, count] of [[this.wraps, n], [this.tapes, n], [this.floats, floats], [this.strobes, floats], [this.canopies, chutes], [this.rigging, chutes]] as const) {
      mesh.count = count;
      mesh.visible = count > 0;
      if (count) mesh.instanceMatrix.needsUpdate = true;
    }
  }

  dispose(): void {
    this.disposed = true;
    if (this.plane) releaseClone(this.plane);
    for (const mesh of [this.wraps, this.tapes, this.floats, this.strobes, this.canopies, this.rigging]) mesh.dispose();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.group.clear();
    this.state = null;
  }
}

/** Seconds until the packages leave the plane, for the warning (0 once they have). */
export function secondsToDrop(state: SmuggleStateMessage, tick: number): number {
  const first = Math.min(...state.packages.map((p) => p.release));
  return Number.isFinite(first) ? Math.max(0, Math.ceil((first - tick) / TICK_HZ)) : 0;
}
