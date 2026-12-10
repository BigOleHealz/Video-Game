import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { CITY, TUNNEL_BORES, TUNNEL_HEADROOM, TUNNEL_LOW, TUNNEL_MOUTH, TUNNEL_PARAPET, TUNNEL_RAMPS, TUNNEL_SHORE_END, TUNNEL_SHORE_Z, TUNNEL_SITES, tunnelRoadAt, tunnelSigns, viaductPose } from '@game/shared';
import { across, strip, TunnelView, tunnelLights, tunnelParts, tunnelRoad, tunnelSignFaces } from './tunnel-view';
import { kerbParts } from './block-view';

const meshesOf = (view: TunnelView): THREE.Mesh[] => {
  const out: THREE.Mesh[] = [];
  view.group.traverse((o) => (o as THREE.Mesh).isMesh && out.push(o as THREE.Mesh));
  return out;
};

describe('the Mudshark Tunnel view', () => {
  it('is three draws per tunnel and one more for the Mudshark Tunnel’s signs, from under the deepest road to the cuts’ parapets, within its route', () => {
    const view = new TunnelView(false, 720);
    const meshes = meshesOf(view);
    expect(meshes.length).toBe(3 * TUNNEL_SITES.length + 1);
    expect(view.group.getObjectByName('mudshark-tunnel')!.getObjectByName('tunnel-signs')).toBeDefined();
    expect(view.group.getObjectByName('apron-underpass')!.getObjectByName('tunnel-signs')).toBeUndefined();
    const shell = view.group.getObjectByName('mudshark-tunnel')!.getObjectByName('tunnel-shell') as THREE.Mesh;
    expect(shell.geometry.getAttribute('position').count / 3).toBeLessThan(20000);
    expect((view.group.getObjectByName('apron-underpass')!.getObjectByName('tunnel-shell') as THREE.Mesh).geometry.getAttribute('position').count).toBeGreaterThan(0);
    const all = new THREE.Box3();
    for (const m of meshes) if (m.name === 'tunnel-shell') all.union(new THREE.Box3().setFromBufferAttribute(m.geometry.getAttribute('position') as THREE.BufferAttribute));
    const b = all;
    expect(b.min.y).toBeLessThan(TUNNEL_LOW);
    expect(b.min.y).toBeGreaterThan(TUNNEL_LOW - 2);
    expect(b.max.y).toBeLessThan(TUNNEL_PARAPET + 0.5);
    const xs = TUNNEL_BORES.flatMap((v) => v.points.map((p) => p.x));
    expect(b.min.x).toBeGreaterThan(Math.min(...xs) - 12);
    expect(b.max.x).toBeLessThan(Math.max(...xs) + 12);
    view.dispose();
  });

  it('gives every part a colour, a normal and a uv so they merge, with roads facing up', () => {
    const parts = tunnelParts();
    expect(parts.length).toBeGreaterThan(100);
    for (const p of parts) {
      expect(p.index).toBeNull();
      for (const name of ['position', 'normal', 'uv', 'color']) expect(p.getAttribute(name), name).toBeDefined();
      p.dispose();
    }
  });

  it('hangs its lights face down at the ceiling of the covered bores only', () => {
    const lights = tunnelLights();
    expect(lights.length).toBeGreaterThan(20);
    for (const g of lights) {
      const pos = g.getAttribute('position');
      expect(g.getAttribute('normal').getY(0)).toBeLessThan(-0.9);
      // Under the roof: a covered road is below the sea, so the light is below the ground.
      expect(pos.getY(0)).toBeLessThan(TUNNEL_HEADROOM);
      g.dispose();
    }
  });

  it('puts a sign over each way in, on its headwall and facing the cars coming in', () => {
    const signs = tunnelSigns();
    expect(signs.length).toBe(2);
    for (const [i, r] of TUNNEL_RAMPS.entries()) {
      // Each bore's sign faces back along its lane, at the mouth it goes in by.
      const sign = signs[i]!;
      const road = tunnelRoadAt(sign.x, sign.z, 0)!;
      expect(road).toBeLessThan(-4);
      expect(sign.y - sign.h / 2).toBeGreaterThan(road + TUNNEL_HEADROOM);
      expect(sign.y + sign.h / 2).toBeLessThan(TUNNEL_PARAPET);
      const start = viaductPose(r.viaduct, r.laneFrom);
      expect(Math.hypot(sign.x + sign.nx * 50 - start.x, sign.z + sign.nz * 50 - start.z)).toBeLessThan(Math.hypot(sign.x - start.x, sign.z - start.z));
    }
    for (const f of tunnelSignFaces()) {
      expect(f.getAttribute('position').count).toBe(4);
      f.dispose();
    }
  });

  it('is drawn for its first frames wherever the camera is, then hides past its draw distance and shows inside it', () => {
    const view = new TunnelView(false, 300);
    // Its first frames upload it to the GPU, so it doesn't count as growth the first time someone drives near.
    const tunnel = view.group.getObjectByName('mudshark-tunnel')!;
    for (let i = 0; i < 3; i++) {
      view.update(new THREE.Vector3(-1000, 2, 61));
      expect(tunnel.visible).toBe(true);
    }
    view.update(new THREE.Vector3(-1000, 2, 61));
    expect(tunnel.visible).toBe(false);
    view.update(new THREE.Vector3(100, 2, 61));
    expect(tunnel.visible).toBe(true);
    view.dispose();
  });

  it('hides the apron underpass from the mainland spawn while the Mudshark Tunnel shows (Low draws 180 m)', () => {
    // Regression: one merged mesh drew the underpass's ~5k triangles from the spawn and put Low over its budget.
    const view = new TunnelView(false, 180);
    const site = (name: string) => view.group.getObjectByName(name)!;
    for (let i = 0; i < 4; i++) view.update(new THREE.Vector3(0, 2, 0));
    expect(site('mudshark-tunnel').visible).toBe(true);
    expect(site('apron-underpass').visible).toBe(false);
    view.dispose();
  });

  it('lays the road as strips that meet edge to edge round every bend, with no wedge of open bay between them', () => {
    // Regression: each strip was squared off to its own 4 m step, so on a curve neighbours gaped on the outside of the
    // bend and overlapped on the inside: a saw-tooth road edge inside the bore.
    let bends = 0;
    for (const v of TUNNEL_BORES) {
      for (let i = 0; i + 2 < v.points.length; i++) {
        const [g0, g1] = [strip(v, i, -3, 3, 0, 0xffffff), strip(v, i + 1, -3, 3, 0, 0xffffff)];
        const corners = (g: THREE.BufferGeometry): number[][] => {
          const p = g.getAttribute('position');
          return Array.from({ length: p.count }, (_, k) => [p.getX(k), p.getY(k), p.getZ(k)]);
        };
        // The shared point's two corners (left and right of it) are in both strips, exactly.
        const b = v.points[i + 1]!;
        const [rx, rz] = across(v, i + 1);
        for (const l of [-3, 3]) {
          const want = [b.x + rx * l, b.h, b.z + rz * l];
          for (const g of [g0, g1]) expect(corners(g).some((c) => Math.hypot(c[0]! - want[0]!, c[1]! - want[1]!, c[2]! - want[2]!) < 1e-4), `${v.id} point ${i + 1}`).toBe(true);
        }
        // Both strips face up.
        for (const g of [g0, g1]) expect(g.getAttribute('normal').getY(0)).toBeGreaterThan(0.5);
        const [a, c] = [v.points[i]!, v.points[i + 2]!];
        const turn = Math.abs(Math.atan2(c.z - b.z, c.x - b.x) - Math.atan2(b.z - a.z, b.x - a.x));
        if (turn > 0.01 && turn < 1) bends++;
        // The mitre keeps the edge its distance from both steps' lines: across the next step's direction it is 3 m.
        const len = Math.hypot(c.x - b.x, c.z - b.z);
        expect(Math.abs((rx * -(c.z - b.z) + rz * (c.x - b.x)) / len)).toBeCloseTo(1, 6);
        g0.dispose();
        g1.dispose();
      }
    }
    expect(bends).toBeGreaterThan(10);
  });

  it('draws the road as a mesh of its own in the streets’ asphalt, mapped in metres and dimmed under the roof', () => {
    const asphalt = new THREE.MeshStandardNodeMaterial({ roughness: 0.9 });
    const view = new TunnelView(true, 720, asphalt);
    for (const site of TUNNEL_SITES) {
      const road = view.group.getObjectByName(site.name)!.getObjectByName('tunnel-road') as THREE.Mesh;
      const material = road.material as THREE.MeshStandardNodeMaterial;
      // A clone of the kit's, tinted by vertex colour, so disposing the view leaves the streets' own alone.
      expect(material).not.toBe(asphalt);
      expect(material.vertexColors).toBe(true);
      const uv = road.geometry.getAttribute('uv');
      const color = road.geometry.getAttribute('color');
      let [u0, u1, v0, v1, dark, bright] = [Infinity, -Infinity, Infinity, -Infinity, 1, 0];
      for (let k = 0; k < uv.count; k++) {
        [u0, u1, v0, v1] = [Math.min(u0, uv.getX(k)), Math.max(u1, uv.getX(k)), Math.min(v0, uv.getY(k)), Math.max(v1, uv.getY(k))];
        [dark, bright] = [Math.min(dark, color.getX(k)), Math.max(bright, color.getX(k))];
      }
      // Along: the bore's own length. Across: the road and the walls' feet either side.
      expect(u1 - u0).toBeGreaterThan(100);
      expect(v1 - v0).toBeGreaterThan(7.5);
      expect(v1 - v0).toBeLessThan(9);
      // Untinted in the open cut, dimmed under the roof.
      expect(bright).toBeCloseTo(1, 5);
      expect(dark).toBeLessThan(0.6);
    }
    // Nothing of a tunnel takes the sun's shadows (the dimming is its shade), though its shell casts them.
    for (const m of meshesOf(view)) expect(m.receiveShadow, m.name).toBe(false);
    expect((view.group.getObjectByName('mudshark-tunnel')!.getObjectByName('tunnel-shell') as THREE.Mesh).castShadow).toBe(true);
    view.dispose();
    for (const g of tunnelRoad()) {
      expect(g.index).toBeNull();
      g.dispose();
    }
  });

  // Regression: the street stopped at the promenade's sidewalk, kerb and lawn before the mouth, and the bores came up
  // onto the airport's kerb road with their outer halves off its edge, by its lamp posts.
  it('paves its mouth across the promenade from bore to bore, with no kerb across it, and the tapers onto the airport\'s kerb road', () => {
    const tris: number[][] = [];
    for (const g of tunnelRoad()) {
      const pos = g.getAttribute('position');
      for (let t = 0; t < pos.count; t += 3) {
        expect(g.getAttribute('normal').getY(t)).toBeGreaterThan(0.5);
        tris.push([pos.getX(t), pos.getZ(t), pos.getX(t + 1), pos.getZ(t + 1), pos.getX(t + 2), pos.getZ(t + 2)]);
      }
      g.dispose();
    }
    const paved = (x: number, z: number): boolean =>
      tris.some(([ax, az, bx, bz, cx, cz]) => {
        const d1 = (x - bx!) * (az! - bz!) - (ax! - bx!) * (z - bz!);
        const d2 = (x - cx!) * (bz! - cz!) - (bx! - cx!) * (z - cz!);
        const d3 = (x - ax!) * (cz! - az!) - (cx! - ax!) * (z - az!);
        return !((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0));
      });
    for (const z of [54, 58, 61, 64, 68]) expect(paved(40, z), `mouth at 40, ${z}`).toBe(true);
    for (const g of kerbParts(CITY.roads, [], [TUNNEL_MOUTH])) {
      const b = new THREE.Box3().setFromBufferAttribute(g.getAttribute('position') as THREE.BufferAttribute);
      const blocks = b.max.x > TUNNEL_MOUTH.west && b.min.x < TUNNEL_MOUTH.east && b.max.z > TUNNEL_MOUTH.north + 0.5 && b.min.z < TUNNEL_MOUTH.south - 0.5;
      expect(blocks, `kerb at ${b.min.x.toFixed(1)}..${b.max.x.toFixed(1)}, ${b.min.z.toFixed(1)}..${b.max.z.toFixed(1)}`).toBe(false);
      g.dispose();
    }
    for (const side of [1, -1]) {
      expect(paved(TUNNEL_SHORE_END + 2, TUNNEL_SHORE_Z + side * 7), 'taper by the cut').toBe(true);
      expect(paved(TUNNEL_SHORE_END + 28, TUNNEL_SHORE_Z + side * 7), 'past the taper').toBe(false);
    }
  });
});

