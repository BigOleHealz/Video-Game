import * as THREE from 'three/webgpu';
import { floor, float, fract, mix, sin, mx_noise_float, positionWorld, step, texture, uniform, uv, vec3 } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { miamiGroundY } from '@game/shared';
import { OCEAN_RESCUE_HQ, stationWorld } from '@game/shared/miami-stations';

/**
 * The Miami Beach Ocean Rescue headquarters (#1447 AC6, shared world/miami/stations.ts OCEAN_RESCUE_HQ): a pale
 * Streamline pavilion with fully rounded ends, a ribbon of dark windows wrapping the seaward face and both ends, three
 * dark speed lines over it, OCEAN RESCUE in dark letters on the seaward face (a public body: its real name), and a
 * glazed lookout on the roof up to the LiDAR's 6.19 m. Code-built: the walls, bands and caps are one vertex-coloured
 * mesh, the glass a second and the lettering a third (three draws). Its colliders are stations.ts hqBoxes.
 *
 * At night the windows glow faintly and the lettering softly (emissive only: no lights join the scene).
 */

type Pt = readonly [number, number];

/** A stadium's outline (local x along, z across; its ends half circles of `r`), counter-clockwise from above from the seaward (-z) side's west end. */
export function stadium(length: number, depth: number, cz = 0, arc = 12): Pt[] {
  const r = depth / 2;
  const s = Math.max(0, length / 2 - r);
  const out: Pt[] = [];
  for (let i = 0; i <= arc; i++) {
    const a = -Math.PI / 2 + (i / arc) * Math.PI;
    out.push([s + r * Math.cos(a), cz + r * Math.sin(a)]);
  }
  for (let i = 0; i <= arc; i++) {
    const a = Math.PI / 2 + (i / arc) * Math.PI;
    out.push([-s + r * Math.cos(a), cz + r * Math.sin(a)]);
  }
  return out;
}

/**
 * A wall strip round a closed outline (or the part of it from point `from` to `to`) between y0 and y1, pushed `off` m
 * out, facing out; smooth normals (an outline's corners are an arc's facets). Uvs in metres (along, up).
 */
