import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform, vec3, vertexColor } from 'three/tsl';
import {
  AIRPORT_FENCE,
  AIRPORT_FENCE_RUNS,
  AIRPORT_FLOODLIGHT_HEIGHT,
  AIRPORT_FLOODLIGHTS,
  AIRPORT_HANGARS,
  AIRPORT_ISLAND,
  AIRPORT_RUNWAY,
  AIRPORT_TERMINAL,
  AIRPORT_TOWER,
  AIRPORT_TOWER_BLOCK,
  AIRPORT_WINDSOCK,
  AIRPORT_APRON_Z,
  BAY,
  CANOPY_COLUMNS,
  CAR_PARKS,
  JET_BRIDGE,
  PARKED_AIRCRAFT,
  PARKED_CARS,
  PARKED_GSE,
  TERMINAL_CANOPY,
  type AircraftKind,
  type Footprint,
  type GseKind,
} from '@game/shared';
import type { AssetLibrary } from './assets';
import type { Kit } from './kit/kit-view';
import { metreUvs } from './block-view';
import { box, chainLink, corrugation, cylinder, farBaseGeometry, flat, groundDigits, hangar, litLevel, poolTexture, tint, type Part } from './base-view';

/**
 * The airport island's buildings and apron (#854 item 10), drawn from the shared layout (world/airport.ts), whose
 * footprints and statics the server collides with: three portal-frame hangars (base-view.ts's, turned to face the apron
 * road), the passenger terminal with its glazed landside hall, canopy, name and jet bridge, the control tower, the car
 * parks, the perimeter fence, floodlight masts, the windsock, and the airfield's paint and lights (runway designators,
 * aiming points, taxiway lines and hold bars, edge, threshold and approach lights, PAPIs, taxiway edge lights). The
 * lights are emissive vertex colours on one material, never real lights.
 *
 * Draw cost: the static airport is merged into one mesh per material (about a dozen draws near it). Past the tier's
 * `detailRange` (Low: 150 m, so from the mainland spawn) the opaque parts and the glass draw as one flat-coloured mesh
 * (base-view.ts's farBaseGeometry, thin posts and rails left out) beside the lamps: two draws. The parked aircraft,
 * ground vehicles and cars are CC BY models (CREDITS.md) that download only once the camera comes within
 * AIRPORT_MODEL_RANGE of the island, and are hidden again past MODEL_VIEW (Low: past detailRange).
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
const RED = 0xb8231d;
const FRAME = 0x3c4246;
const STEEL = 0x6c7276;
const PANEL = 0xd9dcdc;
const CONCRETE = 0xd6d3cc;
/** Lamps glow in their vertex colour: runway white, threshold green, end red, taxiway blue, the floods warm. */
const LIGHT = { edge: 0xfff4dc, green: 0x38ff6a, red: 0xff2a1a, blue: 0x2a6cff, amber: 0xffb02a, flood: 0xffffff } as const;

type Parts = Record<Part, THREE.BufferGeometry[]>;

/** Turns geometries about +Y by `yaw` and moves them to (x, z): three's rotateY, the same turn the shared statics use. */
function placed(list: THREE.BufferGeometry[], x: number, z: number, yaw: number): THREE.BufferGeometry[] {
  for (const g of list) g.rotateY(yaw).translate(x, 0, z);
  return list;
}

/** A painted strip from (x0, z0) to (x1, z1), `w` wide, flat at height y. */
function strip(x0: number, z0: number, x1: number, z1: number, w: number, y: number, hex: number): THREE.BufferGeometry {
  const len = Math.hypot(x1 - x0, z1 - z0);
  const g = flat(-w / 2, w / 2, -len / 2, len / 2, 0, hex);
  return g.rotateY(Math.atan2(x1 - x0, z1 - z0)).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
}

/** An outline of a rectangle in paint, `w` wide. */
function outline(x0: number, x1: number, z0: number, z1: number, w: number, y: number, hex: number): THREE.BufferGeometry[] {
  return [flat(x0, x1, z0, z0 + w, y, hex), flat(x0, x1, z1 - w, z1, y, hex), flat(x0, x0 + w, z0, z1, y, hex), flat(x1 - w, x1, z0, z1, y, hex)];
}

