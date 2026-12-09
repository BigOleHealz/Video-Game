import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform, vec3 } from 'three/tsl';
import { headBents, NP_PIER, NP_PILE, NP_WALK, northPointGround, northPointPier, northPointWalks, pierBenches, pierBents, pierLamps, walkHalf, walkPieces, walkSlope, walkTop, WATER_LEVEL, type NpWalk } from '@game/shared';
import type { AssetLibrary } from './assets';
import { obox, post, signTexture, tidy, type Rgb } from './glades-works-view';
import type { QualityTier } from './quality';
import { releaseClone } from './release';

/**
 * North Point's dune walkovers and fishing pier, drawn (shared world/north-point-works.ts has the decks and solids): each
 * walkover's ramps and landings on posts over the dune, its stair down onto the beach, and the pier on bents of
 * square-sawn piles with cross-bracing out to its T-head, lamp posts along its rail and benches on the head (the sourced
 * street bench). Code-built timber in the kit's deck and piling sets, so it costs no download; built the first time the
 * camera comes near, drawn only near, the fine timber (rail posts, rails, braces) only close up.
 */

/** Built once the camera is this near the works (m). */
const BUILD_RANGE = 1400;
/** The fine timber of a walk is left out past this (m). */
const DETAIL_RANGE = { low: 180, medium: 300, high: 420 } as const;
/** The middle of the works, and how far they reach from it. */
const CENTRE = { x: 5060, z: -2610 } as const;
const SPAN = 260;

/** Sun-bleached, salt-greyed boards; darker framing; the piles dark and wet low down. */
const SHADE = {
  boards: [0.92, 0.9, 0.82],
  frame: [0.74, 0.72, 0.64],
  piles: [0.5, 0.48, 0.42],
  dark: [0.36, 0.34, 0.3],
  metal: [0.3, 0.31, 0.3],
} as const satisfies Record<string, Rgb>;

