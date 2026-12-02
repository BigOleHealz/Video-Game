import { towerPrompt } from './tower-room';
import {
  BLACKJACK_SEATS,
  BLACKJACK_TABLE,
  CasinoActionCode,
  CasinoNotice,
  cardName,
  distance2,
  handValue,
  isRed,
  isRedPocket,
  ROULETTE_CHIP,
  ROULETTE_REACH,
  ROULETTE_TABLE,
  RouletteSpot,
  SEAT_REACH,
  SLOT_MACHINES,
  SLOT_SYMBOLS,
  slotMachineAt,
  slotStakesFor,
  STAKES,
  TICK_HZ,
  type CasinoStateMessage,
} from '@game/shared';

const CSS = `
.cj{position:fixed;inset:0;z-index:30;pointer-events:none;font:600 13px system-ui,sans-serif;color:#f4efe2;text-shadow:0 1px 2px rgba(0,0,0,.6)}
.cj button{pointer-events:auto;font:inherit;color:#1c1608;background:#e8c46a;border:0;border-radius:8px;padding:8px 12px;min-height:40px;min-width:44px;touch-action:manipulation;cursor:pointer;text-shadow:none}
.cj button:disabled{opacity:.4;cursor:default}
.cj button.alt{background:#3b4a45;color:#f4efe2}
.cj-hint{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 84px);transform:translateX(-50%);background:rgba(16,14,10,.72);border:1px solid rgba(232,196,106,.6);border-radius:999px;padding:8px 16px;display:none;white-space:nowrap}
.cj-panel{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 8px);transform:translateX(-50%);width:min(640px,calc(100vw - 24px));background:rgba(16,22,20,.82);border:1px solid rgba(232,196,106,.55);border-radius:12px;padding:8px 10px;display:none;box-sizing:border-box}
.cj-top,.cj-dealer,.cj-controls{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.cj-top{justify-content:space-between;font-size:12px;opacity:.95}
.cj-status{font-size:14px}
.cj-dealer{margin:4px 0}
.cj-dealer b{min-width:52px}
.cj-seats{display:grid;grid-template-columns:repeat(4,1fr);gap:6px;margin:4px 0 6px}
.cj-seat{background:rgba(0,0,0,.28);border-radius:8px;padding:5px 6px;min-height:78px;box-sizing:border-box;border:1px solid transparent;display:flex;flex-direction:column;gap:3px}
.cj-seat.me{border-color:#e8c46a}.cj-seat.turn{background:rgba(232,196,106,.2)}
.cj-seat small{opacity:.85;font-weight:500}
.cj-cards{display:flex;gap:3px;flex-wrap:wrap;min-height:34px}
.cj-card{background:#faf6ea;color:#1b1b1b;border-radius:4px;padding:0 4px;min-width:26px;height:34px;display:inline-flex;align-items:center;justify-content:center;font:700 14px system-ui,sans-serif;text-shadow:none;box-shadow:0 1px 2px rgba(0,0,0,.5)}
.cj-card.red{color:#b3261e}.cj-card.back{background:repeating-linear-gradient(45deg,#7a1f2b,#7a1f2b 3px,#5c1620 3px,#5c1620 6px);color:transparent}
.cj-panel.seated{width:min(560px,calc(100vw - 24px));background:rgba(16,14,10,.62)}
.cj-totals{font-size:16px;margin:4px 0 6px;letter-spacing:.02em}
.cj-msg{min-height:16px;font-size:12px;opacity:.95;margin-top:4px}
@media (max-height:460px){.cj-card{min-width:22px;height:28px;font-size:12px}.cj-cards{min-height:28px}.cj-seat{min-height:62px;padding:3px 5px}.cj button{min-height:36px;padding:5px 10px}.cj-panel{padding:5px 8px}}
body.casino-seated .tc-btn,body.casino-seated .hud-cross,body.casino-seated .hud-slots,body.casino-seated .hud-ammo,body.casino-seated .hud-health{display:none!important}
.cj-slot{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 8px);transform:translateX(-50%);width:min(340px,calc(100vw - 24px));background:rgba(16,22,20,.86);border:1px solid rgba(232,196,106,.55);border-radius:12px;padding:8px 10px;display:none;box-sizing:border-box;text-align:center}
.cj-slot .cj-top{justify-content:space-between}
.cj-reels{display:flex;justify-content:center;gap:6px;margin:8px 0}
.cj-reel{width:64px;height:64px;border-radius:8px;background:#faf6ea;color:#1b1b1b;display:flex;align-items:center;justify-content:center;font:800 30px system-ui,sans-serif;text-shadow:none;box-shadow:inset 0 0 0 3px #c9a64a,0 1px 3px rgba(0,0,0,.6)}
.cj-reel.spinning{filter:blur(1.5px);opacity:.85}
.cj-reel.win{box-shadow:inset 0 0 0 3px #ffd34d,0 0 12px #ffd34d}

.cj-rl{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 8px);transform:translateX(-50%);width:min(430px,calc(100vw - 16px));background:rgba(16,22,20,.88);border:1px solid rgba(232,196,106,.55);border-radius:12px;padding:6px 8px;display:none;box-sizing:border-box}
.cj-rl .cj-top{justify-content:space-between}
.cj-hist{display:flex;gap:3px;min-height:20px;margin:3px 0;align-items:center}
.cj-n{min-width:22px;height:20px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font:700 11px system-ui,sans-serif;color:#fff;text-shadow:none}
.cj-n.r{background:#a8231b}.cj-n.b{background:#17171b}.cj-n.g{background:#1d7a3f}
.cj-grid{display:grid;grid-template-columns:repeat(12,1fr);gap:2px;margin:3px 0}
.cj button.sp{min-height:30px;min-width:0;padding:0;font-size:12px;color:#fff;position:relative;line-height:1}
.cj button.sp.r{background:#a8231b}.cj button.sp.b{background:#17171b}.cj button.sp.g{background:#1d7a3f}.cj button.sp.o{background:#2b3d38}
.cj button.sp.on{outline:2px solid #ffd34d}
.cj button.sp i{position:absolute;right:1px;bottom:0;font:700 9px system-ui;font-style:normal;color:#ffd34d}
.cj-out{display:grid;grid-template-columns:repeat(3,1fr);gap:2px;margin:3px 0}
.cj-out.six{grid-template-columns:repeat(6,1fr)}
@media (max-height:460px){.cj button.sp{min-height:24px}}
`;

