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
  MAX_HANDS,
  splitValue,
  TIP_AMOUNTS,
  isRedPocket,
  ROULETTE_CHIP,
  ROULETTE_REACH,
  ROULETTE_TABLE,
  SEAT_REACH,
  SLOT_MACHINES,
  SLOT_SYMBOLS,
  slotMachineAt,
  slotStakesFor,
  STAKES,
  TICK_HZ,
  type CasinoStateMessage,
} from '@game/shared';
import { keyTag, pressHint } from './input-hints';

/** Dollars as the HUD shows them ($50,000), so the casino panels and the wallet read the same. */
export const money = (n: number): string => `$${Math.round(n).toLocaleString('en-US')}`;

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
.cj-hands{display:flex;gap:4px;flex-wrap:wrap}
.cj-hand{border:1px solid transparent;border-radius:6px;padding:2px 3px;display:flex;flex-direction:column;gap:2px}
.cj-hand.on{border-color:#ffd34d;background:rgba(255,211,77,.22);box-shadow:0 0 8px rgba(255,211,77,.5)}
.cj-hands.mine{margin:2px 0 6px}.cj-hands.mine .cj-hand{flex-direction:row;padding:4px 8px;background:rgba(0,0,0,.3);font-size:13px}
.cj-tips{display:inline-flex;align-items:center;gap:6px;font-size:12px;opacity:.9}.cj-tips button{padding:4px 10px;min-height:34px}
.cj-msg{min-height:16px;font-size:12px;opacity:.95;margin-top:4px}
@media (max-height:460px){.cj-card{min-width:22px;height:28px;font-size:12px}.cj-cards{min-height:28px}.cj-seat{min-height:62px;padding:3px 5px}.cj button{min-height:36px;padding:5px 10px}.cj-panel{padding:5px 8px}}
body.casino-seated .tc-btn,body.casino-seated .hud-cross,body.casino-seated .hud-slots,body.casino-seated .hud-ammo,body.casino-seated .hud-health{display:none!important}
.cj-slot{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 8px);transform:translateX(-50%);width:min(340px,calc(100vw - 24px));background:rgba(16,22,20,.86);border:1px solid rgba(232,196,106,.55);border-radius:12px;padding:8px 10px;display:none;box-sizing:border-box;text-align:center}
.cj-slot .cj-top{justify-content:space-between}
.cj-reels{display:flex;justify-content:center;gap:6px;margin:8px 0}
.cj-reel{width:64px;height:64px;border-radius:8px;background:#faf6ea;color:#1b1b1b;display:flex;align-items:center;justify-content:center;font:800 30px system-ui,sans-serif;text-shadow:none;box-shadow:inset 0 0 0 3px #c9a64a,0 1px 3px rgba(0,0,0,.6)}
.cj-reel.spinning{filter:blur(1.5px);opacity:.85}
.cj-reel.win{box-shadow:inset 0 0 0 3px #ffd34d,0 0 12px #ffd34d}

.cj-rl{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 8px);transform:translateX(-50%);width:min(560px,calc(100vw - 16px));background:rgba(16,22,20,.86);border:1px solid rgba(232,196,106,.55);border-radius:12px;padding:6px 10px;display:none;box-sizing:border-box}
.cj-rl .cj-top{justify-content:space-between;align-items:center;font-size:13px}
.cj-rl .cj-status{font-size:17px;font-weight:800;letter-spacing:.02em}
.cj-clock{font:800 22px system-ui,sans-serif;color:#ffd34d;min-width:44px;text-align:center}
.cj-clock.low{color:#ff7b5c}
.cj-hist{display:flex;gap:3px;min-height:20px;margin-top:4px;align-items:center;font-size:11px;opacity:.95}
.cj-n{min-width:22px;height:20px;border-radius:4px;display:inline-flex;align-items:center;justify-content:center;font:700 11px system-ui,sans-serif;color:#fff;text-shadow:none}
.cj-n.r{background:#a8231b}.cj-n.b{background:#17171b}.cj-n.g{background:#1d7a3f}
.cj-n:first-of-type{outline:2px solid #ffd34d}
.cj-rlb{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 8px);transform:translateX(-50%);width:min(560px,calc(100vw - 16px));background:rgba(16,22,20,.86);border:1px solid rgba(232,196,106,.55);border-radius:12px;padding:6px 10px;display:none;box-sizing:border-box;align-items:center;gap:8px;flex-wrap:wrap}
.cj-rlb .cj-msg{flex:1 1 200px;margin:0;font-size:13px}
.cj-res{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 82px);transform:translateX(-50%);background:rgba(10,12,10,.82);border:2px solid #e8c46a;border-radius:16px;padding:12px 26px;display:none;text-align:center;box-shadow:0 6px 30px rgba(0,0,0,.5)}
.cj-res b{display:block;font:900 36px system-ui,sans-serif;line-height:1.05}
.cj-res b.r{color:#ff4b3e}.cj-res b.b{color:#f4efe2}.cj-res b.g{color:#3fd47a}
.cj-res span{display:block;font:800 20px system-ui,sans-serif;margin-top:4px}
.cj-res span.win{color:#ffd34d}.cj-res span.lose{color:#d9cfc0}
body.casino-roulette{cursor:pointer}
body.casino-roulette .hud-cross,body.casino-roulette .hud-ammo,body.casino-roulette .hud-slots{display:none!important}
@media (max-height:460px){.cj-rl .cj-status{font-size:14px}.cj-clock{font-size:18px}.cj-res b{font-size:32px}.cj-res span{font-size:16px}}
`;

const ROULETTE_LEAVE_KEYS = new Set(['Escape', 'KeyL', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);

/** The table shows itself (to spectators) from this far; seated players always see it. */
const PANEL_RANGE = 5.5;

const NOTICES: Record<number, string> = {
  [CasinoNotice.NoFunds]: 'Not enough cash for that.',
  [CasinoNotice.SeatTaken]: 'That seat is taken.',
  [CasinoNotice.TooFar]: 'Walk up to the table first.',
  [CasinoNotice.NotYourTurn]: 'Not your turn.',
  [CasinoNotice.Busy]: 'Not available right now.',
  [CasinoNotice.Tipped]: 'Thanks for the tip!',
};

/** What each reel symbol shows. */
const SYMBOL_FACE: Record<string, string> = { cherry: '🍒', lemon: '🍋', bell: '🔔', bar: 'BAR', seven: '7', diamond: '💎' };
const REEL_SPIN_MS = 1100;

const OUTCOME_TEXT: Record<string, string> = { win: 'Win', lose: 'Lose', push: 'Push', blackjack: 'Blackjack!', bust: 'Bust', surrender: 'Surrendered', none: '' };

type SeatWire = CasinoStateMessage['seats'][number];
type HandWire = SeatWire['hands'][number];

/** What a seated player may do now, worked out from the table as the server sent it. The server checks everything again. */
export interface Legal {
  turn: boolean;
  hit: boolean;
  double: boolean;
  split: boolean;
  surrender: boolean;
  /** Insurance (or even money on a blackjack) is on offer: its cost, else 0. */
  insurance: number;
  evenMoney: boolean;
}

/** Which buttons the seat gets. Pure, so each rule is unit-tested. */
export function legalMoves(s: Pick<CasinoStateMessage, 'phase' | 'active' | 'activeHand'>, seatIndex: number, seat: SeatWire): Legal {
  const none: Legal = { turn: false, hit: false, double: false, split: false, surrender: false, insurance: 0, evenMoney: false };
  if (s.phase === 'insurance' && seat.insuranceOpen) return { ...none, insurance: seat.bet / 2, evenMoney: seat.hands[0]?.state === 'blackjack' };
  const hand = seat.hands[s.activeHand];
  if (s.phase !== 'playing' || s.active !== seatIndex || hand?.state !== 'playing') return none;
  const two = hand.cards.length === 2;
  return {
    ...none,
    turn: true,
    hit: true,
    double: two,
    split: two && splitValue(hand.cards[0]!) === splitValue(hand.cards[1]!) && seat.hands.length < MAX_HANDS,
    surrender: two && seat.hands.length === 1 && !hand.doubled,
  };
}

export interface PromptInput {
  x: number;
  z: number;
  inside: boolean;
  /** This player has a seat. */
  seated: boolean;
  /** Which seats have someone in them (only used inside). */
  taken: readonly boolean[];
  touch: boolean;
  /** Standing at the roulette rail, playing. */
  atWheel?: boolean;
}

/** What the Use button would do here, as a line for the player; null when it does nothing. Pure, so it is unit-tested. */
export function casinoPrompt(p: PromptInput): string | null {
  const key = pressHint('use', p.touch);
  // The street door and the lobby doorway open on approach, so they need no prompt (the Use button still works at them).
  if (!p.inside) return null;
  if (p.seated || p.atWheel) return null;
  const free = BLACKJACK_SEATS.some((s, i) => !p.taken[i] && distance2(p.x, p.z, s.x, s.z) <= SEAT_REACH);
  if (free) return `${key} to sit at the blackjack table`;
  const machine = slotMachineAt(p.x, p.z);
  if (machine >= 0) return SLOT_MACHINES[machine]!.salon ? 'High-limit slots: pick a stake' : 'Pick a stake to spin the slots';
  if (distance2(p.x, p.z, ROULETTE_TABLE.x, ROULETTE_TABLE.z) <= ROULETTE_REACH) return `${key} to play roulette`;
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
  private readonly rouletteBar = document.createElement('div');
  private readonly rouletteResult = document.createElement('div');
  /** Standing at the roulette rail playing: the camera looks down on the felt and a click on it puts a chip down. */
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
    this.rouletteBar.className = 'cj-rlb';
    this.rouletteResult.className = 'cj-res';
    this.root.append(this.hint, this.panel, this.slot, this.roulette, this.rouletteBar, this.rouletteResult);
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

  /** Playing roulette at the rail. */
  get playingRoulette(): boolean {
    return this.atRoulette;
  }

  /** Close enough to the roulette table to step up and play. */
  get nearRoulette(): boolean {
    return !!this.state && this.seat < 0 && distance2(this.self.x, this.self.z, ROULETTE_TABLE.x, ROULETTE_TABLE.z) <= ROULETTE_REACH;
  }

  /** Steps up to the roulette table (the Use button beside it) or away from it. */
  setRoulette(on: boolean): void {
    on = on && (this.atRoulette || this.nearRoulette);
    if (on === this.atRoulette) return;
    this.atRoulette = on;
    document.body.classList.toggle('casino-seated', this.seat >= 0 || on);
    document.body.classList.toggle('casino-roulette', on);
    this.renderRoulette();
    this.render();
  }

  /** One chip on `spot` (a click on the felt). Quietly ignored once betting has closed. */
  chip(spot: number): void {
    const r = this.state?.roulette;
    if (!this.atRoulette || !r || spot < 0) return;
    if (r.phase !== 'idle' && r.phase !== 'betting') return;
    if ((this.state?.you.cash ?? 0) < ROULETTE_CHIP) {
      this.notice = NOTICES[CasinoNotice.NoFunds]!;
      this.noticeUntil = performance.now() + 2500;
      this.renderRoulette();
      return;
    }
    this.send(CasinoActionCode.Chip, spot);
  }

  update(message: CasinoStateMessage): void {
    this.state = message.inside ? message : null;
    if (message.you.notice && NOTICES[message.you.notice]) {
      this.notice = NOTICES[message.you.notice]!;
      this.noticeUntil = performance.now() + 2500;
    }
    if (!this.state || this.seat >= 0) this.setRoulette(false);
    document.body.classList.toggle('casino-seated', this.seat >= 0 || this.atRoulette);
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
    const line = casinoPrompt({ x, z, inside: this.inside, seated: this.seat >= 0, taken, touch: this.touch, atWheel: this.atRoulette }) ?? (this.inside ? null : towerPrompt(x, z, this.touch, y));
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
    document.body.classList.remove('casino-seated', 'casino-roulette');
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
    wallet.textContent = `Wallet ${money(s.you.cash)}`;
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

  /** Keeps the roulette clock ticking, and steps the player away if they are no longer at the rail. */
  private frameRoulette(): void {
    if (this.atRoulette && (!this.state || this.seat >= 0 || distance2(this.self.x, this.self.z, ROULETTE_TABLE.x, ROULETTE_TABLE.z) > ROULETTE_REACH + 0.6)) this.setRoulette(false);
    const r = this.state?.roulette;
    if (this.atRoulette && r && this.rouletteTimer) {
      const left = r.deadline ? Math.max(0, Math.ceil((r.deadline - this.tickNow) / TICK_HZ)) : -1;
      const text = left < 0 || r.phase === 'result' ? '' : `${left}s`;
      if (this.rouletteTimer.textContent !== text) {
        this.rouletteTimer.textContent = text;
        this.rouletteTimer.classList.toggle('low', r.phase === 'betting' && left <= 5);
      }
    }
  }

  private renderRoulette(): void {
    const s = this.state;
    const p = this.roulette;
    const bar = this.rouletteBar;
    const res = this.rouletteResult;
    if (!s || !this.atRoulette) {
      p.style.display = bar.style.display = res.style.display = 'none';
      this.rouletteTimer = null;
      return;
    }
    const r = s.roulette;
    const tap = this.touch ? 'Tap' : 'Click';
    const onTable = r.bets.reduce((n, b) => n + b.amount, 0);
    p.replaceChildren();
    p.style.display = 'block';
    const top = document.createElement('div');
    top.className = 'cj-top';
    const status = document.createElement('span');
    status.className = 'cj-status';
    status.textContent = { idle: 'Place a bet to start', betting: 'Place your bets', spin: 'No more bets', result: 'Result' }[r.phase];
    const timer = document.createElement('span');
    timer.className = 'cj-clock';
    this.rouletteTimer = timer;
    const wallet = document.createElement('span');
    wallet.textContent = `Cash ${money(s.you.cash)} · Your bet ${money(r.phase === 'result' ? r.staked : onTable)}`;
    top.append(status, timer, wallet);
    const hist = document.createElement('div');
    hist.className = 'cj-hist';
    if (r.history.length) hist.append('Last: ');
    for (const n of r.history) {
      const el = document.createElement('span');
      el.className = `cj-n ${pocketClass(n)}`;
      el.textContent = String(n);
      hist.append(el);
    }
    p.append(top, hist);

    bar.replaceChildren();
    bar.style.display = 'flex';
    const msg = document.createElement('div');
    msg.className = 'cj-msg';
    const open = r.phase === 'idle' || r.phase === 'betting';
    msg.textContent =
      this.notice ||
      (open
        ? `${tap} a number, colour, odd/even, 1-18/19-36 or a dozen to put a $${ROULETTE_CHIP} chip on it. ${r.phase === 'idle' ? 'The wheel spins 15 s after the first chip.' : `${tap} again to add more.`}`
        : r.phase === 'spin'
          ? 'The ball is rolling…'
          : 'The next round opens in a moment.');
    bar.append(
      msg,
      this.button('Clear my chips', () => this.send(CasinoActionCode.ClearChips, 0), { disabled: r.phase !== 'betting' || r.bets.length === 0, alt: true }),
      this.button(`Step away${keyTag('E', this.touch)}`, () => this.setRoulette(false), { alt: true }),
    );
    // An optional tip for the croupier on the way out.
    const tips = document.createElement('span');
    tips.className = 'cj-tips';
    tips.append('Tip & step away: ');
    for (const amount of TIP_AMOUNTS.slice(0, 2)) tips.append(this.button(`$${amount}`, () => this.tipAndLeave(amount), { disabled: amount > s.you.cash, alt: true }));
    bar.append(tips);

    res.replaceChildren();
    const showResult = r.phase === 'result' && r.winning >= 0;
    res.style.display = showResult ? 'block' : 'none';
    if (showResult) {
      const n = document.createElement('b');
      n.className = pocketClass(r.winning);
      n.textContent = `${r.winning} ${r.winning === 0 ? 'GREEN' : isRedPocket(r.winning) ? 'RED' : 'BLACK'}`;
      res.append(n);
      if (r.staked > 0) {
        const line = document.createElement('span');
        const net = r.returned - r.staked;
        line.className = net > 0 ? 'win' : 'lose';
        line.textContent = net > 0 ? `You win $${r.returned} (+$${net})` : r.returned > 0 ? `$${r.returned} back on $${r.staked} · ${net < 0 ? `-$${-net}` : 'even'}` : `No win · -$${r.staked}`;
        res.append(line);
      }
    }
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
    if (e.repeat) return;
    // At the roulette rail: Esc, L or a step in any direction walks away (E does too, through the Use button).
    if (this.atRoulette && ROULETTE_LEAVE_KEYS.has(e.code)) this.setRoulette(false);
    if (this.seat < 0) return;
    const action = { KeyH: CasinoActionCode.Hit, KeyS: CasinoActionCode.Stand, KeyD: CasinoActionCode.Double, KeyV: CasinoActionCode.Split, KeyB: CasinoActionCode.Surrender, KeyL: CasinoActionCode.Leave }[e.code as string] ?? 0;
    if (action) this.send(action, 0);
  };

  /** The optional tip: the dealer is tipped, then the player stands up (or steps away from the wheel). */
  private tipAndLeave(amount: number): void {
    this.send(CasinoActionCode.Tip, amount);
    if (this.atRoulette) this.setRoulette(false);
    else this.send(CasinoActionCode.Leave, 0);
  }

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
    const phaseText = { idle: 'Table open', betting: 'Place your wagers', insurance: 'Insurance?', playing: s.active >= 0 ? `Seat ${s.active + 1} to act` : 'Dealing', dealer: 'Dealer plays', result: 'Round over' }[s.phase];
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
    wallet.textContent = `Wallet ${money(s.you.cash)} · ${r.wins} won · ${r.losses} lost · ${r.pushes} pushed · net ${r.net < 0 ? '−' : ''}${money(Math.abs(r.net))}${r.streak >= 3 ? ` · ${r.streak} in a row` : ''}`;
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
        // Split hands side by side, the one being played lit.
        const row = document.createElement('div');
        row.className = 'cj-hands';
        seat.hands.forEach((hand, k) => {
          const box = document.createElement('div');
          box.className = `cj-hand${seat.hands.length > 1 && s.active === i && s.activeHand === k && s.phase === 'playing' ? ' on' : ''}`;
          box.append(cardsEl(hand.cards));
          const line = document.createElement('small');
          line.textContent = [seat.hands.length > 1 ? `$${hand.bet}` : hand.bet || seat.bet ? `$${hand.bet || seat.bet}` : seat.state === 'bet' ? 'practice' : '', totalText(hand.cards), hand.doubled ? 'doubled' : '', OUTCOME_TEXT[hand.outcome] ?? '', hand.payout ? `+$${hand.payout}` : ''].filter(Boolean).join(' · ');
          box.append(line);
          row.append(box);
        });
        if (seat.hands.length === 0) {
          const line = document.createElement('small');
          line.textContent = seat.state === 'bet' ? (seat.bet ? `$${seat.bet}` : 'practice') : '';
          row.append(line);
        }
        col.append(row);
        if (seat.insurance) {
          const ins = document.createElement('small');
          ins.textContent = `Insurance $${seat.insurance}`;
          col.append(ins);
        }
      }
      seats.append(col);
    });

    const controls = document.createElement('div');
    controls.className = 'cj-controls';
    if (me >= 0) {
      const mine = s.seats[me]!;
      const legal = legalMoves(s, me, mine);
      const hand = mine.hands[s.activeHand];
      const cost = hand?.bet ?? 0;
      if (s.phase === 'betting') {
        const previous = mine.state === 'bet' ? mine.bet : 0;
        for (const stake of STAKES) controls.append(this.button(stake ? `$${stake}` : 'Practice', () => this.send(CasinoActionCode.Bet, stake), { disabled: stake - previous > s.you.cash, alt: mine.state === 'bet' && mine.bet === stake }));
      } else if (legal.insurance > 0 || (s.phase === 'insurance' && mine.insuranceOpen)) {
        controls.append(
          this.button(legal.evenMoney ? `Even money $${legal.insurance}` : `Insurance $${legal.insurance}`, () => this.send(CasinoActionCode.Insurance, 0), { disabled: legal.insurance > s.you.cash }),
          this.button('No thanks', () => this.send(CasinoActionCode.DeclineInsurance, 0), { alt: true }),
        );
      } else if (legal.turn) {
        controls.append(this.button(`Hit${keyTag('H', this.touch)}`, () => this.send(CasinoActionCode.Hit, 0)), this.button(`Stand${keyTag('S', this.touch)}`, () => this.send(CasinoActionCode.Stand, 0)));
        if (legal.double) controls.append(this.button(`Double${keyTag('D', this.touch)}`, () => this.send(CasinoActionCode.Double, 0), { disabled: cost > s.you.cash }));
        if (legal.split) controls.append(this.button(`Split${keyTag('V', this.touch)}`, () => this.send(CasinoActionCode.Split, 0), { disabled: cost > s.you.cash }));
        if (legal.surrender) controls.append(this.button(`Surrender${keyTag('B', this.touch)}`, () => this.send(CasinoActionCode.Surrender, 0), { alt: true }));
      }
      controls.append(this.button(`Stand up${keyTag('L', this.touch)}`, () => this.send(CasinoActionCode.Leave, 0), { alt: true }));
      // An optional tip on the way out: never in the way of a decision, and standing up without one is one tap.
      if (s.phase === 'betting' || s.phase === 'result' || s.phase === 'idle') {
        const tips = document.createElement('span');
        tips.className = 'cj-tips';
        tips.append('Tip the dealer & stand up: ');
        for (const amount of TIP_AMOUNTS) tips.append(this.button(`$${amount}`, () => this.tipAndLeave(amount), { disabled: amount > s.you.cash, alt: true }));
        controls.append(tips);
      }
    }

    const msg = document.createElement('div');
    msg.className = 'cj-msg';
    const mine = me >= 0 ? s.seats[me] : undefined;
    msg.textContent = this.notice || (mine && s.phase === 'result' ? resultLine(mine) : me < 0 ? `Walk up to a stool and ${pressHint('use', this.touch)} to sit. Walk to the door at the back to leave.` : '');
    // Seated, the cards are on the felt in front of you: the panel shrinks to the totals and the buttons, out of the view.
    p.classList.toggle('seated', me >= 0);
    if (me >= 0) {
      const totals = document.createElement('div');
      totals.className = 'cj-totals';
      const others = s.seats.filter((seat, i) => i !== me && seat.player !== 0 && seat.hands.some((h) => h.cards.length)).length;
      const own = s.seats[me]!;
      const mineHands = own.hands.filter((h) => h.cards.length);
      const split = mineHands.length > 1;
      totals.textContent = [
        s.dealer.length ? `Dealer ${totalText(s.dealer)}` : '',
        !split && mineHands[0] ? `You ${totalText(mineHands[0].cards)}${mineHands[0].doubled ? ' · doubled' : ''}` : own.state === 'bet' ? (own.bet ? `$${own.bet} bet` : 'practice hand') : '',
        others ? `${others} other ${others === 1 ? 'hand' : 'hands'}` : '',
      ].filter(Boolean).join('   ·   ');
      if (!msg.textContent) msg.textContent = `${this.touch ? 'Drag to look around the table.' : 'Drag to look around · H hit · S stand · D double · V split · B surrender · L stand up.'} Dealer stands on all 17s · Blackjack pays 3:2 · Insurance 2:1.`;
      p.append(top, totals);
      if (split) {
        // Side by side, the hand in play lit gold.
        const row = document.createElement('div');
        row.className = 'cj-hands mine';
        own.hands.forEach((hand: HandWire, k) => {
          const box = document.createElement('div');
          box.className = `cj-hand${s.active === me && s.activeHand === k && s.phase === 'playing' ? ' on' : ''}`;
          box.textContent = [`Hand ${k + 1}`, totalText(hand.cards), `$${hand.bet}`, hand.doubled ? 'doubled' : '', OUTCOME_TEXT[hand.outcome] ?? ''].filter(Boolean).join(' · ');
          row.append(box);
        });
        p.append(row);
      }
      p.append(controls, msg);
    } else p.append(top, dealer, seats, controls, msg);
  }
}

const pocketClass = (n: number): string => (n === 0 ? 'g' : isRedPocket(n) ? 'r' : 'b');

function resultLine(seat: SeatWire): string {
  const text = OUTCOME_TEXT[seat.outcome] ?? '';
  if (!text) return '';
  const stake = seat.hands.reduce((n, h) => n + h.bet, 0) + seat.insurance;
  const parts = seat.hands.length > 1 ? `${seat.hands.length} hands · ` : '';
  if (stake === 0) return `${parts}${text} · practice hand`;
  const net = seat.payout - stake;
  return seat.payout ? `${parts}${text} · $${seat.payout} returned${net > 0 ? ` (+$${net})` : net < 0 ? ` (−$${-net})` : ''}` : `${parts}${text} · wager lost`;
}
