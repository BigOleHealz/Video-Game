import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  abs, attribute, cos, dot, exp, float, fract, length, mix, mx_noise_float, normalView, positionViewDirection, positionWorld, pow, sign, sin,
  smoothstep, time, uv, vec2, vec3,
} from 'three/tsl';
import type { Node } from 'three/webgpu';
import { COURTYARD_BASIN } from '@game/shared';
import { GRAVITY, geyserMesh, graniteMaterial, mirrorWaterMaterial, mistMesh, tesserae, type Geyser } from './fountain-water';

/**
 * The cascade basins either side of the walk to the casino's door, in the garden fountain's language: black-granite
 * basins of dark mirror water with a gold mosaic band, and on the tower side a granite spill wall whose gold lip pours
 * a glassy sheet of water down over a gold mosaic panel into the basin, churning white where it lands. Three aerated
 * bubblers stand in a row down each basin. After dark the sheet glows warm from the lip, light blooms at its foot and
 * round the bubblers, and the walls wash teal. All shader-animated.
 *
 * The two basins mirror each other across the walk, so their ripple fields are worked out in a folded local frame (x
 * from the basins' centre line, z from each basin's centre) and each layer is one draw for both. Coping and the spill
 * wall's back go into the forecourt's merged granite, gold and lamp draws (basinStone).
 */

const B = COURTYARD_BASIN;
const [Z0, Z1] = B.zs;
const MID = (Z0 + Z1) / 2;
const HALF = Math.abs(Z1 - Z0) / 2;
const FLOOR_Y = 0.08;
const WATER_Y = 0.36;
/** The spill wall's face, in local x: the water runs from here to +hx. */
const FACE = -B.hx + B.wall - B.cope;
/** The gold lip: how far it stands out from the wall, its height, and how far short of the coping its ends stop. */
const LIP_OUT = 0.16;
const LIP_Y = B.wallTop - 0.16;
const LIP_HZ = B.hz - 0.2;
/** The sheet leaves the lip at this speed (m/s), so it falls in a shallow curve and lands `SHEET_LAND` out from the wall. */
const SHEET_V = 0.65;
const SHEET_T = Math.sqrt((2 * (LIP_Y - WATER_Y)) / GRAVITY);
const SHEET_LAND = FACE + LIP_OUT + SHEET_V * SHEET_T;
/** Bubblers down each basin's middle, local x, z, height and radius. */
const BUBBLERS = [
  { x: 0.75, z: -1.9, h: 0.7, r: 0.12, phase: 0.2 },
  { x: 0.75, z: 0, h: 1.1, r: 0.15, phase: 0.65 },
  { x: 0.75, z: 1.9, h: 0.7, r: 0.12, phase: 0.4 },
] as const;

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/**
 * Pushes the basins' stone into the forecourt's merged draws: black-granite coping on three sides with a cap 6 cm proud,
 * a gold lip and inlay, light strips under the cap's overhang, the spill wall's body and cap, and its gold pouring lip.
 */
