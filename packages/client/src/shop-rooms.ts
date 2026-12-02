import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, color, dot, float, floor, fract, Fn, hash, max, min, mix, positionWorld, select, smoothstep, step, uniform, vec3 } from 'three/tsl';
import type { GlassMap } from '@game/shared';
import type { Node } from 'three/webgpu';

/**
 * The rooms you see through the kit buildings' windows. The kit's buildings are hollow shells, so clear shop glass used
 * to show straight through to the street behind, and a broken window showed a bare box (one pane wide, its outside
 * visible through the next pane along). Instead, every storefront of a hollow building gets one flat quad just behind
 * its glass, drawn with interior mapping: each pixel traces the view ray into an imaginary room behind the quad (floor,
 * ceiling, back and side walls, a counter and a shelving gondola) and shades what it hits. A row of shop windows on one
 * facade shares a room per shop (two or three bays), so looking in at an angle you see one continuous interior, not a
 * box per pane. Broken mirrored windows (offices and flats upstairs) show the same kind of room while they're gone.
 *
 * It costs one draw (all quads in one mesh), a few hundred triangles and no textures; the rooms are procedural (shelf
 * stock, floor tiles, ceiling panels, counters), vary by seed, and are unlit by the scene: their own ceiling lights
 * light them, so they read as lit interiors by day and glow at night.
 */

/** How far behind the facade line the quad sits, m: just behind the glass (0.1 in), inside the wall's thickness. */
const ROOM_SET = 0.13;
/** The floor a little over the paving the kit lays under its buildings. */
const ROOM_FLOOR = 0.03;
/** A shop's depth (never past the middle of the building), and an office's or flat's upstairs. */
const SHOP_DEPTH = 5.5;
const ROOM_DEPTH = 3.8;
const MIN_DEPTH = 2;
/** A ground storey's ceiling, as a share of the storey: just over the shop glass's head (3.2 of 4.5). */
const SHOP_CEILING = 0.78;
/** Broken mirrored windows shown at once (oldest first out). */
const GONE_CAP = 64;

/** What a room is furnished as. */
export const enum RoomKind {
  /** Shelves of stock on the walls, a gondola down the middle, a till counter at the back. */
  Shop = 0,
  /** An office or a flat upstairs: plank floor, a door and a picture on the back wall, a desk. */
  Office = 1,
  /** A hotel or office tower's lobby: big polished tiles, stone panels, a reception desk. */
  Lobby = 2,
}

/** One quad: a pane's cell of a room's opening. */
export interface RoomQuad {
  pane: number;
  /** The quad's start corner (world, at the floor, on the room's plane) and the way the facade runs. */
  x: number;
  y: number;
  z: number;
  dx: number;
  dz: number;
  /** Its width along the facade and height, m. */
  width: number;
  height: number;
  /** Where its start corner is in its room, along the facade from the room's start, m. */
  u: number;
  /** The room: width, height (floor to ceiling), depth, its seed and kind. */
  roomWidth: number;
  roomHeight: number;
  roomDepth: number;
  seed: number;
  kind: RoomKind;
}

/**
 * Every hollow building's storefront rooms, and walk-in buildings' for when their real rooms are too far away to draw. Clear glass panes on one facade of one building, side by side, form a run;
 * each run splits into shops of two or three bays (seeded by its first pane), a lone bay left over joining the shop
 * before it. Hero towers' ground floors are lobbies: one room per run.
 */
