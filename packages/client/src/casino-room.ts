import * as THREE from 'three/webgpu';
import { BLACKJACK_SEATS, BLACKJACK_TABLE, CASINO_EXIT_PAD, CASINO_PARTITION, CASINO_ROOM, COLUMN_RADIUS, GRAND_STAIRS, LOBBY_COLUMNS, LOBBY_POOL, SEAT_COUNT, SLOT_ISLANDS, SLOT_MACHINES, rankOf, suitOf, type CasinoStateMessage } from '@game/shared';
import { disposeObject } from './assets';
import { RouletteView } from './casino-roulette';
import { CasinoWings } from './casino-wings';
import type { AssetLibrary } from './assets';

const { x: CX, z: CZ, hx: HX, hz: HZ, height: H } = CASINO_ROOM;
const TABLE = BLACKJACK_TABLE;
const PARTITION = CASINO_PARTITION;
const POOL = LOBBY_POOL;
const STAIRS = GRAND_STAIRS;
/** Larger than a real card (63 × 88 mm) so they read from the seat. */
const CARD_W = 0.11;
const CARD_H = 0.155;
const MAX_CARDS = 8;
const MAX_CHIPS = 8;
const FELT_Y = TABLE.height + 0.012;

const std = (color: number, opts: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number } = {}): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness: opts.roughness ?? 0.7, metalness: opts.metalness ?? 0, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 1 });

