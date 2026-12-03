import * as THREE from 'three/webgpu';
import type { Node as TslNode } from 'three/webgpu';
import {
  abs,
  attribute,
  cameraFar,
  cameraPosition,
  color,
  dot,
  exp,
  float,
  floor,
  fract,
  max,
  mix,
  normalGeometry,
  positionGeometry,
  select,
  sin,
  smoothstep,
  step,
  time,
  uniform,
  vec2,
  vec3,
} from 'three/tsl';
import { BAY_BOUNDS, WATER_LEVEL } from '@game/shared';
import { planSkyline, SkyStyle, type SkyPart, type SkyQuad } from './skyline-plan';

/**
 * The city across the water (planned in skyline-plan.ts): thousands of towers, condos and shops standing round the
 * bay's edge, drawn as one mesh with no textures. Every facade is painted in the shader from its own metres (floors,
 * mullions, balconies, punched windows), glass catches the sky, and at night windows, lit crowns, waterfront glow and
 * blinking aviation beacons come on, all as emissive colour, so no light joins the scene.
 *
 * It stands where it is in the world, so it has real parallax and comes closer as you sail or fly at it. Further than
 * the camera's far plane (720 m on Low) its vertices are drawn in along their own sight lines: the picture is the same,
 * only the depth is squeezed, so no tier clips it and nothing has to be pushed out to the far plane.
 */
/** Haze over the far shore: a pale sky blue by day, a deep blue at night. */
const HAZE_DAY = 0xc3d0dc;
const HAZE_NIGHT = 0x141c2a;
const HAZE_DAY_COLOR = new THREE.Color(HAZE_DAY);
const HAZE_NIGHT_COLOR = new THREE.Color(HAZE_NIGHT);

type Node = TslNode<'float'>;
type ColorNode = TslNode<'vec3'>;

export class Skyline {
  /** The city, and the far sea apron in front of it. */
  readonly mesh = new THREE.Group();
  private apron: THREE.Mesh;
  private apronMaterial: THREE.MeshBasicNodeMaterial;
  private night = uniform(0);
  private haze = uniform(new THREE.Color(HAZE_DAY));
  private material: THREE.MeshStandardNodeMaterial;
  /** Triangles drawn, for the perf report. */
  readonly triangles: number;

