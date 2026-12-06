import {
  ATHLETE_NAMES,
  atVolleyCourt,
  canServe,
  courtSide,
  gamePoint,
  halfOf,
  IDEAL,
  MAX_TOUCHES,
  QUALITY_NAMES,
  sampleFlight,
  SERVE_CHARGE_TICKS,
  SERVE_MAX_TICKS,
  SERVE_SWEET,
  slotSide,
  SPIKE_WINDUP,
  tickAtHeight,
  VOLLEY_BALL_RADIUS,
  VOLLEY_COURT as C,
  VOLLEY_TEAMS,
  VolleyPhase,
  type ShotKind,
  type VolleyShot,
  type VolleyStateMessage,
} from '@game/shared';
import type { Pose } from './hoops';
import type { VolleyPose } from './locomotion';
import type { VolleySoundKind } from './audio/game-audio';
import { control, holdHint, pressHint } from './input-hints';

/** How far from the court (m) the scoreboard shows. */
export const VOLLEY_WATCH_RADIUS = 24;
/** Banners, calls and toasts show only to players in the match or this close to the court. */
export const VOLLEY_ALERT_RADIUS = 10;

/** Whether a player sees the court's alerts: they are playing, or stand courtside. */
export const volleyAlertsVisible = (playing: boolean, distToCourt: number): boolean => playing || distToCourt < VOLLEY_ALERT_RADIUS;
const JOIN_MARGIN = 1.65;

/** What the court tells the player standing at (x, y, z): the prompt to join or leave, or nothing. Pure, for tests. */
export function volleyPrompt(s: VolleyStateMessage | null, me: number, x: number, y: number, z: number, onFoot: boolean, touch: boolean): string | null {
  if (!s || !onFoot) return null;
  if (s.players.includes(me as never)) {
    return `${control('fire', touch, 'HIT')}: bump, set, spike · ${control('reload', touch, 'OVER')}: straight over · ${control('jump', touch)} at the net: block · aim with the camera · ${control('leave', touch, 'LEAVE')} to stop`;
  }
  if (!atVolleyCourt(x, y, z, JOIN_MARGIN) || !s.players.includes(0 as never)) return null;
  return `${pressHint('use', touch, 'PLAY')} to play beach volleyball`;
}

/** The side that has the ball to play: whose half the flight comes down in. */
const sideToPlay = (s: VolleyStateMessage, f: VolleyShot): number => halfOf(courtSide(f.to[2]), s.swapped);
/** Touches `side` has made in this possession. */
const touchesOf = (s: VolleyStateMessage, side: number): number => (s.flight && slotSide(s.flight.slot) === side ? s.touches : 0);

/** The touch the player in `slot` would make next on the ball in the air: its ideal height, and whether it's a spike. */
export function nextTouch(s: VolleyStateMessage, slot: number, y: number): { kind: ShotKind; height: number; tick: number } | null {
  const f = s.flight;
  if (s.phase !== VolleyPhase.Rally || !f) return null;
  const side = slotSide(slot);
  if (sideToPlay(s, f) !== side) return null;
  const touches = touchesOf(s, side);
  if (touches >= MAX_TOUCHES || (f.slot === slot && f.kind !== 'block' && touches > 0)) return null;
  if (touches >= 2) {
    const t = tickAtHeight(f, y + IDEAL.spike);
    if (t !== null && Math.abs(sampleFlight(f, t).z - C.z) <= 2.8) return { kind: 'spike', height: IDEAL.spike, tick: t };
    const shot = tickAtHeight(f, y + IDEAL.shot);
    return shot === null ? null : { kind: 'shot', height: IDEAL.shot, tick: shot };
  }
  const kind: ShotKind = touches === 1 ? 'set' : 'pass';
  const t = tickAtHeight(f, y + (kind === 'set' ? IDEAL.set : IDEAL.pass));
  return t === null ? null : { kind, height: kind === 'set' ? IDEAL.set : IDEAL.pass, tick: t };
}

/**
 * The timing ring for the player in the game at `tick`: where to meet the ball (under it at the ideal height), how
 * many ticks until the press (a spike's press comes SPIKE_WINDUP early, for the jump), and whether they're in reach of
 * that spot. Null when the next touch isn't theirs to make. Pure, for tests.
 */
