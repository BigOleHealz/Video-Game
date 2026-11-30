import * as THREE from 'three/webgpu';
import { vertexColor } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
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

const COLORS: Record<GateRole, [number, number, number, number]> = {
  start: [1, 0.8, 0.1, 0.95],
  next: [0.1, 1, 0.4, 0.95],
  taken: [0.29, 0.33, 0.38, 0.5],
  later: [0.15, 0.5, 1, 0.85],
};

/**
 * Marina Sprint's gates: a glowing ring on the road and a tall light column at each, coloured for what it is to
 * you (start, next, taken, later). All the rings are one mesh and all the columns another, coloured per vertex, so
 * the whole course costs two draw calls whatever the run is doing.
 */
export class SprintView {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshBasicNodeMaterial;
  private readonly ringColors: THREE.BufferAttribute;
  private readonly columnColors: THREE.BufferAttribute;
  private readonly ringVerts: number;
  private readonly columnVerts: number;
  private readonly geometries: THREE.BufferGeometry[] = [];
  private roles: GateRole[] = [];

  constructor() {
    this.group.name = 'marina-sprint';
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.material.colorNode = vertexColor().rgb;
    this.material.opacityNode = vertexColor().a;
    const ring = new THREE.RingGeometry(SPRINT_GATE_RADIUS - 1.3, SPRINT_GATE_RADIUS, 48).rotateX(-Math.PI / 2);
    const column = new THREE.CylinderGeometry(0.35, 0.35, 12, 10).translate(0, 6, 0);
    this.ringVerts = ring.attributes.position!.count;
    this.columnVerts = column.attributes.position!.count;
    const build = (base: THREE.BufferGeometry, y: number, verts: number): [THREE.Mesh, THREE.BufferAttribute] => {
      const parts = SPRINT_GATES.map((g) => base.clone().translate(g.x, y, g.z));
      const merged = mergeGeometries(parts)!;
      for (const part of parts) part.dispose();
      const colors = new THREE.BufferAttribute(new Float32Array(verts * SPRINT_GATES.length * 4), 4);
      merged.setAttribute('color', colors);
      this.geometries.push(merged);
      const mesh = new THREE.Mesh(merged, this.material);
      mesh.frustumCulled = false;
      this.group.add(mesh);
      return [mesh, colors];
    };
    [, this.ringColors] = build(ring, 0.2, this.ringVerts);
    [, this.columnColors] = build(column, 0, this.columnVerts);
    ring.dispose();
    column.dispose();
    this.show({ phase: 'idle', gate: 0, startTick: 0, lastTime: 0, best: 0, rank: 0 });
  }

  /** Recolours the gates for this player's run. */
  show(you: SprintStateMessage['you']): void {
    const roles = gateRoles(you);
    const paint = (colors: THREE.BufferAttribute, verts: number, i: number, role: GateRole, hide: boolean): void => {
      const [r, g, b, a] = COLORS[role];
      for (let v = i * verts; v < (i + 1) * verts; v++) colors.setXYZW(v, r, g, b, hide ? 0 : a);
      colors.needsUpdate = true;
    };
    roles.forEach((role, i) => {
      if (this.roles[i] === role) return;
      paint(this.ringColors, this.ringVerts, i, role, false);
      // A taken gate's column drops away so the course reads at a glance.
      paint(this.columnColors, this.columnVerts, i, role, role === 'taken');
    });
    this.roles = roles;
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}