  constructor(options: { rows: number; fill?: boolean; seed?: number }) {
    const plan = planSkyline(options);
    const geometry = buildGeometry(plan.parts, plan.quads);
    this.triangles = geometry.index!.count / 3;
    this.material = new THREE.MeshStandardNodeMaterial({ roughness: 0.8, metalness: 0 });
    const m = this.material;

    // Depth squeeze past the far plane: each building is drawn in towards the camera as a whole, about its foot (the
    // anchor), so it keeps its shape and its place on screen; the ground, cut into small cells, by each vertex.
    const anchor = attribute<'vec3'>('anchor', 'vec3');
    const toAnchor = anchor.sub(cameraPosition).length().max(1);
    const squeezeFrom = cameraFar.mul(0.8);
    const squeezeSpan = cameraFar.mul(0.17);
    const squeezed = squeezeFrom.add(squeezeSpan.mul(float(1).sub(exp(toAnchor.sub(squeezeFrom).div(squeezeSpan).negate()))));
    const k = select(toAnchor.lessThan(squeezeFrom), float(1), squeezed.div(toAnchor));
    m.positionNode = cameraPosition.add(positionGeometry.sub(cameraPosition).mul(k));

    const facade = attribute<'vec2'>('facade', 'vec2');
    const look = attribute<'vec3'>('look', 'vec3');
    const style = look.x;
    const seed = look.y;
    const tint = look.z;
    const along = facade.x;
    const height = facade.y;
    const is = (k: number) => step(abs(style.sub(k)), float(0.5));
    const roof = step(float(0.5), normalGeometry.y);
    const wall = float(1).sub(roof).mul(step(abs(normalGeometry.y), float(0.5)));
    const hash = (a: Node, b: Node) => fract(sin(dot(vec2(a, b), vec2(12.9898, 78.233))).mul(43758.5453));
    const seedN = seed.mul(97.0);

    // Fine lines (mullions, spandrels, balconies) fade out with distance, where they would only shimmer.
    const detail = float(1).sub(smoothstep(float(500), float(1500), positionGeometry.sub(cameraPosition).length()));
    // Glass offices: curtain wall, mullions every 1.5 m, spandrel bands at 4 m floors, the sky in the glass.
    const gFloor = floor(height.div(4));
    const gMullion = step(fract(along.div(1.5)), float(0.07));
    const gSpandrel = step(fract(height.div(4)), float(0.16));
    const glassTint = palette(tint, [0x36556f, 0x3a5f5c, 0x5e4c39, 0x6d7780, 0x2a333b, 0x7b8a8f]);
    const view = positionGeometry.sub(cameraPosition).normalize();
    const fresnel = float(1).sub(abs(dot(view, normalGeometry))).pow(2);
    const sky = mix(this.haze, color(0xeef4fa), float(0.35).mul(float(1).sub(this.night)));
    const glassBase = mix(glassTint, sky, fresnel.mul(0.35).add(0.06));
    const glassCol = mix(mix(glassBase, glassTint.mul(0.7), gSpandrel.mul(detail)), color(0xb7bcc0), gMullion.mul(0.6).mul(detail));
    // Offices light up by the floor, then by the bay of windows.
    const gLit = step(float(0.55), hash(gFloor, seedN)).mul(step(float(0.45), hash(floor(along.div(6)), gFloor.add(seedN)))).mul(float(1).sub(gSpandrel));
    const gGlow = mix(color(0xc9d4ea), color(0xf0c98c), step(float(0.5), hash(seedN, gFloor.mul(0.37)))).mul(gLit);

    // Condos: white balcony slabs every 3.2 m, dark glass behind, a railing, unit walls every 7 m.
    const cFloor = floor(height.div(3.2));
    const cSlab = step(fract(height.div(3.2)), float(0.2));
    const cRail = step(fract(height.div(3.2)), float(0.42)).mul(float(1).sub(cSlab));
    const cDivider = step(fract(along.div(7)), float(0.05));
    const condoFrame = palette(tint, [0xeceae3, 0xe4ddd0, 0xdfe5e8, 0xf2efe8]);
    const condoGlass = mix(color(0x34444a), sky, fresnel.mul(0.25).add(0.05));
    const condoCol = mix(mix(condoFrame, mix(condoGlass, condoFrame, 0.55), detail), mix(mix(condoGlass, mix(condoGlass, condoFrame, 0.35), cRail), condoFrame, max(cSlab, cDivider)), detail);
    const cLit = step(float(0.68), hash(floor(along.div(7)), cFloor.add(seedN))).mul(float(1).sub(cSlab)).mul(float(1).sub(cDivider));
    const cGlow = mix(color(0xf2b36a), color(0xf5e2c0), step(float(0.7), hash(cFloor, seedN.add(3)))).mul(cLit);

    // Stucco mid-rises and low-rise shops: punched windows in a pastel wall, a shopfront at street level.
    const sFloor = floor(height.div(3.3));
    const sWin = step(float(0.3), fract(along.div(3.4))).mul(step(fract(along.div(3.4)), float(0.72))).mul(step(float(0.32), fract(height.div(3.3)))).mul(step(fract(height.div(3.3)), float(0.82)));
    const shop = float(1).sub(step(float(3.6), height));
    const stuccoWall = palette(tint, [0xeadfc6, 0xe6b99a, 0xb8d8c4, 0xb5cbe0, 0xe8b8c0, 0xf0ede6]);
    const lowWall = palette(tint, [0xc9bfae, 0xa9a59c, 0xd8d2c4, 0x8e8a82, 0xd9c7a8]);
    const windowCol = mix(color(0x2e3a42), sky, fresnel.mul(0.35));
    const sWall = mix(lowWall, stuccoWall, is(SkyStyle.Stucco));
    const sOpen = max(sWin, shop.mul(step(float(0.8), height)));
    const stuccoCol = mix(sWall, windowCol, sOpen);
    const sLit = sWin.mul(step(float(0.7), hash(floor(along.div(3.4)), sFloor.add(seedN)))).add(shop.mul(0.8));
    const sGlow = color(0xffcf8a).mul(sLit);

    // Lit crowns: white panels by day, a coloured LED band at night.
    const crownGlow = palette(tint, [0x3c9bff, 0xff3cc8, 0x3cffd2, 0xffffff, 0xa060ff]).mul(wall);
    // Aviation beacons blink red, each on its own beat.
    const blink = step(float(0.55), fract(time.mul(0.6).add(seed.mul(7))));

    // From the air the ground between the modelled buildings is a painted roofscape: streets on a 68 m block grid,
    // lots of grey, white and terracotta roofs, and trees, so a low flight sees a city, not an empty plain.
    const gx = positionGeometry.x;
    const gz = positionGeometry.z;
    const street = max(step(fract(gx.div(68)), float(16 / 68)), step(fract(gz.div(68)), float(16 / 68)));
    const lotHash = hash(floor(gx.div(17)), floor(gz.div(19)));
    const roofscape = mix(palette(lotHash, [0x77797a, 0xb9bab4, 0x8c5a46, 0x55585a, 0x9b968b, 0xa9aba6]), color(0x4a6338), step(float(0.82), lotHash));
    const ground = mix(roofscape, color(0x3b3d40), street);
    const streetGlow = street.mul(0.025);
    const roofCol = palette(tint, [0x8a8d90, 0xc9cac6, 0x6f7275, 0xa59d92]);
    let base: ColorNode = ground;
    base = mix(base, color(0xbdb6a8), is(SkyStyle.Promenade));
    base = mix(base, color(0xd9c9a3), is(SkyStyle.Sand));
    base = mix(base, color(0x9a968c), is(SkyStyle.Seawall));
    base = mix(base, glassCol, is(SkyStyle.Glass).mul(wall));
    base = mix(base, condoCol, is(SkyStyle.Condo).mul(wall));
    base = mix(base, stuccoCol, max(is(SkyStyle.Stucco), is(SkyStyle.LowRise)).mul(wall));
    base = mix(base, color(0x9a9c9e), is(SkyStyle.Plant));
    base = mix(base, color(0xe8ecef), is(SkyStyle.Crown));
    base = mix(base, color(0x8a2020), is(SkyStyle.Beacon));
    const building = float(1).sub(is(SkyStyle.Ground)).sub(is(SkyStyle.Promenade)).sub(is(SkyStyle.Sand)).sub(is(SkyStyle.Seawall));
    base = mix(base, roofCol, roof.mul(building).mul(float(1).sub(is(SkyStyle.Beacon))));
    // Streets are in shade: the lowest floors darker than the tops.
    base = base.mul(mix(float(0.72), float(1), smoothstep(float(0), float(30), height).mul(building).add(float(1).sub(building))));

    // Aerial perspective, from the true distance: clear up close, melting into the horizon kilometres off.
    const trueDist = positionGeometry.sub(cameraPosition).length();
    const far = smoothstep(float(250), float(3000), trueDist);
    const low = float(1).sub(smoothstep(float(0), float(40), positionGeometry.y)).mul(0.08);
    const amount = float(0.04).add(far.mul(0.62)).add(low).min(0.9);
    m.colorNode = mix(base, this.haze, amount);

    const n = this.night;
    const glow = vec3(0, 0, 0)
      .add(gGlow.mul(is(SkyStyle.Glass)).mul(wall).mul(0.95))
      .add(cGlow.mul(is(SkyStyle.Condo)).mul(wall).mul(0.9))
      .add(sGlow.mul(max(is(SkyStyle.Stucco), is(SkyStyle.LowRise))).mul(wall).mul(0.85))
      .add(crownGlow.mul(is(SkyStyle.Crown)).mul(2.4))
      .add(color(0xffb070).mul(is(SkyStyle.Promenade)).mul(0.35))
      .add(color(0xffa860).mul(is(SkyStyle.Ground)).mul(streetGlow));
    const beacon = color(0xff2a1a).mul(is(SkyStyle.Beacon)).mul(blink).mul(6);
    // Lights dim a little into the haze, but carry much further than the walls do.
    m.emissiveNode = glow.add(beacon).mul(n).mul(float(1).sub(amount.mul(0.55))).add(this.haze.mul(amount).mul(0.35));
    m.roughnessNode = mix(float(0.85), float(0.25), max(is(SkyStyle.Glass), is(SkyStyle.Condo)).mul(wall));

    const city = new THREE.Mesh(geometry, m);
    city.name = 'skyline-city';
    // The bay's water stops at the far plane (720 m on Low), short of the far shore: past it this apron carries the
    // sea on to the city's seawall, squeezed in the same way, so a low tier never shows sky between the two.
    this.apronMaterial = new THREE.MeshBasicNodeMaterial();
    const seaDist = positionGeometry.sub(cameraPosition).length();
    const seaK = select(seaDist.lessThan(squeezeFrom), float(1), squeezeFrom.add(squeezeSpan.mul(float(1).sub(exp(seaDist.max(1).sub(squeezeFrom).div(squeezeSpan).negate())))).div(seaDist.max(1)));
    this.apronMaterial.positionNode = cameraPosition.add(positionGeometry.sub(cameraPosition).mul(seaK));
    const seaHaze = smoothstep(float(800), float(3000), seaDist).mul(0.35).add(0.04);
    this.apronMaterial.colorNode = mix(mix(color(0x0f2233), color(0x30608a), float(1).sub(this.night)), this.haze, seaHaze);
    // Nearer than the far plane the real water is there: leave it to that.
    this.apronMaterial.opacityNode = step(cameraFar.mul(0.97), seaDist);
    this.apronMaterial.alphaTest = 0.5;
    this.apron = new THREE.Mesh(apronGeometry(), this.apronMaterial);
    this.apron.name = 'skyline-sea';
    for (const o of [city, this.apron]) {
      o.frustumCulled = false;
      o.castShadow = false;
      o.receiveShadow = false;
      o.matrixAutoUpdate = false;
      this.mesh.add(o);
    }
    this.mesh.name = 'skyline';
  }