/** The terminal's name and the gate sign, on one canvas: the landside name row, the airside name row, the gate row. */
function signTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 1024;
  canvas.height = 384;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1f2a36';
  ctx.fillRect(0, 0, 1024, 384);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#f4f4f0';
  ctx.font = 'bold 66px Helvetica, Arial, sans-serif';
  ctx.fillText('BAYSIDE REGIONAL AIRPORT', 512, 52);
  ctx.font = 'bold 34px Helvetica, Arial, sans-serif';
  ctx.fillStyle = '#ffd25e';
  ctx.fillText('DEPARTURES  ·  ARRIVALS  ·  ✈', 512, 106);
  ctx.fillStyle = '#f4f4f0';
  ctx.font = 'bold 80px Helvetica, Arial, sans-serif';
  ctx.fillText('BAYSIDE', 512, 192);
  ctx.fillStyle = '#ffd25e';
  ctx.fillRect(0, 256, 1024, 128);
  ctx.fillStyle = '#1f2a36';
  ctx.font = 'bold 88px Helvetica, Arial, sans-serif';
  ctx.fillText('GATE 1', 512, 322);
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A plane showing one row (0 top .. rows-1) of the sign canvas, facing +X before it is turned. */
function signPlane(w: number, h: number, row: number, rows: number, v0 = 0, v1 = 1): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, h);
  const uv = g.getAttribute('uv');
  for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1) / rows + (v0 + (v1 - v0) * uv.getY(i)) / rows);
  return g.rotateY(Math.PI / 2);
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

