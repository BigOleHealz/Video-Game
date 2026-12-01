import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  abs, atan, attribute, cos, dot, exp, float, floor, fract, length, mix, mx_noise_float, normalView, positionViewDirection, positionWorld, pow,
  sin, smoothstep, step, time, uniform, uv, vec2, vec3,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { FOUNTAIN, FOUNTAIN_POOL } from '@game/shared';
import { GRAVITY, Spray, arcMesh, geyserMesh, graniteMaterial, mirrorWaterMaterial, mistMesh, tesserae, type Arc, type Geyser } from './fountain-water';

/** Where the statue stands: the top of the pedestal in the upper bowl. */
export const FOUNTAIN_TOP = 4.0;

const P = FOUNTAIN_POOL;
const FLOOR_Y = P.floor;
const WATER_Y = P.water;
/** The drum in the pool's heart: a black-granite table brimming with a film of water that spills over its edge all round. */
const DRUM_R = P.column;
const TABLE_Y = P.drumTop;
/** The pedestal column standing on the table, and the shallow upper bowl it carries, whose rim pours a veil onto the table. */
const COLUMN_R = 0.78;
const BOWL = { rim: 1.75, y: 3.84, depth: 0.42 } as const;
const VEIL_FOOT = 2.05;
/** Geysers ring the drum; each one is fed by two arcs from the kerb that cross their neighbours' on the way in. */
const GEYSER_R = 4.6;
const GEYSER_N = 8;
const GEYSER_OFF = Math.PI / 8;
const NOZZLE_R = P.inner - 0.45;
const ARC_APEX = 1.7;
const ARC_SWEEP = 1.5 * ((Math.PI * 2) / 16);

function geysers(): Geyser[] {
  return Array.from({ length: GEYSER_N }, (_, k) => {
    const a = GEYSER_OFF + (k / GEYSER_N) * Math.PI * 2;
    const tall = k % 2 === 0;
    // The phase runs round the ring, so a swell chases round the drum.
    return { x: FOUNTAIN.x + Math.cos(a) * GEYSER_R, y: WATER_Y, z: FOUNTAIN.z + Math.sin(a) * GEYSER_R, h: tall ? 3.3 : 2.3, r: tall ? 0.17 : 0.14, phase: k / GEYSER_N, breathe: 0.24 };
  });
}

/** Sixteen nozzles round the kerb; each arc sweeps 1.5 nozzle spacings sideways into a geyser, so neighbouring arcs cross. */
function arcs(): Arc[] {
  const out: Arc[] = [];
  const vy = Math.sqrt(2 * GRAVITY * ARC_APEX);
  const flight = (2 * vy) / GRAVITY;
  for (let k = 0; k < GEYSER_N; k++) {
    const a = GEYSER_OFF + (k / GEYSER_N) * Math.PI * 2;
    const gx = FOUNTAIN.x + Math.cos(a) * GEYSER_R;
    const gz = FOUNTAIN.z + Math.sin(a) * GEYSER_R;
    for (const side of [-1, 1]) {
      const n = a + side * ARC_SWEEP;
      const x0 = FOUNTAIN.x + Math.cos(n) * NOZZLE_R;
      const z0 = FOUNTAIN.z + Math.sin(n) * NOZZLE_R;
      out.push({ x0, y0: WATER_Y + 0.05, z0, vx: (gx - x0) / flight, vy, vz: (gz - z0) / flight, flight, phase: (k + (side > 0 ? 0.5 : 0)) / GEYSER_N });
    }
  }
  return out;
}

/** A lathe from a list of [radius, height] points. */
const lathe = (pts: number[][], segments = 64): THREE.BufferGeometry => new THREE.LatheGeometry(pts.map(([r, h]) => new THREE.Vector2(r!, h!)), segments);

