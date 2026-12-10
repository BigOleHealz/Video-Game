import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CAYO_PILAR, CAYO_PILAR_ROADS, PILAR_RAMP_ROADS, STRIP_LANDS, AIRPORT_APRON_Z, AIRPORT_ISLAND, AIRPORT_ORIGIN, AIRPORT_RUNWAY, GATE_CROSSING, GATE_STAND, jetCenterPavement, jetStandMarkings, highwayMouth, INNER_SHOULDER, LANE_WIDTH, MEDIAN, ISLA_ROADS, bridgeBounds, bridgesOf, lawnEdges, lawnRects, CUL_DE_SAC_RADIUS, frameTurn, deckAt, deckStations, DOCK_LANDS, edgeOf, shoreEdges, SWIM_POOLS, basinInner, basinPolygon, type BlockLayout, type Bridge, type Land, type Road, type ShoreEdge } from '@game/shared';
import { hasTunnel, TUNNEL_CUTS, TUNNEL_MOUTH, APRON_CUT_LENGTH, AIRPORT_UNDERPASS_EAST } from '@game/shared';
import { isDockEdge } from './dock-plan';
import { apronConcrete, variedGrass } from './ground-variation';
import { laneAttribute, roadWearMaterial } from './road-wear';
import { isleParts, sandParts, shoreMaterial } from './beach-shore';


/**
 * GREYBOX for the slice while the building kit is made: plain massing boxes,
 * roads and sidewalks, merged into a handful of draw calls. It matches the
 * collision exactly. Replaced by kit-built PBR buildings before the slice ships.
 */
