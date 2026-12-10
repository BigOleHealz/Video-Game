/**
 * Instance slots for an instanced mesh whose items lie in far-apart places. An instanced mesh draws every instance it
 * counts wherever it stands, so the furniture of a place kilometres off (the Strip's lamps, Cayo Pilar's signals) cost
 * its triangles from anywhere. Each item has a region: 0 is always drawn, any other only while `show` has its bit.
 * Drawn items take the first slots (in item order) and `count` of them are drawn; the hidden ones follow.
 */
export class RegionSlots {
  /** Each item's instance slot. */
  readonly slot: Int32Array;
  /** How many instances to draw. */
  count = 0;
  private shown = -1;

  constructor(private readonly regions: readonly number[]) {
    this.slot = new Int32Array(regions.length);
    this.show(0);
  }

  /** Whether region `r` is drawn now. */
  drawn(r: number): boolean {
    return r === 0 || (this.shown & (1 << r)) !== 0;
  }

  /** Draws the regions whose bits `mask` sets (bit r for region r). True when the slots moved: rewrite every instance. */
  show(mask: number): boolean {
    if (mask === this.shown) return false;
    this.shown = mask;
    let k = 0;
    for (let i = 0; i < this.regions.length; i++) if (this.drawn(this.regions[i]!)) this.slot[i] = k++;
    this.count = k;
    for (let i = 0; i < this.regions.length; i++) if (!this.drawn(this.regions[i]!)) this.slot[i] = k++;
    return true;
  }
}
