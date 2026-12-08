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
  fwidth,
  max,
  mix,
  mx_noise_float,
  normalGeometry,
  positionGeometry,
  select,
  sin,
  smoothstep,
  step,
  time,
  toneMappingExposure,
  uniform,
  vec2,
  vec3,
  vertexIndex,
} from 'three/tsl';
import { planSkyline, SkyStyle, WATERFRONT_FROM, WATERFRONT_RISE, type SkyMeshData, type SkyPart } from './skyline-plan';

/**
 * The land across the water (planned in skyline-plan.ts from shared's FAR_REGIONS): islands, keys and mainland with
 * natural coasts, beaches and seawalls, and the towers, condos and shops on them, drawn as one mesh with no textures. Every facade is painted in the shader from its own metres (floors,
 * mullions, balconies, punched windows), glass catches the sky, and at night windows, lit crowns, waterfront glow and
 * blinking aviation beacons come on, all as emissive colour, so no light joins the scene.
 *
 * It stands where it is in the world, so it has real parallax and comes closer as you sail or fly at it. Further than
 * the camera's far plane (720 m on Low) its vertices are drawn in along their own sight lines: the picture is the same,
 * only the depth is squeezed, so no tier clips it and nothing has to be pushed out to the far plane.
 */
/** Haze over the far shore: a pale sky blue by day, a deep blue at night. */
// A clear-air blue, not milky grey-white: Florida's distance is blue, and the old pale value read as fog (#917).
const HAZE_DAY = 0xaec4d8;
const HAZE_NIGHT = 0x141c2a;
export const HAZE_DAY_COLOR = new THREE.Color(HAZE_DAY);
/** Aerial perspective shared by every far layer (skyline, keys, glades, highway, ship proxy): haze from AERIAL_NEAR to AERIAL_FAR m, at most AERIAL_MAX. */
export const AERIAL_NEAR = 400;
export const AERIAL_FAR = 3200;
export const AERIAL_MAX = 0.52;
export const HAZE_NIGHT_COLOR = new THREE.Color(HAZE_NIGHT);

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
  /** Triangles drawn, for the perf report (Low's waterfront, drawn only from far off, not counted). */
  readonly triangles: number;
  /** Index counts without and with Low's waterfront (planWaterfront), the last part of the index. */
  private nearCount: number;
  private farCount: number;
  private city: THREE.Mesh;
  /** How far Low's waterfront has risen (0..1), and its first vertex. */
  private rise = uniform(0);
  private frontFrom: TslNode<'float'>;

  constructor(options: { rows: number; fill?: boolean; seed?: number }) {
    const plan = planSkyline(options);
    const geometry = buildGeometry([...plan.parts, ...plan.waterfront], plan.land);
    this.farCount = geometry.index!.count;
    const tail = buildGeometry(plan.waterfront, { positions: [], styles: [], tints: [] });
    this.nearCount = this.farCount - tail.index!.count;
    this.frontFrom = float(geometry.attributes.position!.count - tail.attributes.position!.count);
    tail.dispose();
    geometry.setDrawRange(0, this.nearCount);
    this.triangles = this.nearCount / 3;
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
    // Low's waterfront (the last vertices) rises out of its ground as the camera leaves town (update), so it never pops in.
    const front = step(this.frontFrom, float(vertexIndex));
    const lift = mix(float(1), this.rise, front);
    const placed = vec3(positionGeometry.x, anchor.y.add(positionGeometry.y.sub(anchor.y).mul(lift)), positionGeometry.z);
    m.positionNode = cameraPosition.add(placed.sub(cameraPosition).mul(k));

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
    // No two panes of real glass mirror the sky alike (each sits a hair off flat), and the higher floors see more sky:
    // jitter each 1.5 m pane and each floor, brighten upwards, and give the tower a darker double-height lobby, so a
    // facade seen from an aircraft isn't one ruled grid.
    const pane = hash(floor(along.div(1.5)), gFloor.add(seedN)).sub(0.5).mul(0.16).mul(detail);
    const floorShade = hash(gFloor, seedN.add(11)).sub(0.5).mul(0.08);
    const lobby = float(1).sub(step(float(7), height));
    const glassSky = mix(glassBase, sky, smoothstep(float(20), float(160), height).mul(0.14));
    const glassVaried = glassSky.mul(float(1).add(pane).add(floorShade)).mul(mix(float(1), float(0.55), lobby));
    const glassCol = mix(mix(glassVaried, glassTint.mul(0.7), gSpandrel.mul(detail)), color(0xb7bcc0), gMullion.mul(0.6).mul(detail).mul(float(1).sub(lobby.mul(0.5))));
    // Offices light up by the floor, then by the bay of windows.
    const gLit = step(float(0.55), hash(gFloor, seedN)).mul(step(float(0.45), hash(floor(along.div(6)), gFloor.add(seedN)))).mul(float(1).sub(gSpandrel));
    const gGlow = mix(color(0xc9d4ea), color(0xf0c98c), step(float(0.5), hash(seedN, gFloor.mul(0.37)))).mul(gLit);
    // Where a floor is only a pixel or two tall, the per-window pattern can't be drawn: each pixel lands on a random
    // window, lit or not, and the skyline crawls like TV static (and its reflection a blocky mosaic, #915). There the
    // windows give way to a dim average glow in their mean colour.
    // Floor height on screen only: a facade seen edge-on is squeezed sideways, which this leaves alone.
    const perPixel = fwidth(height);
    const blur = smoothstep(float(1.6), float(4.0), perPixel);

    // Condos: white balcony slabs every 3.2 m, dark glass behind, a railing, unit walls every 7 m.
    const cFloor = floor(height.div(3.2));
    const cSlab = step(fract(height.div(3.2)), float(0.2));
    const cRail = step(fract(height.div(3.2)), float(0.42)).mul(float(1).sub(cSlab));
    const cDivider = step(fract(along.div(7)), float(0.05));
    const condoFrame = palette(tint, [0xeceae3, 0xe4ddd0, 0xdfe5e8, 0xf2efe8]);
    // Each unit's glass differs (blinds, curtains, open doors): a per-unit shade.
    const unitShade = float(1).add(hash(floor(along.div(7)), cFloor.add(seedN.add(5))).sub(0.5).mul(0.35).mul(detail));
    const condoGlass = mix(color(0x34444a), sky, fresnel.mul(0.25).add(0.05)).mul(unitShade);
    const condoCol = mix(mix(condoFrame, mix(condoGlass, condoFrame, 0.55), detail), mix(mix(condoGlass, mix(condoGlass, condoFrame, 0.35), cRail), condoFrame, max(cSlab, cDivider)), detail);
    const cLit = step(float(0.68), hash(floor(along.div(7)), cFloor.add(seedN))).mul(float(1).sub(cSlab)).mul(float(1).sub(cDivider));
    const cGlow = mix(color(0xf2b36a), color(0xf5e2c0), step(float(0.7), hash(cFloor, seedN.add(3)))).mul(cLit);
    // The averages: a little under the lit share x mean colour, since far windows also lose light into the haze.
    const gAvg = mix(color(0xc9d4ea), color(0xf0c98c), 0.5).mul(0.1);
    const cAvg = mix(color(0xf2b36a), color(0xf5e2c0), 0.3).mul(0.11);

    // Stucco mid-rises and low-rise shops: punched windows in a pastel wall, a shopfront at street level.
    const sFloor = floor(height.div(3.3));
    const sWin = step(float(0.3), fract(along.div(3.4))).mul(step(fract(along.div(3.4)), float(0.72))).mul(step(float(0.32), fract(height.div(3.3)))).mul(step(fract(height.div(3.3)), float(0.82)));
    const shop = float(1).sub(step(float(3.6), height));
    const stuccoWall = palette(tint, [0xeadfc6, 0xe6b99a, 0xb8d8c4, 0xb5cbe0, 0xe8b8c0, 0xf0ede6]);
    const lowWall = palette(tint, [0xc9bfae, 0xa9a59c, 0xd8d2c4, 0x8e8a82, 0xd9c7a8]);
    const winShade = float(1).add(hash(floor(along.div(3.4)), sFloor.add(seedN.add(7))).sub(0.5).mul(0.4).mul(detail));
    const windowCol = mix(color(0x2e3a42), sky, fresnel.mul(0.35)).mul(winShade);
    const sWall = mix(lowWall, stuccoWall, is(SkyStyle.Stucco));
    const sOpen = max(sWin, shop.mul(step(float(0.8), height)));
    const stuccoCol = mix(sWall, windowCol, sOpen);
    const sLit = sWin.mul(step(float(0.7), hash(floor(along.div(3.4)), sFloor.add(seedN)))).add(shop.mul(0.8));
    const sGlow = color(0xffcf8a).mul(sLit);
    const sAvg = color(0xffcf8a).mul(float(0.03).add(shop.mul(0.4)));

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
    // Lots aren't flat paint: each roof is weathered (noise), the terracotta is muted, small yards and street trees
    // break the grid, and every street has pale sidewalks along its kerbs, so the block grid reads as a town from the air.
    const lotPaint = palette(lotHash, [0x77797a, 0xb2b3ad, 0x84604f, 0x55585a, 0x96928a, 0xa3a5a0]);
    const grime = mx_noise_float(vec2(gx, gz).div(3.1)).mul(0.09).add(mx_noise_float(vec2(gx, gz).div(23)).mul(0.07));
    // Green only where a town has it: park lots (canopy in clumps over lawn) and street trees along the sidewalks.
    const canopy = mx_noise_float(vec2(gx, gz).div(4.5));
    const park = step(float(0.82), lotHash);
    const parkCol = mix(color(0x55703f), color(0x2c4426), smoothstep(float(-0.1), float(0.3), canopy));
    const roofscape = mix(lotPaint.mul(float(1).add(grime)), parkCol, park);
    const sx = fract(gx.div(68));
    const sz = fract(gz.div(68));
    const edge = (f: Node) => step(float(13.5 / 68), f).mul(step(f, float(16 / 68))).add(step(f, float(2.5 / 68)));
    const inX = step(sx, float(16 / 68));
    const inZ = step(sz, float(16 / 68));
    // A sidewalk along each street, but not across the junctions.
    const kerb = max(edge(sx).mul(float(1).sub(inZ)), edge(sz).mul(float(1).sub(inX)));
    const streetTree = kerb.min(1).mul(smoothstep(float(0.2), float(0.4), canopy));
    const road = mix(mix(color(0x3b3d40), color(0x8d8c87), kerb.min(1)).mul(float(1).add(grime.mul(0.6))), color(0x2c4426), streetTree.mul(0.9));
    const town = mix(roofscape, road, street);
    // Wild ground (tint 0): scrub, palms and hammock in soft natural patches (noise, not the square cells that read as
    // a patchwork quilt from an aircraft), dry grass in the open, and tree clumps as dark specks close enough to see.
    const p2 = vec2(gx, gz);
    const broad = mx_noise_float(p2.div(140));
    const patch = mx_noise_float(p2.div(37).add(broad.mul(0.7)));
    const clump = mx_noise_float(p2.div(7));
    const near = float(1).sub(smoothstep(float(600), float(1800), positionGeometry.sub(cameraPosition).length()));
    const scrub = mix(color(0x3a5530), color(0x4f6d3b), smoothstep(float(-0.35), float(0.35), broad.mul(0.55).add(patch.mul(0.45))));
    const dry = mix(scrub, color(0x7f8a5c), smoothstep(float(0.3), float(0.6), broad.mul(0.4).add(patch.mul(0.6))).mul(0.8));
    const wild = mix(dry, color(0x2a4024), smoothstep(float(0.25), float(0.55), clump).mul(0.75).mul(near));
    const ground = mix(wild, town, smoothstep(float(0.15), float(0.45), tint));
    const streetGlow = street.mul(0.025).mul(smoothstep(float(0.15), float(0.45), tint));
    // Roofs: gravel and membrane patches, with mechanical plant (dark boxes) and stains, not one flat grey lid.
    const roofGravel = mx_noise_float(vec2(gx, gz).div(1.7)).mul(0.07).add(mx_noise_float(vec2(gx, gz).div(9)).mul(0.1));
    // A few separate units per roof: one box in some 11 m cells, set in from the cell's edges so they stand apart.
    const px = fract(gx.div(11));
    const pz = fract(gz.div(13));
    const plantBox = step(float(0.3), px).mul(step(px, float(0.68))).mul(step(float(0.25), pz)).mul(step(pz, float(0.6)));
    const plant = step(float(0.62), hash(floor(gx.div(11)), floor(gz.div(13)).add(seedN))).mul(plantBox).mul(detail);
    const roofCol = mix(palette(tint, [0x8a8d90, 0xc9cac6, 0x6f7275, 0xa59d92]).mul(float(1).add(roofGravel)), color(0x4d5154), plant.mul(0.8));
    let base: ColorNode = ground;
    base = mix(base, color(0xbdb6a8), is(SkyStyle.Promenade));
    base = mix(base, color(0xd9c9a3), is(SkyStyle.Sand));
    base = mix(base, color(0x9a968c), is(SkyStyle.Seawall));
    // Pale sand and stone catch too much of the night's ambient light and read as a lit strip: dim them after dark.
    base = base.mul(float(1).sub(this.night.mul(0.7).mul(is(SkyStyle.Sand).add(is(SkyStyle.Seawall)))));
    base = mix(base, color(0x2f4a2a), is(SkyStyle.Mangrove));
    base = mix(base, color(0xf4f1e6), is(SkyStyle.Lamp));
    base = mix(base, glassCol, is(SkyStyle.Glass).mul(wall));
    base = mix(base, condoCol, is(SkyStyle.Condo).mul(wall));
    base = mix(base, stuccoCol, max(is(SkyStyle.Stucco), is(SkyStyle.LowRise)).mul(wall));
    base = mix(base, color(0x9a9c9e), is(SkyStyle.Plant));
    base = mix(base, color(0xe8ecef), is(SkyStyle.Crown));
    base = mix(base, color(0x8a2020), is(SkyStyle.Beacon));
    const building = float(1).sub(is(SkyStyle.Ground)).sub(is(SkyStyle.Promenade)).sub(is(SkyStyle.Sand)).sub(is(SkyStyle.Seawall)).sub(is(SkyStyle.Mangrove));
    base = mix(base, roofCol, roof.mul(building).mul(float(1).sub(is(SkyStyle.Beacon))));
    // Streets are in shade: the lowest floors darker than the tops.
    base = base.mul(mix(float(0.72), float(1), smoothstep(float(0), float(30), height).mul(building).add(float(1).sub(building))));

    // Aerial perspective, from the true distance: clear up close, melting into the horizon kilometres off.
    const trueDist = positionGeometry.sub(cameraPosition).length();
    const far = smoothstep(float(AERIAL_NEAR), float(AERIAL_FAR), trueDist);
    const low = float(1).sub(smoothstep(float(0), float(40), positionGeometry.y)).mul(0.08);
    // From the air the far land is seen down through the humid air over the bay, a long slant through its haze: from
    // an aircraft's height the backdrop softens from a few hundred metres off, so its grid of boxes isn't laid out sharp
    // below (#931). From the bay and the shore (the camera under ~60 m) nothing changes (#917's clear midday distance).
    const aloft = smoothstep(float(60), float(380), cameraPosition.y);
    const slant = smoothstep(float(150), float(1400), trueDist).mul(aloft).mul(0.42);
    const amount = float(0.04).add(far.mul(AERIAL_MAX)).add(low).add(slant).min(0.9);
    m.colorNode = mix(base, this.haze, amount);

    const n = this.night;
    const glow = vec3(0, 0, 0)
      .add(mix(gGlow, gAvg, blur).mul(is(SkyStyle.Glass)).mul(wall).mul(0.95))
      .add(mix(cGlow, cAvg, blur).mul(is(SkyStyle.Condo)).mul(wall).mul(0.9))
      .add(mix(sGlow, sAvg, blur).mul(max(is(SkyStyle.Stucco), is(SkyStyle.LowRise))).mul(wall).mul(0.85))
      .add(crownGlow.mul(is(SkyStyle.Crown)).mul(2.4))
      .add(color(0xffb070).mul(is(SkyStyle.Promenade)).mul(0.35))
      .add(color(0xffa860).mul(is(SkyStyle.Ground)).mul(streetGlow));
    const beacon = color(0xff2a1a).mul(is(SkyStyle.Beacon)).mul(blink).mul(6).add(color(0xfff1c8).mul(is(SkyStyle.Lamp)).mul(step(float(0.7), fract(time.mul(0.2)))).mul(8));
    // Lights dim a little into the haze, but carry much further than the walls do.
    m.emissiveNode = glow.add(beacon).mul(n).mul(float(1).sub(amount.mul(0.55))).add(this.haze.mul(amount).mul(0.35));
    m.roughnessNode = mix(float(0.85), float(0.25), max(is(SkyStyle.Glass), is(SkyStyle.Condo)).mul(wall));

    const city = new THREE.Mesh(geometry, m);
    city.name = 'skyline-city';
    this.city = city;
    // The bay's water stops at the far plane (720 m on Low): past it this apron carries the sea on between the islands
    // and out to the horizon, squeezed the same way, on the same grid cells as the land so the two bend alike.
    this.apronMaterial = new THREE.MeshBasicNodeMaterial();
    const seaDist = positionGeometry.sub(cameraPosition).length();
    const seaK = select(seaDist.lessThan(squeezeFrom), float(1), squeezeFrom.add(squeezeSpan.mul(float(1).sub(exp(seaDist.max(1).sub(squeezeFrom).div(squeezeSpan).negate())))).div(seaDist.max(1)));
    this.apronMaterial.positionNode = cameraPosition.add(positionGeometry.sub(cameraPosition).mul(seaK));
    // It has to carry on exactly where the real water stops, in the colours the water ends up on screen (measured from
    // the game): deep blue seen from above, sky-pale at a glance, the way water mirrors the sky towards the horizon. A
    // flat sea colour read as a grey wall along the horizon from the shore. Every tier tone maps the whole frame (Low per
    // material, Medium and High in the post pass, which can't skip one mesh), so these are the screen colours run back
    // through AgX (0x26608a, 0xc6dbea, 0xf2f6f7 by day; 0x01040a, 0x131724, 0x343243 by night) and divided by the
    // exposure, which then puts them back on screen as measured. Drawn untone-mapped they went grey through Medium's post.
    const seaView = positionGeometry.sub(cameraPosition).normalize();
    // A Schlick-like Fresnel (water's F0 0.02, a power of 6 rather than 5 for the surface's roughness), measured against
    // the real water where it ends from 400-450 m up: the old (1 - y)^10 matched from the shore but left the apron a
    // darker blue than the water in front of it from the air, a straight seam across the sea from a helicopter or jet.
    const seaGlance = float(0.02).add(float(1).sub(abs(seaView.y)).pow(6).mul(0.98));
    const day = float(1).sub(this.night);
    const seaDeep = mix(vec3(0.00229, 0.00394, 0.00686), vec3(0.01433, 0.07884, 0.20434), day);
    const seaSky = mix(vec3(0.0106, 0.01162, 0.01953), vec3(0.7119, 1.5547, 2.78524), day);
    const seaHorizon = mix(vec3(0.03182, 0.02785, 0.04616), vec3(4.62294, 6.70279, 7.36086), day);
    const seaHaze = smoothstep(float(2500), float(6000), seaDist).mul(0.5);
    this.apronMaterial.colorNode = mix(mix(seaDeep, seaSky, seaGlance), seaHorizon, seaHaze).div(toneMappingExposure as unknown as TslNode<"float">);
    // Nearer than the far plane the real water is there: leave it to that.
    this.apronMaterial.opacityNode = step(cameraFar.mul(0.97), seaDist);
    this.apronMaterial.alphaTest = 0.5;
    // The sea is the backdrop to everything past the far plane, never in front of any of it: drawn first (after the
    // sky) and without depth, it can't hide what's squeezed out there with it. Its cells are big (900 m on Low), and
    // squeezed corner by corner their middles bow towards the camera by tens of metres when seen from up high, which
    // hid the highway's far proxy and the airport loop behind open sea.
    this.apronMaterial.depthWrite = false;
    this.apron = new THREE.Mesh(seaGeometry(plan.sea), this.apronMaterial);
    this.apron.renderOrder = -1;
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

  /**
   * Low's waterfront comes in once the camera is out of town, over WATERFRONT_FROM m from the world's origin (the
   * mainland spawn), rising out of its ground over the next WATERFRONT_RISE m so it doesn't pop in (or out, coming back).
   * In town Low's triangle budget is spent on the streets round the camera (perf/slice.spec.ts holds it at the city's
   * busiest views), and the far shores are 700 m off at the nearest, where their flat land still shows under the towers.
   * Out on the bay the town's cells have unloaded and the shores are kilometres away: there the waterfront is what the
   * towers stand on. Only the draw range and a uniform change: the same draw, no shader rebuilt.
   */
  update(x: number, z: number): void {
    if (this.farCount === this.nearCount) return;
    const t = Math.min(1, Math.max(0, (Math.hypot(x, z) - WATERFRONT_FROM) / WATERFRONT_RISE));
    this.rise.value = t * t * (3 - 2 * t);
    this.city.geometry.setDrawRange(0, t > 0 ? this.farCount : this.nearCount);
  }

  /** How far Low's waterfront has risen (0..1, tests). */
  get waterfrontRise(): number {
    return this.waterfrontDrawn ? this.rise.value : 0;
  }

  /** Whether Low's waterfront is drawn now (tests). */
  get waterfrontDrawn(): boolean {
    return this.city.geometry.drawRange.count === this.farCount && this.farCount !== this.nearCount;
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

/** The sea round the islands, from the plan's cells (each vertex is squeezed on its own). */
function seaGeometry(sea: SkyMeshData): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(sea.positions, 3));
  return g;
}

