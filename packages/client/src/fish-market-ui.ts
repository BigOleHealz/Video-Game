import { bagFishKg, bagHauling, bagKg, fishStallAt, FISH, FISH_BAG_COUNT, FISH_BAG_KG, FISH_NOTICES, FishSale, HAUL_SPEED, isHaul, priceSale, Buttons, type BagFish, type FishMarketStateMessage, type Hauler, type InputCommand, type ReceiptLine } from '@game/shared';
import { keyTag } from './input-hints';

const CSS = `
.fm{position:fixed;inset:0;z-index:28;pointer-events:none;font:600 13px system-ui,sans-serif;color:#eaf6f8;text-shadow:0 1px 2px rgba(0,0,0,.55)}
.fm button{pointer-events:auto;font:inherit;color:#06222c;background:#8fd6e6;border:0;border-radius:8px;padding:8px 14px;min-height:44px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.fm button.alt{background:#ffd76a}
.fm button:disabled{opacity:.45}
.fm-card{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);display:none;flex-direction:column;gap:6px;min-width:min(340px,calc(100vw - 24px));max-width:calc(100vw - 24px);background:rgba(6,26,38,.84);border:1px solid rgba(143,214,230,.55);border-radius:12px;padding:10px 12px}
.fm.touch .fm-card{bottom:auto;top:calc(env(safe-area-inset-top) + 56px);max-height:calc(100vh - 150px);overflow:hidden}
.fm-head{display:flex;justify-content:space-between;gap:12px;font-size:14px;letter-spacing:.04em}
.fm-head b{color:#ffd76a}
.fm-row{display:flex;justify-content:space-between;gap:10px;font-weight:500;font-variant-numeric:tabular-nums;white-space:nowrap}
.fm-row span:first-child{overflow:hidden;text-overflow:ellipsis}
.fm-row.prize{color:#ffd76a;font-weight:700}
.fm-total{display:flex;justify-content:space-between;border-top:1px solid rgba(143,214,230,.35);padding-top:6px;font-size:15px;font-weight:700}
.fm-total b{color:#8dff9e}
.fm-note{font-weight:500;opacity:.85}
.fm-buttons{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap}
.fm-chip{position:absolute;left:12px;top:calc(env(safe-area-inset-top) + 150px);background:rgba(6,26,38,.78);border:1px solid rgba(143,214,230,.45);border-radius:999px;padding:5px 12px;display:none;white-space:nowrap}
.fm-chip.haul{border-color:#ffd76a;color:#ffd76a}
.fm-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 104px);transform:translateX(-50%);background:rgba(6,26,38,.82);border-radius:10px;padding:6px 12px;display:none;max-width:calc(100vw - 24px);text-align:center}
.fm-receipt{position:absolute;right:12px;top:calc(env(safe-area-inset-top) + 150px);width:min(350px,calc(100vw - 24px));display:none;flex-direction:column;gap:5px;background:rgba(250,246,232,.94);color:#1b2a30;text-shadow:none;border-radius:6px;padding:10px 12px;box-shadow:0 6px 18px rgba(0,0,0,.4);font:600 12px ui-monospace,Menlo,monospace}
.fm-receipt .fm-head{color:#1b2a30;font-family:system-ui,sans-serif}
.fm-receipt .fm-head b{color:#b8481f}
.fm-receipt .fm-row.prize{color:#a8650a}
.fm-receipt .fm-total{border-color:#1b2a30}
.fm-receipt .fm-total b{color:#176b2d}
.fm.touch .fm-receipt{right:auto;left:50%;transform:translateX(-50%);top:calc(env(safe-area-inset-top) + 56px);width:min(380px,calc(100vw - 200px))}
.fm-prize{background:#ffd76a;color:#4a2a00;border-radius:4px;padding:4px 8px;text-align:center;font-weight:800;letter-spacing:.05em;font-family:system-ui,sans-serif}
@media (pointer:coarse){.fm-card{left:calc(env(safe-area-inset-left) + 118px);transform:none;max-width:calc(100vw - 320px);min-width:0}}
@media (pointer:coarse) and (max-height:400px){.fm-note{display:none}}
`;

const money = (n: number): string => `$${n.toLocaleString('en-US')}`;

/** A fish worth a fuss: a trophy-sized one, or one of the species that are rare (marlin, bluefin). */
export const isPrize = (f: BagFish): boolean => f.trophy || FISH[f.kind]!.rarity === 'rare';

/** One line of the bag or a receipt: "Marlin 312 cm · 190.4 kg". Pure, for tests. */
export function fishLabel(f: BagFish): string {
  const tags = [f.trophy ? 'trophy' : '', f.bounty ? 'bounty ×2' : ''].filter(Boolean);
  return `${FISH[f.kind]!.name} ${f.lengthCm} cm · ${bagFishKg(f)} kg${tags.length ? ` · ${tags.join(' · ')}` : ''}`;
}

