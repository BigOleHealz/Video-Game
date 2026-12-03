import {
  atVolleyCourt,
  canServe,
  courtSide,
  gamePoint,
  rallyContact,
  sampleFlight,
  sideSign,
  slotSide,
  SPIKE_WINDUP,
  VOLLEY_BALL_RADIUS,
  VOLLEY_COURT as C,
  VOLLEY_TEAMS,
  VolleyPhase,
  type VolleyShot,
  type VolleyStateMessage,
} from '@game/shared';
import type { Pose } from './hoops';
import { control, pressHint } from './input-hints';

/** How far from the court (m) the scoreboard shows. */
export const VOLLEY_WATCH_RADIUS = 24;
const JOIN_MARGIN = 1.65;

export type VolleySound = 'hit' | 'spike' | 'land';

/** What the court tells the player standing at (x, y, z): the prompt to join or leave, or nothing. Pure, for tests. */
export function volleyPrompt(s: VolleyStateMessage | null, me: number, x: number, y: number, z: number, onFoot: boolean, touch: boolean): string | null {
  if (!s || !onFoot) return null;
  if (s.players.includes(me as never)) return `${control('fire', touch, 'HIT')} to serve and play the ball · ${control('leave', touch, 'LEAVE')} to stop`;
  if (!atVolleyCourt(x, y, z, JOIN_MARGIN) || !s.players.includes(0 as never)) return null;
  return `${pressHint('use', touch, 'PLAY')} to play beach volleyball`;
}

/**
 * The line under the scoreboard for a player in the game at (x, y, z) at `tick`: whose serve, what to do now, or
 * where the rally stands. Pure, for tests.
 */
export function volleyStatus(s: VolleyStateMessage, me: number, x: number, y: number, z: number, tick: number): string {
  const slot = s.players.indexOf(me as never);
  const side = slot >= 0 ? slotSide(slot) : -1;
  const team = (t: number): string => VOLLEY_TEAMS[t]!.name;
  let line: string;
  if (s.phase === VolleyPhase.Interrupted) return 'Waiting for players to return';
  if (s.phase === VolleyPhase.Game && s.final) {
    const f = s.final;
    const score = `${f.scores[f.winner]}–${f.scores[1 - f.winner]}`;
    return f.winner === side ? `You win ${score}${f.prize ? ` · +$${f.prize}` : ''}` : `${team(f.winner)} wins ${score}`;
  }
  if (s.phase === VolleyPhase.Point && s.point) {
    const p = s.point;
    return `${p.callout ? `${p.callout}! ` : ''}${p.reason} · Point ${team(p.winner)}`;
  }
  if (s.phase === VolleyPhase.Serve) {
    if (slot < 0) line = `${team(slotSide(s.server))} to serve`;
    else if (s.server !== slot) line = slotSide(s.server) === side ? 'Teammate serving' : 'Other team serving';
    else {
      const left = Math.max(0, Math.ceil((s.until - tick) / 30));
      line = canServe(slot, x, y, z) ? `Your serve · ${left}s` : `Step behind your back line to serve · ${left}s`;
    }
    const gp = gamePoint(s.scores);
    return gp >= 0 ? `Game point ${team(gp)} · ${line}` : line;
  }
  const f = s.flight;
  if (!f) return 'First to 11 · Win by 2';
  if (slot >= 0 && slotSide(f.slot) !== side) {
    if (s.windup?.slot === slot && tick < s.windup.tick + SPIKE_WINDUP) line = 'Jumping for the spike';
    else {
      const contact = rallyContact(side, x, y, z, f, tick);
      const action = contact ? { return: 'Return', dig: 'Dig', spike: 'Spike' }[contact.kind] : null;
      line = action ? `${action} now` : courtSide(z) !== side ? 'Back to your half' : 'Watch the landing marker';
    }
  } else line = slot >= 0 ? 'Ball across the net' : 'Rally';
  return s.hits >= 3 ? `${line} · ${s.hits} touches` : line;
}

/** The toasts a new court state brings a player in the game: each point and the final score. */
export function volleyNews(prev: VolleyStateMessage | null, next: VolleyStateMessage, me: number): string[] {
  const out: string[] = [];
  const slot = next.players.indexOf(me as never);
  if (slot < 0 || !prev) return out;
  const side = slotSide(slot);
  const p = next.point;
  if (p && p.serial !== prev.point?.serial && next.phase !== VolleyPhase.Game) {
    const ours = p.winner === side;
    if (p.callout === 'Long rally') out.push(`Long rally · ${p.touches} touches`);
    else if (p.callout) out.push(ours ? `${p.callout}!` : `${VOLLEY_TEAMS[p.winner]!.name} ${p.callout.toLowerCase()}`);
    else out.push(ours ? `Point · ${p.reason}` : `${p.reason} · point ${VOLLEY_TEAMS[p.winner]!.name}`);
  }
  const f = next.final;
  if (f && f.serial !== prev.final?.serial) {
    const score = `${f.scores[f.winner]}–${f.scores[1 - f.winner]}`;
    out.push(f.winner === side ? `You win ${score}${f.prize ? ` · +$${f.prize}` : ''}` : `${VOLLEY_TEAMS[f.winner]!.name} wins ${score}`);
  }
  return out;
}