export function timingCue(s: VolleyStateMessage, me: number, x: number, y: number, z: number, tick: number): { x: number; z: number; left: number; near: boolean; kind: ShotKind } | null {
  const slot = s.players.indexOf(me as never);
  if (slot < 0) return null;
  const next = nextTouch(s, slot, y);
  if (!next) return null;
  const f = s.flight!;
  const press = next.tick - (next.kind === 'spike' ? SPIKE_WINDUP : 0);
  if (tick > press + 6 || tick < f.tick) return null;
  const b = sampleFlight(f, next.tick);
  return { x: b.x, z: b.z, left: press - tick, near: Math.hypot(b.x - x, b.z - z) <= 1.6, kind: next.kind };
}

/**
 * The timing ring, only while the ball we draw (`drawn`, the flight at the render tick) is the one the latest state
 * judges. Each state message decodes its own copy of the flight, so they're matched by serial, not by object.
 */
export function ringFor(s: VolleyStateMessage, drawn: VolleyShot | null, me: number, x: number, y: number, z: number, tick: number): ReturnType<typeof timingCue> {
  if (!s.flight || drawn?.serial !== s.flight.serial) return null;
  return timingCue(s, me, x, y, z, tick);
}

const team = (t: number): string => VOLLEY_TEAMS[t]!.name;

/**
 * The line under the scoreboard for a player in the game at (x, y, z) at `tick`: whose serve, what to do now, or
 * where the rally stands. Pure, for tests.
 */
export function volleyStatus(s: VolleyStateMessage, me: number, x: number, y: number, z: number, tick: number, touch = false): string {
  const slot = s.players.indexOf(me as never);
  const side = slot >= 0 ? slotSide(slot) : -1;
  if (s.phase === VolleyPhase.Interrupted) return 'Waiting for players to return';
  if (s.phase === VolleyPhase.Game && s.final) {
    const f = s.final;
    const score = `${f.scores[f.winner]}–${f.scores[1 - f.winner]}`;
    return f.winner === side ? `You win ${score}${f.prize ? ` · +$${f.prize}` : ''}` : `${team(f.winner)} wins ${score}`;
  }
  // Changing ends: a player on the wrong half is told to walk round.
  const wrongHalf = slot >= 0 && courtSide(z) !== halfOf(side, s.swapped);
  if (s.phase === VolleyPhase.Point && s.point) {
    const p = s.point;
    const call = `${p.callout ? `${p.callout}! ` : ''}${p.reason} · Point ${team(p.winner)}`;
    if (wrongHalf) return 'Change ends · walk round to the other half';
    // Players get the call as a toast: the line says what comes next instead of repeating it.
    if (slot < 0) return call;
    const gp = gamePoint(s.scores);
    const next = p.winner === side ? 'Your point · your side serves' : `Point ${team(p.winner)} · their serve`;
    return gp >= 0 ? `Game point ${team(gp)} · ${next}` : next;
  }
  let line: string;
  if (s.phase === VolleyPhase.Serve) {
    if (wrongHalf) line = 'Change ends · walk round to the other half';
    else if (slot < 0) line = `${team(slotSide(s.server))} to serve`;
    else if (s.server !== slot) line = slotSide(s.server) === side ? 'Partner serving · get to the net to block' : 'Other team serving · get ready to bump';
    else {
      const left = Math.max(0, Math.ceil((s.until - tick) / 30));
      line = canServe(slot, x, y, z, s.swapped) ? `Your serve · ${holdHint('fire', touch, 'SERVE')}, let go in the gold · ${left}s` : `Step behind your back line to serve · ${left}s`;
    }
    const gp = gamePoint(s.scores);
    return gp >= 0 ? `Game point ${team(gp)} · ${line}` : line;
  }
  const f = s.flight;
  if (!f) return 'Rally to 21 · win by 2';
  if (slot < 0) return s.hits >= 3 ? `Rally · ${s.hits} touches` : 'Rally';
  if (wrongHalf) return 'Back to your half';
  if (s.windup?.slot === slot && tick < s.windup.tick + SPIKE_WINDUP) return 'Jumping for the spike';
  const playing = sideToPlay(s, f);
  const touches = touchesOf(s, side);
  if (playing === side) {
    if (touches >= MAX_TOUCHES) line = 'Three touches used';
    else {
      const cue = timingCue(s, me, x, y, z, tick);
      const mine = !!cue;
      const what = cue ? { pass: 'Bump it to your partner', dig: 'Dig it', set: 'Set your partner', spike: 'Spike it!', shot: 'Play it over', free: 'Bump it over', serve: '', block: '' }[cue.kind] : '';
      if (mine && cue) line = cue.left <= 2 && cue.left >= -3 ? `${what} · NOW` : cue.near ? `${what} · ${control('fire', touch, 'HIT')} as the ring closes` : `${what} · get to the ring`;
      else line = touches === 0 ? 'Partner’s ball' : touches === 1 ? 'Partner setting · get ready to attack' : 'Partner attacking';
    }
  } else {
    const theirs = touchesOf(s, 1 - side);
    const atNet = Math.abs(z - C.z) < 1.4;
    if (slotSide(f.slot) === side) line = 'Ball across the net';
    else if (theirs >= 1 && f.kind === 'set') line = atNet ? `They’re attacking · ${control('jump', touch)} to block` : 'They’re attacking · dig it';
    else line = 'Watch the ball';
  }
  return touches > 0 && playing === side ? `${line} · touch ${Math.min(touches + 1, 3)} of 3` : line;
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
    else if (p.callout) out.push(ours ? `${p.callout}!` : `${team(p.winner)} ${p.callout.toLowerCase()}`);
    else out.push(ours ? `Point · ${p.reason}` : `${p.reason} · point ${team(p.winner)}`);
    if (next.swapped !== prev.swapped) out.push('Change ends');
  }
  const f = next.final;
  if (f && f.serial !== prev.final?.serial) {
    const score = `${f.scores[f.winner]}–${f.scores[1 - f.winner]}`;
    out.push(f.winner === side ? `You win ${score}${f.prize ? ` · +$${f.prize}` : ''}` : `${team(f.winner)} wins ${score}`);
  }
  return out;
}