class Parts {
  private readonly lists = new Map<string, THREE.BufferGeometry[]>();
  add(kind: keyof typeof SHADE, g: THREE.BufferGeometry, into = 'base'): void {
    const key = `${into}:${kind === 'piles' || kind === 'dark' ? 'piles' : kind === 'metal' ? 'metal' : 'wood'}`;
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

/** A piece of a walk from s to e (x), `across` it (z offset), `drop` under the deck's sloped top: middle, length on the slope, pitch. */
function piece(w: NpWalk, s: number, e: number, across: number, drop: number) {
  const [y0, y1] = [walkSlope(w, s) - drop, walkSlope(w, e) - drop];
  return { x: (s + e) / 2, y: (y0 + y1) / 2, z: w.z + across, len: Math.hypot(e - s, y1 - y0), pitch: Math.atan2(y1 - y0, e - s) };
}

/** The sand (or sea bed) under (x, z), lowest across a post's foot. */
const sand = (x: number, z: number): number => northPointGround(x, z);

/** A walk's deck, frame, posts and stair (base), and its rails (detail). */
function walkParts(parts: Parts, w: NpWalk, fine: boolean, detail: string): void {
  const half = walkHalf(w);
  const level = w.stair ? w.stair.x0 : w.east;
  // The deck in up-to-3 m lengths (cut at every knot), boards across; three stringers under; a fascia down each edge.
  for (const [s, e] of walkPieces(w, w.west, level, 3)) {
    const d = piece(w, s, e, 0, 0.035);
    parts.add('boards', obox(d.x, d.y, d.z, d.len + 0.01, 0.07, 2 * half, 0, d.pitch, true));
    for (const off of w.pier ? [-half + 0.25, -half / 3, half / 3, half - 0.25] : [-half + 0.15, 0, half - 0.15]) {
      const g = piece(w, s, e, off, w.pier ? 0.24 : 0.19);
      parts.add('frame', obox(g.x, g.y, g.z, g.len, w.pier ? 0.3 : 0.24, 0.08, 0, g.pitch));
    }
    for (const side of [-1, 1]) {
      const f = piece(w, s, e, side * (half + 0.02), 0.11);
      parts.add('frame', obox(f.x, f.y, f.z, f.len, 0.2, 0.035, 0, f.pitch));
    }
  }
  // The walkovers' posts: a pair every 3 m under the ramps and crest with a bearer across (the pier's bents are its own).
  if (!w.pier) {
    for (let x = w.west + 1.2; x < level - 0.3; x += 3) {
      const top = walkSlope(w, x) - 0.3;
      if (top - Math.max(sand(x, w.z - half), sand(x, w.z + half)) < 0.25) continue;
      for (const side of [-1, 1]) {
        const z = w.z + side * (half - 0.12);
        parts.add('piles', obox(x, (sand(x, z) - 0.7 + top) / 2, z, 0.15, top - sand(x, z) + 0.7, 0.15));
      }
      parts.add('frame', obox(x, top - 0.07, w.z, 0.12, 0.2, 2 * half + 0.3));
    }
  }
  // The stair: a tread per step (a nosing past the riser), two stringers on its slope, a post pair at its foot.
  if (w.stair) {
    const { x0, steps } = w.stair;
    for (let k = 1; k <= steps; k++) {
      const top = w.top - k * NP_WALK.rise;
      const x = x0 + (k - 0.5) * NP_WALK.tread;
      parts.add('boards', obox(x, top - 0.02, w.z, NP_WALK.tread + 0.03, 0.045, 2 * half - 0.12, 0, 0, true));
      if (fine) parts.add('frame', obox(x - NP_WALK.tread / 2 + 0.015, top - NP_WALK.rise / 2 - 0.02, w.z, 0.02, NP_WALK.rise - 0.04, 2 * half - 0.14));
    }
    const foot = w.east;
    const yFoot = w.top - steps * NP_WALK.rise;
    for (const side of [-1, 1]) {
      const z = w.z + side * (half - 0.04);
      const [ax, ay, bx, by] = [x0, w.top - 0.12, foot + 0.15, yFoot - 0.25];
      parts.add('frame', obox((ax + bx) / 2, (ay + by) / 2, z, Math.hypot(bx - ax, by - ay), 0.28, 0.06, 0, Math.atan2(by - ay, bx - ax)));
      parts.add('piles', obox(foot, (sand(foot, z) - 0.6 + yFoot - 0.1) / 2, z, 0.14, yFoot - 0.1 - sand(foot, z) + 0.6, 0.14));
    }
  }
  railParts(parts, w, w.west, w.east, fine, detail);
}

/** Rail posts every 2 m and the rails (a cap and two mid rails) both sides of a walk from a to b, following its slope. */
function railParts(parts: Parts, w: NpWalk, a: number, b: number, fine: boolean, detail: string): void {
  const half = walkHalf(w);
  const { rail } = NP_WALK;
  for (const side of [-1, 1]) {
    const across = side * (half - 0.05);
    for (let x = a + 0.06; x <= b - 0.04 + 1e-6; x += 2) {
      const top = walkSlope(w, x);
      parts.add('frame', obox(x, top + rail / 2 - 0.03, w.z + across, 0.09, rail + 0.06, 0.09), detail);
    }
    const end = b - 0.04;
    parts.add('frame', obox(end, walkSlope(w, end) + rail / 2 - 0.03, w.z + across, 0.09, rail + 0.06, 0.09), detail);
    for (const [s, e] of walkPieces(w, a, b, Infinity)) {
      const cap = piece(w, s, e, across, -(rail + 0.02));
      parts.add('frame', obox(cap.x, cap.y, cap.z, cap.len + 0.02, 0.04, 0.14, 0, cap.pitch), detail);
      for (const h of fine ? [0.36, 0.72] : [0.55]) {
        const r = piece(w, s, e, across + side * 0.02, -h);
        parts.add('frame', obox(r.x, r.y, r.z, r.len, 0.09, 0.04, 0, r.pitch), detail);
      }
    }
  }
}

/** The pier's bents and the T-head: piles, caps, braces; the head's deck, frame and rails. */
function pierParts(parts: Parts, w: NpWalk, fine: boolean): void {
  const half = walkHalf(w);
  const capY = w.top - 0.07 - 0.3 - 0.15;
  const brace = (x: number, za: number, zb: number, top: number, into: string): void => {
    // An X of 2x10s in the bent's plane, from under the cap down to a little over the high-water mark.
    const low = Math.max(WATER_LEVEL + 0.9, top - 3.6);
    for (const [z0, z1] of [[za, zb], [zb, za]] as const) {
      const [dz, dy] = [z1 - z0, low - (top - 0.25)];
      const len = Math.hypot(dz, dy);
      const g = obox(0, 0, 0, len, 0.24, 0.05, 0, Math.atan2(dy, dz));
      g.rotateY(-Math.PI / 2);
      g.translate(x + (z0 < z1 ? 0.2 : -0.2), (top - 0.25 + low) / 2, (z0 + z1) / 2);
      parts.add('frame', g, into);
    }
  };
  for (const x of pierBents(w)) {
    const zs = [w.z - (half - NP_PILE.inset), w.z + (half - NP_PILE.inset)];
    for (const z of zs) parts.add('piles', obox(x, (sand(x, z) - 1.2 + capY) / 2, z, NP_PILE.size, capY - sand(x, z) + 1.2, NP_PILE.size));
    parts.add('frame', obox(x, capY + 0.15, w.z, 0.3, 0.3, 2 * half + 0.5));
    if (fine || x % 12 < NP_PIER.bent) brace(x, zs[0]!, zs[1]!, capY, 'pier-detail');
  }
  // The T-head: its deck, its frame (joists along x), its bents of four piles under caps along z, its braces.
  const h = NP_PIER.head;
  const [cx, lx] = [(h.west + h.east) / 2, h.east - h.west];
  for (let x = h.west; x < h.east - 0.01; x += 3) {
    const e = Math.min(h.east, x + 3);
    parts.add('boards', obox((x + e) / 2, w.top - 0.035, w.z, e - x + 0.01, 0.07, 2 * h.half, 0, 0, true));
  }
  for (let z = -h.half + 0.25; z <= h.half - 0.25 + 1e-6; z += (2 * h.half - 0.5) / 7) parts.add('frame', obox(cx, w.top - 0.07 - 0.15, w.z + z, lx, 0.3, 0.08));
  for (const side of [-1, 1]) parts.add('frame', obox(cx, w.top - 0.11, w.z + side * (h.half + 0.02), lx, 0.2, 0.035));
  for (const x of [h.west - 0.02, h.east + 0.02]) parts.add('frame', obox(x, w.top - 0.11, w.z, 0.035, 0.2, 2 * h.half));
  const hb = headBents();
  for (const x of hb.xs) {
    for (const dz of hb.zs) parts.add('piles', obox(x, (sand(x, w.z + dz) - 1.2 + capY) / 2, w.z + dz, NP_PILE.size, capY - sand(x, w.z + dz) + 1.2, NP_PILE.size));
    parts.add('frame', obox(x, capY + 0.15, w.z, 0.3, 0.3, 2 * h.half + 0.4));
    for (let i = 0; i + 1 < hb.zs.length; i += fine ? 1 : 2) brace(x, w.z + hb.zs[i]!, w.z + hb.zs[i + 1]!, capY, 'pier-detail');
  }
  // The head's rails: round its three outer sides, and its landward side either side of the walk.
  const { rail } = NP_WALK;
  const railRun = (x0: number, z0: number, x1: number, z1: number): void => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const yaw = Math.atan2(-(z1 - z0), x1 - x0);
    const [mx, mz] = [(x0 + x1) / 2, (z0 + z1) / 2];
    parts.add('frame', obox(mx, w.top + rail + 0.02, mz, len + 0.1, 0.04, 0.14, yaw), 'pier-detail');
    for (const hgt of fine ? [0.36, 0.72] : [0.55]) parts.add('frame', obox(mx, w.top + hgt, mz, len, 0.09, 0.04, yaw), 'pier-detail');
    const n = Math.max(1, Math.round(len / 2));
    for (let k = 0; k <= n; k++) {
      const t = k / n;
      parts.add('frame', obox(x0 + (x1 - x0) * t, w.top + rail / 2 - 0.03, z0 + (z1 - z0) * t, 0.09, rail + 0.06, 0.09), 'pier-detail');
    }
  };
  const [e, n, s] = [h.east - 0.05, w.z - h.half + 0.05, w.z + h.half - 0.05];
  railRun(h.west + 0.05, n, e, n);
  railRun(e, n, e, s);
  railRun(e, s, h.west + 0.05, s);
  railRun(h.west + 0.05, n, h.west + 0.05, w.z - half + 0.05);
  railRun(h.west + 0.05, w.z + half - 0.05, h.west + 0.05, s);
}

export interface NorthPointWorksMaterials {
  /** The kit's deck boards and its piling timber, both tinted per vertex. */
  deck: THREE.Material;
  timber: THREE.Material;
}

export class NorthPointWorksView {
  readonly group = new THREE.Group();
  /** Night: the pier's lamps. */
  private readonly glow = uniform(0);
  private readonly owned: { dispose(): void }[] = [];
  private readonly details: { group: THREE.Group; x: number; z: number; r: number }[] = [];
  private readonly clones: THREE.Object3D[] = [];
  private built = false;
  private disposed = false;
  /** Triangles built (tests, the perf report). */
  triangles = 0;
  private readonly detailRange: number;

