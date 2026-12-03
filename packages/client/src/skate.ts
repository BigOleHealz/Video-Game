import { inSkatePark, rideInReach, RideKind, SKATE_CALLS, SkateCall, type Ride, type SkateRunMessage } from '@game/shared';
import { control, pressHint } from './input-hints';

/** What to tell someone on foot by a ride, or on one: null when there's nothing to say. Pure, for tests. */
export function ridePrompt(rides: ReadonlyMap<number, Ride>, me: number, p: { x: number; y: number; z: number; ride?: number | undefined; airborne?: boolean | undefined }, onFoot: boolean, touch: boolean): string | null {
  if (p.ride) {
    const kind = rides.get(p.ride)?.kind ?? RideKind.Board;
    if (!inSkatePark(p.x, p.z)) return null;
    if (kind === RideKind.Bike) return `${control('jump', touch, 'HOP')} to bunny hop · land on a rail to grind`;
    return touch ? 'OLLIE, then FLIP or SHOVE in the air · land on a rail to grind' : `${control('jump', false)} to ollie · in the air, ${control('fire', false)} to kickflip, ${control('crouch', false)} to shove-it · land on a rail to grind`;
  }
  if (!onFoot) return null;
  const near = rideInReach(rides, me, p.x, p.y, p.z);
  if (!near) return null;
  const name = near.kind === RideKind.Bike ? 'bicycle' : 'skateboard';
  return `${pressHint('use', touch, 'RIDE')} to ride the ${name}`;
}

/** The run line: the clock, the score and the best. Pure, for tests. */
export function skateStatus(run: SkateRunMessage | null): string | null {
  if (!run || (run.left === 0 && run.last !== SkateCall.Time)) return null;
  if (run.left === 0) return `Time · ${run.score.toLocaleString('en-US')} points${run.prize ? ` · $${run.prize}` : ''}`;
  const s = Math.ceil(run.left / 10);
  const clock = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  return `Skate jam ${clock} · ${run.score.toLocaleString('en-US')}${run.best > run.score ? ` · best ${run.best.toLocaleString('en-US')}` : ''}`;
}

/** The call for a run's latest change ("+110 Kickflip"), or null for one that says nothing new. Pure, for tests. */
export function skateCall(run: SkateRunMessage): string | null {
  const label = SKATE_CALLS[run.last] ?? '';
  if (run.last === SkateCall.Grinding) return 'Grinding';
  if (run.last === SkateCall.Bail) return 'Bail';
  if (run.last === SkateCall.Incomplete) return 'Incomplete';
  if (run.last === SkateCall.Ended) return 'Run ended';
  if (run.last === SkateCall.Time) return run.prize ? `Time · +$${run.prize}` : 'Time';
  if (run.award) return `+${run.award} ${label}`;
  return label || null;
}

const CSS = `
.sk{position:fixed;inset:0;z-index:27;pointer-events:none;font:700 13px system-ui,sans-serif;color:#f4f6f2;text-shadow:0 1px 2px rgba(0,0,0,.65)}
.sk-run{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 10px);transform:translateX(-50%);background:rgba(8,14,16,.72);border-radius:999px;padding:6px 14px;display:none;white-space:nowrap;letter-spacing:.03em}
.sk-call{position:absolute;left:50%;top:calc(env(safe-area-inset-top) + 48px);transform:translateX(-50%);background:rgba(34,87,91,.85);border-radius:10px;padding:6px 14px;display:none;font-size:16px;white-space:nowrap}
.sk-prompt{position:absolute;left:50%;bottom:calc(env(safe-area-inset-bottom) + 172px);transform:translateX(-50%);background:rgba(8,14,16,.7);border-radius:999px;padding:6px 14px;display:none;white-space:nowrap;max-width:calc(100vw - 24px);overflow:hidden;text-overflow:ellipsis;font-weight:600}
`;

/** How long a call stays up, and how long the run line stays after time is called. */
const CALL_MS = 1400;
const FINAL_MS = 6000;

/** The skate park's on-screen bits: the run line, the calls as tricks land, and the prompt by a ride. Plain DOM. */
export class SkateUi {
  latest: SkateRunMessage | null = null;
  prompting: string | null = null;
  calling: string | null = null;
  private serial = -1;
  private callUntil = 0;
  private finalUntil = 0;
  private readonly style = document.createElement('style');
  private readonly root = document.createElement('div');
  private readonly runEl = document.createElement('div');
  private readonly callEl = document.createElement('div');
  private readonly promptEl = document.createElement('div');

  constructor(private readonly touch: boolean) {
    this.style.textContent = CSS;
    this.root.className = 'sk';
    this.runEl.className = 'sk-run';
    this.callEl.className = 'sk-call';
    this.promptEl.className = 'sk-prompt';
    this.root.append(this.runEl, this.callEl, this.promptEl);
    document.head.append(this.style);
    document.body.append(this.root);
  }

  update(run: SkateRunMessage, now: number): void {
    this.latest = run;
    if (run.serial !== this.serial) {
      this.serial = run.serial;
      const call = skateCall(run);
      if (call) {
        this.calling = call;
        this.callUntil = now + CALL_MS;
      }
      if (run.last === SkateCall.Time) this.finalUntil = now + FINAL_MS;
    }
  }

  frame(rides: ReadonlyMap<number, Ride>, me: number, p: { x: number; y: number; z: number; ride?: number | undefined }, onFoot: boolean, now: number): void {
    this.prompting = ridePrompt(rides, me, p, onFoot, this.touch);
    const run = this.latest && (this.latest.left > 0 || now < this.finalUntil) ? this.latest : null;
    const status = skateStatus(run);
    this.runEl.style.display = status ? 'block' : 'none';
    if (status && this.runEl.textContent !== status) this.runEl.textContent = status;
    const calling = now < this.callUntil ? this.calling : null;
    this.callEl.style.display = calling ? 'block' : 'none';
    if (calling && this.callEl.textContent !== calling) this.callEl.textContent = calling;
    // The prompt only while no run is showing (the run line says enough once it starts).
    const prompt = status ? null : this.prompting;
    this.promptEl.style.display = prompt ? 'block' : 'none';
    if (prompt && this.promptEl.textContent !== prompt) this.promptEl.textContent = prompt;
  }

  dispose(): void {
    this.root.remove();
    this.style.remove();
  }
}