export function planShopRooms(map: GlassMap): RoomQuad[] {
  const runs = new Map<string, { id: number; along: number }[]>();
  for (const id of map.ids()) {
    if (!map.clear(id) || !(map.hollow(id) || map.farRoom(id))) continue;
    const r = map.rect(id)!;
    // The facade: its building, direction, and line (offset along the normal).
    const line = r.x * r.nx + r.z * r.nz;
    const key = `${map.buildingOf(id)}|${r.dx.toFixed(3)},${r.dz.toFixed(3)}|${line.toFixed(2)}|${r.y.toFixed(2)}`;
    let list = runs.get(key);
    if (!list) runs.set(key, (list = []));
    list.push({ id, along: r.x * r.dx + r.z * r.dz });
  }
  const out: RoomQuad[] = [];
  for (const list of runs.values()) {
    list.sort((a, b) => a.along - b.along);
    // Split where bays aren't side by side (a door piece or blank wall between).
    const groups: number[][] = [];
    let current: number[] = [];
    let last = -Infinity;
    for (const p of list) {
      const w = map.rect(p.id)!.width;
      if (current.length && Math.abs(p.along - last - w) > 0.05) {
        groups.push(current);
        current = [];
      }
      current.push(p.id);
      last = p.along;
    }
    if (current.length) groups.push(current);
    for (const group of groups) {
      const kind = map.kindOf(group[0]!);
      // A tower's street floor is its lobby (a walk-in tower's, drawn for real near the camera, is one too).
      const lobby = kind === 'hero' || (map.farRoom(group[0]!) && (kind === 'tower' || kind === 'apartments'));
      for (const shop of lobby ? [group] : splitShops(group)) out.push(...shopQuads(map, shop, lobby ? RoomKind.Lobby : RoomKind.Shop));
    }
  }
  return out;
}

/** A run of bays as shops of two or three, a lone bay at the end joining the last shop. */
export function splitShops(bays: readonly number[]): number[][] {
  const out: number[][] = [];
  let i = 0;
  while (i < bays.length) {
    const left = bays.length - i;
    let n = (bays[i]! * 7919) % 7 < 4 ? 2 : 3;
    if (left <= 3) n = left;
    else if (left - n === 1) n = 5 - n;
    out.push(bays.slice(i, i + n));
    i += n;
  }
  return out;
}

function shopQuads(map: GlassMap, bays: readonly number[], kind: RoomKind): RoomQuad[] {
  const first = map.rect(bays[0]!)!;
  const width = bays.reduce((s, id) => s + map.rect(id)!.width, 0);
  const height = first.height * SHOP_CEILING - ROOM_FLOOR;
  const depth = Math.max(MIN_DEPTH, Math.min(SHOP_DEPTH, map.depthBehind(bays[0]!) / 2 - 0.3));
  const seed = bays[0]! % 99991;
  let u = 0;
  return bays.map((id) => {
    const r = map.rect(id)!;
    const q: RoomQuad = {
      pane: id,
      x: r.x - r.nx * ROOM_SET,
      y: r.y + ROOM_FLOOR,
      z: r.z - r.nz * ROOM_SET,
      dx: r.dx,
      dz: r.dz,
      width: r.width,
      height,
      u,
      roomWidth: width,
      roomHeight: height,
      roomDepth: depth,
      seed,
      kind,
    };
    u += r.width;
    return q;
  });
}

/** The room behind one broken mirrored window: its own cell, an office or flat (a lobby on a hero tower's ground floor). */
export function windowRoom(map: GlassMap, id: number): RoomQuad | null {
  const r = map.rect(id);
  if (!r || !map.hollow(id)) return null;
  const ground = r.y < 0.5;
  const height = (ground ? r.height * SHOP_CEILING : r.height) - ROOM_FLOOR - 0.02;
  return {
    pane: id,
    x: r.x - r.nx * ROOM_SET,
    y: r.y + ROOM_FLOOR,
    z: r.z - r.nz * ROOM_SET,
    dx: r.dx,
    dz: r.dz,
    width: r.width,
    height,
    u: 0,
    roomWidth: r.width,
    roomHeight: height,
    roomDepth: Math.max(MIN_DEPTH, Math.min(ROOM_DEPTH, map.depthBehind(id) / 2 - 0.3)),
    seed: id % 99991,
    kind: ground && map.kindOf(id) === 'hero' ? RoomKind.Lobby : RoomKind.Office,
  };
}

type F = Node<'float'>;
type V = Node<'vec3'>;