export function basinStone(dark: THREE.BufferGeometry[], gold: THREE.BufferGeometry[], lamps: THREE.BufferGeometry[]): void {
  const { hx, hz, cope, copeTop, wall, wallTop } = B;
  const ox = hx + cope, oz = hz + cope;
  const capY = copeTop - 0.03;
  const back = B.x - ox;
  for (const z of B.zs) {
    for (const s of [-1, 1]) {
      // The long sides run from the spill wall to the east end.
      const len = ox * 2 - wall;
      const cx = back + wall + len / 2;
      dark.push(box(len, copeTop - 0.06, cope, cx, (copeTop - 0.06) / 2, z + s * (hz + cope / 2)));
      dark.push(box(len + 0.06, 0.06, cope + 0.06, cx + 0.03, capY, z + s * (hz + cope / 2 + 0.03)));
      gold.push(box(len - 0.1, 0.012, 0.05, cx, copeTop + 0.006, z + s * (hz + 0.025)));
      gold.push(box(len - 0.2, 0.008, 0.035, cx, copeTop + 0.004, z + s * (hz + cope / 2)));
      lamps.push(box(len + 0.04, 0.022, 0.03, cx + 0.03, capY - 0.045, z + s * (oz + 0.065)));
    }
    // The east end.
    dark.push(box(cope, copeTop - 0.06, hz * 2, B.x + hx + cope / 2, (copeTop - 0.06) / 2, z));
    dark.push(box(cope + 0.06, 0.06, oz * 2 + 0.12, B.x + hx + cope / 2 + 0.03, capY, z));
    gold.push(box(0.05, 0.012, hz * 2 + 0.1, B.x + hx + 0.025, copeTop + 0.006, z));
    gold.push(box(0.035, 0.008, oz * 2 - 0.2, B.x + hx + cope / 2, copeTop + 0.004, z));
    lamps.push(box(0.03, 0.022, oz * 2 + 0.16, B.x + ox + 0.065, capY - 0.045, z));
    // The spill wall: its body (the face toward the water is the basin's own draw), a proud cap with a gold inlay, and the gold lip it pours from.
    dark.push(box(wall, wallTop - 0.07, oz * 2, back + wall / 2, (wallTop - 0.07) / 2, z));
    dark.push(box(wall + 0.1, 0.07, oz * 2 + 0.1, back + wall / 2, wallTop - 0.035, z));
    gold.push(box(0.04, 0.008, oz * 2 - 0.1, back + wall / 2, wallTop + 0.004, z));
    gold.push(box(LIP_OUT, 0.03, LIP_HZ * 2, B.x + FACE + LIP_OUT / 2, LIP_Y, z));
    gold.push(box(0.03, 0.08, LIP_HZ * 2 + 0.06, B.x + FACE + LIP_OUT - 0.015, LIP_Y - 0.03, z));
    // Light tucked under the lip to light the sheet from behind (it reads as the sheet's own glow after dark).
    lamps.push(box(0.025, 0.02, LIP_HZ * 2 - 0.1, B.x + FACE + 0.04, LIP_Y - 0.04, z));
  }
}

/** The basins' water, floor and mosaic, sheets, bubblers and mist. Five draws (two on Low: an opaque water and the sheets). */
export class CasinoBasinsView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(lean: boolean, night: Node<'float'>) {
    this.group.name = 'palma-forecourt-basins';
    const add = (mesh: THREE.Mesh, order = 0): THREE.Mesh => {
      mesh.renderOrder = order;
      this.group.add(mesh);
      this.geometries.push(mesh.geometry);
      this.materials.push(mesh.material as THREE.Material);
      return mesh;
    };
    const { hx, hz } = B;
    // The folded local frame: both basins map onto one.
    const p = vec2(positionWorld.x.sub(B.x), abs(positionWorld.z.sub(MID)).sub(HALF));

