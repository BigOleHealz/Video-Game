/**
 * The hold on a player who starts in Miami before its coast and buildings are in round them (main.ts: a place link
 * straight into Miami stands the player until the prediction world has its colliders). It gives up after `limit` ms
 * (a chunk that failed to load and keeps failing) and says so once, rather than standing the player there for good
 * (F4 #1572). Belongs to the world session.
 */
export class MiamiHold {
  private since = 0;
  /** Whether it gave up (once: the next wait is held again). */
  gaveUp = false;

  constructor(private readonly limit: number) {}

  /** Once a frame: whether the player is held now, given whether Miami's colliders are still awaited. */
  update(waiting: boolean, now: number): boolean {
    if (!waiting) {
      this.since = 0;
      this.gaveUp = false;
      return false;
    }
    if (!this.since) this.since = now;
    if (now - this.since < this.limit) return true;
    if (!this.gaveUp) {
      this.gaveUp = true;
      console.warn(`Miami's colliders did not load in ${this.limit / 1000} s: moving on without them`);
    }
    return false;
  }
}
