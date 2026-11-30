import {
  ballInHand,
  BALL_RADIUS,
  CHARGE_RATE,
  COURT,
  CourtPhase,
  flightOver,
  JOIN_PAD,
  onCourt,
  ResultFlag,
  shotWindow,
  SIDES,
  startFlight,
  stepFlight,
  TICK_DT,
  type Ball,
  type Contact,
  type CourtStateMessage,
  type Flight,
} from '@game/shared';

/** How far off the court (m) the scoreboard shows. */
const WATCH_RADIUS = 34;

/** Where someone is drawn: their position and heading. */
export interface Pose {
  x: number;
  y: number;
  z: number;
  yaw: number;
}

/** How high the ball is lifted for a shot (0 at the chest, 1 at the set point over the head), from the charge. */
export const liftFor = (charge: number): number => Math.min(1, charge / 0.35);

/** Where a holder's ball sits with `lift`: at the chest, rising to just above the forehead as the shot charges. */
export function heldBall(p: Pose, lift: number): { x: number; y: number; z: number } {
  const b = ballInHand(p.x, p.y, p.z, p.yaw);
  // Closer in than the server's launch point (which only matters once the ball leaves the hands).
  const forward = 0.3 - lift * 0.06;
  return { x: p.x - forward * Math.sin(p.yaw), y: b.y + lift * 0.62, z: p.z - forward * Math.cos(p.yaw) };
}

/** What the court tells the player at (x, z): the prompt to join or leave, or nothing. Pure, for tests. */
export function courtPrompt(state: CourtStateMessage | null, me: number, x: number, z: number, onFoot: boolean, touch: boolean): string | null {
  if (!state || !onFoot) return null;
  const playing = state.players.includes(me);
  if (playing) return touch ? 'Hold SHOOT, let go in the gold · LEAVE to stop' : 'Hold click, let go in the gold · E to leave';
  if (!onCourt(x, z, JOIN_PAD) || !state.players.includes(0)) return null;
  return touch ? 'Tap PLAY for pickup basketball' : 'Press E to play pickup basketball';
}

/** The toasts a new court state brings: a shot's result, a steal, a final score. */
export function courtNews(prev: CourtStateMessage | null, next: CourtStateMessage, me: number): string[] {
  const out: string[] = [];
  const mine = next.players.indexOf(me);
  const sideName = (s: number): string => (next.players[s] === me ? 'You' : next.players[s] ? SIDES[s]!.name : SIDES[s]!.regular);
  if (next.result && next.result.serial !== prev?.result?.serial && mine >= 0) {
    const r = next.result;
    const shooter = prev?.shot?.serial === r.serial ? prev.shot : next.shot?.serial === r.serial ? next.shot : null;
    const side = shooter?.side ?? -1;
    if (side === mine) {
      if (r.flags & ResultFlag.Made) out.push(`${shooter?.timing ?? 'Good'} · +${r.points}${r.flags & ResultFlag.Bonus ? ' (hot)' : ''}`);
      else out.push(shooter?.timing === 'Perfect' ? 'Rimmed out' : `${shooter?.timing ?? 'Missed'} · no good`);
      if (r.flags & ResultFlag.Heated) out.push('Heating up! Makes are worth a bonus point');
      if (r.flags & ResultFlag.Cooled) out.push('Cooled off');
    }
  }
  if (next.steal && next.steal.serial !== prev?.steal?.serial && prev && mine >= 0) out.push(next.steal.side === mine ? 'Steal!' : `${sideName(next.steal.side)} stole it`);
  if (next.final && next.final.serial !== prev?.final?.serial && prev && mine >= 0) {
    const f = next.final;
    const score = `${f.scores[f.winner]}–${f.scores[1 - f.winner]}`;
    out.push(f.winner === mine ? `You win ${score}${f.prize ? ` · +$${f.prize}` : ''}` : `${sideName(f.winner)} wins ${score}`);
  }
  return out;
}

