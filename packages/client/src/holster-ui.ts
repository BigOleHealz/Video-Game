import { ammoBadge, ammoDetail, available, FlickPicker, HOLSTERS, pickedItem, type CardAmmo, type HolsterId, type HolsterItem, type HolsterMode } from './holsters';
import { iconSvg } from './weapon-icons';
import { control } from './input-hints';

/**
 * The holster selector on screen (rules in holsters.ts). Hold Tab: the camera comes in a little, every holster shows as
 * a card with a line to where it's worn on the body, a flick of the mouse toward one picks it (again for the next thing
 * in it), and letting go of Tab draws it. On a phone the weapon chip over the ammo opens it: drag to a weapon and let
 * go, or tap the chip and then tap a weapon. In a seat only the window weapons show, as two cards by the crosshair with
 * no body lines (the body is hidden in the car). Plain DOM in the lobby's look: no draw calls.
 */

const CSS = `
.hs{--hot:#ff7a1a;--ink:#eef1f2;--deep:#0b1013;--panel:rgba(11,16,19,.84);--line:rgba(238,241,242,.16);--calm:#3ddc84;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--disp:'Saira SC','Arial Narrow',system-ui,sans-serif;position:fixed;inset:0;z-index:30;pointer-events:none;opacity:0;transition:opacity .12s ease-out;color:var(--ink);font:13px/1.3 system-ui,sans-serif}
.hs.open{opacity:1}
.hs.touch.open{pointer-events:auto}
.hs-dim{position:absolute;inset:0}
.hs svg.hs-lines{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.hs-card{position:absolute;width:min(300px,24vw);background:var(--panel);border:1px solid var(--line);padding:9px 12px 10px;transform:translateY(-50%)}
.hs-card.on{border:2px solid var(--hot);background:rgba(255,122,26,.14);padding:8px 11px 9px}
.hs-card.gear .hs-name{color:var(--calm)}
.hs-card.gear{width:auto;min-width:min(170px,16vw)}
.hs-card.on .hs-name{color:var(--hot)}
.hs-card.empty{opacity:.45}
.hs-head{display:flex;justify-content:space-between;align-items:baseline;gap:8px}
.hs-name{font:800 19px/1 var(--disp);text-transform:uppercase;letter-spacing:.02em}
.hs-arrow{font:600 12px/1 var(--mono);opacity:.6}
.hs-row{display:flex;gap:7px;margin-top:8px}
.hs-tile{position:relative;flex:1;max-width:66px;height:50px;display:flex;align-items:center;justify-content:center;border:1px solid rgba(238,241,242,.13)}
.hs-tile svg{width:36px;height:36px;display:block}
.hs-tile.on{border-color:var(--hot);background:rgba(255,122,26,.28);color:var(--hot)}
.hs-tile.held::after{content:'';position:absolute;right:3px;top:3px;width:6px;height:6px;background:var(--hot)}
.hs-tile.worn{color:var(--calm)}
.hs-n{position:absolute;right:2px;bottom:2px;padding:1px 2px;background:rgba(8,11,13,.72);font:10px/1 var(--mono)}
.hs-n.out{color:#ff8a7a;opacity:1}
.hs.touch .hs-n{font-size:8px}
.hs-none{margin-top:8px;font:600 11px/50px var(--mono);letter-spacing:.14em;opacity:.7}
.hs-what{margin-top:7px;font:11px/1.2 var(--mono);opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.hs-hint{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 96px);transform:translateX(-50%);font:12px/1.5 var(--mono);color:rgba(238,241,242,.85);white-space:nowrap;background:rgba(11,16,19,.6);padding:4px 10px}
.hs-hint b{display:inline-block;padding:1px 6px;margin:0 3px;border:1px solid rgba(238,241,242,.5);font-weight:600}
.hs-seat{position:absolute;left:50%;top:22%;transform:translateX(-50%);font:600 11px/1 var(--mono);letter-spacing:.2em;text-transform:uppercase;background:var(--hot);color:var(--deep);padding:6px 10px;display:none}
.hs.compact .hs-seat{display:block}
.hs-chip{position:fixed;z-index:11;left:44%;bottom:calc(env(safe-area-inset-bottom) + 64px);transform:translateX(-50%);height:38px;padding:0 12px 0 8px;display:none;align-items:center;gap:6px;background:rgba(11,16,19,.72);border:1px solid rgba(238,241,242,.35);border-top:2px solid #ff7a1a;color:#eef1f2;font:600 10px/1 ui-monospace,Menlo,monospace;letter-spacing:.14em;touch-action:none;user-select:none;-webkit-user-select:none}
.hs-chip svg{width:26px;height:26px}
@media (pointer:coarse){.hs-chip{height:30px;padding:0 9px 0 6px;font-size:9px;bottom:calc(env(safe-area-inset-bottom) + 50px)}.hs-chip svg{width:20px;height:20px}}
.hs-chip.shown{display:flex}
.hs.touch .hs-card{width:min(178px,21vw);padding:5px 7px 6px}
.hs.touch .hs-card.on{padding:4px 6px 5px}
.hs.touch .hs-name{font-size:12px}
.hs.touch .hs-arrow{display:none}
.hs.touch .hs-row{gap:4px;margin-top:4px}
.hs.touch .hs-tile{height:31px;pointer-events:auto}
.hs.touch .hs-tile svg{width:24px;height:24px}
.hs.touch .hs-none{line-height:34px;margin-top:4px;font-size:9px}
.hs.touch .hs-what{font-size:9px;margin-top:4px}
.hs.touch .hs-hint{font-size:10px;bottom:calc(env(safe-area-inset-bottom) + 108px)}
`;

