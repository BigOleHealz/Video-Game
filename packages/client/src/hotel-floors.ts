import * as THREE from 'three/webgpu';
import { GUEST_FLOOR, GUEST_ROOM, PENTHOUSE, TOWERS, type TowerRoom } from '@game/shared';
import type { AssetLibrary } from './assets';
import { disposeInstances, instanceModel, InteriorMaterials, MergeBuilder, type Placement } from './interior-kit';

/**
 * Hotel Maravela's upper floors (shared towers/geometry.ts): floor 18's corridor and its open guest room, and the
 * penthouse. Built when the local player walks in and freed when they leave, like every tower room, but finished as a
 * hotel: patterned carpet and wallpaper over a walnut wainscot, numbered doors with card readers and brass sconces in
 * the corridor; a king room with an upholstered headboard, oak floor, desk and armchair; and a penthouse with a lounge
 * before the view, a dining table under a chandelier, a backlit onyx bar and a bedroom behind a slatted walnut screen.
 * Lamps are emissive, plus the room's own point lights from the shared pool (as every tower room has).
 *
 * `view` is what the tower sees out of this floor's windows (captureTowerViews): the south wall in the penthouse, the
 * guest room's east wall on floor 18.
 */
export class HotelFloorView {
  readonly group = new THREE.Group();
  private readonly mats: InteriorMaterials;
  private readonly geometries: THREE.BufferGeometry[];
  private readonly instances: THREE.Group[] = [];
  private readonly textures: THREE.Texture[] = [];
  private disposed = false;

  constructor(
    readonly room: TowerRoom,
    assets: AssetLibrary | null,
    opts: { lights: boolean; textureSize: 512 | 1024; environment?: { load: () => Promise<THREE.Texture | null>; intensity: number } },
    view?: THREE.Texture,
  ) {
    this.group.name = `hotel-floor:${room.key}`;
    const mats = (this.mats = new InteriorMaterials(assets, opts.textureSize, opts.textureSize === 512 ? 2 : 8));
    const m = palette(mats);
    const b = new MergeBuilder();
    const models: Model[] = [];
    if (room.kind === 'corridor') guestFloor(room, b, m, mats, this.group, this.textures, models, view);
    else penthouse(room, b, m, mats, this.group, this.textures, models, view);
    lift(room, b, m, mats, this.group, this.textures);
    this.geometries = b.build(this.group);
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh) mesh.receiveShadow = true;
    });

    // Warm pooled lights: two (the corridor and the guest room; the lounge and the bedroom), or one on Low.
    const { x: CX, z: CZ, hx: HX, hz: HZ, height: H } = room;
    const spots = opts.lights ? (room.kind === 'corridor' ? [[0, -3], [4.2, 0]] : [[-4, 1], [5, 0]]) : [[room.kind === 'corridor' ? 2 : 0, 0]];
    for (const [lx, lz] of spots) {
      const light = new THREE.PointLight(0xffdcb0, opts.lights ? 26 : 40, Math.max(HX, HZ) * (opts.lights ? 1.6 : 2.5), 2);
      light.position.set(CX + lx!, H - 0.5, CZ + lz!);
      this.group.add(light);
    }
    if (assets) void this.furnish(assets, models);
    // The lobby's warm hall light on the room's own materials, so the windows' sky doesn't turn it blue (hotel-lobby.ts).
    void opts.environment?.load().then((env) => {
      if (!env || this.disposed) return;
      const done = new Set<THREE.Material>();
      this.group.traverse((o) => {
        const mat = (o as THREE.Mesh).material as THREE.MeshStandardNodeMaterial | undefined;
        if (!mat || Array.isArray(mat) || done.has(mat) || !mat.isMeshStandardNodeMaterial || (o as THREE.InstancedMesh).isInstancedMesh) return;
        done.add(mat);
        mat.envMap = env;
        mat.envMapIntensity = opts.environment!.intensity;
        mat.needsUpdate = true;
      });
    });
  }

  private async furnish(assets: AssetLibrary, models: Model[]): Promise<void> {
    const groups = await Promise.all(models.map((md) => instanceModel(assets, md.id, md.places, md.fit).catch(() => null)));
    for (const g of groups) {
      if (!g) continue;
      if (this.disposed) {
        disposeInstances(g);
        continue;
      }
      g.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (mesh.isMesh) {
          mesh.castShadow = false;
          mesh.receiveShadow = true;
        }
      });
      this.instances.push(g);
      this.group.add(g);
    }
  }

  dispose(): void {
    this.disposed = true;
    for (const g of this.instances) disposeInstances(g);
    for (const g of this.geometries) g.dispose();
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.isMesh && !(o as THREE.InstancedMesh).isInstancedMesh && !this.geometries.includes(mesh.geometry)) mesh.geometry.dispose();
    });
    for (const t of this.textures) t.dispose();
    this.mats.dispose();
    this.group.removeFromParent();
  }
}

interface Model {
  id: string;
  places: Placement[];
  fit: { height?: number; length?: number };
}

type Palette = ReturnType<typeof palette>;