/** The table shows itself (to spectators) from this far; seated players always see it. */
const PANEL_RANGE = 5.5;

const NOTICES: Record<number, string> = {
  [CasinoNotice.NoFunds]: 'Not enough cash for that.',
  [CasinoNotice.SeatTaken]: 'That seat is taken.',
  [CasinoNotice.TooFar]: 'Walk up to the table first.',
  [CasinoNotice.NotYourTurn]: 'Not your turn.',
  [CasinoNotice.Busy]: 'Wagers are closed until the next hand.',
};

/** What each reel symbol shows. */
const SYMBOL_FACE: Record<string, string> = { cherry: '🍒', lemon: '🍋', bell: '🔔', bar: 'BAR', seven: '7', diamond: '💎' };
const REEL_SPIN_MS = 1100;

const OUTCOME_TEXT: Record<string, string> = { win: 'Win', lose: 'Lose', push: 'Push', blackjack: 'Blackjack!', bust: 'Bust', none: '' };

export interface PromptInput {
  x: number;
  z: number;
  inside: boolean;
  /** This player has a seat. */
  seated: boolean;
  /** Which seats have someone in them (only used inside). */
  taken: readonly boolean[];
  touch: boolean;
}

/** What the Use button would do here, as a line for the player; null when it does nothing. Pure, so it is unit-tested. */
export function casinoPrompt(p: PromptInput): string | null {
  const key = p.touch ? 'Tap ENTER' : 'Press E';
  // The street door and the lobby doorway open on approach, so they need no prompt (the Use button still works at them).
  if (!p.inside) return null;
  if (p.seated) return null;
  const free = BLACKJACK_SEATS.some((s, i) => !p.taken[i] && distance2(p.x, p.z, s.x, s.z) <= SEAT_REACH);
  if (free) return `${key} to sit at the blackjack table`;
  const machine = slotMachineAt(p.x, p.z);
  if (machine >= 0) return SLOT_MACHINES[machine]!.salon ? 'High-limit slots: pick a stake' : 'Pick a stake to spin the slots';
  if (distance2(p.x, p.z, ROULETTE_TABLE.x, ROULETTE_TABLE.z) <= ROULETTE_REACH) return 'Tap a spot to put a chip on the roulette table';
  return null;
}

