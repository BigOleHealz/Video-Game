import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { JetExhaust, type Exhaust } from './jet-exhaust';

/**
 * The jet wing on whoever wears one: a rigid 2 m carbon wing strapped to the back, with four kerosene micro
 * turbines slung under it, a fin at each tip, the fuel pod in the harness between wing and shoulders, and an
 * open-face helmet. Authored in code at real sizes (no clean, unbranded model exists), in our own livery: graphite
 * carbon with a signal-orange band and white fins, no maker's marks.
 *
 * Placed each frame from the body's own line (pelvis to neck, shoulder to shoulder), as the scuba tank is, so it
 * sits right whether the flyer is belly-down in flight or upright on the ground. The exhaust reuses the F-35's
 * shader at a turbine's size, its heat shimmer kept to the main camera (screenOnly) as the repo requires.
 */

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  const clean = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') n.deleteAttribute(name);
    if (!n.attributes.uv) n.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((n.attributes.position!.count) * 2), 2));
    return n;
  });
  const out = mergeGeometries(clean)!;
  for (const g of [...parts, ...clean]) if (g !== out) g.dispose();
  return out;
};

/** Wing planform (m). Frame: +X right, +Y toward the head (the leading edge), +Z out of the back. */
export const WING = {
  /** Tip to tip. */
  span: 2.0,
  rootChord: 0.56,
  tipChord: 0.3,
  /** How far the leading edge sweeps back at the tip. */
  sweep: 0.3,
  /** Thickness as a share of the chord at the root and the tip. */
  rootThickness: 0.12,
  tipThickness: 0.08,
  /** Tips raised (m) for a little dihedral. */
  dihedral: 0.05,
  /** Height of the wing's chord line off the back, and how far the root's leading edge sits up past the chest. */
  standoff: 0.2,
  leadAhead: 0.2,
};

/** The four turbines: span stations (m from the middle), and their nozzle's exit radius. */
export const TURBINE_X = [-0.72, -0.38, 0.38, 0.72] as const;
export const NOZZLE_RADIUS = 0.034;
const TURBINE_LENGTH = 0.32;
const TURBINE_RADIUS = 0.056;
/** How far below the wing's chord line the turbines' axis hangs. */
const TURBINE_DROP = 0.1;

const STATIONS = 17;
const CHORD_POINTS = 12;

/** Where the leading edge, chord and thickness are at span fraction `s` (-1 left tip .. 1 right tip). */
function station(s: number): { le: number; chord: number; thick: number; lift: number } {
  const a = Math.abs(s);
  return {
    le: WING.leadAhead - WING.sweep * a,
    chord: WING.rootChord + (WING.tipChord - WING.rootChord) * a,
    thick: WING.rootThickness + (WING.tipThickness - WING.rootThickness) * a,
    lift: WING.dihedral * a * a,
  };
}

/** A cambered airfoil's half thickness and camber at chord fraction u (NACA 4-digit shape). */
function airfoil(u: number, thick: number): { t: number; c: number } {
  const t = 5 * thick * (0.2969 * Math.sqrt(u) - 0.126 * u - 0.3516 * u * u + 0.2843 * u ** 3 - 0.1036 * u ** 4);
  const m = 0.03;
  const p = 0.4;
  const c = u < p ? (m / (p * p)) * (2 * p * u - u * u) : (m / ((1 - p) ** 2)) * (1 - 2 * p + 2 * p * u - u * u);
  return { t, c };
}

/**
 * The wing's skin between two span fractions, as one lofted surface: each station's section runs from the trailing
 * edge under the wing to the leading edge and back over the top to the trailing edge (separate vertices at the
 * trailing edge, so it stays sharp).
 */