function palette(mats: InteriorMaterials) {
  return {
    walnut: mats.surface('walnut', 0x4a2c1a, { color: 0xd8b090, roughness: 0.45 }),
    oak: mats.surface('teak', 0xb58a5c, { color: 0xf0d2a8, roughness: 0.55 }),
    marble: mats.surface('marble-white', 0xeee0c8, { color: 0xf8ead4, roughness: 0.2 }),
    black: mats.surface('marble-black', 0x1d1b1a, { roughness: 0.2 }),
    travertine: mats.surface('travertine', 0xe9dcc2, { color: 0xf4e9d4, roughness: 0.5 }),
    onyx: mats.surface('onyx', 0xe0b070, { color: 0xf0c890, roughness: 0.2, emissive: 0xffb050, emissiveIntensity: 0.9, backlit: true }),
    velvet: mats.surface('velvet', 0x7a6a58, { reliefOnly: true, color: 0x8a7660, roughness: 0.85 }),
    teal: mats.surface('velvet', 0x1f5e5b, { reliefOnly: true, color: 0x1f5e5b, roughness: 0.8 }),
    paint: mats.plain(0xf1e6d4, { roughness: 0.9 }),
    ceiling: mats.plain(0xf5ecdd, { roughness: 0.92, emissive: 0xf5ecdd, emissiveIntensity: 0.14 }),
    linen: mats.plain(0xf7f3ea, { roughness: 0.95 }),
    brass: mats.plain(0xc9a254, { roughness: 0.28, metalness: 1 }),
    darkBrass: mats.plain(0x6b4f2a, { roughness: 0.35, metalness: 1 }),
    ink: mats.plain(0x15130f, { roughness: 0.4 }),
    screen: mats.plain(0x0c0d0f, { roughness: 0.15, metalness: 0.2 }),
    glow: mats.plain(0xfff1d6, { emissive: 0xfff0d6, emissiveIntensity: 3 }),
    shade: mats.plain(0xf6ead2, { roughness: 0.9, emissive: 0xffd9a0, emissiveIntensity: 1.3 }),
    cove: mats.plain(0xffe4b8, { emissive: 0xffcf8a, emissiveIntensity: 2.2 }),
    frosted: mats.plain(0xeef2f0, { roughness: 0.3, emissive: 0xfff6e6, emissiveIntensity: 0.35 }),
    green: mats.plain(0x2fbf5a, { emissive: 0x2fff6a, emissiveIntensity: 2 }),
    glass: mats.plain(0x9fb3b8, { roughness: 0.05, metalness: 0.6 }),
  };
}

/** A canvas texture tracked for freeing. */
function canvasTexture(textures: THREE.Texture[], w: number, h: number, paint: (g: CanvasRenderingContext2D) => void, repeat?: [number, number]): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  paint(canvas.getContext('2d')!);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  if (repeat) {
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(...repeat);
  }
  textures.push(tex);
  return tex;
}

/** The hotel's corridor carpet: deep teal, a gold lattice of Deco fans, a border down each side. One repeat a metre square. */
function corridorCarpet(g: CanvasRenderingContext2D): void {
  const s = 256;
  g.fillStyle = '#173f40';
  g.fillRect(0, 0, s, s);
  g.strokeStyle = '#b8924a';
  g.lineWidth = 5;
  for (const [cx, cy] of [[0, s], [s, s], [s / 2, s / 2], [0, 0], [s, 0]]) {
    for (let r = 30; r <= 110; r += 40) {
      g.beginPath();
      g.arc(cx!, cy!, r, Math.PI, 2 * Math.PI);
      g.stroke();
    }
  }
  g.fillStyle = '#6e1f2a';
  g.beginPath();
  g.arc(s / 2, s / 2, 10, 0, Math.PI * 2);
  g.fill();
}

/** Cream wallpaper with a faint gold stripe and a small diamond between (one repeat 0.5 m wide). */
function wallpaper(g: CanvasRenderingContext2D): void {
  const s = 128;
  g.fillStyle = '#efe4cf';
  g.fillRect(0, 0, s, s);
  g.fillStyle = '#e2d2b2';
  g.fillRect(0, 0, 10, s);
  g.fillRect(64, 0, 3, s);
  g.fillStyle = '#d7c39a';
  g.beginPath();
  g.moveTo(96, 54);
  g.lineTo(104, 64);
  g.lineTo(96, 74);
  g.lineTo(88, 64);
  g.closePath();
  g.fill();
}

/** Room numbers for the corridor's doors, one row each on a strip. */
function numbers(g: CanvasRenderingContext2D, labels: readonly string[]): void {
  const w = 128;
  g.fillStyle = '#c9a254';
  g.fillRect(0, 0, w, 48 * labels.length);
  g.fillStyle = '#2b1a0c';
  g.font = '700 30px Georgia, serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  labels.forEach((l, i) => g.fillText(l, w / 2, i * 48 + 26));
}

