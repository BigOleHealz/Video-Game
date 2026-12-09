import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform, vec3 } from 'three/tsl';
import { BOARDWALK_ACCESS, BOARDWALK_NORTH, BOARDWALK_SOUTH, boardwalkRuns, STRIP_BOARDWALK } from '@game/shared';
import { obox, tidy, type Rgb } from './glades-works-view';
import type { QualityTier } from './quality';

/**
 * The Strip's boardwalk, drawn (shared world/strip-works.ts has the decks and solids): a timber deck on paired posts
 * along the dune line, boards across it on three stringers with a fascia each side, a closed skirt of boards to the
 * sand, rails both sides broken at each access ramp, the ramps down at its ends and either side at each access, and low
 * lamp posts along it whose lenses glow at night. Code-built in the kit's deck and piling timber sets (no download),
 * built the first time the camera comes near, in sections so each is culled and its fine timber left out past range.
 */

/** Built once the camera is this near the boardwalk's line (m). */
const BUILD_RANGE = 1200;
/** Rail posts, mid rails and lamps are left out of a section past this (m). */
const DETAIL_RANGE = { low: 140, medium: 240, high: 360 } as const;
/** The level deck is drawn in sections about this long (m), each culled on its own. */
const SECTION = 110;
/** A lamp post every this far along the deck (m), on alternate sides. */
const LAMP_EVERY = 36;

/** Sun-bleached boards; darker framing; the skirt boards and posts weathered. */
const SHADE = {
  boards: [0.9, 0.86, 0.78],
  frame: [0.72, 0.68, 0.6],
  skirt: [0.62, 0.58, 0.5],
  posts: [0.5, 0.47, 0.41],
  metal: [0.26, 0.27, 0.27],
} as const satisfies Record<string, Rgb>;

type Kind = keyof typeof SHADE;

class Parts {
  private readonly lists = new Map<string, THREE.BufferGeometry[]>();
  add(kind: Kind, g: THREE.BufferGeometry, into: string): void {
    const key = `${into}:${kind === 'posts' || kind === 'skirt' ? 'piles' : kind === 'metal' ? 'metal' : 'wood'}`;
    let l = this.lists.get(key);
    if (!l) this.lists.set(key, (l = []));
    l.push(tidy(g, SHADE[kind]));
  }
  take(into: string): Map<string, THREE.BufferGeometry> {
    const out = new Map<string, THREE.BufferGeometry>();
    for (const [key, list] of this.lists) {
      const [group, mat] = key.split(':') as [string, string];
      if (group !== into || !list.length) continue;
      out.set(mat, mergeGeometries(list, false)!);
      for (const g of list) g.dispose();
      this.lists.delete(key);
    }
    return out;
  }
}

const B = STRIP_BOARDWALK;
const HALF = B.width / 2;
const RW = B.rampWidth / 2;

/** A run of level deck from z0 to z1 (north to south): boards, stringers, fascia, skirt, posts and bearers. */
function deckRun(p: Parts, z0: number, z1: number, into: string): void {
  const [cz, len] = [(z0 + z1) / 2, z1 - z0];
  // Boards across the walk (the grain across), laid as one box: the kit's deck texture draws the boards.
  p.add('boards', obox(B.x, B.top - 0.035, cz, len, 0.07, B.width, Math.PI / 2, 0, true), into);
  for (const off of [-HALF + 0.2, 0, HALF - 0.2]) p.add('frame', obox(B.x + off, B.top - 0.19, cz, len, 0.24, 0.08, Math.PI / 2), into);
  for (const side of [-1, 1]) {
    p.add('frame', obox(B.x + side * (HALF + 0.02), B.top - 0.11, cz, len, 0.2, 0.035, Math.PI / 2), into);
    // The skirt: vertical boards closing the space under the deck down into the sand.
    p.add('skirt', obox(B.x + side * (HALF - 0.04), (B.top - 0.2 - 0.15) / 2, cz, len, B.top - 0.2 + 0.15, 0.03, Math.PI / 2), into);
  }
  // Posts in pairs every 3 m, standing proud of the skirt, a bearer across under the stringers.
  for (let z = z0 + 1.5; z < z1 - 0.5; z += 3) {
    for (const side of [-1, 1]) p.add('posts', obox(B.x + side * (HALF - 0.1), (B.top - 0.3 - 0.4) / 2, z, 0.16, B.top - 0.3 + 0.4, 0.16), into);
    p.add('frame', obox(B.x, B.top - 0.36, z, 0.12, 0.12, B.width + 0.2), into);
  }
}

