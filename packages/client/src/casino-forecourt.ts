import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { uniform } from 'three/tsl';
import { COURTYARD_BEDS, COURTYARD_HEDGES, COURTYARD_TOPIARY, CASINO_DOOR, FORECOURT_SLAB, FORECOURT_STATUES, FOUNTAIN, FOUNTAIN_POOL, VALET_STAND } from '@game/shared';
import type { AssetLibrary } from './assets';
import { CasinoFountainView, FOUNTAIN_TOP } from './casino-fountain';
import { FoliageView } from './foliage';
import { basinStone, CasinoBasinsView } from './casino-basins';
import { InteriorMaterials } from './interior-kit';

/** The museum scan of the Young Centaur (CC0, Wawel Royal Castle): a bronze-toned figure on the fountain's top. */
export const CENTAUR_MODEL = 'young-centaur';
/** How near the camera comes before the forecourt's stone and asphalt textures download (m from the fountain): short of the mainland spawn (~102 m), so the first download is untouched. */
const WAKE_RANGE = 75;

/**
 * Gives flat ground pieces UVs in world metres (x, -z on the level, along the face on the sides), so a tiling texture
 * set runs on across the slab, the apron and the plinths at its real scale instead of stretching once per piece.
 */
export function metreUvs(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const pos = g.getAttribute('position') as THREE.BufferAttribute;
  const nrm = g.getAttribute('normal') as THREE.BufferAttribute | undefined;
  const uv = new Float32Array(pos.count * 2);
  for (let k = 0; k < pos.count; k++) {
    const x = pos.getX(k), y = pos.getY(k), z = pos.getZ(k);
    const flat = !nrm || Math.abs(nrm.getY(k)) > 0.5;
    uv[k * 2] = flat ? x : x + z;
    uv[k * 2 + 1] = flat ? -z : y;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  return g;
}

/** How tall the statue stands on its pedestal, metres. */
const CENTAUR_HEIGHT = 5.4;
/** The top of the pedestal's stem. */
const PEDESTAL_TOP = FOUNTAIN_TOP;

const std = (color: number, roughness: number, metalness = 0, emissive = 0x000000, emissiveIntensity = 1): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cylinder = (rTop: number, rBottom: number, h: number, x: number, y: number, z: number, segments = 24): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(rTop, rBottom, h, segments).translate(x, y + h / 2, z);
const flatRing = (inner: number, outer: number, y: number): THREE.BufferGeometry => new THREE.RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2).translate(FOUNTAIN.x, y, FOUNTAIN.z);

/** The bronze statues that flank the approach, on low plinths (their collision is in FORECOURT_STATICS), and the planters that line the courtyard. */
const STATUE_SPOTS = FORECOURT_STATUES;
const PLANTER_SPOTS: readonly { x: number; z: number }[] = [
  { x: -112.6, z: 30 },
  { x: -112.6, z: 58 },
  { x: -79, z: 27 },
  { x: -79, z: 36 },
  { x: -79, z: 52 },
  { x: -79, z: 61 },
];

/**
 * Palma de Sal's forecourt: the centaur fountain in the middle of the valet loop, the valet stand and the
 * gold bollards round the loop. Collision matches FORECOURT_STATICS in shared. Built once with the world: five draws
 * and eight small jets. The centaur is the scanned museum statue once it loads; without assets (or while it loads) an
 * abstract gold figure made of primitives stands in.
 */
export class CasinoForecourtView {
  readonly group = new THREE.Group();
  /** 0 by day to 1 at night, for the forecourt's lit water (shared by its fountain and basins' shaders). */
  readonly night = uniform(0);
  private readonly materials: THREE.Material[] = [];

  /** The statue, once loaded: its geometry and textures belong to the asset library, not to this view. */
  private statue: THREE.Object3D | null = null;
  private props: THREE.Object3D[] = [];
  private disposed = false;
  private readonly fountain: CasinoFountainView;
  private readonly foliage: FoliageView;
  private readonly basins: CasinoBasinsView;
  /** The paving's texture sets, downloaded once the camera comes within WAKE_RANGE. */
  private readonly mats: InteriorMaterials | null;
  private lazy: { material: THREE.MeshStandardNodeMaterial; name: string; o: Parameters<InteriorMaterials['dress']>[2] }[] = [];

