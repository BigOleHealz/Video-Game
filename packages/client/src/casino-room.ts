import * as THREE from 'three/webgpu';
import { BLACKJACK_STOOLS, BLACKJACK_TABLE, SEAT_COUNT, STOOL_SEAT, type CasinoStateMessage } from '@game/shared';
import { disposeObject } from './assets';
import { BlackjackCards } from './blackjack-cards';
import { SeatKind, type Seat } from './vehicle-seat';
import { RouletteView } from './casino-roulette';
import { CasinoWings } from './casino-wings';
import { CasinoFloor } from './casino-floor';
import type { AssetLibrary } from './assets';

const TABLE = BLACKJACK_TABLE;
const MAX_CHIPS = 8;

/** Where a seat's chips stand: on the line from the middle of the dealer's edge out to its stool, nearer the player than the cards. */
function chipSpot(seat: number): { x: number; z: number } {
  const stool = BLACKJACK_STOOLS[seat]!;
  const z0 = TABLE.z - TABLE.hz;
  return { x: TABLE.x + (stool.x - TABLE.x) * 0.6, z: z0 + (stool.z - z0) * 0.6 };
}

/**
 * A blackjack stool as a seat (the frame is the stool's: floor at y 0, facing the dealer down -z): the pelvis on the
 * cushion, feet on the stool's ring, both hands resting on the table's padded rail.
 */
export const TABLE_SEAT: Seat = {
  kind: SeatKind.Wheel,
  hip: new THREE.Vector3(0, STOOL_SEAT, 0),
  grip: new THREE.Vector3(0, TABLE.height + 0.03, -0.32),
  spread: 0.2,
  tilt: 0,
  lean: 0.2,
  footwell: { floor: 0.3, pedals: -0.36 },
  hands: { left: new THREE.Vector3(-0.2, TABLE.height + 0.02, -0.34), right: new THREE.Vector3(0.2, TABLE.height + 0.02, -0.34) },
};
/** Where a seated player's eyes are over their stool: above the cushion, leaning a little in toward the felt. */
export const SEATED_EYE = { up: 0.68, forward: 0.24 } as const;
export function stoolEye(stool: { x: number; z: number; yaw: number }): { x: number; y: number; z: number } {
  return { x: stool.x - Math.sin(stool.yaw) * SEATED_EYE.forward, y: STOOL_SEAT + SEATED_EYE.up, z: stool.z - Math.cos(stool.yaw) * SEATED_EYE.forward };
}

const std = (color: number, opts: { roughness?: number; metalness?: number; emissive?: number; emissiveIntensity?: number } = {}): THREE.MeshStandardNodeMaterial =>
  new THREE.MeshStandardNodeMaterial({ color, roughness: opts.roughness ?? 0.7, metalness: opts.metalness ?? 0, emissive: opts.emissive ?? 0x000000, emissiveIntensity: opts.emissiveIntensity ?? 1 });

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
  private readonly cards = new BlackjackCards();
  private readonly chips: THREE.Mesh[][] = [];
  private readonly turnRing: THREE.Mesh;
  readonly roulette = new RouletteView();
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

    // The cards (dealt out of the shoe) and the chip stacks, laid out when the table changes.
    g.add(this.cards.group);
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
  /** Where the local player stands on the floor (the slot stool they'd stand in steps aside). */
  standAt(x: number, z: number): void {
    this.floor.standAt(x, z);
  }

  update(dt: number): void {
    this.roulette.update(dt);
    this.cards.update(dt);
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

  get cardStats(): { shown: number; flying: number } {
    return this.cards.stats;
  }

  /** Lays the cards and chips out the way the server says the table is. */
  showTable(state: CasinoStateMessage): void {
    this.roulette.show(state.roulette);
    this.cards.show(state.dealer, state.seats.map((seat) => seat.hands.map((h) => h.cards)), state.phase === 'playing' && state.active >= 0 ? { seat: state.active, hand: state.activeHand } : undefined);
    let ringAt = -1;
    state.seats.forEach((seat, i) => {
      const stack = this.chips[i]!;
      // Everything riding: the hands' wagers (doubles and splits included) and the insurance.
      const staked = seat.state === 'playing' ? seat.hands.reduce((n, h) => n + h.bet, 0) + seat.insurance : seat.bet;
      const count = seat.player === 0 || (seat.state !== 'bet' && seat.state !== 'playing') ? 0 : staked === 0 ? 1 : Math.min(MAX_CHIPS, Math.ceil(staked / 10));
      const base = seat.bet >= 50 ? 50 : seat.bet >= 20 ? 20 : seat.bet > 0 ? 10 : 0;
      stack.forEach((chip, k) => {
        chip.visible = k < count;
        if (!chip.visible) return;
        chip.material = this.chipMaterials.get(base)!;
        const c = chipSpot(i);
        chip.position.set(c.x, TABLE.height + 0.018 + k * 0.013, c.z);
      });
      if (state.active === i) ringAt = i;
    });
    this.turnRing.visible = ringAt >= 0;
    if (ringAt >= 0) this.turnRing.position.set(BLACKJACK_STOOLS[ringAt]!.x, 0.05, BLACKJACK_STOOLS[ringAt]!.z);
  }

  dispose(): void {
    // The wings and the floor free their own parts (and leave the library's shared models alone) before the rest goes.
    this.wings.dispose();
    this.floor.dispose();
    this.group.traverse(disposeObject);
    this.cards.dispose();
    this.roulette.dispose();
    for (const copy of this.envCopySet) copy.dispose();
    this.envCopies.clear();
    this.envCopySet.clear();
    this.group.removeFromParent();
  }
}
