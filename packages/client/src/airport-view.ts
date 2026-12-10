import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform, vec3, vertexColor } from 'three/tsl';
import {
  AIRLINE_HANGAR,
  AIRPORT_FENCE,
  AIRPORT_FENCE_RUNS,
  AIRPORT_FLOODLIGHT_HEIGHT,
  AIRPORT_FLOODLIGHTS,
  AIRPORT_HANGARS,
  AIRPORT_ISLAND,
  AIRPORT_RUNWAY,
  AIRPORT_TOWER,
  AIRPORT_WINDSOCK,
  AIRPORT_APRON_Z,
  AIRLINER_SPOT,
  airlineHangarBoxes,
  PARKED_AIRCRAFT,
  PARKED_GSE,
  TERMINAL,
  type AircraftKind,
  type GseKind,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import type { Kit } from './kit/kit-view';
import { AIRPORT_TAXIWAYS, metreUvs } from './block-view';
import { box, chainLink, corrugation, cylinder, farBaseGeometry, flat, groundDigits, poolTexture, tint, type Part } from './base-view';
import { AirportHangarsView } from './airport-hangars-view';
import { AirportTowerView } from './airport-tower-view';
import { AirportTerminalView } from './airport-terminal-view';
import { AirportCarParkView } from './airport-car-park-view';
import type { AirportSurfaces } from './airport-surfaces';

/**
 * The airport island, drawn from the shared layout. The buildings are the brother's (docs/PLAN.md "Port the brother's
 * airport...", phase 1), each a view of its own, built and shown here as one unit: the four airline hangars, the
 * control tower, the terminal with its gate stand, and the car park's planting. What this view adds from our own
 * airport (#1000): the runway's designators and aiming points, the apron's taxilane and the airliner's stand, the
 * perimeter fence, floodlight masts, the windsock, the airfield's lights (emissive vertex colours on one material,
 * never real lights), and the parked aircraft and ground equipment, CC BY models (CREDITS.md) that download only once
 * the camera comes within AIRPORT_MODEL_RANGE of the island.
 *
 * Draw cost: the static airport is merged into one mesh per material, plus a few draws per building view. Past the
 * tier's `detailRange` (Low: 150 m, so from the mainland spawn) all of it gives way to one flat-coloured mesh (the
 * buildings' shells as boxes, base-view.ts's farBaseGeometry for the rest, thin posts and rails left out) beside the
 * lamps: two draws.
 */

/** How near the island (m, on the ground) the camera must come before the parked aircraft, vehicles and cars download. The spawn is ~255 m off. */
export const AIRPORT_MODEL_RANGE = 200;
/** Past this (m) from the island the models are hidden (on Low, past its detail range). */
const MODEL_VIEW = 450;

/** Distance (m) from (x, z) to the airport island on the ground; 0 on it. */
export function airportDistance(x: number, z: number): number {
  const L = AIRPORT_ISLAND;
  return Math.hypot(Math.max(L.west - x, 0, x - L.east), Math.max(L.north - z, 0, z - L.south));
}

/** Whether the camera at (x, z) is near enough to load the airport's models. */
export const nearAirport = (x: number, z: number): boolean => airportDistance(x, z) < AIRPORT_MODEL_RANGE;

const WHITE = 0xeeeeea;
const YELLOW = 0xe3b23c;
const STEEL = 0x6c7276;
/** Lamps glow in their vertex colour: runway white, threshold green, end red, taxiway blue, the floods warm. */
const LIGHT = { edge: 0xfff4dc, green: 0x38ff6a, red: 0xff2a1a, blue: 0x2a6cff, amber: 0xffb02a, flood: 0xffffff } as const;

type Parts = Record<Part, THREE.BufferGeometry[]>;

/** Turns geometries about +Y by `yaw` and moves them to (x, z): three's rotateY, the same turn the shared statics use. */
function placed(list: THREE.BufferGeometry[], x: number, z: number, yaw: number): THREE.BufferGeometry[] {
  for (const g of list) g.rotateY(yaw).translate(x, 0, z);
  return list;
}

/** An outline of a rectangle in paint, `w` wide. */
function outline(x0: number, x1: number, z0: number, z1: number, w: number, y: number, hex: number): THREE.BufferGeometry[] {
  return [flat(x0, x1, z0, z0 + w, y, hex), flat(x0, x1, z1 - w, z1, y, hex), flat(x0, x0 + w, z0, z1, y, hex), flat(x1 - w, x1, z0, z1, y, hex)];
}

/** A parked aircraft's stand-in, nose to -Z, sized like its model: what the apron shows before the models come. */
function aircraftProxy(kind: AircraftKind): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const body = (len: number, r: number, y: number) => out.push(cylinder(0, 0, r, r, -len / 2, len / 2, 0xf2f2f0, 8).rotateX(Math.PI / 2).translate(0, y, 0));
  if (kind === 'airliner') {
    body(26.5, 1.35, 2.3);
    out.push(box(-13.5, 13.5, 4.0, 4.35, -2.6, -0.2, 0xf2f2f0), box(-0.15, 0.15, 3.4, 7.6, 10.4, 13.2, 0xf2f2f0), box(-3.6, 3.6, 7.3, 7.55, 11.2, 13.0, 0xf2f2f0));
    for (const s of [-4.1, 4.1]) out.push(box(s - 0.55, s + 0.55, 3.2, 4.2, -4.5, 0.5, 0xdcdcdc));
  } else if (kind === 'bizjet') {
    body(19.5, 1.1, 1.9);
    out.push(box(-10, 10, 1.0, 1.25, -0.5, 3.5, 0xf2f2f0), box(-0.12, 0.12, 2.6, 7.2, 7.4, 10.2, 0x2c4d8f), box(-3.6, 3.6, 7.0, 7.2, 8.6, 10.4, 0xf2f2f0));
    for (const s of [-1.6, 1.6]) out.push(box(s - 0.5, s + 0.5, 2.4, 3.3, 4.8, 7.6, 0xdcdcdc));
  } else {
    body(7.4, 0.6, 1.2);
    out.push(box(-5.5, 5.5, 2.35, 2.45, -1.4, 0.1, 0xf2f2f0), box(-0.08, 0.08, 1.2, 2.5, 3.0, 4.1, 0xf2f2f0), box(-1.7, 1.7, 1.25, 1.33, 3.2, 4.1, 0xf2f2f0));
  }
  return out;
}