/** Rails along x = side's edge from z0 to z1 (level): posts every 2 m, a cap, two mid rails (one on Low). */
function deckRails(p: Parts, z0: number, z1: number, fine: boolean, base: string, detail: string): void {
  const [cz, len] = [(z0 + z1) / 2, z1 - z0];
  for (const side of [-1, 1]) {
    const x = B.x + side * (HALF - 0.05);
    p.add('frame', obox(x, B.top + B.rail + 0.0, cz, len, 0.05, 0.14, Math.PI / 2), base);
    for (const h of fine ? [0.36, 0.72] : [0.55]) p.add('frame', obox(x + side * 0.02, B.top + h, cz, len, 0.09, 0.04, Math.PI / 2), detail);
    for (let z = z0 + 0.06; z <= z1 - 0.04 + 1e-6; z += 2) p.add('frame', obox(x, B.top + B.rail / 2 - 0.02, z, 0.09, B.rail + 0.04, 0.09), detail);
    p.add('frame', obox(x, B.top + B.rail / 2 - 0.02, z1 - 0.04, 0.09, B.rail + 0.04, 0.09), detail);
  }
}

/**
 * A ramp from its foot (on the sand) to its head (at the deck's top), along x (`axis` 'x') or z, `half` wide: pitched
 * boards, two stringers, a skirt each side, a cap rail each side, posts at its foot.
 */
function ramp(p: Parts, foot: [number, number], head: [number, number], half: number, fine: boolean, base: string, detail: string): void {
  const [fx, fz] = foot;
  const [hx, hz] = head;
  const along = Math.hypot(hx - fx, hz - fz);
  const len = Math.hypot(along, B.top);
  const yaw = Math.atan2(-(hz - fz), hx - fx);
  const pitch = Math.atan2(B.top, along);
  const [cx, cz] = [(fx + hx) / 2, (fz + hz) / 2];
  // Unit across the ramp (left of its run, in plan).
  const [ax, az] = [-(hz - fz) / along, (hx - fx) / along];
  const at = (off: number, drop: number) => [cx + ax * off, B.top / 2 - drop, cz + az * off] as const;
  const [bx, by, bz] = at(0, 0.035);
  p.add('boards', obox(bx, by, bz, len, 0.07, 2 * half, yaw, pitch, true), base);
  for (const off of [-half + 0.15, half - 0.15]) {
    const [sx, sy, sz] = at(off, 0.19);
    p.add('frame', obox(sx, sy, sz, len, 0.24, 0.08, yaw, pitch), base);
  }
  for (const side of [-1, 1]) {
    const [kx, ky, kz] = at(side * (half - 0.04), B.top / 4 + 0.05);
    // A skirt board the ramp's length, tall at the head, sunk at the foot (pitched with the deck).
    p.add('skirt', obox(kx, ky - 0.15, kz, len, B.top * 0.6, 0.03, yaw, pitch), base);
    const [rx, ry, rz] = at(side * (half - 0.05), -(B.rail + 0.0));
    p.add('frame', obox(rx, ry, rz, len, 0.05, 0.14, yaw, pitch), base);
    const [mx, my, mz] = at(side * (half - 0.03), -0.55);
    p.add('frame', obox(mx, my, mz, len, 0.09, 0.04, yaw, pitch), detail);
    if (fine) for (let t = 0.04; t < 1; t += 2 / along) {
      const [px, pz] = [fx + (hx - fx) * t + ax * side * (half - 0.05), fz + (hz - fz) * t + az * side * (half - 0.05)];
      const top = B.top * t;
      p.add('frame', obox(px, top + B.rail / 2 - 0.02, pz, 0.09, B.rail + 0.04, 0.09), detail);
    }
    // The newel post at the foot.
    const [nx, nz] = [fx + ax * side * (half - 0.05), fz + az * side * (half - 0.05)];
    p.add('posts', obox(nx, B.rail / 2 - 0.1, nz, 0.14, B.rail + 0.2, 0.14), base);
  }
}