/** Picks a colour by t (0..1) from a palette, in equal steps. */
function palette(t: Node, colors: number[]): ColorNode {
  let out: ColorNode = vec3(...new THREE.Color(colors[0]!).toArray());
  for (let i = 1; i < colors.length; i++) out = mix(out, color(colors[i]!), step(float(i / colors.length), t));
  return out;
}

/** One mesh for the whole land: position, normal, facade metres (along the face, up from the building's ground), look (style, seed, tint) and squeeze anchor. */
export function buildGeometry(parts: readonly SkyPart[], land: SkyMeshData): THREE.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const fac: number[] = [];
  const lk: number[] = [];
  const anc: number[] = [];
  /** The point a vertex is squeezed about: its building's foot, or itself for land. */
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
  const face = (c: readonly (readonly number[])[], n: readonly number[], a: [number, number][], style: number, seed: number, tint: number) => {
    const i = c.map((p, k) => vert(p[0]!, p[1]!, p[2]!, n[0]!, n[1]!, n[2]!, a[k]![0], a[k]![1], style, seed, tint));
    idx.push(i[0]!, i[1]!, i[2]!, i[0]!, i[2]!, i[3]!);
  };
  // Land and shore: flat-shaded triangles, turned to face up (or out, for a seawall).
  const P = land.positions;
  for (let v = 0; v + 2 < P.length / 3; v += 3) {
    const at = (k: number) => [P[k * 3]!, P[k * 3 + 1]!, P[k * 3 + 2]!] as const;
    const [a, b, c] = [at(v), at(v + 1), at(v + 2)];
    const nx = (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]);
    const ny = (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]);
    const nz = (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) continue;
    const f = ny < 0 ? -1 / len : 1 / len;
    const order = ny < 0 ? [v, v + 2, v + 1] : [v, v + 1, v + 2];
    for (const k of order) {
      const q = at(k);
      idx.push(vert(q[0], q[1], q[2], nx * f, ny * f, nz * f, 0, 0, land.styles[k]!, 0, land.tints[k]!));
    }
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
    // In the box's own frame, then turned by its yaw about its centre (three's rotation about +y).
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    const w = (lx: number, y: number, lz: number) => [p.x + lx * cos + lz * sin, y, p.z - lx * sin + lz * cos];
    const dir = (lx: number, lz: number) => [lx * cos + lz * sin, 0, -lx * sin + lz * cos];
    const hx = p.sx / 2;
    const hz = p.sz / 2;
    const s = p.style;
    const side = (lx: number, lz: number, corners: [number, number][], span: number) => {
      const n = dir(lx, lz);
      if (!keep(n[0]!, n[2]!)) return;
      face([w(corners[0]![0], p.y0, corners[0]![1]), w(corners[1]![0], p.y0, corners[1]![1]), w(corners[1]![0], y1, corners[1]![1]), w(corners[0]![0], y1, corners[0]![1])], n, [[0, hy0], [span, hy0], [span, hy1], [0, hy1]], s, p.seed, p.tint);
    };
    // Facade metres run along each face from its left corner.
    side(1, 0, [[hx, hz], [hx, -hz]], p.sz);
    side(-1, 0, [[-hx, -hz], [-hx, hz]], p.sz);
    side(0, 1, [[-hx, hz], [hx, hz]], p.sx);
    side(0, -1, [[hx, -hz], [-hx, -hz]], p.sx);
    face([w(-hx, y1, hz), w(hx, y1, hz), w(hx, y1, -hz), w(-hx, y1, -hz)], [0, 1, 0], [[0, hy1], [0, hy1], [0, hy1], [0, hy1]], s, p.seed, p.tint);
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