export function wingSkin(from: number, to: number): THREE.BufferGeometry {
  const n = Math.max(2, Math.round((STATIONS - 1) * (to - from) / 2) + 1);
  const loop = CHORD_POINTS * 2 + 1;
  const pos: number[] = [];
  const uv: number[] = [];
  for (let j = 0; j < n; j++) {
    const s = from + ((to - from) * j) / (n - 1);
    const st = station(s);
    for (let i = 0; i < loop; i++) {
      // i = 0 trailing edge (under), CHORD_POINTS leading edge, 2 * CHORD_POINTS trailing edge (over); spaced closer at the nose.
      const k = Math.abs(i - CHORD_POINTS) / CHORD_POINTS;
      const u = k * k;
      const side = i < CHORD_POINTS ? -1 : 1;
      const { t, c } = airfoil(u, st.thick);
      pos.push(s * WING.span * 0.5, st.le - u * st.chord, (c + side * t) * st.chord + st.lift);
      uv.push(i / (loop - 1), (s + 1) / 2);
    }
  }
  const idx: number[] = [];
  for (let j = 0; j < n - 1; j++) {
    for (let i = 0; i < loop - 1; i++) {
      const a = j * loop + i;
      const b = a + loop;
      idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function flipWinding(g: THREE.BufferGeometry): void {
  const index = g.index!;
  for (let i = 0; i < index.count; i += 3) {
    const b = index.getX(i + 1);
    index.setX(i + 1, index.getX(i + 2));
    index.setX(i + 2, b);
  }
  g.computeVertexNormals();
}

/** A flat cap closing the wing at a tip (under the fin). */
function tipCap(s: number): THREE.BufferGeometry {
  const st = station(s);
  const shape = new THREE.Shape();
  for (let i = 0; i <= CHORD_POINTS * 2; i++) {
    const k = Math.abs(i - CHORD_POINTS) / CHORD_POINTS;
    const u = k * k;
    const side = i < CHORD_POINTS ? -1 : 1;
    const { t, c } = airfoil(u, st.thick);
    const y = st.le - u * st.chord;
    const z = (c + side * t) * st.chord + st.lift;
    if (i === 0) shape.moveTo(y, z);
    else shape.lineTo(y, z);
  }
  // Shape in (y, z), turned to face out along x.
  const g = new THREE.ShapeGeometry(shape);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) p.setXYZ(i, s * WING.span * 0.5, p.getX(i), p.getY(i));
  if (s < 0) flipWinding(g);
  g.computeVertexNormals();
  return g;
}

/** A tip fin: a swept trapezoid plate standing up off the wing's top at the tip, toward the trailing edge. */
function fin(s: number): THREE.BufferGeometry {
  const st = station(s);
  const shape = new THREE.Shape();
  const te = st.le - st.chord;
  shape.moveTo(te - 0.02, 0);
  shape.lineTo(st.le - 0.06, 0);
  shape.lineTo(te + 0.04, 0.2);
  shape.lineTo(te - 0.05, 0.2);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: true, bevelThickness: 0.004, bevelSize: 0.004, bevelSegments: 1 });
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const y = p.getX(i);
    const z = p.getY(i);
    const x = p.getZ(i) - 0.006;
    p.setXYZ(i, s * WING.span * 0.5 + x, y, z + st.lift + st.thick * st.chord * 0.3);
  }
  g.computeVertexNormals();
  return g;
}