/** Where a server holds the ball before tossing it: in front, at the chest. */
export function servingBall(p: Pose): { x: number; y: number; z: number } {
  return { x: p.x - 0.32 * Math.sin(p.yaw), y: p.y + 1.15, z: p.z - 0.32 * Math.cos(p.yaw) };
}

const CSS = `
.vb{position:fixed;inset:0;z-index:27;pointer-events:none;font:700 13px system-ui,sans-serif;color:#f4f6f2;text-shadow:0 1px 2px rgba(0,0,0,.65)}
.vb-board{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 10px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:3px}
.vb-score{display:flex;gap:10px;align-items:center;background:rgba(8,14,16,.72);border-radius:999px;padding:6px 14px;letter-spacing:.04em;white-space:nowrap}
.vb-side{display:flex;gap:6px;align-items:center}
.vb-num{font-size:17px;min-width:20px;text-align:center}
.vb-serve{width:8px;height:8px;border-radius:50%;background:#f4c431;visibility:hidden}
.vb-detail{background:rgba(8,14,16,.6);border-radius:999px;padding:3px 12px;font-weight:600;font-size:12px;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis}
.vb-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 172px);transform:translateX(-50%);background:rgba(8,14,16,.7);border-radius:999px;padding:6px 14px;display:none;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;font-weight:600}
.vb-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 74px);transform:translateX(-50%);background:rgba(8,14,16,.8);border-radius:10px;padding:6px 14px;display:none;font-size:15px;white-space:nowrap}
`;

/**
 * The client side of Harbor Key beach volleyball: draws the ball the server is judging (each flight is a pure
 * function of the tick, so it samples the same parabola at the render tick), its landing marker, sounds, the
 * scoreboard with what to do now, the join prompt and toasts. Plain DOM.
 */
export class Volley {
  latest: VolleyStateMessage | null = null;
  /** The flight before the latest, still drawn until the render tick reaches the new one's start. */
  private previous: VolleyShot | null = null;
  private current: VolleyShot | null = null;
  /** The server tick the latest point was first seen at, and its serial. */
  private pointTick = 0;
  private pointSerial = -1;
  private heard = -1;
  private landed = -1;
  private toastUntil = 0;
  private readonly queue: string[] = [];
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly board = document.createElement('div');
  private readonly nums: HTMLElement[] = [];
  private readonly serves: HTMLElement[] = [];
  private readonly detailEl = document.createElement('div');
  private readonly promptEl = document.createElement('div');
  private readonly toastEl = document.createElement('div');
  /** What's on screen, for tests. */
  prompting: string | null = null;
  detail: string | null = null;
  toast: string | null = null;

  constructor(
    private readonly touch: boolean,
    private readonly sound: (kind: VolleySound, at: { x: number; y: number; z: number }) => void,
  ) {
    this.style.textContent = CSS;
    this.root.className = 'vb';
    this.board.className = 'vb-board';
    const score = document.createElement('div');
    score.className = 'vb-score';
    for (const side of [0, 1]) {
      const wrap = document.createElement('div');
      wrap.className = 'vb-side';
      const name = document.createElement('span');
      name.textContent = VOLLEY_TEAMS[side]!.name.toUpperCase();
      name.style.color = VOLLEY_TEAMS[side]!.color;
      const num = document.createElement('span');
      num.className = 'vb-num';
      num.textContent = '0';
      const serve = document.createElement('span');
      serve.className = 'vb-serve';
      if (side === 0) wrap.append(serve, name, num);
      else wrap.append(num, name, serve);
      this.nums.push(num);
      this.serves.push(serve);
      score.append(wrap);
      if (side === 0) {
        const dot = document.createElement('span');
        dot.textContent = '·';
        score.append(dot);
      }
    }
    this.detailEl.className = 'vb-detail';
    this.board.append(score, this.detailEl);
    this.promptEl.className = 'vb-prompt';
    this.toastEl.className = 'vb-toast';
    this.root.append(this.board, this.promptEl, this.toastEl);
    document.head.append(this.style);
    document.body.append(this.root);
  }

  /** A court state from the server. */
  update(state: VolleyStateMessage, me: number): void {
    this.queue.push(...volleyNews(this.latest, state, me));
    this.latest = state;
    if (state.flight && state.flight.serial !== this.current?.serial) {
      this.previous = this.current;
      this.current = state.flight;
    }
    if (state.point && state.point.serial !== this.pointSerial) {
      this.pointSerial = state.point.serial;
      this.pointTick = state.tick;
    }
  }

  isPlaying(me: number): boolean {
    return !!this.latest && me !== 0 && this.latest.players.includes(me as never);
  }

  /** True while it's our serve. */
  myServe(me: number): boolean {
    const s = this.latest;
    return !!s && s.phase === VolleyPhase.Serve && me !== 0 && s.players[s.server] === me;
  }

  /** Who is serving or hit last (a player or athlete id), for poses. */
  private idOf(slot: number): number {
    const s = this.latest!;
    return s.players[slot] || s.athletes[slot]!;
  }