    // Ripples, foam and light: a wind cross-hatch, rings from each bubbler, and a line of churn where the sheet lands.
    let slope: Node<'vec2'> = vec2(
      cos(p.x.mul(2.3).add(p.y.mul(0.9)).add(time.mul(1.1))).mul(0.035),
      cos(p.y.mul(2.9).sub(p.x.mul(0.7)).add(time.mul(1.4))).mul(0.035),
    );
    let foam: Node<'float'> = float(0);
    let uplight: Node<'float'> = float(0);
    // Low draws no bubblers, so their churn and light stay out of its water.
    (lean ? [] : BUBBLERS).forEach((g, i) => {
      const d = p.sub(vec2(g.x, g.z));
      const r = length(d).add(0.001);
      slope = slope.add(d.div(r).mul(sin(r.mul(9).sub(time.mul(6))).mul(exp(r.mul(-0.9)).mul(0.07 + g.h * 0.04))));
      const churn = mx_noise_float(vec3(d.mul(7), time.mul(2.4).add(i * 3.1))).mul(0.5).add(0.5);
      foam = foam.add(smoothstep(g.r + 0.3 + g.h * 0.15, g.r * 0.5, r).mul(churn.mul(0.7).add(0.3)));
      uplight = uplight.add(exp(r.mul(r).mul(-3)).mul(0.45 + g.h * 0.2));
    });
    {
      const dx = p.x.sub(SHEET_LAND);
      const r = abs(dx).add(0.001);
      const along = smoothstep(LIP_HZ + 0.05, LIP_HZ - 0.3, abs(p.y));
      slope = slope.add(vec2(sign(dx).mul(sin(r.mul(11).sub(time.mul(6.5)))).mul(exp(r.mul(-1.3)).mul(0.1)).mul(along), 0));
      const churn = mx_noise_float(vec3(dx.mul(7), p.y.mul(5), time.mul(2.6))).mul(0.5).add(0.5);
      foam = foam.add(smoothstep(0.32, 0.02, r).mul(churn.mul(0.75).add(0.25)).mul(along));
      uplight = uplight.add(exp(r.mul(r).mul(-2.5)).mul(0.9).mul(along));
    }
    const rel = vec2(p.x.sub((FACE + hx) / 2).abs(), abs(p.y));
    const halfX = (hx - FACE) / 2;
    const wallWash = smoothstep(0.35, 0.0, float(hz).sub(rel.y)).max(smoothstep(0.35, 0.0, float(halfX).sub(rel.x)));

    const water = new THREE.PlaneGeometry(hx - FACE, hz * 2).rotateX(-Math.PI / 2).translate(B.x + (FACE + hx) / 2, WATER_Y, 0);
    const waters = B.zs.map((z) => water.clone().translate(0, 0, z));
    water.dispose();
    const waterGeo = mergeGeometries(waters, false)!;
    for (const g of waters) g.dispose();
    const waterMat = mirrorWaterMaterial({ slope, foam, uplight, wall: wallWash, night });
    if (lean) {
      // Low draws no floor: the water itself carries the granite's darkness and hides the paving under it.
      waterMat.transparent = false;
      waterMat.depthWrite = true;
      waterMat.opacityNode = null;
    }
    add(new THREE.Mesh(waterGeo, waterMat), 1);