/** One turbine along -Y (exhaust toward the feet), its intake at the origin. Returns casing, hot section and the dark intake. */
function turbine(): { casing: THREE.BufferGeometry; hot: THREE.BufferGeometry; intake: THREE.BufferGeometry } {
  const r = TURBINE_RADIUS;
  const L = TURBINE_LENGTH;
  // Lathed about +Y with y running from the intake (0) to the nozzle (-L): a rounded lip, the casing, and the nozzle's cone.
  const casingProfile = [
    new THREE.Vector2(r * 0.78, 0.004),
    new THREE.Vector2(r * 0.92, 0.008),
    new THREE.Vector2(r, -0.01),
    new THREE.Vector2(r, -L * 0.62),
    new THREE.Vector2(r * 0.96, -L * 0.66),
  ];
  const hotProfile = [new THREE.Vector2(r * 0.96, -L * 0.66), new THREE.Vector2(r * 0.86, -L * 0.8), new THREE.Vector2(NOZZLE_RADIUS * 1.12, -L), new THREE.Vector2(NOZZLE_RADIUS, -L + 0.004)];
  const casing = merge([
    new THREE.LatheGeometry(casingProfile, 18),
    // The two clamp bands and the pylon up to the wing.
    new THREE.CylinderGeometry(r + 0.003, r + 0.003, 0.014, 18, 1, true).translate(0, -L * 0.18, 0),
    new THREE.CylinderGeometry(r + 0.003, r + 0.003, 0.014, 18, 1, true).translate(0, -L * 0.5, 0),
    new THREE.BoxGeometry(0.014, L * 0.42, TURBINE_DROP).translate(0, -L * 0.34, TURBINE_DROP * 0.5 + r * 0.4),
  ]);
  const hot = merge([new THREE.LatheGeometry(hotProfile, 18)]);
  // The intake: a dark disc a little inside the lip with the starter's spinner in the middle.
  const intake = merge([new THREE.CircleGeometry(r * 0.8, 18).rotateX(-Math.PI / 2).translate(0, -0.012, 0), new THREE.ConeGeometry(r * 0.28, 0.03, 12).translate(0, 0.0, 0)]);
  return { casing, hot, intake };
}

interface WingParts {
  carbon: THREE.BufferGeometry;
  band: THREE.BufferGeometry;
  fins: THREE.BufferGeometry;
  casing: THREE.BufferGeometry;
  hot: THREE.BufferGeometry;
  intake: THREE.BufferGeometry;
  pod: THREE.BufferGeometry;
  webbing: THREE.BufferGeometry;
}

/** The whole wing's geometry in the back's frame, the turbines placed on it. */
export function wingGeometry(): WingParts {
  const bandFrom = 0.68;
  const bandTo = 0.8;
  const carbon = merge([
    wingSkin(-1, -bandTo),
    wingSkin(-bandFrom, 0),
    wingSkin(0, bandFrom),
    wingSkin(bandTo, 1),
    tipCap(-1),
    tipCap(1),
  ]);
  const band = merge([wingSkin(-bandTo, -bandFrom), wingSkin(bandFrom, bandTo)]);
  const fins = merge([fin(-1), fin(1)]);
  const t = turbine();
  const place = (g: THREE.BufferGeometry, x: number): THREE.BufferGeometry => {
    const s = (x / WING.span) * 2;
    const st = station(s);
    // Hung under the wing, its intake a little aft of the leading edge.
    return g.clone().translate(x, st.le - 0.06, st.lift - TURBINE_DROP);
  };
  const casing = merge(TURBINE_X.map((x) => place(t.casing, x)));
  const hot = merge(TURBINE_X.map((x) => place(t.hot, x)));
  const intake = merge(TURBINE_X.map((x) => place(t.intake, x)));
  for (const g of Object.values(t)) g.dispose();
  // The fuel pod and harness frame between wing and back: a rounded tank with the filler cap, and two struts.
  const pod = merge([
    new THREE.CapsuleGeometry(0.11, 0.26, 6, 14).scale(1.3, 1, 0.7).translate(0, -0.08, -0.09),
    new THREE.CylinderGeometry(0.022, 0.022, 0.02, 10).rotateX(Math.PI / 2).translate(0.06, 0.04, -0.01),
  ]);
  // The harness frame: two struts from the wing down to the fuel pod's shoulders (straps round the body would float off
  // a body that isn't this shape, so the pilot's grip on them is left to the pose).
  const webbing = merge([
    new THREE.BoxGeometry(0.03, 0.22, 0.12).translate(0.13, 0.02, -0.08),
    new THREE.BoxGeometry(0.03, 0.22, 0.12).translate(-0.13, 0.02, -0.08),
  ]);
  return { carbon, band, fins, casing, hot, intake, pod, webbing };
}