  constructor(
    private readonly mats: NorthPointWorksMaterials,
    private readonly tier: QualityTier,
    private readonly shadows: boolean,
    private readonly assets: AssetLibrary | null,
    /** Wakes the kit's lazy timber sets once we build. */
    private readonly wake: () => void = () => {},
  ) {
    this.group.name = 'north-point-works';
    this.group.visible = false;
    this.detailRange = DETAIL_RANGE[tier];
  }

  /** Builds when the camera first comes near; shows when in range; the fine timber only close up. */
  update(cameraX: number, cameraZ: number, cameraFar: number): void {
    const d = Math.hypot(cameraX - CENTRE.x, cameraZ - CENTRE.z) - SPAN;
    if (!this.built && d < BUILD_RANGE) this.build();
    this.group.visible = this.built && d < cameraFar * 0.8;
    if (!this.group.visible) return;
    for (const g of this.details) g.group.visible = Math.hypot(cameraX - g.x, cameraZ - g.z) - g.r < this.detailRange;
  }

  /** The works now, wherever the camera is (tests, screenshots). */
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
    const parts = new Parts();
    const walks = northPointWalks();
    walks.forEach((w, k) => walkParts(parts, w, fine, `walk${k}`));
    const pier = northPointPier();
    pierParts(parts, pier, fine);

