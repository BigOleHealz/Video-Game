import * as THREE from 'three/webgpu';
import { attribute, float, uniform, vertexColor } from 'three/tsl';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SKYDIVE_COURSES, type SkydiveCourse, type SkydiveStateMessage } from '@game/shared';

/** What each ring is to this player right now. */
export type RingRole = 'hidden' | 'start' | 'next' | 'after' | 'pad';

/** Every ring of every course, in drawing order: a course's gates, then its pad. */
export const RING_COUNT = SKYDIVE_COURSES.reduce((n, c) => n + c.gates.length + 1, 0);

/**
 * Which role each ring has for a player (pure, so it is tested). Free roam is not a race track, so nothing marks a
 * course until you are on it: while running only the gate you are heading for shows bright, the one after it dim, and
 * the landing pad once the last gate is taken; otherwise only the first gate of the course you are near.
 */
export function ringRoles(you: Pick<SkydiveStateMessage['you'], 'phase' | 'course' | 'gate'>, nearCourse: number, courses: readonly SkydiveCourse[] = SKYDIVE_COURSES): RingRole[] {
  const roles: RingRole[] = [];
  for (const c of courses) {
    const running = you.phase === 'running' && you.course === c.id;
    c.gates.forEach((_, i) => {
      if (running) roles.push(i === you.gate ? 'next' : i === you.gate + 1 ? 'after' : 'hidden');
      else roles.push(you.phase !== 'running' && nearCourse === c.id && i === 0 ? 'start' : 'hidden');
    });
    roles.push(running && you.gate >= c.gates.length ? 'pad' : 'hidden');
  }
  return roles;
}

export const RING_ALPHA: Readonly<Record<RingRole, number>> = { hidden: 0, start: 0.9, next: 0.95, after: 0.55, pad: 0.85 };
/** A faint disc fills each gate so it reads against a bright sky: this fraction of the ring's own opacity. */
export const DISC_SHARE = 0.16;
const RGB: Readonly<Record<RingRole, [number, number, number]>> = {
  hidden: [1, 1, 1],
  start: [1, 0.66, 0.1],
  next: [1, 0.78, 0.15],
  after: [1, 0.5, 0.08],
  pad: [0.45, 0.95, 0.55],
};

/** How close (m, in 3D) the player has to be to a course's first gate for it to show. */
export const RING_SHOW_RANGE = 250;

/** The course whose first gate is within RING_SHOW_RANGE of a point, the nearest, or 0. Pure. */
export function nearestCourse(x: number, y: number, z: number, range = RING_SHOW_RANGE, courses: readonly SkydiveCourse[] = SKYDIVE_COURSES): number {
  let best = 0;
  let bestD = range;
  for (const c of courses) {
    const g = c.gates[0]!;
    const d = Math.hypot(x - g.x, y - g.y, z - g.z);
    if (d <= bestD) {
      bestD = d;
      best = c.id;
    }
  }
  return best;
}

/**
 * Skydiving rings: a thin glowing circle at each gate and a flat target on each landing pad, faded in only when it
 * matters (see `ringRoles`). Everything is one mesh coloured per vertex, so all the courses cost one draw call, and
 * no lights, so the fixed light pool never changes.
 */
export class SkydiveView {
  readonly group = new THREE.Group();
  private readonly material: THREE.MeshBasicNodeMaterial;
  private readonly colors: THREE.BufferAttribute;
  private readonly geometry: THREE.BufferGeometry;
  private readonly mesh: THREE.Mesh;
  private readonly spans: { start: number; count: number; band: number }[] = [];
  private you: Pick<SkydiveStateMessage['you'], 'phase' | 'course' | 'gate'> = { phase: 'idle', course: 0, gate: 0 };
  private near = 0;
  private roles: RingRole[] = [];
  private readonly night = uniform(0);