/** The bag chip's text: how full the bag is, or what is being hauled. Null when the bag is empty. */
export function bagChip(bag: readonly BagFish[]): string | null {
  if (!bag.length) return null;
  const haul = bag.find(isHaul);
  if (haul) return `Hauling a ${FISH[haul.kind]!.name.toLowerCase()}, ${bagFishKg(haul)} kg · slowed`;
  return `Catch ${bag.length}/${FISH_BAG_COUNT} · ${bagKg(bag)}/${FISH_BAG_KG} kg`;
}

/** The stall prompt for a player at the counter: what the bag would fetch. Null away from it. Pure, for tests. */
export function stallPanel(x: number, z: number, onFoot: boolean, bag: readonly BagFish[], demand: readonly number[]): { title: string; rows: { label: string; price: number; prize: boolean }[]; total: number; keepTotal: number; canKeep: boolean; hint: string } | null {
  if (!onFoot || !fishStallAt(x, z)) return null;
  const all = priceSale(bag, demand, false);
  const keep = priceSale(bag, demand, true);
  const rows = all.sold.map((s) => ({ label: fishLabel(s.fish), price: s.price, prize: isPrize(s.fish) }));
  return { title: 'Fish Market', rows, total: all.total, keepTotal: keep.total, canKeep: bag.some((f) => f.trophy), hint: 'Spear fish on the reef and bring them here. Pays by weight.' };
}

/** Carrying a fish heavier than the bag: walk at half pace, no sprint, no diving. The server sees only the bent input. */
export function haulInput(cmd: InputCommand): InputCommand {
  return { ...cmd, moveX: cmd.moveX * HAUL_SPEED, moveZ: cmd.moveZ * HAUL_SPEED, buttons: cmd.buttons & ~(Buttons.Sprint | Buttons.Dive) };
}

/**
 * The fish market on screen: the stall's sale panel (what the bag fetches, with buttons for a phone and E on a
 * keyboard), the bag chip, the stall's replies and the receipt after a sale. Plain DOM; the panel and buttons catch
 * taps, nothing else does.
 */
