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

/**
 * How opaque each gate's ring is (0 = hidden). Free roam is not a race track, so nothing marks the course until you
 * are using it: while racing only the gate you are heading for shows, and otherwise only the start, and only when
 * you are close enough for the overlay to be telling you about it. Pure, so it is tested.
 */
export function gateOpacity(role: GateRole, nearStart: boolean): number {
  if (role === 'next') return GATE_ALPHA;
  if (role === 'start') return nearStart ? START_ALPHA : 0;
  return 0;
}

const GATE_ALPHA = 0.5;
const START_ALPHA = 0.35;
/** A thin warm line, like fresh road paint, not a glowing hoop. */
const GATE_RGB: [number, number, number] = [0.95, 0.88, 0.7];
const BAND = 0.35;

/**
 * Marina Sprint's gates: a thin painted circle on the road at each, faded in only when it matters (see
 * `gateOpacity`). All the rings are one mesh, coloured per vertex, so the course costs one draw call.
 */
export class SprintView {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshBasicNodeMaterial;
  private readonly colors: THREE.BufferAttribute;
  private readonly verts: number;
  private readonly geometry: THREE.BufferGeometry;
  private readonly mesh: THREE.Mesh;
  private you: SprintStateMessage['you'] = { phase: 'idle', gate: 0, startTick: 0, lastTime: 0, best: 0, rank: 0 };
  private nearStart = false;
  private alphas: number[] = [];

  constructor() {
    this.group.name = 'marina-sprint';
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
    this.material.colorNode = vertexColor().rgb;
    this.material.opacityNode = vertexColor().a;
    const ring = new THREE.RingGeometry(SPRINT_GATE_RADIUS - BAND, SPRINT_GATE_RADIUS, 64).rotateX(-Math.PI / 2);
    this.verts = ring.attributes.position!.count;
    const parts = SPRINT_GATES.map((g) => ring.clone().translate(g.x, 0.06, g.z));
    this.geometry = mergeGeometries(parts)!;
    for (const part of parts) part.dispose();
    ring.dispose();
    this.colors = new THREE.BufferAttribute(new Float32Array(this.verts * SPRINT_GATES.length * 4), 4);
    this.geometry.setAttribute('color', this.colors);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.paint();
  }

  /** Takes this player's run from the server. */
  show(you: SprintStateMessage['you']): void {
    this.you = you;
    this.paint();
  }

  /** Each frame: whether the player is driving close to the start, which is when the start gate fades in. */
  frame(nearStart: boolean): void {
    if (nearStart === this.nearStart) return;
    this.nearStart = nearStart;
    this.paint();
  }

  private paint(): void {
    const [r, g, b] = GATE_RGB;
    const alphas = gateRoles(this.you).map((role) => gateOpacity(role, this.nearStart));
    alphas.forEach((a, i) => {
      if (this.alphas[i] === a) return;
      for (let v = i * this.verts; v < (i + 1) * this.verts; v++) this.colors.setXYZW(v, r, g, b, a);
      this.colors.needsUpdate = true;
    });
    this.alphas = alphas;
    // Nothing to draw costs nothing: the mesh leaves the frame when every gate is hidden.
    this.mesh.visible = alphas.some((a) => a > 0);
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}
