import * as THREE from 'three/webgpu';
import { BLACKJACK_SEATS, BLACKJACK_TABLE, CASINO_EXIT_PAD, CASINO_ROOM, SEAT_COUNT, rankOf, suitOf, type CasinoStateMessage } from '@game/shared';
import { disposeObject } from './assets';

const { x: CX, z: CZ, hx: HX, hz: HZ, height: H } = CASINO_ROOM;
const TABLE = BLACKJACK_TABLE;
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

  constructor(lights: boolean) {
    const g = this.group;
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
    const panel = std(0xfff2cf, { emissive: 0xffe6a8, emissiveIntensity: 2.2 });
    // Floor and a marble border.
    box(HX * 2, 0.04, HZ * 2, CX, 0.02, CZ, carpet, true);
    box(HX * 2, 0.045, 0.7, CX, 0.0225, CZ + HZ - 0.35, marble, true);
    box(HX * 2, 0.045, 0.7, CX, 0.0225, CZ - HZ + 0.35, marble, true);
    box(0.7, 0.045, HZ * 2 - 1.4, CX - HX + 0.35, 0.0225, CZ, marble, true);
    box(0.7, 0.045, HZ * 2 - 1.4, CX + HX - 0.35, 0.0225, CZ, marble, true);
    // Walls, ceiling, gold trim.
    box(HX * 2, H, 0.3, CX, H / 2, CZ - HZ - 0.15, wall);
    box(HX * 2, H, 0.3, CX, H / 2, CZ + HZ + 0.15, wall);
    box(0.3, H, HZ * 2, CX - HX - 0.15, H / 2, CZ, wall);
    box(0.3, H, HZ * 2, CX + HX + 0.15, H / 2, CZ, wall);
    box(HX * 2 + 0.6, 0.3, HZ * 2 + 0.6, CX, H + 0.15, CZ, wall);
    for (const sign of [-1, 1]) {
      box(HX * 2, 0.08, 0.06, CX, 1.1, CZ + sign * (HZ - 0.03), gold);
      box(HX * 2, 0.12, 0.08, CX, H - 0.06, CZ + sign * (HZ - 0.04), gold);
      box(0.06, 0.08, HZ * 2, CX + sign * (HX - 0.03), 1.1, CZ, gold);
    }
    for (let i = -2; i <= 2; i++) box(2.4, 0.04, 1.2, CX + i * 4.4, H - 0.02, CZ - 1, panel);
    // A bank of slot machines along the north wall: placeholder dressing.
    for (let i = 0; i < 6; i++) {
      const x = CX - 9 + i * 3.4;
      box(0.9, 1.7, 0.6, x, 0.85, CZ - HZ + 0.5, std(0x1d1d24, { roughness: 0.4, metalness: 0.4 }), true);
      box(0.7, 0.45, 0.04, x, 1.25, CZ - HZ + 0.8, std(0xffd978, { emissive: 0xffb830, emissiveIntensity: 1.8 }));
    }
    // Exit door on the south wall.
    box(2.4, 2.6, 0.12, CASINO_EXIT_PAD.x, 1.3, CZ + HZ - 0.06, std(0x15110c, { roughness: 0.6 }));
    box(2.8, 0.14, 0.14, CASINO_EXIT_PAD.x, 2.7, CZ + HZ - 0.07, gold);
    const exitSign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.5), new THREE.MeshBasicNodeMaterial({ map: textTexture(['EXIT'], '#ffe08a', 256, 64, 'bold 40px system-ui'), transparent: true }));
    exitSign.position.set(CASINO_EXIT_PAD.x, 3.15, CZ + HZ - 0.15);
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
      for (const [x, z] of [[CX - 6, CZ + 1], [CX + 6, CZ + 1], [CX, CZ - 1], [CX, CZ + 4]] as const) {
        const light = new THREE.PointLight(0xffd9a0, 55, 15, 2);
        light.position.set(x, H - 0.8, z);
        g.add(light);
      }
    }
    // A spot over the table, so the felt reads even where the ambient is weak.
    const spot = new THREE.PointLight(0xfff1d6, 14, 6, 2);
    spot.position.set(TABLE.x, 2.4, TABLE.z + 0.6);
    g.add(spot);
  }

  private chipMaterials: Map<number, THREE.Material>;

  /** Lays the cards and chips out the way the server says the table is. */
  showTable(state: CasinoStateMessage): void {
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
    this.group.traverse(disposeObject);
    this.atlas.dispose();
    this.group.removeFromParent();
  }
}
