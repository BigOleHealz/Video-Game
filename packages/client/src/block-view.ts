import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { cos, normalize, positionWorld, sin, time, transformNormalToView, vec3 } from 'three/tsl';
import { shoreEdges, type BlockLayout } from '@game/shared';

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
  const buildings = layout.buildings.filter((b) => !b.destructible).map((b) => new THREE.BoxGeometry(b.w, b.h, b.d).translate(b.x, b.h / 2, b.z));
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
function groundRect(x0: number, x1: number, z0: number, z1: number, y: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([x0, y, z1, x1, y, z1, x1, y, z0, x0, y, z0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute([x0, -z1, x1, -z1, x1, -z0, x0, -z0], 2));
  g.setIndex([0, 1, 2, 0, 2, 3]);
  return g;
}

/**
 * Streets for the kit-built block: asphalt roads, concrete sidewalks and open ground, and painted
 * markings (double yellow centre lines, white edge lines, stop lines and zebra crossings).
 * Flat, as the collision is; curbs are paint until terrain arrives.
 */
/** The water runs this far out from the origin, past the skyline ring, so no edge ever shows. */
const FAR_WATER = 1500;

/** Planar UVs in metres (by face direction), so tiled textures keep their scale on long boxes. */
function metreUvs(box: THREE.BufferGeometry): THREE.BufferGeometry {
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
const SEAWALL_TOP = 0.55;

/**
 * The mainland's ground: sidewalk paving over the land, asphalt along each road's own span, paint,
 * a concrete seawall round the edge, and the bay beyond it out to the horizon. The bay is a simple
 * stand-in (a glossy surface with moving ripples in its normals) until the water work lands.
 */
export function buildStreets(layout: BlockLayout, materials: { asphalt: THREE.Material; sidewalk: THREE.Material; concrete: THREE.Material }): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  group.name = 'streets';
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
  add(layout.lands.map((l) => groundRect(l.west, l.east, l.north, l.south, 0.01)), materials.sidewalk, 'sidewalk');
  add(layout.roads.map((r) => (r.axis === 'ns' ? groundRect(r.at - r.width / 2, r.at + r.width / 2, r.from, r.to, 0.02) : groundRect(r.from, r.to, r.at - r.width / 2, r.at + r.width / 2, 0.021))), materials.asphalt, 'roads');
  // Seawall: a concrete wall just outside the land's edge, from below the water up to a low parapet.
  const t = 0.5;
  const wall = (x0: number, x1: number, z0: number, z1: number) => new THREE.BoxGeometry(x1 - x0, SEAWALL_TOP - WATER_LEVEL + 0.8, z1 - z0).translate((x0 + x1) / 2, (SEAWALL_TOP + WATER_LEVEL - 0.8) / 2, (z0 + z1) / 2);
  // Along every shore, not where one land carries on into the next (the causeway's ends, the beach).
  const walls = shoreEdges(layout.lands).map((e) => {
    const [a0, a1] = [e.from - t, e.to + t];
    const [b0, b1] = e.out > 0 ? [e.at, e.at + t] : [e.at - t, e.at];
    return e.axis === 'x' ? wall(a0, a1, b0, b1) : wall(b0, b1, a0, a1);
  });
  add(walls.map(metreUvs), materials.concrete, 'seawall');

  // Paint: per-vertex colour so white and yellow share one draw call.
  const paint: THREE.BufferGeometry[] = [];
  const white = new THREE.Color(0xe8e6df);
  const yellow = new THREE.Color(0xe0b13a);
  const stripe = (a0: number, a1: number, b0: number, b1: number, axis: 'ns' | 'ew', c: THREE.Color) => {
    const g = axis === 'ns' ? groundRect(b0, b1, a0, a1, 0.03) : groundRect(a0, a1, b0, b1, 0.03);
    g.setAttribute('color', new THREE.Float32BufferAttribute([...c.toArray(), ...c.toArray(), ...c.toArray(), ...c.toArray()], 3));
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
      const s0 = a0 + (a0 > road.from ? 3.5 : 0);
      const s1 = a1 - (a1 < road.to ? 3.5 : 0);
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

  // The bay: three crossing ripple trains (one long swell breaks up the tiling) drift through the normals, which is what sells water at a glance.
  const p = positionWorld;
  const tilt = vec3(
    sin(p.x.mul(0.31).add(p.z.mul(0.12)).add(time.mul(1.1))).mul(0.035).add(sin(p.x.mul(1.3).sub(p.z.mul(0.7)).sub(time.mul(2.3))).mul(0.025)).add(sin(p.x.mul(0.083).add(p.z.mul(0.057)).add(time.mul(0.4))).mul(0.03)),
    1,
    cos(p.z.mul(0.27).sub(p.x.mul(0.09)).add(time.mul(0.9))).mul(0.035).add(cos(p.z.mul(1.1).add(p.x.mul(0.8)).add(time.mul(1.9))).mul(0.025)).add(cos(p.z.mul(0.071).sub(p.x.mul(0.049)).add(time.mul(0.33))).mul(0.03)),
  );
  const waterMaterial = new THREE.MeshStandardNodeMaterial({ color: 0x1d4a55, roughness: 0.07, metalness: 0 });
  waterMaterial.normalNode = transformNormalToView(normalize(tilt));
  const water = new THREE.Mesh(groundRect(-FAR_WATER, FAR_WATER, -FAR_WATER, FAR_WATER, WATER_LEVEL), waterMaterial);
  water.name = 'bay';
  water.receiveShadow = true;
  geometries.push(water.geometry);
  group.add(water);
  return {
    group,
    dispose() {
      for (const g of geometries) g.dispose();
      paintMaterial.dispose();
      waterMaterial.dispose();
    },
  };
}
