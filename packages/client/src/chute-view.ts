import * as THREE from 'three/webgpu';

/**
 * Parachutes, drawn on anyone under canopy (the snapshot's fall with `side` set, shared/chute.ts). A square ram-air
 * canopy authored in code at real size (6.2 m span, 2.4 m chord, arched with the tips curled down, red and white
 * cells), and its suspension lines from the harness to the cell ribs. It inflates over INFLATE s when it opens, banks
 * into turns, pitches its nose up in a flare, and when its wearer lands it settles to the ground and is dropped.
 *
 * It lives in the scene, not on the avatar: the canopy hangs above the body and doesn't take the body's pose.
 */
const SPAN = 6.2;
const CHORD = 2.4;
const THICK = 0.42;
const CELLS = 8;
const SUBDIV = 2;
const ROWS = 8;
/** The canopy's centre above the feet when open, and where it sits during the inflation (low and behind). */
const LIFT = 4.7;
const INFLATE = 0.75;
/** How long a landed canopy takes to settle and drop away. */
const SETTLE = 1.6;
const RED = new THREE.Color(0xd23a22);
const WHITE = new THREE.Color(0xf1eee6);
const UNDER = new THREE.Color(0x8a4636);

/** Where the lines meet the canopy: along the span at the leading and trailing edge. */
const ANCHORS = [-0.9, -0.45, 0, 0.45, 0.9];

/** The canopy's shape at span fraction `u` (-1..1) and chord fraction `t` (0 leading .. 1 trailing), top or bottom. */
function surface(u: number, t: number, top: boolean): THREE.Vector3 {
  const x = u * (SPAN / 2);
  // Tips curl down (anhedral), most at the ends.
  const curl = -1.05 * u * u;
  // An aerofoil section: rounded nose, thick a third back, sharp tail. The cells are open at the nose, so the bottom
  // starts a little behind it.
  const profile = Math.pow(Math.sin(Math.PI * Math.pow(t, 0.7)), 0.8);
  const y = curl + (top ? THICK * profile : 0);
  return new THREE.Vector3(x, y, -CHORD / 2 + t * CHORD);
}

