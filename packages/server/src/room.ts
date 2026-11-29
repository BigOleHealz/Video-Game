import {
  createPlayerState,
  MAX_INPUTS_PER_TICK,
  MAX_QUEUED_INPUTS,
  stepPlayer,
  TICK_DT,
  type InputCommand,
  type PlayerSnapshot,
  type PlayerState,
} from '@game/shared';

export interface RoomPlayer {
  id: number;
  state: PlayerState;
  /** Last input seq applied. Sent back as `ack`. */
  ack: number;
  queue: InputCommand[];
}

/** One authoritative world. Pure state and rules, no sockets or timers, so it is easy to test. */
export class Room {
  readonly players = new Map<number, RoomPlayer>();
  tick = 0;
  private nextId = 1;

  addPlayer(): RoomPlayer {
    const id = this.nextId++;
    // Spread spawns so two joiners don't stand inside each other.
    const angle = id * 2.399963;
    const player: RoomPlayer = {
      id,
      state: createPlayerState(Math.cos(angle) * 2, Math.sin(angle) * 2),
      ack: 0,
      queue: [],
    };
    this.players.set(id, player);
    return player;
  }

  removePlayer(id: number): void {
    this.players.delete(id);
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
      const backlog = player.queue.length;
      const count = backlog === 0 ? 0 : Math.min(backlog > 2 ? MAX_INPUTS_PER_TICK : 1, backlog);
      // Each input is applied exactly once, whenever it arrives, so the server
      // replays precisely what the client predicted. No input this tick: the
      // player waits for it rather than the server guessing and correcting later.
      for (let i = 0; i < count; i++) {
        const input = player.queue.shift()!;
        player.state = stepPlayer(player.state, input, TICK_DT);
        player.ack = input.seq;
      }
    }
  }

  snapshotPlayers(): PlayerSnapshot[] {
    return [...this.players.values()].map(({ id, state }) => ({ id, x: state.x, y: state.y, z: state.z, vx: state.vx, vz: state.vz, yaw: state.yaw }));
  }
}