  constructor(shadows: boolean, assets: AssetLibrary | null = null, lod = 0) {
    this.group.name = 'palma-forecourt';
    const { x: fx, z: fz } = FOUNTAIN;
    const stone: THREE.BufferGeometry[] = [];
    const paving: THREE.BufferGeometry[] = [];
    const marble: THREE.BufferGeometry[] = [];
    const gold: THREE.BufferGeometry[] = [];
    const dark: THREE.BufferGeometry[] = [];
    const awning: THREE.BufferGeometry[] = [];
    const bronze: THREE.BufferGeometry[] = [];
    const lamps: THREE.BufferGeometry[] = [];

    // The forecourt slab from the tower to the sidewalk, with the loop paved darker and edged in gold.
    stone.push(box(FORECOURT_SLAB.hx * 2, 0.02, FORECOURT_SLAB.hz * 2, FORECOURT_SLAB.x, 0.01, FORECOURT_SLAB.z));
    paving.push(flatRing(FOUNTAIN.loopInner, FOUNTAIN.loopOuter, 0.025));
    // The courtyard's inlay: a pale terrazzo apron round the loop with gold lines radiating from the fountain, and a gold border to the slab.
    stone.push(flatRing(FOUNTAIN.loopOuter + 0.12, FOUNTAIN.loopOuter + 2.6, 0.022));
    for (let i = 0; i < 24; i++) {
      const a = (i / 24) * Math.PI * 2;
      const r0 = FOUNTAIN.loopOuter + 0.2;
      const len = FOUNTAIN.loopOuter + 2.4 - r0;
      gold.push(new THREE.BoxGeometry(len, 0.01, 0.1).rotateY(-a).translate(fx + Math.cos(a) * (r0 + len / 2), 0.035, fz + Math.sin(a) * (r0 + len / 2)));
    }
    {
      const sl = FORECOURT_SLAB;
      const e = 0.4;
      gold.push(
        box(sl.hx * 2, 0.012, 0.12, sl.x, 0.035, sl.z - sl.hz + e),
        box(sl.hx * 2, 0.012, 0.12, sl.x, 0.035, sl.z + sl.hz - e),
        box(0.12, 0.012, sl.hz * 2 - e * 2, sl.x - sl.hx + e, 0.035, sl.z),
      );
    }
    gold.push(flatRing(FOUNTAIN.loopOuter, FOUNTAIN.loopOuter + 0.12, 0.03), flatRing(FOUNTAIN.loopInner - 0.12, FOUNTAIN.loopInner, 0.03));

    // The fountain itself (granite, water, geysers, arcs, mist) is its own view; the marble kerb and coping round it are here,
    // in white marble like the garden pool's: a low ring (outer face and top) with a gold lip on the water side. The
    // kerb's inner face, the floor and the water are the fountain view's.
    {
      const P = FOUNTAIN_POOL;
      const top = P.wallTop - 0.02;
      const corner = (r: number, y: number): THREE.Vector2[] => [new THREE.Vector2(r, y), new THREE.Vector2(r, y)];
      // Bottom to top outside (normals out), then across the top (up). Corners doubled so they stay sharp.
      const profile = [new THREE.Vector2(P.outer - 0.2, 0), ...corner(P.outer - 0.3, top), new THREE.Vector2(P.inner, top)];
      const kerb = new THREE.LatheGeometry(profile, 96).translate(fx, 0, fz);
      kerb.computeVertexNormals();
      marble.push(kerb);
    }
    marble.push(flatRing(FOUNTAIN_POOL.inner + 0.1, FOUNTAIN_POOL.outer, FOUNTAIN_POOL.wallTop));
    gold.push(flatRing(FOUNTAIN_POOL.inner - 0.02, FOUNTAIN_POOL.inner + 0.1, FOUNTAIN_POOL.wallTop + 0.01));
    // Light under the coping and round the paving's gold edge, so the courtyard glows after dark.
    lamps.push(flatRing(FOUNTAIN_POOL.outer + 0.01, FOUNTAIN_POOL.outer + 0.17, 0.05), flatRing(FOUNTAIN.loopInner - 0.5, FOUNTAIN.loopInner - 0.3, 0.05));
    // The porte-cochere: a bronze fan shell cantilevered from the tower's wall over the door, ribbed like a scallop, gold-rimmed
    // and lit from below. Nothing stands under it: the door's walk and the loop stay clear.
    {
      const cx = -113.4, cz = CASINO_DOOR.z, rad = 8.2, y0 = 6.1;
      const profile: THREE.Vector2[] = [];
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        profile.push(new THREE.Vector2(0.05 + rad * t, y0 + 0.9 * Math.pow(t, 0.8) - (t > 0.9 ? (t - 0.9) * 6 : 0)));
      }
      bronze.push(new THREE.LatheGeometry(profile, 16, 0, Math.PI).translate(cx, 0, cz));
      const rim = profile[profile.length - 1]!;
      gold.push(new THREE.TorusGeometry(rim.x, 0.1, 6, 24, Math.PI).rotateX(Math.PI / 2).rotateY(-Math.PI / 2).translate(cx, rim.y + 0.04, cz));
      for (let i = 0; i <= 16; i++) {
        const a = (i / 16) * Math.PI;
        const len = rad;
        gold.push(new THREE.BoxGeometry(len, 0.07, 0.09).translate(len / 2, 0, 0).rotateY(Math.PI / 2 - a).translate(cx, y0 - 0.06 + 0.9 * 0.1, cz));
      }
      lamps.push(new THREE.TorusGeometry(rim.x - 0.5, 0.06, 6, 24, Math.PI).rotateX(Math.PI / 2).rotateY(-Math.PI / 2).translate(cx, rim.y - 0.25, cz));
    }
    const scanned = !!assets?.has(CENTAUR_MODEL);
    if (!scanned) gold.push(...this.centaur(fx, PEDESTAL_TOP, fz));
    // Bollards with lamp heads round the outside of the loop, clear of the door and the valet.
    for (let i = 0; i < 20; i++) {
      const a = Math.PI / 2 + ((i + 0.5) / 20) * Math.PI * 2;
      const x = fx + Math.cos(a) * (FOUNTAIN.loopOuter + 0.45);
      const z = fz + Math.sin(a) * (FOUNTAIN.loopOuter + 0.45);
      if (Math.hypot(x - CASINO_DOOR.x, z - CASINO_DOOR.z) < 4 || Math.hypot(x - VALET_STAND.x, z - VALET_STAND.z) < 1.4) continue;
      gold.push(cylinder(0.07, 0.09, 0.9, x, 0, z, 10));
      lamps.push(box(0.22, 0.22, 0.22, x, 0.97, z));
    }