function buildGeometry(): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const nx = CELLS * SUBDIV;
  const push = (v: THREE.Vector3, c: THREE.Color) => {
    positions.push(v.x, v.y, v.z);
    colors.push(c.r, c.g, c.b);
  };
  for (const top of [true, false]) {
    for (let i = 0; i < nx; i++) {
      const cell = Math.floor(i / SUBDIV);
      const colour = top ? (cell % 2 ? WHITE : RED) : UNDER;
      for (let j = 0; j < ROWS; j++) {
        const u0 = (i / nx) * 2 - 1;
        const u1 = ((i + 1) / nx) * 2 - 1;
        const t0 = j / ROWS;
        const t1 = (j + 1) / ROWS;
        const a = surface(u0, t0, top);
        const b = surface(u1, t0, top);
        const c = surface(u1, t1, top);
        const d = surface(u0, t1, top);
        const quad = top ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
        for (const v of quad) push(v, colour);
      }
    }
  }
  // The tips are closed: a strip between the top and the bottom at each end.
  for (const end of [-1, 1]) {
    for (let j = 0; j < ROWS; j++) {
      const t0 = j / ROWS;
      const t1 = (j + 1) / ROWS;
      const [a, b, c, d] = [surface(end, t0, true), surface(end, t1, true), surface(end, t1, false), surface(end, t0, false)];
      const quad = end > 0 ? [a, b, c, a, c, d] : [a, c, b, a, d, c];
      for (const v of quad) push(v, WHITE);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}

interface Rig {
  avatar: THREE.Object3D;
  group: THREE.Group;
  lines: THREE.LineSegments;
  /** Seconds open, and seconds since the wearer landed (null while they're still under it). */
  age: number;
  landed: number | null;
  yaw: number;
  bank: number;
  /** Where the canopy was when it let go, for the settle. */
  last: THREE.Vector3;
  left: THREE.Object3D | null;
  right: THREE.Object3D | null;
}

const anchor = new THREE.Vector3();
const harness = new THREE.Vector3();

export class ChuteView {
  private readonly rigs = new Map<number, Rig>();
  private readonly geometry = buildGeometry();
  private readonly cloth = new THREE.MeshStandardNodeMaterial({ vertexColors: true, roughness: 0.65, metalness: 0, side: THREE.DoubleSide });
  private readonly cord = new THREE.LineBasicNodeMaterial({ color: 0xe8e3d4 });

  constructor(private readonly scene: THREE.Object3D) {}

  /** How many canopies are out, for tests. */
  get open(): number {
    return this.rigs.size;
  }

  /**
   * Each frame after the avatar is placed. `under` is whether they're under canopy now; `flare` whether they've pulled
   * the toggles. A canopy whose wearer has landed settles to the ground and is dropped.
   */
  update(id: number, avatar: THREE.Object3D | undefined, under: boolean, flare: boolean, dt: number): void {
    let rig = this.rigs.get(id);
    if (rig && avatar && rig.avatar !== avatar) {
      this.remove(id);
      rig = undefined;
    }
    if (!avatar) return;
    if (!rig && under) rig = this.build(id, avatar);
    if (!rig) return;
    if (under) rig.landed = null;
    else rig.landed ??= 0;
    const g = rig.group;
    const feet = avatar.position;
    if (rig.landed === null) {
      rig.age += dt;
      const open = Math.min(1, rig.age / INFLATE);
      // An ease-out with a small overshoot at the end of the opening: it snaps full and settles.
      const fill = 1 - Math.pow(1 - open, 3) + Math.sin(open * Math.PI) * 0.06;
      const lift = 1.9 + (LIFT - 1.9) * fill;
      const dyaw = Math.atan2(Math.sin(avatar.rotation.y - rig.yaw), Math.cos(avatar.rotation.y - rig.yaw));
      rig.yaw += dyaw * Math.min(1, dt * 3);
      const turn = dt > 0 ? dyaw / dt : 0;
      rig.bank += (THREE.MathUtils.clamp(-turn * 0.18, -0.4, 0.4) - rig.bank) * Math.min(1, dt * 4);
      g.position.set(feet.x, feet.y + lift, feet.z);
      g.rotation.set(flare ? 0.32 : 0.06, rig.yaw, rig.bank, 'YXZ');
      // Folded up at first: narrow and flat, filling out as it takes air.
      g.scale.set(0.3 + 0.7 * fill, 0.4 + 0.6 * fill, 0.45 + 0.55 * fill);
      rig.last.copy(g.position);
    } else {
      rig.landed += dt;
      const t = Math.min(1, rig.landed / SETTLE);
      // Drifts down onto the ground behind them and collapses.
      g.position.set(rig.last.x, THREE.MathUtils.lerp(rig.last.y, feet.y + 0.1, t * t), rig.last.z);
      g.scale.set(1 + 0.25 * t, 1 - 0.85 * t, 1 + 0.1 * t);
      rig.lines.visible = false;
      if (t >= 1) this.remove(id);
    }
    if (rig.landed === null) this.reel(rig, feet);
  }

  /** Strings the lines from the canopy's ribs to the harness. */
  private reel(rig: Rig, feet: THREE.Vector3): void {
    const g = rig.group;
    g.updateMatrixWorld(true);
    rig.avatar.updateMatrixWorld(true);
    const attr = rig.lines.geometry.getAttribute('position') as THREE.BufferAttribute;
    let n = 0;
    for (const edge of [0.05, 0.95]) {
      for (const u of ANCHORS) {
        anchor.copy(surface(u, edge, false)).applyMatrix4(g.matrixWorld);
        // Left shoulder for the left half of the span, right shoulder for the right (the avatar faces its own yaw).
        const side = u < 0 ? rig.left : rig.right;
        if (side) side.getWorldPosition(harness);
        else harness.set(feet.x, feet.y + 1.45, feet.z);
        attr.setXYZ(n++, anchor.x, anchor.y, anchor.z);
        attr.setXYZ(n++, harness.x, harness.y, harness.z);
      }
    }
    attr.needsUpdate = true;
    rig.lines.geometry.computeBoundingSphere();
    rig.lines.visible = true;
  }

  remove(id: number): void {
    const rig = this.rigs.get(id);
    if (!rig) return;
    this.scene.remove(rig.group);
    this.scene.remove(rig.lines);
    rig.lines.geometry.dispose();
    this.rigs.delete(id);
  }

  dispose(): void {
    for (const id of [...this.rigs.keys()]) this.remove(id);
    this.geometry.dispose();
    this.cloth.dispose();
    this.cord.dispose();
  }

  private build(id: number, avatar: THREE.Object3D): Rig {
    const group = new THREE.Group();
    const mesh = new THREE.Mesh(this.geometry, this.cloth);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    group.add(mesh);
    const lineGeo = new THREE.BufferGeometry();
    lineGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(ANCHORS.length * 2 * 2 * 3), 3));
    const lines = new THREE.LineSegments(lineGeo, this.cord);
    lines.frustumCulled = false;
    this.scene.add(group);
    this.scene.add(lines);
    const rig: Rig = {
      avatar,
      group,
      lines,
      age: 0,
      landed: null,
      yaw: avatar.rotation.y,
      bank: 0,
      last: new THREE.Vector3(),
      left: avatar.getObjectByName('Bip01_L_UpperArm') ?? null,
      right: avatar.getObjectByName('Bip01_R_UpperArm') ?? null,
    };
    this.rigs.set(id, rig);
    return rig;
  }
}