/** An abstract canvas for the walls: soft colour fields in the Miami palette. */
function painting(g: CanvasRenderingContext2D, w: number, h: number, seed: number): void {
  const colours = ['#e8a87c', '#1f5e5b', '#f2d0a4', '#c38d9e', '#41b3a3', '#e27d60', '#f4ead6'];
  g.fillStyle = '#f4ead6';
  g.fillRect(0, 0, w, h);
  let r = seed;
  const rnd = (): number => ((r = (r * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 7; i++) {
    g.fillStyle = colours[Math.floor(rnd() * colours.length)]!;
    g.globalAlpha = 0.75;
    g.beginPath();
    g.ellipse(rnd() * w, rnd() * h, w * (0.15 + rnd() * 0.3), h * (0.1 + rnd() * 0.25), rnd() * 3, 0, Math.PI * 2);
    g.fill();
  }
  g.globalAlpha = 1;
}

/** A plane facing +z (rotate it), UVs 0..1. */
const plane = (w: number, h: number): THREE.PlaneGeometry => new THREE.PlaneGeometry(w, h);

/** A framed picture on a wall: `yaw` turns its face (+z) out of the wall. */
function picture(b: MergeBuilder, m: Palette, mats: InteriorMaterials, textures: THREE.Texture[], x: number, y: number, z: number, w: number, h: number, yaw: number, seed: number): void {
  const tex = canvasTexture(textures, 256, Math.round((256 * h) / w), (g) => painting(g, 256, Math.round((256 * h) / w), seed));
  const art = mats.own(new THREE.MeshStandardNodeMaterial({ map: tex, roughness: 0.8 }));
  const out = new THREE.Vector3(Math.sin(yaw), 0, Math.cos(yaw));
  b.add(m.brass, new THREE.BoxGeometry(w + 0.08, h + 0.08, 0.03), x, y, z, yaw);
  b.add(art, plane(w, h), x + out.x * 0.017, y, z + out.z * 0.017, yaw);
}

/** A bed: walnut base, mattress, duvet, a teal throw at the foot and four pillows. Its head is toward -z in its frame. */
function bed(b: MergeBuilder, m: Palette, x: number, z: number, hx: number, hz: number, h: number, yaw: number): void {
  const at = (lx: number, lz: number): [number, number] => [x + Math.cos(yaw) * lx + Math.sin(yaw) * lz, z - Math.sin(yaw) * lx + Math.cos(yaw) * lz];
  const put = (mat: THREE.Material, w: number, y0: number, y1: number, d: number, lx: number, lz: number): void => {
    const [px, pz] = at(lx, lz);
    b.box(mat, w, y1 - y0, d, px, (y0 + y1) / 2, pz, yaw);
  };
  put(m.walnut, hx * 2, 0.02, 0.3, hz * 2, 0, 0);
  put(m.linen, hx * 2 - 0.08, 0.3, h - 0.06, hz * 2 - 0.1, 0, 0.02);
  put(m.linen, hx * 2 - 0.02, h - 0.12, h, hz * 2 - 0.5, 0, 0.24);
  put(m.teal, hx * 2 + 0.02, h - 0.1, h + 0.02, 0.5, 0, hz - 0.45);
  for (const px of [-0.45, 0.45]) {
    put(m.linen, 0.7, h, h + 0.16, 0.42, px * hx * 1.05, -hz + 0.32);
    put(m.velvet, 0.55, h + 0.02, h + 0.15, 0.2, px * hx * 0.9, -hz + 0.6);
  }
}

/** A bedside table with a lamp. */
function nightstand(b: MergeBuilder, m: Palette, x: number, z: number): void {
  b.slab(m.walnut, 0.48, 0.02, 0.55, 0.44, x, z);
  b.slab(m.brass, 0.4, 0.3, 0.32, 0.01, x, z + 0.225);
  b.cyl(m.brass, 0.06, 0.08, 0.32, x, 0.55, z);
  b.add(m.shade, new THREE.CylinderGeometry(0.12, 0.17, 0.22, 20, 1, true), x, 1.0, z);
}

/** A window wall facing `out` (+x or +z): the view (or lit sheers), bronze mullions, a sill and curtains at its ends. */
function windowWall(b: MergeBuilder, m: Palette, mats: InteriorMaterials, group: THREE.Group, axis: 'x' | 'z', at: number, from: number, to: number, H: number, view: THREE.Texture | undefined): void {
  const span = to - from;
  const mid = (from + to) / 2;
  const yaw = axis === 'z' ? Math.PI : -Math.PI / 2;
  const pos = (along: number, inset: number): [number, number] => (axis === 'z' ? [along, at - inset] : [at - inset, along]);
  if (view) {
    // A render target samples upside down on a plane's UVs (three keeps this the same on both backends), so flip V.
    const g = plane(span, H);
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - uv.getY(i));
    const pane = new THREE.Mesh(g, mats.own(new THREE.MeshBasicNodeMaterial({ map: view })));
    const [px, pz] = pos(mid, -0.02);
    pane.position.set(px, H / 2, pz);
    pane.rotation.y = yaw;
    group.add(pane);
  } else {
    const [px, pz] = pos(mid, -0.02);
    b.add(mats.own(new THREE.MeshStandardNodeMaterial({ color: 0xf3f1ea, roughness: 0.9, emissive: 0xfff3dc, emissiveIntensity: 1.1 })), plane(span, H), px, H / 2, pz, yaw);
  }
  const bays = Math.max(2, Math.round(span / 1.6));
  for (let i = 0; i <= bays; i++) {
    const [px, pz] = pos(from + (i * span) / bays, 0.04);
    b.box(m.darkBrass, axis === 'z' ? 0.07 : 0.1, H, axis === 'z' ? 0.1 : 0.07, px, H / 2, pz);
  }
  const [sx, sz] = pos(mid, 0.12);
  b.box(m.travertine, axis === 'z' ? span : 0.26, 0.05, axis === 'z' ? 0.26 : span, sx, 0.42, sz);
  const [hx, hz] = pos(mid, 0.04);
  b.box(m.darkBrass, axis === 'z' ? span : 0.1, 0.08, axis === 'z' ? 0.1 : span, hx, H - 0.04, hz);
  // Curtains gathered at either end, on a brass rail.
  for (const end of [from + 0.35, to - 0.35]) {
    const [cx, cz] = pos(end, 0.2);
    const folds = new THREE.CylinderGeometry(0.22, 0.26, H - 0.15, 10, 1, false);
    b.add(m.velvet, folds, cx, (H - 0.15) / 2, cz);
  }
  const [rx, rz] = pos(mid, 0.2);
  b.box(m.brass, axis === 'z' ? span : 0.03, 0.03, axis === 'z' ? 0.03 : span, rx, H - 0.1, rz);
}

/** Floor 18: the corridor, its shut doors, and the open guest room. */
function guestFloor(room: TowerRoom, b: MergeBuilder, m: Palette, mats: InteriorMaterials, group: THREE.Group, textures: THREE.Texture[], models: Model[], view: THREE.Texture | undefined): void {
  const { x: CX, z: CZ, hz: HZ, height: H } = room;
  const c = GUEST_FLOOR.corridor / 2;
  const g = GUEST_ROOM;
  const X = (lx: number): number => CX + lx;
  const Z = (lz: number): number => CZ + lz;

  // The corridor: carpet, ceiling with a cove down each side and downlights, wainscot and wallpaper on both walls.
  const carpet = mats.relief('carpet', (() => {
    const t = canvasTexture([], 256, 256, corridorCarpet, [1, 1]);
    return t;
  })(), { roughness: 0.95 });
  const cg = new THREE.PlaneGeometry(c * 2, HZ * 2).rotateX(-Math.PI / 2);
  // A metre a repeat (the plane's UVs are 0..1).
  const cuv = cg.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < cuv.count; i++) cuv.setXY(i, cuv.getX(i) * c * 2, cuv.getY(i) * HZ * 2);
  b.add(carpet, cg, X(0), 0.025, Z(0));
  b.slab(m.ceiling, c * 2 + 0.4, H - 0.02, H, HZ * 2, X(0), Z(0));
  for (const s of [-1, 1]) b.box(m.cove, 0.03, 0.03, HZ * 2 - 0.2, X(s * (c - 0.08)), H - 0.06, Z(0));
  for (let z = -HZ + 1.6; z < HZ - 0.5; z += 2.4) b.add(m.glow, new THREE.CylinderGeometry(0.07, 0.07, 0.012, 16), X(0), H - 0.025, Z(z));
  const paper = mats.relief('plaster', canvasTexture([], 128, 128, wallpaper, [1, 1]), { roughness: 0.9 });
  // Each corridor wall face, west (facing +x) and the east pieces (facing -x), skipping the guest room's doorway.
  const wallFace = (lx: number, facing: 1 | -1, z0: number, z1: number): void => {
    const len = z1 - z0;
    if (len <= 0.01) return;
    const zm = (z0 + z1) / 2;
    const x = X(lx + facing * 0.012);
    const wp = new THREE.PlaneGeometry(len, H - 1.0);
    const uv = wp.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * len * 2, uv.getY(i) * (H - 1.0) * 2);
    b.add(paper, wp, x, 1.0 + (H - 1.0) / 2, Z(zm), facing > 0 ? Math.PI / 2 : -Math.PI / 2);
    b.box(m.walnut, 0.03, 1.0, len, X(lx + facing * 0.015), 0.5, Z(zm));
    b.box(m.brass, 0.04, 0.035, len, X(lx + facing * 0.03), 1.0, Z(zm));
    b.box(m.ink, 0.04, 0.1, len, X(lx + facing * 0.03), 0.05, Z(zm));
  };
  wallFace(-c, 1, -HZ, HZ);
  wallFace(c, -1, -HZ, g.z0);
  wallFace(c, -1, g.z1, HZ);
  wallFace(c, -1, g.z0, g.door.z0);
  wallFace(c, -1, g.door.z1, g.z1);
  // The end walls, wainscot and wallpaper like the sides: the lift's at the north end, the console's at the south.
  for (const end of [-1, 1]) {
    const wp = new THREE.PlaneGeometry(c * 2, H - 1.0);
    const uv = wp.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * c * 4, uv.getY(i) * (H - 1.0) * 2);
    b.add(paper, wp, X(0), 1.0 + (H - 1.0) / 2, Z(end * (HZ - 0.012)), end > 0 ? Math.PI : 0);
    b.box(m.walnut, c * 2, 1.0, 0.03, X(0), 0.5, Z(end * (HZ - 0.015)));
    b.box(m.brass, c * 2, 0.035, 0.04, X(0), 1.0, Z(end * (HZ - 0.03)));
  }
  // The end wall: wallpaper, a console with a mirror and lamps, and a picture over it.
  b.slab(m.walnut, 1.2, 0.02, 0.8, 0.38, X(0), Z(HZ - 0.2));
  b.slab(m.black, 1.26, 0.8, 0.84, 0.42, X(0), Z(HZ - 0.2));
  picture(b, m, mats, textures, X(0), 1.75, Z(HZ - 0.03), 1.2, 0.8, Math.PI, 11);
  for (const s of [-0.45, 0.45]) {
    b.cyl(m.brass, 0.05, 0.07, 0.3, X(s), 0.84, Z(HZ - 0.2));
    b.add(m.shade, new THREE.CylinderGeometry(0.1, 0.14, 0.18, 16, 1, true), X(s), 1.28, Z(HZ - 0.2));
  }

  // The doors: walnut leaves in dark casings, brass numbers, levers and card readers; the guest room's stands open.
  const shut: { lx: number; facing: 1 | -1; lz: number }[] = [
    ...[-5.6, -2.0, 1.6, 5.2].map((lz) => ({ lx: -c, facing: 1 as const, lz })),
    { lx: c, facing: -1, lz: -5.4 },
    { lx: c, facing: -1, lz: 5.4 },
  ];
  const labels = [...shut.map((_, i) => `18${String(i * 2 + 1).padStart(2, '0')}`), '1808'];
  const strip = canvasTexture(textures, 128, 48 * labels.length, (gc) => numbers(gc, labels));
  const numberMat = mats.own(new THREE.MeshStandardNodeMaterial({ map: strip, roughness: 0.4 }));
  const plate = (lx: number, facing: 1 | -1, lz: number, row: number): void => {
    const geo = new THREE.PlaneGeometry(0.22, 0.08);
    const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < uv.count; i++) uv.setY(i, 1 - (row + 1 - uv.getY(i)) / labels.length);
    b.add(numberMat, geo, X(lx + facing * 0.016), 1.55, Z(lz), facing > 0 ? Math.PI / 2 : -Math.PI / 2);
  };
  const casing = (lx: number, facing: 1 | -1, lz: number, w: number): void => {
    b.box(m.ink, 0.05, 2.32, 0.08, X(lx + facing * 0.02), 1.16, Z(lz - w / 2 - 0.04));
    b.box(m.ink, 0.05, 2.32, 0.08, X(lx + facing * 0.02), 1.16, Z(lz + w / 2 + 0.04));
    b.box(m.ink, 0.05, 0.08, w + 0.16, X(lx + facing * 0.02), 2.28, Z(lz));
  };
  shut.forEach((d, i) => {
    casing(d.lx, d.facing, d.lz, 1.0);
    b.box(m.walnut, 0.04, 2.2, 1.0, X(d.lx + d.facing * 0.015), 1.1, Z(d.lz));
    b.box(m.brass, 0.05, 0.03, 0.16, X(d.lx + d.facing * 0.05), 1.05, Z(d.lz + 0.32));
    b.box(m.ink, 0.03, 0.12, 0.07, X(d.lx + d.facing * 0.04), 1.2, Z(d.lz + 0.4));
    b.box(m.green, 0.01, 0.012, 0.012, X(d.lx + d.facing * 0.056), 1.24, Z(d.lz + 0.4));
    plate(d.lx, d.facing, d.lz + (d.lz > 0 ? -0.78 : 0.78), i);
  });
  const gd = (g.door.z0 + g.door.z1) / 2;
  casing(c, -1, gd, g.door.z1 - g.door.z0);
  plate(c, -1, gd + 0.78, labels.length - 1);
  // The open leaf, swung into the room against the wall north of the door.
  b.box(m.walnut, 0.95, 2.2, 0.04, X(c + 0.2 + 0.48), 1.1, Z(g.door.z0 + 0.03 - 0.02));
  // Sconces between the doors, both walls.
  const sconces: Placement[] = [];
  for (const lz of [-3.8, -0.2, 3.4, 6.8]) sconces.push({ x: X(-c + 0.08), y: 1.75, z: Z(lz), yaw: Math.PI / 2 });
  for (const lz of [-6.9, -3.4, 3.4, 6.9]) sconces.push({ x: X(c - 0.08), y: 1.75, z: Z(lz), yaw: -Math.PI / 2 });
  models.push({ id: 'props/casino/sconce-deco', places: sconces, fit: { height: 0.4 } });

  // The guest room: oak floor, plaster walls and ceiling, the bathroom pod, the bed under a velvet headboard.
  const [rx0, rx1, rz0, rz1] = [g.x0, g.x1, g.z0, g.z1];
  const rcx = (rx0 + rx1) / 2;
  const rcz = (rz0 + rz1) / 2;
  b.slab(m.oak, rx1 - rx0, 0.012, 0.03, rz1 - rz0, X(rcx), Z(rcz));
  b.slab(m.ceiling, rx1 - rx0, H - 0.03, H, rz1 - rz0, X(rcx), Z(rcz));
  b.box(m.paint, rx1 - rx0, H, 0.02, X(rcx), H / 2, Z(rz0 + 0.011));
  b.box(m.paint, rx1 - rx0, H, 0.02, X(rcx), H / 2, Z(rz1 - 0.011));
  b.box(m.paint, 0.02, H, rz1 - rz0, X(rx0 + 0.011), H / 2, Z(rcz));
  for (const lz of [rz0, rz1]) b.box(m.ink, rx1 - rx0, 0.09, 0.03, X(rcx), 0.045, Z(lz + (lz < 0 ? 0.03 : -0.03)));
  // A rug under the bed.
  const rug = canvasTexture(textures, 256, 256, (gc) => {
    gc.fillStyle = '#d9cbb3';
    gc.fillRect(0, 0, 256, 256);
    gc.strokeStyle = '#1f5e5b';
    gc.lineWidth = 10;
    gc.strokeRect(14, 14, 228, 228);
  });
  b.add(mats.relief('carpet', rug, { roughness: 0.95 }), new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2), X(g.bed.x), 0.035, Z(g.bed.z + 0.7));
  textures.splice(textures.indexOf(rug), 1);
  // Bathroom pod: plastered outside, a frosted glass door on its north face.
  const bt = g.bath;
  b.slab(m.paint, bt.x1 - bt.x0, 0, H, bt.z1 - bt.z0, X((bt.x0 + bt.x1) / 2), Z((bt.z0 + bt.z1) / 2));
  b.slab(m.frosted, 0.8, 0.02, 2.15, 0.02, X((bt.x0 + bt.x1) / 2), Z(bt.z0 - 0.011));
  b.slab(m.ink, 0.9, 2.15, 2.22, 0.03, X((bt.x0 + bt.x1) / 2), Z(bt.z0 - 0.012));
  // Headboard: an upholstered panel framed in walnut, reading lights either side.
  const bd = g.bed;
  b.slab(m.walnut, bd.hx * 2 + 1.4, 0.0, 1.45, 0.06, X(bd.x), Z(rz0 + 0.04));
  b.slab(m.velvet, bd.hx * 2 + 0.2, 0.55, 1.35, 0.06, X(bd.x), Z(rz0 + 0.08));
  bed(b, m, X(bd.x), Z(bd.z), bd.hx, bd.hz, bd.h, 0);
  for (const n of g.nightstands) nightstand(b, m, X(n.x), Z(n.z));
  // Desk with a TV over it, on the south wall.
  const dk = g.desk;
  b.slab(m.walnut, dk.hx * 2, 0.7, dk.h, dk.hz * 2, X(dk.x), Z(dk.z));
  for (const s of [-1, 1]) b.slab(m.walnut, 0.05, 0, 0.7, dk.hz * 2, X(dk.x + s * (dk.hx - 0.03)), Z(dk.z));
  b.box(m.screen, 1.2, 0.68, 0.04, X(dk.x), 1.55, Z(rz1 - 0.04));
  b.cyl(m.brass, 0.05, 0.07, 0.3, X(dk.x + 0.6), dk.h, Z(dk.z));
  b.add(m.shade, new THREE.CylinderGeometry(0.1, 0.14, 0.18, 16, 1, true), X(dk.x + 0.6), dk.h + 0.42, Z(dk.z));
  // The window on the east wall, the armchair and a floor lamp by it.
  windowWall(b, m, mats, group, 'x', X(rx1), Z(rz0), Z(rz1), H, view);
  models.push({ id: 'props/estate/armchair-classic', places: [{ x: X(g.chair.x), z: Z(g.chair.z), yaw: -Math.PI / 2 - 0.5 }], fit: { height: 0.95 } });
  models.push({ id: 'props/casino/floor-lamp-brass', places: [{ x: X(rx1 - 0.35), z: Z(rz1 - 0.35) }], fit: { height: 1.6 } });
  models.push({ id: 'props/estate/dining-chair-tufted', places: [{ x: X(dk.x - 0.2), z: Z(dk.z - 0.55), yaw: 0 }], fit: { height: 0.95 } });
  models.push({ id: 'props/estate/plant-potted', places: [{ x: X(c - 0.35), z: Z(HZ - 0.4) }, { x: X(-c + 0.35), z: Z(HZ - 0.4) }], fit: { height: 1.1 } });
}

