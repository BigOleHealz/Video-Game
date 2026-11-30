import * as THREE from 'three/webgpu';
import type { Estate, EstateDoor, SafeView } from '@game/shared';
import { disposeObject } from './assets';

const std = (color: number, roughness = 0.7, metalness = 0, emissive = 0x000000, emissiveIntensity = 1): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness, metalness, emissive, emissiveIntensity });

/**
 * An estate's study, built when the local player walks in and disposed when they leave. Palazzo Mare is an
 * Italian gallery (travertine, walnut, gilt frames); Casa Luma is modern (oak, white plaster, black steel).
 * The safe sits in the west wall behind a hinged painting; its door swings open once the safe is cracked.
 */
export class EstateRoomView {
  readonly group = new THREE.Group();
  private readonly safeDoor = new THREE.Group();
  private readonly painting = new THREE.Group();
  private readonly lamp: THREE.PointLight;
  private open = 0;
  private target = 0;

  constructor(readonly estate: Estate, lights: boolean) {
    const { x: CX, z: CZ, hx: HX, hz: HZ, height: H } = estate.room;
    const palazzo = estate.id === 'palazzo';
    const floor = palazzo ? std(0xd8c7a6, 0.3) : std(0xb58a5c, 0.45);
    const wall = palazzo ? std(0xe9dcc2, 0.85) : std(0xf1efea, 0.9);
    const trim = palazzo ? std(0xc9a55a, 0.3, 0.9) : std(0x1c1d1f, 0.4, 0.6);
    const wood = palazzo ? std(0x4a2c1a, 0.45) : std(0xc49a6c, 0.5);
    const fabric = palazzo ? std(0x6b1f2a, 0.95) : std(0xcfc8bb, 0.95);
    const stone = palazzo ? std(0xe6dcc8, 0.3) : std(0x2b2d30, 0.4, 0.3);
    const g = this.group;
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = g): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.castShadow = m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    box(HX * 2, 0.04, HZ * 2, CX, 0.02, CZ, floor);
    box(HX * 2 + 0.6, 0.2, HZ * 2 + 0.6, CX, H + 0.1, CZ, wall);
    box(HX * 2, H, 0.3, CX, H / 2, CZ - HZ - 0.15, wall);
    box(HX * 2, H, 0.3, CX, H / 2, CZ + HZ + 0.15, wall);
    box(0.3, H, HZ * 2, CX - HX - 0.15, H / 2, CZ, wall);
    box(0.3, H, HZ * 2, CX + HX + 0.15, H / 2, CZ, wall);
    // A rug and a dado rail.
    box(HX * 1.1, 0.012, HZ * 0.9, CX + HX * 0.35, 0.046, CZ + 1.5, fabric);
    for (const s of [-1, 1]) box(HX * 2, 0.06, 0.04, CX, 1, CZ + s * (HZ - 0.02), trim);
    // The front door on the south wall, with the way out lit over it.
    box(1.8, 2.5, 0.1, estate.exit.x, 1.25, CZ + HZ - 0.05, wood);
    box(2.1, 0.12, 0.12, estate.exit.x, 2.56, CZ + HZ - 0.06, trim);
    // Tall windows on the east wall, lit as daylight behind sheer curtains.
    const glow = std(0xf6f1e6, 0.9, 0, 0xfff2da, 1.2);
    for (let i = 0; i < 3; i++) {
      const z = CZ - HZ + ((i + 1) * HZ * 2) / 4;
      box(0.05, H * 0.62, 1.4, CX + HX - 0.03, H * 0.45, z, glow);
      box(0.08, H * 0.66, 0.08, CX + HX - 0.06, H * 0.45, z - 0.74, trim);
      box(0.08, H * 0.66, 0.08, CX + HX - 0.06, H * 0.45, z + 0.74, trim);
    }
    // Furniture: the same boxes the server collides with, dressed by height.
    for (const b of estate.props) box(b.hx * 2, b.h, b.hz * 2, CX + b.x, b.h / 2, CZ + b.z, b.h >= H - 0.01 ? stone : b.h >= 0.9 ? wood : fabric);