  setNight(night: number): void {
    this.night.value = night;
    this.haze.value.copy(HAZE_DAY_COLOR).lerp(HAZE_NIGHT_COLOR, night);
  }

  dispose(): void {
    for (const o of this.mesh.children) (o as THREE.Mesh).geometry.dispose();
    this.material.dispose();
    this.apronMaterial.dispose();
  }
}

/** The bay's surface out to its walls, in 200 m cells (each vertex is squeezed on its own). */
function apronGeometry(): THREE.BufferGeometry {
  const { west, east, north, south } = BAY_BOUNDS;
  const nx = Math.ceil((east - west) / 200);
  const nz = Math.ceil((south - north) / 200);
  const g = new THREE.PlaneGeometry(east - west, south - north, nx, nz).rotateX(-Math.PI / 2).translate((west + east) / 2, WATER_LEVEL, (north + south) / 2);
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return g;
}

/** Picks a colour by t (0..1) from a palette, in equal steps. */
function palette(t: Node, colors: number[]): ColorNode {
  let out: ColorNode = vec3(...new THREE.Color(colors[0]!).toArray());
  for (let i = 1; i < colors.length; i++) out = mix(out, color(colors[i]!), step(float(i / colors.length), t));
  return out;
}

/** One mesh for the whole city: position, normal, facade metres (along the face, up from the building's ground), look (style, seed, tint) and squeeze anchor. */
export function buildGeometry(parts: readonly SkyPart[], quads: readonly SkyQuad[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const fac: number[] = [];
  const lk: number[] = [];
  const anc: number[] = [];
  /** The point a vertex is squeezed about: its building's foot, or itself for ground. */
  let anchorAt: [number, number, number] | null = null;
  const idx: number[] = [];
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, a: number, h: number, style: number, seed: number, tint: number) => {
    pos.push(x, y, z);
    nor.push(nx, ny, nz);
    fac.push(a, h);
    lk.push(style, seed, tint);
    if (anchorAt) anc.push(anchorAt[0], anchorAt[1], anchorAt[2]);
    else anc.push(x, y, z);
    return pos.length / 3 - 1;
  };
  // A quad with corners in order round its face (counter-clockwise seen from outside).
  const face = (c: [number, number, number][], n: [number, number, number], a: [number, number][], style: number, seed: number, tint: number) => {
    const i = c.map((p, k) => vert(p[0], p[1], p[2], n[0], n[1], n[2], a[k]![0], a[k]![1], style, seed, tint));
    idx.push(i[0]!, i[1]!, i[2]!, i[0]!, i[2]!, i[3]!);
  };
  for (const q of quads) {
    const [a, b, , d] = q.corners;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const e2 = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n: [number, number, number] = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    const len = Math.hypot(...n) || 1;
    n = [n[0] / len, n[1] / len, n[2] / len];
    let corners = q.corners;
    // Ground faces up; a seawall faces the bay (towards the origin).
    const wallFacesOut = q.style === SkyStyle.Seawall && n[0] * -a[0] + n[2] * -a[2] < 0;
    if ((q.style !== SkyStyle.Seawall && n[1] < 0) || wallFacesOut) {
      corners = [a, d, q.corners[2], b];
      n = [-n[0], -n[1], -n[2]];
    }
    const along = q.style === SkyStyle.Seawall || q.style === SkyStyle.Promenade ? corners.map((p) => [Math.abs(n[0]) > 0.5 ? p[2] : p[0], p[1]] as [number, number]) : corners.map((p) => [p[0], p[2]] as [number, number]);
    face(corners, n, along, q.style, 0, 0);
  }
  for (const p of parts) {
    anchorAt = [p.x, p.base, p.z];
    const y1 = p.y0 + p.h;
    const hy0 = p.y0 - p.base;
    const hy1 = y1 - p.base;
    const keep = (nx: number, nz: number) => !p.away || nx * p.away.x + nz * p.away.z < 0.5;
    if (p.shape === 'cylinder') {
      const r = p.sx / 2;
      const sides = 12;
      const ring0: number[] = [];
      const ring1: number[] = [];
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * Math.PI * 2;
        const nx = Math.cos(t);
        const nz = Math.sin(t);
        const arc = t * r;
        ring0.push(vert(p.x + nx * r, p.y0, p.z + nz * r, nx, 0, nz, arc, hy0, p.style, p.seed, p.tint));
        ring1.push(vert(p.x + nx * r, y1, p.z + nz * r, nx, 0, nz, arc, hy1, p.style, p.seed, p.tint));
      }
      for (let k = 0; k < sides; k++) idx.push(ring0[k]!, ring1[k]!, ring1[k + 1]!, ring0[k]!, ring1[k + 1]!, ring0[k + 1]!);
      const c = vert(p.x, y1, p.z, 0, 1, 0, 0, hy1, p.style, p.seed, p.tint);
      const rim: number[] = [];
      for (let k = 0; k <= sides; k++) {
        const t = (k / sides) * Math.PI * 2;
        rim.push(vert(p.x + Math.cos(t) * r, y1, p.z + Math.sin(t) * r, 0, 1, 0, 0, hy1, p.style, p.seed, p.tint));
      }
      for (let k = 0; k < sides; k++) idx.push(c, rim[k + 1]!, rim[k]!);
      continue;
    }
    const x0 = p.x - p.sx / 2;
    const x1 = p.x + p.sx / 2;
    const z0 = p.z - p.sz / 2;
    const z1 = p.z + p.sz / 2;
    const s = p.style;
    // Facade metres run along each face from its left corner; a per-building offset keeps neighbours' window hashes apart.
    // +x face
    if (keep(1, 0)) face([[x1, p.y0, z1], [x1, p.y0, z0], [x1, y1, z0], [x1, y1, z1]], [1, 0, 0], [[0, hy0], [p.sz, hy0], [p.sz, hy1], [0, hy1]], s, p.seed, p.tint);
    if (keep(-1, 0)) face([[x0, p.y0, z0], [x0, p.y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[0, hy0], [p.sz, hy0], [p.sz, hy1], [0, hy1]], s, p.seed, p.tint);
    if (keep(0, 1)) face([[x0, p.y0, z1], [x1, p.y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[0, hy0], [p.sx, hy0], [p.sx, hy1], [0, hy1]], s, p.seed, p.tint);
    if (keep(0, -1)) face([[x1, p.y0, z0], [x0, p.y0, z0], [x0, y1, z0], [x1, y1, z0]], [0, 0, -1], [[0, hy0], [p.sx, hy0], [p.sx, hy1], [0, hy1]], s, p.seed, p.tint);
    face([[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]], [0, 1, 0], [[0, hy1], [0, hy1], [0, hy1], [0, hy1]], s, p.seed, p.tint);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('facade', new THREE.Float32BufferAttribute(fac, 2));
  g.setAttribute('look', new THREE.Float32BufferAttribute(lk, 3));
  g.setAttribute('anchor', new THREE.Float32BufferAttribute(anc, 3));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}
