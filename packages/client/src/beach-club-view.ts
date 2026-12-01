import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PropMeshes } from './props-mesh';
import { clubKind, CLUB_LOOSE, knockableFixture, type KnockableProp, type PropPose, CLUB_DECK, CLUB_FIXTURES, CLUB_PIT, CLUB_POOL, CLUB_POOL_SURFACE, CLUB_STAGE, CLUB_TEMPO, fixtureBase, poolBands, type Fixture } from '@game/shared';

/**
 * The club's party lighting at night, high over the dance floor and the pool: lights from the street lamps' pool
 * (street-lights.ts), so the crowd is lit without adding a light to every shader.
 */
export const CLUB_LAMPS: readonly { x: number; y: number; z: number }[] = [
  { x: CLUB_STAGE.x, y: 7, z: -207.2 },
  { x: 51.5, y: 7, z: -199.8 },
];

const std = (params: THREE.MeshStandardNodeMaterialParameters): THREE.MeshStandardNodeMaterial => new THREE.MeshStandardNodeMaterial({ metalness: 0, ...params });

type Box = [w: number, h: number, d: number, x: number, y: number, z: number];

/** Limestone paving: 60 cm slabs with fine joints, for the deck's top. */
function pavingTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = '#e9dfc8';
  g.fillRect(0, 0, 128, 128);
  for (let i = 0; i < 900; i++) {
    const v = 200 + ((i * 7919) % 40);
    g.fillStyle = `rgba(${v},${v - 8},${v - 30},0.12)`;
    g.fillRect((i * 104729) % 128, (i * 15485863) % 128, 2, 2);
  }
  g.strokeStyle = 'rgba(150,135,110,0.55)';
  g.lineWidth = 1.5;
  g.strokeRect(0, 0, 128, 128);
  g.beginPath();
  g.moveTo(0, 64);
  g.lineTo(128, 64);
  g.moveTo(64, 0);
  g.lineTo(64, 64);
  g.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/** The LED portal behind the decks: a warm-to-violet gradient with vertical light bars. */
function portalTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 16;
  const g = canvas.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 256, 0);
  grad.addColorStop(0, '#ff6a3d');
  grad.addColorStop(0.5, '#ff3fa4');
  grad.addColorStop(1, '#7a5cff');
  g.fillStyle = grad;
  g.fillRect(0, 0, 256, 16);
  g.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = 0; x < 256; x += 8) g.fillRect(x + 6, 0, 2, 16);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Harbor Key Beach Club: the limestone deck with its stairs, the wading pool, the bar under its pergola, cabanas on the
 * bay side, lounges, and the DJ stage with line arrays, an LED portal and festoon lights over the dance floor. All of
 * it from the shared layout, so it stands exactly where the server's colliders are. About a dozen draws, built once;
 * update() pulses the portal and the bulbs on the music's beat.
 */