/** Where a ray from p along d enters and leaves an axis-aligned box (tNear, tFar); it hits when tNear < tFar and tNear > 0. */
function slab(p: V, inv: V, lo: V, hi: V): { near: F; far: F } {
  const t0 = lo.sub(p).mul(inv);
  const t1 = hi.sub(p).mul(inv);
  const tmin = min(t0, t1);
  const tmax = max(t0, t1);
  return { near: max(max(tmin.x, tmin.y), tmin.z), far: min(min(tmax.x, tmax.y), tmax.z) };
}

/** Stock on a shelf face: s along it, y up. Boards every 0.43 m, packs of goods of seeded colour, height and gaps. */
function stock(s: F, y: F, seed: F, top: F, blur: F): V {
  const row = floor(y.div(0.43));
  const inRow = fract(y.div(0.43));
  const cell = floor(s.div(0.17));
  const pick = hash(cell.add(row.mul(97)).add(seed.mul(13)).add(5000));
  const tall = hash(cell.mul(3).add(row.mul(41)).add(seed).add(9000));
  const present = step(0.16, pick).mul(step(fract(s.div(0.17)), 0.9)).mul(step(0.08, fract(s.div(0.17))));
  const packed = present.mul(step(0.07, inRow)).mul(step(inRow, tall.mul(0.6).add(0.3)));
  // Packaging: reds, yellows, blues, greens, white and orange, a little dimmed.
  const goods = mix(
    mix(color(0xc8402e), color(0xe8c24a), step(0.33, pick)),
    mix(mix(color(0x3a6fb5), color(0x4f9a52), step(0.55, pick)), mix(color(0xf2efe6), color(0xe07b2c), step(0.85, pick)), step(0.7, pick)),
    step(0.45, pick),
  ).mul(tall.mul(0.3).add(0.7));
  const board = step(inRow, 0.06);
  const back = color(0x4a4744);
  const sharp = mix(mix(back, goods, packed), color(0xd9d9d6), board);
  // Far off, packs a pixel or two wide shimmer: they fade to the shelf's average colour instead.
  const average = mix(back, color(0xa08466), 0.55);
  const inside = step(0.12, y).mul(step(y, top));
  return mix(color(0xffffff), mix(sharp, average, blur), inside);
}

