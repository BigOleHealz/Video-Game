import * as THREE from 'three/webgpu';
import { cellOf, type BlockLayout, type Footprint } from '@game/shared';
import { shellGeometry } from './shell';

/** Indices a building's shell box takes (four walls and a roof, two triangles each). */
const BOX = 30;

/**
 * Which of `buildings` the far city draws: every one whose streaming cell isn't loaded (so nothing else draws it), less
 * the ones `hidden` says are gone or broken (a damaged building has no whole box to show). Pure, for the tests.
 */
export function farShown(buildings: readonly Footprint[], loaded: (cx: number, cz: number) => boolean, hidden: (id: string) => boolean): boolean[] {
  return buildings.map((b) => {
    const { cx, cz } = cellOf(b.x, b.z);
    return !loaded(cx, cz) && !hidden(b.id);
  });
}

/**
 * The kit buildings past the streaming radius, each as its far-level shell box (shell.ts), in one draw. The streamer
 * only loads cells within the tier's draw distance of the player, but the camera's far plane is four times that, so a
 * tower in an unloaded cell would be missing from the skyline while its rooftop sign (which isn't streamed) hung in
 * the sky (#905). This draws those buildings until their cell loads, at ten triangles each.
 */
export class FarCity {
  readonly mesh: THREE.Mesh;
  private readonly full: Uint32Array;
  private readonly index: THREE.BufferAttribute;
  private readonly geometry = new THREE.BufferGeometry();
  private key = '';

  constructor(layout: BlockLayout, private readonly buildings: readonly Footprint[], material: THREE.Material) {
    const sg = shellGeometry(layout, buildings);
    const g = this.geometry;
    g.setAttribute('position', new THREE.BufferAttribute(sg.position, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(sg.normal, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(sg.uv, 2));
    g.setAttribute('color', new THREE.BufferAttribute(sg.color, 3));
    g.setAttribute('shell', new THREE.BufferAttribute(sg.shell, 4));
    this.full = sg.index;
    this.index = new THREE.BufferAttribute(new Uint32Array(sg.index.length), 1);
    g.setIndex(this.index);
    g.setDrawRange(0, 0);
    // Every building's box: the sphere the drawn ones never leave, so the camera culls it like any mesh.
    g.computeBoundingSphere();
    this.mesh = new THREE.Mesh(g, material);
    this.mesh.name = 'kit-far-city';
    // Past the draw distance, and so past the sun's shadow box: nothing to cast on.
    this.mesh.castShadow = false;
    this.mesh.receiveShadow = false;
    this.mesh.visible = false;
  }

  /** Draws the buildings `farShown` picks. Cheap when nothing changed: the index is only rewritten when the set does. */
  update(loaded: (cx: number, cz: number) => boolean, hidden: (id: string) => boolean): void {
    const shown = farShown(this.buildings, loaded, hidden);
    const key = shown.map((s) => (s ? '1' : '0')).join('');
    if (key === this.key) return;
    this.key = key;
    const out = this.index.array as Uint32Array;
    let n = 0;
    shown.forEach((s, i) => {
      if (!s) return;
      out.set(this.full.subarray(i * BOX, i * BOX + BOX), n);
      n += BOX;
    });
    this.index.needsUpdate = true;
    this.geometry.setDrawRange(0, n);
    this.mesh.visible = n > 0;
  }

  /** How many buildings it draws now (for `__game` and the tests). */
  get drawn(): number {
    return this.geometry.drawRange.count / BOX;
  }

  dispose(): void {
    this.mesh.removeFromParent();
    this.geometry.dispose();
  }
}
