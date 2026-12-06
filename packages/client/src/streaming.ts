import * as THREE from 'three/webgpu';
import { cellDistance, cellKey, cellsInRadius } from '@game/shared';

/** What one loaded cell owns. `dispose()` frees everything it created: geometry, textures, materials, audio, listeners. */
export interface CellContent {
  group: THREE.Object3D;
  dispose(): void;
  /** Called every update with the distance from the player to the cell, so the cell can pick its level of detail. */
  update?(distance: number): void;
}

/** Builds a cell's content, or null for an empty cell. Called once per load; the result is disposed on unload. */
export type CellBuilder = (cx: number, cz: number) => CellContent | null;

/**
 * Loads world cells around the camera and unloads them past the radius plus some slack, so a
 * player walking along a cell edge doesn't thrash. Builds at most `perUpdate` non-empty cells a call to
 * spread the build cost over frames. Every cell's resources leave through its one dispose().
 */
export class CellStreamer {
  readonly group = new THREE.Group();
  private cells = new Map<string, { cx: number; cz: number; content: CellContent | null }>();
  private at: { x: number; z: number } | null = null;
  /** Goes up whenever a cell loads, unloads or is rebuilt, for whatever mirrors the loaded set (kit/far-city.ts). */
  version = 0;

  constructor(
    private build: CellBuilder,
    public radius: number,
    private slack = 32,
    private perUpdate = 1,
  ) {
    this.group.name = 'cells';
  }

  /** Brings the loaded set in line with the radius around (x, z). Returns how many cells changed. */
  update(x: number, z: number): number {
    this.at = { x, z };
    let changed = 0;
    for (const [key, cell] of this.cells) {
      if (cellDistance(cell.cx, cell.cz, x, z) <= this.radius + this.slack && this.radius >= 0) continue;
      this.unload(key);
      changed++;
    }
    let loads = 0;
    for (const { cx, cz } of cellsInRadius(x, z, this.radius)) {
      const key = cellKey(cx, cz);
      if (this.cells.has(key)) continue;
      if (loads >= this.perUpdate) break;
      const content = this.build(cx, cz);
      // Empty cells are free, so only cells with content count against the per-update budget.
      if (content) {
        this.group.add(content.group);
        loads++;
      }
      this.cells.set(key, { cx, cz, content });
      this.version++;
      changed++;
    }
    for (const cell of this.cells.values()) cell.content?.update?.(cellDistance(cell.cx, cell.cz, x, z));
    return changed;
  }

  /** Loads and unloads everything at once around the last update position, ignoring the per-update budget. */
  settle(): void {
    if (!this.at) return;
    while (this.update(this.at.x, this.at.z));
  }

  /**
   * Builds a loaded cell again, now, and swaps it in for the old one (which is disposed): its content changed (a tower
   * was damaged or rebuilt). Nothing happens to a cell that isn't loaded; it builds fresh when it loads.
   */
  reload(cx: number, cz: number): void {
    const key = cellKey(cx, cz);
    const cell = this.cells.get(key);
    if (!cell) return;
    const content = this.build(cx, cz);
    if (cell.content) {
      this.group.remove(cell.content.group);
      cell.content.dispose();
    }
    cell.content = content;
    this.version++;
    if (content) {
      this.group.add(content.group);
      if (this.at) content.update?.(cellDistance(cx, cz, this.at.x, this.at.z));
    }
  }

  /** Whether cell (cx, cz) is loaded. */
  has(cx: number, cz: number): boolean {
    return this.cells.has(cellKey(cx, cz));
  }

  /** Keys of the cells currently loaded (empty cells included). */
  get loaded(): string[] {
    return [...this.cells.keys()];
  }

  private unload(key: string): void {
    const cell = this.cells.get(key);
    if (!cell) return;
    if (cell.content) {
      this.group.remove(cell.content.group);
      cell.content.dispose();
    }
    this.cells.delete(key);
    this.version++;
  }

  dispose(): void {
    for (const key of [...this.cells.keys()]) this.unload(key);
  }
}