/** The big word over a player's own touch: how well it was timed, and what it was. */
export function touchCall(f: VolleyShot): string {
  if (f.kind === 'block') return 'BLOCK!';
  const name = { serve: 'SERVE', pass: 'BUMP', dig: 'DIG', set: 'SET', spike: 'SPIKE', shot: 'SHOT', free: 'BUMP', block: 'BLOCK' }[f.kind];
  return `${f.dive ? 'DIVE! ' : ''}${QUALITY_NAMES[f.quality].toUpperCase()} ${name}`;
}

/** Where a server holds the ball before tossing it: in front at the chest, rising over the head as the serve charges. */
export function servingBall(p: Pose, charge = 0): { x: number; y: number; z: number } {
  return { x: p.x - 0.32 * Math.sin(p.yaw), y: p.y + 1.15 + Math.min(1, charge) * 1.35, z: p.z - 0.32 * Math.cos(p.yaw) };
}

/** Serve power from input samples held: 0 to 1 over SERVE_CHARGE_TICKS, past 1 (long) to SERVE_MAX_TICKS. */
export const servePower = (samples: number): number => Math.min(SERVE_MAX_TICKS, samples) / SERVE_CHARGE_TICKS;

const POWER_MAX = SERVE_MAX_TICKS / SERVE_CHARGE_TICKS;
const pct = (v: number): string => `${(v / POWER_MAX) * 100}%`;

