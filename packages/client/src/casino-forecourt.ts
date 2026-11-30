import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { CANOPY_COLUMN, CASINO_DOOR, FORECOURT_SLAB, FOUNTAIN, VALET_STAND } from '@game/shared';
import type { AssetLibrary } from './assets';

/** The museum scan of the Young Centaur (CC0, Wawel Royal Castle): a bronze-toned figure on the fountain's top. */
export const CENTAUR_MODEL = 'young-centaur';
/** How tall the statue stands on its pedestal, metres. */
const CENTAUR_HEIGHT = 4.4;
/** The top of the pedestal's stem. */
const PEDESTAL_TOP = 2.25;

const std = (color: number, roughness: number, metalness = 0, emissive = 0x000000, emissiveIntensity = 1): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry => new THREE.BoxGeometry(w, h, d).translate(x, y, z);
const cylinder = (rTop: number, rBottom: number, h: number, x: number, y: number, z: number, segments = 24): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(rTop, rBottom, h, segments).translate(x, y + h / 2, z);
const flatRing = (inner: number, outer: number, y: number): THREE.BufferGeometry => new THREE.RingGeometry(inner, outer, 48).rotateX(-Math.PI / 2).translate(FOUNTAIN.x, y, FOUNTAIN.z);

const JETS = 8;