/**
 * The buildings' shells as plain boxes for the far mesh: each hangar's walls and roof slab, the tower's base, shaft and
 * cab, and the terminal's block. A few hundred triangles in all.
 */
function buildingShells(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const h of AIRPORT_HANGARS) for (const b of airlineHangarBoxes(h)) out.push(box(b.x - b.hx, b.x + b.hx, b.y - b.hy, b.y + b.hy, b.z - b.hz, b.z + b.hz, 0xc3c7c8));
  const t = AIRPORT_TOWER;
  out.push(box(t.x - t.baseX, t.x + t.baseX, 0, t.baseTop, t.z - t.baseZ, t.z + t.baseZ, 0xd6d3cc));
  out.push(box(t.x - t.shaft, t.x + t.shaft, 0, t.shaftTop, t.z - t.shaft, t.z + t.shaft, 0xd6d3cc));
  out.push(box(t.x - t.cab, t.x + t.cab, t.shaftTop, t.cabTop, t.z - t.cab, t.z + t.cab, 0x4a5866));
  const T = TERMINAL;
  out.push(box(T.west, T.east, 0, T.height + T.roof, T.north, T.south, 0xe8e4da));
  return out;
}

export class AirportView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly lampMaterial: THREE.MeshStandardNodeMaterial;
  private readonly lampGlow = uniform(0);
  private readonly poolMaterial: THREE.MeshBasicNodeMaterial;
  /** The brother's building views, shown with the near detail. */
  private readonly terminalView: AirportTerminalView;
  private readonly buildings: { group: THREE.Group; dispose(): void }[] = [];
  private readonly near: THREE.Object3D[] = [];
  private readonly models = new THREE.Group();
  private far: THREE.Mesh | null = null;
  /** Code-built stand-ins for the parked aircraft, shown while their models aren't (not loaded yet, or out of range). */
  private proxies: THREE.Mesh | null = null;
  private modelsLoaded = false;
  private pools: THREE.InstancedMesh | null = null;
  private disposed = false;
  private modelsAsked = false;

  /** @param detailRange How near the island (m) the camera must be for the detailed airport; beyond it, the far mesh. */
  constructor(kit: Kit, private readonly assets: AssetLibrary, shadows: boolean, private readonly detailRange = Infinity) {
    this.group.name = 'airport';
    this.models.name = 'airport-models';
    this.group.add(this.models);
    const parts = Object.fromEntries((['stucco', 'concrete', 'roof', 'metal', 'cladding', 'glass', 'asphalt', 'grass', 'paint', 'lamps', 'fence', 'mesh', 'dark'] as Part[]).map((k) => [k, [] as THREE.BufferGeometry[]])) as Parts;
    this.ground(parts);
    this.equipment(parts);
    this.fixtures(parts);
    this.lights(parts);

    const corr = corrugation();
    const cladding = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.42, normalMap: corr, normalScale: new THREE.Vector2(0.55, 0.55) });
    const paint = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
    const dark = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.8 });
    this.lampMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x2a2a2a, roughness: 0.4 });
    this.lampMaterial.emissiveNode = vertexColor().mul(vec3(1, 0.96, 0.9)).mul(this.lampGlow);
    const fence = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.5 });
    const links = chainLink();
    const linkMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, metalness: 0.7, roughness: 0.5, map: links, alphaTest: 0.5, side: THREE.DoubleSide });
    this.owned.push(corr, cladding, paint, dark, this.lampMaterial, fence, links, linkMat);
    const materials: Record<Part, THREE.Material> = {
      stucco: kit.material('stucco'),
      concrete: kit.material('concrete'),
      roof: kit.material('roof'),
      metal: kit.material('metal'),
      cladding,
      glass: kit.material('glass'),
      asphalt: kit.material('asphalt'),
      grass: kit.material('grass'),
      paint,
      lamps: this.lampMaterial,
      fence,
      mesh: linkMat,
      dark,
    };
    if (detailRange < Infinity) {
      // The glass goes into the far mesh too (as dark blue-grey), so from afar the airport is this mesh and the lamps.
      const glassFar = parts.glass.map((g) => tint(g.clone(), 0x4a5866));
      const farGeom = farBaseGeometry({ ...parts, dark: [...parts.dark, ...glassFar], cladding: [...parts.cladding, ...buildingShells()] });
      for (const g of glassFar) g.dispose();
      if (farGeom) {
        const farMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85 });
        this.far = new THREE.Mesh(farGeom, farMat);
        this.far.name = 'airport-far';
        this.far.receiveShadow = true;
        this.far.visible = false;
        this.group.add(this.far);
        this.geometries.push(farGeom);
        this.owned.push(farMat);
      }
    }
    for (const [name, list] of Object.entries(parts) as [Part, THREE.BufferGeometry[]][]) {
      if (!list.length) continue;
      const merged = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)));
      for (const g of list) g.dispose();
      this.geometries.push(merged);
      const mesh = new THREE.Mesh(merged, materials[name]);
      mesh.name = `airport-${name}`;
      mesh.receiveShadow = name !== 'lamps';
      mesh.castShadow = shadows && !['grass', 'asphalt', 'paint', 'lamps', 'glass', 'mesh', 'fence'].includes(name);
      this.group.add(mesh);
      if (this.far && name !== 'lamps') this.near.push(mesh);
    }

    // The aircraft's stand-ins: a fuselage, wing, tailplane and fin each, in the dark material (no new shader).
    const proxyGeom = mergeGeometries(PARKED_AIRCRAFT.flatMap((a) => placed(aircraftProxy(a.kind), a.x, a.z, a.yaw)).map((g) => (g.index ? g.toNonIndexed() : g)));
    this.proxies = new THREE.Mesh(proxyGeom, dark);
    this.proxies.name = 'airport-aircraft-proxies';
    this.group.add(this.proxies);
    this.geometries.push(proxyGeom);

    // The brother's buildings: each its own view, always drawn while near (this view swaps them for the far mesh).
    // They take the kit's textured surfaces and this view's corrugated cladding (airport-surfaces.ts).
    const surfaces: AirportSurfaces = { glass: kit.material('glass'), concrete: kit.material('concrete'), plaster: kit.roomMaterial('plaster'), tile: kit.roomMaterial('tile'), cladding };
    const hangars = new AirportHangarsView(shadows, Infinity, surfaces);
    const tower = new AirportTowerView(shadows, Infinity, surfaces);
    this.terminalView = new AirportTerminalView(shadows, Infinity, surfaces);
    const carPark = new AirportCarParkView(shadows, Infinity);
    for (const v of [hangars, tower, this.terminalView, carPark]) {
      this.group.add(v.group);
      this.buildings.push(v);
      this.near.push(v.group);
    }

    // Floodlit pools on the apron at night, and under the terminal canopy.
    const pool = poolTexture();
    this.poolMaterial = new THREE.MeshBasicNodeMaterial({ map: pool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 });
    const poolGeom = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.pools = new THREE.InstancedMesh(poolGeom, this.poolMaterial, AIRPORT_FLOODLIGHTS.length + 1);
    const m = new THREE.Matrix4();
    AIRPORT_FLOODLIGHTS.forEach((f, i) => this.pools!.setMatrixAt(i, m.makeScale(40, 1, 40).setPosition(f.x, 0.09, f.z + 16)));
    this.pools.setMatrixAt(AIRPORT_FLOODLIGHTS.length, m.makeScale(14, 1, 22).setPosition(TERMINAL.east + 4, 0.09, (TERMINAL.north + TERMINAL.south) / 2));
    this.pools.name = 'airport-light-pools';
    this.pools.frustumCulled = false;
    this.pools.visible = false;
    this.group.add(this.pools);
    this.near.push(this.pools);
    this.geometries.push(poolGeom);
    this.owned.push(pool, this.poolMaterial);
  }

  /** Each frame: near or far detail by the camera's distance, and the models' download the first time it comes near. */
  approach(x: number, z: number): void {
    const d = airportDistance(x, z);
    if (this.far) {
      const far = d > this.detailRange;
      this.far.visible = far;
      for (const o of this.near) o.visible = !far && (o !== this.pools || this.night > 0.05);
    }
    this.models.visible = d < (this.detailRange < Infinity ? this.detailRange : MODEL_VIEW);
    if (this.proxies) this.proxies.visible = !(this.models.visible && this.modelsLoaded);
    if (this.modelsAsked || d >= AIRPORT_MODEL_RANGE) return;
    this.modelsAsked = true;
    void this.addModels().catch((e: unknown) => console.warn('airport models failed to load', e));
  }

  /** Loads the parked aircraft and ground vehicles (instanced per model where they stand). */
  async addModels(): Promise<void> {
    const place = async (id: string, poses: { x: number; z: number; yaw: number }[]) => {
      if (!poses.length || !this.assets.has(id) || this.disposed) return;
      const gltf = await this.assets.gltf(id);
      if (this.disposed) return;
      gltf.scene.updateMatrixWorld(true);
      const m = new THREE.Matrix4();
      const q = new THREE.Quaternion();
      const up = new THREE.Vector3(0, 1, 0);
      const one = new THREE.Vector3(1, 1, 1);
      gltf.scene.traverse((o) => {
        const src = o as THREE.Mesh;
        if (!src.isMesh) return;
        const inst = new THREE.InstancedMesh(src.geometry, src.material, poses.length);
        inst.name = `airport-${id.split('/').pop()}`;
        poses.forEach((p, i) => inst.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, 0, p.z), q.setFromAxisAngle(up, p.yaw), one).multiply(src.matrixWorld)));
        inst.castShadow = true;
        inst.receiveShadow = true;
        inst.computeBoundingSphere();
        this.models.add(inst);
        this.owned.push({ dispose: () => inst.dispose() });
      });
    };
    const aircraft: Record<AircraftKind, string> = { airliner: 'airport/atr-72', bizjet: 'airport/business-jet', light: 'airport/cessna-172' };
    const gse: Partial<Record<GseKind, string>> = { tug: 'airport/aircraft-tug', cart: 'airport/baggage-cart', fuel: 'airport/fuel-truck' };
    await Promise.all([
      ...(Object.entries(aircraft) as [AircraftKind, string][]).map(([kind, id]) => place(id, PARKED_AIRCRAFT.filter((a) => a.kind === kind))),
      ...(Object.entries(gse) as [GseKind, string][]).map(([kind, id]) => place(id, PARKED_GSE.filter((g) => g.kind === kind))),
    ]);
    this.modelsLoaded = true;
  }

  /** The apron's and the airfield's paint, the car parks and the paths, over block-view.ts's concrete, grass and runway. */
  private ground(parts: Parts): void {
    const y = 0.045;
    const R = AIRPORT_RUNWAY;
    const rn = R.z - R.width / 2;
    // Runway designators (09 read landing east over the west end, 27 landing west), aiming points and touchdown bars.
    for (const [text, end, dir] of [['09', R.west, 1], ['27', R.east, -1]] as const) {
      const digits = groundDigits(text, 0, 0, 1.5, 1, y, WHITE);
      parts.paint.push(...placed(digits, end + dir * 52, R.z, dir > 0 ? -Math.PI / 2 : Math.PI / 2));
      const at = (d: number) => end + dir * d;
      const span = (a: number, b: number) => [Math.min(at(a), at(b)), Math.max(at(a), at(b))] as const;
      const [a0, a1] = span(120, 165);
      for (const side of [-1, 1]) parts.paint.push(flat(a0, a1, Math.min(R.z + side * 6, R.z + side * 16), Math.max(R.z + side * 6, R.z + side * 16), y, WHITE));
      const [t0, t1] = span(75, 97);
      for (const side of [-1, 1]) for (let k = 0; k < 3; k++) {
        const z0 = R.z + side * (6 + k * 2.6);
        parts.paint.push(flat(t0, t1, Math.min(z0, z0 + side * 1.8), Math.max(z0, z0 + side * 1.8), y, WHITE));
      }
    }
    // Taxiways (block-view.ts TAXIWAYS): a yellow centre line from the apron road to the runway, its lead-on curve, and the
    // runway holding position (two solid lines on the taxiway side, two dashed on the runway side).
    for (const x of AIRPORT_TAXIWAYS.xs) {
      parts.paint.push(flat(x - 0.15, x + 0.15, AIRPORT_APRON_Z + 5, rn + 0.5, y, YELLOW));
      for (const dz of [0, 0.45]) parts.paint.push(flat(x - 8.6, x + 8.6, 309 + dz, 309.25 + dz, y, YELLOW));
      for (const dz of [1.1, 1.55]) for (let k = -8.6; k < 8.6; k += 1.6) parts.paint.push(flat(x + k, x + Math.min(k + 0.9, 8.6), 309 + dz, 309.25 + dz, y, YELLOW));
    }
    // The apron: a taxilane centre line along the front of the hangars, and the airliner's spot on the jet centre's
    // apron: a lead-in line from the apron's edge, a stop bar under the nose and the red equipment restraint line.
    parts.paint.push(flat(AIRPORT_HANGARS[0]!.x - AIRLINE_HANGAR.width / 2, AIRPORT_TOWER.x - 14, AIRPORT_APRON_Z - 9.15, AIRPORT_APRON_Z - 8.85, y, YELLOW));
    const a = AIRLINER_SPOT;
    parts.paint.push(flat(a.x - 0.15, a.x + 0.15, a.z - 14.2, a.z - 8, y, YELLOW));
    parts.paint.push(flat(a.x - 1.6, a.x + 1.6, a.z - 13.8, a.z - 13.4, y, YELLOW));
    parts.paint.push(...outline(a.x - 15.2, a.x + 15.2, a.z - 14.4, a.z + 14.4, 0.2, y, 0xb8231d));
  }

  private equipment(parts: Parts): void {
    for (const g of PARKED_GSE) {
      if (g.kind === 'stairs') {
        const own: THREE.BufferGeometry[] = [];
        // Chassis and cab at the back (+z), the flight rising toward the front (-z) to a platform at the door.
        own.push(box(-1.1, 1.1, 0.45, 1.1, -3, 3, 0xe4e4de));
        own.push(box(-1.0, 1.0, 1.1, 2.4, 1.4, 3, 0xe4e4de));
        const dark = [box(-0.95, 0.95, 1.5, 2.2, 2.98, 3.02, 0x223040)];
        const steps = 10;
        for (let i = 0; i < steps; i++) {
          const zz = 1.3 - (i * 3.4) / steps;
          const yy = 1.15 + (i * 1.75) / steps;
          own.push(box(-0.6, 0.6, yy, yy + 0.08, zz - 0.36, zz, 0x9aa0a2));
        }
        own.push(box(-0.65, 0.65, 2.9, 3.0, -3.0, -2.1, 0x9aa0a2));
        for (const s of [-0.68, 0.68]) {
          own.push(box(s - 0.03, s + 0.03, 2.0, 2.06, -2.2, 1.4, 0xe3b23c));
          own.push(box(s - 0.03, s + 0.03, 3.0, 4.0, -3.0, -2.95, 0xe3b23c), box(s - 0.03, s + 0.03, 3.9, 3.96, -3.0, -2.1, 0xe3b23c));
        }
        for (const [xx, zz] of [[-0.9, -2.3], [0.9, -2.3], [-0.9, 2.3], [0.9, 2.3]] as const) dark.push(cylinder(0, 0, 0.42, 0.42, -0.12, 0.12, 0x1c1d1e, 10).rotateZ(Math.PI / 2).translate(xx, 0.42, zz));
        parts.metal.push(...placed(own, g.x, g.z, g.yaw));
        parts.dark.push(...placed(dark, g.x, g.z, g.yaw));
      } else if (g.kind === 'gpu') {
        const own = [box(-0.65, 0.65, 0.35, 1.2, -1.05, 1.05, 0xe3b23c), box(-0.6, 0.6, 1.2, 1.25, -1.0, 1.0, 0x3c4246)];
        const dark = [-0.8, 0.8].flatMap((zz) => [-0.6, 0.6].map((xx) => cylinder(xx, zz, 0.3, 0.3, 0, 0.18, 0x1c1d1e, 8)));
        parts.metal.push(...placed(own, g.x, g.z, g.yaw));
        parts.dark.push(...placed(dark, g.x, g.z, g.yaw));
      }
    }
  }

  /** The perimeter fence, floodlight masts, the windsock, and the drawbridge gate's signs. */
  private fixtures(parts: Parts): void {
    const f = AIRPORT_FENCE;
    for (const [x0, z0, x1, z1] of AIRPORT_FENCE_RUNS) {
      const len = Math.hypot(x1 - x0, z1 - z0);
      const [dx, dz] = [(x1 - x0) / len, (z1 - z0) / len];
      const n = Math.max(1, Math.round(len / 3));
      const [ox, oz] = [Math.round(dz), Math.round(-dx)];
      for (let i = 0; i <= n; i++) {
        const [x, z] = [x0 + (dx * len * i) / n, z0 + (dz * len * i) / n];
        parts.fence.push(cylinder(x, z, 0.04, 0.04, 0, f.height, 0x9aa0a2, 5));
        parts.fence.push(box(Math.min(x, x + ox * 0.4) - 0.02, Math.max(x, x + ox * 0.4) + 0.02, f.height - 0.02, f.height + 0.36, Math.min(z, z + oz * 0.4) - 0.02, Math.max(z, z + oz * 0.4) + 0.02, 0x9aa0a2));
      }
      const along = (y0: number, y1: number, out: number, hex: number, t: number) => {
        const [ax, az, bx, bz] = [x0 + ox * out, z0 + oz * out, x1 + ox * out, z1 + oz * out];
        return box(Math.min(ax, bx) - t, Math.max(ax, bx) + t, y0, y1, Math.min(az, bz) - t, Math.max(az, bz) + t, hex);
      };
      parts.fence.push(along(f.height - 0.05, f.height, 0, 0x9aa0a2, 0.025));
      for (const [h, out] of [[0.12, 0.13], [0.24, 0.26], [0.35, 0.38]] as const) parts.fence.push(along(f.height + h, f.height + h + 0.012, out, 0x7c8285, 0.008));
      const panel = new THREE.BufferGeometry();
      const [yl, yh] = [0.05, f.height - 0.05];
      panel.setAttribute('position', new THREE.Float32BufferAttribute([x0, yl, z0, x1, yl, z1, x1, yh, z1, x0, yl, z0, x1, yh, z1, x0, yh, z0], 3));
      panel.setAttribute('uv', new THREE.Float32BufferAttribute([0, yl, len, yl, len, yh, 0, yl, len, yh, 0, yh], 2));
      panel.computeVertexNormals();
      parts.mesh.push(tint(panel, 0x9aa0a3));
    }
    // Floodlight masts: a tapered pole with a bar of four lamps aimed over the apron.
    const H = AIRPORT_FLOODLIGHT_HEIGHT;
    for (const m of AIRPORT_FLOODLIGHTS) {
      parts.metal.push(cylinder(m.x, m.z, 0.25, 0.12, 0, H, 0xb9bdbf, 10));
      parts.concrete.push(cylinder(m.x, m.z, 0.5, 0.45, 0, 0.5, 0xd0ccc4, 10));
      const [ddx, ddz] = [-Math.sin(m.yaw), -Math.cos(m.yaw)];
      const [rx, rz] = [Math.cos(m.yaw), -Math.sin(m.yaw)];
      parts.metal.push(box(m.x - Math.abs(rx) * 1.6 - 0.06, m.x + Math.abs(rx) * 1.6 + 0.06, H - 0.1, H + 0.05, m.z - Math.abs(rz) * 1.6 - 0.06, m.z + Math.abs(rz) * 1.6 + 0.06, STEEL));
      for (const k of [-1.35, -0.45, 0.45, 1.35]) {
        const [x, z] = [m.x + rx * k + ddx * 0.25, m.z + rz * k + ddz * 0.25];
        parts.metal.push(box(x - 0.28, x + 0.28, H - 0.5, H - 0.05, z - 0.28, z + 0.28, 0x55595c));
        parts.lamps.push(box(x - 0.24 + ddx * 0.06, x + 0.24 + ddx * 0.06, H - 0.56, H - 0.48, z - 0.24 + ddz * 0.06, z + 0.24 + ddz * 0.06, LIGHT.flood));
      }
    }
    // The windsock on its pole, in a fixed breeze from the east, in a ring of white-painted stones.
    const ws = AIRPORT_WINDSOCK;
    parts.metal.push(cylinder(ws.x, ws.z, 0.08, 0.05, 0, ws.h, 0xe8e8e4, 8));
    for (let k = 0; k < 5; k++) {
      const sock = new THREE.CylinderGeometry(0.42 - k * 0.06, 0.48 - k * 0.06, 0.7, 12, 1, true).rotateZ(Math.PI / 2 - 0.25).translate(ws.x - 0.45 - k * 0.68, ws.h - 0.35 - k * 0.17, ws.z);
      parts.paint.push(tint(metreUvs(sock), k % 2 ? WHITE : 0xe8671c));
    }
    parts.lamps.push(box(ws.x - 0.12, ws.x + 0.12, ws.h, ws.h + 0.2, ws.z - 0.12, ws.z + 0.12, LIGHT.red));
    for (let k = 0; k < 12; k++) {
      const a = (k * Math.PI) / 6;
      parts.paint.push(box(ws.x + Math.cos(a) * 6 - 0.3, ws.x + Math.cos(a) * 6 + 0.3, 0, 0.15, ws.z + Math.sin(a) * 6 - 0.3, ws.z + Math.sin(a) * 6 + 0.3, WHITE));
    }
  }

  /**
   * The airfield's lights (emissive, never real lights): white runway edge lights every 30 m, green threshold and red end
   * bars across each end, approach lights on the centre line out to the shore with a crossbar, PAPIs south of each
   * touchdown zone, and blue taxiway edge lights.
   */
  private lights(parts: Parts): void {
    const R = AIRPORT_RUNWAY;
    const [rn, rs] = [R.z - R.width / 2, R.z + R.width / 2];
    const light = (x: number, z: number, hex: number, h = 0.32) => {
      parts.lamps.push(cylinder(x, z, 0.1, 0.07, 0, h, hex, 5));
    };
    for (let x = R.west + 3; x <= R.east - 3; x += 30) for (const z of [rn - 0.7, rs + 0.7]) light(x, z, LIGHT.edge);
    for (const [end, dir] of [[R.west, 1], [R.east, -1]] as const) {
      for (let z = rn + 1; z <= rs - 1 + 1e-6; z += 3) {
        light(end + dir * 0.6, z, LIGHT.green, 0.25);
        light(end - dir * 1.2, z, LIGHT.red, 0.25);
      }
      // Approach lights: a bar of five across the centre line every 4 m out to the shore, a crossbar 12 m out.
      const shore = dir > 0 ? AIRPORT_ISLAND.west + 3 : AIRPORT_ISLAND.east - 3;
      for (let d = 4; d <= Math.abs(shore - end); d += 4) {
        for (let k = -2; k <= 2; k++) light(end - dir * d, R.z + k * 0.9, LIGHT.edge, 0.45);
      }
      for (let k = -8; k <= 8; k++) if (Math.abs(k) > 2) light(end - dir * 12, R.z + k * 0.9, LIGHT.edge, 0.45);
      // PAPI south of the touchdown zone, four boxes, their lamps toward the approach.
      const px = end + dir * 110;
      for (let k = 0; k < 4; k++) {
        const pz = rs + 6 + k * 1.6;
        parts.metal.push(box(px - 0.45, px + 0.45, 0, 0.4, pz - 0.5, pz + 0.5, 0x9a9c98));
        parts.lamps.push(box(px - dir * 0.46 - 0.01, px - dir * 0.46 + 0.01, 0.4, 0.7, pz - 0.35, pz + 0.35, k < 2 ? LIGHT.edge : LIGHT.red));
      }
    }
    for (const x of AIRPORT_TAXIWAYS.xs) for (let z = AIRPORT_APRON_Z + 8; z < rn - 1; z += 8) for (const s of [-1, 1]) light(x + s * 9.6, z, LIGHT.blue, 0.3);
  }

  private night = 0;

  /** 0 by day, 1 at full dark: lamps, signs and the floodlit pools come on. */
  setNight(night: number): void {
    this.night = night;
    this.lampGlow.value = night * 7;
    this.poolMaterial.opacity = night * 0.5;
    if (this.pools) this.pools.visible = night > 0.05 && (!this.far || !this.far.visible);
  }

  /** Each frame while near: the terminal's sliding doors open for anyone at them (feet positions). */
  update(camera: THREE.Vector3, people: Iterable<{ x: number; y: number; z: number } | undefined>, dt: number): void {
    if (this.terminalView.group.visible) this.terminalView.update(camera, people, dt);
  }

  dispose(): void {
    this.disposed = true;
    for (const b of this.buildings) b.dispose();
    for (const g of this.geometries) g.dispose();
    for (const o of this.owned) o.dispose();
    this.group.clear();
  }
}
