import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { bridgesOf, CUL_DE_SAC_RADIUS, deckAt, deckStations, EAST_QUAY, edgeOf, shoreEdges, type BlockLayout, type Bridge, type Land, type Road, type ShoreEdge } from '@game/shared';
import { isDockEdge } from './dock-plan';
import { sandParts, shoreMaterial } from './beach-shore';
import { lawnEdges, lawnRects } from './ground-zones';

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
  const b = bridges.find((k) => x1 > k.x - k.width / 2 && x0 < k.x + k.width / 2 && z1 > k.north && z0 < k.south);
  if (b) return deckRect(b, x0, x1, z0, z1, y);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([x0, -z1, x1, -z1, x1, -z0, x0, -z0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/**
 * A ground rectangle over a raised bridge: cut at the deck's stations and lifted onto its profile (bridge.ts), so the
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
  const g = box.toNonIndexed();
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
const SEAWALL_FOOT = WATER_LEVEL - 2.6;

/**
 * The mainland's ground: sidewalk paving over the land, asphalt along each road's own span, paint,
 * and a concrete seawall round the edge. The bay itself is water/water.ts.
 */
export function buildStreets(layout: BlockLayout, materials: { asphalt: THREE.Material; sidewalk: THREE.Material; concrete: THREE.Material; sand: THREE.Material; grass: THREE.Material }): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'streets';
  // Over a bridge the road, sidewalks and paint ride its raised deck.
  const decks = bridgesOf(layout.lands);
  const rect = (x0: number, x1: number, z0: number, z1: number, y: number) => groundRect(x0, x1, z0, z1, y, decks);
  const geometries: THREE.BufferGeometry[] = [];
  const add = (parts: THREE.BufferGeometry[], material: THREE.Material, name: string) => {
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    geometries.push(merged);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  // The East Quay's decking is dock-view.ts's, not paving.
  add(layout.lands.filter((l) => l.kind !== 'sand' && !EAST_QUAY.includes(l)).map((l) => rect(l.west, l.east, l.north, l.south, 0.01)), materials.sidewalk, 'sidewalk');
  // Beaches: sand, and the slope walkers wade down into the water (beach-shore.ts).
  const sands = layout.lands.filter((l) => l.kind === 'sand');
  const shore = sands.length ? shoreMaterial(materials.sand) : null;
  if (shore) add(sandParts(layout.lands), shore, 'sand');
  add([
    // A cul-de-sac's straight part stops at its circle's centre, so its corners don't poke out past the circle.
    ...layout.roads.map((r) => {
      const from = r.culDeSac === 'from' ? r.from + CUL_DE_SAC_RADIUS : r.from;
      const to = r.culDeSac === 'to' ? r.to - CUL_DE_SAC_RADIUS : r.to;
      return r.axis === 'ns' ? rect(r.at - r.width / 2, r.at + r.width / 2, from, to, 0.02) : rect(from, to, r.at - r.width / 2, r.at + r.width / 2, 0.021);
    }),
    ...layout.roads.flatMap((r) => (r.culDeSac ? [turningCircle(r)] : [])),
  ], materials.asphalt, 'roads');
  // Lawns on the open ground (ground-zones.ts), a few centimetres proud of the paving, inside a low concrete edging.
  const lawns = lawnRects(layout);
  if (lawns.length) add(lawns.map(([w, n, e, so]) => rect(w, e, n, so, LAWN_TOP)), materials.grass, 'lawns');
  const edging = lawnEdges(layout).map((e) =>
    e.z0 === e.z1 ? slab(e.x0 - EDGING / 2, e.x1 + EDGING / 2, e.z0 - EDGING / 2, e.z0 + EDGING / 2, -0.02, LAWN_TOP + 0.04) : slab(e.x0 - EDGING / 2, e.x0 + EDGING / 2, e.z0 - EDGING / 2, e.z1 + EDGING / 2, -0.02, LAWN_TOP + 0.04),
  );
  // Kerb stones along every road edge (dropped at the crossings), a concrete gutter at their foot, and the lawn edging.
  add([...kerbParts(layout.roads, layout.lands.filter((l) => l.kind === 'bridge')), ...edging], materials.concrete, 'kerbs');
  // Seawall: a concrete wall just outside the land's edge, from below the water up to a low parapet.
  const t = SEAWALL_THICKNESS;
  const wall = (x0: number, x1: number, z0: number, z1: number) => new THREE.BoxGeometry(x1 - x0, SEAWALL_TOP - SEAWALL_FOOT, z1 - z0).translate((x0 + x1) / 2, (SEAWALL_TOP + SEAWALL_FOOT) / 2, (z0 + z1) / 2);
  // Along every shore, not where one land carries on into the next (the causeway's ends, the beach),
  // and not along a bridge, whose own deck and parapets stand over open water (water/causeway.ts).
  const bridges = layout.lands.filter((l) => l.kind === 'bridge');
  const alongBridge = (e: ShoreEdge) => bridges.some((l) => (e.axis === 'z' ? (e.at === l.west || e.at === l.east) && e.from >= l.north && e.to <= l.south : (e.at === l.north || e.at === l.south) && e.from >= l.west && e.to <= l.east));
  const walls = shoreEdges(layout.lands).filter((e) => !alongBridge(e) && !sands.some((l) => edgeOf(e, l)) && !isDockEdge(e, EAST_QUAY)).map((e) => {
    const [a0, a1] = [e.from - t, e.to + t];
    const [b0, b1] = e.out > 0 ? [e.at, e.at + t] : [e.at - t, e.at];
    return e.axis === 'x' ? wall(a0, a1, b0, b1) : wall(b0, b1, a0, a1);
  });
  // A coping along the top: a slightly wider, heavier stone that reads as a finished edge, not a box.
  const coping = shoreEdges(layout.lands).filter((e) => !alongBridge(e) && !sands.some((l) => edgeOf(e, l)) && !isDockEdge(e, EAST_QUAY)).map((e) => {
    const [a0, a1] = [e.from - t - COPING_LIP, e.to + t + COPING_LIP];
    const [b0, b1] = e.out > 0 ? [e.at - COPING_LIP, e.at + t + COPING_LIP] : [e.at - t - COPING_LIP, e.at + COPING_LIP];
    return e.axis === 'x' ? slab(a0, a1, b0, b1, SEAWALL_TOP - 0.02, SEAWALL_TOP + COPING_HEIGHT) : slab(b0, b1, a0, a1, SEAWALL_TOP - 0.02, SEAWALL_TOP + COPING_HEIGHT);
  });
  add([...walls.map(metreUvs), ...coping], materials.concrete, 'seawall');

  // Paint: per-vertex colour so white and yellow share one draw call.
  const paint: THREE.BufferGeometry[] = [];
  const white = new THREE.Color(0xe8e6df);
  const yellow = new THREE.Color(0xe0b13a);
  const stripe = (a0: number, a1: number, b0: number, b1: number, axis: 'ns' | 'ew', c: THREE.Color) => {
    const g = axis === 'ns' ? rect(b0, b1, a0, a1, 0.03) : rect(a0, a1, b0, b1, 0.03);
    g.setAttribute('color', new THREE.Float32BufferAttribute(Array.from({ length: g.getAttribute('position').count }, () => c.toArray()).flat(), 3));
    paint.push(g);
  };
  for (const road of layout.roads) {
    const cross = layout.roads.filter((r) => r.axis !== road.axis).map((r) => [r.at - r.width / 2, r.at + r.width / 2] as const).sort((a, b) => a[0] - b[0]);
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
        // Stop line across the inbound half only.
        const inbound = dir > 0 ? [road.at - half + 0.3, road.at - 0.3] : [road.at + 0.3, road.at + half - 0.3];
        stripe(Math.min(end + dir * 3.3, end + dir * 3.7), Math.max(end + dir * 3.3, end + dir * 3.7), inbound[0]!, inbound[1]!, road.axis, white);
      }
    }
  }
  // Paint and asphalt sit a centimetre or two over the ground; polygon offset keeps them from flickering far away.
  const paintMaterial = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -8 });
  add(paint, paintMaterial, 'road-paint');

  return {
    group,
    dispose() {
      for (const g of geometries) g.dispose();
      paintMaterial.dispose();
      shore?.dispose();
    },
  };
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
export function kerbParts(roads: readonly Road[], bridges: readonly Land[]): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const R = CUL_DE_SAC_RADIUS;
  for (const road of roads) {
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
      for (const [s, e] of subtract(from, to, [...crossings, ...overBridge])) {
        // Dropped where the span starts or ends at a crossing.
        const dropS = crossings.some(([, b]) => Math.abs(b - s) < 1e-6);
        const dropE = crossings.some(([a]) => Math.abs(a - e) < 1e-6);
        const pieces: [number, number, number][] = [];
        const s1 = dropS ? Math.min(e, s + DROP_RUN) : s;
        const e1 = dropE ? Math.max(s1, e - DROP_RUN) : e;
        if (s1 > s) pieces.push([s, s1, KERB_DROPPED]);
        if (e1 > s1) pieces.push([s1, e1, KERB_HEIGHT]);
        if (e > e1) pieces.push([e1, e, KERB_DROPPED]);
        const [k0, k1] = side < 0 ? [edge - KERB_WIDTH, edge] : [edge, edge + KERB_WIDTH];
        const [g0, g1] = side < 0 ? [edge, edge + GUTTER_WIDTH] : [edge - GUTTER_WIDTH, edge];
        for (const [a, b, h] of pieces) {
          parts.push(road.axis === 'ns' ? slab(k0, k1, a, b, -0.02, h) : slab(a, b, k0, k1, -0.02, h));
        }
        parts.push(road.axis === 'ns' ? slab(g0, g1, s, e, 0, 0.026) : slab(s, e, g0, g1, 0, 0.026));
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
