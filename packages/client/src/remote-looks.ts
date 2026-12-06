import type { Look } from '@game/shared';

/**
 * Players' looks as the server last sent them (character customization). The server sends a look once, as an event,
 * when a player joins or changes it, so a look is kept for as long as its player is in the room, not for as long as
 * their avatar is drawn: a joiner drops out of the drawn frame (100 ms in the past) until it reaches the snapshot they
 * came in, and forgetting the look with the avatar drew them in the default body from then on.
 */
export class RemoteLooks {
  private readonly looks = new Map<number, Look>();

  get(id: number): Look | undefined {
    return this.looks.get(id);
  }

  set(id: number, look: Look): void {
    this.looks.set(id, look);
  }

  /**
   * A snapshot came: a look whose player isn't in it has left the room. Every player in the room is in every snapshot,
   * and a newcomer's look is sent after they join (in the tick's events, before its snapshot), so a look always has its
   * player in the next one.
   */
  keepOnly(players: readonly { id: number }[]): void {
    for (const id of this.looks.keys()) if (!players.some((p) => p.id === id)) this.looks.delete(id);
  }

  get size(): number {
    return this.looks.size;
  }
}
