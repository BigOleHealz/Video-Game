import { ammoBadge, ammoDetail, CATEGORIES, FlickStick, itemOf, shownCategories, startCell, stepCell, usable, type CardAmmo, type Cell, type SelectItem, type SelectMode } from './weapon-select';
import { iconSvg } from './weapon-icons';
import { control } from './input-hints';

/**
 * The weapon selector on screen (rules in weapon-select.ts): a buy-menu grid that only selects. Hold Tab: numbered
 * columns by weapon type, numbered weapons in each, what you don't carry dimmed. A number picks a column and the next a
 * weapon, or mouse flicks step the highlight; letting go of Tab draws it. On a phone the weapon chip over the ammo opens
 * it: tap a weapon (or a column's heading to look at it), or drag from the chip to a weapon and let go. In a seat only
 * the window weapons' columns show. Plain DOM in the lobby's look: no draw calls.
 */

const CSS = `
.ws{--hot:#ff7a1a;--ink:#eef1f2;--deep:#0b1013;--panel:rgba(11,16,19,.9);--line:rgba(238,241,242,.16);--calm:#3ddc84;--mono:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;--disp:'Saira SC','Arial Narrow',system-ui,sans-serif;position:fixed;inset:0;z-index:30;pointer-events:none;opacity:0;transition:opacity .12s ease-out;color:var(--ink);font:13px/1.3 system-ui,sans-serif;display:flex;align-items:center;justify-content:center;background:radial-gradient(ellipse at 50% 50%,rgba(11,16,19,.35) 0,rgba(11,16,19,.72) 70%)}
.ws *{box-sizing:border-box}
.ws.open{opacity:1}
.ws.touch.open{pointer-events:auto}
.ws-panel{width:min(1040px,94vw);background:var(--panel);border:1px solid var(--line);border-top:3px solid var(--hot);padding:12px 14px 12px}
.ws-top{display:flex;justify-content:space-between;align-items:center;gap:12px;margin-bottom:10px}
.ws-title{font:800 22px/1 var(--disp);letter-spacing:.06em;text-transform:uppercase}
.ws-x{margin-left:auto;width:44px;height:30px;display:flex;align-items:center;justify-content:center;border:1px solid var(--line);font:600 16px/1 system-ui,sans-serif}
.ws-seat{font:600 11px/1 var(--mono);letter-spacing:.16em;text-transform:uppercase;background:var(--hot);color:var(--deep);padding:5px 8px;display:none}
.ws.compact .ws-seat{display:inline-block}
.ws-grid{display:flex;gap:8px;align-items:flex-start}
.ws-col{flex:1;min-width:0;display:flex;flex-direction:column;gap:6px}
.ws.compact .ws-col{flex:0 0 180px}
.ws.compact .ws-grid{justify-content:center}
.ws-head{display:flex;align-items:center;gap:7px;height:30px;padding:0 6px;border-bottom:2px solid var(--line);font:800 14px/1 var(--disp);text-transform:uppercase;letter-spacing:.03em;white-space:nowrap;overflow:hidden}
.ws-head .ws-k{font:700 12px/1 var(--mono);color:var(--deep);background:var(--ink);padding:3px 5px}
.ws-col.on .ws-head{border-color:var(--hot);color:var(--hot)}
.ws-col.on .ws-head .ws-k{background:var(--hot)}
.ws-tile{position:relative;height:64px;display:flex;align-items:center;justify-content:center;border:1px solid rgba(238,241,242,.14);background:rgba(238,241,242,.04)}
.ws-tile svg{width:44px;height:44px;display:block}
.ws-tile .ws-k{position:absolute;left:4px;top:3px;font:600 10px/1 var(--mono);opacity:.75}
.ws-tile .ws-nm{position:absolute;left:4px;right:4px;bottom:3px;font:600 9px/1 var(--mono);letter-spacing:.06em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;opacity:.8}
.ws-tile.dim{opacity:.28}
.ws-tile.dim svg{filter:grayscale(1)}
.ws-tile.on{border:2px solid var(--hot);background:rgba(255,122,26,.22);color:var(--hot)}
.ws-tile.on.dim{opacity:.55}
.ws-tile.held::after{content:'';position:absolute;right:4px;top:4px;width:7px;height:7px;background:var(--hot)}
.ws-tile.worn{color:var(--calm)}
.ws-n{position:absolute;right:3px;top:3px;padding:1px 3px;background:rgba(8,11,13,.72);font:10px/1 var(--mono)}
.ws-tile.held .ws-n{right:14px}
.ws-n.out{color:#ff8a7a}
.ws-what{margin-top:10px;height:16px;font:12px/16px var(--mono);letter-spacing:.04em;opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ws-hint{margin-top:6px;font:11px/1.4 var(--mono);color:rgba(238,241,242,.7);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ws-hint b{display:inline-block;padding:0 5px;margin:0 2px;border:1px solid rgba(238,241,242,.5);font-weight:600}
.ws-chip{position:fixed;z-index:11;left:44%;bottom:calc(env(safe-area-inset-bottom) + 64px);transform:translateX(-50%);height:38px;padding:0 12px 0 8px;display:none;align-items:center;gap:6px;background:rgba(11,16,19,.72);border:1px solid rgba(238,241,242,.35);border-top:2px solid #ff7a1a;color:#eef1f2;font:600 10px/1 ui-monospace,Menlo,monospace;letter-spacing:.14em;touch-action:none;user-select:none;-webkit-user-select:none}
.ws-chip svg{width:26px;height:26px}
@media (pointer:coarse){.ws-chip{height:30px;padding:0 9px 0 6px;font-size:9px;bottom:calc(env(safe-area-inset-bottom) + 50px)}.ws-chip svg{width:20px;height:20px}}
.ws-chip.shown{display:flex}
.ws.touch{align-items:flex-start}
.ws.touch .ws-panel{width:auto;max-width:none;margin:calc(env(safe-area-inset-top) + 6px) calc(env(safe-area-inset-right) + 10px) 0 calc(env(safe-area-inset-left) + 10px);flex:1;padding:6px 8px 6px}
.ws.touch .ws-top{position:absolute;top:calc(env(safe-area-inset-top) + 2px);right:calc(env(safe-area-inset-right) + 6px);margin:0;gap:6px}
.ws.touch .ws-title{display:none}
.ws.touch .ws-seat{font-size:9px;padding:4px 6px}
.ws.touch .ws-x{width:44px;height:44px;background:var(--panel)}
.ws.touch .ws-panel{margin-right:calc(env(safe-area-inset-right) + 58px)}
.ws.touch .ws-grid{gap:5px}
.ws.touch .ws-col{gap:3px}
.ws.touch.compact .ws-col{flex:0 0 150px}
.ws.touch .ws-head{height:26px;font-size:11px;padding:0 4px;gap:4px}
.ws.touch .ws-head .ws-k{font-size:10px;padding:2px 4px}
.ws.touch .ws-tile{height:42px}
@media (max-height:335px){.ws.touch .ws-tile{height:34px}.ws.touch .ws-tile svg{width:22px;height:22px}.ws.touch .ws-head{height:22px;font-size:10px;letter-spacing:0;padding:0 3px;gap:3px}.ws.touch .ws-head .ws-k{font-size:9px;padding:2px 3px}.ws.touch .ws-grid{gap:4px}}
.ws.touch .ws-tile svg{width:28px;height:28px}
.ws.touch .ws-tile .ws-k{display:none}
.ws.touch .ws-tile .ws-nm{font-size:7px;bottom:2px}
.ws.touch .ws-n{font-size:8px}
.ws.touch .ws-what{margin-top:4px;font-size:10px;height:13px;line-height:13px}
.ws.touch .ws-hint{display:none}
`;