export interface StripWorksMaterials {
  /** The kit's deck boards and its piling timber, both tinted per vertex. */
  deck: THREE.Material;
  timber: THREE.Material;
}

export class StripWorksView {
  readonly group = new THREE.Group();
  /** Night: the lamps' lenses. */
  private readonly glow = uniform(0);
  private readonly owned: { dispose(): void }[] = [];
  private readonly sections: { group: THREE.Group; detail: THREE.Group; z0: number; z1: number }[] = [];
  private built = false;
  /** Triangles built (tests, the perf report). */
  triangles = 0;
  private readonly detailRange: number;

  constructor(
    private readonly mats: StripWorksMaterials,
    private readonly tier: QualityTier,
    private readonly shadows: boolean,
    /** Wakes the kit's lazy timber sets once we build. */
    private readonly wake: () => void = () => {},
  ) {
    this.group.name = 'strip-works';
    this.group.visible = false;
    this.detailRange = DETAIL_RANGE[tier];
  }

  /** Builds when the camera first comes near; shows when in range; each section's fine timber only close up. */
  update(cameraX: number, cameraZ: number, cameraFar: number): void {
    const dz = Math.max(0, BOARDWALK_NORTH - B.endRamp - cameraZ, cameraZ - (BOARDWALK_SOUTH + B.endRamp));
    const d = Math.hypot(cameraX - B.x, dz);
    if (!this.built && d < BUILD_RANGE) this.build();
    this.group.visible = this.built && d < cameraFar * 0.8;
    if (!this.group.visible) return;
    for (const s of this.sections) {
      const sz = Math.max(0, s.z0 - cameraZ, cameraZ - s.z1);
      const r = Math.hypot(cameraX - B.x, sz);
      s.group.visible = r < cameraFar * 0.8;
      s.detail.visible = s.group.visible && r < this.detailRange;
    }
  }

  /** The boardwalk now, wherever the camera is (tests, screenshots). */
  buildNow(): void {
    if (!this.built) this.build();
  }

  setNight(night: number): void {
    this.glow.value = night;
  }