export function buildBlockGreybox(layout: BlockLayout): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const geometries: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];

  const add = (parts: THREE.BufferGeometry[], material: THREE.Material, shadows: boolean) => {
    if (!parts.length) return;
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    const mesh = new THREE.Mesh(merged, material);
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    group.add(mesh);
    geometries.push(merged);
    materials.push(material);
  };

  // Destructible buildings are drawn chunk by chunk by DestructionView.
  const buildings = layout.buildings.filter((b) => !b.destructible && !b.open).map((b) => new THREE.BoxGeometry(b.w, b.h, b.d).translate(b.x, b.h / 2, b.z));
  add(buildings, new THREE.MeshStandardNodeMaterial({ color: 0xb9b2a6, roughness: 0.85 }), true);

  const roads = layout.roads.map((r) => {
    const [span, mid] = [r.to - r.from, (r.from + r.to) / 2];
    return r.axis === 'ns'
      ? new THREE.PlaneGeometry(r.width, span).rotateX(-Math.PI / 2).translate(r.at, 0.005, mid)
      : new THREE.PlaneGeometry(span, r.width).rotateX(-Math.PI / 2).translate(mid, 0.006, r.at);
  });
  add(roads, new THREE.MeshStandardNodeMaterial({ color: 0x2b2c2e, roughness: 0.95 }), false);

  const walks = layout.roads.flatMap((r) => {
    const off = r.width / 2 + layout.sidewalk / 2;
    const [span, mid] = [r.to - r.from, (r.from + r.to) / 2];
    return [-1, 1].map((side) =>
      r.axis === 'ns'
        ? new THREE.PlaneGeometry(layout.sidewalk, span).rotateX(-Math.PI / 2).translate(r.at + side * off, 0.003, mid)
        : new THREE.PlaneGeometry(span, layout.sidewalk).rotateX(-Math.PI / 2).translate(mid, 0.004, r.at + side * off),
    );
  });
  add(walks, new THREE.MeshStandardNodeMaterial({ color: 0x9a968d, roughness: 0.9 }), false);

  return {
    group,
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

/** A flat rectangle on the ground with UVs in world metres, so tiled materials line up everywhere. */
function groundRect(x0: number, x1: number, z0: number, z1: number, y: number, bridges: readonly Bridge[] = []): THREE.BufferGeometry {
  const over = bridges.filter((k) => {
    const w = bridgeBounds(k);
    return x1 > w.west && x0 < w.east && z1 > w.north && z0 < w.south;
  });
  // Across more than one bridge (avenue 0 runs over both north-south ones): a piece for each, cut between them.
  if (over.length > 1) {
    const ns = over[0]!.axis === 'ns';
    const ends = over.map(bridgeBounds).map((w) => (ns ? [w.north, w.south] : [w.west, w.east]) as [number, number]).sort((a, c) => a[0] - c[0]);
    const cuts = ends.slice(1).map(([start], i) => (ends[i]![1] + start) / 2);
    const [lo, hi] = ns ? [z0, z1] : [x0, x1];
    const stops = [lo, ...cuts.filter((c) => c > lo && c < hi), hi];
    const pieces = stops.slice(1).map((e, i) => (ns ? groundRect(x0, x1, stops[i]!, e, y, bridges) : groundRect(stops[i]!, e, z0, z1, y, bridges)));
    const merged = mergeGeometries(pieces);
    for (const g of pieces) g.dispose();
    return merged;
  }
  const b = over[0];
  if (b) return b.axis === 'ew' ? turned(b, deckRect(b, z0, z1, -x1, -x0, y)) : deckRect(b, x0, x1, z0, z1, y);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([x0, -z1, x1, -z1, x1, -z0, x0, -z0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/** A flat polygon of ground (any simple outline) at height `y`, facing up, with UVs in world metres like groundRect's. */
function flatPolygon(poly: readonly (readonly [number, number])[], y: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(poly.flatMap(([x, z]) => [x, y, z]), 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(poly.flatMap(() => [0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(poly.flatMap(([x, z]) => [x, -z]), 2));
  // Ear-clipped, each face wound so its normal is up.
  const index: number[] = [];
  for (const face of THREE.ShapeUtils.triangulateShape(poly.map(([x, z]) => new THREE.Vector2(x, z)), [])) {
    const [a, b, c] = face as [number, number, number];
    const [pa, pb, pc] = [poly[a]!, poly[b]!, poly[c]!];
    const up = (pb[1] - pa[1]) * (pc[0] - pa[0]) - (pb[0] - pa[0]) * (pc[1] - pa[1]) > 0;
    index.push(...(up ? [a, b, c] : [a, c, b]));
  }
  g.setIndex(index);
  return g;
}

/**
 * A deck rectangle built in an east-west bridge's own frame (bridge.ts), turned onto the world: positions and normals
 * a quarter turn, UVs back to world metres like groundRect's.
 */
function turned(b: Bridge, g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(frameTurn(b)));
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i), -pos.getZ(i));
  return g;
}

/**
 * A ground rectangle over a raised bridge (in the bridge's own frame): cut at the deck's stations and lifted onto its profile (bridge.ts), so the
 * road, sidewalks and paint ride up the ramps and over the crest, and stop at the leaves' hinges. Off the bridge's
 * ends it stays at street level.
 */
function deckRect(b: Bridge, x0: number, x1: number, z0: number, z1: number, y: number): THREE.BufferGeometry {
  const zs = [z1, ...deckStations(b).filter((z) => z < z1 && z > z0), z0];
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  zs.forEach((z, i) => {
    const d = z <= b.south && z >= b.north ? deckAt(b, z)! : { h: 0, grade: 0 };
    const n = 1 / Math.hypot(1, d.grade);
    positions.push(x0, y + d.h, z, x1, y + d.h, z);
    normals.push(0, n, d.grade * n, 0, n, d.grade * n);
    uvs.push(x0, -z, x1, -z);
    // Not over the opening: the leaves carry their own deck (water/causeway.ts) and lift with it.
    if (i > 0 && !((zs[i - 1]! + z) / 2 < b.openSouth && (zs[i - 1]! + z) / 2 > b.openNorth)) {
      const k = (i - 1) * 2;
      // Same winding as groundRect: (x0, z1), (x1, z1), (x1, z0) faces up.
      index.push(k, k + 1, k + 3, k, k + 3, k + 2);
    }
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  return g;
}

/**
 * Streets for the kit-built block: asphalt roads, concrete sidewalks and open ground, and painted
 * markings (double yellow centre lines, white edge lines, stop lines and zebra crossings).
 * Flat, as the collision is; curbs are paint until terrain arrives.
 */
/** Planar UVs in metres (by face direction), so tiled textures keep their scale on long boxes. */
export function metreUvs(box: THREE.BufferGeometry): THREE.BufferGeometry {
  // An extrusion or a merged part may be non-indexed already (toNonIndexed on one only logs a warning).
  const g = box.index ? box.toNonIndexed() : box.clone();
  box.dispose();
  const pos = g.getAttribute('position');
  const nrm = g.getAttribute('normal');
  const uv = new Float32Array(pos.count * 2);
  for (let i = 0; i < pos.count; i++) {
    const [x, y, z] = [pos.getX(i), pos.getY(i), pos.getZ(i)];
    const [nx, ny] = [Math.abs(nrm.getX(i)), Math.abs(nrm.getY(i))];
    uv[i * 2] = ny > 0.5 ? x : nx > 0.5 ? z : x;
    uv[i * 2 + 1] = ny > 0.5 ? z : y;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}
/** Water level below the street, and the seawall's height above the street (a low wall you can see over). */
export const WATER_LEVEL = -0.9;
export const SEAWALL_TOP = 0.55;
/** Thickness of the seawall, outside the land's edge. */
export const SEAWALL_THICKNESS = 0.5;
/** The seawall's foot, on the seabed shelf (water/water.ts), so its whole face shows through the water. */
export const SEAWALL_FOOT = WATER_LEVEL - 2.6;

/**
 * The mainland's ground: sidewalk paving over the land, asphalt along each road's own span, paint,
 * and a concrete seawall round the edge. The bay itself is water/water.ts.
 */
export function buildStreets(
  layout: BlockLayout,
  materials: { asphalt: THREE.Material; sidewalk: THREE.Material; concrete: THREE.Material; sand: THREE.Material; grass: THREE.Material; seawall?: THREE.Material },
  /** The lawns and their edging, where the caller has them already (a part of the layout: the Strip's ground is built on its own). */
  given?: { rects: readonly (readonly [number, number, number, number])[]; edges: { x0: number; z0: number; x1: number; z1: number }[] },
  /**
   * Roads whose kerbs and paint go in `detail`, a group of their own, so the caller can draw them only near (Cayo
   * Pilar's: thousands of kerb stones and stripes cost their triangles from the spawn). Their paving stays in `group`.
   */
  detailOf?: (road: Road) => boolean,
): { group: THREE.Group; detail: THREE.Group; dispose(): void } {
  const lawnList = given?.rects ?? lawnRects(layout);
  const group = new THREE.Group();
  group.name = 'streets';
  const detail = new THREE.Group();
  detail.name = 'street-detail';
  const inDetail = detailOf ?? (() => false);
  // Over a bridge the road, sidewalks and paint ride its raised deck.
  const decks = bridgesOf(layout.lands);
  const rect = (x0: number, x1: number, z0: number, z1: number, y: number) => groundRect(x0, x1, z0, z1, y, decks);
  // A highway's run on land (the Isla Larga highway's mouth off avenue 32): the junction's fourth arm, so the avenue's
  // kerb, edge line and centre line stop at its edges and its corners are rounded like any street's.
  const mouths = (layout.highways ?? []).map(highwayMouth);
  const streets = [...layout.roads, ...mouths];
  const geometries: THREE.BufferGeometry[] = [];
  const add = (parts: THREE.BufferGeometry[], material: THREE.Material, name: string, into = group) => {
    // (The Strip's streets have no seawall: its blocks stand on North Point's isle, whose natural shore is cays-view.ts's.)
    if (!parts.length) return;
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    into.add(mesh);
  };
  // The decks on piles (DOCK_LANDS) are dock-view.ts's, not paving.
  // Pools sunk into a land (Palazzo Mare's and Casa Luma's on Lantern Point, the casino terrace's) are cut out of its
  // paving, so the basin under each shows.
  // The Mudshark Tunnel's open cuts (shared world/mudshark-tunnel.ts) are taken out of the ground the same way: its
  // trough and road (tunnel-view.ts) are down in them.
  const cuts = hasTunnel(layout.lands) ? TUNNEL_CUTS : [];
  // Far out on the Strip (x 4.6 km) the paving under a street or a lawn fights it for the depth buffer, so those are
  // cut out of its paving too.
  const paving = (l: Land): [number, number, number, number][] => {
    let rects: [number, number, number, number][] = [[l.west, l.east, l.north, l.south]];
    const inside = (k: { west: number; east: number; north: number; south: number }) => k.west >= l.west && k.east <= l.east && k.north >= l.north && k.south <= l.south;
    const holes: { west: number; east: number; north: number; south: number }[] = [...SWIM_POOLS.map((s) => s.pit).filter(inside), ...cuts];
    if (STRIP_LANDS.includes(l)) {
      for (const r of layout.roads) {
        const [w, e, n, so] = r.axis === 'ns' ? [r.at - r.width / 2, r.at + r.width / 2, Math.min(r.from, r.to), Math.max(r.from, r.to)] : [Math.min(r.from, r.to), Math.max(r.from, r.to), r.at - r.width / 2, r.at + r.width / 2];
        const [cw, ce, cn, cs] = [Math.max(w, l.west), Math.min(e, l.east), Math.max(n, l.north), Math.min(so, l.south)];
        if (ce - cw > 1e-3 && cs - cn > 1e-3) holes.push({ west: cw, east: ce, north: cn, south: cs });
      }
      // Its lawns too: a few centimetres over paving read as stripes from a few hundred metres off.
      for (const [w, n, e, so] of lawnList) if (w >= l.west && e <= l.east && n >= l.north && so <= l.south) holes.push({ west: w, east: e, north: n, south: so });
    }
    for (const p of holes) {
      rects = rects.flatMap(([w, e, n, s]): [number, number, number, number][] => {
        if (p.east <= w || p.west >= e || p.south <= n || p.north >= s) return [[w, e, n, s]];
        const [pw, pe, pn, ps] = [Math.max(w, p.west), Math.min(e, p.east), Math.max(n, p.north), Math.min(s, p.south)];
        return ([[w, pw, n, s], [pe, e, n, s], [pw, pe, n, pn], [pw, pe, ps, s]] as [number, number, number, number][]).filter(([a, b, c, d]) => b - a > 1e-3 && d - c > 1e-3);
      });
    }
    return rects;
  };
  // A natural island (an outline) is beach and grass, not paving; the airport island is grass round its runway and apron.
  // The tropical keys (an outline with a relief) are cays-view.ts's: hills, rock and scrub, not a flat lawn.
  const isles = layout.lands.filter((l) => l.outline && !l.relief);
  const airport = layout.lands.includes(AIRPORT_ISLAND);
  const paved = layout.lands.filter((l) => l.kind !== 'sand' && !l.outline && l !== AIRPORT_ISLAND && !DOCK_LANDS.includes(l));
  const grass = variedGrass(materials.grass);
  const apron = airport ? apronConcrete(materials.concrete) : null;
  if (apron) add(cutOut(airportApron(), cuts).map(([w, e, n, s]) => rect(w, e, n, s, 0.01)), apron, 'airport-apron');
  add([
    ...paved.flatMap(paving).map(([w, e, n, s]) => rect(w, e, n, s, 0.01)),
    // Isla Larga's sidewalks: a strip each side of its streets, over the grass.
    ...(isles.length ? ISLA_ROADS.flatMap((r) => islaSidewalks(r).map(([w, e, n, s]) => rect(w, e, n, s, 0.018))) : []),
    // ...and Cayo Pilar's, its ramp streets' included.
    ...(layout.lands.includes(CAYO_PILAR) ? [...CAYO_PILAR_ROADS, ...PILAR_RAMP_ROADS].flatMap((r) => islaSidewalks(r).map(([w, e, n, s]) => rect(w, e, n, s, 0.018))) : []),
  ], materials.sidewalk, 'sidewalk');
  // Beaches: sand, and the slope walkers wade down into the water (beach-shore.ts).
  const sands = layout.lands.filter((l) => l.kind === 'sand');
  // A moat cut into an isle (Fort Boomer's) leaves a hole in its grass for fort-view.ts's banks and water; the grass
  // inside the moat (the berm and the parade ground) is drawn here with the rest, under the walls.
  const isleGround = isles.map((l) => isleParts(l, l.basin ? [basinPolygon(l.basin, l.basin.outer)] : []));
  const ringed = isles.flatMap((l) => (l.basin ? [flatPolygon(basinInner(l.basin), 0.015)] : []));
  const shore = sands.length || isles.length ? shoreMaterial(materials.sand) : null;
  if (shore) add([...sandParts(layout.lands), ...isleGround.flatMap((g) => g.sand)], shore, 'sand');
  const wild = [...isleGround.flatMap((g) => g.grass), ...ringed, ...(airport ? cutOut(airportGrass(), cuts).map(([w, e, n, so]) => rect(w, e, n, so, 0.01)) : [])];
  if (wild.length) add(wild, grass, 'island-grass');
  // Straight runs carry their lane coordinates for the wear (road-wear.ts); fills, circles and aprons don't.
  const asphalt = roadWearMaterial(materials.asphalt);
  add([
    // A cul-de-sac's straight part stops at its circle's centre, so its corners don't poke out past the circle.
    ...layout.roads.map((r) => {
      const from = r.culDeSac === 'from' ? r.from + CUL_DE_SAC_RADIUS : r.from;
      const to = r.culDeSac === 'to' ? r.to - CUL_DE_SAC_RADIUS : r.to;
      return laneAttribute(r.axis === 'ns' ? rect(r.at - r.width / 2, r.at + r.width / 2, from, to, 0.02) : rect(from, to, r.at - r.width / 2, r.at + r.width / 2, 0.021), r);
    }),
    ...[
      ...layout.roads.flatMap((r) => (r.culDeSac ? [turningCircle(r)] : [])),
      ...cornerFills(streets, layout.lands.filter((l) => l.kind === 'bridge')),
      ...(airport ? airportPavement().map(([w, e, n, s]) => rect(w, e, n, s, 0.022)) : []),
      // A highway's run on land, up to the seawall mouth where its viaduct (highway-view.ts) takes over.
      ...mouths.map((h) => rect(h.from, h.to, h.at - h.width / 2, h.at + h.width / 2, 0.021)),
    ].map((g) => laneAttribute(g, null)),
  ], asphalt, 'roads');
  // Lawns on the open ground (ground-zones.ts), a few centimetres proud of the paving, inside a low concrete edging.
  const lawns = lawnList;
  if (lawns.length) add(lawns.map(([w, n, e, so]) => rect(w, e, n, so, LAWN_TOP)), grass, 'lawns');
  const edging = (given?.edges ?? lawnEdges(layout)).map((e) =>
    e.z0 === e.z1 ? slab(e.x0 - EDGING / 2, e.x1 + EDGING / 2, e.z0 - EDGING / 2, e.z0 + EDGING / 2, -0.02, LAWN_TOP + 0.04) : slab(e.x0 - EDGING / 2, e.x0 + EDGING / 2, e.z0 - EDGING / 2, e.z1 + EDGING / 2, -0.02, LAWN_TOP + 0.04),
  );
  // Kerb stones along every road edge (dropped at the crossings), a concrete gutter at their foot, and the lawn edging.
  const kerbBridges = layout.lands.filter((l) => l.kind === 'bridge');
  const openings = cuts.length ? [TUNNEL_MOUTH] : [];
  add([...kerbParts(streets, kerbBridges, openings, (r) => !inDetail(r)), ...edging], materials.concrete, 'kerbs');
  add(kerbParts(streets, kerbBridges, openings, inDetail), materials.concrete, 'kerbs', detail);
  // Seawall: a concrete wall just outside the land's edge, from below the water up to a low parapet.
  const t = SEAWALL_THICKNESS;
  const wall = (x0: number, x1: number, z0: number, z1: number) => new THREE.BoxGeometry(x1 - x0, SEAWALL_TOP - SEAWALL_FOOT, z1 - z0).translate((x0 + x1) / 2, (SEAWALL_TOP + SEAWALL_FOOT) / 2, (z0 + z1) / 2);
  // Along every shore, not where one land carries on into the next (the causeway's ends, the beach),
  // and not along a bridge, whose own deck and parapets stand over open water (water/causeway.ts).
  const bridges = layout.lands.filter((l) => l.kind === 'bridge');
  const alongBridge = (e: ShoreEdge) => bridges.some((l) => (e.axis === 'z' ? (e.at === l.west || e.at === l.east) && e.from >= l.north && e.to <= l.south : (e.at === l.north || e.at === l.south) && e.from >= l.west && e.to <= l.east));
  const walls = shoreEdges(layout.lands).filter((e) => !alongBridge(e) && !sands.some((l) => edgeOf(e, l)) && !isDockEdge(e, DOCK_LANDS)).map((e) => {
    const [a0, a1] = [e.from - t, e.to + t];
    const [b0, b1] = e.out > 0 ? [e.at, e.at + t] : [e.at - t, e.at];
    return e.axis === 'x' ? wall(a0, a1, b0, b1) : wall(b0, b1, a0, a1);
  });
  // A coping along the top: a slightly wider, heavier stone that reads as a finished edge, not a box.
  const coping = shoreEdges(layout.lands).filter((e) => !alongBridge(e) && !sands.some((l) => edgeOf(e, l)) && !isDockEdge(e, DOCK_LANDS)).map((e) => {
    const [a0, a1] = [e.from - t - COPING_LIP, e.to + t + COPING_LIP];
    const [b0, b1] = e.out > 0 ? [e.at - COPING_LIP, e.at + t + COPING_LIP] : [e.at - t - COPING_LIP, e.at + COPING_LIP];
    return e.axis === 'x' ? slab(a0, a1, b0, b1, SEAWALL_TOP - 0.02, SEAWALL_TOP + COPING_HEIGHT) : slab(b0, b1, a0, a1, SEAWALL_TOP - 0.02, SEAWALL_TOP + COPING_HEIGHT);
  });
  // Its own material where given: the concrete with the splash band, barnacles and algae below the waterline.
  add([...walls.map(metreUvs), ...coping], materials.seawall ?? materials.concrete, 'seawall');

  // Paint: per-vertex colour so white and yellow share one draw call.
  const mainPaint: THREE.BufferGeometry[] = [];
  const detailPaint: THREE.BufferGeometry[] = [];
  let paint = mainPaint;
  const white = new THREE.Color(0xe8e6df);
  const yellow = new THREE.Color(0xe0b13a);
  const stripe = (a0: number, a1: number, b0: number, b1: number, axis: 'ns' | 'ew', c: THREE.Color) => {
    const g = axis === 'ns' ? rect(b0, b1, a0, a1, 0.03) : rect(a0, a1, b0, b1, 0.03);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => c.toArray()).flat(), 3));
    paint.push(g);
  };
  for (const road of layout.roads) {
    paint = inDetail(road) ? detailPaint : mainPaint;
    // Crossing roads' spans, overlapping ones merged (the highway's mouth is wider than the street on its line).
    const cross = streets
      .filter((r) => r.axis !== road.axis && road.at >= r.from - 0.01 && road.at <= r.to + 0.01)
      .map((r) => [r.at - r.width / 2, r.at + r.width / 2] as [number, number])
      .sort((a, b) => a[0] - b[0])
      .reduce<[number, number][]>((out, c) => {
        const last = out.at(-1);
        if (last && c[0] <= last[1]) last[1] = Math.max(last[1], c[1]);
        else out.push([...c]);
        return out;
      }, []);
    // Runs of road between intersections.
    const runs: [number, number][] = [];
    let from = road.from;
    for (const [a, b] of cross) {
      if (b <= road.from || a >= road.to) continue;
      runs.push([from, Math.max(from, a)]);
      from = Math.min(road.to, b);
    }
    runs.push([from, road.to]);
    const half = road.width / 2;
    for (const [a0, a1] of runs) {
      if (a1 - a0 < 4) continue;
      // Lines stop at the crosswalks, and short of a cul-de-sac's turning circle.
      const s0 = a0 + (a0 > road.from ? 3.5 : road.culDeSac === 'from' ? CUL_DE_SAC_MOUTH : 0);
      const s1 = a1 - (a1 < road.to ? 3.5 : road.culDeSac === 'to' ? CUL_DE_SAC_MOUTH : 0);
      if (s1 - s0 < 1) continue;
      for (const off of [-0.18, 0.08]) stripe(s0, s1, road.at + off, road.at + off + 0.1, road.axis, yellow);
      for (const side of [-1, 1]) stripe(s0, s1, road.at + side * (half - 0.45) - 0.06, road.at + side * (half - 0.45) + 0.06, road.axis, white);
      // Zebra crossing and a stop line at each intersection end of the run.
      for (const [end, dir] of [[a0, 1], [a1, -1]] as const) {
        if (end <= road.from || end >= road.to) continue;
        for (let k = 0; k < 8; k++) {
          const b = road.at - half + 0.5 + k * ((road.width - 1) / 8);
          stripe(Math.min(end + dir * 0.6, end + dir * 3.0), Math.max(end + dir * 0.6, end + dir * 3.0), b, b + 0.55, road.axis, white);
        }
        // Stop line across the inbound half only. Traffic keeps right: heading away from this end's crossing (-dir along
        // the axis) its lane is on the +across side for a north-south road and the -across side for an east-west one.
        const side = inboundSide(road.axis, dir);
        const inbound = side < 0 ? [road.at - half + 0.3, road.at - 0.3] : [road.at + 0.3, road.at + half - 0.3];
        stripe(Math.min(end + dir * 3.3, end + dir * 3.7), Math.max(end + dir * 3.3, end + dir * 3.7), inbound[0]!, inbound[1]!, road.axis, white);
        // A straight-ahead arrow in the inbound lane, back from the stop line, on runs long enough to have one (not on a deck).
        if (a1 - a0 >= LANE_ARROW.minRun) {
          const tip = end + dir * (3.7 + LANE_ARROW.back);
          const lane = road.at + side * (road.laneOffset ?? half / 2);
          const onDeck = decks.some((k) => {
            const w = bridgeBounds(k);
            const [x, z] = road.axis === 'ns' ? [lane, tip] : [tip, lane];
            return x > w.west - 2 && x < w.east + 2 && z > w.north - 8 && z < w.south + 8;
          });
          if (!onDeck) paint.push(laneArrow(road.axis, lane, tip, (-dir as 1 | -1), white));
        }
      }
    }
  }
  paint = mainPaint;
  // A highway's mouth: its lines (highway-view.ts paints them on the viaduct) carried back from the seawall to the
  // junction, and a stop line across the inbound carriageway short of the median's crash cushion.
  for (const h of mouths) {
    const lane0 = MEDIAN / 2 + INNER_SHOULDER;
    const edge = lane0 + 2 * LANE_WIDTH;
    const ns = streets.filter((r) => r.axis === 'ns' && h.from <= r.at + r.width / 2 && h.to > r.at + r.width / 2);
    const start = Math.max(h.from, ...ns.map((r) => r.at + r.width / 2));
    const stop = start + HIGHWAY_STOP_LINE;
    for (const side of [-1, 1]) {
      // The westbound (inbound, north) side's lines start at its stop line; the eastbound side's at the junction.
      const from = side < 0 ? stop + 0.4 : start + 0.6;
      stripe(from, h.to, h.at + side * (lane0 - 0.075) - 0.075, h.at + side * (lane0 - 0.075) + 0.075, 'ew', yellow);
      stripe(from, h.to, h.at + side * (edge + 0.075) - 0.075, h.at + side * (edge + 0.075) + 0.075, 'ew', white);
    }
    stripe(stop, stop + 0.4, h.at - edge - 0.15, h.at - lane0 + 0.15, 'ew', white);
  }
  if (airport) for (const [w, e, n, so] of airportMarkings()) stripe(w, e, n, so, 'ew', white);
  if (airport) for (const [w, e, n, so] of gateCrossingStripes()) stripe(w, e, n, so, 'ew', white);
  if (airport) for (const [w, e, n, so] of jetStandMarkings()) stripe(w, e, n, so, 'ew', yellow);
  // Paint and asphalt sit a centimetre or two over the ground; polygon offset keeps them from flickering far away.
  const paintMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  add(mainPaint, paintMaterial, 'road-paint');
  add(detailPaint, paintMaterial, 'road-paint', detail);

  return {
    group,
    detail,
    dispose() {
      for (const g of geometries) g.dispose();
      paintMaterial.dispose();
      asphalt.dispose();
      grass.dispose();
      apron?.dispose();
      shore?.dispose();
    },
  };
}

type Rect = [west: number, east: number, north: number, south: number];

/**
 * A straight-ahead lane arrow (US style, stretched along the lane so it reads from a driver's low view): `tip` is where
 * its head points, `dir` the way traffic runs along the road's axis there.
 */
export const LANE_ARROW = { length: 5.4, head: 1.8, headWidth: 0.9, shaft: 0.2, back: 5, minRun: 20 } as const;

/** Which side of the centre line (+1 or -1 across) the lane that traffic uses to approach a run's end sits on: `dir` is +1 at a run's start (traffic heads -along), -1 at its end. */
export function inboundSide(axis: 'ns' | 'ew', dir: 1 | -1): 1 | -1 {
  return axis === 'ns' ? dir : (-dir as 1 | -1);
}

export function laneArrow(axis: 'ns' | 'ew', across: number, tip: number, dir: 1 | -1, c: THREE.Color): THREE.BufferGeometry {
  const A = LANE_ARROW;
  const base = tip - dir * A.head;
  const tail = tip - dir * A.length;
  const hw = A.shaft / 2;
  // [along, across] outline: shaft quad then head triangle.
  const pts: [number, number][] = [
    [tail, across - hw], [base, across - hw], [base, across + hw], [tail, across + hw],
    [base, across - A.headWidth / 2], [tip, across], [base, across + A.headWidth / 2],
  ];
  const pos: number[] = [];
  const uv: number[] = [];
  for (const [a, b] of pts) {
    const [x, z] = axis === 'ns' ? [b, a] : [a, b];
    pos.push(x, 0.031, z);
    uv.push(x, -z);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(pts.flatMap(() => [0, 1, 0]), 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setAttribute('color', new THREE.Float32BufferAttribute(pts.flatMap(() => c.toArray()), 3));
  // Wind every triangle to face up whichever way the arrow points.
  const tris = [[0, 1, 2], [0, 2, 3], [4, 5, 6]];
  const idx: number[] = [];
  for (const [i, j, k] of tris) {
    const [ax, , az] = pos.slice(i! * 3, i! * 3 + 3), [bx, , bz] = pos.slice(j! * 3, j! * 3 + 3), [cx, , cz] = pos.slice(k! * 3, k! * 3 + 3);
    const up = (bz! - az!) * (cx! - ax!) - (bx! - ax!) * (cz! - az!);
    idx.push(...(up > 0 ? [i!, j!, k!] : [i!, k!, j!]));
  }
  g.setIndex(idx);
  return g;
}

/** How far the stop line on a highway's mouth stands back from the junction (m): clear of the median's crash cushion. */
const HIGHWAY_STOP_LINE = 0.8;

/** A sidewalk each side of one of Isla Larga's streets (3 m wide, out to the road's ends). */
function islaSidewalks(r: Road): Rect[] {
  const [a, b] = [r.at - r.width / 2, r.at + r.width / 2];
  const W = 3;
  return r.axis === 'ew' ? [[r.from, r.to, a - W, a], [r.from, r.to, b, b + W]] : [[a - W, a, r.from, r.to], [b, b + W, r.from, r.to]];
}

/** The airport's runway, the two taxiways from the apron road down to it, the jet centre's apron and link south of it, and the terminal's gate stand (last). */
const TAXIWAYS = [AIRPORT_ORIGIN.x + 140, AIRPORT_ORIGIN.x + 450] as const;
const TAXI_WIDTH = 18;
export function airportPavement(): Rect[] {
  const R = AIRPORT_RUNWAY;
  const [n, s] = [R.z - R.width / 2, R.z + R.width / 2];
  return [[R.west, R.east, n, s], ...TAXIWAYS.map((x): Rect => [x - TAXI_WIDTH / 2, x + TAXI_WIDTH / 2, AIRPORT_APRON_Z, n]), ...jetCenterPavement().map((r): Rect => [...r]), [GATE_STAND.west, GATE_STAND.east, GATE_STAND.north, GATE_STAND.south]];
}

/** The taxiways' centre lines (x) and width (m), for the lights along their edges (airport-view.ts). */
export const AIRPORT_TAXIWAYS = { xs: TAXIWAYS, width: TAXI_WIDTH } as const;

/**
 * The apron: concrete between the island's north edge and the apron road, under the terminal and the hangars. West of
 * the apron road's underpass (shared mudshark-tunnel.ts APRON_UNDERPASS), where the road now runs underground, it
 * carries on south over the road's old line to the runway's edge, so aircraft taxi from the hangars on concrete.
 */
export function airportApron(): Rect[] {
  const split = AIRPORT_UNDERPASS_EAST - APRON_CUT_LENGTH;
  const [w, e, n] = [AIRPORT_ISLAND.west + 20, AIRPORT_ISLAND.east - 10, AIRPORT_ISLAND.north + 3];
  return [[w, split, n, AIRPORT_RUNWAY.z - AIRPORT_RUNWAY.width / 2], [split, e, n, AIRPORT_APRON_Z - 5]];
}

/** The airport island's grass: all of it but the apron (side by side, not overlapping, so they can't flicker). */
export function airportGrass(): Rect[] {
  const L = AIRPORT_ISLAND;
  return cutOut([[L.west, L.east, L.north, L.south]], airportApron().map(([west, east, north, south]) => ({ west, east, north, south })));
}

/** The zebra crossing from the terminal's airside doors over the apron road to the gate stand: bars along the road. */
export function gateCrossingStripes(): Rect[] {
  const C = GATE_CROSSING;
  const out: Rect[] = [];
  for (let z = C.north + 0.5; z + 0.55 <= C.south - 0.4; z += 1.1) out.push([C.x - C.width / 2, C.x + C.width / 2, z, z + 0.55]);
  return out;
}

/** The airport island's grass: all of it but the apron (side by side, not overlapping, so they can't flicker). */
/** Runway paint (ICAO): edge lines, a dashed centre line, and threshold "piano keys" at both ends. */
export function airportMarkings(): Rect[] {
  const R = AIRPORT_RUNWAY;
  const [n, s] = [R.z - R.width / 2, R.z + R.width / 2];
  const out: Rect[] = [[R.west + 1, R.east - 1, n + 1, n + 1.9], [R.west + 1, R.east - 1, s - 1.9, s - 1]];
  // Centre line: 30 m dashes with 20 m gaps, between the thresholds.
  for (let x = R.west + 40; x + 30 <= R.east - 40; x += 50) out.push([x, x + 30, R.z - 0.45, R.z + 0.45]);
  // Thresholds: 12 keys, 1.8 m wide and 30 m long, across the runway at each end.
  for (const [x0, x1] of [[R.west + 6, R.west + 36], [R.east - 36, R.east - 6]] as const) {
    for (let k = 0; k < 12; k++) {
      const z = n + 3 + k * ((R.width - 6) / 12) + 0.6;
      out.push([x0, x1, z, z + 1.8]);
    }
  }
  return out;
}

/** Lawn surface height, and the concrete edging strip round each lawn. */
const LAWN_TOP = 0.03;
const EDGING = 0.14;
/** The seawall's coping: how far it overhangs each face, and its height over the wall's top. */
const COPING_LIP = 0.06;
const COPING_HEIGHT = 0.08;

/** Kerb stone: width (on the pavement side of the road's edge) and height over the street; lower where a crosswalk meets it. */
export const KERB_WIDTH = 0.25;
export const KERB_HEIGHT = 0.11;
const KERB_DROPPED = 0.035;
/** The concrete gutter at the kerb's foot, on the road side. */
const GUTTER_WIDTH = 0.4;
/** How far the dropped kerb runs from a crossing road's edge: past the crosswalk (paint at 0.6..3.0 m). */
const DROP_RUN = 3.4;
/** Kerb corners at crossings are rounded to this radius (m): tight enough to keep the signal masts, 0.7 m in, on the pavement. */
export const CORNER_RADIUS = 1.8;

/** Where a corner's curve stands, in a north-south road's frame: [x, z] of point `phi` (0 at the crossing road's kerb, π/2 at this road's). */
function cornerPoint(road: Road, side: -1 | 1, t0: number, dir: 1 | -1, phi: number, r: number): [number, number] {
  const edge = road.at + side * (road.width / 2);
  const cx = edge + side * CORNER_RADIUS;
  const cz = t0 + dir * CORNER_RADIUS;
  return [cx - side * Math.sin(phi) * r, cz - dir * Math.cos(phi) * r];
}

const CORNER_STEPS = 6;

/** The kerb (and gutter) round one corner where a north-south road meets a crossing road: a quarter circle. */
function cornerKerb(road: Road, side: -1 | 1, t0: number, dir: 1 | -1): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  const edge = road.at + side * (road.width / 2);
  const [cx, cz] = [edge + side * CORNER_RADIUS, t0 + dir * CORNER_RADIUS];
  for (let i = 0; i < CORNER_STEPS; i++) {
    const phi = ((i + 0.5) / CORNER_STEPS) * (Math.PI / 2);
    const [kx, kz] = cornerPoint(road, side, t0, dir, phi, CORNER_RADIUS - KERB_WIDTH / 2);
    const [gx, gz] = cornerPoint(road, side, t0, dir, phi, CORNER_RADIUS + GUTTER_WIDTH / 2);
    const mid = Math.atan2(kz - cz, kx - cx);
    const step = Math.PI / 2 / CORNER_STEPS;
    out.push(metreUvs(new THREE.BoxGeometry(KERB_WIDTH, KERB_DROPPED + 0.02, CORNER_RADIUS * step + 0.03).rotateY(-mid).translate(kx, (KERB_DROPPED - 0.02) / 2, kz)));
    out.push(metreUvs(new THREE.BoxGeometry(GUTTER_WIDTH, 0.026, (CORNER_RADIUS + GUTTER_WIDTH) * step + 0.03).rotateY(-mid).translate(gx, 0.013, gz)));
  }
  return out;
}

/** Asphalt filling each rounded corner, between the square corner the roads leave and the kerb's curve. */
export function cornerFills(roads: readonly Road[], bridges: readonly Land[]): THREE.BufferGeometry[] {
  const out: THREE.BufferGeometry[] = [];
  for (const road of roads) {
    if (road.axis !== 'ns') continue;
    const overBridge = bridges.filter((l) => road.at > l.west && road.at < l.east).map((l) => [l.north, l.south] as const);
    for (const side of [-1, 1] as const) {
      const edge = road.at + side * (road.width / 2);
      for (const o of roads) {
        if (o.axis === road.axis || !(o.at > road.from && o.at < road.to && road.at >= o.from && road.at <= o.to)) continue;
        if (!(side < 0 ? o.from < edge - 0.01 : o.to > edge + 0.01)) continue;
        for (const [t0, dir] of [[o.at - o.width / 2, -1], [o.at + o.width / 2, 1]] as const) {
          // Only where this road carries on past the crossing on that side, and not on a bridge.
          if (dir < 0 ? t0 - CORNER_RADIUS < road.from : t0 + CORNER_RADIUS > road.to) continue;
          if (overBridge.some(([a, b]) => t0 > a - CORNER_RADIUS && t0 < b + CORNER_RADIUS)) continue;
          const pos: number[] = [];
          for (let i = 0; i < CORNER_STEPS; i++) {
            const [ax, az] = cornerPoint(road, side, t0, dir, (i / CORNER_STEPS) * (Math.PI / 2), CORNER_RADIUS);
            const [bx, bz] = cornerPoint(road, side, t0, dir, ((i + 1) / CORNER_STEPS) * (Math.PI / 2), CORNER_RADIUS);
            pos.push(edge, 0.02, t0, ax, 0.02, az, bx, 0.02, bz);
          }
          const g = new THREE.BufferGeometry();
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          // Facing up whichever way round the fan winds.
          for (let k = 0; k < pos.length; k += 9) {
            const cross = (pos[k + 3]! - pos[k]!) * (pos[k + 8]! - pos[k + 2]!) - (pos[k + 5]! - pos[k + 2]!) * (pos[k + 6]! - pos[k]!);
            if (cross > 0) for (const c of [0, 1, 2]) [pos[k + 3 + c], pos[k + 6 + c]] = [pos[k + 6 + c]!, pos[k + 3 + c]!];
          }
          g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
          g.setAttribute('normal', new THREE.Float32BufferAttribute(pos.map((_, k) => (k % 3 === 1 ? 1 : 0)), 3));
          g.setAttribute('uv', new THREE.Float32BufferAttribute(pos.flatMap((v, k) => (k % 3 === 0 ? [v, -pos[k + 2]!] : [])), 2));
          // Indexed like the road rectangles it merges with.
          g.setIndex(Array.from({ length: pos.length / 3 }, (_, k) => k));
          out.push(g);
        }
      }
    }
  }
  return out;
}

/** From a cul-de-sac road's end to where its edges meet the turning circle. */
const CUL_DE_SAC_MOUTH = CUL_DE_SAC_RADIUS + Math.sqrt(CUL_DE_SAC_RADIUS ** 2 - 25) + 0.5;

/** Centre of a cul-de-sac road's turning circle: [x, z]. */
function circleCentre(r: Road): [number, number] {
  const t = r.culDeSac === 'from' ? r.from + CUL_DE_SAC_RADIUS : r.to - CUL_DE_SAC_RADIUS;
  return r.axis === 'ns' ? [r.at, t] : [t, r.at];
}

/** A cul-de-sac's asphalt disc, UVs in world metres like groundRect's. */
function turningCircle(r: Road): THREE.BufferGeometry {
  const [cx, cz] = circleCentre(r);
  const g = new THREE.CircleGeometry(CUL_DE_SAC_RADIUS, 40).rotateX(-Math.PI / 2).translate(cx, r.axis === 'ns' ? 0.02 : 0.021, cz);
  const pos = g.getAttribute('position');
  const uv = g.getAttribute('uv');
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i), -pos.getZ(i));
  return g;
}

/** A box from (x0, z0) to (x1, z1) on the ground, `h` tall, with metre UVs. */
function slab(x0: number, x1: number, z0: number, z1: number, y0: number, y1: number): THREE.BufferGeometry {
  return metreUvs(new THREE.BoxGeometry(Math.abs(x1 - x0), y1 - y0, Math.abs(z1 - z0)).translate((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2));
}

/** [from, to] along the road with every gap cut out. */
function subtract(from: number, to: number, gaps: readonly (readonly [number, number])[]): [number, number][] {
  let spans: [number, number][] = [[from, to]];
  for (const [a, b] of gaps) {
    spans = spans.flatMap(([s, e]): [number, number][] => (b <= s || a >= e ? [[s, e]] : [...(a > s ? [[s, a] as [number, number]] : []), ...(b < e ? [[b, e] as [number, number]] : [])]));
  }
  return spans.filter(([s, e]) => e - s > 0.05);
}

/**
 * Kerbs and gutters for every road: along each edge, broken where a crossing road opens on that side (a T-junction's
 * far side runs on unbroken), dropped to a low lip for the crosswalk at each crossing, round the back of each
 * cul-de-sac, and not over a bridge (water/causeway.ts draws its parapets). Exported for tests.
 */
export function kerbParts(roads: readonly Road[], bridges: readonly Land[], openings: readonly { west: number; east: number; north: number; south: number }[] = [], kerbed: (road: Road) => boolean = () => true): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const R = CUL_DE_SAC_RADIUS;
  // (Every road still drops the others' kerbs where it crosses them, kerbed or not.)
  for (const road of roads) {
    if (!kerbed(road)) continue;
    const half = road.width / 2;
    const mouth = Math.sqrt(R * R - half * half);
    const overBridge = bridges
      .filter((l) => (road.axis === 'ns' ? road.at > l.west && road.at < l.east : road.at > l.north && road.at < l.south))
      .map((l) => (road.axis === 'ns' ? [l.north, l.south] as const : [l.west, l.east] as const));
    for (const side of [-1, 1] as const) {
      const edge = road.at + side * half;
      const crossings = roads
        .filter((o) => o.axis !== road.axis && o.at > road.from && o.at < road.to && road.at >= o.from && road.at <= o.to)
        // Opens on this side: the crossing road carries on past this edge.
        .filter((o) => (side < 0 ? o.from < edge - 0.01 : o.to > edge + 0.01))
        .map((o) => [o.at - o.width / 2, o.at + o.width / 2] as const);
      const from = road.culDeSac === 'from' ? road.from + R + mouth : road.from;
      const to = road.culDeSac === 'to' ? road.to - R - mouth : road.to;
      // Nor across an opening that this edge runs through (the Mudshark Tunnel's mouth off avenue 32).
      const opened = openings
        .filter((o) => (road.axis === 'ns' ? edge >= o.west && edge <= o.east : edge >= o.north && edge <= o.south))
        .map((o) => (road.axis === 'ns' ? [o.north, o.south] as const : [o.west, o.east] as const));
      for (const [s0, e0] of subtract(from, to, [...crossings, ...overBridge, ...opened])) {
        // Dropped where the span starts or ends at a crossing, and rounded into the crossing road's kerb there.
        const dropS = crossings.some(([, b]) => Math.abs(b - s0) < 1e-6);
        const dropE = crossings.some(([a]) => Math.abs(a - e0) < 1e-6);
        const s = s0 + (dropS ? CORNER_RADIUS : 0);
        const e = e0 - (dropE ? CORNER_RADIUS : 0);
        if (e <= s) continue;
        const pieces: [number, number, number][] = [];
        const s1 = dropS ? Math.min(e, s0 + DROP_RUN) : s;
        const e1 = dropE ? Math.max(s1, e0 - DROP_RUN) : e;
        if (s1 > s) pieces.push([s, s1, KERB_DROPPED]);
        if (e1 > s1) pieces.push([s1, e1, KERB_HEIGHT]);
        if (e > e1) pieces.push([e1, e, KERB_DROPPED]);
        const [k0, k1] = side < 0 ? [edge - KERB_WIDTH, edge] : [edge, edge + KERB_WIDTH];
        const [g0, g1] = side < 0 ? [edge, edge + GUTTER_WIDTH] : [edge - GUTTER_WIDTH, edge];
        for (const [a, b, h] of pieces) {
          parts.push(road.axis === 'ns' ? slab(k0, k1, a, b, -0.02, h) : slab(a, b, k0, k1, -0.02, h));
        }
        parts.push(road.axis === 'ns' ? slab(g0, g1, s, e, 0, 0.026) : slab(s, e, g0, g1, 0, 0.026));
        // Each corner is shared with a crossing road's span: the north-south road draws its curve.
        if (road.axis === 'ns') {
          if (dropS) parts.push(...cornerKerb(road, side, s0, 1));
          if (dropE) parts.push(...cornerKerb(road, side, e0, -1));
        }
      }
    }
    if (road.culDeSac) {
      // Round the back of the circle, from one edge round to the other.
      const [cx, cz] = circleCentre(road);
      const open = Math.asin(half / R);
      // The direction back up the road, as an angle in the ground plane.
      const inward = road.axis === 'ns' ? (road.culDeSac === 'from' ? Math.PI / 2 : -Math.PI / 2) : road.culDeSac === 'from' ? 0 : Math.PI;
      const steps = 28;
      for (let i = 0; i < steps; i++) {
        const a0 = inward + open + ((Math.PI * 2 - 2 * open) * i) / steps;
        const a1 = inward + open + ((Math.PI * 2 - 2 * open) * (i + 1)) / steps;
        const mid = (a0 + a1) / 2;
        const len = (R + KERB_WIDTH) * (a1 - a0) + 0.02;
        const at = (r: number) => [cx + Math.cos(mid) * r, cz + Math.sin(mid) * r] as const;
        const [kx, kz] = at(R + KERB_WIDTH / 2);
        const [gx, gz] = at(R - GUTTER_WIDTH / 2);
        // The box's width (local X) turns to point at the centre, so its length runs along the circle.
        parts.push(metreUvs(new THREE.BoxGeometry(KERB_WIDTH, KERB_HEIGHT + 0.02, len).rotateY(-mid).translate(kx, (KERB_HEIGHT - 0.02) / 2, kz)));
        parts.push(metreUvs(new THREE.BoxGeometry(GUTTER_WIDTH, 0.026, R * (a1 - a0) + 0.02).rotateY(-mid).translate(gx, 0.013, gz)));
      }
    }
  }
  return parts;
}

/** Rectangles [west, east, north, south] with holes taken out of them, as rectangles side by side. */
export function cutOut(rects: readonly [number, number, number, number][], holes: readonly { west: number; east: number; north: number; south: number }[]): [number, number, number, number][] {
  let out = [...rects];
  for (const p of holes) {
    out = out.flatMap(([w, e, n, s]): [number, number, number, number][] => {
      if (p.east <= w || p.west >= e || p.south <= n || p.north >= s) return [[w, e, n, s]];
      const [pw, pe, pn, ps] = [Math.max(w, p.west), Math.min(e, p.east), Math.max(n, p.north), Math.min(s, p.south)];
      return ([[w, pw, n, s], [pe, e, n, s], [pw, pe, n, pn], [pw, pe, ps, s]] as [number, number, number, number][]).filter(([a, b, c, d]) => b - a > 1e-3 && d - c > 1e-3);
    });
  }
  return out;
}
