import * as THREE from 'three/webgpu';
import { cameraFar, cameraPosition, exp, float, modelWorldMatrix, modelWorldMatrixInverse, positionGeometry, select, vec4 } from 'three/tsl';

/**
 * The layers drawn past the far plane by squeezing their depth (the far shore's skyline, the highway's far proxy and its
 * aviation lights, any later island proxy), and the rule they all share: under water they aren't drawn.
 *
 * A squeezed layer is drawn in to between 80 and 97 % of the camera's far plane whatever its true distance. Under water
 * the far plane comes in to the murk's sight (25 to 80 m), so a bridge 3 km off would land inside the fog's last few
 * per cent and hang in the water as a faint silhouette, lit as if seen through clear air. Real water takes everything
 * past a few tens of metres (and the surface is a mirror past Snell's window), so nothing out there can be seen at all:
 * hidden, which is exact, and saves their draws while diving.
 *
 * Belongs to the world session: main makes one and drops it with the world.
 */
export class FarLayers {
  private readonly layers = new Set<THREE.Object3D>();
  private submerged = false;

  /** Registers a squeezed layer (its visibility now belongs here). */
  add(o: THREE.Object3D): void {
    this.layers.add(o);
    o.visible = !this.submerged;
  }

  remove(o: THREE.Object3D): void {
    this.layers.delete(o);
  }

  /** Whether the camera is under the surface: every far layer is hidden while it is. */
  setSubmerged(on: boolean): void {
    if (on === this.submerged) return;
    this.submerged = on;
    for (const o of this.layers) o.visible = !on;
  }

  get hidden(): boolean {
    return this.submerged;
  }

  /** The registered layers (tests and the debug hook). */
  list(): readonly THREE.Object3D[] {
    return [...this.layers];
  }

  dispose(): void {
    this.layers.clear();
  }
}

/**
 * The squeeze past the far plane (skyline.ts): each vertex drawn in along its sight line, so the picture is the same and
 * only the depth changes. Everything nearer than 80 % of the far plane is untouched. Register the mesh with FarLayers.
 * `moving`: the mesh has its own transform (a ship under way), so its vertices are carried to the world, squeezed there
 * and carried back into the mesh's frame; otherwise the geometry is already in world space.
 */
export function squeezePastFar(m: THREE.NodeMaterial, at: THREE.Node<'vec3'> = positionGeometry, moving = false): void {
  if (moving) at = modelWorldMatrix.mul(vec4(at, 1)).xyz;
  const toVertex = at.sub(cameraPosition).length().max(1);
  const from = cameraFar.mul(0.8);
  const span = cameraFar.mul(0.17);
  const squeezed = from.add(span.mul(float(1).sub(exp(toVertex.sub(from).div(span).negate()))));
  // Squeezed a few per cent nearer again than the skyline's sea: the sea's cells are big (900 m on Low), and drawn in
  // corner by corner their middles bow towards the camera by metres, enough to hide a deck squeezed to the same depth.
  // Along the sight line, so the picture doesn't move.
  const k = select(toVertex.lessThan(from), float(1), squeezed.mul(0.96).div(toVertex));
  const world = cameraPosition.add(at.sub(cameraPosition).mul(k));
  m.positionNode = moving ? modelWorldMatrixInverse.mul(vec4(world, 1)).xyz : world;
}
