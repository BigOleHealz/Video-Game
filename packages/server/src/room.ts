import {
  Buttons,
  InMemoryWallet,
  MAX_CHUNKS_PER_SNAPSHOT,
  MAX_INPUTS_PER_TICK,
  MAX_QUEUED_INPUTS,
  MAINLAND,
  MAX_HEALTH,
  VEHICLE_HEALTH,
  Simulation,
  TICK_DT,
  type BlockLayout,
  type Wallet,
  type InputCommand,
  type PlayerSnapshot,
  type VehicleSnapshot,
} from '@game/shared';
import { Casino, type CasinoOptions } from './casino';
import { Combat } from './combat';
import { Traffic } from './traffic';
import { Pedestrians } from './pedestrians';

/** Until the real economy exists, everyone starts with enough to try the tables. */
const PLACEHOLDER_STARTING_CASH = 500;

export interface RoomPlayer {
  id: number;
  /** Last input seq applied. Sent back as `ack`. */
  ack: number;
  queue: InputCommand[];
  /** How much of the destroyed-chunk log this player has been sent. */
  chunksSent: number;
}

/**
 * One authoritative world: the shared Simulation plus per-player input queues.
 * No sockets or timers, so it is easy to test. Call `await initPhysics()` first.
 */
export class Room {
  readonly players = new Map<number, RoomPlayer>();
  readonly sim: Simulation;
  readonly combat: Combat;
  readonly traffic: Traffic;
  readonly peds: Pedestrians;
  readonly casino: Casino;
  /** Cash. A placeholder in-memory wallet until the economy lands; the casino only sees the Wallet interface. */
  readonly wallet: Wallet;
  tick = 0;
  private nextId = 1;

  /** `traffic` AI cars and `peds` pedestrians populate the map; tests default to none so nothing wanders into them. */
  constructor(layout: BlockLayout = MAINLAND, options: { traffic?: number; peds?: number; seed?: number; wallet?: Wallet; casino?: CasinoOptions } = {}) {
    this.sim = new Simulation(layout);
    this.sim.spawnVehicles();
    this.peds = new Pedestrians(this.sim, (options.seed ?? 1) + 6, options.peds ?? 0);
    this.peds.populate();
    this.combat = new Combat(this.sim, (id) => this.spawnPoint(id), () => this.tick, this.peds);
    this.traffic = new Traffic(this.sim, this.combat.wrecks, options.seed ?? 1, options.traffic ?? 0, this.peds);
    this.traffic.populate();
    this.wallet = options.wallet ?? new InMemoryWallet(PLACEHOLDER_STARTING_CASH);
    this.casino = new Casino(this.sim, this.wallet, options.casino);
  }

  /** Spawns spread along the sidewalk so two joiners don't stand inside each other. */
  spawnPoint(id: number): { x: number; z: number; yaw: number } {
    const { spawn } = this.sim.layout;
    return { x: spawn.x, z: spawn.z + ((id - 1) % 8) * 1.2, yaw: spawn.yaw };
  }

  addPlayer(): RoomPlayer {
    const id = this.nextId++;
    const at = this.spawnPoint(id);
    this.sim.setPlayer(id, { x: at.x, y: 0, z: at.z, vx: 0, vz: 0, yaw: at.yaw, vehicle: 0 });
    this.combat.add(id);
    const player: RoomPlayer = { id, ack: 0, queue: [], chunksSent: 0 };
    this.players.set(id, player);
    return player;
  }

  removePlayer(id: number): void {
    this.players.delete(id);
    this.casino.remove(id, this.tick);
    this.combat.remove(id);
    this.sim.removePlayer(id);
  }

  state(id: number) {
    return this.sim.players.get(id);
  }

  /** Queues inputs newer than anything already applied or queued. Duplicates from redundant sends are ignored. */
  receiveInputs(id: number, inputs: readonly InputCommand[]): void {
    const player = this.players.get(id);
    if (!player) return;
    let newest = player.queue.at(-1)?.seq ?? player.ack;
    for (const input of inputs) {
      if (((input.seq - newest) | 0) <= 0) continue;
      player.queue.push(input);
      newest = input.seq;
    }
    // A client far ahead of the server is either cheating or badly stalled; keep the newest.
    if (player.queue.length > MAX_QUEUED_INPUTS) player.queue.splice(0, player.queue.length - MAX_QUEUED_INPUTS);
  }

  step(): void {
    this.tick++;
    for (const player of this.players.values()) {
      // Normally one input per tick. After a stall, catch up on the backlog a few at a
      // time rather than dropping it (old game issue #470: dropping caused snapbacks).
      // Each input is applied exactly once, whenever it arrives, so the server
      // replays precisely what the client predicted.
      const backlog = player.queue.length;
      const count = backlog === 0 ? 0 : Math.min(backlog > 2 ? MAX_INPUTS_PER_TICK : 1, backlog);
      for (let i = 0; i < count; i++) {
        const input = player.queue.shift()!;
        this.sim.applyInput(player.id, input, TICK_DT);
        if (input.buttons & Buttons.Use) this.casino.use(player.id, this.tick);
        // Nobody fires guns on the gaming floor.
        this.combat.input(player.id, this.casino.isInside(player.id) ? { ...input, buttons: input.buttons & ~Buttons.Fire } : input, this.tick);
        player.ack = input.seq;
      }
    }
    this.sim.stepUnoccupied(TICK_DT);
    this.traffic.step(this.tick);
    this.peds.step(this.tick);
    this.combat.step(this.tick);
    this.casino.step(this.tick);
  }

  /** Destroyed chunks this player hasn't been sent yet (a joiner gets the whole log, in pieces). Marks them sent. */
  takeChunks(id: number): number[] {
    const player = this.players.get(id);
    if (!player) return [];
    const order = this.sim.destruction.order;
    const next = order.slice(player.chunksSent, player.chunksSent + MAX_CHUNKS_PER_SNAPSHOT);
    player.chunksSent += next.length;
    return next;
  }

  snapshotPlayers(): PlayerSnapshot[] {
    return [...this.sim.players.entries()].map(([id, s]) => {
      const arms = this.combat.arms.get(id);
      const weapon = arms?.weapon ?? 0;
      return { id, x: s.x, y: s.y, z: s.z, vx: s.vx, vz: s.vz, yaw: s.yaw, vehicle: s.vehicle, health: s.health ?? MAX_HEALTH, weapon, ammo: arms?.ammo[weapon] ?? 0, reloading: !!arms?.reloadUntil };
    });
  }

  snapshotVehicles(): VehicleSnapshot[] {
    return [...this.sim.vehicles.values()].map((v) => ({ id: v.id, x: v.x, y: v.y, z: v.z, yaw: v.yaw, speed: v.speed, lateral: v.lateral, steer: v.steer, driver: v.driver, shift: v.shift, health: v.health ?? VEHICLE_HEALTH, wrecked: !!v.wrecked }));
  }
}