/** The penthouse: oak and travertine, the lounge before the view, dining under a chandelier, the onyx bar, the bedroom. */
function penthouse(room: TowerRoom, b: MergeBuilder, m: Palette, mats: InteriorMaterials, group: THREE.Group, textures: THREE.Texture[], models: Model[], view: THREE.Texture | undefined): void {
  const { x: CX, z: CZ, hx: HX, hz: HZ, height: H } = room;
  const X = (lx: number): number => CX + lx;
  const Z = (lz: number): number => CZ + lz;
  const P = PENTHOUSE;

  // Floor: oak, with a travertine border along the windows; ceiling with a tray, its cove and downlights.
  b.slab(m.oak, HX * 2, 0.012, 0.03, HZ * 2, X(0), Z(0));
  b.slab(m.travertine, HX * 2, 0.012, 0.034, 0.9, X(0), Z(HZ - 0.45));
  b.slab(m.ceiling, HX * 2 + 0.6, H, H + 0.2, HZ * 2 + 0.6, X(0), Z(0));
  const tray = 1.2;
  const ty = H - 0.25;
  b.slab(m.ceiling, HX * 2, ty, H, tray, X(0), Z(-HZ + tray / 2));
  b.slab(m.ceiling, HX * 2, ty, H, tray, X(0), Z(HZ - tray / 2));
  b.slab(m.ceiling, tray, ty, H, HZ * 2 - 2 * tray, X(-HX + tray / 2), Z(0));
  b.slab(m.ceiling, tray, ty, H, HZ * 2 - 2 * tray, X(HX - tray / 2), Z(0));
  b.box(m.cove, HX * 2 - 2 * tray, 0.03, 0.03, X(0), H - 0.04, Z(-HZ + tray + 0.03));
  b.box(m.cove, HX * 2 - 2 * tray, 0.03, 0.03, X(0), H - 0.04, Z(HZ - tray - 0.03));
  b.box(m.cove, 0.03, 0.03, HZ * 2 - 2 * tray, X(-HX + tray + 0.03), H - 0.04, Z(0));
  b.box(m.cove, 0.03, 0.03, HZ * 2 - 2 * tray, X(HX - tray - 0.03), H - 0.04, Z(0));
  for (let lx = -HX + 0.6; lx < HX; lx += 2.2) for (const lz of [-HZ + tray / 2, HZ - tray / 2]) b.add(m.glow, new THREE.CylinderGeometry(0.07, 0.07, 0.012, 16), X(lx), ty - 0.006, Z(lz));
  // Walls: warm plaster, the north wall walnut panelled with brass reveals.
  b.box(m.paint, 0.02, H, HZ * 2, X(-HX + 0.011), H / 2, Z(0));
  b.box(m.paint, 0.02, H, HZ * 2, X(HX - 0.011), H / 2, Z(0));
  b.box(m.walnut, HX * 2, H, 0.03, X(0), H / 2, Z(-HZ + 0.015));
  for (let lx = -HX + 0.9; lx < HX - 0.3; lx += 0.9) b.box(m.darkBrass, 0.02, H - 0.2, 0.01, X(lx), H / 2, Z(-HZ + 0.034));
  for (const s of [-1, 1]) b.box(m.ink, 0.03, 0.1, HZ * 2, X(s * (HX - 0.03)), 0.05, Z(0));

  // The lounge: a rug, the sofa facing the view, a coffee table and two armchairs; pictures on the west wall.
  const rug = canvasTexture(textures, 512, 384, (gc) => {
    gc.fillStyle = '#e6dac4';
    gc.fillRect(0, 0, 512, 384);
    gc.strokeStyle = '#b8924a';
    gc.lineWidth = 6;
    gc.strokeRect(20, 20, 472, 344);
    gc.strokeStyle = '#1f5e5b';
    gc.lineWidth = 14;
    gc.strokeRect(36, 36, 440, 312);
  });
  b.add(mats.relief('carpet', rug, { roughness: 0.95 }), new THREE.PlaneGeometry(5.2, 4.6).rotateX(-Math.PI / 2), X(P.coffee.x), 0.04, Z(P.coffee.z));
  textures.splice(textures.indexOf(rug), 1);
  models.push({ id: 'props/casa/sofa', places: [{ x: X(P.sofa.x), z: Z(P.sofa.z), yaw: 0 }], fit: { length: P.sofa.hx * 2 } });
  models.push({ id: 'props/estate/coffee-table-carved', places: [{ x: X(P.coffee.x), z: Z(P.coffee.z) }], fit: { length: P.coffee.hx * 2 } });
  models.push({ id: 'props/estate/lounge-chair-mid-century', places: P.armchairs.map((a) => ({ x: X(a.x), z: Z(a.z), yaw: Math.PI })), fit: { height: 0.85 } });
  models.push({ id: 'props/casino/floor-lamp-brass', places: [{ x: X(P.sofa.x - P.sofa.hx - 0.4), z: Z(P.sofa.z) }], fit: { height: 1.7 } });
  picture(b, m, mats, textures, X(-HX + 0.03), 1.8, Z(-1.2), 2.2, 1.4, Math.PI / 2, 5);
  picture(b, m, mats, textures, X(-HX + 0.03), 1.8, Z(2.6), 1.1, 1.4, Math.PI / 2, 23);

  // Dining: a walnut table on a black base, six tufted chairs, the brass chandelier over it.
  const dn = P.dining;
  b.slab(m.walnut, dn.hx * 2, dn.h - 0.05, dn.h, dn.hz * 2, X(dn.x), Z(dn.z));
  for (const s of [-1, 1]) b.slab(m.ink, 0.12, 0, dn.h - 0.05, dn.hz * 2 - 0.3, X(dn.x + s * (dn.hx - 0.4)), Z(dn.z));
  const chairs: Placement[] = [];
  for (const lx of [-0.8, 0, 0.8]) {
    chairs.push({ x: X(dn.x + lx), z: Z(dn.z - dn.hz - 0.35), yaw: 0 });
    chairs.push({ x: X(dn.x + lx), z: Z(dn.z + dn.hz + 0.35), yaw: Math.PI });
  }
  models.push({ id: 'props/estate/dining-chair-tufted', places: chairs, fit: { height: 0.97 } });
  models.push({ id: 'props/estate/chandelier-brass', places: [{ x: X(dn.x), y: H - 0.25 - 1.0, z: Z(dn.z) }], fit: { height: 1.0 } });

  // The bar on the north wall: walnut front, black marble top, backlit onyx with glass shelves and bottles behind it.
  const br = P.bar;
  b.slab(m.walnut, br.hx * 2, 0, br.h - 0.05, br.hz * 2, X(br.x), Z(br.z));
  b.slab(m.black, br.hx * 2 + 0.08, br.h - 0.05, br.h, br.hz * 2 + 0.1, X(br.x), Z(br.z + 0.03));
  b.slab(m.brass, br.hx * 2, 0.08, 0.12, 0.02, X(br.x), Z(br.z + br.hz + 0.01));
  b.slab(m.onyx, br.hx * 2, 1.2, 2.6, 0.04, X(br.x), Z(-HZ + 0.05));
  for (const y of [1.6, 2.1]) b.slab(m.glass, br.hx * 2, y, y + 0.02, 0.22, X(br.x), Z(-HZ + 0.15));
  const bottles: Placement[] = [];
  for (const y of [1.62, 2.12]) for (let i = 0; i < 9; i++) bottles.push({ x: X(br.x - br.hx + 0.25 + i * 0.38), y, z: Z(-HZ + 0.15) });
  models.push({ id: 'props/casino/wine-bottle-glass', places: bottles, fit: { height: 0.3 } });
  models.push({ id: 'props/casino/bar-stool-leather', places: [-0.9, 0, 0.9].map((dx) => ({ x: X(br.x + dx), z: Z(br.z + br.hz + 0.45), yaw: Math.PI })), fit: { height: 0.95 } });

  // The screen between the lounge and the bedroom: walnut slats on a brass rail.
  const sc = P.screen;
  for (let lz = sc.z - sc.hz + 0.06; lz < sc.z + sc.hz; lz += 0.16) b.slab(m.walnut, 0.06, 0, H, 0.1, X(sc.x), Z(lz));
  b.slab(m.walnut, sc.hx * 2, 0, 0.12, sc.hz * 2, X(sc.x), Z(sc.z));
  // The bedroom: the bed with its head on the east wall, the headboard, nightstands, a bench at its foot.
  const bd = P.bed;
  b.slab(m.walnut, 0.06, 0, 1.5, bd.hz * 2 + 1.6, X(HX - 0.04), Z(bd.z));
  b.slab(m.velvet, 0.06, 0.55, 1.4, bd.hz * 2 + 0.3, X(HX - 0.08), Z(bd.z));
  bed(b, m, X(bd.x), Z(bd.z), bd.hz, bd.hx, bd.h, -Math.PI / 2);
  for (const n of P.nightstands) nightstand(b, m, X(n.x), Z(n.z));
  models.push({ id: 'props/estate/ottoman-leather', places: [{ x: X(bd.x - bd.hx - 0.5), z: Z(bd.z), yaw: Math.PI / 2 }], fit: { length: 1.2 } });
  models.push({ id: 'props/estate/plant-potted', places: [{ x: X(-HX + 0.5), z: Z(HZ - 1.3) }, { x: X(HX - 0.5), z: Z(HZ - 1.3) }, { x: X(3.6), z: Z(-HZ + 0.5) }], fit: { height: 1.5 } });

  windowWall(b, m, mats, group, 'z', Z(HZ), X(-HX), X(HX), H, view);
}

