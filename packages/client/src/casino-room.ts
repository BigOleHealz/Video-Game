import * as THREE from 'three/webgpu';
import { BLACKJACK_SEATS, BLACKJACK_TABLE, SEAT_COUNT, rankOf, suitOf, type CasinoStateMessage } from '@game/shared';
import { disposeObject } from './assets';
import { RouletteView } from './casino-roulette';
import { CasinoWings } from './casino-wings';
import { CasinoFloor } from './casino-floor';
import type { AssetLibrary } from './assets';

const TABLE = BLACKJACK_TABLE;
/** Larger than a real card (63 × 88 mm) so they read from the seat. */
const CARD_W = 0.11;
const CARD_H = 0.155;
const MAX_CARDS = 8;
const MAX_CHIPS = 8;
const FELT_Y = TABLE.height + 0.012;

/**
 * Where a seat's cards (or chips) go on the half-moon felt: on an arc round the dealer's straight edge (north), the
 * seat's offset along the table turned into an angle, `reach` of the way out to the padded rail.
 */
function seatSpot(dx: number, reach: number): { x: number; z: number } {
  const angle = (dx / 1.5) * 1.0;
  const straight = TABLE.z - TABLE.hz;
  return { x: TABLE.x + Math.sin(angle) * 1.2 * reach, z: straight + Math.cos(angle) * 1.55 * reach };
}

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

const CHIP_COLORS: Record<number, number> = { 0: 0xd8d4c8, 10: 0xe9e6df, 20: 0xc0392b, 50: 0x1f8a4c };

/**
 * The gaming room, as a placeholder interior: carpet, walls, a ceiling with light panels, a slot bank, the exit,
 * and the blackjack table with its cards and chips. Built when the player walks in and disposed when they leave.
 * The interior art thread can replace everything except `showTable`, which only needs the table's felt position.
 */
/** The room's soft warm fill, through the world's sky light while you're inside (World.setIndoorFill). */
export const CASINO_ROOM_FILL = { sky: 0xffe0b8, ground: 0x3a2418, intensity: 0.35 } as const;

export class CasinoRoom {
  readonly group = new THREE.Group();
  private readonly cards: THREE.Mesh[] = [];
  private readonly chips: THREE.Mesh[][] = [];
  private readonly turnRing: THREE.Mesh;
  private readonly atlas = cardAtlas();
  private readonly roulette = new RouletteView();
  private readonly wings: CasinoWings;
  private readonly floor: CasinoFloor;

  constructor(lights: boolean, assets: AssetLibrary | null = null, textureSize: 512 | 1024 = 1024) {
    const g = this.group;
    g.add(this.roulette.group);
    this.wings = new CasinoWings(lights, assets, textureSize);
    g.add(this.wings.group);
    this.floor = new CasinoFloor(lights, assets, textureSize);
    g.add(this.floor.group);
    // The room is lit by its own image-based light (on copies of its materials, see setEnvironment), its glowing coffers
    // and sconces, and a soft warm fill (CASINO_ROOM_FILL, through the world's own sky light) so nothing falls to black on
    // tiers without point lights.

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

  }

  private chipMaterials: Map<number, THREE.Material>;
  /** The hall's image light, once loaded, and the copies of the room's materials that carry it (freed with the room). */
  private env: { texture: THREE.Texture; intensity: number } | null = null;
  private readonly envCopies = new Map<THREE.Material, THREE.Material>();
  private readonly envCopySet = new Set<THREE.Material>();
  private envCheck = 0;

  /** Scrolls the waterfall. `dt` is seconds. */
  update(dt: number): void {
    this.roulette.update(dt);
    // Furniture models arrive after the light: give them its copies too, a couple of times a second.
    this.envCheck -= dt;
    if (this.env && this.envCheck <= 0) {
      this.envCheck = 0.5;
      this.applyEnvironment();
    }
  }

  /**
   * Lights the room with an image light of its own: every standard material in the room is swapped for a copy that
   * carries it. The scene's environment stays the sky's, as swapping it would change the key of every lit shader in view
   * and black the city out while they all rebuilt (the room's own copies build in the background instead).
   */
  setEnvironment(texture: THREE.Texture, intensity: number): void {
    this.env = { texture, intensity };
    this.applyEnvironment();
  }

  private applyEnvironment(): void {
    const env = this.env;
    if (!env) return;
    this.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh || Array.isArray(mesh.material)) return;
      const mat = mesh.material as THREE.MeshStandardMaterial;
      if (!mat.isMeshStandardMaterial || this.envCopySet.has(mat)) return;
      let copy = this.envCopies.get(mat) as THREE.MeshStandardMaterial | undefined;
      if (!copy) {
        copy = mat.clone();
        copy.envMap = env.texture;
        copy.envMapIntensity = env.intensity;
        this.envCopies.set(mat, copy);
        this.envCopySet.add(copy);
      }
      mesh.material = copy;
    });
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
    layout(0, state.dealer, TABLE.x, TABLE.z - 0.42);
    let ringAt = -1;
    state.seats.forEach((seat, i) => {
      const at = BLACKJACK_SEATS[i]!;
      const spot = seatSpot(at.x - TABLE.x, 0.82);
      layout(i + 1, seat.cards, spot.x, spot.z);
      const stack = this.chips[i]!;
      const count = seat.player === 0 || (seat.state !== 'bet' && seat.state !== 'playing' && seat.state !== 'stand' && seat.state !== 'bust' && seat.state !== 'blackjack') ? 0 : seat.bet === 0 ? 1 : Math.min(MAX_CHIPS, Math.ceil(seat.bet / 10));
      const base = seat.bet >= 50 ? 50 : seat.bet >= 20 ? 20 : seat.bet > 0 ? 10 : 0;
      stack.forEach((chip, k) => {
        chip.visible = k < count;
        if (!chip.visible) return;
        chip.material = this.chipMaterials.get(base)!;
        const c = seatSpot(at.x - TABLE.x, 0.55);
        chip.position.set(c.x, TABLE.height + 0.018 + k * 0.013, c.z);
      });
      if (state.active === i) ringAt = i;
    });
    this.turnRing.visible = ringAt >= 0;
    if (ringAt >= 0) this.turnRing.position.set(BLACKJACK_SEATS[ringAt]!.x, 0.05, BLACKJACK_SEATS[ringAt]!.z);
  }

  dispose(): void {
    // The wings and the floor free their own parts (and leave the library's shared models alone) before the rest goes.
    this.wings.dispose();
    this.floor.dispose();
    this.group.traverse(disposeObject);
    this.atlas.dispose();
    this.roulette.dispose();
    for (const copy of this.envCopySet) copy.dispose();
    this.envCopies.clear();
    this.envCopySet.clear();
    this.group.removeFromParent();
  }
}