/** The room material: traces each pixel's view ray into its room and shades the surface it hits. */
export function roomMaterial(night: Node<'float'>): THREE.MeshBasicNodeMaterial {
  const material = new THREE.MeshBasicNodeMaterial();
  material.name = 'shop-rooms';
  material.colorNode = Fn(() => {
    const local = attribute<'vec2'>('roomUv', 'vec2');
    const room = attribute<'vec4'>('room', 'vec4');
    const frame = attribute<'vec3'>('frame', 'vec3');
    const W = room.x;
    const H = room.y;
    const D = room.z;
    // Rounded: the attribute is interpolated, and a hair under the integer would hash to another room.
    const seed = floor(room.w.add(0.5));
    const kind = frame.z;
    const shop = step(abs(kind), 0.5);
    const office = step(abs(kind.sub(1)), 0.5);
    const lobby = step(abs(kind.sub(2)), 0.5);
    // The view ray in the room's frame: x along the facade, y up, z in (the outward normal is (-dz, dx)).
    const ray = positionWorld.sub(cameraPosition);
    const raw = vec3(dot(ray.xz, frame.xy), ray.y, ray.x.mul(frame.y).sub(ray.z.mul(frame.x)));
    const safe = (v: F): F => select(abs(v).lessThan(1e-5), float(1e-5), v);
    const d = vec3(safe(raw.x), safe(raw.y), max(raw.z, 1e-4)).toVar();
    const p = vec3(local.x, local.y, 0).toVar();
    const inv = vec3(1).div(d).toVar();
    const tx = select(d.x.greaterThan(0), W, float(0)).sub(p.x).mul(inv.x);
    const ty = select(d.y.greaterThan(0), H, float(0)).sub(p.y).mul(inv.y);
    const tz = D.mul(inv.z);
    const t = min(min(tx, ty), tz).toVar();
    const hit = p.add(d.mul(t)).toVar();
    // How big a pixel is where the ray lands (m), for fading fine detail out before it shimmers.
    const blur = smoothstep(0.012, 0.03, ray.length().mul(t.add(1)).mul(0.0012)).toVar();
    const isBack = step(tz, min(tx, ty));
    const isY = step(ty, tx).mul(float(1).sub(isBack));
    const isFloor = isY.mul(step(d.y, 0));
    const isCeiling = isY.mul(float(1).sub(step(d.y, 0)));
    const isSide = float(1).sub(isBack).sub(isY);

    // Per-room palette.
    const h1 = hash(seed.add(11));
    const h2 = hash(seed.add(23));
    const h3 = hash(seed.add(37));
    const wall = mix(mix(color(0xe6dccb), color(0xd2dcdc), step(0.5, h1)), mix(color(0xead6bd), color(0xdcd4df), step(0.5, h2)), step(0.6, h3));
    const accent = mix(mix(color(0x2f7f73), color(0xb5473a), step(0.4, h2)), mix(color(0x2d4f7c), color(0x8a6a3a), step(0.5, h1)), step(0.55, h3));
    const stone = mix(color(0xd9d1c3), color(0xb9b2a6), step(0.5, h2));

    // Walls: shelves of stock in shops, stone panels in lobbies, a door and a picture in offices.
    const sWall = select(isBack.greaterThan(0.5), hit.x, hit.z);
    const sLen = select(isBack.greaterThan(0.5), W, D);
    const shelfZone = step(0.3, sWall).mul(step(sWall, sLen.sub(0.3))).mul(select(isBack.greaterThan(0.5), float(1), step(0.8, hit.z)));
    const shelves = mix(wall, stock(sWall, hit.y, seed, float(2.15), blur), shelfZone);
    const upright = step(fract(sWall.div(1.2).add(0.5)), 0.025).mul(shelfZone).mul(step(hit.y, 2.2));
    // A band in the shop's colour along the walls over the shelving, like a fascia with the departments on it.
    const band = step(2.35, hit.y).mul(step(hit.y, 2.75)).mul(shelfZone.max(isBack));
    const shopWall = mix(mix(shelves, color(0x8c8f93), upright), accent.mul(0.9), band);
    // Lobbies: travertine panels on the back wall with a pair of brushed-steel lift doors, wood slats on the sides,
    // a dark skirting.
    const panel = step(0.012, fract(sWall.div(1.5))).mul(step(0.012, fract(hit.y.div(1.2))));
    const travertine = mix(color(0xcdb894), color(0xdccaa8), step(0.5, h1)).mul(hash(floor(sWall.div(1.5)).add(floor(hit.y.div(1.2)).mul(31)).add(seed)).mul(0.1).add(0.9));
    const liftAt = W.mul(0.5).sub(1.3);
    const liftU = hit.x.sub(liftAt);
    const inLift = isBack.mul(step(0, liftU)).mul(step(liftU, 2.6)).mul(step(hit.y, 2.35)).mul(step(abs(liftU.sub(1.3)), 1.2));
    const liftSeam = step(abs(fract(liftU.div(1.3)).sub(0.5)), 0.012).add(step(abs(liftU.sub(1.3)), 0.06));
    const lift = mix(color(0xa7a9ab), color(0x3d3f42), liftSeam.min(1));
    const slats = mix(color(0x6d4a30), color(0x83593a), step(0.15, fract(sWall.div(0.12))));
    // Between the lifts and the corners, big framed canvases every 4 m.
    const artU = fract(hit.x.div(4).add(0.5));
    const inArt = isBack.mul(float(1).sub(step(abs(hit.x.sub(W.mul(0.5))), 2))).mul(step(abs(artU.sub(0.5)), 0.17)).mul(step(abs(hit.y.sub(1.75)), 0.6));
    const canvas = mix(mix(accent, color(0xe9d7a8), step(0.45, fract(hit.x.mul(0.9).add(hit.y.mul(1.3))))), color(0x2b2622), step(0.155, abs(artU.sub(0.5))).max(step(0.56, abs(hit.y.sub(1.75)))));
    const lobbyBack = mix(mix(mix(travertine.mul(0.8), travertine, panel), lift, inLift), canvas, inArt);
    const lobbyWall = mix(select(isBack.greaterThan(0.5), lobbyBack, slats), color(0x3a2a1e), step(hit.y, 0.12));
    const doorAt = W.mul(0.62);
    const isDoor = isBack.mul(step(doorAt, hit.x)).mul(step(hit.x, doorAt.add(0.9))).mul(step(hit.y, 2.05));
    const picture = isBack.mul(step(W.mul(0.12), hit.x)).mul(step(hit.x, W.mul(0.12).add(0.8))).mul(step(1.3, hit.y)).mul(step(hit.y, 1.85));
    const art = mix(color(0x2a2a2a), mix(accent, color(0xe9d7a8), step(0.5, fract(hit.x.mul(1.7).add(hit.y.mul(2.3))))), step(0.04, min(min(hit.x.sub(W.mul(0.12)), W.mul(0.12).add(0.8).sub(hit.x)), min(hit.y.sub(1.3), float(1.85).sub(hit.y)))));
    const officeWall = mix(mix(mix(wall, color(0x6b4a33), isDoor), art, picture), color(0xf4f2ee), step(hit.y, 0.1));
    const wallColour = shopWall.mul(shop).add(officeWall.mul(office)).add(lobbyWall.mul(lobby));

    // Floor: tiles in shops (0.6 m), big polished ones in lobbies (1.2 m), planks in offices.
    const tile = mix(float(0.6), float(1.2), lobby);
    const grout = step(0.03, fract(hit.x.div(tile))).mul(step(0.03, fract(hit.z.div(tile))));
    const check = hash(floor(hit.x.div(tile)).add(floor(hit.z.div(tile)).mul(53)).add(seed)).mul(0.08).add(0.92);
    const tileBase = mix(color(0xcfc8bb), mix(color(0x57514b), color(0xcbbd9f), step(min(min(hit.x, W.sub(hit.x)), D.sub(hit.z)), 0.45)), lobby);
    const tileColour = mix(tileBase.mul(0.82), tileBase.mul(check), grout);
    const plank = floor(hit.z.div(0.19));
    const plankColour = mix(color(0x8a6545), color(0xa57d55), hash(plank.add(floor(hit.x.div(1.6).add(plank.mul(0.37))).mul(29)).add(seed))).mul(mix(float(0.75), float(1), step(0.04, fract(hit.z.div(0.19)))));
    const floorColour = mix(tileColour, plankColour, office);

    // Ceiling: off-white with light panels on a 1.8 m grid (one fitting per office).
    const px = fract(hit.x.div(1.8).add(0.5));
    const pz = fract(hit.z.div(1.8).add(0.5));
    const panelLit = step(abs(px.sub(0.5)), 0.17).mul(step(abs(pz.sub(0.5)), 0.32)).mul(float(1).sub(office))
      .add(office.mul(step(hit.x.sub(W.mul(0.5)).abs(), 0.3)).mul(step(hit.z.sub(D.mul(0.5)).abs(), 0.3)));
    const ceilingColour = mix(color(0xe9e7e2), color(0xfff6e0).mul(1.9), panelLit);

    const surface = wallColour.mul(isBack.add(isSide)).add(floorColour.mul(isFloor)).add(ceilingColour.mul(isCeiling)).toVar();

    // Corners darken (a soft ambient occlusion), and the room dims a little toward the back.
    const ex = min(hit.x, W.sub(hit.x));
    const ey = min(hit.y, H.sub(hit.y));
    const ez = D.sub(hit.z);
    const edge = select(isBack.greaterThan(0.5), min(ex, ey), select(isY.greaterThan(0.5), min(ex, ez), min(ey, ez)));
    const shade = smoothstep(0, 0.6, edge).mul(0.3).add(0.7).mul(float(1).sub(hit.z.div(D).mul(0.18))).toVar();
    // Walls are lit from the ceiling: a touch darker toward the floor.
    shade.mulAssign(mix(float(1), mix(float(0.78), float(1), smoothstep(0, H, hit.y)), isBack.add(isSide)));

    // Furniture: a counter (a till in shops, reception in lobbies, a desk in offices) across the back, and in deep shops
    // a gondola of stock down the middle, end on to the window.
    const cw = min(W.mul(0.45), float(2.6));
    const c0x = select(h1.greaterThan(0.5), W.sub(cw).sub(0.5), float(0.5));
    const cy = mix(mix(float(1.0), float(1.1), lobby), float(0.76), office);
    const cz0 = max(D.sub(mix(float(1.9), float(1.6), office)), D.mul(0.45));
    const counter = slab(p, inv, vec3(c0x, 0, cz0), vec3(c0x.add(cw), cy, cz0.add(0.65)));
    const hasCounter = step(counter.near, counter.far).mul(step(0, counter.near)).mul(step(counter.near, t));
    const ch = p.add(d.mul(counter.near));
    const cTop = step(cy.sub(0.005), ch.y);
    const counterSide = mix(mix(accent, color(0x5a3e2a), lobby), color(0x6b4a33), office).mul(mix(float(0.55), float(1), step(0.1, ch.y)));
    const counterColour = mix(counterSide, mix(mix(stone, color(0xece8e0), shop), color(0x7a563a), office), cTop);
    // The gondola: 1.2 m long, 0.6 wide, 1.45 tall, stocked on both long faces.
    const g0x = select(h1.greaterThan(0.5), W.mul(0.32), W.mul(0.62)).sub(0.3);
    const g1z = min(D.sub(2.1), float(3.6));
    const deep = shop.mul(step(3.5, D)).mul(step(2.4, W));
    const gondola = slab(p, inv, vec3(g0x, 0, float(1.3)), vec3(g0x.add(0.6), 1.45, g1z));
    const hasGondola = deep.mul(step(gondola.near, gondola.far)).mul(step(0, gondola.near)).mul(step(gondola.near, min(t, select(hasCounter.greaterThan(0.5), counter.near, t))));
    const gh = p.add(d.mul(gondola.near));
    const gTop = step(1.445, gh.y);
    const gEnd = step(abs(gh.z.sub(1.3)), 0.004).add(step(abs(gh.z.sub(g1z)), 0.004));
    const gColour = mix(mix(stock(gh.z, gh.y, seed.add(7), float(1.4), blur), accent.mul(0.9), gEnd.min(1)), color(0xd9d9d6), gTop);
    surface.assign(mix(surface, counterColour, hasCounter.mul(float(1).sub(hasGondola))));
    surface.assign(mix(surface, gColour, hasGondola));
    // Furniture and floor round it share the room's light; the floor under a counter's or gondola's foot is darker.
    const nearFoot = isFloor.mul(float(1).sub(hasCounter)).mul(float(1).sub(hasGondola));
    const footShade = float(1).sub(
      nearFoot.mul(0.35).mul(step(c0x.sub(0.15), hit.x)).mul(step(hit.x, c0x.add(cw).add(0.15))).mul(step(cz0.sub(0.2), hit.z)).mul(step(hit.z, cz0.add(0.8))),
    ).mul(float(1).sub(nearFoot.mul(deep).mul(0.3).mul(step(g0x.sub(0.12), hit.x)).mul(step(hit.x, g0x.add(0.72))).mul(step(1.15, hit.z)).mul(step(hit.z, g1z.add(0.15)))));
    // Rooms are lit from inside: a little brighter at night against the dark, and some shops shut and dark.
    const shut = night.mul(step(0.72, hash(seed.add(61)))).mul(0.85);
    const light = mix(float(0.72), float(1.0), night).mul(float(1).sub(shut));
    return surface.mul(shade).mul(footShade).mul(light);
  })();
  return material;
}