export function strip(ring: readonly Pt[], y0: number, y1: number, off = 0, from = 0, to = ring.length): THREE.BufferGeometry {
  const n = ring.length;
  const pos: number[] = [];
  const nor: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  let along = 0;
  const normalAt = (i: number): [number, number] => {
    const [ax, az] = ring[(i - 1 + n) % n]!;
    const [bx, bz] = ring[(i + 1) % n]!;
    // The outline's outside is on its right going round (x east, z south): the edge (dx, dz)'s outward normal is (dz, -dx).
    const [dx, dz] = [bx - ax, bz - az];
    const l = Math.hypot(dx, dz) || 1;
    return [dz / l, -dx / l];
  };
  for (let k = from; k <= to; k++) {
    const i = k % n;
    const [x, z] = ring[i]!;
    const [nx, nz] = normalAt(i);
    if (k > from) {
      const [px, pz] = ring[(k - 1) % n]!;
      along += Math.hypot(x - px, z - pz);
    }
    pos.push(x + nx * off, y0, z + nz * off, x + nx * off, y1, z + nz * off);
    nor.push(nx, 0, nz, nx, 0, nz);
    uv.push(along, y0, along, y1);
    if (k > from) {
      const v = (k - from) * 2;
      // Wound to face out (the outline runs with its outside on the right, seen from above).
      idx.push(v - 2, v - 1, v, v - 1, v + 1, v);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
}

/** A flat cap over an outline at height y, facing up. */
export function cap(ring: readonly Pt[], y: number): THREE.BufferGeometry {
  // ShapeGeometry lies in x/y facing +z; turned down onto x/z (shape y = -z) it faces +y.
  const g = new THREE.ShapeGeometry(new THREE.Shape(ring.map(([x, z]) => new THREE.Vector2(x, -z))));
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g;
}

function coloured(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const c = new THREE.Color(hex);
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

/**
 * The ring's run round both ends and the seaward straight (all but the landward straight), as strip's [from, to]: the
 * ring is the east arc (0..arc, from its seaward end) then the west arc (arc+1..2arc+1), so the landward straight is
 * the edge from point arc to arc+1 and the run goes from arc+1 round to arc.
 */
function seawardRange(arc: number, n: number): { from: number; to: number } {
  return { from: arc + 1, to: n + arc };
}

export class RescueHqView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly night = uniform(0);

  constructor() {
    this.group.name = 'miami-ocean-rescue-hq';
    const Q = OCEAN_RESCUE_HQ;
    const arc = 12;
    const ring = stadium(Q.length, Q.depth, 0, arc);
    const L = Q.lookout;
    const top = stadium(L.length, L.depth, L.offsetZ, 8);
    const sea = seawardRange(arc, ring.length);
    const topSea = seawardRange(8, top.length);
    const win = { y0: 1.5, y1: 2.65 };
    // The walls (stucco) and the trim (speed lines, sill and parapet cap) as one vertex-coloured mesh.
    const solid = [
      coloured(strip(ring, 0, win.y0), Q.wall),
      // Under and over the ribbon on the landward straight, the wall runs on (the ribbon wraps only the sea side).
      coloured(strip(ring, win.y0, win.y1, 0, arc, arc + 1), Q.wall),
      coloured(strip(ring, win.y1, Q.parapet), Q.wall),
      coloured(strip(ring, win.y0 - 0.12, win.y0, 0.05, sea.from, sea.to), Q.trim),
      ...[3.05, 3.3, 3.55].map((y) => coloured(strip(ring, y, y + 0.09, 0.02, sea.from, sea.to), Q.trim)),
      coloured(strip(ring, Q.parapet - 0.12, Q.parapet, 0.06), Q.trim),
      coloured(cap(ring, Q.parapet), 0xd9d3c6),
      coloured(strip(top, Q.parapet, Q.parapet + 0.35), Q.wall),
      coloured(strip(top, L.top - 0.3, L.top), Q.wall),
      coloured(strip(top, Q.parapet + 0.35, L.top - 0.3, 0, 8, 9), Q.wall),
      coloured(strip(top, L.top - 0.08, L.top, 0.05), Q.trim),
      coloured(cap(top, L.top), 0xd9d3c6),
    ];
    // A low concrete plinth round the foot, the landward door under a Streamline eyebrow canopy.
    const plinth = stadium(Q.length + 0.5, Q.depth + 0.5, 0, arc);
    solid.push(coloured(strip(plinth, -0.2, 0.3), 0xbdb7ab), coloured(cap(plinth, 0.3), 0xc9c3b7));
    const door = new THREE.PlaneGeometry(2.6, 2.45);
    door.translate(0, 0.3 + 1.225, Q.depth / 2 + 0.03);
    solid.push(coloured(door, Q.trim));
    const canopy = new THREE.BoxGeometry(4.2, 0.14, 1.3);
    canopy.translate(0, 3.0, Q.depth / 2 + 0.65);
    solid.push(coloured(canopy, Q.wall));
    const wall = mergeGeometries(solid.map((g) => (g.index ? g.toNonIndexed() : g)));
    for (const g of solid) g.dispose();
    // Portholes either side of the door on the landward wall, at the ribbon's height (uvs past the mullions' reach).
    const portholes = [-6.2, -4.4, -2.6, 2.6, 4.4, 6.2].map((x) => {
      const g = new THREE.CircleGeometry(0.42, 20);
      g.translate(x, (win.y0 + win.y1) / 2, Q.depth / 2 + 0.02);
      const uvs = g.getAttribute('uv');
      for (let i = 0; i < uvs.count; i++) uvs.setXY(i, 0.5, 0.5);
      return g.toNonIndexed();
    });
    const glass = mergeGeometries([strip(ring, win.y0, win.y1, 0.01, sea.from, sea.to).toNonIndexed(), strip(top, Q.parapet + 0.35, L.top - 0.3, 0.01, topSea.from, topSea.to).toNonIndexed(), ...portholes]);
    for (const g of portholes) g.dispose();
    const place = new THREE.Matrix4();
    const w = stationWorld(Q);
    place.compose(new THREE.Vector3(w.x, miamiGroundY(w.x, w.z), w.z), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Q.yaw), new THREE.Vector3(1, 1, 1));

    const stucco = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.88, metalness: 0, name: 'miami-hq-stucco' });
    // Stucco: a faint mottle over a few metres, so the white doesn't read as a flat card.
    stucco.colorNode = vec3(1, 1, 1).mul(mix(float(0.92), float(1.0), mx_noise_float(positionWorld.mul(0.7)).mul(0.5).add(0.5)));
    const glazing = new THREE.MeshStandardNodeMaterial({ roughness: 0.12, metalness: 0.55, name: 'miami-hq-glass' });
    // Steel-framed panes: a mullion every 1.5 m along the ribbon (its uv runs in metres) and a transom a third of the way
    // up, in the trim's colour and matt.
    const u = uv();
    const ribbon = win.y1 - win.y0;
    const frame = step(0.93, fract(u.x.div(1.5))).max(step(0.94, fract(u.y.sub(win.y0).div(ribbon).add(0.03)))).max(step(u.y.sub(win.y0).div(ribbon).sub(0.35).abs(), 0.025));
    const trim = new THREE.Color(Q.trim);
    glazing.colorNode = mix(vec3(0.106, 0.149, 0.172), vec3(trim.r, trim.g, trim.b), frame);
    glazing.roughnessNode = mix(float(0.12), float(0.7), frame);
    glazing.metalnessNode = mix(float(0.55), float(0.2), frame);
    // A faint warm light inside after dark, behind the glass only (the frames stay dark), and not in every bay: a station
    // staffed at night has a few rooms lit, so about a third of the 1.5 m bays stay dim.
    const lit = step(0.35, fract(sin(floor(u.x.div(1.5)).mul(12.9898)).mul(43758.5453)));
    glazing.emissiveNode = vec3(1.0, 0.82, 0.55).mul(this.night.mul(0.2)).mul(float(1).sub(frame)).mul(mix(float(0.15), float(1), lit));
    this.add(wall, stucco, place, 'miami-hq-walls', true);
    this.add(glass, glazing, place, 'miami-hq-glass', false);

    // OCEAN RESCUE across the seaward face, over the speed lines.
    const tex = lettering('OCEAN RESCUE', Q.trim);
    if (tex) {
      const sign = new THREE.PlaneGeometry(9.5, 1.05);
      // A plane faces +z; the seaward face is -z: turned round, stood just proud of the wall.
      sign.rotateY(Math.PI);
      sign.translate(0, 4.15, -Q.depth / 2 - 0.04);
      const letters = new THREE.MeshStandardNodeMaterial({ alphaTest: 0.4, roughness: 0.7, metalness: 0, name: 'miami-hq-letters' });
      letters.colorNode = texture(tex).rgb;
      letters.opacityNode = texture(tex).a;
      letters.emissiveNode = vec3(0.95, 0.92, 0.85).mul(this.night.mul(0.45));
      this.textures.push(tex);
      this.add(sign, letters, place, 'miami-hq-letters', false);
    }
  }

  private add(g: THREE.BufferGeometry, m: THREE.Material, place: THREE.Matrix4, name: string, shadow: boolean): void {
    g.applyMatrix4(place);
    g.computeBoundingSphere();
    this.geometries.push(g);
    this.materials.push(m);
    const mesh = new THREE.Mesh(g, m);
    mesh.name = name;
    mesh.castShadow = shadow;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  setNight(night: number): void {
    this.night.value = night;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.geometries.length = 0;
    this.materials.length = 0;
    this.textures.length = 0;
  }
}

/** Dark capitals on a clear ground, as a texture (null without a canvas: tests). */
function lettering(text: string, colour: number): THREE.CanvasTexture | null {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 112;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, c.width, c.height);
  g.fillStyle = `#${colour.toString(16).padStart(6, '0')}`;
  g.font = 'bold 92px "Futura", "Century Gothic", "Avenir", "DejaVu Sans", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // Wide-set, as Streamline lettering is.
  (g as CanvasRenderingContext2D & { letterSpacing?: string }).letterSpacing = '14px';
  g.fillText(text, c.width / 2, c.height / 2 + 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}