export interface SelectFrame {
  mode: SelectMode;
  owned: number;
  inHand: number;
  hasJetpack: boolean;
  jetpackOn: boolean;
  /** Each weapon's rounds, by weapon index, where known (holes until the server has sent them). */
  ammo: readonly (CardAmmo | undefined)[];
}

export interface SelectActions {
  equip(weapon: number): void;
  toggleJetpack(): void;
}

interface Column {
  index: number;
  items: SelectItem[];
}

export class WeaponSelectUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly panel = document.createElement('div');
  private readonly grid = document.createElement('div');
  private readonly what = document.createElement('div');
  private readonly chip = document.createElement('div');
  private readonly stick = new FlickStick();
  private isOpen = false;
  private k = 0;
  private last: SelectFrame | null = null;
  private cols: Column[] = [];
  private cell: Cell = { col: 0, row: 0 };
  /** A number picked a column and the next number picks a weapon in it. */
  private rowNext = false;
  private gridKey = '';
  private chipKey = '';
  /** A phone's open: the finger that opened it (dragging), or -1 once it's let go (tapping). */
  private finger: number | null = null;
  /** Where that finger went down: a drag counts once it has moved off the chip, so a tap never draws what's under it. */
  private fingerFrom = { x: 0, y: 0 };
  private dragged = false;

  constructor(
    private readonly actions: SelectActions,
    private readonly touch: boolean,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = `ws${touch ? ' touch' : ''}`;
    this.panel.className = 'ws-panel';
    const top = document.createElement('div');
    top.className = 'ws-top';
    top.innerHTML = `<span class="ws-title">Weapons</span><span class="ws-seat">In a seat: window weapons only</span>${touch ? '<span class="ws-x" role="button" aria-label="Close">✕</span>' : ''}`;
    this.grid.className = 'ws-grid';
    this.what.className = 'ws-what';
    const hint = document.createElement('div');
    hint.className = 'ws-hint';
    hint.innerHTML = touch
      ? 'Tap a weapon to draw it · or drag from the chip and let go · tap outside to close'
      : `<b>1</b>–<b>${CATEGORIES.length}</b> a column, then a number for the weapon · or flick the mouse · let go of <b>${control('weapon', false)}</b> to draw`;
    this.panel.append(top, this.grid, this.what, hint);
    this.root.appendChild(this.panel);
    this.chip.className = 'ws-chip';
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

  /** For tests: the highlighted column and item. */
  get picked(): { category: string | null; item: string | null } {
    const c = this.cols[this.cell.col];
    return { category: c ? CATEGORIES[c.index]!.id : null, item: c?.items[this.cell.row]?.name ?? null };
  }

  /** Tab went down or up. Letting go draws what's highlighted. */
  key(down: boolean): void {
    if (down) {
      if (!this.isOpen && this.last && this.last.mode !== 'off') this.show();
    } else if (this.isOpen && this.finger === null) this.commit();
  }

  /**
   * A number key (1 to 9, 0 as 10). Open: the first picks a column, the next a weapon in it. Closed: handled by the
   * caller (weapon-select.ts cycleIn). Returns whether the menu took it.
   */
  number(n: number): boolean {
    if (!this.isOpen) return false;
    if (!this.rowNext) {
      const col = this.cols.findIndex((c) => c.index === n - 1);
      if (col < 0) return true;
      const items = this.cols[col]!.items;
      const f = this.last!;
      const held = items.findIndex((i) => i.kind === 'weapon' && i.weapon === f.inHand);
      const first = items.findIndex((i) => usable(i, f.owned, f.mode, f.hasJetpack));
      this.cell = { col, row: held >= 0 ? held : Math.max(0, first) };
      this.rowNext = true;
    } else {
      const items = this.cols[this.cell.col]!.items;
      if (n - 1 < items.length) this.cell = { col: this.cell.col, row: n - 1 };
      this.rowNext = false;
    }
    return true;
  }

  /** Mouse movement while open: it flicks the highlight instead of turning the view. */
  look(dx: number, dy: number): void {
    if (!this.isOpen) return;
    const step = this.stick.move(dx, dy);
    if (step) this.move(step.dx, step.dy);
  }

  /** For tests (headless has no pointer lock): a flick one cell that way. */
  move(dx: number, dy: number): void {
    if (!this.isOpen) return;
    this.cell = stepCell(this.cols, this.cell, dx, dy);
    this.rowNext = false;
  }

  /** Closes without drawing anything (Esc, death, getting into an aircraft). */
  cancel(): void {
    this.hide();
  }

  frame(f: SelectFrame, dt: number): void {
    this.last = f;
    if (this.isOpen && f.mode === 'off') this.hide();
    this.k = this.isOpen ? Math.min(1, this.k + dt * 8) : Math.max(0, this.k - dt * 8);
    this.stick.relax(dt);
    // The phone's chip: the weapon in hand, where the ammo reads.
    if (this.touch) {
      const shown = f.mode !== 'off';
      const icon = itemOf(f.inHand)?.icon;
      const chipKey = `${shown}:${icon ?? ''}`;
      if (chipKey !== this.chipKey) {
        this.chipKey = chipKey;
        this.chip.classList.toggle('shown', shown);
        this.chip.innerHTML = `${icon ? iconSvg(icon) : ''}<span>WEAPONS</span>`;
      }
    }
    if (!this.isOpen) return;
    this.root.classList.toggle('compact', f.mode === 'compact');
    const cols = shownCategories(f.mode);
    const shape = cols.map((c) => `${c.index}:${c.items.length}`).join(',');
    if (shape !== this.cols.map((c) => `${c.index}:${c.items.length}`).join(',')) {
      this.cols = cols;
      this.cell = startCell(cols, f.inHand);
    }
    const counts = this.cols.flatMap((c) => c.items.map((i) => (i.kind === 'weapon' ? ammoBadge(i.weapon, f.ammo[i.weapon]) ?? '' : ''))).join(',');
    const key = `${shape}|${this.cell.col}:${this.cell.row}|${f.owned}|${f.inHand}|${f.hasJetpack}|${f.jetpackOn}|${counts}`;
    if (key === this.gridKey) return;
    this.gridKey = key;
    this.grid.replaceChildren();
    this.cols.forEach((c, ci) => {
      const col = document.createElement('div');
      col.className = `ws-col${ci === this.cell.col ? ' on' : ''}`;
      col.dataset.category = CATEGORIES[c.index]!.id;
      const head = document.createElement('div');
      head.className = 'ws-head';
      head.dataset.col = String(ci);
      head.innerHTML = `<span class="ws-k">${c.index + 1}</span>`;
      head.append((this.touch && CATEGORIES[c.index]!.short) || CATEGORIES[c.index]!.name);
      col.appendChild(head);
      c.items.forEach((it, ri) => {
        const t = document.createElement('div');
        const held = it.kind === 'weapon' && it.weapon === f.inHand;
        const ok = usable(it, f.owned, f.mode, f.hasJetpack);
        const on = ci === this.cell.col && ri === this.cell.row;
        t.className = `ws-tile${on ? ' on' : ''}${held ? ' held' : ''}${ok ? '' : ' dim'}${it.kind === 'jetpack' && f.jetpackOn ? ' worn' : ''}`;
        t.dataset.col = String(ci);
        t.dataset.row = String(ri);
        t.innerHTML = `${iconSvg(it.icon)}<span class="ws-k">${ri + 1}</span><span class="ws-nm"></span>`;
        t.querySelector('.ws-nm')!.textContent = it.name;
        const badge = ok && it.kind === 'weapon' ? ammoBadge(it.weapon, f.ammo[it.weapon]) : null;
        if (badge !== null && it.kind === 'weapon') {
          const n = document.createElement('span');
          const a = f.ammo[it.weapon];
          n.className = `ws-n${a && a.rounds + (a.reserve ?? 1) === 0 ? ' out' : ''}`;
          n.textContent = badge;
          t.appendChild(n);
        }
        col.appendChild(t);
      });
      this.grid.appendChild(col);
    });
    const lit = this.cols[this.cell.col]?.items[this.cell.row];
    this.what.textContent = lit ? describe(lit, f) : '';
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

  private show(): void {
    this.isOpen = true;
    this.stick.reset();
    this.rowNext = false;
    this.gridKey = '';
    this.cols = shownCategories(this.last!.mode);
    this.cell = startCell(this.cols, this.last!.inHand);
    this.root.classList.add('open');
    this.frame(this.last!, 0);
  }

  private hide(): void {
    this.isOpen = false;
    this.finger = null;
    this.root.classList.remove('open');
  }

  private commit(): void {
    const lit = this.cols[this.cell.col]?.items[this.cell.row];
    this.hide();
    if (lit) this.use(lit);
  }

  /** Draws an item if it can be drawn now (a dimmed one does nothing). */
  private use(item: SelectItem): void {
    const f = this.last;
    if (!f || !usable(item, f.owned, f.mode, f.hasJetpack)) return;
    if (item.kind === 'jetpack') this.actions.toggleJetpack();
    else if (item.weapon !== f.inHand) this.actions.equip(item.weapon);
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
    this.fingerFrom = { x: e.clientX, y: e.clientY };
    this.dragged = false;
    this.chip.setPointerCapture(e.pointerId);
  };
  private onChipMove = (e: PointerEvent): void => {
    if (this.finger !== e.pointerId) return;
    if (Math.hypot(e.clientX - this.fingerFrom.x, e.clientY - this.fingerFrom.y) > 24) this.dragged = true;
    if (!this.dragged) return;
    const hit = this.hitAt(e.clientX, e.clientY);
    if (hit && hit.row >= 0 && (hit.col !== this.cell.col || hit.row !== this.cell.row)) {
      this.cell = { col: hit.col, row: hit.row };
      if (this.last) this.frame(this.last, 0);
    }
  };
  private onChipUp = (e: PointerEvent): void => {
    if (this.finger !== e.pointerId) return;
    const hit = this.dragged ? this.hitAt(e.clientX, e.clientY) : null;
    this.finger = -1;
    // Let go on a weapon you carry: drawn. Anywhere else (a tap, or a drag that missed): it stays open for a tap.
    const item = hit && hit.row >= 0 ? this.cols[hit.col]?.items[hit.row] : undefined;
    if (item && this.last && usable(item, this.last.owned, this.last.mode, this.last.hasJetpack)) {
      this.hide();
      this.use(item);
    }
  };
  private onChipCancel = (): void => {
    this.hide();
  };
  /** Open for tapping: a weapon draws it, a column heading or a dimmed weapon highlights it, outside the panel closes. */
  private onRootDown = (e: PointerEvent): void => {
    if (!this.isOpen || this.finger !== -1) return;
    e.preventDefault();
    if ((e.target as HTMLElement).closest('.ws-x')) {
      this.hide();
      return;
    }
    const hit = this.hitAt(e.clientX, e.clientY);
    if (!hit) {
      const r = this.panel.getBoundingClientRect();
      if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) this.hide();
      return;
    }
    const f = this.last!;
    const item = hit.row >= 0 ? this.cols[hit.col]?.items[hit.row] : undefined;
    if (item && usable(item, f.owned, f.mode, f.hasJetpack)) {
      this.hide();
      this.use(item);
      return;
    }
    // A heading: its first weapon you carry (or its first). A dimmed weapon: shown, with what it is, not drawn.
    if (hit.row < 0) {
      const items = this.cols[hit.col]!.items;
      this.cell = { col: hit.col, row: Math.max(0, items.findIndex((i) => usable(i, f.owned, f.mode, f.hasJetpack))) };
    } else this.cell = { col: hit.col, row: hit.row };
    this.frame(f, 0);
  };

  /** The tile (or, row -1, the column heading) under a point, with a little slack for a thumb. */
  private hitAt(x: number, y: number): Cell | null {
    for (const el of this.grid.querySelectorAll<HTMLElement>('.ws-head, .ws-tile')) {
      const r = el.getBoundingClientRect();
      if (x >= r.left - 3 && x <= r.right + 3 && y >= r.top - 3 && y <= r.bottom + 3) return { col: Number(el.dataset.col), row: el.classList.contains('ws-head') ? -1 : Number(el.dataset.row) };
    }
    return null;
  }
}

function describe(it: SelectItem, f: SelectFrame): string {
  if (!usable(it, f.owned, f.mode, f.hasJetpack)) return `${it.name.toUpperCase()} · ${it.kind === 'jetpack' ? 'NOT OWNED' : 'NOT CARRIED'}`;
  if (it.kind === 'jetpack') return `JETPACK · ${f.jetpackOn ? 'ON · pick to take it off' : 'OFF · pick to put it on'}`;
  const rounds = ammoDetail(it.weapon, f.ammo[it.weapon]);
  return `${it.name.toUpperCase()}${it.weapon === f.inHand ? ' · IN HAND' : ''}${rounds ? ` · ${rounds}` : ''}`;
}