/** An open-face helmet in the head's frame (+Y up the head, +Z out of the face): the shell and a smoked visor. */
function helmetGeometry(): { shell: THREE.BufferGeometry; visor: THREE.BufferGeometry } {
  const shell = merge([
    new THREE.SphereGeometry(0.135, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62).scale(0.95, 1, 1.08).translate(0, 0.06, -0.01),
    // The chin guard's sides, down past the ears.
    new THREE.CylinderGeometry(0.128, 0.122, 0.11, 20, 1, true, Math.PI * 0.2, Math.PI * 1.6).scale(0.95, 1, 1.08).translate(0, -0.03, -0.01),
  ]);
  const visor = merge([new THREE.SphereGeometry(0.142, 18, 8, -Math.PI * 0.32, Math.PI * 0.64, Math.PI * 0.32, Math.PI * 0.2).scale(0.95, 1, 1.08).translate(0, 0.045, -0.005)]);
  return { shell, visor };
}

/** How the turbines look at a throttle (0..1), pure for tests: off, idle (lit but no thrust) or a share of full thrust. */
export function turbineLook(throttle: number, running: boolean): { visible: boolean; length: number; heat: number } {
  if (!running) return { visible: false, length: 0, heat: 0 };
  const t = Math.min(1, Math.max(0, throttle));
  return { visible: true, length: 0.25 + 0.75 * t, heat: 0.35 + 0.65 * t };
}

interface Rig {
  avatar: THREE.Object3D;
  wing: THREE.Group;
  helmet: THREE.Group;
  exhausts: Exhaust[];
  bones: { pelvis: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone; right: THREE.Bone; left: THREE.Bone } | null;
}

const v = {
  pelvis: new THREE.Vector3(),
  chest: new THREE.Vector3(),
  neck: new THREE.Vector3(),
  head: new THREE.Vector3(),
  r: new THREE.Vector3(),
  l: new THREE.Vector3(),
  up: new THREE.Vector3(),
  right: new THREE.Vector3(),
  back: new THREE.Vector3(),
  at: new THREE.Vector3(),
  m: new THREE.Matrix4(),
  inv: new THREE.Matrix4(),
};

/** The look a wearer's wing is drawn with this frame. */
export interface JetWingLook {
  /** Turbines lit. */
  running: boolean;
  /** 0..1 thrust. */
  throttle: number;
}

export class JetWingView {
  private readonly rigs = new Map<number, Rig>();
  private parts: WingParts | null = null;
  private helmetParts: { shell: THREE.BufferGeometry; visor: THREE.BufferGeometry } | null = null;
  private exhaust: JetExhaust | null = null;
  /**
   * Standard materials only: a clear-coated physical one needs a shader of its own, built while the game runs the
   * first time a wing is seen, and until it is the wing isn't drawn. Graphite carbon, the livery's signal orange and white, turbine titanium, the burnt nozzles, dark intakes and webbing, the helmet's white shell and smoked visor. */
  private readonly carbon = new THREE.MeshStandardNodeMaterial({ color: 0x1b1e22, roughness: 0.3, metalness: 0.2 });
  private readonly orange = new THREE.MeshStandardNodeMaterial({ color: 0xff5a14, roughness: 0.3, metalness: 0 });
  private readonly white = new THREE.MeshStandardNodeMaterial({ color: 0xeef0f2, roughness: 0.3, metalness: 0 });
  private readonly titanium = new THREE.MeshStandardNodeMaterial({ color: 0xb9bec4, roughness: 0.28, metalness: 0.95 });
  private readonly burnt = new THREE.MeshStandardNodeMaterial({ color: 0x6b5a4e, roughness: 0.4, metalness: 0.9 });
  private readonly dark = new THREE.MeshStandardNodeMaterial({ color: 0x0c0d0f, roughness: 0.6, metalness: 0.4 });
  private readonly webbing = new THREE.MeshStandardNodeMaterial({ color: 0x1b2229, roughness: 0.85, metalness: 0 });
  private readonly visor = new THREE.MeshStandardNodeMaterial({ color: 0x20262c, roughness: 0.05, metalness: 0.75 });