/** The lift on the north wall: brass doors in a black marble surround, and the floor readout over it. */
function lift(room: TowerRoom, b: MergeBuilder, m: Palette, mats: InteriorMaterials, group: THREE.Group, textures: THREE.Texture[]): void {
  const tower = TOWERS.find((t) => t.id === room.tower)!;
  const n = room.z - room.hz;
  const x = room.lift.x;
  b.slab(m.black, 1.6, 0, 2.6, 0.06, x, n + 0.03);
  b.slab(m.ink, 1.24, 0, 2.42, 0.07, x, n + 0.035);
  for (const s of [-1, 1]) b.slab(m.brass, 0.6, 0.01, 2.38, 0.03, x + s * 0.305, n + 0.075);
  b.slab(m.ink, 0.012, 0.01, 2.38, 0.035, x, n + 0.077);
  b.slab(m.brass, 0.12, 1.05, 1.3, 0.02, x + 1.0, n + 0.03);
  b.add(m.cove, new THREE.CylinderGeometry(0.025, 0.025, 0.012, 16).rotateX(Math.PI / 2), x + 1.0, 1.2, n + 0.045);
  const next = tower.rooms[tower.rooms.indexOf(room) + 1];
  const tex = canvasTexture(textures, 256, 96, (g) => {
    g.fillStyle = '#0d0b08';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#ffb347';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.font = '600 44px system-ui, sans-serif';
    g.fillText(`${room.floor}   ${next ? `▲ ${next.floor}` : '▼ L'}`, 128, 50);
  });
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 0.25), mats.own(new THREE.MeshBasicNodeMaterial({ map: tex })));
  sign.position.set(x, 2.85, n + 0.04);
  group.add(sign);
}