export class FishMarketUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly card = document.createElement('div');
  private readonly chip = document.createElement('div');
  private readonly toast = document.createElement('div');
  private readonly receiptCard = document.createElement('div');
  private bag: BagFish[] = [];
  private demand: number[] = FISH.map(() => 1);
  private haulersNow: Hauler[] = [];
  private noticeSeq = -1;
  private receiptSeq = -1;
  private toastUntil = 0;
  private receiptUntil = 0;
  private shown = '';
  private shownChip = '';
  private panel: ReturnType<typeof stallPanel> = null;
  lastReceipt: string | null = null;

  constructor(
    private readonly send: (sale: FishSale) => void,
    private readonly touch: boolean,
  ) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = touch ? 'fm touch' : 'fm';
    this.card.className = 'fm-card';
    this.chip.className = 'fm-chip';
    this.toast.className = 'fm-toast';
    this.receiptCard.className = 'fm-receipt';
    this.root.append(this.card, this.chip, this.toast, this.receiptCard);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  /** Whether the local player carries a fish heavier than the bag. */
  get hauling(): boolean {
    return bagHauling(this.bag);
  }

  /** Everyone hauling a fish now, for drawing it on their shoulder. */
  get haulers(): readonly Hauler[] {
    return this.haulersNow;
  }

  get catchBag(): readonly BagFish[] {
    return this.bag;
  }

  /** The panel showing and the last stall reply on screen, for tests and the debug hook. */
  get prompting(): ReturnType<typeof stallPanel> {
    return this.panel;
  }

  get notice(): string {
    return this.toast.style.display === 'block' ? this.toast.textContent ?? '' : '';
  }

  update(message: FishMarketStateMessage): void {
    this.bag = message.bag;
    this.demand = message.demand;
    this.haulersNow = message.haulers;
    if (message.noticeSeq !== this.noticeSeq) {
      const first = this.noticeSeq < 0;
      this.noticeSeq = message.noticeSeq;
      const text = FISH_NOTICES[message.notice] ?? '';
      // 'Sold.' is told by the receipt.
      if (!first && text && message.notice !== FISH_NOTICES.indexOf('Sold.')) {
        this.toast.textContent = text;
        this.toast.style.display = 'block';
        this.toastUntil = performance.now() + 2800;
      }
    }
    if (message.receiptSeq !== this.receiptSeq) {
      const first = this.receiptSeq < 0;
      this.receiptSeq = message.receiptSeq;
      if (!first && message.receipt.length) this.showReceipt(message.receipt);
    }
  }

  /** Each frame: the local player's spot and whether they are on foot. */
  frame(x: number, z: number, onFoot: boolean): void {
    this.panel = stallPanel(x, z, onFoot, this.bag, this.demand);
    const key = this.panel ? JSON.stringify([this.panel.rows, this.panel.total, this.panel.hint, this.panel.canKeep]) : '';
    if (key !== this.shown) {
      this.shown = key;
      this.renderCard();
    }
    // On a phone the receipt takes the panel's place, clear of the right-hand buttons.
    this.card.style.visibility = this.touch && this.receiptUntil > 0 ? 'hidden' : 'visible';
    const chip = bagChip(this.bag) ?? '';
    if (chip !== this.shownChip) {
      this.shownChip = chip;
      this.chip.textContent = chip;
      this.chip.style.display = chip ? 'block' : 'none';
      this.chip.classList.toggle('haul', this.hauling);
    }
    const now = performance.now();
    if (this.toastUntil && now > this.toastUntil) {
      this.toastUntil = 0;
      this.toast.style.display = 'none';
    }
    if (this.receiptUntil && now > this.receiptUntil) {
      this.receiptUntil = 0;
      this.receiptCard.style.display = 'none';
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    this.root.remove();
    this.style.remove();
  }

  private renderCard(): void {
    const p = this.panel;
    this.card.replaceChildren();
    this.card.style.display = p ? 'flex' : 'none';
    if (!p) return;
    const head = document.createElement('div');
    head.className = 'fm-head';
    const title = document.createElement('b');
    title.textContent = p.title;
    const hint = document.createElement('span');
    hint.textContent = this.bag.length ? `${this.bag.length} fish · ${bagKg(this.bag)} kg` : '';
    head.append(title, hint);
    this.card.append(head);
    if (!p.rows.length) {
      const note = document.createElement('div');
      note.className = 'fm-note';
      note.textContent = p.hint;
      this.card.append(note);
      return;
    }
    for (const r of p.rows) this.card.append(this.row(r.label, money(r.price), r.prize));
    const total = document.createElement('div');
    total.className = 'fm-total';
    const left = document.createElement('span');
    left.textContent = 'The market pays';
    const sum = document.createElement('b');
    sum.textContent = money(p.total);
    total.append(left, sum);
    const buttons = document.createElement('div');
    buttons.className = 'fm-buttons';
    if (p.canKeep) {
      const keep = document.createElement('button');
      keep.className = 'alt';
      keep.textContent = `Keep trophies, sell the rest ${money(p.keepTotal)}${keyTag('Shift+E', this.touch)}`;
      keep.disabled = p.keepTotal <= 0;
      keep.addEventListener('click', () => this.send(FishSale.KeepTrophies));
      buttons.append(keep);
    }
    const sell = document.createElement('button');
    sell.textContent = `Sell all ${money(p.total)}${keyTag('E', this.touch)}`;
    sell.addEventListener('click', () => this.send(FishSale.All));
    buttons.append(sell);
    this.card.append(total, buttons);
  }

  private row(label: string, price: string, prize: boolean): HTMLElement {
    const row = document.createElement('div');
    row.className = prize ? 'fm-row prize' : 'fm-row';
    const a = document.createElement('span');
    a.textContent = `${prize ? '★ ' : ''}${label}`;
    const b = document.createElement('span');
    b.textContent = price;
    row.append(a, b);
    return row;
  }

  private showReceipt(lines: ReceiptLine[]): void {
    const total = lines.reduce((n, l) => n + l.price, 0);
    this.receiptCard.replaceChildren();
    const prizes = lines.filter((l) => isPrize(l.fish));
    const head = document.createElement('div');
    head.className = 'fm-head';
    const t = document.createElement('b');
    t.textContent = 'FISH MARKET · RECEIPT';
    head.append(t);
    this.receiptCard.append(head);
    if (prizes.length) {
      const top = prizes.reduce((a, b) => (b.price > a.price ? b : a));
      const banner = document.createElement('div');
      banner.className = 'fm-prize';
      banner.textContent = `PRIZE CATCH: ${FISH[top.fish.kind]!.name.toUpperCase()} ${top.fish.lengthCm} CM · ${money(top.price)}`;
      this.receiptCard.append(banner);
    }
    for (const l of lines) this.receiptCard.append(this.row(fishLabel(l.fish), money(l.price), isPrize(l.fish)));
    const sum = document.createElement('div');
    sum.className = 'fm-total';
    const left = document.createElement('span');
    left.textContent = `Total (${lines.length} fish)`;
    const b = document.createElement('b');
    b.textContent = money(total);
    sum.append(left, b);
    this.receiptCard.append(sum);
    this.receiptCard.style.display = 'flex';
    this.receiptUntil = performance.now() + 9000;
    this.lastReceipt = `${lines.length} fish, ${money(total)}`;
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || e.code !== 'KeyE' || !this.panel || !this.panel.rows.length) return;
    if (e.shiftKey && this.panel.canKeep) this.send(FishSale.KeepTrophies);
    else this.send(FishSale.All);
  };
}

