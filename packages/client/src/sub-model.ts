import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SUB_HATCH, SUB_HULL, SUB_SEATS, SUB_SIZE } from '@game/shared';

/**
 * The six-person research submersible, authored in code at real sizes from shared/sub.ts (we have no model): a white
 * steel pressure hull with an acrylic bow dome and side viewports, yellow syntactic-foam buoyancy on top, battery pods
 * and skids below, ducted thrusters, a light bar, a manipulator arm over a sample basket, and a sonar mast. Inside:
 * the deck, six seats and the pilot's console, which is all the dome view sees.
 *
 * Three draws: everything opaque is one mesh coloured per vertex, the acrylic is a second, the lamp lenses a third.
 * The sub's frame: +Y up, -Z ahead, +X to starboard.
 */

/** 0 is the full model, 1 the middle distance, 2 the far one: fewer segments, and the small fittings left off. */
export type SubDetail = 0 | 1 | 2;

export interface SubGeometry {
  body: THREE.BufferGeometry;
  glass: THREE.BufferGeometry;
  lamps: THREE.BufferGeometry;
}

/** Where each floodlight's lens sits and points, for the beams (lights come with the sub's view). */
export const SUB_LAMPS: readonly { x: number; y: number; z: number; pitch: number }[] = [
  { x: -0.9, y: 1.52, z: -2.05, pitch: -0.22 },
  { x: -0.3, y: 1.52, z: -2.05, pitch: -0.22 },
  { x: 0.3, y: 1.52, z: -2.05, pitch: -0.22 },
  { x: 0.9, y: 1.52, z: -2.05, pitch: -0.22 },
  { x: -1.05, y: -1.2, z: -2.55, pitch: 0 },
  { x: 1.05, y: -1.2, z: -2.55, pitch: 0 },
];

const WHITE = 0xe9ecec;
const YELLOW = 0xf2b705;
const ORANGE = 0xe8590c;
const DARK = 0x23272b;
const STEEL = 0x9aa3a8;
const SEAT = 0x1c2733;
const DECK = 0x4a5157;
const CONSOLE = 0x2c3136;

const colour = new THREE.Color();

/** Non-indexed, with only position, normal and a flat vertex colour: every part merges with every other. */
function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  if (n !== g) g.dispose();
  for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal') n.deleteAttribute(name);
  colour.setHex(hex, THREE.SRGBColorSpace);
  const count = n.getAttribute('position').count;
  const c = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) c.set([colour.r, colour.g, colour.b], i * 3);
  n.setAttribute('color', new THREE.BufferAttribute(c, 3));
  return n;
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const out = mergeGeometries(parts)!;
  for (const g of parts) g.dispose();
  return out;
}

const tube = (points: [number, number, number][], radius: number, segments: number, radial: number): THREE.BufferGeometry =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((q) => new THREE.Vector3(...q)), false, 'catmullrom', 0.2), segments, radius, radial, false);

/** A cylinder along Z from z0 to z1. */
const alongZ = (radius: number, z0: number, z1: number, radial: number, open = false): THREE.BufferGeometry =>
  new THREE.CylinderGeometry(radius, radius, Math.abs(z1 - z0), radial, 1, open).rotateX(Math.PI / 2).translate(0, 0, (z0 + z1) / 2);