const totalText = (cards: readonly number[]): string => {
  const shown = cards.filter((c) => c >= 0);
  if (shown.length === 0) return '';
  const v = handValue(shown);
  return `${v.soft && v.total <= 21 && shown.length === cards.length ? 'soft ' : ''}${v.total}${shown.length < cards.length ? '+' : ''}`;
};

function cardsEl(cards: readonly number[]): HTMLElement {
  const row = document.createElement('div');
  row.className = 'cj-cards';
  for (const c of cards) {
    const el = document.createElement('span');
    el.className = `cj-card${c < 0 ? ' back' : isRed(c) ? ' red' : ''}`;
    el.textContent = c < 0 ? '·' : cardName(c);
    row.append(el);
  }
  return row;
}

/**
 * The blackjack table's overlay: hands, wagers, and the buttons. Plain DOM above the touch controls; it only
 * catches taps on its own buttons. Everything the player does here goes out through `send` as a CasinoAction.
 */
export class CasinoUi {
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly hint = document.createElement('div');
  private readonly panel = document.createElement('div');
  private readonly slot = document.createElement('div');
  private readonly roulette = document.createElement('div');
  private atRoulette = false;
  private rouletteTimer: HTMLElement | null = null;
  private lastSpin = -1;
  private spinUntil = 0;
  private spinResult: { reels: number[]; payout: number; stake: number } | null = null;
  private reelEls: HTMLElement[] = [];
  private nextFlicker = 0;
  private atMachine = false;
  private machineIndex = -1;
  private state: CasinoStateMessage | null = null;
  private notice = '';
  private noticeUntil = 0;
  private self = { x: 0, z: 0 };
  private lastTimer = '';
  private timerEl: HTMLElement | null = null;
  private tickNow = 0;
  private wasNear = false;

  constructor(private readonly send: (action: number, arg: number) => void, private readonly touch: boolean) {
    this.style.textContent = CSS;
    document.head.appendChild(this.style);
    this.root.className = 'cj';
    this.hint.className = 'cj-hint';
    this.panel.className = 'cj-panel';
    this.slot.className = 'cj-slot';
    this.roulette.className = 'cj-rl';
    this.root.append(this.hint, this.panel, this.slot, this.roulette);
    document.body.appendChild(this.root);
    window.addEventListener('keydown', this.onKey);
  }

  get inside(): boolean {
    return !!this.state?.inside;
  }

  get seat(): number {
    return this.state?.inside ? this.state.you.seat : -1;
  }

  get current(): CasinoStateMessage | null {
    return this.state;
  }

  update(message: CasinoStateMessage): void {
    this.state = message.inside ? message : null;
    if (message.you.notice && NOTICES[message.you.notice]) {
      this.notice = NOTICES[message.you.notice]!;
      this.noticeUntil = performance.now() + 2500;
    }
    document.body.classList.toggle('casino-seated', this.seat >= 0);
    const sp = message.inside ? message.you.slot : null;
    if (sp && sp.seq !== this.lastSpin) {
      // The first state after joining carries the last spin of a previous visit: remember it, don't replay it.
      if (this.lastSpin !== -1 && sp.seq !== 0) {
        this.spinResult = { reels: [...sp.reels], payout: sp.payout, stake: sp.stake };
        this.spinUntil = performance.now() + REEL_SPIN_MS;
      }
      this.lastSpin = sp.seq;
    }
    this.render();
    this.renderSlot();
    this.renderRoulette();
  }

