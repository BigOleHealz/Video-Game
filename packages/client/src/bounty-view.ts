import * as THREE from 'three/webgpu';
import { BOUNTY_CELL, BountyKind, type BountyStateMessage } from '@game/shared';
import { ALERT_RADIUS, alertAt, alertVisible } from './alerts';

const CSS = `
.bounty-mark{position:absolute;left:0;top:0;pointer-events:none;display:none;transform:translate(-50%,-100%);text-align:center;font:700 12px system-ui,sans-serif;letter-spacing:.08em;color:#ffd24a;text-shadow:0 1px 3px #000,0 0 6px #000a;white-space:nowrap}
.bounty-mark b{display:block;margin:0 auto 2px;width:26px;height:26px;line-height:24px;border-radius:50%;background:#2a1a00cc;border:2px solid #ffd24a;font-size:15px;box-shadow:0 0 10px #ffb000aa}
.bounty-mark i{display:block;margin:2px auto 0;width:0;height:0;border-left:7px solid transparent;border-right:7px solid transparent;border-top:9px solid #ffd24a;filter:drop-shadow(0 1px 2px #000)}
.bounty-mark.edge i{display:none}
.bounty-chip{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 64px);transform:translateX(-50%);pointer-events:none;display:none;padding:4px 12px;border-radius:14px;background:#1a1000b8;border:1px solid #ffd24a;font:700 12px system-ui,sans-serif;letter-spacing:.12em;color:#ffd24a;white-space:nowrap;text-shadow:0 1px 2px #000}
.bounty-chip.me{background:#3a0000cc;border-color:#ff4a3a;color:#ff7a6a;animation:bounty-pulse 1.2s ease-in-out infinite}
.bounty-banner{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 30%);transform:translateX(-50%);pointer-events:none;opacity:0;transition:opacity .5s;text-align:center;font:800 17px system-ui,sans-serif;letter-spacing:.14em;color:#ffd24a;text-shadow:0 2px 4px #000,0 0 12px #000a;max-width:90vw;text-wrap:balance}
.bounty-banner.on{opacity:1;transition:none}
.bounty-banner.me{color:#ff7a6a}
@keyframes bounty-pulse{50%{opacity:.65}}
`;

/** How long a banner stays up (ms). */
const BANNER_MS = 4200;

export const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

/** What to call a player in a banner: "YOU" for ourselves, their name, else a number. Upper case, for the HUD. */
export function who(id: number, name: string, me: number): string {
  if (id === me) return 'YOU';
  return (name || `PLAYER ${id}`).toUpperCase();
}

/** The announcement for a message, or null when it needs none (a refresh of a bounty we already know). `previous` is the target before it. */
export function bountyBanner(m: Pick<BountyStateMessage, 'kind' | 'target' | 'killer' | 'amount' | 'targetName' | 'killerName'>, previous: number, me: number): { text: string; mine: boolean } | null {
  if (m.kind === BountyKind.State) {
    if (!m.target || m.target === previous) return null;
    if (m.target === me) return { text: `YOU HAVE A ${money(m.amount)} BOUNTY`, mine: true };
    return { text: `BOUNTY: ${who(m.target, m.targetName, me)} · ${money(m.amount)}`, mine: false };
  }
  if (m.kind === BountyKind.Claimed) {
    if (m.target === me) return { text: `${who(m.killer, m.killerName, me)} CLAIMED YOUR ${money(m.amount)} BOUNTY`, mine: true };
    if (m.killer === me) return { text: `YOU CLAIMED ${who(m.target, m.targetName, me)}'S ${money(m.amount)} BOUNTY`, mine: false };
    return { text: `${who(m.killer, m.killerName, me)} CLAIMED ${who(m.target, m.targetName, me)}'S ${money(m.amount)} BOUNTY`, mine: false };
  }
  return null;
}

/** Where the target is: a live position (their body is in view) or the server's coarse cell. */
export type BountyAt = { x: number; y: number; z: number } | null;

/**
 * The player bounty on screen (docs/PLAN.md "Player bounties"): a gold marker over the target (an arrow at the screen
 * edge when they're out of view), a chip with the amount, and banners. DOM only, so it costs no draw calls and can't
 * touch the light pool. Everything is removed by dispose() with the world session.
 */
export class BountyView {
  private readonly style = document.createElement('style');
  private readonly mark = document.createElement('div');
  private readonly markText = document.createElement('span');
  private readonly chip = document.createElement('div');
  private readonly banner = document.createElement('div');
  private timer = 0;
  private v = new THREE.Vector3();
  /** The public target (0 none), its amount, name and the server's last cell for it. */
  target = 0;
  amount = 0;
  name = '';
  private cell = { x: 0, z: 0 };