/** The pedestal: a stepped plinth on the table, a fluted column with entasis, and the upper bowl, all black granite. */
function pedestal(): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  out.push(lathe([[0.001, TABLE_Y], [1.3, TABLE_Y], [1.3, TABLE_Y + 0.16], [1.08, TABLE_Y + 0.16], [1.08, TABLE_Y + 0.32], [0.001, TABLE_Y + 0.32]], 48));
  const y0 = TABLE_Y + 0.32;
  const y1 = BOWL.y - BOWL.depth - 0.32;
  const col = new THREE.CylinderGeometry(COLUMN_R * 0.86, COLUMN_R, y1 - y0, 48, 12, true).translate(0, (y0 + y1) / 2, 0);
  const pos = col.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const t = (pos.getY(i) - y0) / (y1 - y0);
    const k = 1 + 0.06 * Math.sin(t * Math.PI) + 0.035 * Math.cos(Math.atan2(z, x) * 20);
    pos.setX(i, x * k);
    pos.setZ(i, z * k);
  }
  col.computeVertexNormals();
  out.push(col);
  const { rim, y, depth } = BOWL;
  out.push(lathe([
    [COLUMN_R * 0.9, y1 - 0.02], [rim * 0.45, y - depth - 0.12], [rim * 0.78, y - depth * 0.55], [rim * 0.97, y - depth * 0.12], [rim + 0.04, y - 0.02],
    [rim + 0.04, y + 0.05], [rim - 0.1, y + 0.06], [rim - 0.16, y - 0.04], [rim * 0.7, y - depth * 0.55], [0.001, y - depth * 0.62],
  ]));
  // The statue's plinth, standing up out of the bowl's water.
  out.push(new THREE.CylinderGeometry(0.62, 0.72, FOUNTAIN_TOP - (y - depth * 0.62), 32).translate(0, (FOUNTAIN_TOP + y - depth * 0.62) / 2, 0));
  return out;
}

/** The solid gold: bands on the pedestal, the bowl's rim, the plinth's collar, a band round the drum, and the arcs' nozzles. */
function goldWork(arcList: readonly Arc[]): THREE.BufferGeometry[] {
  const ring = (r: number, tube: number, y: number, seg = 64): THREE.BufferGeometry => new THREE.TorusGeometry(r, tube, 8, seg).rotateX(Math.PI / 2).translate(0, y, 0);
  const out: THREE.BufferGeometry[] = [
    ring(1.3, 0.035, TABLE_Y + 0.16),
    ring(1.09, 0.04, TABLE_Y + 0.32),
    ring(COLUMN_R * 0.93, 0.05, BOWL.y - BOWL.depth - 0.36, 48),
    ring(BOWL.rim + 0.04, 0.06, BOWL.y + 0.055),
    ring(0.63, 0.045, FOUNTAIN_TOP - 0.02, 32),
    ring(DRUM_R + 0.01, 0.03, WATER_Y + 0.2, 96),
    ring(DRUM_R + 0.01, 0.022, TABLE_Y - 0.12, 96),
  ];
  for (const a of arcList) {
    const x = a.x0 - FOUNTAIN.x;
    const z = a.z0 - FOUNTAIN.z;
    out.push(new THREE.CylinderGeometry(0.045, 0.06, WATER_Y - FLOOR_Y + 0.04, 10).translate(x, (FLOOR_Y + WATER_Y + 0.04) / 2, z));
    out.push(new THREE.SphereGeometry(0.05, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2).translate(x, WATER_Y + 0.04, z));
  }
  return out;
}

/**
 * The centaur fountain, restyled to match the garden's reflecting pool: a round black-granite basin of dark mirror water
 * with gold mosaic, a granite drum brimming over its edge in a glassy sheet, a fluted column carrying an upper bowl that
 * pours a veil onto the drum, and the gilded centaur on top. Eight foaming geysers ring the drum, swelling one after
 * another round it, each fed by two laminar arcs from the kerb that cross their neighbours' overhead. After dark the
 * arcs glow like fibre optics, the geysers and sheets are lit warm from below, and the walls glow teal. All shaders on
 * seven draws (five on Low): nothing moves on the CPU and the server never hears of it.
 */