    // The valet stand: a booth with a striped awning and a lit sign.
    const v = VALET_STAND;
    dark.push(box(v.hx * 2, v.height - 0.5, v.hz * 2, v.x, (v.height - 0.5) / 2, v.z));
    gold.push(box(v.hx * 2 + 0.08, 0.1, v.hz * 2 + 0.08, v.x, 1.05, v.z), box(v.hx * 2 + 0.3, 0.12, v.hz * 2 + 0.3, v.x, v.height - 0.5, v.z));
    for (let i = 0; i < 4; i++) awning.push(box(0.5, 0.06, v.hz * 2 + 0.7, v.x - 0.75 + i * 0.5, v.height - 0.4, v.z + 0.05));
    // The sign faces east, to the street the forecourt opens onto.
    dark.push(box(0.04, 0.5, v.hz * 2 + 0.02, v.x + v.hx + 0.02, v.height - 0.05, v.z));

    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.4), new THREE.MeshBasicNodeMaterial({ map: this.label('VALET'), transparent: true }));
    sign.position.set(v.x + v.hx + 0.05, v.height - 0.05, v.z);
    sign.rotation.y = Math.PI / 2;
    this.group.add(sign);


    // The courtyard's landscaping. Travertine panels are cut by thin gold lines (broken where the valet loop's apron lies),
    // a white marble walk runs from the loop to the door, boxwood hedges edge the slab, rose beds and topiary soften it, and
    // two cascade basins (casino-basins.ts) flank the walk.
    const soil: THREE.BufferGeometry[] = [];
    const foliage = new FoliageView('palma-forecourt-foliage', { shadows, lod, assets }, 11);
    this.foliage = foliage;
    {
      const sl = FORECOURT_SLAB;
      const x0 = sl.x - sl.hx + 0.4, x1 = sl.x + sl.hx - 0.4, z0 = sl.z - sl.hz + 0.4, z1 = sl.z + sl.hz - 0.4;
      const clear = FOUNTAIN.loopOuter + 2.8;
      const segs = (a0: number, a1: number, c: number, d: number): [number, number][] => {
        if (Math.abs(d) >= clear) return [[a0, a1]];
        const half = Math.sqrt(clear * clear - d * d);
        const out: [number, number][] = [];
        if (c - half - a0 > 0.3) out.push([a0, Math.min(a1, c - half)]);
        if (a1 - (c + half) > 0.3) out.push([Math.max(a0, c + half), a1]);
        return out;
      };
      for (let z = z0 + 4; z < z1 - 1; z += 4) for (const [a, b] of segs(x0, x1, fx, z - fz)) gold.push(box(b - a, 0.008, 0.06, (a + b) / 2, 0.034, z));
      for (let x = x0 + 4; x < x1 - 1; x += 4) for (const [a, b] of segs(z0, z1, fz, x - fx)) gold.push(box(0.06, 0.008, b - a, x, 0.034, (a + b) / 2));
    }
    marble.push(box(9.4, 0.02, 5.6, -110, 0.05, CASINO_DOOR.z));
    gold.push(box(9.4, 0.012, 0.1, -110, 0.065, CASINO_DOOR.z - 2.8), box(9.4, 0.012, 0.1, -110, 0.065, CASINO_DOOR.z + 2.8));
    for (const h of COURTYARD_HEDGES) {
      foliage.hedge(h.x, h.z, h.hx, h.hz, 0, h.hy * 2);
      // Clipped boxwood balls on the crown, evenly spaced.
      const balls = Math.round((h.hx * 2) / 5.8);
      for (let i = 0; i < balls; i++) foliage.ball(h.x - h.hx + ((i + 0.5) * h.hx * 2) / balls, h.hy * 2 + 0.38, h.z, 0.62, 0.55, 0.62);
      gold.push(box(h.hx * 2 + 0.2, 0.06, h.hz * 2 + 0.2, h.x, 0.03, h.z));
    }
    for (const b of COURTYARD_BEDS) {
      marble.push(box(b.hx * 2 + 0.25, 0.28, b.hz * 2 + 0.25, b.x, 0.14, b.z));
      soil.push(box(b.hx * 2, 0.34, b.hz * 2, b.x, 0.17, b.z));
      for (let i = 0; i < 7; i++) foliage.rose(b.x - b.hx + 0.6 + (i / 6) * (b.hx * 2 - 1.2), 0.3, b.z + (i % 2 ? 0.25 : -0.25), 0.9 + (i % 3) * 0.1);
    }
    for (const t of COURTYARD_TOPIARY) {
      gold.push(cylinder(0.32, 0.38, 0.5, t.x, 0, t.z, 12));
      foliage.ball(t.x, 1.3, t.z, 0.8, 0.85, 0.8);
      foliage.ball(t.x, 2.3, t.z, 0.48, 0.5, 0.48);
    }
    basinStone(dark, gold, lamps);

    for (const p of STATUE_SPOTS) stone.push(box(1.3, 0.5, 1.3, p.x, 0.25, p.z));
    // The slab and apron are honed travertine pavers and the loop a dark asphalt drive, both real texture sets in metres
    // (flat colour read as an untextured CG plane from the street); until they arrive, the plain colours stand in.
    this.mats = assets ? new InteriorMaterials(assets, lod === 0 ? 1024 : 512, 8) : null;
    const stoneMat = std(0xe2d3b4, 0.55, 0.05);
    const pavingMat = std(0x4b4944, 0.8);
    if (this.mats) {
      for (const g of stone) metreUvs(g);
      for (const g of paving) metreUvs(g);
      this.lazy.push({ material: stoneMat, name: 'travertine-pavers', o: { color: 0xf2e6cf, roughness: 0.6, normalScale: 1.2 } });
      this.lazy.push({ material: pavingMat, name: 'asphalt', o: { color: 0x9a968e, roughness: 0.85 } });
    }
    const parts: [THREE.BufferGeometry[], THREE.Material][] = [
      [stone, stoneMat],
      [paving, pavingMat],
      [marble, std(0xf1e8d2, 0.25)],
      [gold, std(0xd6b256, 0.3, 0.85)],
      [lamps, std(0xffd58a, 0.4, 0, 0xffb84a, 2.2)],
      [dark, std(0x1b1b20, 0.45, 0.3)],
      [awning, std(0x1d5c57, 0.7)],
      [soil, std(0x4f3624, 0.95)],
      [bronze, Object.assign(std(0xa8742f, 0.3, 0.9), { side: THREE.DoubleSide })],
    ];
    for (const [geos, mat] of parts) {
      const merged = mergeGeometries(geos, false)!;
      for (const g of geos) g.dispose();
      const mesh = new THREE.Mesh(merged, mat);
      mesh.castShadow = shadows && mat !== parts[0]![1];
      mesh.receiveShadow = true;
      this.group.add(mesh);
      this.materials.push(mat);
    }

    this.basins = new CasinoBasinsView(!shadows, this.night);
    this.group.add(this.basins.group);
    this.fountain = new CasinoFountainView(shadows, !shadows, this.night);
    this.group.add(this.fountain.group);
    foliage.build();
    this.group.add(foliage.group);

    if (assets) this.dress(assets, shadows, lod);
    if (scanned) {
      void assets!
        .instantiate(CENTAUR_MODEL, lod)
        .then((model) => {
          if (this.disposed) return;
          // Fit to the pedestal: a fixed height, standing on its top, centred over the stem. The scan faces -Z, so turn it to face the street (+Z).
          model.rotation.y = Math.PI / 2;
          model.updateMatrixWorld(true);
          const box = new THREE.Box3().setFromObject(model);
          const centre = box.getCenter(new THREE.Vector3());
          const k = CENTAUR_HEIGHT / (box.max.y - box.min.y);
          model.scale.setScalar(k);
          model.position.set(fx - centre.x * k, PEDESTAL_TOP - box.min.y * k, fz - centre.z * k);
          // Gild the scan: keep its sculpted normals, drop the bronze colour for polished gold.
          model.traverse((o) => {
            o.castShadow = shadows;
            o.receiveShadow = true;
            const mesh = o as THREE.Mesh;
            const src = mesh.material as THREE.MeshStandardNodeMaterial | undefined;
            if (!mesh.isMesh || !src) return;
            const gilt = src.clone();
            gilt.map = null;
            gilt.color.set(0xe2b95a);
            gilt.metalness = 1;
            gilt.roughness = 0.24;
            mesh.material = gilt;
            this.materials.push(gilt);
          });
          this.statue = model;
          this.group.add(model);
        })
        .catch((e: unknown) => {
          console.warn('centaur statue failed to load; using the stand-in', e);
          if (this.disposed) return;
          const stand = mergeGeometries(this.centaur(fx, PEDESTAL_TOP, fz), false)!;
          const mat = std(0xd6b256, 0.3, 0.85);
          this.materials.push(mat);
          this.group.add(new THREE.Mesh(stand, mat));
        });
    }
  }

  /** An abstract rearing centaur, in gold: a horse's body and legs, an upright torso, a head and raised arms. */
  /** The Sketchfab props: bronze statues flanking the approach and vase planters along the courtyard (loaded when the assets are). */
  private dress(assets: AssetLibrary, shadows: boolean, lod: number): void {
    const fit = (model: THREE.Object3D, height: number, x: number, z: number, faceY: number): void => {
      model.rotation.y = faceY;
      model.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(model);
      const centre = box.getCenter(new THREE.Vector3());
      const k = height / (box.max.y - box.min.y);
      model.scale.setScalar(k);
      model.position.set(x - centre.x * k, -box.min.y * k, z - centre.z * k);
      model.traverse((o) => {
        o.castShadow = shadows;
        o.receiveShadow = true;
      });
      this.group.add(model);
    };
    const place = (id: string, spots: readonly { x: number; z: number }[], height: number, lift: number, facing: boolean): void => {
      if (!assets.has(id)) return;
      for (const p of spots) {
        void assets
          .instantiate(id, lod)
          .then((model) => {
            if (this.disposed) return;
            fit(model, height, p.x, p.z, facing ? Math.atan2(FOUNTAIN.x - p.x, FOUNTAIN.z - p.z) : 0);
            model.position.y += lift;
            this.props.push(model);
          })
          .catch((e: unknown) => console.warn(`${id} failed to load`, e));
      }
    };
    place('props/casino/statue-bronze-poseidon', STATUE_SPOTS, 2.6, 0.5, true);
    place('props/casino/planter-bronze-vase', PLANTER_SPOTS, 1.3, 0, false);
  }

  private centaur(x: number, y: number, z: number): THREE.BufferGeometry[] {
    const parts: THREE.BufferGeometry[] = [];
    // Horse body, tilted back as it rears.
    parts.push(new THREE.SphereGeometry(0.42, 14, 10).scale(1.5, 0.75, 0.75).rotateZ(0.35).translate(x, y + 0.05, z));
    // Hind legs planted, forelegs raised and bent.
    for (const dz of [-0.16, 0.16]) {
      parts.push(new THREE.CylinderGeometry(0.06, 0.08, 0.7, 8).rotateZ(-0.12).translate(x - 0.42, y - 0.35, z + dz));
      parts.push(new THREE.CylinderGeometry(0.05, 0.07, 0.55, 8).rotateZ(1.0).translate(x + 0.5, y + 0.28, z + dz));
    }
    // Torso, head and arms of the rider.
    parts.push(new THREE.CylinderGeometry(0.16, 0.21, 0.6, 10).translate(x + 0.45, y + 0.55, z));
    parts.push(new THREE.SphereGeometry(0.13, 10, 8).translate(x + 0.45, y + 1.0, z));
    for (const dz of [-0.24, 0.24]) parts.push(new THREE.CylinderGeometry(0.045, 0.05, 0.5, 6).rotateZ(-0.8).translate(x + 0.62, y + 0.9, z + dz));
    // Tail.
    parts.push(new THREE.ConeGeometry(0.1, 0.55, 8).rotateZ(2.2).translate(x - 0.78, y - 0.02, z));
    return parts;
  }

  private label(text: string): THREE.CanvasTexture {
    const canvas = document.createElement('canvas');
    canvas.width = 256;
    canvas.height = 96;
    const g = canvas.getContext('2d')!;
    g.fillStyle = '#ffe08a';
    g.font = 'bold 60px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillText(text, 128, 50);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  /** 0 by day to 1 at night: the fountain's and basins' lights come up. */
  setNight(night: number): void {
    this.night.value = night;
  }

  /** Downloads the paving's textures the first time the camera comes near. */
  wake(camera: THREE.Vector3): void {
    if (!this.lazy.length || !this.mats || Math.hypot(camera.x - FOUNTAIN.x, camera.z - FOUNTAIN.z) > WAKE_RANGE) return;
    for (const l of this.lazy) this.mats.dress(l.material, l.name, l.o);
    this.lazy = [];
  }

  dispose(): void {
    this.disposed = true;
    this.mats?.dispose();
    this.foliage.dispose();
    // The statue shares the asset library's geometry and textures: leave those to it.
    if (this.statue) this.group.remove(this.statue);
    for (const p of this.props) this.group.remove(p);
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const map = (mesh.material as THREE.MeshBasicNodeMaterial | undefined)?.map;
      if (map) {
        map.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
    for (const m of this.materials) m.dispose();
    this.fountain.dispose();
    this.basins.dispose();
    this.group.removeFromParent();
  }
}
