import { carcassBites, MarinePhase, marineScale, Species, SPECIES, WATER_LEVEL, type MarineSnapshot } from '@game/shared';
import type { GibLook } from '../shark-kill';
import type { TearEvent } from './sea-life';

/**
 * Sea life blown apart, drawn. The server says when a gun or a blast kills an animal (MarinePhase.Burst, sent for a
 * couple of seconds, then nothing), so every client in range blows up the same animal: a thick cloud of blood along
 * where the body was, and its guts, meat and torn skin thrown out and rising to float at the surface, bleeding. All
 * client-only and deterministic per animal. Gore 'reduced' keeps the blood and drops the chunks; 'off' draws a splash.
 */

export type SeaGoreLevel = 'full' | 'reduced' | null;

/** How far from the camera (m) an animal blowing apart is drawn. */
export const BURST_RANGE = 160;

export interface BurstEvent {
  id: number;
  species: Species;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

/** What the effects need to draw a burst. */
export interface SeaGoreSinks {
  blood(x: number, y: number, z: number, amount: number): void;
  chunks(x: number, y: number, z: number, count: number, size: number, look: GibLook): void;
  splash(x: number, z: number, size: number): void;
}

/** Skin colours per species, for the torn hide. */
const HIDE: Record<Species, readonly number[]> = {
  [Species.Shark]: [0x6d7781, 0x8a939b, 0xd9d6cc],
  [Species.Dolphin]: [0x5d6874, 0x7b8693, 0xc9ccd0],
  [Species.Manatee]: [0x7c776d, 0x8f897d, 0x6c675e],
  [Species.ManateeCalf]: [0x8a857a, 0x9a9488, 0x777267],
  [Species.Hammerhead]: [0x5f6669, 0x7a8184, 0xd6d3c9],
  [Species.Alligator]: [0x2b2d27, 0x3a3b33, 0xc9bf9a],
};
/** Meat, gut and fat. */
const MEAT = [0x8a1a1a, 0x6e1212, 0x9c2a26] as const;
const GUT = [0xb85a62, 0xc77a76, 0xa04850] as const;
const FAT = 0xd8c6a0;

/** Finds the animals that have just been blown apart. Pure, so it's tested without a renderer. */
export class SeaGore {
  /** Animals seen blown apart, so each goes once (an id is used again by the animal that respawns). */
  private readonly burst = new Set<number>();