export class CasinoFountainView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];

  /** `night` is the forecourt's 0 (day) to 1 (night) uniform. */
  constructor(shadows: boolean, lean: boolean, night: Node<'float'> = uniform(0)) {
    this.group.name = 'palma-fountain';
    const addMesh = (mesh: THREE.Mesh, order = 0): THREE.Mesh => {
      mesh.renderOrder = order;
      this.group.add(mesh);
      this.geometries.push(mesh.geometry);
      this.materials.push(mesh.material as THREE.Material);
      return mesh;
    };
    const GEYSERS = geysers();
    const ARCS = arcs();

    // Fields over the water, in polar form round the fountain's centre so eight geysers cost two lookups: the two
    // nearest geysers' rings, foam and light; the sheet's landing round the drum's foot; wind ripples; and, up on the
    // table, the veil's landing.
    const p = positionWorld.xz;
    const rel = p.sub(vec2(FOUNTAIN.x, FOUNTAIN.z));
    const r = length(rel).add(0.001);
    const radial = rel.div(r);
    const th = atan(rel.y, rel.x);
    const step8 = (Math.PI * 2) / GEYSER_N;
    const cell = floor(th.sub(GEYSER_OFF).div(step8));
    let slope: Node<'vec2'> = vec2(
      cos(p.x.mul(2.3).add(p.y.mul(0.9)).add(time.mul(1.1))).mul(0.035),
      cos(p.y.mul(2.9).sub(p.x.mul(0.7)).add(time.mul(1.4))).mul(0.035),
    );
    let foam: Node<'float'> = float(0);
    let uplight: Node<'float'> = float(0);
    let nearest: Node<'float'> = float(99);
    for (const k of [0, 1]) {
      const a = cell.add(k).mul(step8).add(GEYSER_OFF);
      const d = rel.sub(vec2(cos(a), sin(a)).mul(GEYSER_R));
      const dr = length(d).add(0.001);
      nearest = nearest.min(dr);
      const fade = smoothstep(3.2, 1.8, dr);
      slope = slope.add(d.div(dr).mul(sin(dr.mul(7).sub(time.mul(5.5))).mul(exp(dr.mul(-0.55)).mul(0.16)).mul(fade)));
      const churn = mx_noise_float(vec3(d.mul(6), time.mul(2.2).add(cell.add(k).mul(3.1)))).mul(0.5).add(0.5);
      foam = foam.add(smoothstep(0.95, 0.08, dr).mul(churn.mul(0.7).add(0.3)));
      uplight = uplight.add(exp(dr.mul(dr).mul(-1.6)).mul(0.85));
    }
    // The drum's sheet lands just off its face: a churning white ring and ripples running outward.
    const s = r.sub(DRUM_R + 0.04);
    const sheetChurn = mx_noise_float(vec3(th.mul(26), s.mul(8), time.mul(2.6))).mul(0.5).add(0.5);
    foam = foam.add(smoothstep(0.42, 0.0, s).mul(step(-0.06, s)).mul(sheetChurn.mul(0.6).add(0.25)));
    slope = slope.add(radial.mul(sin(s.mul(9).sub(time.mul(5))).mul(exp(s.abs().mul(-1.4)).mul(0.05))));
    uplight = uplight.add(exp(s.mul(s).mul(-6)).mul(0.35));
    const wallPool = smoothstep(0.9, 0.0, float(P.inner).sub(r)).max(smoothstep(0.7, 0.0, s));
    // Up on the table: the veil lands in a ring of foam and spreads ripples both ways; the brim glows after dark.
    const q = r.sub(VEIL_FOOT);
    const veilChurn = mx_noise_float(vec3(th.mul(20), q.mul(9), time.mul(3))).mul(0.5).add(0.5);
    const tableFoam = smoothstep(0.32, 0.0, q.abs()).mul(veilChurn.mul(0.6).add(0.3));
    const tableSlope = slope.add(radial.mul(sin(q.abs().mul(12).sub(time.mul(6))).mul(exp(q.abs().mul(-2)).mul(0.06))));
    const tableLight = exp(q.mul(q).mul(-5)).mul(0.6);
    const tableWall = smoothstep(0.5, 0.0, float(DRUM_R).sub(r));
    const up = smoothstep(0.7, 0.9, positionWorld.y);
    const waterSlope = mix(slope, tableSlope, up);
    const waterFoam = mix(foam, tableFoam, up);
    const waterLight = mix(uplight, tableLight, up);
    const waterWall = mix(wallPool, tableWall, up);

    // Stone: the pool's floor and inner wall, the drum, the pedestal and the bowl in polished black granite; gold mosaic
    // in the floors (a band inside the kerb and round the drum, medallions under the geysers, a sunburst on the table);
    // solid gold fittings (marked by an attribute) in the same draw.
    const stone: THREE.BufferGeometry[] = [
      new THREE.RingGeometry(DRUM_R - 0.02, P.inner + 0.01, 96, 1).rotateX(-Math.PI / 2).translate(0, FLOOR_Y, 0),
      // The inner face of the kerb, facing the water.
      lathe([[P.inner, P.wallTop - 0.02], [P.inner, FLOOR_Y - 0.01]], 96),
      // The drum: its face down into the pool, a slight lip, and the table's top.
      lathe([[DRUM_R - 0.06, FLOOR_Y - 0.01], [DRUM_R, FLOOR_Y + 0.05], [DRUM_R, TABLE_Y - 0.05], [DRUM_R + 0.03, TABLE_Y - 0.03], [DRUM_R + 0.03, TABLE_Y - 0.005], [DRUM_R - 0.03, TABLE_Y - 0.01], [0.001, TABLE_Y - 0.02]], 96),
      ...pedestal(),
    ];
    const solid = goldWork(ARCS);
    for (const g of stone) g.setAttribute('aGold', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position!.count), 1));
    for (const g of solid) g.setAttribute('aGold', new THREE.Float32BufferAttribute(new Float32Array(g.attributes.position!.count).fill(1), 1));
    const all = [...stone, ...solid].map((g) => {
      if (!g.index) return g;
      const flat = g.toNonIndexed();
      g.dispose();
      return flat;
    });
    const aGold = attribute('aGold', 'float');
    const y = positionWorld.y;
    const onFloor = smoothstep(FLOOR_Y + 0.02, FLOOR_Y + 0.005, y);
    const onTable = smoothstep(0.015, 0.003, y.sub(TABLE_Y - 0.02).abs()).mul(step(r, DRUM_R - 0.03));
    const thin = (x: Node<'float'>, w: number): Node<'float'> => smoothstep(w, w * 0.5, x.abs());
    const inset = float(P.inner).sub(r);
    const floorGold = smoothstep(0.42, 0.4, inset).mul(smoothstep(0.24, 0.26, inset))
      .max(smoothstep(0.42, 0.4, s).mul(smoothstep(0.22, 0.24, s)))
      .max(thin(nearest.sub(0.62), 0.05).add(thin(nearest.sub(0.8), 0.025)));
    const ray = thin(fract(th.mul(24 / (Math.PI * 2))).sub(0.5).mul(r).mul((Math.PI * 2) / 24), 0.045);
    const tableGold = thin(r.sub(2.45), 0.06).max(thin(r.sub(3.05), 0.08)).max(ray.mul(step(2.45, r)).mul(step(r, 3.05)));
    const gold = floorGold.mul(onFloor).max(tableGold.mul(onTable)).mul(tesserae()).max(aGold);
    const underwater = smoothstep(WATER_Y + 0.02, WATER_Y - 0.06, y).max(onTable);
    const graniteMat = graniteMaterial({ gold, solid: aGold, uplight: uplight.mul(onFloor), wall: wallPool.mul(step(y, P.wallTop)), night, causticMask: underwater, goldGlow: 0.3 });
    graniteMat.side = THREE.DoubleSide;
    const graniteGeo = mergeGeometries(all, false)!.translate(FOUNTAIN.x, 0, FOUNTAIN.z);
    for (const g of all) g.dispose();
    const granite = addMesh(new THREE.Mesh(graniteGeo, graniteMat));
    granite.castShadow = shadows;
    granite.receiveShadow = true;

    // Water: the pool, the film brimming on the table, and the upper bowl, all one dark mirror.
    const waters = [
      new THREE.RingGeometry(DRUM_R, P.inner, 96, 1).rotateX(-Math.PI / 2).translate(0, WATER_Y, 0),
      new THREE.CircleGeometry(DRUM_R + 0.03, 96).rotateX(-Math.PI / 2).translate(0, TABLE_Y, 0),
      new THREE.CircleGeometry(BOWL.rim - 0.14, 48).rotateX(-Math.PI / 2).translate(0, BOWL.y - 0.05, 0),
    ];
    const waterGeo = mergeGeometries(waters, false)!.translate(FOUNTAIN.x, 0, FOUNTAIN.z);
    for (const g of waters) g.dispose();
    addMesh(new THREE.Mesh(waterGeo, mirrorWaterMaterial({ slope: waterSlope, foam: waterFoam, uplight: waterLight, wall: waterWall, night })), 1);

    // Sheets: the drum's overflow, a short glassy skirt from its lip into the pool, and the veil from the bowl's rim to the
    // table. Clear water with irregular bright threads sliding down it, catching the light at its edges; lit warm after dark.
    const sheets = [
      new THREE.CylinderGeometry(DRUM_R + 0.05, DRUM_R + 0.1, TABLE_Y - WATER_Y, 128, 1, true).translate(0, (TABLE_Y + WATER_Y) / 2, 0),
      new THREE.CylinderGeometry(BOWL.rim + 0.08, VEIL_FOOT, BOWL.y - TABLE_Y, 96, 1, true).translate(0, (BOWL.y + TABLE_Y) / 2, 0),
    ];
    const sheetGeo = mergeGeometries(sheets, false)!.translate(FOUNTAIN.x, 0, FOUNTAIN.z);
    for (const g of sheets) g.dispose();
    const su = uv();
    const col = floor(su.x.mul(360));
    const h1 = fract(sin(col.mul(12.9898)).mul(43758.5453));
    const h2 = fract(sin(col.mul(78.233)).mul(24634.6345));
    const across = abs(fract(su.x.mul(360)).sub(0.5)).mul(2);
    const thread = smoothstep(h1.mul(0.5).add(0.35), 0.0, across).mul(h2.mul(0.7).add(0.3));
    const fall = fract(su.y.mul(h1.mul(2).add(1.5)).add(time.mul(h2.mul(1.2).add(1.4))).add(h1.mul(9)));
    const broken = smoothstep(0.0, 0.25, fall).mul(smoothstep(1.0, 0.55, fall));
    const rim = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 2);
    const sheetMat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.05, metalness: 0 });
    const lit = thread.mul(broken);
    sheetMat.colorNode = vec3(0.86, 0.95, 1.0);
    sheetMat.opacityNode = float(0.035).add(lit.mul(0.15)).add(rim.mul(0.16)).mul(smoothstep(0.0, 0.12, su.y).mul(0.4).add(0.6)).min(0.7);
    sheetMat.emissiveNode = mix(vec3(0.1, 0.13, 0.15), vec3(1.0, 0.8, 0.5).mul(lit.mul(0.9).add(0.25)), night);
    addMesh(new THREE.Mesh(sheetGeo, sheetMat), 2);

    // The geysers, swelling in turn round the drum, and the arcs that feed them.
    addMesh(geyserMesh(GEYSERS, lean, night), 2);
    addMesh(arcMesh(ARCS, lean, night), 3);

    if (!lean) {
      // Spray off the arcs and the geysers' crowns, and drips off the bowl's rim.
      const spray = new Spray();
      let seed = 23;
      const rnd = (): number => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
      for (const a of ARCS) spray.arc(a, 5, rnd);
      for (const g of GEYSERS) spray.crown(g, rnd, WATER_Y);
      addMesh(spray.build(night), 3);

      // Mist round each geyser's base, along the drum's foot, and where the veil meets the table.
      const spots: [number, number, number, number][] = [];
      for (const g of GEYSERS) {
        for (let k = 0; k < 3; k++) {
          const ang = (k / 3) * Math.PI * 2 + g.phase * 5;
          spots.push([g.x + Math.cos(ang) * (g.r + 0.35), WATER_Y + 0.1, g.z + Math.sin(ang) * (g.r + 0.35), 0.75 + g.h * 0.15]);
        }
      }
      for (let i = 0; i < 14; i++) {
        const ang = (i / 14) * Math.PI * 2;
        spots.push([FOUNTAIN.x + Math.cos(ang) * (DRUM_R + 0.3), WATER_Y + 0.08, FOUNTAIN.z + Math.sin(ang) * (DRUM_R + 0.3), 0.7]);
      }
      for (let i = 0; i < 8; i++) {
        const ang = ((i + 0.5) / 8) * Math.PI * 2;
        spots.push([FOUNTAIN.x + Math.cos(ang) * VEIL_FOOT, TABLE_Y + 0.08, FOUNTAIN.z + Math.sin(ang) * VEIL_FOOT, 0.6]);
      }
      addMesh(mistMesh(spots, night), 4);
    }
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