const CSS = `
.vb{position:fixed;inset:0;z-index:27;pointer-events:none;font:700 13px system-ui,sans-serif;color:#f4f6f2;text-shadow:0 1px 2px rgba(0,0,0,.65)}
.vb-board{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 10px);transform:translateX(-50%);display:none;flex-direction:column;align-items:center;gap:4px}
.vb-score{display:flex;align-items:stretch;background:rgba(8,14,16,.78);border-radius:12px;overflow:hidden;white-space:nowrap;box-shadow:0 2px 10px rgba(0,0,0,.25)}
.vb-team{display:flex;flex-direction:column;justify-content:center;padding:4px 10px;min-width:92px;gap:1px}
.vb-team.r{align-items:flex-end}
.vb-name{font-size:12px;letter-spacing:.12em;display:flex;align-items:center;gap:5px}
.vb-who{font-size:10px;font-weight:600;opacity:.75;letter-spacing:.02em}
.vb-num{font:800 24px/1 system-ui,sans-serif;min-width:34px;display:flex;align-items:center;justify-content:center;padding:0 6px;font-variant-numeric:tabular-nums}
.vb-num.l{border-left:3px solid var(--c)}
.vb-num.r{border-right:3px solid var(--c)}
.vb-serve{width:7px;height:7px;border-radius:50%;background:#f4c431;visibility:hidden;box-shadow:0 0 6px #f4c431}
.vb-pips{display:flex;gap:5px;align-items:center;height:10px}
.vb-pip{width:9px;height:9px;border-radius:50%;border:2px solid rgba(244,246,242,.7)}
.vb-pip.on{background:var(--c);border-color:var(--c)}
.vb-detail{background:rgba(8,14,16,.62);border-radius:999px;padding:3px 12px;font-weight:600;font-size:12px;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis}
.vb-banner{position:absolute;left:50%;top:32%;transform:translate(-50%,-50%);font:900 30px system-ui,sans-serif;letter-spacing:.08em;display:none;white-space:nowrap;text-shadow:0 2px 8px rgba(0,0,0,.6)}
.vb-call{position:absolute;left:50%;top:44%;transform:translate(-50%,-50%);font:900 22px system-ui,sans-serif;letter-spacing:.06em;display:none;white-space:nowrap;text-shadow:0 2px 6px rgba(0,0,0,.7)}
.vb-meter{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 210px);transform:translateX(-50%);width:min(280px,70vw);height:14px;border-radius:7px;background:rgba(8,14,16,.72);display:none;overflow:hidden;border:2px solid rgba(244,246,242,.35)}
.vb-sweet{position:absolute;top:0;bottom:0;background:rgba(244,196,49,.55)}
.vb-long{position:absolute;top:0;bottom:0;right:0;background:rgba(220,70,60,.45)}
.vb-fill{position:absolute;left:0;top:0;bottom:0;background:#f4f6f2;width:0}
.vb-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 172px);transform:translateX(-50%);background:rgba(8,14,16,.7);border-radius:999px;padding:6px 14px;display:none;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;font-weight:600}
.vb-toast{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 92px);transform:translateX(-50%);background:rgba(8,14,16,.8);border-radius:10px;padding:6px 14px;display:none;font-size:15px;white-space:nowrap}
`;

/** What a sound hook gets: a sound and where. */
export type VolleySoundHook = (kind: VolleySoundKind, at: { x: number; y: number; z: number }) => void;

const QUALITY_COLOURS = ['#7cf29a', '#f4f6f2', '#ff9a7a'];

/**
 * The client side of Harbor Key beach volleyball: draws the ball the server is judging (each flight is a pure
 * function of the tick, so it samples the same parabola at the render tick), the timing ring for the player's next
 * touch, the serve power meter (counted from our own Fire samples, as the server counts them), sounds and the
 * crowd, the scoreboard (teams, who's on them, the serve and the touches used) with what to do now, the join prompt,
 * the call on each of our touches and toasts. Plain DOM.
 */
/** Seconds into each `-volley` clip where the hands meet the ball (from tools/rig's hand-height pass over the takes). */
export const VOLLEY_CONTACT = { block: 0.35, dig: 0.24, spike: 1.05, serve: 0.95 } as const;
/** The clips' lengths (s), as assets/animations/rocketbox/*-volley.json has them. */
export const VOLLEY_CLIP_LENGTH = { block: 1.1667, dig: 0.3333, spike: 2.0, serve: 1.8 } as const;
/**
 * The dig is the last third of a second of CMU's run-and-dive, the launch onto the hands (the take rolls over after
 * it): the body stretches out through it after the touch, stays down a moment and hands back (s).
 */
export const DIG_HOLD = 0.35;
export const DIG_FADE = 0.3;

/**
 * Volley.motionFor's rule, given the flight drawn at `renderTick` and the newest one the server has sent (a serve is
 * known a few ticks before it is drawn).
 */