  constructor(
    /** Heat shimmer behind the turbines: on tiers that already copy the frame. */
    private readonly shimmer: boolean,
  ) {}

  /** Who is wearing one now, for tests. */
  get wearers(): number {
    return this.rigs.size;
  }

  /** Each frame after the clips run: draw the wing on `avatar` if `on`, take it off otherwise. */
  update(id: number, avatar: THREE.Object3D, on: boolean, look: JetWingLook): void {
    let rig = this.rigs.get(id);
    if (rig && (!on || rig.avatar !== avatar)) {
      this.remove(id);
      rig = undefined;
    }
    if (!on) return;
    rig ??= this.build(id, avatar);
    // The body can arrive after the wing (a dev capsule first, the model once it loads) or be swapped for another look:
    // find its bones again until they're there and while they still belong to it.
    if (!rig.bones || !partOf(rig.bones.pelvis, avatar)) {
      rig.bones = bonesOf(avatar);
      rig.wing.visible = rig.helmet.visible = !!rig.bones;
    }
    if (!rig.bones || !avatar.visible) return;
    const b = rig.bones;
    avatar.updateMatrixWorld(true);
    b.pelvis.getWorldPosition(v.pelvis);
    b.chest.getWorldPosition(v.chest);
    b.neck.getWorldPosition(v.neck);
    b.head.getWorldPosition(v.head);
    b.right.getWorldPosition(v.r);
    b.left.getWorldPosition(v.l);
    v.inv.copy(avatar.matrixWorld).invert();
    // The wing: square to the body as it's drawn (the avatar's own axes, which the flight pose lays belly down), centred
    // on the chest. The shoulders aren't used: a clip's arms (a gun held up) would roll the wing off the body's line.
    v.right.setFromMatrixColumn(avatar.matrixWorld, 0).normalize();
    v.up.setFromMatrixColumn(avatar.matrixWorld, 1).normalize();
    v.back.setFromMatrixColumn(avatar.matrixWorld, 2).normalize();
    v.at.copy(v.chest).addScaledVector(v.back, WING.standoff);
    this.place(rig.wing, v.right, v.up, v.back, v.at);
    // The shoulder line, for the helmet's frame below.
    v.right.subVectors(v.r, v.l).normalize();
    // The helmet on the head, along its own forward.
    v.up.subVectors(v.head, v.neck).normalize();
    v.back.crossVectors(v.right, v.up).normalize();
    v.right.crossVectors(v.up, v.back);
    v.back.negate();
    v.right.negate();
    v.at.copy(v.head).addScaledVector(v.up, 0.07).addScaledVector(v.back, 0.02);
    this.place(rig.helmet, v.right, v.up, v.back, v.at);
    const t = turbineLook(look.throttle, look.running);
    for (const e of rig.exhausts) {
      // Never into the F-35's afterburner range: a micro turbine's exhaust is a faint blue core and heat haze.
      this.exhaust!.set(e, look.throttle * 0.55, 0, look.running, 0);
      if (!t.visible) continue;
      // The F-35's plume is metres long: a micro turbine's is a hand's breadth to half a metre.
      e.plume.scale.z = t.length * 0.55;
      if (e.haze) e.haze.scale.z = 0.4 + 1.2 * t.heat;
    }
  }

  /** The wing's tips in the world (for the display smoke), or false when it isn't drawn on `id`. */
  tips(id: number, left: THREE.Vector3, right: THREE.Vector3): boolean {
    const rig = this.rigs.get(id);
    if (!rig?.bones || !rig.wing.visible) return false;
    rig.wing.updateMatrixWorld();
    const st = station(1);
    left.set(-WING.span * 0.5, st.le - st.chord, st.lift).applyMatrix4(rig.wing.matrixWorld);
    right.set(WING.span * 0.5, st.le - st.chord, st.lift).applyMatrix4(rig.wing.matrixWorld);
    return true;
  }

  remove(id: number): void {
    const rig = this.rigs.get(id);
    if (!rig) return;
    rig.wing.removeFromParent();
    rig.helmet.removeFromParent();
    this.rigs.delete(id);
  }