export class AirportView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly owned: { dispose(): void }[] = [];
  private readonly lampMaterial: THREE.MeshStandardNodeMaterial;
  private readonly lampGlow = uniform(0);
  private readonly poolMaterial: THREE.MeshBasicNodeMaterial;
  private readonly signMaterial: THREE.MeshStandardNodeMaterial;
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
    for (const [i, b] of AIRPORT_HANGARS.entries()) this.hangar(b, String(i + 1), parts);
    this.terminal(parts);
    this.tower(parts);
    this.jetBridge(parts);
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
      const farGeom = farBaseGeometry({ ...parts, dark: [...parts.dark, ...glassFar] });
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

    // The terminal's name over the canopy (landside) and on the airside face, and the gate sign by the jet bridge.
    const signs = signTexture();
    this.signMaterial = new THREE.MeshStandardNodeMaterial({ map: signs, roughness: 0.6, emissive: 0xffffff, emissiveMap: signs, emissiveIntensity: 0 });
    const t = AIRPORT_TERMINAL;
    const [tx0, tx1] = [t.x - t.w / 2, t.x + t.w / 2];
    const land = signPlane(24, 3.6, 0, 3, 0.05, 0.95).translate(tx1 + 0.08, 7.3, t.z);
    const air = signPlane(14, 3.2, 1, 3, 0.1, 0.9).rotateY(Math.PI).translate(tx0 - 0.08, 7.6, t.z + 4);
    const gate = signPlane(2.6, 0.8, 2, 3, 0.15, 0.85).rotateY(Math.PI).translate(tx0 - 0.1, 5.4, JET_BRIDGE.rotunda.z - 3.2);
    const signGeom = mergeGeometries([land, air, gate]);
    for (const g of [land, air, gate]) g.dispose();
    const signMesh = new THREE.Mesh(signGeom, this.signMaterial);
    signMesh.name = 'airport-signs';
    this.group.add(signMesh);
    if (this.far) this.near.push(signMesh);
    this.geometries.push(signGeom);
    this.owned.push(signs, this.signMaterial);

    // Floodlit pools on the apron at night, and under the terminal canopy.
    const pool = poolTexture();
    this.poolMaterial = new THREE.MeshBasicNodeMaterial({ map: pool, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity: 0, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -12 });
    const poolGeom = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    this.pools = new THREE.InstancedMesh(poolGeom, this.poolMaterial, AIRPORT_FLOODLIGHTS.length + 1);
    const m = new THREE.Matrix4();
    AIRPORT_FLOODLIGHTS.forEach((f, i) => this.pools!.setMatrixAt(i, m.makeScale(40, 1, 40).setPosition(f.x, 0.09, f.z + 16)));
    const k = TERMINAL_CANOPY;
    this.pools.setMatrixAt(AIRPORT_FLOODLIGHTS.length, m.makeScale(14, 1, 22).setPosition((k.west + k.east) / 2, 0.09, (k.north + k.south) / 2));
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

  /** Loads the parked aircraft, ground vehicles and cars (instanced per model where they stand). */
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
    const cars = ['traffic-sedan', 'traffic-compact', 'traffic-wagon', 'traffic-pickup', 'traffic-taxi'];
    await Promise.all([
      ...(Object.entries(aircraft) as [AircraftKind, string][]).map(([kind, id]) => place(id, PARKED_AIRCRAFT.filter((a) => a.kind === kind))),
      ...(Object.entries(gse) as [GseKind, string][]).map(([kind, id]) => place(id, PARKED_GSE.filter((g) => g.kind === kind))),
      ...cars.map((id, i) => place(id, PARKED_CARS.filter((c) => c.model === i))),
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
    for (const x of [300, 610]) {
      parts.paint.push(flat(x - 0.15, x + 0.15, AIRPORT_APRON_Z + 5, rn + 0.5, y, YELLOW));
      for (const dz of [0, 0.45]) parts.paint.push(flat(x - 8.6, x + 8.6, 309 + dz, 309.25 + dz, y, YELLOW));
      for (const dz of [1.1, 1.55]) for (let k = -8.6; k < 8.6; k += 1.6) parts.paint.push(flat(x + k, x + Math.min(k + 0.9, 8.6), 309 + dz, 309.25 + dz, y, YELLOW));
    }
    // The apron: a taxilane centre line along its south side, the airliner's stand (lead-in line, stop bar and the red
    // equipment restraint line), the business jets' lead-ins and the light planes' parking boxes.
    parts.paint.push(flat(318, 606, 280.9, 281.2, y, YELLOW));
    const airliner = PARKED_AIRCRAFT.find((a) => a.kind === 'airliner')!;
    parts.paint.push(flat(560, airliner.x + 13.6, airliner.z - 0.15, airliner.z + 0.15, y, YELLOW));
    parts.paint.push(flat(airliner.x + 13.4, airliner.x + 13.8, airliner.z - 1.6, airliner.z + 1.6, y, YELLOW));
    parts.paint.push(...outline(airliner.x - 17, airliner.x + 17.5, airliner.z - 15.5, airliner.z + 15.2, 0.2, y, RED));
    for (const a of PARKED_AIRCRAFT) {
      if (a.kind === 'bizjet') {
        const [nx, nz] = [-Math.sin(a.yaw), -Math.cos(a.yaw)];
        const reach = (281 - a.z) / nz;
        parts.paint.push(strip(a.x - nx * 6, a.z - nz * 6, a.x + nx * reach, a.z + nz * reach, 0.3, y, YELLOW));
      }
      if (a.kind === 'light') {
        parts.paint.push(...outline(a.x - 8.6, a.x + 8.6, a.z - 6, a.z + 6, 0.15, y, WHITE));
        // Tie-down rings under each wing and the tail.
        for (const [dx, dz] of [[-4, -0.6], [4, -0.6], [0, 4.2]] as const) parts.dark.push(cylinder(a.x + dx, a.z + dz, 0.18, 0.18, 0.02, 0.06, 0x2a2b2c, 8));
      }
    }
    // Car parks: asphalt with white bay lines along the row, and a kerb round.
    for (const [li, [w, e, n, s]] of CAR_PARKS.entries()) {
      parts.asphalt.push(flat(w, e, n, s, 0.035));
      const [z0, z1] = li === 0 ? [n + 0.3, n + 0.3 + BAY.d] : [s - 0.3 - BAY.d, s - 0.3];
      const count = Math.floor((e - w - 1) / BAY.w);
      for (let k = 0; k <= count; k++) parts.paint.push(flat(w + 0.5 + k * BAY.w - 0.06, w + 0.5 + k * BAY.w + 0.06, z0, z1, 0.05, WHITE));
      // A kerb along the lot's back edge.
      parts.concrete.push(box(w, e, 0, 0.15, li === 0 ? n - 0.3 : s, li === 0 ? n : s + 0.3, CONCRETE));
    }
    // A pedestrian crossing on the spur at the terminal doors.
    const t = AIRPORT_TERMINAL;
    for (let x = 675.6; x < 684.6; x += 1.2) parts.paint.push(flat(x, x + 0.6, t.z - 2.5, t.z + 2.5, 0.06, WHITE));
    // Paving round the terminal's landside front and the tower's door.
    parts.concrete.push(flat(t.x + t.w / 2, TERMINAL_CANOPY.east + 0.4, t.z - t.d / 2, t.z + t.d / 2, 0.04, 0xcfcac0));
  }

  /** A hangar (base-view.ts's), built with its doors west and turned so they face the apron road (south). */
  private hangar(b: Footprint, number: string, parts: Parts): void {
    const local: Footprint = { ...b, x: 0, z: 0, w: b.d, d: b.w };
    const own = Object.fromEntries(Object.keys(parts).map((k) => [k, [] as THREE.BufferGeometry[]])) as Parts;
    hangar(local, number, own);
    for (const [name, list] of Object.entries(own) as [Part, THREE.BufferGeometry[]][]) parts[name].push(...placed(list, b.x, b.z, Math.PI / 2));
    // An apron of concrete in front of the doors, to the road.
    parts.concrete.push(flat(b.x - b.w / 2, b.x + b.w / 2, b.z + b.d / 2, AIRPORT_APRON_Z - 5.2, 0.03, 0xd8d5ce));
  }

  /**
   * The terminal: two storeys under a deep flat roof. Landside (east): a full-height glazed hall behind the canopy with
   * the name over it; airside (west): the departure lounge's glass over the ground floor's, the gate and the jet bridge;
   * the ends in panels with ribbon windows; plant on the roof.
   */
  private terminal(parts: Parts): void {
    const t = AIRPORT_TERMINAL;
    const [x0, x1, z0, z1] = [t.x - t.w / 2, t.x + t.w / 2, t.z - t.d / 2, t.z + t.d / 2];
    const top = 9.8;
    parts.concrete.push(box(x0 - 0.2, x1 + 0.2, 0, 0.4, z0 - 0.2, z1 + 0.2));
    // The core (stands for the walls behind the glass), set back 0.5 m on the glazed faces.
    parts.stucco.push(box(x0 + 0.5, x1 - 0.5, 0.4, top, z0, z1, 0xe8e4da));
    // The end walls: panels with a ribbon window per storey.
    for (const [za, zb] of [[z0 - 0.15, z0], [z1, z1 + 0.15]] as const) {
      parts.cladding.push(box(x0, x1, 0.4, top, za, zb, PANEL));
      for (const y of [1.6, 6.2]) parts.glass.push(box(x0 + 3, x1 - 3, y, y + 1.8, za - 0.03, zb + 0.03, 0, litLevel(z0 + y, 0.7) > 0 ? 0.8 : 0.4));
    }
    // The glazed faces: glass from the plinth to the roof on the landside hall, two storeys of glass airside, with
    // mullions every 1.8 m, transoms and a floor band.
    for (const [xg, out] of [[x0 + 0.5, -1], [x1 - 0.5, 1]] as const) {
      const face = xg + out * 0.02;
      parts.glass.push(box(Math.min(xg, face), Math.max(xg, face) + 0.01, 0.4, top - 0.4, z0 + 0.3, z1 - 0.3, 0, 0.85));
      const [f0, f1] = out < 0 ? [face - 0.12, face] : [face, face + 0.12];
      for (let z = z0 + 0.3; z <= z1 - 0.3 + 1e-6; z += (z1 - z0 - 0.6) / 18) parts.metal.push(box(f0, f1, 0.4, top - 0.4, z - 0.05, z + 0.05, FRAME));
      for (const y of [2.8, 7.4]) parts.metal.push(box(f0, f1, y - 0.04, y + 0.04, z0 + 0.3, z1 - 0.3, FRAME));
      parts.concrete.push(box(f0 - 0.05, f1 + 0.05, 4.9, 5.3, z0, z1, 0xe2ded5));
    }
    // The landside entrance: two pairs of doors in the hall's glass (dark frames), under the canopy.
    for (const z of [t.z - 4, t.z + 4]) parts.metal.push(box(x1 - 0.42, x1 - 0.3, 0.4, 2.6, z - 1.3, z + 1.3, 0x2c3134));
    // The roof: a deep slab overhanging both glazed faces, its fascia, and plant behind a screen.
    parts.concrete.push(box(x0 - 2.5, x1 + 0.6, top, top + 0.6, z0 - 0.4, z1 + 0.4, 0xf0eee8));
    parts.metal.push(box(x0 - 2.6, x1 + 0.7, top + 0.6, top + 1.2, z0 - 0.5, z1 + 0.5, 0xc9ccce));
    parts.roof.push(flat(x0 - 2.3, x1 + 0.4, z0 - 0.2, z1 + 0.2, top + 0.62));
    // Columns under the airside overhang.
    for (let z = z0 + 2; z <= z1 - 2 + 1e-6; z += (z1 - z0 - 4) / 4) parts.metal.push(cylinder(x0 - 1.9, z, 0.22, 0.22, 0.4, top, 0xdedfdd, 10));
    for (let i = 0; i < 4; i++) {
      const x = x0 + 12 + i * 9;
      parts.metal.push(box(x - 2, x + 2, top + 1.2, top + 2.6, t.z - 6, t.z - 2, 0xc4c7c4));
      parts.dark.push(cylinder(x - 0.8, t.z - 4, 0.6, 0.6, top + 2.6, top + 2.64, 0x202224, 14), cylinder(x + 0.8, t.z - 4, 0.6, 0.6, top + 2.6, top + 2.64, 0x202224, 14));
    }
    parts.cladding.push(box(x0 + 8, x1 - 14, top + 1.2, top + 3.0, t.z + 2, t.z + 2.15, 0xb7bcbf));
    // The landside canopy: a slab on round columns, lights in its soffit.
    const k = TERMINAL_CANOPY;
    parts.concrete.push(box(k.west, k.east, k.y, k.y + k.thick, k.north, k.south, 0xf2f0ea));
    parts.metal.push(box(k.west, k.east + 0.05, k.y + k.thick, k.y + k.thick + 0.25, k.north - 0.05, k.south + 0.05, 0xc9ccce));
    for (const c of CANOPY_COLUMNS) parts.metal.push(cylinder(c.x, c.z, 0.2, 0.2, 0, k.y, 0xdedfdd, 12));
    for (let z = k.north + 2; z < k.south - 1; z += 4) parts.lamps.push(box(k.west + 2, k.east - 1.2, k.y - 0.04, k.y, z - 0.15, z + 0.15, LIGHT.flood));
    // Bollards along the kerb.
    for (let z = k.north + 1; z <= k.south - 1; z += 2) if (!CANOPY_COLUMNS.some((c) => Math.abs(c.z - z) < 0.8)) parts.metal.push(cylinder(k.east - 0.5, z, 0.12, 0.12, 0, 0.9, 0x55595c, 8));
  }

  /** The control tower: its operations block, a concrete shaft, the glazed cab with its gallery and roof, and the mast. */
  private tower(parts: Parts): void {
    const b = AIRPORT_TOWER_BLOCK;
    const T = AIRPORT_TOWER;
    const [x0, x1, z0, z1] = [b.x - b.w / 2, b.x + b.w / 2, b.z - b.d / 2, b.z + b.d / 2];
    parts.concrete.push(box(x0 - 0.15, x1 + 0.15, 0, 0.35, z0 - 0.15, z1 + 0.15));
    parts.stucco.push(box(x0, x1, 0.35, b.h - 0.3, z0, z1, 0xdcd8cc));
    parts.concrete.push(box(x0 - 0.1, x1 + 0.1, b.h - 0.3, b.h, z0 - 0.1, z1 + 0.1, 0xeeece6));
    // A band of glass round it, and the door on the south.
    for (const [a, c, d, e] of [[x0, x1, z1, z1 + 0.04], [x0, x1, z0 - 0.04, z0], [x0 - 0.04, x0, z0, z1], [x1, x1 + 0.04, z0, z1]] as const) parts.glass.push(box(a + (a === x0 && c === x1 ? 1 : 0), c - (a === x0 && c === x1 ? 1 : 0), 1.4, 3.2, d, e, 0, 0.7));
    parts.metal.push(box(b.x + 3, b.x + 5, 0.35, 2.6, z1 + 0.04, z1 + 0.1, 0x2c3134));
    // The shaft: concrete, octagonal, with a slot of stair windows.
    parts.concrete.push(cylinder(T.x, T.z, T.shaft + 0.2, T.shaft, 0, T.cabFloor, 0xe9e6de, 8));
    for (let y = 6; y < T.cabFloor - 2; y += 3.2) parts.glass.push(box(T.x - 0.35, T.x + 0.35, y, y + 1.4, T.z + T.shaft - 0.05, T.z + T.shaft + 0.05, 0, 0.5));
    // The cab: a floor slab and gallery, outward-leaning glass all round, mullions, and an overhanging roof.
    parts.concrete.push(cylinder(T.x, T.z, T.cabHalf + 0.8, T.cabHalf + 0.8, T.cabFloor - 0.6, T.cabFloor, 0xeeece6, 8));
    parts.metal.push(cylinder(T.x, T.z, T.cabHalf + 0.8, T.cabHalf + 0.8, T.cabFloor, T.cabFloor + 1.05, 0x9aa0a2, 8));
    parts.concrete.push(cylinder(T.x, T.z, T.cabHalf, T.cabHalf, T.cabFloor, T.cabFloor + 0.9, 0xd8d5cc, 8));
    parts.glass.push(tint(cylinder(T.x, T.z, T.cabHalf, T.cabHalf + 0.35, T.cabFloor + 0.9, T.cabTop, 0, 8), 0, 0.75));
    for (let k = 0; k < 8; k++) {
      const a = (k * Math.PI) / 4 + Math.PI / 8;
      const r = T.cabHalf + 0.25;
      parts.metal.push(box(T.x + Math.cos(a) * r - 0.07, T.x + Math.cos(a) * r + 0.07, T.cabFloor + 0.9, T.cabTop, T.z + Math.sin(a) * r - 0.07, T.z + Math.sin(a) * r + 0.07, FRAME));
    }
    parts.concrete.push(cylinder(T.x, T.z, T.cabHalf + 0.9, T.cabHalf + 0.6, T.cabTop, T.roofTop, 0xf0eee8, 8));
    parts.metal.push(cylinder(T.x, T.z, 0.08, 0.05, T.roofTop, T.mastTop, 0xd8d8d2, 6));
    parts.metal.push(box(T.x - 1.2, T.x + 1.2, T.roofTop + 1.5, T.roofTop + 1.6, T.z - 0.05, T.z + 0.05, 0xd8d8d2));
    parts.lamps.push(box(T.x - 0.15, T.x + 0.15, T.mastTop, T.mastTop + 0.3, T.z - 0.15, T.z + 0.15, LIGHT.red));
    // The rotating beacon's housing on the roof.
    parts.dark.push(cylinder(T.x + 2, T.z, 0.35, 0.3, T.roofTop, T.roofTop + 0.6, 0xe8e8e2, 10));
  }

  /** The jet bridge: rotunda on its column at the terminal, a glazed tunnel, and the cab on its wheeled leg at the door. */
  private jetBridge(parts: Parts): void {
    const j = JET_BRIDGE;
    const { rotunda: r, cab } = j;
    parts.metal.push(cylinder(r.x, r.z, r.r, r.r, j.floor - 0.3, j.floor + j.height + 0.3, 0xcfd2d3, 12));
    parts.metal.push(cylinder(r.x, r.z, 0.45, 0.45, 0, j.floor - 0.3, 0x8a8f92, 10));
    const [dx, dz] = [cab.x - r.x, cab.z - r.z];
    const len = Math.hypot(dx, dz) - r.r;
    const yaw = Math.atan2(dx, dz);
    const tube: THREE.BufferGeometry[] = [];
    const w = j.width / 2;
    // In the tunnel's own frame: from the rotunda (z 0) along +z to the cab.
    tube.push(box(-w, w, j.floor, j.floor + 0.25, 0, len, 0x9ea3a5));
    tube.push(box(-w, w, j.floor + j.height - 0.2, j.floor + j.height, 0, len, 0xcfd2d3));
    for (const s of [-1, 1]) {
      tube.push(box(s * w - 0.05, s * w + 0.05, j.floor + 0.25, j.floor + 1.0, 0, len, 0xcfd2d3));
      tube.push(box(s * w - 0.05, s * w + 0.05, j.floor + 2.1, j.floor + j.height - 0.2, 0, len, 0xcfd2d3));
      // Corrugated ribs where the sections telescope.
      for (const zz of [len * 0.45, len * 0.47]) tube.push(box(s * (w + 0.05), s * (w + 0.12), j.floor, j.floor + j.height, zz, zz + 0.15, 0xb4b8ba));
    }
    const glass = [box(-w - 0.02, -w + 0.02, j.floor + 1.0, j.floor + 2.1, 0.2, len - 0.2, 0, 0.6), box(w - 0.02, w + 0.02, j.floor + 1.0, j.floor + 2.1, 0.2, len - 0.2, 0, 0.6)];
    // The cab: a wider box, its bellows (dark) against the fuselage, and the leg and bogie under it.
    tube.push(box(-w - 0.3, w + 0.3, j.floor - 0.1, j.floor + j.height + 0.15, len, len + 2.2, 0xcfd2d3));
    const bellows = [box(-w - 0.1, w + 0.1, j.floor, j.floor + j.height, len + 2.2, len + 2.9, 0x2a2c2e)];
    for (const s of [-0.8, 0.8]) tube.push(box(s - 0.15, s + 0.15, 0.55, j.floor - 0.1, len + 0.9, len + 1.2, 0x8a8f92));
    tube.push(box(-1.1, 1.1, 0.35, 0.6, len + 0.6, len + 1.5, 0x55595c));
    for (const s of [-0.85, 0.85]) bellows.push(cylinder(0, 0, 0.35, 0.35, -0.15, 0.15, 0x1c1d1e, 12).rotateZ(Math.PI / 2).translate(s, 0.35, len + 1.05));
    parts.metal.push(...placed(tube, r.x + Math.sin(yaw) * r.r, r.z + Math.cos(yaw) * r.r, yaw));
    parts.glass.push(...placed(glass, r.x + Math.sin(yaw) * r.r, r.z + Math.cos(yaw) * r.r, yaw));
    parts.dark.push(...placed(bellows, r.x + Math.sin(yaw) * r.r, r.z + Math.cos(yaw) * r.r, yaw));
  }

  /** The airstairs and the ground power cart (code-built); the tugs, carts and refueller are models (addModels). */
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
    for (const x of [300, 610]) for (let z = AIRPORT_APRON_Z + 8; z < rn - 1; z += 8) for (const s of [-1, 1]) light(x + s * 9.6, z, LIGHT.blue, 0.3);
  }

  private night = 0;

  /** 0 by day, 1 at full dark: lamps, signs and the floodlit pools come on. */
  setNight(night: number): void {
    this.night = night;
    this.lampGlow.value = night * 7;
    this.signMaterial.emissiveIntensity = night * 0.9;
    this.poolMaterial.opacity = night * 0.5;
    if (this.pools) this.pools.visible = night > 0.05 && (!this.far || !this.far.visible);
  }

  dispose(): void {
    this.disposed = true;
    for (const g of this.geometries) g.dispose();
    for (const o of this.owned) o.dispose();
    this.group.clear();
  }
}