  /**
   * The arm pose for a player in the game at `renderTick`: -1 hands down, 0 holding the ball to serve, 1 arms up (a
   * set, a spike's jump). Null for someone not in it.
   */
  poseFor(id: number, renderTick: number): number | null {
    const s = this.latest;
    if (!s || !s.players.includes(id as never)) return null;
    const slot = s.players.indexOf(id as never);
    if (s.phase === VolleyPhase.Serve && s.server === slot) return 0;
    if (s.windup?.slot === slot && renderTick >= s.windup.tick && renderTick < s.windup.tick + SPIKE_WINDUP + 4) return 1;
    const f = this.flightAt(renderTick);
    if (f && f.slot === slot && renderTick - f.tick < 9 && f.kind !== 'serve') return f.kind === 'dig' ? 0 : 1;
    return -1;
  }

  private flightAt(renderTick: number): VolleyShot | null {
    const c = this.current;
    if (!c || renderTick >= c.tick) return c;
    // A serve starts a new rally: the one before it is over.
    if (c.kind === 'serve') return null;
    const p = this.previous;
    return p && renderTick >= p.tick ? p : c;
  }

  /** Where to draw the ball at `renderTick` (fractional server ticks), given where people are drawn. */
  ballAt(renderTick: number, poseOf: (id: number) => Pose | null): { x: number; y: number; z: number; spin: number } | null {
    const s = this.latest;
    if (!s) return null;
    const pointed = s.phase === VolleyPhase.Point || s.phase === VolleyPhase.Game;
    const f = this.flightAt(renderTick);
    // In the air: the flight the render tick is in, until a point the server called is reached.
    const live = s.phase === VolleyPhase.Rally || (pointed && renderTick < this.pointTick);
    if (f && live && renderTick >= f.tick) {
      if (f.serial !== this.heard) {
        this.heard = f.serial;
        this.sound(f.kind === 'spike' ? 'spike' : 'hit', { x: f.from[0], y: f.from[1], z: f.from[2] });
      }
      const b = sampleFlight(f, renderTick);
      return { x: b.x, y: b.y, z: b.z, spin: (renderTick - f.tick) * 0.35 };
    }
    if (pointed && s.point) {
      // Where the rally ended, dropping to the sand (off the net tape, or already down).
      const p = s.point;
      const t = Math.max(0, (renderTick - this.pointTick) / 30);
      const y = Math.max(C.y + VOLLEY_BALL_RADIUS, p.y - 4.9 * t * t);
      if (y <= C.y + VOLLEY_BALL_RADIUS + 0.001 && this.landed !== p.serial) {
        this.landed = p.serial;
        this.sound('land', { x: p.x, y, z: p.z });
      }
      return { x: p.x, y, z: p.z, spin: 0 };
    }
    // The serve hasn't reached our drawn time yet: still in the server's hands.
    const c = this.current;
    const serving = s.phase === VolleyPhase.Serve ? s.server : c?.kind === 'serve' && s.phase === VolleyPhase.Rally && renderTick < c.tick ? c.slot : -1;
    if (serving >= 0) {
      const pose = poseOf(this.idOf(serving));
      if (pose) return { ...servingBall(pose), spin: 0 };
    }
    return null;
  }

  /** Where the incoming ball lands, for the marker: only for a player on the receiving side. */
  landing(me: number, renderTick: number): { x: number; z: number } | null {
    const s = this.latest;
    if (!s || s.phase !== VolleyPhase.Rally) return null;
    const slot = s.players.indexOf(me as never);
    const f = this.flightAt(renderTick);
    if (slot < 0 || !f || slotSide(f.slot) === slotSide(slot) || renderTick < f.tick) return null;
    return { x: f.to[0], z: f.to[2] };
  }

  /** Per frame: the scoreboard (shown when `show`), the prompt where we stand, and the next toast. */
  frame(me: number, x: number, y: number, z: number, onFoot: boolean, show: boolean, tick: number, now: number): void {
    const s = this.latest;
    const near = !!s && show;
    this.board.style.display = near ? 'flex' : 'none';
    if (s && near) {
      for (const side of [0, 1]) {
        const text = String(s.scores[side]);
        if (this.nums[side]!.textContent !== text) this.nums[side]!.textContent = text;
        this.serves[side]!.style.visibility = s.phase === VolleyPhase.Serve && slotSide(s.server) === side ? 'visible' : 'hidden';
      }
      this.detail = volleyStatus(s, me, x, y, z, tick);
      if (this.detailEl.textContent !== this.detail) this.detailEl.textContent = this.detail;
    } else this.detail = null;
    this.prompting = volleyPrompt(s, me, x, y, z, onFoot, this.touch);
    // Once playing, the detail line says what to do; the prompt only shows for a moment to explain the controls.
    const showPrompt = !!this.prompting && !(this.isPlaying(me) && s && s.phase !== VolleyPhase.Serve);
    this.promptEl.style.display = showPrompt ? 'block' : 'none';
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

/** The yaw that faces the net from (x, z) on `side`, for tests and the e2e. */
export const netHeading = (side: number): number => (sideSign(side) < 0 ? Math.PI : 0);