const CSS = `
.hp{position:fixed;inset:0;z-index:27;pointer-events:none;font:700 13px system-ui,sans-serif;color:#f4f6f2;text-shadow:0 1px 2px rgba(0,0,0,.65)}
.hp-board{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 10px);transform:translateX(-50%);display:none;gap:10px;align-items:center;background:rgba(8,14,16,.72);border-radius:999px;padding:6px 14px;letter-spacing:.04em;white-space:nowrap}
.hp-side{display:flex;gap:6px;align-items:center}
.hp-score{font-size:17px;min-width:20px;text-align:center}
.hp-ball{width:8px;height:8px;border-radius:50%;background:#e7762e;visibility:hidden}
.hp-hot{color:#ffb04a;font-size:11px;display:none}
.hp-meter{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 150px);transform:translateX(-50%);width:min(260px,60vw);height:14px;border-radius:7px;background:rgba(8,14,16,.7);border:1px solid rgba(255,255,255,.35);display:none;overflow:hidden}
.hp-gold{position:absolute;top:0;bottom:0;background:rgba(244,196,72,.85)}
.hp-fill{position:absolute;left:0;top:0;bottom:0;background:#f4f6f2;opacity:.85}
.hp-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 172px);transform:translateX(-50%);background:rgba(8,14,16,.7);border-radius:999px;padding:6px 14px;display:none;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;font-weight:600}
.hp-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 52px);transform:translateX(-50%);background:rgba(8,14,16,.8);border-radius:10px;padding:6px 14px;display:none;font-size:15px;white-space:nowrap}
`;

/**
 * The client side of Harbor Key basketball: draws the ball where the server says (in the holder's hands, or replaying
 * a shot's flight with the shared physics), plays the ball's sounds, and shows the scoreboard, the shot meter, the
 * join prompt and toasts. Plain DOM; the meter's charge is predicted from our own Fire presses, so it moves at once.
 */