/** A ducted thruster round the origin, its axis along Z: the shroud, the hub and its motor, and four blades. */
function thruster(radius: number, radial: number, blades: boolean): THREE.BufferGeometry[] {
  const parts = [
    tint(new THREE.CylinderGeometry(radius, radius * 0.94, 0.34, radial, 1, true).rotateX(Math.PI / 2), ORANGE),
    tint(new THREE.CylinderGeometry(radius - 0.025, radius * 0.94 - 0.025, 0.34, radial, 1, true).rotateX(Math.PI / 2).scale(-1, 1, 1), DARK),
    tint(new THREE.TorusGeometry(radius - 0.012, 0.022, 6, radial).translate(0, 0, -0.17), ORANGE),
    tint(new THREE.CylinderGeometry(0.075, 0.05, 0.46, Math.max(6, radial / 2)).rotateX(Math.PI / 2).translate(0, 0, 0.04), DARK),
  ];
  if (blades) {
    for (let i = 0; i < 4; i++) parts.push(tint(new THREE.BoxGeometry(radius - 0.06, 0.012, 0.11).translate((radius - 0.06) / 2 + 0.03, 0, 0).rotateX(0.5).rotateZ((i * Math.PI) / 2), STEEL));
    // Two struts hold the hub in the shroud.
    parts.push(tint(new THREE.BoxGeometry(radius * 2 - 0.03, 0.03, 0.05).translate(0, 0, 0.14), DARK), tint(new THREE.BoxGeometry(0.03, radius * 2 - 0.03, 0.05).translate(0, 0, 0.14), DARK));
  }
  return parts;
}

const place = (parts: THREE.BufferGeometry[], m: THREE.Matrix4): THREE.BufferGeometry[] => parts.map((g) => g.applyMatrix4(m));
const at = (x: number, y: number, z: number, rx = 0, ry = 0): THREE.Matrix4 => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(rx, ry, 0, 'YXZ')).setPosition(x, y, z);

/** A seat facing ahead (-Z), its cushion's top at the hips (x, y, z). */
function seat(x: number, y: number, z: number, fine: boolean): THREE.BufferGeometry[] {
  const parts = [
    tint(new THREE.BoxGeometry(0.44, 0.09, 0.44).translate(x, y - 0.05, z), SEAT),
    tint(new THREE.BoxGeometry(0.44, 0.58, 0.08).rotateX(-0.12).translate(x, y + 0.27, z + 0.27), SEAT),
  ];
  if (fine) parts.push(tint(new THREE.BoxGeometry(0.24, 0.16, 0.07).rotateX(-0.12).translate(x, y + 0.66, z + 0.32), SEAT), tint(new THREE.CylinderGeometry(0.035, 0.05, y - 0.1 - SUB_HULL.deck, 8).translate(x, (y - 0.1 + SUB_HULL.deck) / 2, z), DARK));
  return parts;
}