  constructor() {
    this.group.name = 'skydive-rings';
    this.material = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: false, toneMapped: false });
    this.material.colorNode = vertexColor().rgb;
    // At night the faint fill has no bright sky to read against: unlit and untone-mapped, it glowed as a solid disc
    // over the city. It fades out after dark and leaves the thin ring, which reads fine against a night sky.
    this.material.opacityNode = vertexColor().a.mul(float(1).sub(attribute<'float'>('disc', 'float').mul(this.night)));
    const parts: THREE.BufferGeometry[] = [];
    let verts = 0;
    for (const c of SKYDIVE_COURSES) {
      for (const g of c.gates) {
        // A band that stays readable from far off (a seventh of the radius, never thinner than 1 m), and a faint disc inside it.
        const band = Math.max(1, g.radius / 7);
        const edge = new THREE.RingGeometry(g.radius - band, g.radius, 56);
        const disc = new THREE.RingGeometry(0, g.radius - band, 56);
        const bandVerts = edge.attributes.position!.count;
        const ring = mergeGeometries([edge, disc])!;
        edge.dispose();
        disc.dispose();
        ring.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(g.nx, g.ny, g.nz)));
        ring.translate(g.x, g.y, g.z);
        parts.push(ring);
        this.spans.push({ start: verts, count: ring.attributes.position!.count, band: bandVerts });
        verts += ring.attributes.position!.count;
      }
      // The pad: a ring at its edge, a disc at the bullseye.
      const edge = new THREE.RingGeometry(c.pad.radius - 1.2, c.pad.radius, 56).rotateX(-Math.PI / 2);
      const eye = new THREE.RingGeometry(0, c.pad.bullseye, 32).rotateX(-Math.PI / 2);
      const pad = mergeGeometries([edge, eye])!;
      edge.dispose();
      eye.dispose();
      pad.translate(c.pad.x, 0.08, c.pad.z);
      parts.push(pad);
      this.spans.push({ start: verts, count: pad.attributes.position!.count, band: pad.attributes.position!.count });
      verts += pad.attributes.position!.count;
    }
    this.geometry = mergeGeometries(parts)!;
    for (const part of parts) part.dispose();
    // 1 on each gate's inner fill, 0 on its band and on the pads.
    const disc = new Float32Array(verts);
    for (const sp of this.spans) if (sp.band < sp.count) disc.fill(1, sp.start + sp.band, sp.start + sp.count);
    this.geometry.setAttribute('disc', new THREE.BufferAttribute(disc, 1));
    this.colors = new THREE.BufferAttribute(new Float32Array(verts * 4), 4);
    this.geometry.setAttribute('color', this.colors);
    this.mesh = new THREE.Mesh(this.geometry, this.material);
    this.mesh.frustumCulled = false;
    this.group.add(this.mesh);
    this.paint();
  }

  /** 0 by day to 1 at night: the gates' inner fill fades out after dark. */
  setNight(night: number): void {
    this.night.value = night;
  }

  /** Takes this player's run from the server. */
  show(you: SkydiveStateMessage['you']): void {
    this.you = you;
    this.paint();
  }

  /** Each frame: the course the player is near (the one whose start ring shows). */
  frame(x: number, y: number, z: number): void {
    const near = nearestCourse(x, y, z);
    if (near === this.near) return;
    this.near = near;
    this.paint();
  }

  private paint(): void {
    const roles = ringRoles(this.you, this.near);
    roles.forEach((role, i) => {
      if (this.roles[i] === role) return;
      const [r, g, b] = RGB[role];
      const a = RING_ALPHA[role];
      const { start, count, band } = this.spans[i]!;
      for (let v = start; v < start + count; v++) this.colors.setXYZW(v, r, g, b, v < start + band ? a : a * DISC_SHARE);
      this.colors.needsUpdate = true;
    });
    this.roles = roles;
    // Nothing to draw costs nothing: the mesh leaves the frame when every ring is hidden.
    this.mesh.visible = roles.some((role) => role !== 'hidden');
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
    this.group.removeFromParent();
  }
}
