import * as THREE from 'three/webgpu';
import { BLACKJACK_STOOLS, BLACKJACK_TABLE, MAX_HANDS, SEAT_COUNT, rankOf, suitOf } from '@game/shared';

const TABLE = BLACKJACK_TABLE;
/** 1.7 times a real card (63 × 88 mm): the table is a big one, and the indices have to read from the stool. */
export const CARD_W = 0.107;
export const CARD_H = 0.15;
const MAX_CARDS = 8;
const FELT_Y = TABLE.height + 0.012;
/** The dealer's shoe, on the dealer's left (+x), where every card starts its flight. */
export const SHOE = { x: TABLE.x + 0.82, y: FELT_Y + 0.06, z: TABLE.z - TABLE.hz + 0.3 } as const;
/** One card's flight from the shoe, s; the gap between cards dealt together, s; a hole card turning over, s. */
export const DEAL_SECONDS = 0.34;
export const DEAL_GAP = 0.22;
const FLIP_SECONDS = 0.3;
/** How far along a seat's cascade each card sits from the last: right and toward the dealer, in card widths and heights. */
const CASCADE = { right: 0.42, up: 0.2 };
/** Split hands lie side by side: each hand's cascade is tighter, and the hands are this many card widths apart. */
const SPLIT = { scale: 0.62, gap: 1.62 };
/** Pool slots: the dealer's, then each seat's room for its hands. */
const SLOTS = 1 + SEAT_COUNT * MAX_HANDS;
/** The dealer's cards overlap side by side, the hole card tucked under the up card. */
const DEALER_STEP = 0.58;
/** How far out from the dealer's edge toward each stool a seat's cards lie, as a fraction of the way to the stool. */
const CARD_REACH = 0.47;

/** Atlas cell size in pixels (13 ranks across, 4 suits and a row for the back down). */
const CELL_W = 160;
const CELL_H = 224;
const RANKS = ['A', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K'];
const SUITS = ['♠', '♥', '♦', '♣'];
/** Where the pips go on a number card, as fractions of the card (x across, y down the inner panel). */
const PIPS: Record<number, [number, number][]> = {
  2: [[0.5, 0.2], [0.5, 0.8]],
  3: [[0.5, 0.2], [0.5, 0.5], [0.5, 0.8]],
  4: [[0.3, 0.2], [0.7, 0.2], [0.3, 0.8], [0.7, 0.8]],
  5: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.5], [0.3, 0.8], [0.7, 0.8]],
  6: [[0.3, 0.2], [0.7, 0.2], [0.3, 0.5], [0.7, 0.5], [0.3, 0.8], [0.7, 0.8]],
  7: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.35], [0.3, 0.5], [0.7, 0.5], [0.3, 0.8], [0.7, 0.8]],
  8: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.35], [0.3, 0.5], [0.7, 0.5], [0.5, 0.65], [0.3, 0.8], [0.7, 0.8]],
  9: [[0.3, 0.2], [0.7, 0.2], [0.3, 0.4], [0.7, 0.4], [0.5, 0.5], [0.3, 0.6], [0.7, 0.6], [0.3, 0.8], [0.7, 0.8]],
  10: [[0.3, 0.2], [0.7, 0.2], [0.5, 0.3], [0.3, 0.4], [0.7, 0.4], [0.3, 0.6], [0.7, 0.6], [0.5, 0.7], [0.3, 0.8], [0.7, 0.8]],
};

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