    if (!lean) {
      // The floor, the inner walls and the spill wall's face: black granite, a gold mosaic band inset from the walls, a gold
      // medallion under each bubbler, and on the spill wall a panel of gold mosaic behind the falling sheet. Gold
      // collars round the bubblers share the draw.
      const geos: THREE.BufferGeometry[] = [];
      const panel: number[] = [];
      const solid: number[] = [];
      const push = (g: THREE.BufferGeometry, isPanel: number, isGold: number): void => {
        const flat = g.index ? g.toNonIndexed() : g;
        if (flat !== g) g.dispose();
        geos.push(flat);
        for (let v = 0; v < flat.attributes.position!.count; v++) {
          panel.push(isPanel);
          solid.push(isGold);
        }
      };
      const wallH = B.copeTop - FLOOR_Y;
      const faceH = LIP_Y - FLOOR_Y;
      const width = hx - FACE;
      const cx = B.x + (FACE + hx) / 2;
      for (const z of B.zs) {
        push(new THREE.PlaneGeometry(width, hz * 2).rotateX(-Math.PI / 2).translate(cx, FLOOR_Y, z), 0, 0);
        for (const s of [-1, 1]) push(new THREE.PlaneGeometry(width, wallH).rotateY(s > 0 ? Math.PI : 0).translate(cx, FLOOR_Y + wallH / 2, z + s * hz), 0, 0);
        push(new THREE.PlaneGeometry(hz * 2, wallH).rotateY(-Math.PI / 2).translate(B.x + hx, FLOOR_Y + wallH / 2, z), 0, 0);
        push(new THREE.PlaneGeometry(hz * 2, faceH).rotateY(Math.PI / 2).translate(B.x + FACE + 0.002, FLOOR_Y + faceH / 2, z), 1, 0);
        for (const g of BUBBLERS) {
          const bz = z + (z < MID ? -g.z : g.z);
          // A slim gold ring just awash round each bubbler, and its nozzle on the floor.
          push(new THREE.TorusGeometry(g.r + 0.2, 0.018, 6, 32).rotateX(Math.PI / 2).translate(B.x + g.x, WATER_Y - 0.01, bz), 0, 1);
          push(new THREE.CylinderGeometry(0.05, 0.07, 0.08, 10).translate(B.x + g.x, FLOOR_Y + 0.04, bz), 0, 1);
        }
      }
      const floorGeo = mergeGeometries(geos, false)!;
      for (const g of geos) g.dispose();
      floorGeo.setAttribute('aPanel', new THREE.Float32BufferAttribute(panel, 1));
      floorGeo.setAttribute('aGold', new THREE.Float32BufferAttribute(solid, 1));
      const aPanel = attribute('aPanel', 'float');
      const aGold = attribute('aGold', 'float');
      const inset = float(hz).sub(rel.y).min(float(halfX).sub(rel.x));
      const band = smoothstep(0.34, 0.32, inset).mul(smoothstep(0.18, 0.2, inset));
      let ring: Node<'float'> = float(0);
      for (const g of BUBBLERS) {
        const r = length(p.sub(vec2(g.x, g.z)));
        ring = ring.max(smoothstep(0.04, 0.0, abs(r.sub(0.55))).add(smoothstep(0.02, 0.0, abs(r.sub(0.7)))));
      }
      const onFloor = smoothstep(FLOOR_Y + 0.02, FLOOR_Y + 0.005, positionWorld.y);
      // The spill wall's panel, tiled on its own face (z along, y up), with a granite border.
      const tile = fract(vec2(positionWorld.z, positionWorld.y).mul(14));
      // Black and gold tesserae, mixed at random so the panel reads as a rich mosaic rather than a sheet of gold.
      const cell = vec2(positionWorld.z, positionWorld.y).mul(14).floor();
      const pick = fract(sin(dot(cell, vec2(12.9898, 78.233))).mul(43758.5453));
      const tilesYZ = smoothstep(0.42, 0.48, pick).mul(smoothstep(0.0, 0.12, tile.x)).mul(smoothstep(0.0, 0.12, tile.y)).mul(smoothstep(1.0, 0.88, tile.x)).mul(smoothstep(1.0, 0.88, tile.y));
      const inPanel = smoothstep(LIP_HZ - 0.02, LIP_HZ - 0.05, abs(p.y))
        .mul(smoothstep(WATER_Y - 0.1, WATER_Y - 0.07, positionWorld.y))
        .mul(smoothstep(LIP_Y - 0.1, LIP_Y - 0.13, positionWorld.y));
      const goldK = band.max(ring).mul(tesserae()).mul(onFloor).mul(float(1).sub(aPanel)).max(inPanel.mul(tilesYZ).mul(aPanel)).max(aGold);
      // The panel glows warm up its height after dark, as if lit by the light tucked under the lip.
      const panelGlow = aPanel.mul(inPanel).mul(smoothstep(WATER_Y, LIP_Y, positionWorld.y).mul(0.5).add(0.4));
      const floorMat = graniteMaterial({ gold: goldK, solid: aGold.max(panelGlow.mul(0.6)), uplight, wall: wallWash, night, goldGlow: 0.6 });
      add(new THREE.Mesh(floorGeo, floorMat)).receiveShadow = true;

      // Bubblers: short aerated columns from the shared geyser.
      const geysers: Geyser[] = B.zs.flatMap((z) => BUBBLERS.map((g) => ({ x: B.x + g.x, y: WATER_Y, z: z + (z < MID ? -g.z : g.z), h: g.h, r: g.r, phase: g.phase + (z < MID ? 0 : 0.5), breathe: 0.18 })));
      add(geyserMesh(geysers, lean, night), 2);
    }

    add(this.sheets(night, lean), 3);