export class Hoops {
  latest: CourtStateMessage | null = null;
  /** Our own charge, counted from the Fire samples we send (the server counts the same ones). */
  localCharge = 0;
  private flight: Flight | null = null;
  private flightSerial = -1;
  private flightTick = 0;
  /** Fixed steps the flight has been advanced, and the ball before the latest one (frames blend between them). */
  private steps = 0;
  private before: Ball = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 };
  private toastUntil = 0;
  private readonly queue: string[] = [];
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly board = document.createElement('div');
  private readonly scores: HTMLElement[] = [];
  private readonly marks: HTMLElement[] = [];
  private readonly hots: HTMLElement[] = [];
  private readonly meter = document.createElement('div');
  private readonly gold = document.createElement('div');
  private readonly fill = document.createElement('div');
  private readonly promptEl = document.createElement('div');
  private readonly toastEl = document.createElement('div');
  /** The prompt on screen, for tests. */
  prompting: string | null = null;
  /** The toast on screen, for tests. */
  toast: string | null = null;

  constructor(
    private readonly touch: boolean,
    private readonly sound: (contact: Contact, at: Ball) => void,
  ) {
    this.style.textContent = CSS;
    this.root.className = 'hp';
    this.board.className = 'hp-board';
    for (const side of [0, 1]) {
      const wrap = document.createElement('div');
      wrap.className = 'hp-side';
      const name = document.createElement('span');
      name.textContent = SIDES[side]!.name.toUpperCase();
      name.style.color = SIDES[side]!.color;
      const score = document.createElement('span');
      score.className = 'hp-score';
      score.textContent = '0';
      const mark = document.createElement('span');
      mark.className = 'hp-ball';
      const hot = document.createElement('span');
      hot.className = 'hp-hot';
      hot.textContent = 'HOT';
      if (side === 0) wrap.append(mark, name, hot, score);
      else wrap.append(score, hot, name, mark);
      this.scores.push(score);
      this.marks.push(mark);
      this.hots.push(hot);
      this.board.append(wrap);
      if (side === 0) {
        const dot = document.createElement('span');
        dot.textContent = '·';
        this.board.append(dot);
      }
    }
    this.meter.className = 'hp-meter';
    this.gold.className = 'hp-gold';
    this.fill.className = 'hp-fill';
    this.meter.append(this.gold, this.fill);
    this.promptEl.className = 'hp-prompt';
    this.toastEl.className = 'hp-toast';
    this.root.append(this.board, this.meter, this.promptEl, this.toastEl);
    document.head.append(this.style);
    document.body.append(this.root);
  }

  /** A court state from the server. */
  update(state: CourtStateMessage, me: number): void {
    this.queue.push(...courtNews(this.latest, state, me));
    this.latest = state;
    if (state.shot && state.shot.serial !== this.flightSerial) {
      this.flightSerial = state.shot.serial;
      this.flight = startFlight(state.shot);
      this.flightTick = state.shot.tick;
      this.steps = 0;
      this.before = { ...this.flight.ball };
    }
  }

  isPlaying(me: number): boolean {
    return !!this.latest && me !== 0 && this.latest.players.includes(me);
  }

  /** True while it's our ball to shoot. */
  myShot(me: number): boolean {
    const s = this.latest;
    return !!s && s.phase === CourtPhase.Held && me !== 0 && s.players[s.turn] === me;
  }

  /** One input sample: count our own charge the way the server does. */
  sample(me: number, fire: boolean): void {
    if (this.myShot(me) && fire) this.localCharge = Math.min(1, this.localCharge + CHARGE_RATE * TICK_DT);
    else this.localCharge = 0;
  }

  /**
   * Where to draw the ball at `renderTick` (fractional server ticks, as everything else is drawn), given where its
   * holder is drawn. A shot replays from its launch with the shared stepFlight until the play is over, exactly as the
   * server ran it, then the ball goes to whoever has it next.
   */
  ballAt(renderTick: number, me: number, holderPose: (id: number) => Pose | null): { x: number; y: number; z: number; spin: number } | null {
    const s = this.latest;
    if (!s) return null;
    const f = this.flight;
    if (f && !flightOver(f)) {
      const age = (renderTick - this.flightTick) * TICK_DT;
      if (age >= 0) {
        const target = Math.floor(age / TICK_DT);
        // A long stall (tab in the background) skips the rest of the play rather than replaying it all.
        while (this.steps < target && !flightOver(f) && this.steps < 600) {
          this.before = { ...f.ball };
          for (const c of stepFlight(f, TICK_DT)) this.sound(c, f.ball);
          this.steps++;
        }
        if (!flightOver(f)) {
          const k = Math.max(0, Math.min(1, age / TICK_DT - this.steps + 1));
          const b = f.ball;
          const a = this.before;
          return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k, spin: age * 9 };
        }
      } else if (s.phase === CourtPhase.Flight) {
        // The release hasn't reached our drawn time yet: keep it in the shooter's hands, up at the set point.
        const p = holderPose(s.players[s.shot?.side ?? s.turn] || s.regulars[s.shot?.side ?? s.turn]!);
        if (p) return { ...heldBall(p, 1), spin: 0 };
      }
    }
    if (s.phase === CourtPhase.Held && s.holder) {
      const p = holderPose(s.holder);
      const charge = s.holder === me ? this.localCharge : s.charge;
      if (p) return { ...heldBall(p, liftFor(charge)), spin: 0 };
    }
    if (s.phase === CourtPhase.Final || !s.holder) return { x: COURT.x, y: COURT.y + BALL_RADIUS, z: COURT.z, spin: 0 };
    return null;
  }

  /** Per frame: the scoreboard and meter (unless another court's board is showing), the prompt where we stand, and the next toast. */
  frame(me: number, x: number, z: number, onFoot: boolean, now: number, show = true): void {
    const s = this.latest;
    const near = !!s && show && Math.hypot(x - COURT.x, z - COURT.z) < WATCH_RADIUS;
    this.board.style.display = near ? 'flex' : 'none';
    if (s && near) {
      for (const side of [0, 1]) {
        const text = String(s.scores[side]);
        if (this.scores[side]!.textContent !== text) this.scores[side]!.textContent = text;
        this.marks[side]!.style.visibility = s.phase === CourtPhase.Held && s.turn === side ? 'visible' : 'hidden';
        this.hots[side]!.style.display = s.streaks[side]! >= 3 ? 'inline' : 'none';
      }
    }
    const mine = this.myShot(me);
    this.meter.style.display = mine ? 'block' : 'none';
    if (mine) {
      const w = shotWindow(x, z);
      this.gold.style.left = `${(w.center - w.halfWidth) * 100}%`;
      this.gold.style.width = `${w.halfWidth * 200}%`;
      this.fill.style.width = `${this.localCharge * 100}%`;
    }
    this.prompting = courtPrompt(s, me, x, z, onFoot, this.touch);
    this.promptEl.style.display = this.prompting ? 'block' : 'none';
    if (this.prompting && this.promptEl.textContent !== this.prompting) this.promptEl.textContent = this.prompting;
    if (now >= this.toastUntil) {
      const next = this.queue.shift() ?? null;
      this.toast = next;
      this.toastEl.style.display = next ? 'block' : 'none';
      if (next) {
        this.toastEl.textContent = next;
        this.toastUntil = now + 1800;
      }
    }
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