/** The deck as one texture: every face drawn on a canvas (rounded corners cut out for the alpha test), then the back. */
function cardAtlas(): THREE.CanvasTexture {
  const w = CELL_W;
  const h = CELL_H;
  const canvas = document.createElement('canvas');
  canvas.width = w * 13;
  canvas.height = h * 5;
  const g = canvas.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const serif = 'Georgia, "Times New Roman", serif';
  for (let s = 0; s < 4; s++) {
    for (let r = 0; r < 13; r++) {
      const x = r * w;
      const y = s * h;
      const ink = s === 1 || s === 2 ? '#b0181e' : '#141418';
      roundRect(g, x + 3, y + 3, w - 6, h - 6, 14);
      g.fillStyle = '#fbf8ef';
      g.fill();
      g.strokeStyle = '#d6cfba';
      g.lineWidth = 2;
      g.stroke();
      // Corner indices, top left and (turned round) bottom right: big enough to read with the cards fanned.
      const index = (): void => {
        g.fillStyle = ink;
        g.font = `bold ${r === 9 ? 36 : 42}px ${serif}`;
        g.fillText(RANKS[r]!, x + 26, y + 30);
        g.font = `34px ${serif}`;
        g.fillText(SUITS[s]!, x + 26, y + 66);
      };
      index();
      g.save();
      g.translate(x + w / 2, y + h / 2);
      g.rotate(Math.PI);
      g.translate(-(x + w / 2), -(y + h / 2));
      index();
      g.restore();
      g.fillStyle = ink;
      const pips = PIPS[r + 1];
      if (r === 0) {
        g.font = `110px ${serif}`;
        g.fillText(SUITS[s]!, x + w / 2, y + h / 2 + 6);
      } else if (pips) {
        g.font = `${r >= 8 ? 34 : 38}px ${serif}`;
        const top = y + 34;
        const span = h - 68;
        for (const [px, py] of pips) {
          const cx = x + 22 + px * (w - 44);
          const cy = top + py * span;
          if (py > 0.55) {
            g.save();
            g.translate(cx, cy);
            g.rotate(Math.PI);
            g.fillText(SUITS[s]!, 0, 0);
            g.restore();
          } else g.fillText(SUITS[s]!, cx, cy);
        }
      } else {
        // Court cards: a gilt frame round a large letter and its suit.
        g.strokeStyle = '#b8902f';
        g.lineWidth = 3;
        g.strokeRect(x + 46, y + 40, w - 92, h - 80);
        g.fillStyle = 'rgba(184,144,47,0.12)';
        g.fillRect(x + 46, y + 40, w - 92, h - 80);
        g.fillStyle = ink;
        g.font = `bold 72px ${serif}`;
        g.fillText(RANKS[r]!, x + w / 2, y + h / 2 - 14);
        g.font = `40px ${serif}`;
        g.fillText(SUITS[s]!, x + w / 2, y + h / 2 + 44);
      }
    }
  }
  // The back: the house's oxblood with a gold border and lattice.
  const y = 4 * h;
  roundRect(g, 3, y + 3, w - 6, h - 6, 14);
  g.fillStyle = '#5e1420';
  g.fill();
  g.strokeStyle = '#f2f0e8';
  g.lineWidth = 6;
  g.stroke();
  g.save();
  roundRect(g, 14, y + 14, w - 28, h - 28, 8);
  g.clip();
  g.strokeStyle = 'rgba(232,196,106,0.55)';
  g.lineWidth = 2;
  for (let k = -h; k < w + h; k += 14) {
    g.beginPath();
    g.moveTo(k, y);
    g.lineTo(k + h, y + h);
    g.moveTo(k + h, y);
    g.lineTo(k, y + h);
    g.stroke();
  }
  g.restore();
  g.strokeStyle = '#e8c46a';
  g.lineWidth = 3;
  roundRect(g, 14, y + 14, w - 28, h - 28, 8);
  g.stroke();
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** The rules line printed on the felt, in gold on transparent, so it takes the felt's colour and light. */
function feltRules(): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 600;
  canvas.height = 260;
  const g = canvas.getContext('2d')!;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = 'rgba(244,222,150,0.95)';
  g.font = 'bold 70px Georgia, "Times New Roman", serif';
  g.fillText('DEALER STANDS', canvas.width / 2, 52);
  g.fillText('ON ALL 17s', canvas.width / 2, 138);
  g.font = 'bold 40px Georgia, "Times New Roman", serif';
  g.fillText('Late surrender · 6 decks', canvas.width / 2, 216);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/** Atlas UVs of a card's face (`card` < 0 is the back), as [u0, u1, v0, v1]. */
export function cardUv(card: number): [number, number, number, number] {
  const col = card < 0 ? 0 : rankOf(card);
  const row = card < 0 ? 4 : suitOf(card);
  return [col / 13, (col + 1) / 13, 1 - (row + 1) / 5, 1 - row / 5];
}

/** A card with two faces: the face on +z (UVs set per card), the back on -z. Up the card is +y. */
function cardGeometry(): THREE.BufferGeometry {
  const hw = CARD_W / 2;
  const hh = CARD_H / 2;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute([-hw, hh, 0, hw, hh, 0, -hw, -hh, 0, hw, -hh, 0, hw, hh, 0, -hw, hh, 0, hw, -hh, 0, -hw, -hh, 0], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, -1, 0, 0, -1, 0, 0, -1, 0, 0, -1], 3));
  const [u0, u1, v0, v1] = cardUv(-1);
  g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 1, 1, 1, 0, 0, 1, 0, u0, v1, u1, v1, u0, v0, u1, v0], 2));
  g.setIndex([0, 2, 1, 2, 3, 1, 4, 6, 5, 6, 7, 5]);
  return g;
}

