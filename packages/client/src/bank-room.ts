import * as THREE from 'three/webgpu';
import {
  ALARM_PANEL,
  BANK_EXIT_PAD,
  BANK_ROOM,
  BULLION_TABLE,
  CART,
  TELLER_COUNTER,
  VAULT,
  VAULT_DOOR,
  VAULT_LOOT,
  VAULT_WALL_X,
  type BankStateMessage,
} from '@game/shared';
import { disposeObject } from './assets';

const { west: W, east: E, north: N, south: S, height: H } = BANK_ROOM;
const LOBBY_CX = (W + VAULT_WALL_X) / 2;
const CZ = (N + S) / 2;

const std = (color: number, opts: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number; transparent?: boolean; opacity?: number } = {}): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({
    color,
    roughness: opts.roughness ?? 0.7,
    metalness: opts.metalness ?? 0,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 1,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
  });

function label(text: string, color: string, width: number, height: number, font: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, width / 2, height / 2);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** How fast the vault door swings, radians per second, and how far it opens. */
const DOOR_SPEED = 0.9;
const DOOR_OPEN = Math.PI * 0.95;

/**
 * Biscayne Mutual's interior, as a placeholder like the casino floor: a marble lobby with the teller counter and its
 * glass, the alarm panel, the round steel vault door, and the vault with deposit boxes, cash carts and the bullion
 * table. Built when the player walks in and disposed when they leave. `show` follows the server's state: the door
 * swings open, taken loot disappears, the drill or charge sits on the door, and the alarm strobes. Interior art can
 * replace the dressing; the props that `show` moves only need their positions.
 */
export class BankRoom {
  readonly group = new THREE.Group();
  private readonly door = new THREE.Group();
  private readonly loot: THREE.Object3D[] = [];
  private readonly drill = new THREE.Group();
  private readonly drillBit: THREE.Mesh;
  private readonly charge = new THREE.Group();
  private readonly chargeLight: THREE.Mesh;
  private readonly panelLight: THREE.Mesh;
  private readonly panelMats: { armed: THREE.Material; cut: THREE.Material; tripped: THREE.Material };
  private readonly strobe: THREE.PointLight;
  private readonly textures: THREE.Texture[] = [];
  private doorAngle = 0;
  private state: BankStateMessage | null = null;
  private time = 0;