/** Soft vertical streaks, scrolled along the jets to read as moving water. */
function streaks(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 128;
  const g = canvas.getContext('2d')!;
  g.fillStyle = 'rgba(150,205,240,0.7)';
  g.fillRect(0, 0, 32, 128);
  for (let i = 0; i < 6; i++) {
    g.fillStyle = `rgba(255,255,255,${0.35 + (i % 3) * 0.2})`;
    g.fillRect(i * 5.3, 0, 2, 128);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

/**
 * Palma de Sal's forecourt: the tiered centaur fountain in the middle of the valet loop, the valet stand and the
 * gold bollards round the loop. Collision matches FORECOURT_STATICS in shared. Built once with the world: five draws
 * and eight small jets. The centaur is the scanned museum statue once it loads; without assets (or while it loads) an
 * abstract gold figure made of primitives stands in.
 */
export class CasinoForecourtView {
  readonly group = new THREE.Group();
  private readonly materials: THREE.Material[] = [];
  private readonly water = streaks();

  /** The statue, once loaded: its geometry and textures belong to the asset library, not to this view. */
  private statue: THREE.Object3D | null = null;
  private disposed = false;

  constructor(shadows: boolean, assets: AssetLibrary | null = null, lod = 0) {
    this.group.name = 'palma-forecourt';
    const { x: fx, z: fz } = FOUNTAIN;
    const stone: THREE.BufferGeometry[] = [];
    const paving: THREE.BufferGeometry[] = [];
    const marble: THREE.BufferGeometry[] = [];
    const gold: THREE.BufferGeometry[] = [];
    const dark: THREE.BufferGeometry[] = [];
    const awning: THREE.BufferGeometry[] = [];
    const green: THREE.BufferGeometry[] = [];
    const bronze: THREE.BufferGeometry[] = [];

    // The forecourt slab from the tower to the sidewalk, with the loop paved darker and edged in gold.
    stone.push(box(FORECOURT_SLAB.hx * 2, 0.02, FORECOURT_SLAB.hz * 2, FORECOURT_SLAB.x, 0.01, FORECOURT_SLAB.z));
    paving.push(flatRing(FOUNTAIN.loopInner, FOUNTAIN.loopOuter, 0.025));
    gold.push(flatRing(FOUNTAIN.loopOuter, FOUNTAIN.loopOuter + 0.12, 0.03), flatRing(FOUNTAIN.loopInner - 0.12, FOUNTAIN.loopInner, 0.03));

    // The fountain: a marble basin, a stepped pedestal, a bowl, and the figure on top.
    marble.push(cylinder(FOUNTAIN.basin, FOUNTAIN.basin + 0.1, 0.7, fx, 0, fz, 32));
    marble.push(cylinder(0.95, 1.05, 0.55, fx, 0.7, fz), cylinder(0.65, 0.85, 0.5, fx, 1.2, fz));
    gold.push(cylinder(0.14, 0.2, 0.55, fx, 1.7, fz, 12));
    // The green-marble pool round it: a wide low wall with a cream coping, and a gold lip on the water side.
    green.push(cylinder(FOUNTAIN.pool, FOUNTAIN.pool + 0.15, 0.5, fx, 0, fz, 48));
    marble.push(flatRing(FOUNTAIN.pool - 0.1, FOUNTAIN.pool + 0.45, 0.52));
    gold.push(flatRing(FOUNTAIN.pool - 0.22, FOUNTAIN.pool - 0.1, 0.53));
    // The porte-cochere: a bronze trumpet column that flares into a fan-ribbed canopy over the door. A lathe of a
    // curve (the trumpet's profile) with few radial segments, so each flat face reads as one rib of the fan.
    {
      const c = CANOPY_COLUMN;
      const profile: THREE.Vector2[] = [];
      for (let i = 0; i <= 12; i++) {
        const t = i / 12;
        // Slim stem for the lower third, then a sweeping flare out to the canopy's rim, which turns back down a little.
        const r = t < 0.3 ? c.radius * (1 + t) : c.radius * 1.3 + (c.spread - c.radius * 1.3) * Math.pow((t - 0.3) / 0.7, 2.2);
        const y = t < 0.3 ? t * c.height * 0.6 : c.height * (0.18 + 0.82 * Math.pow(t, 0.7)) - 0.5 * Math.pow((t - 0.3) / 0.7, 3);
        profile.push(new THREE.Vector2(r, y + 2.4));
      }
      profile.unshift(new THREE.Vector2(c.radius, 0));
      bronze.push(new THREE.LatheGeometry(profile, 18).translate(c.x, 0, c.z));
      // A gold rim round the canopy's edge.
      gold.push(new THREE.TorusGeometry(c.spread, 0.12, 6, 36).rotateX(Math.PI / 2).translate(c.x, profile[profile.length - 1]!.y + 0.1, c.z));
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
      dark.push(box(0.2, 0.2, 0.2, x, 0.95, z));
    }

    // The valet stand: a booth with a striped awning and a lit sign.
    const v = VALET_STAND;
    dark.push(box(v.hx * 2, v.height - 0.5, v.hz * 2, v.x, (v.height - 0.5) / 2, v.z));
    gold.push(box(v.hx * 2 + 0.08, 0.1, v.hz * 2 + 0.08, v.x, 1.05, v.z), box(v.hx * 2 + 0.3, 0.12, v.hz * 2 + 0.3, v.x, v.height - 0.5, v.z));
    for (let i = 0; i < 4; i++) awning.push(box(0.5, 0.06, v.hz * 2 + 0.7, v.x - 0.75 + i * 0.5, v.height - 0.4, v.z + 0.05));
    dark.push(box(v.hx * 2 + 0.02, 0.5, 0.04, v.x, v.height - 0.05, v.z + v.hz + 0.02));

    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.4), new THREE.MeshBasicNodeMaterial({ map: this.label('VALET'), transparent: true }));
    sign.position.set(v.x, v.height - 0.05, v.z + v.hz + 0.05);
    this.group.add(sign);

    const parts: [THREE.BufferGeometry[], THREE.Material][] = [
      [stone, std(0xcbc3b0, 0.85)],
      [paving, std(0x4b4944, 0.8)],
      [marble, std(0xf1e8d2, 0.25)],
      [gold, std(0xd6b256, 0.3, 0.85)],
      [dark, std(0x1b1b20, 0.45, 0.3)],
      [awning, std(0x1d5c57, 0.7)],
      [green, std(0x1f6b4c, 0.2, 0.1)],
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

    // Water: the basin's surface and eight arcing jets that fall into it from the top bowl.
    const waterMat = new THREE.MeshStandardNodeMaterial({ map: this.water, color: 0xcdeeff, emissive: 0x4a9cc8, emissiveIntensity: 0.5, roughness: 0.1, transparent: true, opacity: 0.8 });
    const surface = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN.basin - 0.1, 32).rotateX(-Math.PI / 2).translate(fx, 0.62, fz), waterMat);
    this.group.add(surface);
    // The big pool's water, and a ring of tall jets that arch in towards the statue.
    const poolSurface = new THREE.Mesh(new THREE.CircleGeometry(FOUNTAIN.pool - 0.2, 48).rotateX(-Math.PI / 2).translate(fx, 0.47, fz), waterMat);
    this.group.add(poolSurface);
    const jets: THREE.BufferGeometry[] = [];
    for (let i = 0; i < JETS; i++) {
      const a = (i / JETS) * Math.PI * 2;
      const curve = new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(fx + Math.cos(a) * 0.15, 1.75, fz + Math.sin(a) * 0.15),
        new THREE.Vector3(fx + Math.cos(a) * 0.9, 2.1, fz + Math.sin(a) * 0.9),
        new THREE.Vector3(fx + Math.cos(a) * 1.45, 0.64, fz + Math.sin(a) * 1.45),
      );
      jets.push(new THREE.TubeGeometry(curve, 12, 0.035, 5, false));
    }
    for (let i = 0; i < 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      const r = (k: number) => new THREE.Vector3(fx + Math.cos(a) * k, 0, fz + Math.sin(a) * k);
      const from = r(FOUNTAIN.pool - 0.6);
      const mid = r((FOUNTAIN.pool - 0.6 + 2.4) / 2);
      const to = r(2.4);
      const curve = new THREE.QuadraticBezierCurve3(from.setY(0.5), mid.setY(3.2), to.setY(0.52));
      jets.push(new THREE.TubeGeometry(curve, 14, 0.05, 5, false));
    }
    const jetMesh = new THREE.Mesh(mergeGeometries(jets, false)!, waterMat);
    for (const j of jets) j.dispose();
    this.group.add(jetMesh);
    this.materials.push(waterMat);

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
          model.traverse((o) => {
            o.castShadow = shadows;
            o.receiveShadow = true;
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

  /** Scrolls the water. `dt` is seconds. */
  update(dt: number): void {
    this.water.offset.y -= dt * 1.4;
  }

  dispose(): void {
    this.disposed = true;
    // The statue shares the asset library's geometry and textures: leave those to it.
    if (this.statue) this.group.remove(this.statue);
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const map = (mesh.material as THREE.MeshBasicNodeMaterial | undefined)?.map;
      if (map && map !== this.water) {
        map.dispose();
        (mesh.material as THREE.Material).dispose();
      }
    });
    for (const m of this.materials) m.dispose();
    this.water.dispose();
    this.group.removeFromParent();
  }
}