function setFace(geometry: THREE.BufferGeometry, card: number): void {
  const [u0, u1, v0, v1] = cardUv(card);
  const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
  uv.setXY(0, u0, v1).setXY(1, u1, v1).setXY(2, u0, v0).setXY(3, u1, v0);
  uv.needsUpdate = true;
}

/** Where a card lies on the felt: centre, the way its top points (yaw, as a body's), and whether it's face down. */
export interface CardSpot {
  x: number;
  y: number;
  z: number;
  yaw: number;
  down: boolean;
}

/**
 * Where each card of a hand lies. Slot 0 is the dealer: side by side along the straight edge, the hole card under the
 * up card. Slots 1-4 are the seats: a cascade on the felt in front of the stool, turned to face it, each card stepped
 * right and toward the dealer so every corner index stays in view.
 */
export function cardSpots(slot: number, cards: readonly number[], hand = 0, hands = 1): CardSpot[] {
  const n = cards.length;
  if (slot === 0) {
    const step = CARD_W * DEALER_STEP;
    const x0 = TABLE.x - ((n - 1) * step) / 2;
    // The hole card (second) lies just under the up card; later cards each on top of the one before.
    return cards.map((card, i) => ({ x: x0 + i * step, y: FELT_Y + (i === 1 ? 0.0005 : 0.001 * (i + 1)), z: TABLE.z - TABLE.hz + 0.34, yaw: 0, down: card < 0 }));
  }
  const stool = BLACKJACK_STOOLS[slot - 1]!;
  const edge = { x: TABLE.x, z: TABLE.z - TABLE.hz };
  const cx = edge.x + (stool.x - edge.x) * CARD_REACH;
  const cz = edge.z + (stool.z - edge.z) * CARD_REACH;
  const right = { x: Math.cos(stool.yaw), z: -Math.sin(stool.yaw) };
  const ahead = { x: -Math.sin(stool.yaw), z: -Math.cos(stool.yaw) };
  const tight = hands > 1 ? SPLIT.scale : 1;
  const dx = CARD_W * CASCADE.right * tight;
  const dz = CARD_H * CASCADE.up * tight;
  // Hands side by side, the first on the player's left.
  const shift = hands > 1 ? (hand - (hands - 1) / 2) * CARD_W * SPLIT.gap : 0;
  return cards.map((card, i) => {
    const k = i - (n - 1) / 2;
    return {
      x: cx + right.x * (dx * k + shift) + ahead.x * dz * k,
      y: FELT_Y + 0.001 * (i + 1),
      z: cz + right.z * (dx * k + shift) + ahead.z * dz * k,
      yaw: stool.yaw,
      down: card < 0,
    };
  });
}

interface Card {
  mesh: THREE.Mesh;
  /** The value drawn on its face, undefined while it's off the table. */
  value: number | undefined;
  from: THREE.Vector3;
  fromYaw: number;
  /** Seconds before it leaves the shoe, then its flight's progress 0..1. */
  wait: number;
  flight: number;
  /** 0 face up, π face down. */
  flip: number;
  spot: CardSpot;
}

const qYaw = new THREE.Quaternion();
const qLay = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
const qFlip = new THREE.Quaternion();
const Y = new THREE.Vector3(0, 1, 0);
const smooth = (t: number): number => t * t * (3 - 2 * t);

/**
 * The cards on the blackjack table as real cards: dealt one by one out of the shoe in an arc, turning face up as they
 * land, the hole card turned over when the dealer plays. One pool of two-faced cards (4 triangles each) on one atlas.
 */