/** Where each card sits: a column either side of the body and the pack above it (fractions of the screen). */
const PLACE: Record<HolsterId, { side: 'l' | 'r' | 'c'; top: number }> = {
  back: { side: 'l', top: 0.27 },
  chest: { side: 'l', top: 0.52 },
  wrist: { side: 'l', top: 0.77 },
  shoulder: { side: 'r', top: 0.27 },
  hip: { side: 'r', top: 0.52 },
  hands: { side: 'r', top: 0.77 },
  pack: { side: 'c', top: 0.15 },
};
/** In a seat: the two window holsters either side of the crosshair. */
const SEAT_PLACE: Partial<Record<HolsterId, { left: number; top: number }>> = { chest: { left: 0.2, top: 0.5 }, hip: { left: 0.8, top: 0.5 } };

export interface HolsterFrame {
  mode: HolsterMode;
  owned: number;
  inHand: number;
  hasJetpack: boolean;
  jetpackOn: boolean;
  /** Each weapon's rounds, by weapon index, where known (holes until the server has sent them). */
  ammo: readonly (CardAmmo | undefined)[];
  /** Where each holster is worn on our body (screen px), when the body is in view. */
  anchors: Partial<Record<HolsterId, { x: number; y: number }>> | null;
}

export interface HolsterActions {
  equip(weapon: number): void;
  toggleJetpack(): void;
}

interface Card {
  root: HTMLElement;
  name: HTMLElement;
  row: HTMLElement;
  what: HTMLElement;
  key: string;
  items: HolsterItem[];
}