    // Lamp posts on the pier's rail: a post, an arm over the deck and a lantern hanging from it; the lens glows at night.
    const lamps = pierLamps(pier);
    const lenses: THREE.BufferGeometry[] = [];
    for (const l of lamps) {
      const inward = Math.sign(pier.z - l.z) || 1;
      parts.add('dark', obox(l.x, l.y + 1.9, l.z, 0.14, 3.8, 0.14), 'pier-detail');
      parts.add('metal', obox(l.x, l.y + 3.72, l.z + inward * 0.35, 0.06, 0.06, 0.8), 'pier-detail');
      parts.add('metal', obox(l.x, l.y + 3.52, l.z + inward * 0.7, 0.3, 0.26, 0.3), 'pier-detail');
      lenses.push(tidy(obox(l.x, l.y + 3.37, l.z + inward * 0.7, 0.24, 0.05, 0.24), [1, 1, 1]));
    }

    // A sign at the pier's head on the crest, beside the walk.
    const signX = NP_WALK.crestWest + 3;
    const signZ = pier.z - walkHalf(pier) - 0.9;
    const signY = walkTop(pier, signX) - 0.6;
    for (const dx of [-0.85, 0.85]) parts.add('frame', obox(signX + dx, (sand(signX + dx, signZ) - 0.5 + signY + 1.6) / 2, signZ, 0.12, signY + 1.6 - sand(signX + dx, signZ) + 0.5, 0.12));