export class BlackjackCards {
  readonly group = new THREE.Group();
  private readonly atlas = cardAtlas();
  private readonly material: THREE.MeshStandardNodeMaterial;
  private readonly cards: Card[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly marker: THREE.Mesh;
  private readonly felt: THREE.CanvasTexture;

  constructor() {
    this.material = new THREE.MeshStandardNodeMaterial({ map: this.atlas, roughness: 0.55, alphaTest: 0.5 });
    for (let i = 0; i < SLOTS * MAX_CARDS; i++) {
      const mesh = new THREE.Mesh(cardGeometry(), this.material);
      mesh.visible = false;
      mesh.matrixAutoUpdate = true;
      this.group.add(mesh);
      this.cards.push({ mesh, value: undefined, from: new THREE.Vector3(), fromYaw: 0, wait: 0, flight: 1, flip: 0, spot: { x: 0, y: 0, z: 0, yaw: 0, down: false } });
    }
    // The shoe: a walnut box with a brass lip, a card showing at its mouth.
    const walnut = new THREE.MeshStandardNodeMaterial({ color: 0x3a2014, roughness: 0.45 });
    const brass = new THREE.MeshStandardNodeMaterial({ color: 0xc9a24a, metalness: 1, roughness: 0.3 });
    this.materials.push(this.material, walnut, brass);
    // The active hand's pad: a thin gold plate lying on the felt, scaled to the hand.
    const glow = new THREE.MeshBasicNodeMaterial({ color: 0xffd34d, transparent: true, opacity: 0.55, depthWrite: false });
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    this.marker = new THREE.Mesh(plane, glow);
    this.marker.visible = false;
    this.marker.renderOrder = 1;
    this.group.add(this.marker);
    this.materials.push(glow);
    // The house rules, printed on the felt in front of the dealer.
    this.felt = feltRules();
    const rules = new THREE.MeshBasicNodeMaterial({ map: this.felt, transparent: true, depthWrite: false });
    const text = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.217).rotateX(-Math.PI / 2), rules);
    text.position.set(TABLE.x, FELT_Y + 0.0002, TABLE.z - TABLE.hz + 0.6);
    this.group.add(text);
    this.materials.push(rules);
    const shoe = new THREE.Mesh(new THREE.BoxGeometry(0.11, 0.09, 0.24), walnut);
    shoe.position.set(SHOE.x, FELT_Y + 0.045, SHOE.z);
    shoe.rotation.y = -0.35;
    const lip = new THREE.Mesh(new THREE.BoxGeometry(0.112, 0.012, 0.03), brass);
    lip.position.set(0, 0.04, 0.12);
    shoe.add(lip);
    this.group.add(shoe);
  }

  /** The hands as the server has them: the dealer's, then each seat's hands (one, or several after a split). New cards are queued for dealing in order. */
  show(dealerCards: readonly number[], seatHands: readonly (readonly (readonly number[])[])[], active?: { seat: number; hand: number }): void {
    const dealt: { card: Card; order: number }[] = [];
    const place = (slot: number, seat: number, hand: number, hands: number, cards: readonly number[]): void => {
      const spots = cardSpots(seat + 1, cards, hand, hands);
      for (let i = 0; i < MAX_CARDS; i++) {
        const c = this.cards[slot * MAX_CARDS + i]!;
        const value = cards[i];
        if (value === undefined) {
          c.value = undefined;
          c.mesh.visible = false;
          continue;
        }
        const spot = slot === 0 ? cardSpots(0, cards)[i]! : spots[i]!;
        const fresh = c.value === undefined || (c.value >= 0 && value !== c.value);
        if (value >= 0 && c.value !== value) setFace(c.mesh.geometry, value);
        c.value = value;
        c.spot = spot;
        if (fresh) {
          // Round the table the way a dealer goes: card by card, each seat then the dealer.
          dealt.push({ card: c, order: i * (SEAT_COUNT + 1) * MAX_HANDS + (slot === 0 ? SEAT_COUNT * MAX_HANDS : slot - 1) });
          c.from.set(SHOE.x, SHOE.y, SHOE.z);
          c.fromYaw = 0;
          c.flight = 0;
          c.flip = Math.PI;
          c.mesh.visible = false;
        }
      }
    };
    place(0, -1, 0, 1, dealerCards);
    seatHands.forEach((hands, seat) => {
      for (let h = 0; h < MAX_HANDS; h++) place(1 + seat * MAX_HANDS + h, seat, h, hands.length, hands[h] ?? []);
    });
    dealt.sort((a, b) => a.order - b.order);
    dealt.forEach((d, k) => (d.card.wait = k * DEAL_GAP));
    this.mark(active, seatHands);
  }

  /** The gold pad under the hand being played, so a split reads at a glance. */
  private mark(active: { seat: number; hand: number } | undefined, seatHands: readonly (readonly (readonly number[])[])[]): void {
    const cards = active ? seatHands[active.seat]?.[active.hand] : undefined;
    if (!active || !cards || cards.length === 0) {
      this.marker.visible = false;
      return;
    }
    const hands = seatHands[active.seat]!.length;
    const spots = cardSpots(active.seat + 1, cards, active.hand, hands);
    const mid = spots[Math.floor((spots.length - 1) / 2)]!;
    const n = cards.length;
    const tight = hands > 1 ? SPLIT.scale : 1;
    this.marker.visible = true;
    this.marker.position.set(spots.reduce((a, p) => a + p.x, 0) / n, FELT_Y + 0.0003, spots.reduce((a, p) => a + p.z, 0) / n);
    this.marker.rotation.set(0, mid.yaw, 0);
    this.marker.scale.set(CARD_W + 0.05 + (n - 1) * CARD_W * CASCADE.right * tight, 1, CARD_H + 0.05 + (n - 1) * CARD_H * CASCADE.up * tight);
  }

  /** Flies, settles and turns the cards. `dt` is seconds. */
  update(dt: number): void {
    for (const c of this.cards) {
      if (c.value === undefined) continue;
      if (c.wait > 0) {
        c.wait -= dt;
        continue;
      }
      const s = c.spot;
      const face = s.down ? Math.PI : 0;
      let x: number, y: number, z: number, yaw: number;
      if (c.flight < 1) {
        c.flight = Math.min(1, c.flight + dt / DEAL_SECONDS);
        const t = smooth(c.flight);
        x = c.from.x + (s.x - c.from.x) * t;
        z = c.from.z + (s.z - c.from.z) * t;
        y = c.from.y + (s.y - c.from.y) * t + Math.sin(Math.PI * c.flight) * 0.06;
        yaw = c.fromYaw + (s.yaw - c.fromYaw) * t;
        // Face-up cards turn over through the second half of the flight.
        c.flip = face + (Math.PI - face) * (1 - smooth(Math.max(0, (c.flight - 0.4) / 0.6)));
        if (c.flight >= 1) c.from.set(s.x, s.y, s.z);
      } else {
        // Landed: ease onto the spot (a hand re-spreads as it grows) and turn over if the face changed side.
        const k = Math.min(1, dt * 10);
        c.from.x += (s.x - c.from.x) * k;
        c.from.y += (s.y - c.from.y) * k;
        c.from.z += (s.z - c.from.z) * k;
        x = c.from.x;
        y = c.from.y;
        z = c.from.z;
        yaw = s.yaw;
        const step = (Math.PI * dt) / FLIP_SECONDS;
        c.flip = c.flip < face ? Math.min(face, c.flip + step) : Math.max(face, c.flip - step);
      }
      c.mesh.visible = true;
      // Lifted while it turns, so it rolls over above the felt instead of through it.
      c.mesh.position.set(x, y + Math.sin(c.flip) * CARD_W * 0.5, z);
      qYaw.setFromAxisAngle(Y, yaw);
      c.mesh.quaternion.copy(qYaw).multiply(qLay).multiply(qFlip.setFromAxisAngle(Y, c.flip));
    }
  }

  /** How many cards are drawn and still on their way, for tests. */
  get stats(): { shown: number; flying: number } {
    let shown = 0;
    let flying = 0;
    for (const c of this.cards) {
      if (c.value === undefined) continue;
      if (c.mesh.visible) shown++;
      if (c.wait > 0 || c.flight < 1) flying++;
    }
    return { shown, flying };
  }

  dispose(): void {
    this.group.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
    for (const m of this.materials) m.dispose();
    this.atlas.dispose();
    this.felt.dispose();
    this.group.removeFromParent();
  }
}
