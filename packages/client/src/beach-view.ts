import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { BEACH_SETS, BEACH_UMBRELLA, createRng, HARBOR_BEACH, LOUNGER, loungerAt, shoreEdges, type BlockLayout, type Land } from '@game/shared';
import { edgeOf } from './beach-shore';

/** Metres from the beach's edge beyond which the dressing isn't drawn. */
const DRESSING_RANGE = 130;

/** Canopy colours, alternating with white panels: teal, coral, navy and sun yellow. */
const CANOPIES = [0x2a9d9a, 0xe8705a, 0x22406e, 0xf2c14e] as const;
const WHITE = new THREE.Color(0xf4f1ea);

/** Paints vertex colour onto a geometry (non-indexed or indexed, every vertex the same). */
function paint(g: THREE.BufferGeometry, c: THREE.Color): THREE.BufferGeometry {
  const n = g.getAttribute('position').count;
  const col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return g;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** One lounger in local space (head at -x): white frame and legs, and a cushion with a raised back. */
function lounger(): { frame: THREE.BufferGeometry[]; cushion: THREE.BufferGeometry[] } {
  const L = LOUNGER.length;
  const W = LOUNGER.width;
  const seat = LOUNGER.height - 0.09;
  const frame = [
    box(L, 0.05, 0.05, 0, seat, -W / 2 + 0.03),
    box(L, 0.05, 0.05, 0, seat, W / 2 - 0.03),
    ...[-1, 1].flatMap((sx) => [-1, 1].map((sz) => box(0.05, seat, 0.05, sx * (L / 2 - 0.1), seat / 2, sz * (W / 2 - 0.03)))),
  ];
  // Back rest: 0.7 m of the frame and cushion tilted up 40° at the head.
  const back = 0.7;
  const tilt = (g: THREE.BufferGeometry) => g.translate(back / 2, 0, 0).rotateZ(-0.7).translate(-L / 2 + 0.05, seat + 0.05, 0);
  const cushion = [box(L - back - 0.05, 0.08, W - 0.04, back / 2 + 0.02, seat + 0.07, 0), tilt(box(back, 0.08, W - 0.04, 0, 0.02, 0))];
  frame.push(tilt(box(back, 0.04, W, 0, -0.03, 0)));
  return { frame, cushion };
}

/** An umbrella's canopy: eight panels, alternately white and `tint`, with a short valance, over the pole. */
function canopy(tint: THREE.Color): THREE.BufferGeometry {
  const { height: H, radius: R } = BEACH_UMBRELLA;
  const panels = 8;
  const pos: number[] = [];
  const col: number[] = [];
  const rim = H - 0.42;
  for (let i = 0; i < panels; i++) {
    const a0 = (i / panels) * Math.PI * 2;
    const a1 = ((i + 1) / panels) * Math.PI * 2;
    const c = i % 2 ? WHITE : tint;
    const [x0, z0, x1, z1] = [Math.cos(a0) * R, Math.sin(a0) * R, Math.cos(a1) * R, Math.sin(a1) * R];
    // The panel (apex, then the rim, wound to face up) and the valance below its rim.
    pos.push(0, H, 0, x1, rim, z1, x0, rim, z0);
    pos.push(x0, rim, z0, x1, rim, z1, x1, rim - 0.13, z1, x0, rim, z0, x1, rim - 0.13, z1, x0, rim - 0.13, z0);
    for (let k = 0; k < 9; k++) col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/** Dune grass blades on a transparent canvas: sea oats, green at the root and straw at the tips. */
function grassTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  const rng = createRng(0x9a55);
  for (let i = 0; i < 46; i++) {
    const x = 14 + rng.next() * 100;
    const lean = (rng.next() - 0.5) * 50;
    const top = 8 + rng.next() * 60;
    const grad = g.createLinearGradient(0, 128, 0, top);
    grad.addColorStop(0, '#5f7a3a');
    grad.addColorStop(0.6, '#93a35a');
    grad.addColorStop(1, '#d7c98c');
    g.strokeStyle = grad;
    g.lineWidth = 1.5 + rng.next() * 1.8;
    g.beginPath();
    g.moveTo(x, 128);
    g.quadraticCurveTo(x + lean * 0.3, (128 + top) / 2, x + lean, top);
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Grass tufts along the inside of the beach's shore ridge, in patches, plus a few round the edges of the sand. */
export function grassTufts(lands: readonly Land[], count: number): { x: number; z: number; size: number; yaw: number }[] {
  const out: { x: number; z: number; size: number; yaw: number }[] = [];
  const rng = createRng(0xd0e5);
  const sand = lands.filter((l) => l.kind === 'sand');
  const edges = shoreEdges(lands).filter((e) => sand.some((l) => edgeOf(e, l)));
  const total = edges.reduce((s, e) => s + e.to - e.from, 0);
  if (!total) return out;
  // Patches: a run of the ridge, then a gap.
  while (out.length < count) {
    let t = rng.next() * total;
    const e = edges.find((k) => (t -= k.to - k.from) < 0) ?? edges[0]!;
    const along = e.to + t;
    const patch = 3 + rng.int(0, 6);
    for (let k = 0; k < patch && out.length < count; k++) {
      const a = Math.min(e.to - 1, Math.max(e.from + 1, along + (rng.next() - 0.5) * 6));
      const inward = 0.6 + rng.next() * 1.4;
      const [x, z] = e.axis === 'x' ? [a, e.at - e.out * inward] : [e.at - e.out * inward, a];
      out.push({ x, z, size: 0.5 + rng.next() * 0.45, yaw: rng.next() * Math.PI });
    }
  }
  return out;
}

/**
 * Harbor Key beach's dressing: the sunbed rows (shared BEACH_SETS, where the server has their colliders), with
 * umbrellas, and dune grass along the shore ridge. Three draws (frame, fabric, grass), built once; hidden past 130 m
 * (or the draw distance).
 */
export class BeachView {
  readonly group = new THREE.Group();
  private readonly geometries: THREE.BufferGeometry[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly reach: number;

  constructor(layout: BlockLayout, quality: { propShadows: boolean; drawDistance: number; tier: string }) {
    this.group.name = 'beach';
    // Sunbeds and grass are a few pixels from further off than this, whatever the tier.
    this.reach = Math.min(quality.drawDistance, DRESSING_RANGE);
    if (!layout.lands.some((l) => l.name === HARBOR_BEACH.name)) return;

    const frames: THREE.BufferGeometry[] = [];
    const fabric: THREE.BufferGeometry[] = [];
    const m = new THREE.Matrix4();
    const place = (g: THREE.BufferGeometry, x: number, z: number, yaw: number) => g.applyMatrix4(m.makeRotationY(yaw).setPosition(x, 0, z));
    for (const set of BEACH_SETS) {
      const tint = new THREE.Color(CANOPIES[set.colour % CANOPIES.length]!);
      for (const i of [0, 1]) {
        const l = loungerAt(set, i);
        const parts = lounger();
        for (const f of parts.frame) frames.push(place(paint(f.toNonIndexed(), WHITE), l.x, l.z, l.yaw));
        for (const c of parts.cushion) fabric.push(place(paint(c.toNonIndexed(), tint), l.x, l.z, l.yaw));
        for (const g of [...parts.frame, ...parts.cushion]) g.dispose();
      }
      const pole = new THREE.CylinderGeometry(0.025, 0.025, BEACH_UMBRELLA.height, 6, 1, true).translate(0, BEACH_UMBRELLA.height / 2, 0);
      frames.push(place(paint(pole.toNonIndexed(), new THREE.Color(0xd9d4c7)), set.x, set.z, 0));
      pole.dispose();
      fabric.push(place(canopy(tint), set.x, set.z, set.yaw));
    }
    // UVs aren't used (plain painted surfaces); drop them so every part merges.
    for (const g of [...frames, ...fabric]) g.deleteAttribute('uv');
    const frameMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.2 });
    const fabricMat = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.9, side: THREE.DoubleSide });
    this.mesh(frames, frameMat, 'beach-sunbed-frames', quality.propShadows);
    this.mesh(fabric, fabricMat, 'beach-sunbed-fabric', quality.propShadows);

    // Dune grass: two crossed quads per tuft, alpha-tested, lit from above so the back faces aren't dark.
    const tufts = grassTufts(layout.lands, quality.tier === 'low' ? 110 : 280);
    if (tufts.length) {
      const blades: THREE.BufferGeometry[] = [];
      const rng = createRng(0x7f7);
      for (const t of tufts) {
        for (const turn of [0, Math.PI / 2]) {
          const q = new THREE.PlaneGeometry(t.size * 1.4, t.size, 1, 1).translate(0, t.size / 2, 0);
          const n = q.getAttribute('normal');
          for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
          const shade = 0.85 + rng.next() * 0.25;
          blades.push(place(paint(q, new THREE.Color(shade, shade, shade * 0.95)), t.x, t.z, t.yaw + turn));
        }
      }
      const tex = grassTexture();
      this.textures.push(tex);
      const grassMat = new THREE.MeshStandardNodeMaterial({ map: tex, vertexColors: true, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.95 });
      this.mesh(blades, grassMat, 'beach-grass', false);
    }
  }

  private mesh(parts: THREE.BufferGeometry[], material: THREE.Material, name: string, shadows: boolean): void {
    const merged = mergeGeometries(parts);
    for (const p of parts) p.dispose();
    this.geometries.push(merged);
    this.materials.push(material);
    const mesh = new THREE.Mesh(merged, material);
    mesh.name = name;
    mesh.castShadow = shadows;
    mesh.receiveShadow = true;
    this.group.add(mesh);
  }

  /** Hides the dressing once the camera is past the draw distance from the beach. */
  update(camera: THREE.Vector3): void {
    const B = HARBOR_BEACH;
    const dx = Math.max(0, B.west - camera.x, camera.x - B.east);
    const dz = Math.max(0, B.north - camera.z, camera.z - B.south);
    this.group.visible = Math.hypot(dx, dz) < this.reach;
  }

  dispose(): void {
    this.group.removeFromParent();
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
  }
}
