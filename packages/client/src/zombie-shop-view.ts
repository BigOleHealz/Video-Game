import * as THREE from 'three/webgpu';
import { CRATE_ROLL_TICKS, CRATE_TABLE, TICK_DT, ZOMBIE_SHOP, type ShopSpot } from '@game/shared';
import { releaseClone } from './release';
import { gunName } from './zombie-ui';
import type { WeaponModels } from './pickups-view';

/** Board size (m) and how high its centre hangs. */
const BOARD_W = 1.7;
const BOARD_H = 1.05;
const BOARD_Y = 1.55;
/** The crates' size: the mystery crate is a long wooden chest, the ammo crate a squat steel box. */
const CRATE = { w: 1.3, h: 0.62, d: 0.68 };
const AMMO = { w: 0.9, h: 0.5, d: 0.55 };
/** The gun the crate offers spins this far over its lid while it rolls. */
const ROLL_LIFT = 0.75;
/** How often the rolling gun changes while it spins (s); it settles on the real one for the last ROLL_SETTLE. */
const ROLL_SWAP = 0.12;
const ROLL_SETTLE = 0.55;

interface Board {
  root: THREE.Group;
  /** The gun on the wall (empty until its model loads), for the wall buys. */
  gun?: THREE.Group;
  weapon?: number;
}

function label(spot: ShopSpot): { title: string; sub: string } {
  if (spot.kind === 'gun') return { title: gunName(spot.weapon!).toUpperCase(), sub: `${spot.price}  ·  AMMO ${Math.round(spot.price / 2)}` };
  if (spot.kind === 'armor') return { title: 'BODY ARMOR', sub: `${spot.price}` };
  if (spot.kind === 'ammo') return { title: 'AMMO', sub: `${spot.price}` };
  return { title: '?', sub: `${spot.price}` };
}