    // The safe: a steel box in the west wall, its door hinged on the north edge, behind a painting hinged the same way.
    const steel = std(0x3a3d41, 0.35, 0.85);
    const { x: SX, z: SZ } = estate.safe;
    box(0.5, 0.8, 0.8, SX - 0.05, 1.4, SZ, std(0x15161a, 0.6, 0.5));
    this.safeDoor.position.set(SX + 0.2, 1.4, SZ - 0.4);
    box(0.08, 0.76, 0.76, 0, 0, 0.38, steel, this.safeDoor);
    const dial = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.09, 0.04, 24), std(0xc8ccd0, 0.25, 0.95));
    dial.rotation.z = Math.PI / 2;
    dial.position.set(0.06, 0.08, 0.38);
    this.safeDoor.add(dial);
    box(0.03, 0.05, 0.22, 0.06, -0.16, 0.38, steel, this.safeDoor);
    g.add(this.safeDoor);
    this.painting.position.set(SX + 0.26, 1.45, SZ - 0.62);
    box(0.06, 1.1, 1.24, 0, 0, 0.62, trim, this.painting);
    box(0.02, 0.96, 1.1, 0.03, 0, 0.62, std(palazzo ? 0x4f6b5a : 0x2f5d8a, 0.8), this.painting);
    // Cash stacks inside, gone once taken.
    const cash = std(0x6f8f5c, 0.8);
    for (let i = 0; i < 3; i++) box(0.3, 0.08, 0.16, SX - 0.05, 1.08 + i * 0.09, SZ - 0.15 + (i % 2) * 0.25, cash).name = 'cash';

    this.lamp = new THREE.PointLight(0xffe2b8, lights ? 45 : 30, Math.max(HX, HZ) * 2.4, 2);
    this.lamp.position.set(CX, H - 0.5, CZ);
    g.add(this.lamp);
    if (lights) {
      const desk = new THREE.PointLight(0xffd59a, 6, 4, 2);
      desk.position.set(SX + 1.2, 2, SZ);
      g.add(desk);
    }
  }

  /** Shows the safe as the server says: the painting swung aside while someone works it, the door open once cracked. */
  show(safe: SafeView | undefined): void {
    const cracking = safe?.phase === 'cracking' || (safe?.progress ?? 0) > 0;
    this.painting.rotation.y = cracking || safe?.phase === 'empty' ? -1.9 : 0;
    this.target = safe?.phase === 'empty' ? 1 : 0;
    for (const c of this.group.children) if (c.name === 'cash') c.visible = safe?.phase !== 'empty';
  }

  /** Each frame: swings the safe door toward where it should be. */
  update(dt: number): void {
    this.open += Math.sign(this.target - this.open) * Math.min(Math.abs(this.target - this.open), dt * 1.2);
    this.safeDoor.rotation.y = -this.open * 1.7;
  }

  dispose(): void {
    this.group.traverse(disposeObject);
    this.group.removeFromParent();
  }
}

/** Lit front doors on the estate buildings, with each house's name over them. A handful of meshes. */
export function estateDoorMarkers(doors: readonly EstateDoor[]): { group: THREE.Group; dispose(): void } {
  const group = new THREE.Group();
  const textures: THREE.Texture[] = [];
  const wood = std(0x3a2416, 0.5);
  const glow = std(0xfff0d0, 0.5, 0, 0xffd89a, 1.4);
  for (const d of doors) {
    // The face is 1.2 m north of the door spot.
    const fz = d.z - 1.2 + 0.05;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number): void => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      group.add(m);
    };
    add(new THREE.BoxGeometry(2, 2.7, 0.1), wood, d.x, 1.35, fz);
    for (const s of [-1, 1]) add(new THREE.BoxGeometry(0.18, 0.32, 0.18), glow, d.x + s * 1.35, 2.2, fz + 0.12);
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 96;
    const c = canvas.getContext('2d')!;
    c.fillStyle = '#e8d3a0';
    c.font = 'italic 600 54px Georgia, serif';
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.fillText(d.estate.name, 256, 50);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    textures.push(tex);
    add(new THREE.PlaneGeometry(3, 0.56), new THREE.MeshBasicNodeMaterial({ map: tex, transparent: true }), d.x, 3.2, fz + 0.02);
  }
  return {
    group,
    dispose() {
      group.traverse(disposeObject);
      for (const t of textures) t.dispose();
      group.removeFromParent();
    },
  };
}
