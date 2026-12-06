import * as THREE from 'three/webgpu';
import type { Gate } from '@game/shared';

/** What a gate is to this viewer right now: `next` is lit, `later` dim, `start` and `finish` are the line, `taken` hides. */
export type GateStyle = 'next' | 'later' | 'start' | 'finish' | 'taken';

export interface GateDraw {
  gate: Gate;
  style: GateStyle;
}

/** The colour of each style (linear RGB, bright for what to aim at, dim for what comes after). */
export const GATE_COLORS: Record<Exclude<GateStyle, 'taken'>, readonly [number, number, number]> = {
  next: [1.0, 0.82, 0.2],
  later: [0.28, 0.22, 0.08],
  start: [0.3, 1.0, 0.45],
  finish: [1.0, 1.0, 1.0],
};

const FORWARD = new THREE.Vector3(0, 0, 1);
const TUBE = 0.045;
/** The soft glow round each ring: a fatter tube, added on top at low strength so the ring reads as a light, not plastic (#960). */
const HALO_TUBE = 0.16;
const HALO_STRENGTH = 0.22;

/** The instance matrix of a ring: centred on the gate, its axis along the normal, scaled to the radius. */
export function gateMatrix(gate: Gate, out = new THREE.Matrix4()): THREE.Matrix4 {
  const q = new THREE.Quaternion().setFromUnitVectors(FORWARD, new THREE.Vector3(gate.nx, gate.ny, gate.nz).normalize());
  return out.compose(new THREE.Vector3(gate.x, gate.y, gate.z), q, new THREE.Vector3(gate.radius, gate.radius, gate.radius));
}

/**
 * Rings in the world, drawn as one instanced mesh (one draw call however many gates), with no lights: the colour is
 * the material's, so the fixed point-light pool is untouched. Callers pass only the gates worth drawing (the next few
 * of a course); `taken` ones are skipped. Shared by checkpoint races and any other ring course.
 */
export class GatesView {
  readonly group = new THREE.Group();
  private readonly geometry = new THREE.TorusGeometry(1, TUBE, 6, 40);
  private readonly material = new THREE.MeshBasicNodeMaterial({ side: THREE.DoubleSide });
  private readonly mesh: THREE.InstancedMesh;
  private readonly haloGeometry = new THREE.TorusGeometry(1, HALO_TUBE, 8, 40);
  private readonly haloMaterial = new THREE.MeshBasicNodeMaterial({
    side: THREE.DoubleSide,
    transparent: true,
    opacity: HALO_STRENGTH,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  private readonly halo: THREE.InstancedMesh;
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  private shown = '';

  constructor(readonly capacity = 12, name = 'gates') {
    this.group.name = name;
    this.mesh = new THREE.InstancedMesh(this.geometry, this.material, capacity);
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
    this.mesh.visible = false;
    this.halo = new THREE.InstancedMesh(this.haloGeometry, this.haloMaterial, capacity);
    this.halo.frustumCulled = false;
    this.halo.count = 0;
    this.halo.visible = false;
    this.halo.renderOrder = 2;
    this.group.add(this.mesh, this.halo);
  }

  /** How many rings are drawn now. */
  get count(): number {
    return this.mesh.count;
  }

  /** Draws these gates (up to `capacity`); anything unchanged since the last call costs nothing. */
  set(draws: readonly GateDraw[]): void {
    const shown = draws.filter((d) => d.style !== 'taken').slice(0, this.capacity);
    const key = shown.map((d) => `${d.style}:${d.gate.x},${d.gate.y},${d.gate.z},${d.gate.nx},${d.gate.ny},${d.gate.nz},${d.gate.radius}`).join('|');
    if (key === this.shown) return;
    this.shown = key;
    shown.forEach((d, i) => {
      gateMatrix(d.gate, this.matrix);
      this.mesh.setMatrixAt(i, this.matrix);
      this.halo.setMatrixAt(i, this.matrix);
      const [r, g, b] = GATE_COLORS[d.style as Exclude<GateStyle, 'taken'>];
      this.mesh.setColorAt(i, this.color.setRGB(r, g, b));
      this.halo.setColorAt(i, this.color);
    });
    for (const m of [this.mesh, this.halo]) {
      m.count = shown.length;
      m.instanceMatrix.needsUpdate = true;
      if (m.instanceColor) m.instanceColor.needsUpdate = true;
      m.visible = shown.length > 0;
    }
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.mesh.dispose();
    this.haloGeometry.dispose();
    this.haloMaterial.dispose();
    this.halo.dispose();
    this.group.removeFromParent();
  }
}