  /** Each frame: where the player is (for prompts and for whether to show the table), and the server tick for the countdowns. */
  frame(x: number, z: number, serverTick: number, y = 0): void {
    this.tickNow = serverTick;
    this.self = { x, z };
    // Rebuild the panel only when it should appear or go, not on every step (that would eat taps on its buttons).
    const near = this.nearTable();
    const changed = near !== this.wasNear;
    this.wasNear = near;
    const taken = this.state?.seats.map((s) => s.player !== 0) ?? [];
    const line = casinoPrompt({ x, z, inside: this.inside, seated: this.seat >= 0, taken, touch: this.touch }) ?? (this.inside ? null : towerPrompt(x, z, this.touch, y));
    this.hint.style.display = line ? 'block' : 'none';
    if (line) this.hint.textContent = line;
    if (this.state && changed) this.render();
    this.frameSlot();
    this.frameRoulette();
    if (this.timerEl && this.state) {
      const text = this.countdown();
      if (text !== this.lastTimer) {
        this.lastTimer = text;
        this.timerEl.textContent = text;
      }
    }
    if (this.notice && performance.now() > this.noticeUntil) {
      this.notice = '';
      this.render();
      this.renderRoulette();
    }
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onKey);
    document.body.classList.remove('casino-seated');
    this.root.remove();
    this.style.remove();
  }

  /** Shows the slot panel while the player stands at a machine; flickers the reels until the server's result lands. */
  private frameSlot(): void {
    const machine = this.state && this.seat < 0 ? slotMachineAt(this.self.x, this.self.z) : -1;
    const at = machine >= 0;
    if (at !== this.atMachine || machine !== this.machineIndex) {
      this.atMachine = at;
      this.machineIndex = machine;
      this.renderSlot();
    }
    const result = this.spinResult;
    const now = performance.now();
    if (!at || !result || now >= this.spinUntil || now < this.nextFlicker) return;
    this.nextFlicker = now + 80;
    this.reelEls.forEach((el, i) => {
      // Reels stop left to right as the spin runs out.
      if (now >= this.spinUntil - (2 - i) * 250) el.textContent = SYMBOL_FACE[SLOT_SYMBOLS[result.reels[i]!]!]!;
      else el.textContent = SYMBOL_FACE[SLOT_SYMBOLS[Math.floor(Math.random() * SLOT_SYMBOLS.length)]!]!;
    });
  }

  private renderSlot(): void {
    const s = this.state;
    const p = this.slot;
    if (!s || !this.atMachine) {
      p.style.display = 'none';
      this.reelEls = [];
      return;
    }
    const spinning = !!this.spinResult && performance.now() < this.spinUntil;
    const result = this.spinResult;
    p.replaceChildren();
    p.style.display = 'block';
    const top = document.createElement('div');
    top.className = 'cj-top';
    const title = document.createElement('span');
    const salon = SLOT_MACHINES[this.machineIndex]?.salon ?? false;
    title.textContent = salon ? 'High-limit slots' : 'Slots';
    const wallet = document.createElement('span');
    wallet.textContent = `Wallet $${s.you.cash}`;
    top.append(title, wallet);
    const reels = document.createElement('div');
    reels.className = 'cj-reels';
    this.reelEls = [0, 1, 2].map((i) => {
      const el = document.createElement('div');
      el.className = `cj-reel${spinning ? ' spinning' : ''}${!spinning && result && result.payout > 0 ? ' win' : ''}`;
      el.textContent = result && !spinning ? SYMBOL_FACE[SLOT_SYMBOLS[result.reels[i]!]!]! : '?';
      reels.append(el);
      return el;
    });
    const controls = document.createElement('div');
    controls.className = 'cj-controls';
    controls.style.justifyContent = 'center';
    for (const stake of slotStakesFor(salon)) controls.append(this.button(`Spin $${stake}`, () => this.send(CasinoActionCode.Spin, stake), { disabled: spinning || stake > s.you.cash }));
    const msg = document.createElement('div');
    msg.className = 'cj-msg';
    msg.textContent = this.notice || (spinning ? '' : result ? (result.payout > 0 ? `Win $${result.payout}!` : 'No win') : 'Three of a kind pays; two cherries pay too.');
    p.append(top, reels, controls, msg);
    // The panel is rebuilt when the spin ends so the buttons come back.
    if (spinning) window.setTimeout(() => this.renderSlot(), Math.max(0, this.spinUntil - performance.now()) + 20);
  }

  /** Shows the roulette panel while the player stands at the table and keeps its clock ticking. */
  private frameRoulette(): void {
    const at = !!this.state && this.seat < 0 && distance2(this.self.x, this.self.z, ROULETTE_TABLE.x, ROULETTE_TABLE.z) <= ROULETTE_REACH;
    if (at !== this.atRoulette) {
      this.atRoulette = at;
      this.renderRoulette();
      this.render();
    }
    const r = this.state?.roulette;
    if (at && r && this.rouletteTimer) {
      const text = r.deadline ? `${Math.max(0, Math.ceil((r.deadline - this.tickNow) / TICK_HZ))}s` : '';
      if (this.rouletteTimer.textContent !== text) this.rouletteTimer.textContent = text;
    }
  }

  private renderRoulette(): void {
    const s = this.state;
    const p = this.roulette;
    if (!s || !this.atRoulette) {
      p.style.display = 'none';
      this.rouletteTimer = null;
      return;
    }
    const r = s.roulette;
    p.replaceChildren();
    p.style.display = 'block';
    const open = r.phase === 'idle' || r.phase === 'betting';
    const mine = new Map(r.bets.map((b) => [b.spot, b.amount]));
    const top = document.createElement('div');
    top.className = 'cj-top';
    const status = document.createElement('span');
    status.className = 'cj-status';
    status.textContent = { idle: 'Roulette: place a chip to start', betting: 'Place your chips', spin: 'No more bets', result: r.winning >= 0 ? `${r.winning} ${r.winning === 0 ? 'green' : isRedPocket(r.winning) ? 'red' : 'black'}` : '' }[r.phase];
    const timer = document.createElement('span');
    this.rouletteTimer = timer;
    timer.textContent = r.deadline ? `${Math.max(0, Math.ceil((r.deadline - this.tickNow) / TICK_HZ))}s` : '';
    const wallet = document.createElement('span');
    const onTable = r.bets.reduce((n, b) => n + b.amount, 0);
    wallet.textContent = `Wallet $${s.you.cash}${onTable ? ` · on table $${onTable}` : ''}`;
    top.append(status, timer, wallet);
    const hist = document.createElement('div');
    hist.className = 'cj-hist';
    for (const n of r.history) {
      const el = document.createElement('span');
      el.className = `cj-n ${n === 0 ? 'g' : isRedPocket(n) ? 'r' : 'b'}`;
      el.textContent = String(n);
      hist.append(el);
    }
    const spot = (label: string, code: number, cls: string): HTMLButtonElement => {
      const b = this.button(label, () => this.send(CasinoActionCode.Chip, code), { disabled: !open || s.you.cash < ROULETTE_CHIP });
      b.classList.add('sp', cls);
      if (mine.has(code)) {
        b.classList.add('on');
        const amount = document.createElement('i');
        amount.textContent = `$${mine.get(code)}`;
        b.append(amount);
      }
      if (r.phase === 'result' && r.winning === code) b.classList.add('on');
      return b;
    };
    const grid = document.createElement('div');
    grid.className = 'cj-grid';
    // The felt reads three rows by twelve columns, top row 3, 6, 9...; zero heads the grid.
    const zero = spot('0', 0, 'g');
    zero.style.gridColumn = '1 / -1';
    grid.append(zero);
    for (let row = 0; row < 3; row++) {
      for (let col = 0; col < 12; col++) {
        const n = col * 3 + 3 - row;
        grid.append(spot(String(n), n, isRedPocket(n) ? 'r' : 'b'));
      }
    }
    const dozens = document.createElement('div');
    dozens.className = 'cj-out';
    dozens.append(spot('1st 12', RouletteSpot.Dozen1, 'o'), spot('2nd 12', RouletteSpot.Dozen2, 'o'), spot('3rd 12', RouletteSpot.Dozen3, 'o'));
    const even = document.createElement('div');
    even.className = 'cj-out six';
    even.append(spot('1-18', RouletteSpot.Low, 'o'), spot('Even', RouletteSpot.Even, 'o'), spot('Red', RouletteSpot.Red, 'r'), spot('Black', RouletteSpot.Black, 'b'), spot('Odd', RouletteSpot.Odd, 'o'), spot('19-36', RouletteSpot.High, 'o'));
    const controls = document.createElement('div');
    controls.className = 'cj-controls';
    controls.append(this.button('Clear chips', () => this.send(CasinoActionCode.ClearChips, 0), { disabled: r.phase !== 'betting' || r.bets.length === 0, alt: true }));
    const msg = document.createElement('div');
    msg.className = 'cj-msg';
    const won = r.returned - r.staked;
    msg.textContent = this.notice || (r.phase === 'result' && r.staked > 0 ? (r.returned > 0 ? `You won $${r.returned} on a $${r.staked} stake (${won >= 0 ? '+' : '-'}$${Math.abs(won)}).` : `No win this time. -$${r.staked}`) : `$${ROULETTE_CHIP} a chip, up to $100 a spot. Straight up pays 35 to 1.`);
    controls.append(msg);
    p.append(top, hist, grid, dozens, even, controls);
  }

  private nearTable(): boolean {
    if (this.atRoulette) return false;
    return distance2(this.self.x, this.self.z, BLACKJACK_TABLE.x, BLACKJACK_TABLE.z) < PANEL_RANGE;
  }

  private countdown(): string {
    const s = this.state;
    if (!s || !s.deadline) return '';
    return `${Math.max(0, Math.ceil((s.deadline - this.tickNow) / TICK_HZ))}s`;
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.repeat || this.seat < 0) return;
    const action = e.code === 'KeyH' ? CasinoActionCode.Hit : e.code === 'KeyS' ? CasinoActionCode.Stand : e.code === 'KeyD' ? CasinoActionCode.Double : e.code === 'KeyL' ? CasinoActionCode.Leave : 0;
    if (action) this.send(action, 0);
  };

  private button(label: string, onClick: () => void, opts: { disabled?: boolean; alt?: boolean } = {}): HTMLButtonElement {
    const b = document.createElement('button');
    b.textContent = label;
    b.disabled = !!opts.disabled;
    if (opts.alt) b.className = 'alt';
    b.addEventListener('click', onClick);
    return b;
  }

  private render(): void {
    const s = this.state;
    const near = !!s && this.nearTable();
    if (!s || (!near && s.you.seat < 0)) {
      this.panel.style.display = 'none';
      this.timerEl = null;
      return;
    }
    const me = s.you.seat;
    const phaseText = { idle: 'Table open', betting: 'Place your wagers', playing: s.active >= 0 ? `Seat ${s.active + 1} to act` : 'Dealing', dealer: 'Dealer plays', result: 'Round over' }[s.phase];
    const p = this.panel;
    p.replaceChildren();
    p.style.display = 'block';

    const top = document.createElement('div');
    top.className = 'cj-top';
    const status = document.createElement('span');
    status.className = 'cj-status';
    status.textContent = phaseText;
    const timer = document.createElement('span');
    this.timerEl = timer;
    timer.textContent = this.lastTimer = this.countdown();
    const wallet = document.createElement('span');
    const r = s.you.record;
    wallet.textContent = `Wallet $${s.you.cash} · W${r.wins} L${r.losses} P${r.pushes} · net ${r.net < 0 ? '−' : ''}$${Math.abs(r.net)}${r.streak >= 3 ? ` · ${r.streak} in a row` : ''}`;
    top.append(status, timer, wallet);

    const dealer = document.createElement('div');
    dealer.className = 'cj-dealer';
    const dl = document.createElement('b');
    dl.textContent = 'Dealer';
    const dt = document.createElement('span');
    dt.textContent = totalText(s.dealer);
    dealer.append(dl, cardsEl(s.dealer), dt);

    const seats = document.createElement('div');
    seats.className = 'cj-seats';
    s.seats.forEach((seat, i) => {
      const col = document.createElement('div');
      col.className = `cj-seat${i === me ? ' me' : ''}${s.active === i ? ' turn' : ''}`;
      const name = document.createElement('small');
      name.textContent = seat.player === 0 ? `Seat ${i + 1}` : i === me ? `Seat ${i + 1} · You` : `Seat ${i + 1} · Player ${seat.player}`;
      col.append(name);
      if (seat.player === 0) {
        if (me < 0) col.append(this.button('Sit', () => this.send(CasinoActionCode.Sit, i)));
      } else {
        col.append(cardsEl(seat.cards));
        const line = document.createElement('small');
        const bits = [seat.state === 'bet' || seat.bet ? (seat.bet ? `$${seat.bet}` : 'practice') : '', totalText(seat.cards), seat.doubled ? 'doubled' : '', OUTCOME_TEXT[seat.outcome] ?? '', seat.payout ? `+$${seat.payout}` : ''];
        line.textContent = bits.filter(Boolean).join(' · ');
        col.append(line);
      }
      seats.append(col);
    });

    const controls = document.createElement('div');
    controls.className = 'cj-controls';
    if (me >= 0) {
      const mine = s.seats[me]!;
      const myTurn = s.phase === 'playing' && s.active === me && mine.state === 'playing';
      if (s.phase === 'betting') {
        const previous = mine.state === 'bet' ? mine.bet : 0;
        for (const stake of STAKES) controls.append(this.button(stake ? `$${stake}` : 'Practice', () => this.send(CasinoActionCode.Bet, stake), { disabled: stake - previous > s.you.cash, alt: mine.state === 'bet' && mine.bet === stake }));
      } else if (myTurn) {
        controls.append(
          this.button('Hit (H)', () => this.send(CasinoActionCode.Hit, 0)),
          this.button('Stand (S)', () => this.send(CasinoActionCode.Stand, 0)),
          this.button('Double (D)', () => this.send(CasinoActionCode.Double, 0), { disabled: mine.cards.length !== 2 || mine.bet > s.you.cash }),
        );
      }
      controls.append(this.button('Stand up (L)', () => this.send(CasinoActionCode.Leave, 0), { alt: true }));
    }

    const msg = document.createElement('div');
    msg.className = 'cj-msg';
    const mine = me >= 0 ? s.seats[me] : undefined;
    msg.textContent = this.notice || (mine && s.phase === 'result' ? resultLine(mine) : me < 0 ? 'Walk up to the table and press E, or tap Sit. Walk to the door at the back to leave.' : '');
    // Seated, the cards are on the felt in front of you: the panel shrinks to the totals and the buttons, out of the view.
    p.classList.toggle('seated', me >= 0);
    if (me >= 0) {
      const totals = document.createElement('div');
      totals.className = 'cj-totals';
      const others = s.seats.filter((seat, i) => i !== me && seat.player !== 0 && seat.cards.length).length;
      const own = s.seats[me]!;
      totals.textContent = [
        s.dealer.length ? `Dealer ${totalText(s.dealer)}` : '',
        own.cards.length ? `You ${totalText(own.cards)}${own.doubled ? ' · doubled' : ''}` : own.state === 'bet' ? (own.bet ? `$${own.bet} bet` : 'practice hand') : '',
        others ? `${others} other ${others === 1 ? 'hand' : 'hands'}` : '',
      ].filter(Boolean).join('   ·   ');
      if (!msg.textContent) msg.textContent = this.touch ? 'Drag to look around the table.' : 'Drag with the mouse to look around · H hit · S stand · D double · L stand up';
      p.append(top, totals, controls, msg);
    } else p.append(top, dealer, seats, controls, msg);
  }
}

function resultLine(seat: CasinoStateMessage['seats'][number]): string {
  const text = OUTCOME_TEXT[seat.outcome] ?? '';
  if (!text) return '';
  if (seat.bet === 0) return `${text} · practice hand`;
  return seat.payout ? `${text} · $${seat.payout} returned` : `${text} · wager lost`;
}