  /** `selfId` reads our player id when needed (the view is built before the id is known). */
  constructor(private readonly selfId: () => number, private readonly selfAt: () => { x: number; z: number } | null = () => null) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.mark.className = 'bounty-mark';
    const glyph = document.createElement('b');
    glyph.textContent = '$';
    this.mark.append(glyph, this.markText, document.createElement('i'));
    this.chip.className = 'bounty-chip';
    this.banner.className = 'bounty-banner';
    document.body.append(this.mark, this.chip, this.banner);
  }

  apply(m: BountyStateMessage): void {
    let note = bountyBanner(m, this.target, this.selfId());
    // Our own bounty and our own claim are ours (personal). Someone else's pop up only near the target's last known
    // area (#787); the chip and the map pin stay map-wide so a hunter can still choose to go.
    if (note && !note.mine && m.killer !== this.selfId()) {
      const area = m.kind === BountyKind.State ? { x: m.cx * BOUNTY_CELL, z: m.cz * BOUNTY_CELL } : this.cell;
      if (!alertVisible(alertAt(area.x, area.z, ALERT_RADIUS.bounty), this.selfAt())) note = null;
    }
    if (m.kind === BountyKind.State) {
      this.target = m.target;
      this.amount = m.amount;
      this.name = m.targetName;
      this.cell = { x: m.cx * BOUNTY_CELL, z: m.cz * BOUNTY_CELL };
    } else if (m.kind === BountyKind.Claimed || m.kind === BountyKind.Cleared) {
      if (m.target === this.target) this.target = 0;
    }
    if (note) this.announce(note.text, note.mine);
    this.paintChip();
  }

  /** Where to pin the target on the maps: null when there is none, or it is us (we know where we are). */
  pin(live: BountyAt): { x: number; z: number } | null {
    if (!this.target || this.target === this.selfId()) return null;
    return live ? { x: live.x, z: live.z } : { ...this.cell };
  }

  /** Once a frame: places the marker. `live` is the target's body if it is in view. */
  update(camera: THREE.Camera, live: BountyAt, self: { x: number; z: number } | null): void {
    if (!this.target || this.target === this.selfId()) {
      this.mark.style.display = 'none';
      return;
    }
    const at = live ?? { x: this.cell.x, y: 2, z: this.cell.z };
    this.v.set(at.x, at.y + 2.6, at.z).project(camera);
    const w = window.innerWidth;
    const h = window.innerHeight;
    let sx = ((this.v.x + 1) / 2) * w;
    let sy = ((1 - this.v.y) / 2) * h;
    const behind = this.v.z > 1;
    if (behind) {
      sx = w - sx;
      sy = h - sy;
    }
    // Off screen (or behind us): pinned to the edge, clear of the notch and the thumbs.
    const mx = 72;
    const top = 150;
    const bottom = 150;
    const out = behind || sx < mx || sx > w - mx || sy < top || sy > h - bottom;
    sx = Math.min(w - mx, Math.max(mx, sx));
    sy = Math.min(h - bottom, Math.max(top, sy));
    const dist = self ? Math.round(Math.hypot(at.x - self.x, at.z - self.z)) : 0;
    const text = `${money(this.amount)} · ${dist} m`;
    if (this.markText.textContent !== text) this.markText.textContent = text;
    this.mark.style.display = 'block';
    this.mark.classList.toggle('edge', out);
    this.mark.style.left = `${Math.round(sx)}px`;
    this.mark.style.top = `${Math.round(sy)}px`;
  }

  private paintChip(): void {
    if (!this.target) {
      this.chip.style.display = 'none';
      return;
    }
    const mine = this.target === this.selfId();
    this.chip.style.display = 'block';
    this.chip.classList.toggle('me', mine);
    this.chip.textContent = mine ? `BOUNTY ON YOU · ${money(this.amount)}` : `TARGET ${who(this.target, this.name, this.selfId())} · ${money(this.amount)}`;
  }

  private announce(text: string, mine: boolean): void {
    this.banner.textContent = text;
    this.banner.classList.toggle('me', mine);
    this.banner.classList.add('on');
    window.clearTimeout(this.timer);
    this.timer = window.setTimeout(() => this.banner.classList.remove('on'), BANNER_MS);
  }

  dispose(): void {
    window.clearTimeout(this.timer);
    this.mark.remove();
    this.chip.remove();
    this.banner.remove();
    this.style.remove();
  }
}