  dispose(): void {
    for (const id of [...this.rigs.keys()]) this.remove(id);
    if (this.parts) for (const g of Object.values(this.parts)) g.dispose();
    if (this.helmetParts) for (const g of Object.values(this.helmetParts)) g.dispose();
    this.exhaust?.dispose();
    this.parts = null;
    this.helmetParts = null;
    this.exhaust = null;
    for (const m of [this.carbon, this.orange, this.white, this.titanium, this.burnt, this.dark, this.webbing, this.visor]) m.dispose();
  }

  private place(o: THREE.Object3D, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, at: THREE.Vector3): void {
    v.m.makeBasis(x, y, z).setPosition(at);
    o.matrix.multiplyMatrices(v.inv, v.m);
    o.matrixWorldNeedsUpdate = true;
  }

  private build(id: number, avatar: THREE.Object3D): Rig {
    // Built on first sight of a wearer, not at load: most sessions never see one.
    this.parts ??= wingGeometry();
    this.helmetParts ??= helmetGeometry();
    this.exhaust ??= new JetExhaust(NOZZLE_RADIUS, this.shimmer);
    const group = (parts: [THREE.BufferGeometry, THREE.Material][]): THREE.Group => {
      const g = new THREE.Group();
      g.matrixAutoUpdate = false;
      for (const [geo, mat] of parts) {
        const m = new THREE.Mesh(geo, mat);
        m.castShadow = true;
        g.add(m);
      }
      avatar.add(g);
      return g;
    };
    const p = this.parts;
    const wing = group([
      [p.carbon, this.carbon],
      [p.band, this.orange],
      [p.fins, this.white],
      [p.casing, this.titanium],
      [p.hot, this.burnt],
      [p.intake, this.dark],
      [p.pod, this.carbon],
      [p.webbing, this.webbing],
    ]);
    const helmet = group([
      [this.helmetParts.shell, this.white],
      [this.helmetParts.visor, this.visor],
    ]);
    wing.name = 'jet-wing';
    helmet.name = 'jet-wing-helmet';
    // One exhaust per turbine at its nozzle, pointing aft (the exhaust's +z) toward the feet (the wing's -y).
    const exhausts = TURBINE_X.map((x, i) => {
      const e = this.exhaust!.create(id * 4 + i);
      const st = station((x / WING.span) * 2);
      const holder = new THREE.Group();
      holder.position.set(x, st.le - 0.06 - TURBINE_LENGTH, st.lift - TURBINE_DROP);
      holder.rotation.x = Math.PI / 2;
      holder.add(e.group);
      wing.add(holder);
      return e;
    });
    for (const h of wing.children) if (!(h instanceof THREE.Mesh)) h.matrixAutoUpdate = true;
    const bones = bonesOf(avatar);
    wing.visible = helmet.visible = !!bones;
    const rig: Rig = { avatar, wing, helmet, exhausts, bones };
    this.rigs.set(id, rig);
    return rig;
  }
}

type Bones = NonNullable<Rig['bones']>;

/** The bones the wing and helmet ride on, or null while the body has none (a dev capsule, or the model still loading). */
function bonesOf(avatar: THREE.Object3D): Bones | null {
  const get = (n: string) => avatar.getObjectByName(n) as THREE.Bone | undefined;
  const pelvis = get('Bip01_Pelvis');
  const chest = get('Bip01_Spine2') ?? get('Bip01_Spine1');
  const neck = get('Bip01_Neck');
  const head = get('Bip01_Head');
  const right = get('Bip01_R_UpperArm');
  const left = get('Bip01_L_UpperArm');
  return pelvis && chest && neck && head && right && left ? { pelvis, chest, neck, head, right, left } : null;
}

/** Whether `o` is still inside `root` (a model swapped out leaves its bones behind). */
function partOf(o: THREE.Object3D, root: THREE.Object3D): boolean {
  for (let q: THREE.Object3D | null = o; q; q = q.parent) if (q === root) return true;
  return false;
}
