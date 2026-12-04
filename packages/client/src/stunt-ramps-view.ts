import * as THREE from 'three/webgpu';
import { RAMP_FOOT_EASE, RAMP_LENGTH, RAMP_WIDTH, rampHeightAt, type StuntRamp } from '@game/shared';

/** Concrete, with hazard chevron bands (yellow and black) across the driving surface and a white lip. */
const CONCRETE: readonly [number, number, number] = [0.46, 0.46, 0.44];
const YELLOW: readonly [number, number, number] = [0.8, 0.62, 0.06];
const BLACK: readonly [number, number, number] = [0.05, 0.05, 0.05];
const LIP: readonly [number, number, number] = [0.85, 0.85, 0.8];
/** The run is sliced this finely (m): the eased foot needs it, the straight grade doesn't. */
const STEP = 0.5;
/** A band of paint is this long (m). */
const BAND = 1;

/**
 * One ramp as plain triangles: the sloped driving surface in hazard bands, two concrete flanks and the blunt face at
 * the lip. About 100 triangles. Built in the ramp's own frame (s up the ramp, t across it), then turned into the world.
 */
export function buildRampGeometry(ramp: StuntRamp): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const half = RAMP_WIDTH / 2;
  const world = (s: number, t: number, y: number): [number, number, number] => [ramp.x + ramp.dx * s - ramp.dz * t, y, ramp.z + ramp.dz * s + ramp.dx * t];
  const tri = (a: number[], b: number[], c: number[], rgb: readonly number[]): void => {
    for (const p of [a, b, c]) {
      pos.push(p[0]!, p[1]!, p[2]!);
      col.push(rgb[0]!, rgb[1]!, rgb[2]!);
    }
  };
  /** A quad a, b, c, d (counter-clockwise seen from the side it faces). */
  const quad = (a: number[], b: number[], c: number[], d: number[], rgb: readonly number[]): void => {
    tri(a, b, c, rgb);
    tri(a, c, d, rgb);
  };
  const steps = Math.round(RAMP_LENGTH / STEP);
  for (let i = 0; i < steps; i++) {
    const s0 = i * STEP;
    const s1 = (i + 1) * STEP;
    const h0 = rampHeightAt(s0);
    const h1 = rampHeightAt(s1);
    const paint = Math.floor(s0 / BAND) % 2 === 0 ? YELLOW : BLACK;
    // The surface (a little above the flanks' tops so the paint never z-fights them): faces up.
    quad(world(s0, -half, h0), world(s0, half, h0), world(s1, half, h1), world(s1, -half, h1), s1 > RAMP_LENGTH - 0.01 ? LIP : paint);
    // Flanks, from the ground to the surface.
    quad(world(s0, half, 0), world(s1, half, 0), world(s1, half, h1), world(s0, half, h0), CONCRETE);
    quad(world(s1, -half, 0), world(s0, -half, 0), world(s0, -half, h0), world(s1, -half, h1), CONCRETE);
  }
  // The face at the lip: a wall of concrete from the ground to the top edge.
  const top = rampHeightAt(RAMP_LENGTH);
  quad(world(RAMP_LENGTH, half, 0), world(RAMP_LENGTH, -half, 0), world(RAMP_LENGTH, -half, top), world(RAMP_LENGTH, half, top), CONCRETE);
  void RAMP_FOOT_EASE;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

/**
 * The stunt ramps in the world: one mesh each (so one that is off screen is culled), all sharing one material. A ramp
 * is ground to the physics (shared/world/stunts.ts); this only draws it.
 */
export class StuntRampsView {
  readonly group = new THREE.Group();
  private readonly material = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });
  private readonly geometries: THREE.BufferGeometry[] = [];

  constructor(ramps: readonly StuntRamp[]) {
    this.group.name = 'stunt-ramps';
    for (const ramp of ramps) {
      const geometry = buildRampGeometry(ramp);
      this.geometries.push(geometry);
      const mesh = new THREE.Mesh(geometry, this.material);
      mesh.name = `ramp-${ramp.id}`;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      this.group.add(mesh);
    }
  }

  /** Triangles drawn if every ramp were in view (the Low budget counts them). */
  get triangles(): number {
    return this.geometries.reduce((n, g) => n + g.getAttribute('position').count / 3, 0);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}