    if (!lean) {
      // Mist where the sheet lands and at each bubbler's foot.
      const spots: [number, number, number, number][] = [];
      for (const z of B.zs) {
        for (let k = 0; k < 5; k++) spots.push([B.x + SHEET_LAND + 0.05, WATER_Y + 0.08, z - LIP_HZ + 0.5 + (k / 4) * (LIP_HZ * 2 - 1), 0.6]);
        for (const g of BUBBLERS) spots.push([B.x + g.x + 0.15, WATER_Y + 0.08, z + (z < MID ? -g.z : g.z), 0.45]);
      }
      add(mistMesh(spots, night), 4);
    }
  }

  /**
   * The falling sheets: a curtain from each lip, curving out as it falls. Near the lip it's smooth, clear glass with
   * bright edges; lower down streaks race through it and it frays into ropes before it hits the water. After dark it's
   * lit warm from the lip, like fibre optics, fading toward the foot.
   */
  private sheets(night: Node<'float'>, lean: boolean): THREE.Mesh {
    const cols = lean ? 12 : 28;
    const rows = lean ? 8 : 16;
    const pos: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    let base = 0;
    for (const z of B.zs) {
      for (let j = 0; j <= rows; j++) {
        const v = j / rows;
        const t = v * SHEET_T;
        const x = B.x + FACE + LIP_OUT + SHEET_V * t;
        const y = LIP_Y - 0.5 * GRAVITY * t * t - (v === 1 ? 0.02 : 0);
        for (let i = 0; i <= cols; i++) {
          const u = i / cols;
          pos.push(x, y, z - LIP_HZ + u * LIP_HZ * 2);
          uvs.push(u, v);
        }
      }
      for (let j = 0; j < rows; j++) {
        for (let i = 0; i < cols; i++) {
          const a = base + j * (cols + 1) + i;
          index.push(a, a + cols + 1, a + 1, a + 1, a + cols + 1, a + cols + 2);
        }
      }
      base += (rows + 1) * (cols + 1);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(index);
    geo.computeVertexNormals();
    const down = uv().y;
    const across = uv().x;
    const wz = positionWorld.z;
    const streaks = smoothstep(0.35, 0.8, mx_noise_float(vec3(wz.mul(9), down.mul(2.2).sub(time.mul(3.2)), 0.5)).mul(0.5).add(0.5));
    const fine = mx_noise_float(vec3(wz.mul(26), down.mul(5).sub(time.mul(5)), 2.5)).mul(0.5).add(0.5);
    const fray = mx_noise_float(vec3(wz.mul(14), down.mul(3).sub(time.mul(4)), 7.5)).mul(0.5).add(0.5);
    const rim = pow(float(1).sub(abs(dot(normalView, positionViewDirection))), 2);
    const edges = smoothstep(0.0, 0.03, across).mul(smoothstep(1.0, 0.97, across));
    const rough = smoothstep(0.1, 0.8, down);
    const mat = new THREE.MeshStandardNodeMaterial({ transparent: true, depthWrite: false, roughness: 0.05, metalness: 0, side: THREE.DoubleSide });
    mat.colorNode = vec3(0.9, 0.96, 1.0);
    mat.emissiveNode = mix(vec3(0.2, 0.25, 0.28), vec3(1.0, 0.8, 0.5).mul(float(1.25).sub(down.mul(0.6))), night).mul(streaks.mul(rough).mul(0.5).add(0.8));
    mat.opacityNode = float(0.34)
      .add(rim.mul(0.35))
      .add(streaks.mul(0.4).add(fine.mul(0.2)).mul(rough.mul(0.7).add(0.3)))
      .add(smoothstep(0.08, 0.0, down).mul(0.3))
      .mul(edges)
      .mul(smoothstep(1.0, 0.82, down.add(fray.mul(0.18).mul(rough))).mul(0.6).add(0.4))
      .min(0.9);
    return new THREE.Mesh(geo, mat);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.group.removeFromParent();
  }
}