    const tin = this.own(new THREE.MeshStandardNodeMaterial({ color: 0x6d706c, metalness: 0.5, roughness: 0.55, vertexColors: true }));
    const byMat: Record<string, THREE.Material> = { wood: this.mats.deck, piles: this.mats.timber, metal: tin };
    const add = (into: THREE.Group, which: string, shadow: boolean): void => {
      for (const [mat, g] of parts.take(which)) {
        this.owned.push(g);
        const mesh = new THREE.Mesh(g, byMat[mat]!);
        mesh.name = `north-point-works-${which}-${mat}`;
        mesh.castShadow = shadow && this.shadows;
        mesh.receiveShadow = true;
        into.add(mesh);
      }
    };
    add(this.group, 'base', true);
    walks.forEach((w, k) => {
      const g = new THREE.Group();
      g.name = `north-point-walk-${k}`;
      add(g, `walk${k}`, this.tier === 'high');
      this.group.add(g);
      const mid = w.pier ? (w.west + NP_PIER.head.east) / 2 : (w.west + w.east) / 2;
      const r = w.pier ? (NP_PIER.head.east - w.west) / 2 : (w.east - w.west) / 2;
      this.details.push({ group: g, x: mid, z: w.z, r });
    });
    const pd = new THREE.Group();
    pd.name = 'north-point-pier-detail';
    add(pd, 'pier-detail', this.tier === 'high');
    this.group.add(pd);
    this.details.push({ group: pd, x: (pier.west + NP_PIER.head.east) / 2, z: pier.z, r: (NP_PIER.head.east - pier.west) / 2 });

    // Lamp lenses: warm at night, dark by day (no lights: the shader glows).
    const lens = this.own(new THREE.MeshBasicNodeMaterial());
    lens.colorNode = vec3(0.16, 0.15, 0.13).add(vec3(1, 0.86, 0.62).mul(this.glow).mul(5));
    const lensMesh = new THREE.Mesh(this.own(mergeGeometries(lenses, false)!), lens);
    for (const g of lenses) g.dispose();
    lensMesh.name = 'north-point-pier-lamps';
    pd.add(lensMesh);

    // The sign's board and faces.
    const tex = signTexture([['NORTH POINT PIER', 78], ['Fishing pier · open dawn to dusk', 44], ['No swimming within 100 m of the pier', 38]]);
    if (tex) this.owned.push(tex);
    const board = new THREE.Mesh(this.own(new THREE.BoxGeometry(2.1, 0.85, 0.06)), this.own(new THREE.MeshStandardNodeMaterial({ color: 0x4a3828, roughness: 0.85 })));
    const faceMat = this.own(new THREE.MeshStandardNodeMaterial({ map: tex, color: tex ? 0xffffff : 0x5a4331, roughness: 0.8 }));
    const face = new THREE.Mesh(this.own(new THREE.PlaneGeometry(2.0, 0.75)), faceMat);
    face.position.z = 0.032;
    const back = face.clone();
    back.rotation.y = Math.PI;
    back.position.z = -0.032;
    const sign = new THREE.Group();
    sign.add(board, face, back);
    sign.position.set(signX, signY + 1.2, signZ);
    sign.name = 'north-point-pier-sign';
    board.castShadow = this.shadows;
    this.group.add(sign);

    this.group.traverse((o) => {
      const g = (o as THREE.Mesh).geometry;
      if (g) this.triangles += (g.index ? g.index.count : g.getAttribute('position').count) / 3;
    });
    void this.benches(pd);
  }

  /** The sourced street bench on the T-head, facing in from its rails. */
  private async benches(parent: THREE.Group): Promise<void> {
    const a = this.assets;
    const id = 'props/street/bench';
    if (!a || !a.has(id)) return;
    for (const b of pierBenches()) {
      const o = await a.instantiate(id, this.tier === 'high' ? 0 : 1).catch(() => null);
      if (!o) return;
      if (this.disposed) {
        releaseClone(o);
        return;
      }
      const box = new THREE.Box3().setFromObject(o);
      const size = box.getSize(new THREE.Vector3());
      // Fit it to 1.8 m long, its back to the rail (the model's front is +z).
      const k = 1.8 / Math.max(size.x, size.z);
      o.scale.setScalar(k);
      o.rotation.y = b.yaw;
      o.position.set(b.x, b.y - box.min.y * k, b.z);
      o.traverse((m) => {
        if ((m as THREE.Mesh).isMesh) {
          m.castShadow = this.shadows;
          m.receiveShadow = true;
        }
      });
      this.clones.push(o);
      parent.add(o);
    }
  }

  private own<T extends { dispose(): void }>(d: T): T {
    this.owned.push(d);
    return d;
  }

  dispose(): void {
    this.disposed = true;
    for (const c of this.clones) releaseClone(c);
    this.clones.length = 0;
    for (const d of this.owned) d.dispose();
    this.owned.length = 0;
    this.group.removeFromParent();
  }
}