/** A board's face: a painted plywood sign, a yellow stencilled name over a dark field, and the price. */
function boardTexture(spot: ShopSpot): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 320;
  const g = c.getContext('2d')!;
  // Pale plywood, so the guns hung on it (mostly black) stand out against it.
  g.fillStyle = '#c8b48a';
  g.fillRect(0, 0, c.width, c.height);
  // Worn edges: a lighter rim and a few scuffs, so it reads as a hand-made sign rather than a flat UI panel.
  g.strokeStyle = '#7a2a1c';
  g.lineWidth = 10;
  g.strokeRect(14, 14, c.width - 28, c.height - 28);
  g.fillStyle = 'rgba(80,50,20,0.12)';
  for (let i = 0; i < 40; i++) g.fillRect((i * 97) % c.width, (i * 61) % c.height, 18 + (i % 5) * 9, 3);
  const { title, sub } = label(spot);
  g.textAlign = 'center';
  g.fillStyle = '#8a2414';
  g.font = '800 58px system-ui, sans-serif';
  g.fillText(title, c.width / 2, 82);
  if (spot.kind === 'armor') {
    // A vest's outline where a gun would hang.
    g.strokeStyle = '#2a2a26';
    g.lineWidth = 8;
    g.beginPath();
    g.moveTo(206, 110); g.lineTo(236, 104); g.lineTo(256, 124); g.lineTo(276, 104); g.lineTo(306, 110);
    g.lineTo(312, 238); g.lineTo(200, 238); g.closePath();
    g.stroke();
  }
  g.fillStyle = '#26221c';
  g.font = '700 40px system-ui, sans-serif';
  g.fillText(sub, c.width / 2, c.height - 36);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function crateTexture(text: string, ink: string, wood: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = wood;
  g.fillRect(0, 0, 256, 128);
  // Planks.
  g.fillStyle = 'rgba(0,0,0,0.22)';
  for (let y = 31; y < 128; y += 32) g.fillRect(0, y, 256, 3);
  g.fillStyle = ink;
  g.textAlign = 'center';
  g.font = `800 ${text.length > 1 ? 54 : 96}px system-ui, sans-serif`;
  g.fillText(text, 128, text.length > 1 ? 84 : 98);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const box = new THREE.Box3();
const mid = new THREE.Vector3();

/** Moves a gun model so its middle sits at its holder's origin (gun models pivot at the grip, which hangs them off the board). */
function centre(model: THREE.Object3D): void {
  if (!model.children.length) return;
  const parent = model.parent;
  model.removeFromParent();
  model.position.set(0, 0, 0);
  model.updateMatrixWorld(true);
  box.setFromObject(model).getCenter(mid);
  model.position.copy(mid).negate();
  parent?.add(model);
}

/**
 * Zombie Survival's buy points in the world: a painted board with the gun hanging on it for each wall buy, a board for
 * the armor rack, the mystery crate (a wooden chest with a glowing question mark) and the ammo crate. Built only in
 * Zombie Survival rooms (show), and torn down with the world. No lights (the fixed light pool): the glow is emissive.
 * The local player's crate roll spins guns over the crate's lid until the one they won settles.
 */
export class ZombieShopView {
  readonly group = new THREE.Group();
  private boards: Board[] = [];
  private readonly disposables: { dispose(): void }[] = [];
  private roll: { group: THREE.Group; models: Map<number, THREE.Group> } | null = null;
  private time = 0;
  private built = false;

  /** `want` asks for a gun's model file (the guns outside the first download load on demand). */
  constructor(
    private readonly models: WeaponModels,
    private readonly want: (weapon: number) => void = () => {},
  ) {
    this.group.name = 'zombie-shop';
    this.group.visible = false;
  }

  /** Shown in Zombie Survival rooms only; built the first time it's shown. */
  show(on: boolean): void {
    if (on && !this.built) this.build();
    this.group.visible = on;
  }

  private build(): void {
    this.built = true;
    for (const s of ZOMBIE_SHOP) if (s.weapon !== undefined) this.want(s.weapon);
    for (const e of CRATE_TABLE) this.want(e.weapon);
    const backing = new THREE.BoxGeometry(BOARD_W + 0.1, BOARD_H + 0.1, 0.06);
    const face = new THREE.PlaneGeometry(BOARD_W, BOARD_H);
    const wood = new THREE.MeshStandardNodeMaterial({ color: 0x3a2a1c, roughness: 0.9 });
    this.disposables.push(backing, face, wood);
    for (const spot of ZOMBIE_SHOP) {
      const root = new THREE.Group();
      root.position.set(spot.x, 0, spot.z);
      root.rotation.y = spot.face;
      const board: Board = { root };
      if (spot.kind === 'gun' || spot.kind === 'armor') {
        const back = new THREE.Mesh(backing, wood);
        back.position.set(0, BOARD_Y, 0.03);
        const map = boardTexture(spot);
        // A touch of glow so the sign reads at dusk and in the shade of an awning.
        const mat = new THREE.MeshStandardNodeMaterial({ map, emissiveMap: map, emissive: 0xffffff, emissiveIntensity: 0.18, roughness: 0.85 });
        this.disposables.push(map, mat);
        const front = new THREE.Mesh(face, mat);
        front.position.set(0, BOARD_Y, -0.005);
        front.rotation.y = Math.PI;
        root.add(back, front);
        if (spot.kind === 'gun') {
          board.weapon = spot.weapon!;
          board.gun = this.mount(spot.weapon!);
          root.add(board.gun);
        }
      } else {
        const size = spot.kind === 'crate' ? CRATE : AMMO;
        const box = new THREE.BoxGeometry(size.w, size.h, size.d);
        const side = spot.kind === 'crate' ? crateTexture('?', '#ffd23a', '#6b4a2a') : crateTexture('AMMO', '#f2e6b8', '#4a5232');
        const mat = new THREE.MeshStandardNodeMaterial({ map: side, roughness: 0.8, ...(spot.kind === 'crate' ? { emissiveMap: side, emissive: 0xffffff, emissiveIntensity: 0.5 } : {}) });
        this.disposables.push(box, side, mat);
        const mesh = new THREE.Mesh(box, mat);
        mesh.position.y = size.h / 2;
        mesh.castShadow = true;
        root.add(mesh);
      }
      this.boards.push(board);
      this.group.add(root);
    }
  }

  /** A gun hung on a board: side on to the street, its barrel along the board. */
  private mount(weapon: number): THREE.Group {
    const holder = new THREE.Group();
    holder.position.set(0, BOARD_Y - 0.06, -0.09);
    holder.rotation.y = Math.PI / 2;
    // A little over life size, so a pistol still reads from across the street.
    holder.scale.setScalar(1.35);
    const model = this.models.model(weapon);
    holder.add(model);
    centre(model);
    return holder;
  }

  /** Each frame: guns whose model arrived late are hung, and the local player's crate roll spins. */
  update(dt: number, tick: number, roll: { weapon: number; at: number } | null): void {
    if (!this.built || !this.group.visible) return;
    this.time += dt;
    for (const b of this.boards) {
      const model = b.gun?.children[0] as THREE.Group | undefined;
      if (model && model.children.length === 0 && b.weapon !== undefined) {
        const parts = this.models.model(b.weapon).children;
        if (parts.length) {
          model.add(...parts);
          centre(model);
        }
      }
    }
    this.spin(tick, roll);
  }

  private spin(tick: number, roll: { weapon: number; at: number } | null): void {
    const left = roll && roll.weapon >= 0 ? (roll.at - tick) * TICK_DT : -1;
    if (left <= -0.8 || !roll) {
      if (this.roll) this.roll.group.visible = false;
      return;
    }
    if (!this.roll) {
      const group = new THREE.Group();
      const models = new Map<number, THREE.Group>();
      for (const e of CRATE_TABLE) {
        const m = this.models.model(e.weapon);
        m.visible = false;
        models.set(e.weapon, m);
        group.add(m);
      }
      const crate = ZOMBIE_SHOP.find((s) => s.kind === 'crate')!;
      group.position.set(crate.x, CRATE.h + ROLL_LIFT, crate.z);
      this.group.add(group);
      this.roll = { group, models };
    }
    const { group, models } = this.roll;
    group.visible = true;
    // Spinning through the table, then settled on the gun that was won (held a moment after it lands in your hands).
    const shown = left > ROLL_SETTLE ? CRATE_TABLE[Math.floor((CRATE_ROLL_TICKS * TICK_DT - left) / ROLL_SWAP) % CRATE_TABLE.length]!.weapon : roll.weapon;
    for (const [w, m] of models) {
      m.visible = w === shown;
      if (m.visible && m.children.length === 0) {
        const parts = this.models.model(w).children;
        if (parts.length) m.add(...parts);
      }
    }
    group.rotation.y = left > ROLL_SETTLE ? this.time * 5 : this.time * 1.2;
    group.position.y = CRATE.h + ROLL_LIFT + Math.sin(this.time * 3) * 0.05;
  }

  dispose(): void {
    if (this.roll) releaseClone(this.roll.group);
    for (const b of this.boards) if (b.gun) releaseClone(b.gun);
    this.group.removeFromParent();
    for (const d of this.disposables) d.dispose();
    this.boards = [];
  }
}
