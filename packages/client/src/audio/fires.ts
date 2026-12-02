import { Chain, type Bus } from './chain';
import type { CarSound } from './engines';
import type { SoundBank } from './sound-bank';
import { placement, PROFILES, type Listener } from './spatial';

const MAX_FIRES = 3;
const RANGE = 55;

/** Level of a car's fire crackle: full while it burns before it explodes, quieter as a smouldering wreck, none otherwise (or crushed). */
export function fireLevel(car: Pick<CarSound, 'health' | 'wrecked' | 'crushed'>): number {
  // Squashed flat under a tank: it never caught.
  if (car.health === undefined || car.crushed) return 0;
  if (car.wrecked) return 0.4;
  return car.health <= 0 ? 1 : 0;
}

class Fire {
  private chain: Chain;
  private src: AudioBufferSourceNode;
  private gain: GainNode;

  constructor(private bus: Bus, buffer: AudioBuffer, id: number) {
    this.chain = new Chain(bus, PROFILES.fire.echo);
    this.gain = bus.ctx.createGain();
    this.gain.gain.value = 0;
    this.src = bus.ctx.createBufferSource();
    this.src.buffer = buffer;
    this.src.loop = true;
    this.src.start(0, (id * 0.61) % buffer.duration);
    this.src.connect(this.gain).connect(this.chain.input);
  }

  update(car: CarSound, level: number, listener: Listener, gain: number): void {
    const t = this.bus.ctx.currentTime;
    this.chain.place(placement(listener, car, PROFILES.fire), 1, 0.1);
    this.gain.gain.setTargetAtTime(level * gain, t, 0.15);
  }

  release(): void {
    this.gain.gain.setTargetAtTime(0, this.bus.ctx.currentTime, 0.1);
    setTimeout(() => this.dispose(), 600);
  }

  dispose(): void {
    try { this.src.stop(); } catch { /* already stopped */ }
    this.src.disconnect();
    this.gain.disconnect();
    this.chain.dispose();
  }
}

/** Crackle for the nearest burning cars and wrecks. */
export class FireSounds {
  private fires = new Map<number, Fire>();

  constructor(private bus: Bus, private bank: SoundBank) {}

  get active(): number {
    return this.fires.size;
  }

  private asked = false;

  update(cars: readonly CarSound[], listener: Listener): void {
    // The crackle is fetched the first time something burns within earshot.
    if (!this.asked && cars.some((c) => fireLevel(c) > 0 && Math.hypot(c.x - listener.x, c.z - listener.z) < RANGE)) {
      this.asked = true;
      void this.bank.load(['fire']);
    }
    const buffer = this.bank.loop('fire');
    if (!buffer) return;
    const near = cars
      .map((c) => ({ c, level: fireLevel(c), d: Math.hypot(c.x - listener.x, c.z - listener.z) }))
      .filter((x) => x.level > 0 && x.d < RANGE)
      .sort((a, b) => a.d - b.d)
      .slice(0, MAX_FIRES);
    const keep = new Set(near.map((x) => x.c.id));
    for (const [id, f] of this.fires) {
      if (!keep.has(id)) {
        f.release();
        this.fires.delete(id);
      }
    }
    for (const { c, level } of near) {
      let f = this.fires.get(c.id);
      if (!f) {
        f = new Fire(this.bus, buffer, c.id);
        this.fires.set(c.id, f);
      }
      f.update(c, level, listener, this.bank.gain('fire'));
    }
  }

  dispose(): void {
    for (const f of this.fires.values()) f.dispose();
    this.fires.clear();
  }
}