/** 13 ranks × 4 suits, then a row with the card back. */
function cardAtlas(): THREE.CanvasTexture {
  const w = 96;
  const h = 134;
  const canvas = document.createElement('canvas');
  canvas.width = w * 13;
  canvas.height = h * 5;
  const g = canvas.getContext('2d')!;
  const ranks = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
  const suits = ['♠', '♥', '♦', '♣'];
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (let s = 0; s < 4; s++) {
    for (let r = 0; r < 13; r++) {
      const x = r * w;
      const y = s * h;
      g.fillStyle = '#f7f2e4';
      g.fillRect(x + 2, y + 2, w - 4, h - 4);
      g.strokeStyle = '#c9c1a8';
      g.lineWidth = 2;
      g.strokeRect(x + 3, y + 3, w - 6, h - 6);
      g.fillStyle = s === 1 || s === 2 ? '#b3261e' : '#16161a';
      g.font = 'bold 34px system-ui, sans-serif';
      g.fillText(ranks[r]!, x + 20, y + 26);
      g.font = '28px system-ui, sans-serif';
      g.fillText(suits[s]!, x + 20, y + 54);
      g.font = '56px system-ui, sans-serif';
      g.fillText(suits[s]!, x + w / 2, y + h / 2 + 18);
    }
  }
  for (let i = 0; i < 1; i++) {
    const y = 4 * h;
    g.fillStyle = '#6f1b27';
    g.fillRect(2, y + 2, w - 4, h - 4);
    g.strokeStyle = '#e8c46a';
    g.lineWidth = 3;
    g.strokeRect(10, y + 10, w - 20, h - 20);
    g.beginPath();
    g.moveTo(w / 2, y + 22);
    g.lineTo(w - 22, y + h / 2);
    g.lineTo(w / 2, y + h - 22);
    g.lineTo(22, y + h / 2);
    g.closePath();
    g.stroke();
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

function textTexture(lines: string[], color: string, width: number, height: number, font: string): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.fillStyle = 'rgba(0,0,0,0)';
  g.clearRect(0, 0, width, height);
  g.fillStyle = color;
  g.font = font;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  lines.forEach((line, i) => g.fillText(line, width / 2, ((i + 1) * height) / (lines.length + 1)));
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Soft vertical streaks that scroll downward to read as falling water. */
function streakTexture(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 128;
  canvas.height = 256;
  const g = canvas.getContext('2d')!;
  g.fillStyle = 'rgba(120,190,230,0.55)';
  g.fillRect(0, 0, 128, 256);
  let seed = 7;
  const rand = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296);
  for (let i = 0; i < 46; i++) {
    const x = rand() * 128;
    const w = 1 + rand() * 4;
    g.fillStyle = `rgba(255,255,255,${0.25 + rand() * 0.5})`;
    g.fillRect(x, 0, w, 256);
    g.fillStyle = `rgba(40,110,170,${0.15 + rand() * 0.25})`;
    g.fillRect(x + w + 2, 0, w * 0.6, 256);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 2);
  return tex;
}

const CHIP_COLORS: Record<number, number> = { 0: 0xd8d4c8, 10: 0xe9e6df, 20: 0xc0392b, 50: 0x1f8a4c };

/**
 * The gaming room, as a placeholder interior: carpet, walls, a ceiling with light panels, a slot bank, the exit,
 * and the blackjack table with its cards and chips. Built when the player walks in and disposed when they leave.
 * The interior art thread can replace everything except `showTable`, which only needs the table's felt position.
 */
export class CasinoRoom {
  readonly group = new THREE.Group();
  private readonly cards: THREE.Mesh[] = [];
  private readonly chips: THREE.Mesh[][] = [];
  private readonly turnRing: THREE.Mesh;
  private readonly atlas = cardAtlas();
  private readonly dropGeometry = new THREE.ConeGeometry(0.05, 0.3, 5);
  private readonly waterTexture: THREE.CanvasTexture;
  private readonly roulette = new RouletteView();
  private readonly wings: CasinoWings;

  constructor(lights: boolean, assets: AssetLibrary | null = null, textureSize: 512 | 1024 = 1024) {
    const g = this.group;
    g.add(this.roulette.group);
    this.wings = new CasinoWings(lights, assets, textureSize);
    g.add(this.wings.group);
    // The room lights itself (the world's sun and sky are off while you're in it): a warm fill on every tier, with
    // point lights over the tables and chandeliers on the tiers that can afford them.
    const fill = new THREE.HemisphereLight(0xffe0b8, 0x3a2418, 1.5);
    g.add(fill);
    const box = (w: number, h: number, d: number, x: number, y: number, z: number, mat: THREE.Material, shadow = false): THREE.Mesh => {
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      m.position.set(x, y, z);
      m.receiveShadow = shadow;
      g.add(m);
      return m;
    };
    const carpet = std(0x5b1722, { roughness: 0.95 });
    const wall = std(0x2c2a2e, { roughness: 0.85 });
    const gold = std(0xd6b256, { roughness: 0.3, metalness: 0.85 });
    const marble = std(0xe5ddc8, { roughness: 0.25 });
    const darkMarble = std(0x2b2b31, { roughness: 0.2 });
    const panel = std(0xfff2cf, { emissive: 0xffe6a8, emissiveIntensity: 2.2 });
    const machineBody = std(0x1d1d24, { roughness: 0.4, metalness: 0.4 });
    const machineGlow = [0xffb830, 0x59d0ff, 0xff5c8a, 0x7dff9a].map((c) => std(0xffd978, { emissive: c, emissiveIntensity: 1.8 }));
    const zSouth = CZ + HZ;
    const zNorth = CZ - HZ;
    const zSplit = PARTITION.z;

    // Floors: carpet on the gaming floor, a marble lobby with a gold inlay down the middle.
    box(HX * 2, 0.04, zSplit - zNorth, CX, 0.02, (zSplit + zNorth) / 2, carpet, true);
    box(HX * 2, 0.045, zSouth - zSplit, CX, 0.0225, (zSouth + zSplit) / 2, marble, true);
    box(1.2, 0.05, zSouth - zSplit - 1, CX, 0.025, (zSouth + zSplit) / 2, darkMarble, true);
    box(0.12, 0.055, zSouth - zSplit - 1, CX - 0.7, 0.0275, (zSouth + zSplit) / 2, gold);
    box(0.12, 0.055, zSouth - zSplit - 1, CX + 0.7, 0.0275, (zSouth + zSplit) / 2, gold);

    // Outer walls, ceiling and trim.
    box(HX * 2, H, 0.3, CX, H / 2, zNorth - 0.15, wall);
    box(HX * 2, H, 0.3, CX, H / 2, zSouth + 0.15, wall);
    // (The west wall is built with the wings, which cut a doorway into it for each.)
    box(0.3, H, HZ * 2, CX + HX + 0.15, H / 2, CZ, wall);
    box(HX * 2 + 0.6, 0.3, HZ * 2 + 0.6, CX, H + 0.15, CZ, wall);
    for (const z of [zNorth + 0.03, zSouth - 0.03]) box(HX * 2, 0.12, 0.08, CX, H - 0.06, z, gold);
    for (const sign of [-1, 1]) box(0.08, 0.12, HZ * 2, CX + sign * (HX - 0.04), H - 0.06, CZ, gold);

    // The partition, either side of the archway, with a gold arch over it.
    for (const side of [-1, 1]) {
      const inner = PARTITION.halfGap;
      const width = HX - inner;
      box(width, H, 0.5, CX + side * (inner + width / 2), H / 2, zSplit, wall);
      box(width, 0.1, 0.56, CX + side * (inner + width / 2), 1.1, zSplit, gold);
    }
    box(PARTITION.halfGap * 2 + 0.4, 0.5, 0.6, CX, 4.6, zSplit, gold);
    box(PARTITION.halfGap * 2, H - 4.85, 0.5, CX, 4.85 + (H - 4.85) / 2, zSplit, wall);
    const arcade = new THREE.Mesh(new THREE.PlaneGeometry(4.6, 0.7), new THREE.MeshBasicNodeMaterial({ map: textTexture(['SALT ARCADE'], '#ffe08a', 512, 96, 'bold 58px system-ui'), transparent: true }));
    arcade.position.set(CX, 4.0, zSplit - 0.3);
    arcade.rotation.y = Math.PI;
    g.add(arcade);

    // Gaming floor: ceiling panels, two slot islands, a bank of slots along the north wall, and columns of light.
    for (let i = -2; i <= 2; i++) box(2.4, 0.04, 1.2, CX + i * 4.4, 4.98, CZ - 1, panel);
    box(HX * 2, 0.15, 0.3, CX, 5.05, zSplit - 0.2, gold);
    box(HX * 2, 0.2, zSplit - zNorth, CX, 5.1, (zSplit + zNorth) / 2, wall);
    const salonGlow = std(0xffe6a8, { emissive: 0xb86bff, emissiveIntensity: 2 });
    const machine = (x: number, z: number, facing: 1 | -1, n: number, salon: boolean): void => {
      box(0.9, 1.7, 0.6, x, 0.85, z, salon ? darkMarble : machineBody, true);
      box(0.7, 0.45, 0.04, x, 1.25, z + facing * 0.31, salon ? salonGlow : machineGlow[n % machineGlow.length]!);
      box(0.8, 0.08, 0.5, x, 1.74, z, gold);
      // High-limit machines wear a gold band.
      if (salon) box(0.92, 0.06, 0.62, x, 0.7, z, gold);
    };
    // Machines come from the shared list, so the ones you can play are the ones you see.
    SLOT_MACHINES.forEach((m, n) => machine(m.x, m.z, m.facing, n, m.salon));
    // The high-limit salon: a dark rug under its machines and a lit plaque over them.
    const salonMachines = SLOT_MACHINES.filter((m) => m.salon);
    if (salonMachines.length > 0) {
      const west = salonMachines[0]!.x - 1.1;
      const east = salonMachines[salonMachines.length - 1]!.x + 1.1;
      const rugZ = salonMachines[0]!.z - 1.5;
      box(east - west, 0.02, 3.4, (west + east) / 2, 0.012, rugZ, std(0x2a1238, { roughness: 0.95 }));
      const plaque = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.5), new THREE.MeshBasicNodeMaterial({ map: textTexture(['HIGH LIMIT'], '#e8c46a', 512, 128, '700 64px system-ui'), transparent: true }));
      plaque.rotation.y = Math.PI;
      plaque.position.set((west + east) / 2, 2.55, salonMachines[0]!.z + 0.2);
      g.add(plaque);
    }
    for (const island of SLOT_ISLANDS) box(island.hx * 2 + 0.2, 0.08, island.hz * 2 + 0.2, island.x, 1.84, island.z, gold);
    // Chandeliers: a gold ring with crystal drops, over the gaming floor and in the lobby.
    const crystal = std(0xfff8e6, { emissive: 0xffeab8, emissiveIntensity: 2.4, roughness: 0.1 });
    const chandelier = (x: number, y: number, z: number, radius: number, ceiling: number): void => {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.05, 6, 24), gold);
      ring.rotation.x = Math.PI / 2;
      ring.position.set(x, y, z);
      g.add(ring);
      box(0.06, ceiling - y, 0.06, x, y + (ceiling - y) / 2, z, gold);
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const drop = new THREE.Mesh(this.dropGeometry, crystal);
        drop.position.set(x + Math.cos(a) * radius, y - 0.18, z + Math.sin(a) * radius);
        g.add(drop);
      }
    };
    chandelier(CX - 6, 4.0, CZ - 3, 1.1, 5);
    chandelier(CX + 6, 4.0, CZ - 3, 1.1, 5);
    chandelier(CX, 6.2, zSouth - 8, 1.6, H);

    // Lobby: columns, the grand stairs on the east, the cascade waterfall and its pool on the west.
    for (const c of LOBBY_COLUMNS) {
      const shaft = new THREE.Mesh(new THREE.CylinderGeometry(COLUMN_RADIUS * 0.85, COLUMN_RADIUS, H - 0.5, 14), marble);
      shaft.position.set(c.x, H / 2, c.z);
      g.add(shaft);
      box(COLUMN_RADIUS * 2.6, 0.25, COLUMN_RADIUS * 2.6, c.x, 0.125, c.z, gold);
      box(COLUMN_RADIUS * 2.6, 0.25, COLUMN_RADIUS * 2.6, c.x, H - 0.125, c.z, gold);
    }
    // Stairs: five wide steps rising to a landing, with gold rails.
    for (let i = 0; i < 5; i++) {
      const depth = STAIRS.hx * 2 - i * 0.7;
      box(depth, STAIRS.height * ((i + 1) / 5), STAIRS.hz * 2, STAIRS.x + STAIRS.hx - depth / 2, (STAIRS.height * ((i + 1) / 5)) / 2, STAIRS.z, i % 2 ? marble : darkMarble, true);
    }
    for (const side of [-1, 1]) box(STAIRS.hx * 2, 0.08, 0.08, STAIRS.x, STAIRS.height * 0.6 + 0.5, STAIRS.z + side * STAIRS.hz, gold);
    // The cascade: a triple-height wall of falling water into a marble pool.
    box(0.4, H, POOL.hz * 2 + 1, CX - HX + 0.2, H / 2, POOL.z, std(0x23262b, { roughness: 0.3, metalness: 0.2 }));
    this.waterTexture = streakTexture();
    const fall = new THREE.Mesh(
      new THREE.PlaneGeometry(POOL.hz * 2, H - 0.6),
      new THREE.MeshStandardNodeMaterial({ map: this.waterTexture, color: 0xcdeeff, emissive: 0x6fb8e0, emissiveIntensity: 0.55, roughness: 0.15, transparent: true, opacity: 0.82 }),
    );
    fall.position.set(CX - HX + 0.45, 0.5 + (H - 0.6) / 2, POOL.z);
    fall.rotation.y = Math.PI / 2;
    g.add(fall);
    box(POOL.hx * 2 + 0.2, POOL.height, POOL.hz * 2 + 0.2, POOL.x, POOL.height / 2, POOL.z, marble, true);
    const pool = new THREE.Mesh(new THREE.PlaneGeometry(POOL.hx * 2 - 0.2, POOL.hz * 2 - 0.2), std(0x6fc8e8, { emissive: 0x2d8fb8, emissiveIntensity: 0.6, roughness: 0.05 }));
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(POOL.x, POOL.height + 0.01, POOL.z);
    g.add(pool);
    const lobbySign = new THREE.Mesh(new THREE.PlaneGeometry(5, 0.8), new THREE.MeshBasicNodeMaterial({ map: textTexture(['PALMA DE SAL'], '#ffe08a', 640, 100, 'bold 64px system-ui'), transparent: true }));
    lobbySign.position.set(CX, 6.4, zSouth - 0.2);
    lobbySign.rotation.y = Math.PI;
    g.add(lobbySign);

    // Exit door on the south wall.
    box(2.4, 2.6, 0.12, CASINO_EXIT_PAD.x, 1.3, zSouth - 0.06, std(0x15110c, { roughness: 0.6 }));
    box(2.8, 0.14, 0.14, CASINO_EXIT_PAD.x, 2.7, zSouth - 0.07, gold);
    const exitSign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.5), new THREE.MeshBasicNodeMaterial({ map: textTexture(['EXIT'], '#ffe08a', 256, 64, 'bold 40px system-ui'), transparent: true }));
    exitSign.position.set(CASINO_EXIT_PAD.x, 3.15, zSouth - 0.15);
    exitSign.rotation.y = Math.PI;
    g.add(exitSign);

    // The table.
    const felt = std(0x0d6b43, { roughness: 0.95 });
    box(TABLE.hx * 2, TABLE.height - 0.05, TABLE.hz * 2, TABLE.x, (TABLE.height - 0.05) / 2, TABLE.z, std(0x2a160c, { roughness: 0.5 }), true);
    box(TABLE.hx * 2 + 0.16, 0.06, TABLE.hz * 2 + 0.16, TABLE.x, TABLE.height - 0.03, TABLE.z, std(0x1a1210, { roughness: 0.55 }), true);
    box(TABLE.hx * 2, 0.02, TABLE.hz * 2, TABLE.x, TABLE.height + 0.002, TABLE.z, felt, true);
    const banner = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.32), new THREE.MeshBasicNodeMaterial({ map: textTexture(['BLACKJACK PAYS 3 TO 2', 'Dealer stands on all 17'], '#e8c46a', 512, 128, '600 34px system-ui'), transparent: true }));
    banner.rotation.x = -Math.PI / 2;
    banner.position.set(TABLE.x, FELT_Y, TABLE.z - 0.28);
    g.add(banner);

    // Card and chip pools, positioned when the table changes.
    const cardMat = new THREE.MeshStandardNodeMaterial({ map: this.atlas, roughness: 0.6 });
    for (let i = 0; i < (SEAT_COUNT + 1) * MAX_CARDS; i++) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(CARD_W, CARD_H), cardMat);
      m.rotation.x = -Math.PI / 2;
      m.visible = false;
      g.add(m);
      this.cards.push(m);
    }
    const chipGeometry = new THREE.CylinderGeometry(0.035, 0.035, 0.012, 20);
    const chipMaterials = new Map<number, THREE.Material>(Object.entries(CHIP_COLORS).map(([stake, color]) => [Number(stake), std(color, { roughness: 0.4 })]));
    for (let s = 0; s < SEAT_COUNT; s++) {
      const stack: THREE.Mesh[] = [];
      for (let i = 0; i < MAX_CHIPS; i++) {
        const m = new THREE.Mesh(chipGeometry, chipMaterials.get(10)!);
        m.visible = false;
        g.add(m);
        stack.push(m);
      }
      this.chips.push(stack);
    }
    this.chipMaterials = chipMaterials;
    this.turnRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 40), new THREE.MeshBasicNodeMaterial({ color: 0xe8c46a, side: THREE.DoubleSide, transparent: true, opacity: 0.85 }));
    this.turnRing.rotation.x = -Math.PI / 2;
    this.turnRing.position.y = 0.05;
    this.turnRing.visible = false;
    g.add(this.turnRing);

    if (lights) {
      for (const [x, z] of [[CX - 6, CZ - 3], [CX + 6, CZ - 3], [CX, zSouth - 8]] as const) {
        const light = new THREE.PointLight(0xffd9a0, 70, 16, 2);
        light.position.set(x, z > zSplit ? 5.4 : 3.6, z);
        g.add(light);
      }
      const cool = new THREE.PointLight(0xaee4ff, 40, 10, 2);
      cool.position.set(POOL.x + 2.5, 2.4, POOL.z);
      g.add(cool);
    }
    // A spot over the table, so the felt reads even where the ambient is weak.
    const spot = new THREE.PointLight(0xfff1d6, 14, 6, 2);
    spot.position.set(TABLE.x, 2.4, TABLE.z + 0.6);
    g.add(spot);
  }

  private chipMaterials: Map<number, THREE.Material>;

  /** Scrolls the waterfall. `dt` is seconds. */
  update(dt: number): void {
    this.waterTexture.offset.y -= dt * 0.9;
    this.roulette.update(dt);
  }

  /** Lays the cards and chips out the way the server says the table is. */
  showTable(state: CasinoStateMessage): void {
    this.roulette.show(state.roulette);
    const layout = (slot: number, cards: readonly number[], x: number, z: number): void => {
      for (let i = 0; i < MAX_CARDS; i++) {
        const mesh = this.cards[slot * MAX_CARDS + i]!;
        const card = cards[i];
        mesh.visible = card !== undefined;
        if (card === undefined) continue;
        const col = card < 0 ? 0 : rankOf(card);
        const row = card < 0 ? 4 : suitOf(card);
        const uv = mesh.geometry.getAttribute('uv') as THREE.BufferAttribute;
        const [u0, u1, v1, v0] = [col / 13, (col + 1) / 13, 1 - row / 5, 1 - (row + 1) / 5];
        uv.setXY(0, u0, v1).setXY(1, u1, v1).setXY(2, u0, v0).setXY(3, u1, v0);
        uv.needsUpdate = true;
        // Slightly fanned, newest on top.
        mesh.position.set(x + (i - (cards.length - 1) / 2) * Math.min(0.125, 0.9 / cards.length), FELT_Y + 0.001 * (i + 1), z + i * 0.004);
        mesh.rotation.z = (i - (cards.length - 1) / 2) * 0.03;
      }
    };
    layout(0, state.dealer, TABLE.x, TABLE.z - 0.5);
    let ringAt = -1;
    state.seats.forEach((seat, i) => {
      const at = BLACKJACK_SEATS[i]!;
      layout(i + 1, seat.cards, at.x, TABLE.z + 0.4);
      const stack = this.chips[i]!;
      const count = seat.player === 0 || (seat.state !== 'bet' && seat.state !== 'playing' && seat.state !== 'stand' && seat.state !== 'bust' && seat.state !== 'blackjack') ? 0 : seat.bet === 0 ? 1 : Math.min(MAX_CHIPS, Math.ceil(seat.bet / 10));
      const base = seat.bet >= 50 ? 50 : seat.bet >= 20 ? 20 : seat.bet > 0 ? 10 : 0;
      stack.forEach((chip, k) => {
        chip.visible = k < count;
        if (!chip.visible) return;
        chip.material = this.chipMaterials.get(base)!;
        chip.position.set(at.x - 0.32, TABLE.height + 0.018 + k * 0.013, TABLE.z + 0.12);
      });
      if (state.active === i) ringAt = i;
    });
    this.turnRing.visible = ringAt >= 0;
    if (ringAt >= 0) this.turnRing.position.set(BLACKJACK_SEATS[ringAt]!.x, 0.05, BLACKJACK_SEATS[ringAt]!.z);
  }

  dispose(): void {
    this.wings.dispose();
    this.group.traverse(disposeObject);
    this.atlas.dispose();
    this.waterTexture.dispose();
    this.roulette.dispose();
    this.dropGeometry.dispose();
    this.group.removeFromParent();
  }
}
