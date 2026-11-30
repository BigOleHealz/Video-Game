import * as THREE from 'three/webgpu';
import { SPRINT_GATES, SPRINT_GATE_RADIUS, type SprintStateMessage } from '@game/shared';

/** What each gate is to this player right now. */
export type GateRole = 'start' | 'next' | 'taken' | 'later';

/** Which role each gate has for a player's run (pure, so the colours are tested). */
export function gateRoles(you: SprintStateMessage['you']): GateRole[] {
  return SPRINT_GATES.map((_, i) => {
    if (you.phase !== 'running') return i === 0 ? 'start' : 'later';
    if (i === 0) return 'taken';
    return i < you.gate ? 'taken' : i === you.gate ? 'next' : 'later';
  });
}

const COLORS: Record<GateRole, number> = { start: 0xffd34d, next: 0x4dff88, taken: 0x4a5560, later: 0x4d9dff };

/**
 * Marina Sprint's gates: a glowing ring on the road and a tall light column at each, coloured for what it is to
 * you (start, next, taken, later). Four materials, ten meshes, built once and never moved.
 */
export class SprintView {
  readonly group = new THREE.Group();
  private readonly ringMaterials: Record<GateRole, THREE.MeshBasicNodeMaterial>;
  private readonly rings: THREE.Mesh[] = [];
  private readonly columns: THREE.Mesh[] = [];
  private readonly geometries: THREE.BufferGeometry[] = [];
  private roles: GateRole[] = [];

  constructor() {
    this.group.name = 'marina-sprint';
    const make = (color: number, opacity: number): THREE.MeshBasicNodeMaterial => new THREE.MeshBasicNodeMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    this.ringMaterials = { start: make(COLORS.start, 0.7), next: make(COLORS.next, 0.8), taken: make(COLORS.taken, 0.35), later: make(COLORS.later, 0.55) };
    const ring = new THREE.RingGeometry(SPRINT_GATE_RADIUS - 0.8, SPRINT_GATE_RADIUS, 48).rotateX(-Math.PI / 2);
    const column = new THREE.CylinderGeometry(0.22, 0.22, 9, 10).translate(0, 4.5, 0);
    this.geometries.push(ring, column);
    for (const g of SPRINT_GATES) {
      const r = new THREE.Mesh(ring, this.ringMaterials.later);
      r.position.set(g.x, 0.07, g.z);
      const c = new THREE.Mesh(column, this.ringMaterials.later);
      c.position.set(g.x, 0, g.z);
      this.rings.push(r);
      this.columns.push(c);
      this.group.add(r, c);
    }
    this.show({ phase: 'idle', gate: 0, startTick: 0, lastTime: 0, best: 0, rank: 0 });
  }

  /** Recolours the gates for this player's run. */
  show(you: SprintStateMessage['you']): void {
    const roles = gateRoles(you);
    roles.forEach((role, i) => {
      if (this.roles[i] === role) return;
      this.rings[i]!.material = this.ringMaterials[role];
      this.columns[i]!.material = this.ringMaterials[role];
      // A taken gate's column drops away so the course reads at a glance.
      this.columns[i]!.visible = role !== 'taken';
    });
    this.roles = roles;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of Object.values(this.ringMaterials)) m.dispose();
    this.group.removeFromParent();
  }
}