export class BeachClubView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly textures: THREE.Texture[] = [];
  private readonly portal: THREE.MeshStandardNodeMaterial;
  private readonly bulbs: THREE.MeshStandardNodeMaterial;
  /** The loose furniture (stools, sofas, daybeds, a table), which cars knock about: knockable props. */
  private readonly loose: PropMeshes | null = null;

  /** `loose` are the club's knockable props (shared/props.ts), drawn so they can tumble. */
  constructor(shadows: boolean, private readonly drawDistance = Infinity, loose: readonly KnockableProp[] = []) {
    this.group.name = 'beach-club';
    const D = CLUB_DECK;
    const P = CLUB_POOL;
    const S = CLUB_STAGE;
    const top = (f: Fixture): number => fixtureBase(f);

    // The deck: slabs round the pool (limestone sides) and a paved top.
    const stone: Box[] = [];
    const [dw, de, dn, ds] = [D.x - D.w / 2, D.x + D.w / 2, D.z - D.d / 2, D.z + D.d / 2];
    const [pw, pe, pn, ps] = [P.x - P.w / 2, P.x + P.w / 2, P.z - P.d / 2, P.z + P.d / 2];
    const slab = (w: number, e: number, n: number, s: number, t: number, b = 0): Box => [e - w, t - b, s - n, (w + e) / 2, (t + b) / 2, (n + s) / 2];
    stone.push(slab(dw, pw, dn, ds, D.y - 0.02), slab(pe, de, dn, ds, D.y - 0.02), slab(pw, pe, dn, pn, D.y - 0.02), slab(pw, pe, ps, ds, D.y - 0.02));
    stone.push(slab(S.x - S.w / 2, S.x + S.w / 2, S.z - S.d / 2, S.z + S.d / 2, D.y + S.rise, D.y));
    for (const f of CLUB_FIXTURES) {
      if (f.kind === 'pylon' || (f.kind === 'planter' && !knockableFixture(f))) stone.push([f.w, f.h, f.d, f.x, top(f) + f.h / 2, f.z]);
      if (f.kind === 'lintel') stone.push([f.w, f.h - f.bottom!, f.d, f.x, top(f) + (f.bottom! + f.h) / 2, f.z]);
    }
    const stoneMat = std({ color: 0xe3d7bd, roughness: 0.85 });
    const blackMat = std({ color: 0x1a1a1c, roughness: 0.5 });
    const greenMat = std({ color: 0x41703c, roughness: 0.95 });
    this.materials.push(greenMat);
    this.boxes(stone, stoneMat, shadows);

    const paving = pavingTexture();
    this.textures.push(paving);
    paving.repeat.set(D.w / 0.6, D.d / 0.6);
    const deckTop = new THREE.PlaneGeometry(D.w, D.d).rotateX(-Math.PI / 2);
    // Cut the pool out of the paving by using four strips, so the water shows through.
    const strips: THREE.BufferGeometry[] = [];
    const strip = (w: number, e: number, n: number, s: number): void => {
      const g = new THREE.PlaneGeometry(e - w, s - n).rotateX(-Math.PI / 2).translate((w + e) / 2, D.y, (n + s) / 2);
      // World-scaled UVs, so the slabs line up across strips.
      const uv = g.attributes.uv as THREE.BufferAttribute;
      const pos = g.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < uv.count; i++) uv.setXY(i, (pos.getX(i) - dw) / 0.6 / (D.w / 0.6), (pos.getZ(i) - dn) / 0.6 / (D.d / 0.6));
      strips.push(g);
    };
    strip(dw, pw, dn, ds);
    strip(pe, de, dn, ds);
    strip(pw, pe, dn, pn);
    strip(pw, pe, ps, ds);
    deckTop.dispose();
    const paved = mergeGeometries(strips)!;
    for (const g of strips) g.dispose();
    this.add(paved, std({ map: paving, roughness: 0.8 }), false, true);

    // The pool, sunk into the sand: a tiled basin (the floor's bands from the entry steps to the deep end, the risers
    // between them, and the walls) and the water.
    const deep = D.y - CLUB_PIT.floor;
    const tile: Box[] = [
      [0.02, deep, P.d, pw + 0.01, CLUB_PIT.floor + deep / 2, P.z],
      [0.02, deep, P.d, pe - 0.01, CLUB_PIT.floor + deep / 2, P.z],
      [P.w, deep, 0.02, P.x, CLUB_PIT.floor + deep / 2, ps - 0.01],
    ];
    let above: number = D.y;
    for (const band of poolBands()) {
      tile.push([P.w, 0.02, band.south - band.north, P.x, band.top, (band.north + band.south) / 2]);
      // The riser up to the band before (the deck's edge, for the first): it faces the deep end.
      tile.push([P.w, above - band.top, 0.02, P.x, (above + band.top) / 2, band.north + 0.01]);
      above = band.top;
    }
    this.boxes(tile, std({ color: 0x67c4c8, roughness: 0.35 }), false);
    const water = new THREE.PlaneGeometry(P.w, P.d).rotateX(-Math.PI / 2).translate(P.x, CLUB_POOL_SURFACE, P.z);
    this.add(water, std({ color: 0x3fb7c9, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.55, emissive: 0x1a6f7a, emissiveIntensity: 0.25, depthWrite: false }), false, false);

    // Teak: the pergola's slats, posts, back bar, stools, daybeds, tables and sofa frames.
    const wood: Box[] = [];
    const canvas: Box[] = [];
    const black: Box[] = [];
    const onyx: Box[] = [];
    const furniture = (f: Fixture, b: number, wood: Box[], canvas: Box[], stoneP: Box[] = [], blackP: Box[] = [], greenP: Box[] = []): void => {
      switch (f.kind) {
        case 'table':
          wood.push([f.w, f.h, f.d, f.x, b + f.h / 2, f.z]);
          break;
        case 'stool':
          wood.push([0.08, f.h - 0.06, 0.08, f.x, b + (f.h - 0.06) / 2, f.z], [f.w, 0.06, f.d, f.x, b + f.h - 0.03, f.z]);
          break;
        case 'daybed':
          wood.push([f.w, 0.25, f.d, f.x, b + 0.125, f.z]);
          canvas.push([f.w - 0.1, f.h - 0.25, f.d - 0.1, f.x, b + 0.25 + (f.h - 0.25) / 2, f.z]);
          break;
        case 'sofa': {
          wood.push([f.w, 0.2, f.d, f.x, b + 0.1, f.z]);
          canvas.push([f.w - 0.08, 0.22, f.d - 0.08, f.x, b + 0.31, f.z]);
          // Backrest on the side away from the table (towards the deck's edge or the bar).
          const back = f.x > CLUB_DECK.x ? (f.z > -209.2 ? 1 : -1) : f.z > -209.9 ? 1 : -1;
          canvas.push([f.w, f.h - 0.2, 0.18, f.x, b + 0.2 + (f.h - 0.2) / 2, f.z + back * (f.d / 2 - 0.09)]);
          break;
        }
        case 'planter':
          stoneP.push([f.w, f.h, f.d, f.x, b + f.h / 2, f.z]);
          greenP.push([f.w - 0.1, 0.35, f.d - 0.1, f.x, b + f.h + 0.17, f.z]);
          break;
        case 'booth':
        case 'speaker':
          blackP.push([f.w, f.h, f.d, f.x, b + f.h / 2, f.z]);
          break;
        case 'cabana':
          // The roof and its drapes, and the four posts that carry it.
          canvas.push([f.w, f.h - f.bottom!, f.d, f.x, b + (f.bottom! + f.h) / 2, f.z]);
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) canvas.push([0.3, f.bottom! - 0.1, 0.05, f.x + sx * (f.w / 2 - 0.15), b + (f.bottom! + 0.1) / 2, f.z + sz * (f.d / 2 - 0.05)]);
          for (const p of CLUB_FIXTURES) if (p.of === 'cabana' && Math.abs(p.x - f.x) < 2 && Math.abs(p.z - f.z) < 2) wood.push([p.w, p.h, p.d, p.x, b + p.h / 2, p.z]);
          break;
        default:
          break;
      }
    };
    for (const f of CLUB_FIXTURES) {
      const b = top(f);
      if (knockableFixture(f) || f.of === 'cabana') continue;
      if (f.kind === 'table') {
        // The fire bowl's table: fixed.
        furniture(f, b, wood, canvas);
        continue;
      }
      switch (f.kind) {
        case 'shelf':
          wood.push([f.w, f.h, f.d, f.x, b + f.h / 2, f.z]);
          // Lit glass shelves of bottles on the bar side.
          for (const y of [1.35, 1.85, 2.35]) onyx.push([0.04, 0.1, f.d - 0.3, f.x + f.w / 2 + 0.02, b + y, f.z]);
          break;
        case 'post':
        case 'return':
          wood.push([f.w, f.h, f.d, f.x, b + f.h / 2, f.z]);
          break;
        case 'pergola':
          // Slats across the bar, on two beams.
          for (const s of [-1, 1]) wood.push([0.12, 0.16, f.d, f.x + s * (f.w / 2 - 0.1), b + f.bottom! + 0.08, f.z]);
          for (let z = f.z - f.d / 2 + 0.2; z <= f.z + f.d / 2 - 0.1; z += 0.45) wood.push([f.w, 0.06, 0.08, f.x, b + f.h - 0.03, z]);
          break;
        case 'counter':
          onyx.push([f.w, f.h - 0.06, f.d, f.x, b + (f.h - 0.06) / 2, f.z]);
          black.push([f.w + 0.1, 0.06, f.d + 0.06, f.x + 0.05, b + f.h - 0.03, f.z]);
          break;
        case 'portalPost':
        case 'lightPost':
          black.push([f.w, f.h, f.d, f.x, b + f.h / 2, f.z]);
          break;
        default:
          break;
      }
    }
    const woodMat = std({ color: 0x8a5d3b, roughness: 0.7 });
    const canvasMat = std({ color: 0xf2ede2, roughness: 0.9 });
    this.materials.push(woodMat, canvasMat);
    this.boxes(wood, woodMat, shadows);
    this.boxes(canvas, canvasMat, shadows);
    // The loose furniture, each piece in its own frame (foot at the origin) so it can be knocked about.
    if (loose.length) {
      const parts = (prop: KnockableProp): THREE.BufferGeometry[][] => {
        const f = CLUB_LOOSE.find((l) => l.x === prop.x && l.z === prop.z && clubKind(l) === prop.kind)!;
        // Built where it stands (the sofa's backrest side depends on that), then brought to its own frame.
        const lists: [Box[], Box[], Box[], Box[], Box[]] = [[], [], [], [], []];
        furniture(f, 0, lists[0], lists[1], lists[2], lists[3], lists[4]);
        for (const b of lists.flat()) [b[3], b[5]] = [b[3] - f.x, b[5] - f.z];
        return lists.map((list) =>
          list.map(([bw, bh, bd, x, y, z]) => {
            const g = new THREE.BoxGeometry(bw, bh, bd).translate(x, y, z);
            const flat = g.toNonIndexed();
            g.dispose();
            flat.deleteAttribute('uv');
            return flat;
          }),
        );
      };
      this.loose = new PropMeshes(loose, [woodMat, canvasMat, stoneMat, blackMat, greenMat], parts, ['club-loose-wood', 'club-loose-canvas', 'club-loose-stone', 'club-loose-black', 'club-loose-green'], D.y);
      for (const mesh of this.loose.meshes) {
        mesh.castShadow = shadows;
        mesh.receiveShadow = true;
        this.group.add(mesh);
      }
    }
    this.boxes(black, blackMat, shadows);
    this.boxes(onyx, std({ color: 0xf3dfbf, roughness: 0.25, emissive: 0xffb36b, emissiveIntensity: 0.55 }), false);

    // The LED portal over the stage, and the fire bowl on the sunset lounge's table.
    const portalTex = portalTexture();
    this.textures.push(portalTex);
    this.portal = std({ map: portalTex, emissiveMap: portalTex, emissive: 0xffffff, emissiveIntensity: 1.2, roughness: 0.6 });
    const pf = CLUB_FIXTURES.find((f) => f.kind === 'portal')!;
    this.add(new THREE.BoxGeometry(pf.w, pf.h - pf.bottom!, pf.d).translate(pf.x, top(pf) + (pf.bottom! + pf.h) / 2, pf.z), this.portal, shadows, false);
    const bowl = CLUB_FIXTURES.find((f) => f.fireBowl)!;
    this.add(new THREE.CylinderGeometry(0.28, 0.22, 0.14, 16).translate(bowl.x, top(bowl) + bowl.h + 0.07, bowl.z), std({ color: 0x3a2a1c, emissive: 0xff7a26, emissiveIntensity: 1.4, roughness: 0.8 }), false, false);

    // Festoon bulbs strung between the four poles round the dance floor, sagging between them.
    const poles = CLUB_FIXTURES.filter((f) => f.kind === 'lightPost');
    const pairs: [Fixture, Fixture][] = [];
    for (let i = 0; i < poles.length; i++) for (let j = i + 1; j < poles.length; j++) pairs.push([poles[i]!, poles[j]!]);
    const points: THREE.Vector3[] = [];
    for (const [a, b] of pairs) {
      const span = Math.hypot(b.x - a.x, b.z - a.z);
      const n = Math.max(4, Math.round(span / 0.55));
      for (let k = 1; k < n; k++) {
        const t = k / n;
        const y = top(a) + a.h - 0.1 - 0.55 * 4 * t * (1 - t);
        points.push(new THREE.Vector3(a.x + (b.x - a.x) * t, y, a.z + (b.z - a.z) * t));
      }
    }
    this.bulbs = std({ color: 0xfff1cf, emissive: 0xffd88a, emissiveIntensity: 2.2, roughness: 0.4 });
    this.materials.push(this.bulbs);
    const bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.045, 8, 6), this.bulbs, points.length);
    const m = new THREE.Matrix4();
    points.forEach((p, i) => bulbs.setMatrixAt(i, m.makeTranslation(p.x, p.y, p.z)));
    bulbs.instanceMatrix.needsUpdate = true;
    this.group.add(bulbs);
  }

  private boxes(list: readonly Box[], material: THREE.Material, cast: boolean): void {
    if (!list.length) {
      material.dispose();
      return;
    }
    const parts = list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z));
    this.add(mergeGeometries(parts)!, material, cast, true);
    for (const p of parts) p.dispose();
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, cast: boolean, receive: boolean): void {
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive || cast;
    this.group.add(mesh);
    if (!this.materials.includes(material)) this.materials.push(material);
  }

  /** A knocked piece of loose furniture at `pose`, or standing again with null. */
  placeProp(id: number, pose: PropPose | null): void {
    this.loose?.place(id, pose);
  }

  /** Pulses the portal and the bulbs on the beat (`seconds` on the world clock, so every client is in step). */
  update(seconds: number, camera?: { x: number; z: number }): void {
    // Past the draw distance (to the deck's nearest edge) the club isn't drawn: a dozen draws saved on the far side of the bay.
    if (camera) {
      const D = CLUB_DECK;
      const dx = Math.max(0, Math.abs(camera.x - D.x) - D.w / 2);
      const dz = Math.max(0, Math.abs(camera.z - D.z) - D.d / 2);
      this.group.visible = Math.hypot(dx, dz) < this.drawDistance;
      if (!this.group.visible) return;
    }
    const beat = (seconds * CLUB_TEMPO) / 60;
    const kick = Math.exp(-(beat % 1) * 5);
    this.portal.emissiveIntensity = 0.9 + 0.8 * kick;
    this.bulbs.emissiveIntensity = 2 + 0.4 * Math.sin(beat * Math.PI * 0.5);
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