  private build(): void {
    this.built = true;
    this.wake();
    const fine = this.tier !== 'low';
    const p = new Parts();
    // Sections of the level deck, cut at the access ramps' openings (each section owns the ramps at its south end).
    const [north, south] = [BOARDWALK_NORTH, BOARDWALK_SOUTH];
    const cuts = [north, ...[...BOARDWALK_ACCESS].sort((a, b) => a - b), south];
    const spans: [number, number][] = [];
    for (let i = 1; i < cuts.length; i++) {
      const [a, b] = [cuts[i - 1]!, cuts[i]!];
      const n = Math.max(1, Math.round((b - a) / SECTION));
      for (let k = 0; k < n; k++) spans.push([a + ((b - a) * k) / n, a + ((b - a) * (k + 1)) / n]);
    }
    const lenses: THREE.BufferGeometry[] = [];
    spans.forEach(([z0, z1], i) => {
      const [base, detail] = [`s${i}`, `s${i}-detail`];
      deckRun(p, z0, z1, base);
      // Rails, broken at the openings this span holds.
      for (const [r0, r1] of boardwalkRuns()) {
        const [a, b] = [Math.max(r0, z0, north), Math.min(r1, z1, south)];
        if (b - a > 0.1) deckRails(p, a, b, fine, base, detail);
      }
      // Lamp posts on the rail, alternating sides.
      for (let z = Math.ceil((z0 - north) / LAMP_EVERY) * LAMP_EVERY + north; z < z1; z += LAMP_EVERY) {
        if (BOARDWALK_ACCESS.some((za) => Math.abs(z - za) < RW + 1)) continue;
        const side = Math.round((z - north) / LAMP_EVERY) % 2 ? 1 : -1;
        const x = B.x + side * (HALF + 0.1);
        p.add('metal', obox(x, B.top + 1.6, z, 0.1, 3.2, 0.1), detail);
        p.add('metal', obox(x - side * 0.3, B.top + 3.15, z, 0.62, 0.06, 0.06), detail);
        p.add('metal', obox(x - side * 0.58, B.top + 3.0, z, 0.26, 0.22, 0.26), detail);
        lenses.push(tidy(obox(x - side * 0.58, B.top + 2.87, z, 0.2, 0.05, 0.2), [1, 1, 1]));
      }
    });
    // The end ramps and the access ramps, each with the span it meets.
    const spanOf = (z: number) => `s${Math.max(0, spans.findIndex(([a, b]) => z >= a - 0.01 && z <= b + 0.01))}`;
    ramp(p, [B.x, north - B.endRamp], [B.x, north], HALF, fine, spanOf(north), `${spanOf(north)}-detail`);
    ramp(p, [B.x, south + B.endRamp], [B.x, south], HALF, fine, spanOf(south), `${spanOf(south)}-detail`);
    for (const za of BOARDWALK_ACCESS) {
      const s = spanOf(za);
      ramp(p, [B.rampWest, za], [B.x - HALF, za], RW, fine, s, `${s}-detail`);
      ramp(p, [B.rampEast, za], [B.x + HALF, za], RW, fine, s, `${s}-detail`);
    }

    const tin = this.own(new THREE.MeshStandardNodeMaterial({ color: 0x6d706c, metalness: 0.5, roughness: 0.55, vertexColors: true }));
    const byMat: Record<string, THREE.Material> = { wood: this.mats.deck, piles: this.mats.timber, metal: tin };
    const add = (into: THREE.Group, which: string, shadow: boolean): void => {
      for (const [mat, g] of p.take(which)) {
        g.computeBoundingSphere();
        this.owned.push(g);
        const mesh = new THREE.Mesh(g, byMat[mat]!);
        mesh.name = `strip-works-${which}-${mat}`;
        mesh.castShadow = shadow && this.shadows;
        mesh.receiveShadow = true;
        into.add(mesh);
      }
    };
    spans.forEach(([z0, z1], i) => {
      const group = new THREE.Group();
      group.name = `strip-boardwalk-${i}`;
      add(group, `s${i}`, true);
      const detail = new THREE.Group();
      detail.name = `strip-boardwalk-${i}-detail`;
      add(detail, `s${i}-detail`, this.tier === 'high');
      group.add(detail);
      this.group.add(group);
      // The end ramps reach an end ramp's run past the deck.
      this.sections.push({ group, detail, z0: z0 - (i === 0 ? B.endRamp : 0), z1: z1 + (i === spans.length - 1 ? B.endRamp : 0) });
    });

    // Lamp lenses: warm at night, dark by day (no lights: the shader glows). Drawn with the nearest section's detail.
    if (lenses.length) {
      const lens = this.own(new THREE.MeshBasicNodeMaterial());
      lens.colorNode = vec3(0.16, 0.15, 0.13).add(vec3(1, 0.86, 0.62).mul(this.glow).mul(5));
      const lensMesh = new THREE.Mesh(this.own(mergeGeometries(lenses, false)!), lens);
      for (const g of lenses) g.dispose();
      lensMesh.name = 'strip-boardwalk-lamps';
      this.group.add(lensMesh);
    }

    this.group.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (g) this.triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.owned.push(d);
    return d;
  }

  dispose(): void {
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}