/**
 * The rooms' mesh: the storefront quads (planned once) and slots for broken mirrored windows, written into one geometry
 * whenever what shows changes. A quad shows only while its pane's glass is drawn (its streamed cell is in).
 */
export class ShopRooms {
  readonly mesh: THREE.Mesh;
  readonly night = uniform(0);
  private shops: RoomQuad[];
  private byPane = new Map<number, RoomQuad>();
  private shown = new Set<number>();
  private gone: RoomQuad[] = [];
  private dirty = true;
  private geometry = new THREE.BufferGeometry();
  private material: THREE.MeshBasicNodeMaterial;
  private capacity: number;
  private position: THREE.BufferAttribute;
  private roomUv: THREE.BufferAttribute;
  private room: THREE.BufferAttribute;
  private frame: THREE.BufferAttribute;

  constructor(private map: GlassMap) {
    this.shops = planShopRooms(map);
    for (const q of this.shops) this.byPane.set(q.pane, q);
    this.capacity = this.shops.length + GONE_CAP;
    const n = this.capacity * 4;
    this.position = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    this.roomUv = new THREE.BufferAttribute(new Float32Array(n * 2), 2);
    this.room = new THREE.BufferAttribute(new Float32Array(n * 4), 4);
    this.frame = new THREE.BufferAttribute(new Float32Array(n * 3), 3);
    for (const a of [this.position, this.roomUv, this.room, this.frame]) a.setUsage(THREE.DynamicDrawUsage);
    const index = new Uint32Array(this.capacity * 6);
    for (let i = 0; i < this.capacity; i++) index.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4, i * 4 + 2, i * 4 + 3], i * 6);
    this.geometry.setIndex(new THREE.BufferAttribute(index, 1));
    this.geometry.setAttribute('position', this.position);
    this.geometry.setAttribute('roomUv', this.roomUv);
    this.geometry.setAttribute('room', this.room);
    this.geometry.setAttribute('frame', this.frame);
    this.geometry.setDrawRange(0, 0);
    this.material = roomMaterial(this.night);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.name = 'glass:rooms';
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;
  }

  /** Storefront rooms planned (for tests). */
  get planned(): number {
    return this.shops.length;
  }

  /** Quads drawn now. */
  get count(): number {
    return (this.geometry.drawRange.count === Infinity ? 0 : this.geometry.drawRange.count) / 6;
  }

  /** The panes whose glass is drawn now (storefront rooms show behind those). */
  setShown(panes: Iterable<number>): void {
    this.shown = new Set(panes);
    this.dirty = true;
  }

  /** Broken mirrored windows (gone panes that aren't storefront glass): each shows its own room. */
  setGone(panes: readonly number[]): void {
    this.gone = [];
    for (const id of panes) {
      if (this.byPane.has(id) || this.gone.length >= GONE_CAP) continue;
      const q = windowRoom(this.map, id);
      if (q) this.gone.push(q);
    }
    this.dirty = true;
  }

  setNight(night: number): void {
    this.night.value = night;
  }

  /** Rewrites the geometry if what shows changed. With `warm`, draws at least one (zero-size) quad so the shader compiles. */
  update(warm = false): void {
    if (!this.dirty && !warm) return;
    this.dirty = warm;
    let i = 0;
    const write = (q: RoomQuad) => {
      const corners = [
        [0, 0],
        [q.width, 0],
        [q.width, q.height],
        [0, q.height],
      ] as const;
      for (let k = 0; k < 4; k++) {
        const [a, h] = corners[k]!;
        const v = i * 4 + k;
        this.position.setXYZ(v, q.x + q.dx * a, q.y + h, q.z + q.dz * a);
        this.roomUv.setXY(v, q.u + a, h);
        this.room.setXYZW(v, q.roomWidth, q.roomHeight, q.roomDepth, q.seed);
        this.frame.setXYZ(v, q.dx, q.dz, q.kind);
      }
      i++;
    };
    for (const q of this.shops) if (this.shown.has(q.pane)) write(q);
    for (const q of this.gone) if (this.shown.has(q.pane)) write(q);
    if (i === 0 && warm) {
      // One quad of no size, so the shader is built during the loading screen.
      for (let k = 0; k < 4; k++) this.position.setXYZ(k, 0, -50, 0);
      i = 1;
    }
    for (const a of [this.position, this.roomUv, this.room, this.frame]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, i * 4 * a.itemSize);
      a.needsUpdate = true;
    }
    this.geometry.setDrawRange(0, i * 6);
    this.mesh.visible = i > 0;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