  constructor(lights: boolean) {
    const g = this.group;
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, parent: THREE.Object3D = g): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.receiveShadow = true;
      parent.add(m);
      return m;
    };
    const marble = std(0xe9e4da, { roughness: 0.18 });
    const marbleDark = std(0x3a3d3f, { roughness: 0.22 });
    const wall = std(0xd9d2c3, { roughness: 0.8 });
    const wood = std(0x5a3a22, { roughness: 0.5 });
    const brass = std(0xc9a44f, { roughness: 0.3, metalness: 0.9 });
    const steel = std(0x8d939a, { roughness: 0.35, metalness: 0.9 });
    const steelDark = std(0x50565c, { roughness: 0.4, metalness: 0.85 });
    const glass = std(0xbfd8e0, { roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22 });
    const panel = std(0xfff6e0, { emissive: 0xfff0d0, emissiveIntensity: 2 });

    // Lobby: checkered marble floor, cream walls with a wood wainscot, coffered light panels.
    const lobbyW = VAULT_WALL_X - W;
    box(lobbyW, 0.04, S - N, LOBBY_CX, 0.02, CZ, marble);
    // Thin grey joints on a 1.5 m grid, so the marble reads as slabs.
    const joint = std(0xb9b3a8, { roughness: 0.3 });
    for (let z = N + 1.5; z < S; z += 1.5) box(lobbyW, 0.041, 0.03, LOBBY_CX, 0.0205, z, joint);
    for (let x = W + 1.5; x < VAULT_WALL_X; x += 1.5) box(0.03, 0.041, S - N, x, 0.0205, CZ, joint);
    const walls: [number, number, number, number, number][] = [
      [lobbyW, H, 0.3, LOBBY_CX, N - 0.15],
      [lobbyW, H, 0.3, LOBBY_CX, S + 0.15],
    ];
    for (const [w, h, d, x, z] of walls) {
      box(w, h, d, x, h / 2, z, wall);
      box(w, 1.1, d + 0.06, x, 0.55, z, wood);
    }
    box(0.3, H, S - N, W - 0.15, H / 2, CZ, wall);
    box(0.36, 1.1, S - N, W - 0.15, 0.55, CZ, wood);
    box(lobbyW + 0.6, 0.3, S - N + 0.6, LOBBY_CX, H + 0.15, CZ, wall);
    for (let i = 0; i < 4; i++) box(2.6, 0.04, 1.4, W + 3 + i * 5, H - 0.02, CZ + 1, panel);

    // The counter: wood base, marble top, a glass screen with brass posts, and the bank's name behind it.
    const c = TELLER_COUNTER;
    box(c.hx * 2, c.height - 0.05, c.hz * 2, c.x, (c.height - 0.05) / 2, c.z, wood);
    box(c.hx * 2 + 0.1, 0.05, c.hz * 2 + 0.1, c.x, c.height - 0.025, c.z, marbleDark);
    box(c.hx * 2, 1.0, 0.02, c.x, c.height + 0.5, c.z, glass);
    for (let i = 0; i <= 4; i++) box(0.04, 1.0, 0.04, c.x - c.hx + (i * c.hx * 2) / 4, c.height + 0.5, c.z, brass);
    const nameTex = label('BISCAYNE MUTUAL', '#c9a44f', 1024, 128, '600 78px Georgia, serif');
    this.textures.push(nameTex);
    const name = new THREE.Mesh(new THREE.PlaneGeometry(6, 0.75), new THREE.MeshBasicNodeMaterial({ map: nameTex, transparent: true }));
    name.position.set(c.x, 3.2, N + 0.02);
    g.add(name);
    // Waiting area: a bench and a rope line.
    box(3, 0.45, 0.5, W + 3, 0.225, S - 1.2, wood);
    for (let i = 0; i < 4; i++) box(0.08, 0.95, 0.08, c.x - 3 + i * 2, 0.475, c.z + 2.6, brass);

    // The alarm panel: a steel box with a status lamp.
    const a = ALARM_PANEL;
    box(0.7, 0.9, 0.12, a.x, 1.45, N + 0.06, steelDark);
    this.panelMats = {
      armed: std(0x2ecc71, { emissive: 0x2ecc71, emissiveIntensity: 2 }),
      cut: std(0x333333, { roughness: 0.6 }),
      tripped: std(0xff3b30, { emissive: 0xff3b30, emissiveIntensity: 3 }),
    };
    this.panelLight = box(0.12, 0.12, 0.04, a.x, 1.72, N + 0.14, this.panelMats.armed);

    // The vault wall: dark steel facing the lobby, with the round door in its frame.
    const doorN = VAULT_DOOR.z - VAULT_DOOR.halfWidth;
    const doorS = VAULT_DOOR.z + VAULT_DOOR.halfWidth;
    box(0.5, H, doorN - N, VAULT_WALL_X, H / 2, (N + doorN) / 2, steelDark);
    box(0.5, H, S - doorS, VAULT_WALL_X, H / 2, (doorS + S) / 2, steelDark);
    box(0.5, H - VAULT_DOOR.height, VAULT_DOOR.halfWidth * 2, VAULT_WALL_X, (H + VAULT_DOOR.height) / 2, VAULT_DOOR.z, steelDark);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.25, 0.12, 12, 48), steel);
    ring.rotation.y = Math.PI / 2;
    ring.position.set(VAULT_WALL_X - 0.27, VAULT_DOOR.y, VAULT_DOOR.z);
    g.add(ring);
    // The door hinges on its north edge and swings into the lobby.
    this.door.position.set(VAULT_WALL_X - 0.3, 0, doorN);
    g.add(this.door);
    const slab = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.1, 0.45, 48), steel);
    slab.rotation.z = Math.PI / 2;
    slab.position.set(0, VAULT_DOOR.y, VAULT_DOOR.halfWidth);
    this.door.add(slab);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.04, 8, 32), brass);
    wheel.rotation.y = Math.PI / 2;
    wheel.position.set(-0.26, VAULT_DOOR.y, VAULT_DOOR.halfWidth);
    this.door.add(wheel);
    for (let i = 0; i < 3; i++) {
      const spoke = box(0.03, 0.84, 0.04, -0.26, VAULT_DOOR.y, VAULT_DOOR.halfWidth, brass, this.door);
      spoke.rotation.x = (i * Math.PI) / 3;
    }

    // The drill: a rig on a stand against the door. The charge: a block with a blinking light.
    box(0.08, 1.0, 0.08, VAULT_WALL_X - 0.9, 0.5, VAULT_DOOR.z, steelDark, this.drill);
    box(0.5, 0.22, 0.22, VAULT_WALL_X - 0.75, 1.05, VAULT_DOOR.z, std(0xe6b21e, { roughness: 0.5 }), this.drill);
    this.drillBit = box(0.3, 0.05, 0.05, VAULT_WALL_X - 0.4, 1.05, VAULT_DOOR.z, steel, this.drill);
    g.add(this.drill);
    box(0.12, 0.3, 0.42, VAULT_WALL_X - 0.58, 1.1, VAULT_DOOR.z, std(0x2b2b2b, { roughness: 0.6 }), this.charge);
    this.chargeLight = box(0.04, 0.05, 0.05, VAULT_WALL_X - 0.66, 1.3, VAULT_DOOR.z, std(0xff2a1a, { emissive: 0xff2a1a, emissiveIntensity: 4 }), this.charge);
    g.add(this.charge);

    // The vault: steel all round, walls of deposit boxes, carts of cash and the bullion table.
    const vaultW = E - VAULT.west;
    const vaultCx = (E + VAULT.west) / 2;
    box(vaultW, 0.04, S - N, vaultCx, 0.02, CZ, std(0x6d7176, { roughness: 0.5, metalness: 0.5 }));
    box(vaultW, H, 0.3, vaultCx, H / 2, N - 0.15, steelDark);
    box(vaultW, H, 0.3, vaultCx, H / 2, S + 0.15, steelDark);
    box(0.3, H, S - N, E + 0.15, H / 2, CZ, steelDark);
    box(vaultW + 0.6, 0.3, S - N + 0.6, vaultCx, H + 0.15, CZ, steelDark);
    box(2, 0.04, 6, vaultCx, H - 0.02, CZ, std(0xeaf4ff, { emissive: 0xdfeeff, emissiveIntensity: 1.6 }));
    const boxes = new THREE.InstancedMesh(new THREE.BoxGeometry(0.02, 0.26, 0.4), brass, 2 * 9 * 8);
    const m = new THREE.Matrix4();
    let n = 0;
    for (const z of [N + 0.02, S - 0.02]) {
      for (let col = 0; col < 9; col++) {
        for (let row = 0; row < 8; row++) {
          m.makeRotationY(Math.PI / 2).setPosition(VAULT.west + 0.6 + col * 0.95, 1.4 + row * 0.32, z);
          boxes.setMatrixAt(n++, m);
        }
      }
    }
    g.add(boxes);
    const cartMat = steel;
    const cash = std(0x6b8f5e, { roughness: 0.8 });
    const gold = std(0xf2c14e, { roughness: 0.25, metalness: 1 });
    const t = BULLION_TABLE;
    box(t.hx * 2, t.height, t.hz * 2, t.x, t.height / 2, t.z, wood);
    for (const item of VAULT_LOOT) {
      const holder = new THREE.Group();
      if (item.kind === 'cash') {
        // The cart stays; its cash goes.
        box(CART.hx * 2, CART.height - 0.1, CART.hz * 2, item.x, (CART.height - 0.1) / 2, item.z, cartMat);
        for (let k = 0; k < 6; k++) box(0.17, 0.1, 0.24, item.x - 0.2 + (k % 3) * 0.2, CART.height - 0.05 + Math.floor(k / 3) * 0.1, item.z, cash, holder);
      } else {
        const bar = box(0.12, 0.06, 0.24, item.x, item.y + 0.03, item.z, gold, holder);
        bar.rotation.y = Math.PI / 2;
      }
      g.add(holder);
      this.loot.push(holder);
    }

    // Exit door on the south wall.
    box(2.2, 2.6, 0.12, BANK_EXIT_PAD.x, 1.3, S - 0.06, wood);
    box(2.6, 0.12, 0.14, BANK_EXIT_PAD.x, 2.65, S - 0.07, brass);
    const exitTex = label('EXIT', '#ffe08a', 256, 64, 'bold 40px system-ui');
    this.textures.push(exitTex);
    const exit = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.4), new THREE.MeshBasicNodeMaterial({ map: exitTex, transparent: true }));
    exit.position.set(BANK_EXIT_PAD.x, 3.1, S - 0.14);
    exit.rotation.y = Math.PI;
    g.add(exit);

    if (lights) {
      for (const [x, z] of [[W + 4, CZ], [LOBBY_CX + 4, CZ], [TELLER_COUNTER.x, TELLER_COUNTER.z + 1]] as const) {
        const light = new THREE.PointLight(0xfff1dc, 45, 14, 2);
        light.position.set(x, H - 0.6, z);
        g.add(light);
      }
    }
    const vaultLight = new THREE.PointLight(0xe8f1ff, 30, 12, 2);
    vaultLight.position.set(vaultCx, H - 0.8, CZ);
    g.add(vaultLight);
    this.strobe = new THREE.PointLight(0xff2a1a, 0, 22, 2);
    this.strobe.position.set(LOBBY_CX, H - 0.5, CZ);
    g.add(this.strobe);
    this.drill.visible = false;
    this.charge.visible = false;
  }

  show(state: BankStateMessage): void {
    this.state = state;
    VAULT_LOOT.forEach((item, i) => {
      this.loot[i]!.visible = (state.loot & (1 << item.id)) === 0;
    });
    this.drill.visible = state.vault === 'drilling' || state.vault === 'jammed' || (state.vault === 'open' && state.method === 'drill');
    this.charge.visible = state.vault === 'fuse';
    this.panelLight.material = state.alarm ? this.panelMats.tripped : state.silent ? this.panelMats.cut : this.panelMats.armed;
  }

  /** Animates the door, drill, charge light and alarm strobe. */
  update(dt: number): void {
    this.time += dt;
    const s = this.state;
    const target = s?.vault === 'open' ? DOOR_OPEN : 0;
    this.doorAngle += Math.max(-DOOR_SPEED * dt, Math.min(DOOR_SPEED * dt, target - this.doorAngle));
    this.door.rotation.y = -this.doorAngle;
    if (s?.vault === 'drilling') this.drillBit.rotation.x += dt * 40;
    this.chargeLight.visible = s?.vault === 'fuse' && Math.floor(this.time * 4) % 2 === 0;
    const loud = !!s && (s.alarm || s.teller === 'alarm' || s.teller === 'handoff');
    this.strobe.intensity = loud ? 30 * Math.max(0, Math.sin(this.time * 9)) : 0;
  }

  dispose(): void {
    this.group.traverse((o) => {
      if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
      disposeObject(o);
    });
    for (const t of this.textures) t.dispose();
    this.group.removeFromParent();
  }
}