export class HolsterUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly dim = document.createElement('div');
  private readonly lines = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  private readonly hint = document.createElement('div');
  private readonly chip = document.createElement('div');
  private readonly cards = new Map<HolsterId, Card>();
  private readonly picker = new FlickPicker();
  private isOpen = false;
  private k = 0;
  private last: HolsterFrame | null = null;
  private chipKey = '';
  /** A phone's open: the finger that opened it (dragging), or -1 once it's let go (tapping). */
  private finger: number | null = null;
  /** A tile under the finger while dragging. */
  private hover: { holster: HolsterId; item: HolsterItem } | null = null;

  constructor(
    private readonly actions: HolsterActions,
    private readonly touch: boolean,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = `hs${touch ? ' touch' : ''}`;
    this.dim.className = 'hs-dim';
    this.lines.setAttribute('class', 'hs-lines');
    this.hint.className = 'hs-hint';
    this.hint.innerHTML = touch ? 'Drag to a weapon and let go · or tap one' : `Flick toward a holster · flick again for the next · let go of <b>${control('weapon', false)}</b> to draw`;
    const seat = document.createElement('div');
    seat.className = 'hs-seat';
    seat.textContent = 'In a seat: window weapons only';
    this.root.append(this.dim, this.lines, seat, this.hint);
    for (const h of HOLSTERS) {
      const root = document.createElement('div');
      root.className = `hs-card${h.id === 'pack' ? ' gear' : ''}`;
      root.dataset.holster = h.id;
      root.innerHTML = `<div class="hs-head"><span class="hs-name"></span><span class="hs-arrow">${h.arrow}</span></div><div class="hs-row"></div><div class="hs-what"></div>`;
      const name = root.querySelector<HTMLElement>('.hs-name')!;
      name.textContent = h.name;
      this.root.appendChild(root);
      this.cards.set(h.id, { root, name, row: root.querySelector('.hs-row')!, what: root.querySelector('.hs-what')!, key: '', items: [] });
    }
    this.chip.className = 'hs-chip';
    document.body.append(this.root, this.chip);
    if (touch) {
      this.chip.addEventListener('pointerdown', this.onChipDown);
      this.chip.addEventListener('pointermove', this.onChipMove);
      this.chip.addEventListener('pointerup', this.onChipUp);
      this.chip.addEventListener('pointercancel', this.onChipCancel);
      this.root.addEventListener('pointerdown', this.onRootDown);
    }
  }

  get open(): boolean {
    return this.isOpen;
  }

  /** 0 closed .. 1 open, eased: the camera comes in by it. */
  get blend(): number {
    return this.k;
  }

  /** For tests: the picked holster and item. */
  get picked(): { holster: HolsterId | null; item: string | null } {
    const sel = this.selection();
    return { holster: this.picker.holster, item: sel?.item.name ?? null };
  }

  /** Tab went down or up. Letting go draws what's picked. */
  key(down: boolean): void {
    if (down) {
      if (!this.isOpen && this.last && this.last.mode !== 'off') this.show();
    } else if (this.isOpen && this.finger === null) this.commit();
  }

  /** Mouse movement while open: it flicks instead of turning the view. */
  look(dx: number, dy: number): void {
    if (this.isOpen) this.picker.move(dx, dy);
  }

  /** For tests: pick a holster as a flick would. */
  flick(id: HolsterId): void {
    if (this.isOpen) this.picker.pick(id);
  }

  /** Closes without drawing anything (Esc, death, getting into an aircraft). */
  cancel(): void {
    this.hide();
  }

  frame(f: HolsterFrame, dt: number): void {
    this.last = f;
    if (this.isOpen && f.mode === 'off') this.hide();
    this.k = this.isOpen ? Math.min(1, this.k + dt * 8) : Math.max(0, this.k - dt * 8);
    this.picker.relax(dt);
    // The phone's chip: the weapon in hand, where the ammo reads.
    if (this.touch) {
      const shown = f.mode !== 'off';
      const icon = HOLSTERS.flatMap((h) => h.items).find((i) => i.kind === 'weapon' && i.weapon === f.inHand)?.icon;
      const chipKey = `${shown}:${icon ?? ''}`;
      if (chipKey !== this.chipKey) {
        this.chipKey = chipKey;
        this.chip.classList.toggle('shown', shown);
        this.chip.innerHTML = `${icon ? iconSvg(icon) : ''}<span>WEAPONS</span>`;
      }
    }
    if (!this.isOpen) return;
    this.root.classList.toggle('compact', f.mode === 'compact');
    const sel = this.selection();
    const W = innerWidth;
    const H = innerHeight;
    const shown: HolsterId[] = [];
    for (const h of HOLSTERS) {
      const card = this.cards.get(h.id)!;
      const items = available(h, f.owned, f.mode, f.hasJetpack);
      const visible = f.mode === 'body' || (f.mode === 'compact' && SEAT_PLACE[h.id] !== undefined);
      card.root.style.display = visible ? '' : 'none';
      if (!visible) continue;
      shown.push(h.id);
      // Place it.
      if (f.mode === 'compact') {
        const p = SEAT_PLACE[h.id]!;
        card.root.style.left = `${p.left * W}px`;
        card.root.style.top = `${p.top * H}px`;
        card.root.style.right = '';
        card.root.style.transform = 'translate(-50%,-50%)';
      } else {
        const p = PLACE[h.id];
        const edge = this.touch ? 'calc(env(safe-area-inset-left) + 52px)' : '3vw';
        const redge = this.touch ? 'calc(env(safe-area-inset-right) + 20px)' : '3vw';
        card.root.style.left = p.side === 'l' ? edge : p.side === 'c' ? '50%' : '';
        card.root.style.right = p.side === 'r' ? redge : '';
        card.root.style.top = `${p.top * H}px`;
        card.root.style.transform = p.side === 'c' ? 'translate(-50%,-50%)' : 'translateY(-50%)';
      }
      // Fill it when what's in it changes.
      const isSel = this.picker.holster === h.id;
      const pickedHere = isSel && sel ? sel.item : null;
      const hover = this.hover?.holster === h.id ? this.hover.item : null;
      const lit = hover ?? pickedHere;
      const counts = items.map((i) => (i.kind === 'weapon' ? ammoBadge(i.weapon, f.ammo[i.weapon]) ?? '' : '')).join(',');
      const key = `${items.map((i) => i.name).join(',')}|${lit?.name ?? ''}|${f.inHand}|${f.jetpackOn}|${counts}`;
      if (key !== card.key) {
        card.key = key;
        card.items = items;
        card.row.replaceChildren();
        if (items.length === 0) {
          card.row.innerHTML = '<div class="hs-none">EMPTY</div>';
        }
        for (const it of items) {
          const t = document.createElement('div');
          const held = it.kind === 'weapon' && it.weapon === f.inHand;
          t.className = `hs-tile${it === lit ? ' on' : ''}${held ? ' held' : ''}${it.kind === 'jetpack' && f.jetpackOn ? ' worn' : ''}`;
          t.innerHTML = iconSvg(it.icon);
          const badge = it.kind === 'weapon' ? ammoBadge(it.weapon, f.ammo[it.weapon]) : null;
          if (badge !== null) {
            const n = document.createElement('span');
            const a = it.kind === 'weapon' ? f.ammo[it.weapon] : undefined;
            n.className = `hs-n${a && a.rounds + (a.reserve ?? 1) === 0 ? ' out' : ''}`;
            n.textContent = badge;
            t.appendChild(n);
          }
          t.dataset.holster = h.id;
          t.dataset.item = String(items.indexOf(it));
          card.row.appendChild(t);
        }
        card.what.textContent = lit ? describe(lit, f) : items.length ? items.map((i) => i.name).join(' · ') : 'Nothing worn here';
      }
      card.root.classList.toggle('on', isSel || !!hover);
      card.root.classList.toggle('empty', items.length === 0);
    }
    this.drawLines(f, shown);
  }

  dispose(): void {
    this.chip.removeEventListener('pointerdown', this.onChipDown);
    this.chip.removeEventListener('pointermove', this.onChipMove);
    this.chip.removeEventListener('pointerup', this.onChipUp);
    this.chip.removeEventListener('pointercancel', this.onChipCancel);
    this.root.removeEventListener('pointerdown', this.onRootDown);
    this.root.remove();
    this.chip.remove();
    this.style.remove();
  }

  private selection(): { holster: HolsterId; item: HolsterItem } | null {
    const f = this.last;
    const id = this.picker.holster;
    if (!f || !id) return null;
    const h = HOLSTERS.find((x) => x.id === id)!;
    const item = pickedItem(available(h, f.owned, f.mode, f.hasJetpack), this.picker.step, f.inHand);
    return item ? { holster: id, item } : null;
  }

  private show(): void {
    this.isOpen = true;
    this.picker.reset();
    this.hover = null;
    for (const c of this.cards.values()) c.key = '';
    this.root.classList.add('open');
  }

  private hide(): void {
    this.isOpen = false;
    this.finger = null;
    this.hover = null;
    this.root.classList.remove('open');
  }

  private commit(): void {
    const sel = this.selection();
    this.hide();
    if (sel) this.use(sel.item);
  }

  private use(item: HolsterItem): void {
    if (item.kind === 'jetpack') this.actions.toggleJetpack();
    else if (item.weapon !== this.last?.inHand) this.actions.equip(item.weapon);
  }

  /** The callout lines: from each card's inner edge, along and down, to where that holster is worn. */
  private drawLines(f: HolsterFrame, shown: HolsterId[]): void {
    const W = innerWidth;
    const H = innerHeight;
    const a = f.mode === 'body' ? f.anchors : null;
    let svg = '';
    let cx = W / 2;
    let cy = H * 0.55;
    if (a) {
      const pts = Object.values(a);
      if (pts.length) {
        cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
        cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      }
      for (const id of shown) {
        const p = a[id];
        if (!p) continue;
        const r = this.cards.get(id)!.root.getBoundingClientRect();
        const on = this.picker.holster === id || this.hover?.holster === id;
        const col = on ? '#ff7a1a' : id === 'pack' ? 'rgba(61,220,132,.8)' : 'rgba(238,241,242,.62)';
        const side = PLACE[id].side;
        const sx = side === 'l' ? r.right : side === 'r' ? r.left : r.left + r.width / 2;
        const sy = side === 'c' ? r.bottom : r.top + r.height / 2;
        const path = side === 'c' ? `M ${sx} ${sy} L ${p.x} ${p.y}` : `M ${sx} ${sy} L ${(sx + p.x) / 2} ${sy} L ${p.x} ${p.y}`;
        const dot = this.touch ? 3 : 5;
        svg += `<path d="${path}" fill="none" stroke="${col}" stroke-width="${on ? 2 : 1.2}"/><circle cx="${p.x}" cy="${p.y}" r="${dot}" fill="${col}"/><circle cx="${p.x}" cy="${p.y}" r="${dot * 2.4}" fill="none" stroke="${col}" stroke-width="1.2"/>`;
      }
    }
    this.lines.innerHTML = svg;
    this.dim.style.background =
      f.mode === 'compact'
        ? 'rgba(11,16,19,.5)'
        : `radial-gradient(ellipse at ${cx}px ${cy}px, rgba(11,16,19,0) 0, rgba(11,16,19,.42) ${this.touch ? 18 : 16}%, rgba(11,16,19,.8) 62%)`;
  }

  // A phone: the chip opens it. A drag that ends on a weapon draws it; a tap leaves it open for a tap on one.
  private onChipDown = (e: PointerEvent): void => {
    e.preventDefault();
    e.stopPropagation();
    if (this.isOpen) {
      this.hide();
      return;
    }
    if (!this.last || this.last.mode === 'off') return;
    this.show();
    this.finger = e.pointerId;
    this.chip.setPointerCapture(e.pointerId);
  };
  private onChipMove = (e: PointerEvent): void => {
    if (this.finger !== e.pointerId) return;
    this.hover = this.tileAt(e.clientX, e.clientY);
  };
  private onChipUp = (e: PointerEvent): void => {
    if (this.finger !== e.pointerId) return;
    const hit = this.tileAt(e.clientX, e.clientY);
    this.finger = -1;
    this.hover = null;
    // Let go on a weapon: drawn. Anywhere else (a tap, or a drag that missed): it stays open for a tap.
    if (hit) {
      this.hide();
      this.use(hit.item);
    }
  };
  private onChipCancel = (): void => {
    this.hide();
  };
  /** Open for tapping: a tap on a weapon draws it, anywhere else closes. */
  private onRootDown = (e: PointerEvent): void => {
    if (!this.isOpen || this.finger !== -1) return;
    e.preventDefault();
    const hit = this.tileAt(e.clientX, e.clientY);
    this.hide();
    if (hit) this.use(hit.item);
  };

  private tileAt(x: number, y: number): { holster: HolsterId; item: HolsterItem } | null {
    for (const [id, card] of this.cards) {
      if (card.root.style.display === 'none') continue;
      for (const t of card.row.children) {
        const r = t.getBoundingClientRect();
        // A little slack round each tile, for a thumb.
        if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 8 && y <= r.bottom + 8) {
          const it = card.items[Number((t as HTMLElement).dataset.item)];
          if (it) return { holster: id, item: it };
        }
      }
    }
    return null;
  }
}

function describe(it: HolsterItem, f: HolsterFrame): string {
  if (it.kind === 'jetpack') return `JETPACK · ${f.jetpackOn ? 'ON · pick to take it off' : 'OFF · pick to put it on'}`;
  const rounds = ammoDetail(it.weapon, f.ammo[it.weapon]);
  return `${it.name.toUpperCase()}${it.weapon === f.inHand ? ' · IN HAND' : ''}${rounds ? ` · ${rounds}` : ''}`;
}
