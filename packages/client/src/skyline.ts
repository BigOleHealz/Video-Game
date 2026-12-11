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
  min,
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
import { activityFor, circle, CROWN_TIER, outlineArea, packUse, rect, TowerUse } from './skyline-towers';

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
    const look = attribute<'vec4'>('look', 'vec4');
    const style = look.x;
    const seed = look.y;
    const tint = look.z;
    const along = facade.x;
    const height = facade.y;
    const is = (k: number) => step(abs(style.sub(k)), float(0.5));
    const roof = step(float(0.5), normalGeometry.y);
    const wall = float(1).sub(roof).mul(step(abs(normalGeometry.y), float(0.5)));
    const hash = (a: Node, b: Node) => fract(sin(dot(vec2(a, b), vec2(12.9898, 78.233))).mul(43758.5453));
    // Rounded to a whole number: the seed reaches the fragment through interpolation, a few ulps off from pixel to
    // pixel, and the hash below turns any such difference into salt-and-pepper noise across a lit window.
    const seedN = floor(seed.mul(997).add(0.5));

    // Fine lines (mullions, spandrels, balconies) fade out with distance, where they would only shimmer.
    const detail = float(1).sub(smoothstep(float(500), float(1500), positionGeometry.sub(cameraPosition).length()));
    // Who uses the building (offices, homes, a hotel) and how lit it is tonight (skyline-towers.ts packUse).
    const kind = floor(look.w);
    const act = fract(look.w);
    const office = step(kind, float(0.5));
    const hotel = step(float(1.5), kind);
    const view = positionGeometry.sub(cameraPosition).normalize();
    const fresnel = float(1).sub(abs(dot(view, normalGeometry))).pow(2);
    const sky = mix(this.haze, color(0xeef4fa), float(0.35).mul(float(1).sub(this.night)));

    // Rooms behind the glass (interior mapping): each window looks into a box room, its ceiling, back wall, side walls
    // and floor found by tracing the view ray in from the glass, so a facade has depth as you pass it instead of flat
    // paint. The wall's horizontal tangent runs the way the facade metres do (cross(up, normal), skyline-towers.ts).
    const tangent = vec3(normalGeometry.z, 0, normalGeometry.x.negate()).add(vec3(1e-4, 0, 1e-4)).normalize();
    const vt = dot(view, tangent);
    const vy = view.y;
    const vn = dot(view, normalGeometry).negate().max(0.08);
    const nonZero = (x: Node) => x.add(select(x.greaterThanEqual(0), float(1e-4), float(-1e-4)));
    /** Weights of what the ray from the glass meets in a room cw wide, ch tall and dp deep: ceiling, back wall (desk band apart), side wall, floor, and how deep (0..1). */
    const f = (x: number | Node): Node => (typeof x === 'number' ? float(x) : x);
    const room = (cw: number | Node, ch: number | Node, dp: number | Node) => {
      const w = f(cw);
      const hgt = f(ch);
      const lx = fract(along.div(w)).mul(w);
      const ly = fract(height.div(hgt)).mul(hgt);
      const tx = select(vt.greaterThan(0), w.sub(lx), lx.negate()).div(nonZero(vt));
      const ty = select(vy.greaterThan(0), hgt.sub(ly), ly.negate()).div(nonZero(vy));
      const tz = f(dp).div(vn);
      const back = step(tz, min(tx, ty));
      const cf = step(ty, min(tx, tz)).mul(float(1).sub(back));
      const up = step(float(0), vy);
      const side = float(1).sub(back).sub(cf).max(0);
      const desk = step(ly.add(vy.mul(tz)), float(1.05)).mul(back);
      const depth = min(min(tx, min(ty, tz)).mul(vn), f(dp)).div(f(dp));
      return { ceil: cf.mul(up), floor: cf.mul(float(1).sub(up)), back: back.sub(desk), desk, side, depth };
    };
    type Room = ReturnType<typeof room>;
    /** A room's colour: lit by its own ceiling lights at night (strong overhead, a darker floor), by the window by day. */
    const shadeRoom = (r: Room, light: ColorNode, c: number, b: number, d: number, s: number, f: number, fall: number) =>
      light.mul(r.ceil.mul(c).add(r.back.mul(b)).add(r.desk.mul(d)).add(r.side.mul(s)).add(r.floor.mul(f))).mul(float(1).sub(r.depth.mul(fall)));
    const interiorDay: ColorNode = vec3(...new THREE.Color(0x2a2724).toArray());

    // Glass towers: curtain wall, mullions every 1.5 m, spandrel bands at each floor (4 m offices, 3.3 m homes).
    const fh = mix(float(3.3), float(4), office);
    const gFloor = floor(height.div(fh));
    const inFloor = fract(height.div(fh));
    const gMullion = step(fract(along.div(1.5)), float(0.07));
    const gSpandrel = step(inFloor, float(0.16));
    const glassTint = palette(tint, [0x36556f, 0x3a5f5c, 0x5e4c39, 0x6d7780, 0x2a333b, 0x7b8a8f]);
    const glassBase = mix(glassTint, sky, fresnel.mul(0.35).add(0.06));
    // No two panes of real glass mirror the sky alike (each sits a hair off flat), and the higher floors see more sky:
    // jitter each 1.5 m pane and each floor, brighten upwards, and give the tower a darker double-height lobby, so a
    // facade seen from an aircraft isn't one ruled grid.
    const pane = hash(floor(along.div(1.5)), gFloor.add(seedN)).sub(0.5).mul(0.16).mul(detail);
    const floorShade = hash(gFloor, seedN.add(11)).sub(0.5).mul(0.08);
    const lobby = float(1).sub(step(float(7), height));
    const glassSky = mix(glassBase, sky, smoothstep(float(20), float(160), height).mul(0.14));
    const glassVaried = glassSky.mul(float(1).add(pane).add(floorShade)).mul(mix(float(1), float(0.55), lobby));

    // Offices light up by whole floors, in runs of a tenant's zone (9-24 m along the floor), with the odd late desk
    // elsewhere; plant floors every dozen or so storeys stay dark; the lobby is always lit. A few towers have all but
    // emptied out (activity near 0). Cool 4000 K tubes in most, an older warm floor here and there.
    const zoneW = float(9).add(hash(seedN, float(3.1)).mul(15));
    const zone = floor(along.div(zoneW));
    const floorOn = step(hash(gFloor, seedN), act.mul(1.25));
    const zoneOn = step(hash(zone, gFloor.add(seedN)), float(0.78));
    const stray = step(hash(floor(along.div(3)), gFloor.mul(1.7).add(seedN)), act.mul(0.12));
    const mechN = float(12).add(floor(hash(seedN, float(7.7)).mul(9)));
    const mech = step(fract(gFloor.add(2).div(mechN)), float(0.5).div(mechN));
    const officeLit = max(max(floorOn.mul(zoneOn), stray).mul(float(1).sub(mech)), lobby);
    const officeTone = mix(color(0xe6eef6), color(0xf6efdc), hash(seedN, float(1.3)));
    const officeCol = mix(officeTone, color(0xffd29a), step(hash(gFloor, seedN.add(4)), float(0.1))).mul(float(0.6).add(hash(zone, gFloor.add(seedN.add(2))).mul(0.32)));
    // Homes light by the flat (7 m), warm and each its own shade; a few flicker blue with a television.
    const unit = floor(along.div(7));
    const homeLit = (fl: Node) => step(hash(unit, fl.add(seedN)), act);
    const homeCol = (fl: Node) => {
      const warm = mix(color(0xffbc70), color(0xffe2b6), hash(unit, fl.add(seedN.add(9))));
      const tv = step(hash(unit, fl.add(seedN.add(13))), float(0.06)).mul(float(0.6).add(sin(time.mul(6).add(hash(unit, fl).mul(30))).mul(0.4)));
      return mix(warm, color(0x8aa8ff), tv.mul(0.6));
    };
    // Blinds and curtains part-drawn from the top, more in homes and nearly all in a hotel: by day a pale band, lit
    // from behind at night.
    const blinds = (cell: Node, fl: Node, share: Node) => {
      const bl = hash(cell, fl.add(seedN.add(21)));
      const frac = select(bl.lessThan(float(1).sub(share)), float(0), bl.sub(float(1).sub(share)).div(share).mul(0.85));
      return frac;
    };
    const gRoom = room(mix(float(3.5), float(3), office), fh, mix(float(5), float(8), office));
    const gLitAny = mix(homeLit(gFloor), officeLit, office);
    const gLight = mix(homeCol(gFloor), officeCol, office);
    const gBlindFrac = blinds(floor(along.div(3)), gFloor, mix(mix(float(0.55), float(0.85), hotel), float(0.3), office));
    const gBlind = step(float(1).sub(gBlindFrac), inFloor.sub(0.16).div(0.84)).mul(detail);
    const gDay = mix(shadeRoom(gRoom, interiorDay, 1.1, 0.9, 0.5, 0.75, 0.55, 0.6), color(0x9d988c).mul(0.6), gBlind);
    // Office glass is tinted and mirror-like by day; homes' clearer.
    const gRefl = mix(float(0.42).add(fresnel.mul(0.5)), float(0.55).add(fresnel.mul(0.4)), office).min(0.97);
    const glassWin = mix(gDay, glassVaried, mix(gRefl, float(1), float(1).sub(detail).mul(0.8)));
    const glassCol = mix(mix(glassWin, glassTint.mul(0.7), gSpandrel.mul(detail)), color(0xb7bcc0), gMullion.mul(0.6).mul(detail).mul(float(1).sub(lobby.mul(0.5))));
    const gRoomLit = shadeRoom(gRoom, gLight, 1.2, 0.65, 0.32, 0.5, 0.3, 0.3);
    const gGlow = mix(gRoomLit, gLight.mul(0.6), gBlind).mul(gLitAny).mul(float(1).sub(gSpandrel)).mul(float(1).sub(gMullion.mul(0.7))).mul(float(1).sub(gRefl.mul(0.45)));
    // Where a floor is only a pixel or two tall, the per-window pattern can't be drawn: each pixel lands on a random
    // window, lit or not, and the skyline crawls like TV static (and its reflection a blocky mosaic, #915). There the
    // windows give way to a dim average glow in their mean colour, at this building's own share of lit windows.
    // Floor height on screen only: a facade seen edge-on is squeezed sideways, which this leaves alone.
    const perPixel = fwidth(height);
    const blur = smoothstep(float(1.6), float(4.0), perPixel);

    // Condos: white balcony slabs every 3.2 m, dark glass behind, a railing, unit walls every 7 m.
    const cFloor = floor(height.div(3.2));
    const cIn = fract(height.div(3.2));
    const cSlab = step(cIn, float(0.2));
    const cRail = step(cIn, float(0.42)).mul(float(1).sub(cSlab));
    const cDivider = step(fract(along.div(7)), float(0.05));
    const condoFrame = palette(tint, [0xeceae3, 0xe4ddd0, 0xdfe5e8, 0xf2efe8]);
    const cRoom = room(3.5, 3.2, 5);
    const cBlindFrac = blinds(floor(along.div(3.5)), cFloor, mix(float(0.55), float(0.85), hotel));
    const cBlind = step(float(1).sub(cBlindFrac), cIn.sub(0.2).div(0.8)).mul(detail);
    const cDay = mix(shadeRoom(cRoom, interiorDay, 1.1, 0.9, 0.5, 0.75, 0.55, 0.6), color(0xa39d90).mul(0.6), cBlind);
    const condoGlass = mix(cDay, sky, fresnel.mul(0.45).add(0.18));
    const condoCol = mix(mix(condoFrame, mix(condoGlass, condoFrame, 0.55), detail), mix(mix(condoGlass, mix(condoGlass, condoFrame, 0.35), cRail), condoFrame, max(cSlab, cDivider)), detail);
    const cLight = mix(homeCol(cFloor), color(0xffcf8f), hotel);
    const cRoomLit = shadeRoom(cRoom, cLight, 1.15, 0.65, 0.35, 0.5, 0.32, 0.3);
    const cGlow = mix(cRoomLit, cLight.mul(0.6), cBlind).mul(homeLit(cFloor)).mul(float(1).sub(cSlab)).mul(float(1).sub(cDivider)).mul(float(1).sub(cRail.mul(0.45))).mul(0.85);
    // The averages: the lit share x mean colour, less a little since far windows also lose light into the haze.
    const gAvg = mix(color(0xffd3a0), officeTone, office).mul(act).mul(0.42).add(officeTone.mul(lobby).mul(0.4));
    const cAvg = color(0xffcf96).mul(act).mul(0.36);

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
    // The landmark's crown is washed in light from below, up its fins (every 2.4 m) and along each tier's top edge: lit
    // architecture, not a glowing block.
    const fins = step(fract(along.div(2.4)), float(0.42));
    const tierTop = smoothstep(float(0.8), float(1), fract(height.div(CROWN_TIER)));
    const crownWash = mix(float(0.35), float(1), fins).mul(float(0.55).add(tierTop.mul(0.8)));
    const crownGlow = palette(tint, [0x5a8cff, 0xff3cc8, 0x3cffd2, 0xffffff, 0xa060ff]).mul(wall).mul(crownWash);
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
      .add(mix(gGlow, gAvg, blur).mul(is(SkyStyle.Glass)).mul(wall))
      .add(mix(cGlow, cAvg, blur).mul(is(SkyStyle.Condo)).mul(wall))
      .add(mix(sGlow, sAvg, blur).mul(max(is(SkyStyle.Stucco), is(SkyStyle.LowRise))).mul(wall).mul(0.85))
      .add(crownGlow.mul(is(SkyStyle.Crown)).mul(1.8))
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

  /**
   * More far sea (apronCells) drawn as the plan's is, with its material (no new shader): real Miami's lazy view adds
   * Low's south of the plan's (docs/MIAMI-ISLAND.md). Its dispose takes it away again.
   */
  addApron(sea: SkyMeshData): { dispose(): void } {
    const mesh = new THREE.Mesh(seaGeometry(sea), this.apronMaterial);
    mesh.renderOrder = -1;
    mesh.name = 'skyline-sea-extra';
    mesh.frustumCulled = false;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.matrixAutoUpdate = false;
    this.mesh.add(mesh);
    return {
      dispose: () => {
        mesh.removeFromParent();
        mesh.geometry.dispose();
      },
    };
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
  /** look.w of the part being added (skyline-towers.ts packUse); 0 for land. */
  let use = 0;
  const idx: number[] = [];
  const vert = (x: number, y: number, z: number, nx: number, ny: number, nz: number, a: number, h: number, style: number, seed: number, tint: number) => {
    pos.push(x, y, z);
    nor.push(nx, ny, nz);
    fac.push(a, h);
    lk.push(style, seed, tint, use);
    if (anchorAt) anc.push(anchorAt[0], anchorAt[1], anchorAt[2]);
    else anc.push(x, y, z);
    return pos.length / 3 - 1;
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
    use = p.use ?? packUse(p.style === SkyStyle.Condo ? TowerUse.Residential : TowerUse.Office, activityFor(TowerUse.Office, p.seed, p.tint));
    const y1 = p.y0 + p.h;
    const hy0 = p.y0 - p.base;
    const hy1 = y1 - p.base;
    const keep = (nx: number, nz: number) => !p.away || nx * p.away.x + nz * p.away.z < 0.5;
    let outline: readonly (readonly [number, number])[] = p.shape === 'box' ? rect(p.sx, p.sz) : p.shape === 'cylinder' ? circle(p.sx / 2, 12) : p.outline!;
    // Wound so each edge's outward normal is (-dz, dx) of its direction (skyline-towers.ts): the facade metres then run
    // the same way round every building, as the shader's rooms behind the glass expect.
    if (outlineArea(outline as [number, number][]) > 0) outline = [...outline].reverse();
    const smooth = p.shape === 'cylinder' || (p.smooth ?? false);
    const taper = p.taper ?? 1;
    // In the part's own frame, then turned by its yaw about (x, z) (three's rotation about +y).
    const cos = Math.cos(p.yaw);
    const sin = Math.sin(p.yaw);
    const w = (lx: number, y: number, lz: number) => [p.x + lx * cos + lz * sin, y, p.z - lx * sin + lz * cos];
    const dir = (lx: number, lz: number) => [lx * cos + lz * sin, 0, -lx * sin + lz * cos];
    const n = outline.length;
    const edgeN = outline.map((a, k) => {
      const b = outline[(k + 1) % n]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      return [-(b[1] - a[1]) / len, (b[0] - a[0]) / len] as const;
    });
    // A smooth wall's normal at each corner: the two edges' normals averaged.
    const cornerN = outline.map((_, k) => {
      const a = edgeN[(k - 1 + n) % n]!;
      const b = edgeN[k]!;
      const len = Math.hypot(a[0] + b[0], a[1] + b[1]) || 1;
      return [(a[0] + b[0]) / len, (a[1] + b[1]) / len] as const;
    });
    const s = p.style;
    let along = 0;
    for (let k = 0; k < n; k++) {
      const a = outline[k]!;
      const b = outline[(k + 1) % n]!;
      const span = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const fn = dir(edgeN[k]![0], edgeN[k]![1]);
      if (keep(fn[0]!, fn[2]!)) {
        const na = smooth ? dir(cornerN[k]![0], cornerN[k]![1]) : fn;
        const nb = smooth ? dir(cornerN[(k + 1) % n]![0], cornerN[(k + 1) % n]![1]) : fn;
        const i0 = vert(...(w(a[0], p.y0, a[1]) as [number, number, number]), na[0]!, 0, na[2]!, along, hy0, s, p.seed, p.tint);
        const i1 = vert(...(w(b[0], p.y0, b[1]) as [number, number, number]), nb[0]!, 0, nb[2]!, along + span, hy0, s, p.seed, p.tint);
        const i2 = vert(...(w(b[0] * taper, y1, b[1] * taper) as [number, number, number]), nb[0]!, 0, nb[2]!, along + span, hy1, s, p.seed, p.tint);
        const i3 = vert(...(w(a[0] * taper, y1, a[1] * taper) as [number, number, number]), na[0]!, 0, na[2]!, along, hy1, s, p.seed, p.tint);
        idx.push(i0, i1, i2, i0, i2, i3);
      }
      along += span;
    }
    // The roof, if it has any area left.
    if (taper > 0.01) {
      const top = outline.map(([x, z]) => [x * taper, z * taper] as const);
      const tris = THREE.ShapeUtils.triangulateShape(top.map(([x, z]) => new THREE.Vector2(x, z)), []);
      const ring = top.map(([x, z]) => vert(...(w(x, y1, z) as [number, number, number]), 0, 1, 0, 0, hy1, s, p.seed, p.tint));
      for (const t of tris) {
        // Facing up whichever way the triangulation wound it.
        const [A, B, C] = [top[t[0]!]!, top[t[1]!]!, top[t[2]!]!];
        const up = (B[0] - A[0]) * (C[1] - A[1]) - (B[1] - A[1]) * (C[0] - A[0]);
        // In world terms the yaw is a rotation, so the sign carries: (x, z) with y up faces up when wound clockwise in x-z.
        if (up < 0) idx.push(ring[t[0]!]!, ring[t[1]!]!, ring[t[2]!]!);
        else idx.push(ring[t[0]!]!, ring[t[2]!]!, ring[t[1]!]!);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('facade', new THREE.Float32BufferAttribute(fac, 2));
  g.setAttribute('look', new THREE.Float32BufferAttribute(lk, 4));
  g.setAttribute('anchor', new THREE.Float32BufferAttribute(anc, 3));
  g.setIndex(pos.length / 3 > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  g.computeBoundingSphere();
  return g;
}