/** The sub's three geometries at a level of detail. The caller owns them (dispose with the view). */
export function buildSubGeometry(detail: SubDetail = 0): SubGeometry {
  const { radius: R, bow, stern, sternDish, wall, deck } = SUB_HULL;
  const round = ([40, 16, 8] as const)[detail];
  const small = ([14, 6, 4] as const)[detail];
  const fine = detail === 0;
  /** Sides of a ring's section. */
  const ring = fine ? 6 : 3;
  const mid = detail <= 1;
  const body: THREE.BufferGeometry[] = [];
  const glass: THREE.BufferGeometry[] = [];
  const lamps: THREE.BufferGeometry[] = [];

  // Pressure hull: the cylinder, its dished aft head, and the dome's flange with its bolt ring.
  body.push(tint(alongZ(R, bow, stern, round, true), WHITE));
  body.push(tint(new THREE.SphereGeometry(R, round, Math.max(4, round / 4), 0, Math.PI * 2, 0, Math.PI / 2).rotateX(Math.PI / 2).scale(1, 1, sternDish / R).translate(0, 0, stern), WHITE));
  body.push(tint(new THREE.TorusGeometry(R + 0.01, 0.07, small / 2 + 3, round).translate(0, 0, bow), STEEL));
  if (mid) for (const z of [-0.4, 1.0]) body.push(tint(new THREE.TorusGeometry(R + 0.012, 0.03, ring, round).translate(0, 0, z), STEEL));
  if (fine) for (let i = 0; i < 24; i++) body.push(tint(new THREE.CylinderGeometry(0.022, 0.022, 0.05, 6).rotateX(Math.PI / 2).translate(Math.cos((i * Math.PI) / 12) * (R + 0.03), Math.sin((i * Math.PI) / 12) * (R + 0.03), bow - 0.05), DARK));

  // The acrylic bow dome: a full hemisphere, so the pilot sees down to the seabed and up to the surface.
  glass.push(new THREE.SphereGeometry(R, round, Math.max(5, round / 2.5), 0, Math.PI * 2, 0, Math.PI / 2).rotateX(-Math.PI / 2).translate(0, 0, bow));

  // Viewports: three a side for the passengers, one in the aft head. Steel seats, flat acrylic.
  const ports: [number, number, number, number][] = [-0.7, 0.3, 1.3].flatMap((z): [number, number, number, number][] => [[-1, 0.3, z, 0], [1, 0.3, z, 0]]);
  for (const [side, y, z] of ports) {
    const a = Math.asin(y / R);
    const x = side * Math.cos(a) * R;
    const m = at(x, y, z, 0, 0).multiply(new THREE.Matrix4().makeRotationZ(side * (-Math.PI / 2 + (side > 0 ? a : -a) * side)));
    if (mid) body.push(...place([tint(new THREE.CylinderGeometry(0.34, 0.37, 0.1, small * 2, 1, true), STEEL), tint(new THREE.TorusGeometry(0.34, 0.03, ring, small * 2).rotateX(Math.PI / 2).translate(0, 0.05, 0), STEEL)], m));
    glass.push(new THREE.CircleGeometry(0.33, small * 2).rotateX(-Math.PI / 2).translate(0, 0.045, 0).applyMatrix4(m));
  }
  if (mid) body.push(tint(new THREE.TorusGeometry(0.3, 0.035, ring, small * 2).translate(0, 0.2, stern + sternDish * 0.93), STEEL));
  glass.push(new THREE.CircleGeometry(0.29, small * 2).rotateY(Math.PI).scale(1, 1, 1).translate(0, 0.2, stern + sternDish * 0.95).rotateY(0));

  // Buoyancy: a block of yellow syntactic foam faired over the hull, the hatch trunk standing through it.
  body.push(tint(new THREE.CapsuleGeometry(0.8, 3.3, Math.max(3, small / 2), round).rotateX(Math.PI / 2).scale(1.7, 0.5, 1).translate(0, 1.2, 0.55), YELLOW));
  body.push(tint(new THREE.CylinderGeometry(SUB_HATCH.radius + 0.08, SUB_HATCH.radius + 0.12, SUB_HATCH.y - 1.0, round, 1, true).translate(0, (SUB_HATCH.y + 1.0) / 2 - 0.04, SUB_HATCH.z), WHITE));
  body.push(tint(new THREE.SphereGeometry(SUB_HATCH.radius + 0.06, round, Math.max(3, small / 3), 0, Math.PI * 2, 0, Math.PI / 2).scale(1, 0.3, 1).translate(0, SUB_HATCH.y - 0.08, SUB_HATCH.z), ORANGE));
  if (mid) body.push(tint(new THREE.TorusGeometry(0.16, 0.018, ring, small * 2).rotateX(Math.PI / 2).translate(0, SUB_HATCH.y + 0.1, SUB_HATCH.z), STEEL), tint(new THREE.CylinderGeometry(0.02, 0.02, 0.1, 6).translate(0, SUB_HATCH.y + 0.06, SUB_HATCH.z), STEEL));

  // Battery and ballast pods either side, low, and the skids under them on four struts each.
  for (const side of [-1, 1]) {
    const x = side * 1.5;
    body.push(tint(new THREE.CapsuleGeometry(0.34, 3.9, Math.max(3, small / 2), Math.max(8, round / 2)).rotateX(Math.PI / 2).translate(x, -0.72, 0.25), YELLOW));
    if (mid) for (const z of [-1.1, 0.25, 1.6]) body.push(tint(new THREE.TorusGeometry(0.35, 0.025, ring, Math.max(8, round / 2)).translate(x, -0.72, z), DARK));
    const sx = side * 1.2;
    body.push(tint(tube([[sx, -1.35, -2.75], [sx, -1.62, -2.3], [sx, -1.7, -1.6], [sx, -1.7, 1.9], [sx, -1.62, 2.5], [sx, -1.4, 2.85]], 0.05, mid ? 16 : 5, mid ? small / 2 + 2 : 3), DARK));
    for (const z of mid ? [-1.6, -0.4, 0.8, 1.9] : [-1.4, 1.6]) body.push(tint(tube([[sx, -1.7, z], [side * 1.32, -1.2, z], [side * 0.98, -0.72, z]], 0.035, mid ? 4 : 2, mid ? 6 : 3), DARK));
    // Pod to hull.
    if (mid) for (const z of [-0.9, 1.4]) body.push(tint(new THREE.BoxGeometry(0.5, 0.07, 0.22).rotateZ(side * -0.5).translate(side * 1.16, -0.52, z), WHITE));
  }

  // The frame round the bow: a guard hoop under and ahead of the dome that carries the basket, arm and low lamps.
  body.push(tint(tube([[-1.2, -1.35, -2.75], [-1.05, -1.2, -3.15], [0, -1.15, -3.3], [1.05, -1.2, -3.15], [1.2, -1.35, -2.75]], 0.045, mid ? 14 : 4, mid ? small / 2 + 2 : 3), DARK));
  if (mid) {
    // Sample basket: a tray of bars with a low rail, ahead of the skids.
    if (fine) for (const x of [-0.6, -0.3, 0, 0.3, 0.6]) body.push(tint(alongZ(0.014, -3.7, -3.0, 5).translate(x, -1.45, 0), STEEL));
    body.push(tint(tube([[-0.68, -1.45, -3.0], [-0.68, -1.45, -3.72], [0.68, -1.45, -3.72], [0.68, -1.45, -3.0]], 0.02, 12, 5), STEEL));
    body.push(tint(tube([[-0.68, -1.27, -3.0], [-0.68, -1.27, -3.72], [0.68, -1.27, -3.72], [0.68, -1.27, -3.0]], 0.016, 12, 5), STEEL));
    for (const [x, z] of [[-0.68, -3.72], [0.68, -3.72], [-0.68, -3.0], [0.68, -3.0]] as const) body.push(tint(new THREE.CylinderGeometry(0.016, 0.016, 0.2, 5).translate(x, -1.36, z), STEEL));
    // Two sample tubes and a lidded box in it.
    if (fine) body.push(tint(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 8).translate(-0.4, -1.3, -3.4), WHITE), tint(new THREE.CylinderGeometry(0.06, 0.06, 0.3, 8).translate(-0.22, -1.3, -3.4), WHITE), tint(new THREE.BoxGeometry(0.34, 0.2, 0.3).translate(0.36, -1.34, -3.36), ORANGE));

    // Manipulator: shoulder on the starboard frame, upper arm, elbow, forearm, wrist and a two-finger claw over the basket.
    const arm: [number, number, number][] = [[0.95, -1.05, -2.9], [0.98, -0.72, -3.25], [0.62, -1.0, -3.62]];
    for (let i = 0; i < arm.length - 1; i++) body.push(tint(tube([arm[i]!, arm[i + 1]!], 0.05, 1, 8), DARK));
    for (const j of arm) body.push(tint(new THREE.SphereGeometry(0.075, 8, 6).translate(...j), STEEL));
    for (const s of [-1, 1]) body.push(tint(new THREE.BoxGeometry(0.02, 0.05, 0.2).rotateY(s * 0.3).translate(0.62 + s * 0.05 - 0.05, -1.07, -3.72), STEEL));
    // Port side: a pan-and-tilt science camera on a short post.
    body.push(tint(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6).translate(-0.95, -0.95, -2.95), DARK), tint(alongZ(0.07, -3.05, -2.8, 10).translate(-0.95, -0.76, 0), WHITE));
    glass.push(new THREE.CircleGeometry(0.06, 10).rotateY(Math.PI).translate(-0.95, -0.76, -3.051));
  }

  // Light bar over the dome on two stanchions, four floods on it, and a low lamp on each side of the bow frame.
  body.push(tint(new THREE.CylinderGeometry(0.035, 0.035, 2.2, 8).rotateZ(Math.PI / 2).translate(0, 1.52, -1.9), DARK));
  for (const x of [-1, 1]) body.push(tint(tube([[x, 1.52, -1.9], [x * 0.95, 1.3, -1.5], [x * 0.8, 1.15, -0.9]], 0.03, mid ? 4 : 2, mid ? 6 : 3), DARK));
  for (const l of SUB_LAMPS) {
    const m = at(l.x, l.y, l.z, l.pitch, 0);
    body.push(...place([tint(new THREE.CylinderGeometry(0.12, 0.09, 0.2, small).rotateX(Math.PI / 2), DARK)], m));
    lamps.push(new THREE.CircleGeometry(0.105, small).rotateY(Math.PI).translate(0, 0, -0.101).applyMatrix4(m));
  }

  // Propulsion: two main thrusters aft on the pods' line, two vertical ones in the foam's shoulders, one athwartships in the tail.
  for (const side of [-1, 1]) {
    body.push(...place(thruster(0.36, Math.max(8, round / 2), fine), at(side * 1.5, -0.05, 3.3)));
    body.push(tint(tube([[side * 1.5, -0.4, 2.3], [side * 1.5, -0.1, 2.9], [side * 1.5, -0.05, 3.3]], 0.05, mid ? 4 : 2, mid ? 6 : 3), DARK));
    if (mid) body.push(...place(thruster(0.26, Math.max(8, round / 2), fine), at(side * 1.42, 1.05, 1.7, Math.PI / 2, 0)));
  }
  if (mid) body.push(...place(thruster(0.22, Math.max(8, round / 2), fine), at(0, 0.95, 3.25, 0, Math.PI / 2)));
  // Tail: a fin and two planes off the aft head, carrying the stern thruster.
  body.push(tint(new THREE.BoxGeometry(0.06, 1.3, 0.9).translate(0, 0.75, 3.0), YELLOW));
  body.push(tint(new THREE.BoxGeometry(2.3, 0.05, 0.6).translate(0, 0.25, 3.15), YELLOW));

  // Mast on the foam aft: sonar head, a strobe, and a whip antenna for the surface.
  if (mid) {
    body.push(tint(new THREE.CylinderGeometry(0.03, 0.04, 0.8, 6).translate(0.35, 2.0, 1.6), DARK), tint(new THREE.SphereGeometry(0.12, 10, 6).scale(1, 0.7, 1).translate(0.35, 2.42, 1.6), DARK));
    body.push(tint(new THREE.CylinderGeometry(0.008, 0.012, 1.05, 5).translate(-0.35, 2.15, 1.9), STEEL), tint(new THREE.CylinderGeometry(0.03, 0.03, 0.1, 6).translate(-0.35, 1.66, 1.9), DARK));
    lamps.push(new THREE.SphereGeometry(0.05, 8, 6).translate(-0.35, 1.74, 1.9));
    // Grab rails along the foam, for the diver climbing to the hatch, and lifting eyes.
    for (const x of [-0.75, 0.75]) body.push(tint(tube([[x, 1.5, -0.9], [x, 1.68, -0.6], [x, 1.68, 0.6], [x, 1.5, 0.9]], 0.018, 8, 5), STEEL));
  }

  // Inside: the lining (seen through the glass), the deck, six seats, and the pilot's console with its two joysticks.
  const inner = R - wall;
  // (Far off, only the deck and the aft bulkhead show through the dome.)
  if (mid) body.push(tint(alongZ(inner, bow, stern, round, true).scale(-1, 1, 1), WHITE));
  body.push(tint(new THREE.CircleGeometry(inner, round).rotateY(Math.PI).translate(0, 0, stern), WHITE));
  const half = Math.sqrt(inner * inner - deck * deck);
  body.push(tint(new THREE.BoxGeometry(half * 2, 0.04, stern - bow + 0.5).translate(0, deck - 0.02, (stern + bow) / 2 - 0.25), DECK));
  if (mid) for (const s of SUB_SEATS) body.push(...seat(s.x, s.y, s.z, fine));
  if (mid) {
    const p = SUB_SEATS[0]!;
    body.push(tint(new THREE.BoxGeometry(0.2, 0.5, 0.3).translate(-0.42, deck + 0.25, p.z - 0.25), CONSOLE), tint(new THREE.BoxGeometry(0.2, 0.5, 0.3).translate(0.42, deck + 0.25, p.z - 0.25), CONSOLE));
    for (const x of [-0.42, 0.42]) body.push(tint(new THREE.CylinderGeometry(0.018, 0.022, 0.16, 6).translate(x, deck + 0.58, p.z - 0.25), DARK), tint(new THREE.SphereGeometry(0.03, 6, 4).translate(x, deck + 0.67, p.z - 0.25), DARK));
    // An overhead panel behind the dome's flange, and the ladder up the trunk.
    body.push(tint(new THREE.BoxGeometry(0.7, 0.08, 0.3).translate(0, 0.98, bow + 0.3), CONSOLE));
    for (const x of [-0.17, 0.17]) body.push(tint(new THREE.CylinderGeometry(0.015, 0.015, 1.5, 5).translate(x, deck + 0.75, SUB_HATCH.z + 0.36), STEEL));
    if (fine) for (let i = 0; i < 5; i++) body.push(tint(new THREE.CylinderGeometry(0.012, 0.012, 0.34, 5).rotateZ(Math.PI / 2).translate(0, deck + 0.25 + i * 0.28, SUB_HATCH.z + 0.36), STEEL));
  }

  const flat = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal') n.deleteAttribute(name);
    return n;
  };
  return { body: merge(body), glass: merge(glass.map(flat)), lamps: merge(lamps.map(flat)) };
}

