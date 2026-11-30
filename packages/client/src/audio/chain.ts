import type { Placement } from './spatial';

/** Where positional sounds go: the dry bus and, when the tier has one, the outdoor reverb. */
export interface Bus {
  ctx: AudioContext;
  dry: AudioNode;
  reverb: AudioNode | null;
}

/** gain → low-pass (air) → pan, with a send to the reverb. One per playing positional sound. */
export class Chain {
  readonly input: GainNode;
  private lowpass: BiquadFilterNode;
  private pan: StereoPannerNode;
  private send: GainNode | null = null;
  private nodes: AudioNode[];

  constructor(private bus: Bus, echo: number) {
    const ctx = bus.ctx;
    this.input = ctx.createGain();
    this.lowpass = ctx.createBiquadFilter();
    this.lowpass.type = 'lowpass';
    this.pan = ctx.createStereoPanner();
    this.input.connect(this.lowpass).connect(this.pan).connect(bus.dry);
    this.nodes = [this.input, this.lowpass, this.pan];
    if (bus.reverb && echo > 0) {
      this.send = ctx.createGain();
      this.pan.connect(this.send).connect(bus.reverb);
      this.nodes.push(this.send);
      this.echo = echo;
    }
  }

  private echo = 0;

  /** Sets level, tone, stereo position and reverb share. `smooth` is a time constant in seconds (0 = at once). */
  place(p: Placement, level: number, smooth = 0): void {
    const t = this.bus.ctx.currentTime;
    const set = (param: AudioParam, v: number): void => {
      if (smooth > 0) param.setTargetAtTime(v, t, smooth);
      else param.setValueAtTime(v, t);
    };
    set(this.input.gain, level * p.gain);
    set(this.lowpass.frequency, p.air);
    set(this.pan.pan, p.pan);
    if (this.send) set(this.send.gain, p.wet * this.echo * 0.5);
  }

  dispose(): void {
    for (const n of this.nodes) n.disconnect();
  }
}