  /** Each frame with the animals as drawn and the camera's position; returns the bursts to draw now. */
  step(animals: readonly MarineSnapshot[], cx: number, cy: number, cz: number): BurstEvent[] {
    const out: BurstEvent[] = [];
    for (const a of animals) {
      if (a.phase !== MarinePhase.Burst) {
        this.burst.delete(a.id);
        continue;
      }
      if (this.burst.has(a.id)) continue;
      this.burst.add(a.id);
      if (Math.hypot(a.x - cx, a.y - cy, a.z - cz) > BURST_RANGE) continue;
      out.push({ id: a.id, species: a.species, x: a.x, y: a.y, z: a.z, yaw: a.yaw, pitch: a.pitch });
    }
    // Forget the ones no longer sent.
    if (this.burst.size > animals.length) {
      const sent = new Set(animals.map((a) => a.id));
      for (const id of this.burst) if (!sent.has(id)) this.burst.delete(id);
    }
    return out;
  }
}

/**
 * Draws one burst into the sinks. `chunks` is the tier's chunk count for a whole animal (0 for gore 'reduced'),
 * `spray` the gore setting's blood scale.
 */
export function drawBurst(e: BurstEvent, sinks: SeaGoreSinks, gore: SeaGoreLevel, chunks: number, spray: number): void {
  const length = SPECIES[e.species].length * marineScale(e.id);
  // Bigger animals hold more: a manatee is a bigger mess than a dolphin.
  const bulk = e.species === Species.Manatee ? 1.3 : e.species === Species.Shark ? 1.1 : e.species === Species.ManateeCalf ? 0.6 : 0.85;
  const fx = -Math.sin(e.yaw) * Math.cos(e.pitch);
  const fy = Math.sin(e.pitch);
  const fz = -Math.cos(e.yaw) * Math.cos(e.pitch);
  const y = Math.min(e.y, WATER_LEVEL - 0.25);
  // Near the surface it throws water (and blood) up too.
  if (e.y > WATER_LEVEL - 2.5) sinks.splash(e.x, e.z, 0.5 + 0.35 * bulk);
  if (gore === null) return;
  // A cloud the length of the body, thickest at the middle.
  for (const k of [-0.4, 0, 0.4]) {
    const at = (k * length) / 2;
    sinks.blood(e.x + fx * at, y + fy * at, e.z + fz * at, (k === 0 ? 3.2 : 2) * bulk * spray);
  }
  // And a slick spreading at the surface over it, which is what's seen from above.
  sinks.blood(e.x, WATER_LEVEL - 0.12, e.z, 2.6 * bulk * spray);
  if (gore !== 'full' || chunks <= 0) return;
  const n = Math.max(4, Math.round(chunks * bulk));
  const hide = HIDE[e.species];
  const scale = length / 3;
  // Torn hide: a few big flat slabs of skin and blubber, a little apart along the body.
  for (let i = 0; i < Math.max(2, Math.round(n * 0.25)); i++) {
    const at = ((i % 3) - 1) * length * 0.3;
    sinks.chunks(e.x + fx * at, y + fy * at, e.z + fz * at, 1, 2.4 * scale, { float: true, color: hide[(e.id + i) % hide.length]!, stretch: [1.6, 0.35, 1.1], life: 26, speed: 2.6 });
  }
  // Meat: lumps of all sizes.
  for (let i = 0; i < Math.round(n * 0.35); i++) {
    sinks.chunks(e.x, y, e.z, 1, (1 + (i % 3) * 0.6) * scale, { float: true, color: MEAT[(e.id + i) % MEAT.length]!, life: 22, speed: 3 });
  }
  // Guts: long pink loops, and pale fat.
  for (let i = 0; i < Math.round(n * 0.3); i++) {
    sinks.chunks(e.x, y, e.z, 1, 1.4 * scale, { float: true, color: GUT[(e.id + i) % GUT.length]!, stretch: [2.6, 0.5, 0.55], life: 24, speed: 2.2 });
  }
  sinks.chunks(e.x, y, e.z, Math.max(1, Math.round(n * 0.1)), 1.2 * scale, { float: true, color: FAT, life: 20, speed: 2.5 });
}

/**
 * Draws a chunk a shark tore off a floating body: a gout of blood where its jaws were, a slick over it, and (gore 'full')
 * the scraps that came away with it: a flap of hide, lumps of meat, now and then a loop of gut. The last chunk takes
 * what was left with it. `chunks` is the tier's count for a whole animal, as for drawBurst.
 */
export function drawTear(e: TearEvent, sinks: SeaGoreSinks, gore: SeaGoreLevel, chunks: number, spray: number): void {
  const length = SPECIES[e.species].length * marineScale(e.id);
  const bulk = e.species === Species.Manatee ? 1.3 : e.species === Species.Shark ? 1.1 : e.species === Species.ManateeCalf ? 0.6 : 0.85;
  // (No water column: the tearing shark's thrashing throws the white water, and a column per chunk read as smoke.)
  if (gore === null) {
    sinks.splash(e.x, e.z, 0.3);
    return;
  }
  const share = e.last ? 2.2 : 1;
  sinks.blood(e.x, e.y, e.z, 1.4 * bulk * share * spray);
  sinks.blood(e.x, WATER_LEVEL - 0.12, e.z, 1.2 * bulk * share * spray);
  if (gore !== 'full' || chunks <= 0) return;
  // A whole animal's worth spread over its bites (at least a couple of scraps a bite), the last one bigger.
  const per = Math.max(2, Math.round((chunks * bulk) / carcassBites(e.species))) * Math.min(3, e.count) + (e.last ? 3 : 0);
  const hide = HIDE[e.species];
  const scale = length / 3;
  const seed = e.id * 7 + (e.last ? 3 : 0);
  sinks.chunks(e.x, e.y, e.z, 1, 1.7 * scale, { float: true, color: hide[seed % hide.length]!, stretch: [1.5, 0.35, 1.1], life: 18, speed: 1.6 });
  for (let i = 0; i < per - 1; i++) {
    const gut = i % 4 === 3;
    sinks.chunks(e.x, e.y, e.z, 1, (gut ? 1.2 : 0.8 + (i % 3) * 0.35) * scale, gut
      ? { float: true, color: GUT[(seed + i) % GUT.length]!, stretch: [2.4, 0.5, 0.55], life: 16, speed: 1.8 }
      : { float: true, color: MEAT[(seed + i) % MEAT.length]!, life: 16, speed: 2 });
  }
  if (e.last) sinks.chunks(e.x, e.y, e.z, 2, 1.1 * scale, { float: true, color: FAT, life: 16, speed: 2 });
}