/** Triangles in a non-indexed geometry. */
export const triangles = (g: THREE.BufferGeometry): number => g.getAttribute('position').count / 3;

export interface SubMaterials {
  body: THREE.Material;
  glass: THREE.Material;
  lamps: THREE.MeshStandardMaterial;
}

/** The three materials, shared by every sub and every level of detail. `lamps.emissiveIntensity` is the floods' switch. */
export function subMaterials(): SubMaterials {
  return {
    body: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.15 }),
    // Thick acrylic: nearly clear, a little blue, bright at grazing angles. Both sides, so the dome reads from inside.
    glass: new THREE.MeshPhysicalMaterial({ color: 0xcfe9f2, roughness: 0.04, metalness: 0, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 }),
    lamps: new THREE.MeshStandardMaterial({ color: 0xfff6dc, emissive: 0xfff2c4, emissiveIntensity: 0, roughness: 0.3 }),
  };
}

/** One sub at one level of detail: three meshes in a group, in the sub's frame. */
export function buildSubModel(detail: SubDetail, materials: SubMaterials): THREE.Group {
  const g = buildSubGeometry(detail);
  const group = new THREE.Group();
  group.name = `sub-lod${detail}`;
  const body = new THREE.Mesh(g.body, materials.body);
  const glass = new THREE.Mesh(g.glass, materials.glass);
  const lamps = new THREE.Mesh(g.lamps, materials.lamps);
  body.castShadow = true;
  glass.renderOrder = 2;
  group.add(body, glass, lamps);
  return group;
}

/** The box the model must stay inside (shared/sub.ts SUB_SIZE), as a Box3. */
export const subBounds = (): THREE.Box3 => new THREE.Box3(new THREE.Vector3(-SUB_SIZE.halfWidth, -SUB_SIZE.below, -SUB_SIZE.ahead), new THREE.Vector3(SUB_SIZE.halfWidth, SUB_SIZE.above, SUB_SIZE.astern));