export function volleyMotion(s: VolleyStateMessage, f: VolleyShot | null, newest: VolleyShot | null, id: number, renderTick: number): VolleyPose | null | undefined {
  if (!id) return undefined;
  let slot = s.players.indexOf(id as never);
  if (slot < 0) slot = s.athletes.indexOf(id as never);
  if (slot < 0) return undefined;
  const at = (clip: VolleyPose['clip'], since: number): VolleyPose | null => {
    const time = since / 30 + VOLLEY_CONTACT[clip];
    return time >= 0 && time < VOLLEY_CLIP_LENGTH[clip] ? { clip, time } : null;
  };
  const dig = (t: number): VolleyPose | null =>
    t < DIG_HOLD + DIG_FADE
      ? { clip: 'dig', time: Math.min(VOLLEY_CLIP_LENGTH.dig, VOLLEY_CONTACT.dig + t * 0.3), weight: t < DIG_HOLD ? 1 : 1 - (t - DIG_HOLD) / DIG_FADE }
      : null;
  if (f && f.slot === slot && renderTick >= f.tick) {
    const since = renderTick - f.tick;
    const move =
      f.kind === 'spike' || f.kind === 'shot' ? at('spike', since)
      : f.kind === 'block' ? at('block', since)
      : f.kind === 'serve' ? at('serve', since)
      : f.dive ? dig(since / 30)
      : null;
    if (move) return move;
  }
  // Jumping for a spike: the clip's run-up and take-off, so its reach meets the ball SPIKE_WINDUP ticks on.
  if (s.windup?.slot === slot && renderTick >= s.windup.tick) return at('spike', renderTick - s.windup.tick - SPIKE_WINDUP);
  // About to serve: the toss and swing lead into the contact.
  if (newest && newest.kind === 'serve' && newest.slot === slot && renderTick < newest.tick) return at('serve', renderTick - newest.tick);
  return null;
}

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
  private called = -1;
  private toastUntil = 0;
  private callUntil = 0;
  private bannerUntil = 0;
  private readonly queue: string[] = [];
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly board = document.createElement('div');
  private readonly nums: HTMLElement[] = [];
  private readonly whos: HTMLElement[] = [];
  private readonly serves: HTMLElement[] = [];
  private readonly pips = document.createElement('div');
  private readonly pipEls: HTMLElement[] = [];
  private readonly detailEl = document.createElement('div');
  private readonly promptEl = document.createElement('div');
  private readonly toastEl = document.createElement('div');
  private readonly bannerEl = document.createElement('div');
  private readonly callEl = document.createElement('div');
  private readonly meter = document.createElement('div');
  private readonly fill = document.createElement('div');
  /** Fire samples held on our serve, counted as the server counts them (-1 once it's gone, until let go). */
  private held = 0;
  /** What's on screen, for tests. */
  prompting: string | null = null;
  detail: string | null = null;
  toast: string | null = null;
  call: string | null = null;
  banner: string | null = null;
  /** Our serve's power on the meter (0 when not serving). */
  charge = 0;
  /** Sand kicked up (a dive, the ball landing) since the view last took them. */
  readonly puffs: { x: number; z: number; size: number }[] = [];

  constructor(
    private readonly touch: boolean,
    private readonly sound: VolleySoundHook,
  ) {
    this.style.textContent = CSS;
    this.root.className = 'vb';
    this.board.className = 'vb-board';
    const score = document.createElement('div');
    score.className = 'vb-score';
    for (const side of [0, 1]) {
      const t = VOLLEY_TEAMS[side]!;
      const box = document.createElement('div');
      box.className = `vb-team${side ? ' r' : ''}`;
      const name = document.createElement('div');
      name.className = 'vb-name';
      const label = document.createElement('span');
      label.textContent = t.name.toUpperCase();
      label.style.color = t.color;
      const serve = document.createElement('span');
      serve.className = 'vb-serve';
      if (side === 0) name.append(serve, label);
      else name.append(label, serve);
      const who = document.createElement('div');
      who.className = 'vb-who';
      box.append(name, who);
      const num = document.createElement('div');
      num.className = `vb-num ${side ? 'r' : 'l'}`;
      num.style.setProperty('--c', t.color);
      num.textContent = '0';
      if (side === 0) score.append(box, num);
      else score.append(num, box);
      this.nums.push(num);
      this.whos.push(who);
      this.serves.push(serve);
    }
    this.pips.className = 'vb-pips';
    for (let i = 0; i < MAX_TOUCHES; i++) {
      const pip = document.createElement('span');
      pip.className = 'vb-pip';
      this.pips.append(pip);
      this.pipEls.push(pip);
    }
    this.detailEl.className = 'vb-detail';
    this.board.append(score, this.pips, this.detailEl);
    this.promptEl.className = 'vb-prompt';
    this.toastEl.className = 'vb-toast';
    this.bannerEl.className = 'vb-banner';
    this.callEl.className = 'vb-call';
    this.meter.className = 'vb-meter';
    const sweet = document.createElement('div');
    sweet.className = 'vb-sweet';
    sweet.style.left = pct(SERVE_SWEET[0]);
    sweet.style.width = pct(SERVE_SWEET[1] - SERVE_SWEET[0]);
    const long = document.createElement('div');
    long.className = 'vb-long';
    long.style.width = pct(POWER_MAX - 1);
    this.fill.className = 'vb-fill';
    this.meter.append(sweet, long, this.fill);
    this.root.append(this.board, this.promptEl, this.toastEl, this.bannerEl, this.callEl, this.meter);
    document.head.append(this.style);
    document.body.append(this.root);
  }

  /** A court state from the server. */
  update(state: VolleyStateMessage, me: number): void {
    const prev = this.latest;
    this.queue.push(...volleyNews(prev, state, me));
    this.latest = state;
    if (state.flight && state.flight.serial !== this.current?.serial) {
      this.previous = this.current;
      this.current = state.flight;
    }
    if (state.point && state.point.serial !== this.pointSerial) {
      this.pointSerial = state.point.serial;
      this.pointTick = state.tick;
      // The whistle, and the crowd: all of them for a big moment.
      const p = state.point;
      if (prev) {
        const at = { x: C.x, y: 1.5, z: C.z };
        this.sound(state.phase === VolleyPhase.Game ? 'final' : 'whistle', at);
        this.sound(p.callout || state.phase === VolleyPhase.Game ? 'cheer' : 'clap', { x: C.x - 7, y: 1.5, z: C.z });
        const gp = gamePoint(state.scores);
        if (state.swapped !== prev.swapped && state.phase === VolleyPhase.Point) this.showBanner('CHANGE ENDS', 2600);
        else if (gp >= 0 && state.phase === VolleyPhase.Point) this.showBanner(`GAME POINT ${team(gp).toUpperCase()}`, 1800);
      }
    }
    if (state.phase !== VolleyPhase.Serve || state.players[state.server] !== me) this.held = 0;
  }

  private showBanner(text: string, ms: number): void {
    this.banner = text;
    this.bannerEl.textContent = text;
    this.bannerEl.style.display = 'block';
    this.bannerUntil = performance.now() + ms;
  }

  /** One input sample of ours: count the serve's charge the way the server does. */
  sample(me: number, fire: boolean): void {
    if (!this.myServe(me)) {
      this.held = 0;
      return;
    }
    if (this.held < 0) {
      if (!fire) this.held = 0;
      return;
    }
    if (fire) {
      this.held++;
      if (this.held >= SERVE_MAX_TICKS) this.held = -1;
    } else this.held = 0;
  }

  isPlaying(me: number): boolean {
    return !!this.latest && me !== 0 && this.latest.players.includes(me as never);
  }

  /** True while it's our serve. */
  myServe(me: number): boolean {
    const s = this.latest;
    return !!s && s.phase === VolleyPhase.Serve && me !== 0 && s.players[s.server] === me;
  }

  /** Who is in a slot (a player or athlete id). */
  private idOf(slot: number): number {
    const s = this.latest!;
    return s.players[slot] || s.athletes[slot]!;
  }

  /**
   * The arm pose for a player in the game at `renderTick`: -1 hands down, 0 holding the ball low (to serve, a bump),
   * 1 arms up (a set, a spike's jump, a block). Null for someone not in it.
   */
  poseFor(id: number, renderTick: number): number | null {
    const s = this.latest;
    if (!s || !s.players.includes(id as never)) return null;
    const slot = s.players.indexOf(id as never);
    if (s.phase === VolleyPhase.Serve && s.server === slot) return 0;
    if (s.windup?.slot === slot && renderTick >= s.windup.tick && renderTick < s.windup.tick + SPIKE_WINDUP + 4) return 1;
    const f = this.flightAt(renderTick);
    if (f && f.slot === slot && renderTick - f.tick < 9 && f.kind !== 'serve') return f.kind === 'pass' || f.kind === 'dig' || f.kind === 'free' ? 0 : 1;
    return -1;
  }

  /**
   * The whole-body move (the `-volley` clips) for anyone in the game, player or athlete, at `renderTick`: the spike's
   * jump from the windup on, a block at the net, a dive for a dig and the serve, each timed so the clip's contact lands
   * on the tick the ball is hit. Null between moves (a bump or a set is the arms alone, see poseFor); undefined for
   * someone not in the game.
   */
  motionFor(id: number, renderTick: number): VolleyPose | null | undefined {
    return this.latest ? volleyMotion(this.latest, this.flightAt(renderTick), this.current, id, renderTick) : undefined;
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
  ballAt(renderTick: number, poseOf: (id: number) => Pose | null, me = 0): { x: number; y: number; z: number; spin: number } | null {
    const s = this.latest;
    if (!s) return null;
    const pointed = s.phase === VolleyPhase.Point || s.phase === VolleyPhase.Game;
    const f = this.flightAt(renderTick);
    // In the air: the flight the render tick is in, until a point the server called is reached.
    const live = s.phase === VolleyPhase.Rally || (pointed && renderTick < this.pointTick);
    if (f && live && renderTick >= f.tick) {
      if (f.serial !== this.heard) {
        this.heard = f.serial;
        const at = { x: f.from[0], y: f.from[1], z: f.from[2] };
        if (f.dive) this.puffs.push({ x: f.from[0], z: f.from[2], size: 1 });
        this.sound(f.kind === 'spike' ? 'spike' : f.kind === 'block' ? 'block' : f.kind === 'serve' ? 'serve' : f.kind === 'set' || f.kind === 'shot' ? 'set' : 'bump', at);
        if (me && s.players[f.slot] === me && this.called !== f.serial) {
          this.called = f.serial;
          this.showCall(touchCall(f), f.kind === 'block' ? QUALITY_COLOURS[0]! : QUALITY_COLOURS[f.quality]!);
        }
      }
      const b = sampleFlight(f, renderTick);
      return { x: b.x, y: b.y, z: b.z, spin: (renderTick - f.tick) * (f.kind === 'spike' ? 0.8 : 0.35) };
    }
    if (pointed && s.point) {
      // Where the rally ended, dropping to the sand (off the net tape, or already down).
      const p = s.point;
      const t = Math.max(0, (renderTick - this.pointTick) / 30);
      const y = Math.max(C.y + VOLLEY_BALL_RADIUS, p.y - 4.9 * t * t);
      if (y <= C.y + VOLLEY_BALL_RADIUS + 0.001 && this.landed !== p.serial) {
        this.landed = p.serial;
        this.sound('land', { x: p.x, y, z: p.z });
        this.puffs.push({ x: p.x, z: p.z, size: 0.6 });
      }
      return { x: p.x, y, z: p.z, spin: 0 };
    }
    // The serve hasn't reached our drawn time yet: still in the server's hands (tossed up as ours charges).
    const c = this.current;
    const serving = s.phase === VolleyPhase.Serve ? s.server : c?.kind === 'serve' && s.phase === VolleyPhase.Rally && renderTick < c.tick ? c.slot : -1;
    if (serving >= 0) {
      const id = this.idOf(serving);
      const pose = poseOf(id);
      if (pose) return { ...servingBall(pose, id === me && this.held > 0 ? servePower(this.held) : 0), spin: 0 };
    }
    return null;
  }

  private showCall(text: string, colour: string): void {
    this.call = text;
    this.callEl.textContent = text;
    this.callEl.style.color = colour;
    this.callEl.style.display = 'block';
    this.callUntil = performance.now() + 900;
  }

  /** Where the incoming ball lands, for the marker: only for a player on the side it's coming down on. */
  landing(me: number, renderTick: number): { x: number; z: number } | null {
    const s = this.latest;
    if (!s || s.phase !== VolleyPhase.Rally) return null;
    const slot = s.players.indexOf(me as never);
    const f = this.flightAt(renderTick);
    if (slot < 0 || !f || sideToPlay(s, f) !== slotSide(slot) || renderTick < f.tick) return null;
    return { x: f.to[0], z: f.to[2] };
  }

  /** The timing ring for our next touch at `renderTick`, or null. */
  ring(me: number, x: number, y: number, z: number, renderTick: number): ReturnType<typeof timingCue> {
    const s = this.latest;
    return s ? ringFor(s, this.flightAt(renderTick), me, x, y, z, renderTick) : null;
  }

  /** Per frame: the scoreboard (shown when `show`), the prompt where we stand, the meter, the calls and the next toast. */
  frame(me: number, x: number, y: number, z: number, onFoot: boolean, show: boolean, tick: number, now: number): void {
    const s = this.latest;
    const near = !!s && show;
    if (!volleyAlertsVisible(this.isPlaying(me), Math.hypot(x - C.x, z - C.z))) {
      // Passing by: no banner, call or queued toast (the athletes play on their own).
      this.queue.length = 0;
      this.call = null;
      this.callEl.style.display = 'none';
      this.banner = null;
      this.bannerEl.style.display = 'none';
      this.toast = null;
      this.toastEl.style.display = 'none';
    }
    this.board.style.display = near ? 'flex' : 'none';
    if (s && near) {
      for (const side of [0, 1]) {
        const text = String(s.scores[side]);
        if (this.nums[side]!.textContent !== text) this.nums[side]!.textContent = text;
        this.serves[side]!.style.visibility = s.phase === VolleyPhase.Serve && slotSide(s.server) === side ? 'visible' : 'hidden';
        const who = [2 * side, 2 * side + 1].map((slot) => (s.players[slot] === me ? 'You' : s.players[slot] ? 'Player' : ATHLETE_NAMES[slot]!)).join(' · ');
        if (this.whos[side]!.textContent !== who) this.whos[side]!.textContent = who;
      }
      // Touches used by the side with the ball, in its colour.
      const f = s.flight;
      const used = s.phase === VolleyPhase.Rally && f && f.kind !== 'serve' ? s.touches : 0;
      const colour = f ? VOLLEY_TEAMS[slotSide(f.slot)]!.color : '#fff';
      this.pips.style.visibility = used ? 'visible' : 'hidden';
      this.pipEls.forEach((pip, i) => {
        pip.classList.toggle('on', i < used);
        pip.style.setProperty('--c', colour);
      });
      this.detail = volleyStatus(s, me, x, y, z, tick, this.touch);
      if (this.detailEl.textContent !== this.detail) this.detailEl.textContent = this.detail;
    } else this.detail = null;
    // The serve meter, while it's ours.
    const serving = !!s && this.myServe(me);
    this.charge = serving && this.held > 0 ? servePower(this.held) : 0;
    this.meter.style.display = serving ? 'block' : 'none';
    if (serving) this.fill.style.width = pct(this.charge);
    this.prompting = volleyPrompt(s, me, x, y, z, onFoot, this.touch);
    // Once playing, the detail line says what to do; the prompt shows on the serve to explain the controls.
    const showPrompt = !!this.prompting && !(this.isPlaying(me) && s && s.phase !== VolleyPhase.Serve);
    this.promptEl.style.display = showPrompt ? 'block' : 'none';
    if (this.prompting && this.promptEl.textContent !== this.prompting) this.promptEl.textContent = this.prompting;
    if (this.call && performance.now() >= this.callUntil) {
      this.call = null;
      this.callEl.style.display = 'none';
    }
    if (this.banner && performance.now() >= this.bannerUntil) {
      this.banner = null;
      this.bannerEl.style.display = 'none';
    }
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

/** The yaw that faces the net from (x, z) on `half`, for tests and the e2e. */
export const netHeading = (half: number): number => (half === 0 ? Math.PI : 0);
