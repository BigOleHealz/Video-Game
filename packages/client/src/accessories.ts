import * as THREE from 'three/webgpu';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { EXTRAS, EYEWEAR, HATS, type Look } from '@game/shared';
import { hatFit, KIPPAH_RISE, kippahDegrees, kippahFit, tonesOf, type BodyFit } from './outfit-dye';
import { bodyOf } from './player-look';

/**
 * Hats, eyewear, a gold chain and a watch (docs/PLAN.md, character customization C4). Authored in code at real sizes
 * (small, simple shapes that need no texture), fitted to each body from what tools/assets/src/body-tones.ts measured
 * in its bind pose: the hat band round the skull and hair, the eyes, the neck and the left wrist.
 *
 * Each piece is placed in the body's bind pose and parented to the bone it moves with (the head, the chest, the
 * forearm), so the clips carry it and nothing runs per frame. Geometry and materials are shared and freed with
 * `disposeAccessories()`.
 */

/** Hats are authored on a reference head: band half widths 10 cm across and 12 cm front to back. */
const REF_X = 0.1;
const REF_Z = 0.12;
/** The reference hats clear a crown this far above the band. */
const REF_CROWN = 0.078;

type Part = [THREE.BufferGeometry, THREE.Material];

const geometries = new Map<string, THREE.BufferGeometry>();
const materials = new Map<string, THREE.Material>();

const material = (key: string, make: () => THREE.Material): THREE.Material => {
  let m = materials.get(key);
  if (!m) materials.set(key, (m = make()));
  return m;
};
const geometry = (key: string, make: () => THREE.BufferGeometry): THREE.BufferGeometry => {
  let g = geometries.get(key);
  if (!g) geometries.set(key, (g = make()));
  return g;
};

const cloth = (colour: number, roughness = 0.92): THREE.Material =>
  material(`cloth-${colour}-${roughness}`, () => new THREE.MeshStandardNodeMaterial({ color: colour, roughness, metalness: 0, side: THREE.DoubleSide }));
const plastic = (colour: number): THREE.Material => material(`plastic-${colour}`, () => new THREE.MeshStandardNodeMaterial({ color: colour, roughness: 0.28, metalness: 0 }));
const metal = (colour: number, roughness = 0.25): THREE.Material => material(`metal-${colour}-${roughness}`, () => new THREE.MeshStandardNodeMaterial({ color: colour, roughness, metalness: 1 }));
const lens = (colour: number, opacity: number): THREE.Material =>
  material(`lens-${colour}-${opacity}`, () => new THREE.MeshStandardNodeMaterial({ color: colour, roughness: 0.04, metalness: 0.2, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));

/** Keeps only position, normal and uv, so pieces merge and never add vertex buffers. */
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

/** Smooth normals across a shape's wrap-around seam (its uv differs there, so the vertices weren't shared). */
const smooth = (g: THREE.BufferGeometry): THREE.BufferGeometry => {
  g.deleteAttribute('uv');
  const out = mergeVertices(g, 1e-5);
  g.dispose();
  out.computeVertexNormals();
  return out;
};

const lathe = (profile: [number, number][], segments: number): THREE.LatheGeometry =>
  new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/** Scales a reference-head shape to front-to-back depth (lathes are round; heads aren't). */
const deepen = (g: THREE.BufferGeometry): THREE.BufferGeometry => g.scale(1, 1, REF_Z / REF_X);

/** A baseball cap: a six-panel dome, the button on top and a curved peak. +Z is forward, y 0 the band. */
function capGeometry(): { crown: THREE.BufferGeometry; peak: THREE.BufferGeometry } {
  // The crown comes down to 4 cm under the band (2 cm lower again at the back, over the occiput) and rises 8.5 cm
  // over it, a little flatter on top than a sphere, its front panels standing up straighter.
  const dome = new THREE.SphereGeometry(1, 60, 14, 0, Math.PI * 2, 0, Math.PI / 2);
  const p = dome.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const h = Math.hypot(x, z);
    // A squarer profile than a sphere (fuller shoulders, a flatter top), and six panels meeting in shallow seams.
    const a = Math.atan2(x, z);
    const seam = Math.abs(((a / (Math.PI / 3)) % 1 + 1.5) % 1 - 0.5) * (Math.PI / 3);
    const groove = 1 - 0.012 * Math.exp(-((seam / 0.05) ** 2)) * Math.min(1, h * 3);
    const hh = h > 1e-6 ? (Math.pow(h, 0.72) / h) * groove : 0;
    const yy = Math.pow(y, 1.2);
    const lift = z > 0 ? 1 + 0.06 * (z * hh) * Math.sin(yy * Math.PI) : 1;
    p.setXYZ(i, x * hh * 0.1, -0.018 + yy * 0.096 - 0.025 * Math.max(0, -z) * (1 - y), z * hh * 0.12 * lift);
  }
  const button = new THREE.SphereGeometry(0.0075, 10, 6).scale(1, 0.45, 1).translate(0, 0.077, 0);
  // The peak: from the crown's front edge out 7 cm, curving down a little at its sides and dipping toward its edge.
  const cols = 24, rows = 6, span = 1.0;
  const pos: number[] = [], uv: number[] = [], index: number[] = [];
  for (let i = 0; i <= cols; i++) {
    const a = -span + (2 * span * i) / cols;
    const reach = 0.07 * Math.max(0, Math.cos((a / span) * (Math.PI / 2))) ** 0.7;
    for (let j = 0; j <= rows; j++) {
      const t = j / rows;
      const x = Math.sin(a) * (0.1 + 0.004 * t) + Math.sin(a) * reach * t * 0.25;
      const z = Math.cos(a) * 0.12 + reach * t;
      const y = -0.018 - t * 0.006 - 0.014 * (a / span) ** 2 * t - 0.004 * t * t;
      pos.push(x, y, z);
      uv.push(i / cols, t);
    }
  }
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const k = i * (rows + 1) + j;
    index.push(k, k + 1, k + rows + 1, k + 1, k + rows + 2, k + rows + 1);
  }
  const peak = new THREE.BufferGeometry();
  peak.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  peak.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  peak.setIndex(index);
  peak.computeVertexNormals();
  return { crown: merge([smooth(dome), button]), peak: merge([peak]) };
}

/** A knit beanie with a folded cuff; the ribs are in the shape, so it needs no texture. */
function beanieGeometry(): THREE.BufferGeometry {
  const g = lathe([[0.1, -0.036], [0.104, -0.033], [0.105, -0.006], [0.103, 0.0], [0.1, 0.002], [0.1, 0.02], [0.095, 0.046], [0.084, 0.07], [0.061, 0.089], [0.032, 0.099], [0.001, 0.102]], 112);
  const p = g.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const fade = Math.max(0, Math.min(1, (0.085 - y) / 0.03));
    const rib = 1 + 0.018 * Math.cos(Math.atan2(x, z) * 28) * fade;
    p.setXYZ(i, x * rib, y, z * rib);
  }
  deepen(g);
  return merge([smooth(g)]);
}

/** A cotton bucket hat: a soft crown and a brim that slopes down all round. */
function bucketGeometry(): THREE.BufferGeometry {
  const g = lathe([[0.148, -0.04], [0.139, -0.036], [0.121, -0.028], [0.106, -0.021], [0.102, -0.016], [0.102, 0.04], [0.096, 0.07], [0.083, 0.083], [0.05, 0.089], [0.001, 0.09]], 48);
  deepen(g);
  return merge([smooth(g)]);
}

/** A fedora: a pinched, dented crown, a ribbon and a brim snapped down in front and up at the back. */
function fedoraGeometry(): { crown: THREE.BufferGeometry; brim: THREE.BufferGeometry; band: THREE.BufferGeometry } {
  const crown = lathe([[0.108, -0.012], [0.105, 0.03], [0.102, 0.065], [0.094, 0.097], [0.08, 0.104], [0.05, 0.098], [0.02, 0.093], [0.001, 0.093]], 48);
  const p = crown.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const front = Math.max(0, z / Math.max(Math.hypot(x, z), 1e-4)) ** 2;
    const pinch = 1 - 0.2 * Math.max(0, (y - 0.05) / 0.05) * front;
    p.setX(i, x * pinch);
  }
  deepen(crown);
  const brim = lathe([[0.108, -0.012], [0.126, -0.013], [0.148, -0.01], [0.159, -0.004], [0.162, 0.003]], 48);
  const q = brim.attributes.position!;
  for (let i = 0; i < q.count; i++) {
    const x = q.getX(i), y = q.getY(i), z = q.getZ(i);
    const r = Math.hypot(x, z);
    const out = Math.max(0, (r - 0.108) / 0.054);
    const c = z / Math.max(r, 1e-4);
    q.setY(i, y - 0.016 * out * Math.max(0, c) ** 2 + 0.01 * out * Math.max(0, -c) ** 2);
  }
  deepen(brim);
  const band = deepen(new THREE.CylinderGeometry(0.1065, 0.1085, 0.022, 48, 1, true).translate(0, -0.0005, 0));
  for (const g of [crown, brim, band]) g.translate(0, -0.022, 0);
  return { crown: merge([smooth(crown)]), brim: merge([smooth(brim)]), band: merge([band]) };
}

/**
 * The Hasidic weekday hat: a black felt crown standing well over the head, rounded on top with no pinch, and a wide
 * flat brim turned up a touch at its edge, with a grosgrain band.
 */
function brimGeometry(): { crown: THREE.BufferGeometry; brim: THREE.BufferGeometry; band: THREE.BufferGeometry } {
  const crown = lathe([[0.108, -0.012], [0.107, 0.03], [0.104, 0.07], [0.099, 0.097], [0.088, 0.112], [0.065, 0.119], [0.035, 0.121], [0.001, 0.121]], 56);
  deepen(crown);
  const brim = lathe([[0.108, -0.012], [0.13, -0.0125], [0.152, -0.012], [0.168, -0.0095], [0.175, -0.005], [0.176, -0.002]], 56);
  deepen(brim);
  const band = deepen(new THREE.CylinderGeometry(0.1072, 0.1082, 0.026, 56, 1, true).translate(0, 0.001, 0));
  for (const g of [crown, brim, band]) g.translate(0, -0.022, 0);
  return { crown: merge([smooth(crown)]), brim: merge([smooth(brim)]), band: merge([band]) };
}

/**
 * A shtreimel: a broad ring of fur round a black velvet cap, worn on Shabbat and festivals. The fur is the shape: the
 * tails stand in soft flutes round the ring, uneven in height, so it needs no texture.
 */
function shtreimelGeometry(): { fur: THREE.BufferGeometry; velvet: THREE.BufferGeometry } {
  // Outside up from the band, over the rounded top and down the inside to the velvet: 14 cm across the head, 30 cm
  // across the fur, about 9 cm high (taller on a body whose crown stands higher).
  const fur = lathe([[0.104, -0.016], [0.12, -0.02], [0.137, -0.011], [0.148, 0.008], [0.152, 0.03], [0.149, 0.05], [0.14, 0.066], [0.125, 0.074], [0.112, 0.071], [0.105, 0.063], [0.101, 0.052]], 160);
  const p = fur.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const r = Math.hypot(x, z);
    const a = Math.atan2(x, z);
    // How far out on the ring: the tails stand up most on its outer top, least where it meets the head.
    const out = Math.max(0, Math.min(1, (r - 0.104) / 0.05));
    const flute = 0.005 * Math.cos(a * 36 + 2.2 * Math.sin(a * 5) + y * 18) + 0.003 * Math.cos(a * 83 + 1.7) + 0.0025 * Math.sin(a * 151 + 4 * Math.sin(a * 3));
    const lift = (0.006 * Math.sin(a * 7 + 1.3) + 0.004 * Math.sin(a * 13)) * out * Math.max(0, (y - 0.03) / 0.045);
    const k = 1 + (flute * out) / Math.max(r, 1e-4);
    p.setXYZ(i, x * k, y + lift, z * k);
  }
  deepen(fur);
  const velvet = lathe([[0.104, 0.05], [0.09, 0.056], [0.06, 0.06], [0.001, 0.061]], 48);
  deepen(velvet);
  for (const g of [fur, velvet]) g.translate(0, -0.016, 0);
  return { fur: merge([smooth(fur)]), velvet: merge([smooth(velvet)]) };
}

/**
 * A kippah (yarmulke): a thin skullcap lying on the crown, not a band round the head. A cap of the same dome the
 * skull makes (10 by 12 cm, 7.8 cm high), up to 50 degrees either side of the top (kippahDegrees): about 16 cm
 * across, a couple of millimetres thick with a rolled edge. Reference-head units, y 0 the band like every hat.
 */
function kippahGeometry(degrees: number): THREE.BufferGeometry {
  const KIPPAH_ANGLE = (degrees * Math.PI) / 180;
  const steps = 14;
  const thick = 0.0025;
  // The dome is a sphere-like skull 9.5 cm high from its middle, its top at the crown's height.
  const at = (a: number, r: number, h: number): [number, number] => [r * Math.sin(a), h - KIPPAH_RISE * (1 - Math.cos(a)) * (h / REF_CROWN)];
  const profile: [number, number][] = [];
  // Up the inside from the crown's top to the rim, over the rolled edge, and back up the outside to the top.
  for (let i = 0; i <= steps; i++) {
    const [x, y] = at(KIPPAH_ANGLE * (i / steps), REF_X - thick, REF_CROWN - thick);
    profile.push([x, y]);
  }
  const [rx, ry] = at(KIPPAH_ANGLE, REF_X, REF_CROWN);
  profile.push([rx - 0.0006, ry - 0.0016], [rx, ry]);
  for (let i = steps - 1; i >= 0; i--) profile.push(at(KIPPAH_ANGLE * (i / steps), REF_X, REF_CROWN));
  profile[0] = [0.0001, profile[0]![1]];
  profile[profile.length - 1] = [0.0001, profile[profile.length - 1]![1]];
  const g = lathe(profile, 72);
  deepen(g);
  return merge([smooth(g)]);
}

function hatParts(kind: string, degrees = 50): Part[] {
  const [shape, colour] = kind.split('-') as [string, string];
  if (shape === 'kippah') {
    const hex = ({ black: 0x16171a, white: 0xeeece4, navy: 0x1b2a4e, blue: 0x2456c8, burgundy: 0x5e1a24 } as Record<string, number>)[colour] ?? 0x16171a;
    // Suede in black, knit in the rest.
    return [[geometry(`kippah-${degrees}`, () => kippahGeometry(degrees)), cloth(hex, colour === 'black' ? 0.78 : 0.97)]];
  }
  if (shape === 'cap') {
    const hex = ({ black: 0x1d1e21, red: 0xa8232a, navy: 0x1d2a48, white: 0xe9e7e1 } as Record<string, number>)[colour] ?? 0x1d1e21;
    const g = geometry('cap', () => {
      const { crown, peak } = capGeometry();
      geometries.set('cap-peak', peak);
      return crown;
    });
    return [[g, cloth(hex)], [geometries.get('cap-peak')!, cloth(hex)]];
  }
  if (shape === 'beanie') return [[geometry('beanie', beanieGeometry), cloth(colour === 'grey' ? 0x6d6f73 : 0x1b1c1e, 1)]];
  if (shape === 'bucket') return [[geometry('bucket', bucketGeometry), cloth(0xa69a78)]];
  if (shape === 'brim') {
    const g = geometry('brim', () => {
      const { crown, brim, band } = brimGeometry();
      geometries.set('brim-brim', brim);
      geometries.set('brim-band', band);
      return crown;
    });
    const felt = cloth(0x141416, 0.75);
    return [[g, felt], [geometries.get('brim-brim')!, felt], [geometries.get('brim-band')!, cloth(0x0b0b0c, 0.5)]];
  }
  if (shape === 'shtreimel') {
    const g = geometry('shtreimel', () => {
      const { fur, velvet } = shtreimelGeometry();
      geometries.set('shtreimel-velvet', velvet);
      return fur;
    });
    return [[g, cloth(0x5a361c, 1)], [geometries.get('shtreimel-velvet')!, cloth(0x101012, 0.95)]];
  }
  const g = geometry('fedora', () => {
    const { crown, brim, band } = fedoraGeometry();
    geometries.set('fedora-brim', brim);
    geometries.set('fedora-band', band);
    return crown;
  });
  const felt = colour === 'straw' ? cloth(0xcdb47f, 0.85) : cloth(0x1f1f22, 0.8);
  return [[g, felt], [geometries.get('fedora-brim')!, felt], [geometries.get('fedora-band')!, cloth(colour === 'straw' ? 0x2a2420 : 0x0d0d0e, 0.6)]];
}

/** A lens outline (x right, y up), centred, for the right eye; the left mirrors it. */
function outline(kind: string): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const n = 36;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    const c = Math.cos(t), s = Math.sin(t);
    if (kind === 'round') {
      pts.push(new THREE.Vector2(0.022 * c, 0.022 * s));
    } else if (kind === 'aviators') {
      // A teardrop: a flat brow, the bottom dropping lowest toward the nose (inner side is -x for the right lens).
      const inner = Math.max(0, -c);
      pts.push(new THREE.Vector2(0.028 * c, s > 0 ? 0.019 * s ** 0.8 : -(0.023 + 0.008 * inner) * (-s) ** 0.9));
    } else {
      // Wayfarer-like: a rounded trapezoid, wider at the brow.
      const k = 0.5;
      const sx = Math.sign(c) * Math.abs(c) ** k, sy = Math.sign(s) * Math.abs(s) ** k;
      const w = kind === 'tortoise' ? 0.024 : 0.026;
      pts.push(new THREE.Vector2((s > 0 ? w : w - 0.004) * sx, (kind === 'tortoise' ? 0.017 : 0.019) * sy));
    }
  }
  return pts;
}

/** Glasses for one head: lenses and rims round the eyes, a bridge, and arms back to the ears. +Z forward, origin between the eyes on the brow. */
function glassesParts(kind: string, fit: BodyFit): Part[] {
  const half = Math.min(0.088, Math.max(0.068, fit.temple)) + 0.003;
  const reach = Math.max(0.07, Math.abs(fit.cz - fit.eyeZ));
  const key = `${kind}:${half.toFixed(3)}:${reach.toFixed(3)}`;
  const wire = kind === 'aviators' || kind === 'round';
  const rim = wire ? 0.0012 : 0.0026;
  const lensAt = 0.032;
  const z = 0.012;
  const frame = geometry(`glasses-frame-${key}`, () => {
    const parts: THREE.BufferGeometry[] = [];
    const shape = outline(kind);
    // The right lens sits at +x with its inner side (-x in the outline) toward the nose; the left mirrors it.
    for (const side of [1, -1]) {
      const pts = shape.map((p) => new THREE.Vector3(side * (lensAt + p.x), p.y, z));
      parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 48, rim, wire ? 4 : 5, true));
    }
    const outer = Math.max(...shape.filter((p) => p.y > 0).map((p) => p.x));
    // The bridge (two for aviators), then the arms from the hinge back over the ears.
    const bridgeY = wire ? 0.006 : 0.009;
    const inner = lensAt - (kind === 'round' ? 0.022 : 0.024);
    parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-inner, bridgeY, z), new THREE.Vector3(0, bridgeY + 0.004, z + 0.002), new THREE.Vector3(inner, bridgeY, z)]), 10, rim, 5));
    if (kind === 'aviators') parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([new THREE.Vector3(-inner - 0.002, 0.016, z), new THREE.Vector3(0, 0.017, z + 0.001), new THREE.Vector3(inner + 0.002, 0.016, z)]), 10, rim, 4));
    const hingeX = lensAt + outer;
    for (const side of [1, -1]) {
      const pts = [
        new THREE.Vector3(side * hingeX, 0.01, z),
        new THREE.Vector3(side * half, 0.009, z - 0.012),
        new THREE.Vector3(side * half, 0.006, -reach + 0.025),
        new THREE.Vector3(side * (half - 0.004), -0.012, -reach - 0.006),
      ];
      parts.push(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 16, wire ? 0.0011 : 0.0021, wire ? 4 : 5));
    }
    return merge(parts);
  });
  const glass = geometry(`glasses-lens-${kind}`, () => {
    const parts: THREE.BufferGeometry[] = [];
    for (const side of [1, -1]) {
      const pts = outline(kind).map((p) => new THREE.Vector2(side * lensAt + side * p.x, p.y));
      if (side < 0) pts.reverse();
      parts.push(new THREE.ShapeGeometry(new THREE.Shape(pts)).translate(0, 0, z));
    }
    return merge(parts);
  });
  const frameMat = kind === 'aviators' ? metal(0xc8a55a) : kind === 'round' ? metal(0x3a3c40, 0.35) : kind === 'tortoise' ? plastic(0x4a2814) : plastic(0x0e0e10);
  const lensMat = kind === 'shades' ? lens(0x060708, 0.92) : kind === 'aviators' ? lens(0x26301f, 0.85) : lens(0xf4f8ff, 0.1);
  return [[frame, frameMat], [glass, lensMat]];
}

/** The chain: a fine gold rope round the neck, along the path measured for this body (model space). */
function chainGeometry(id: string, fit: BodyFit): THREE.BufferGeometry {
  return geometry(`chain-${id}`, () => {
    const curve = new THREE.CatmullRomCurve3(fit.chain.map((p) => new THREE.Vector3(p[0], p[1], p[2])), true, 'centripetal');
    return merge([new THREE.TubeGeometry(curve, 96, 0.0028, 6, true)]);
  });
}

/** The watch on the left wrist, in a frame with X along the wrist's long axis, Z up the arm toward the hand, Y out of the back of the hand. */
function watchParts(id: string, fit: BodyFit): { strap: THREE.BufferGeometry; steel: THREE.BufferGeometry; face: THREE.BufferGeometry } {
  const w = fit.watch;
  const strap = geometry(`watch-strap-${id}`, () => merge([new THREE.CylinderGeometry(1, 1, 0.018, 32, 1, true).rotateX(Math.PI / 2).scale(w.a + 0.003, w.b + 0.003, 1)]));
  const steel = geometry(`watch-case-${id}`, () =>
    merge([
      new THREE.CylinderGeometry(0.0175, 0.0185, 0.009, 28).translate(0, w.rb + 0.005, 0),
      new THREE.TorusGeometry(0.0168, 0.0018, 6, 28).rotateX(Math.PI / 2).translate(0, w.rb + 0.0095, 0),
      new THREE.CylinderGeometry(0.0025, 0.0025, 0.004, 8).rotateZ(Math.PI / 2).translate(0.0195, w.rb + 0.005, 0),
    ]),
  );
  const face = geometry(`watch-face-${id}`, () => merge([new THREE.CircleGeometry(0.0155, 28).rotateX(-Math.PI / 2).translate(0, w.rb + 0.0097, 0)]));
  return { strap, steel, face };
}

/** Parents `parts` to `boneName`, placed at `place` in the body's bind pose (model space). */
function attach(model: THREE.Object3D, boneName: string, parts: Part[], place: THREE.Matrix4): void {
  const bone = model.getObjectByName(boneName);
  if (!bone) return;
  model.updateMatrixWorld(true);
  const rel = new THREE.Matrix4().copy(model.matrixWorld).invert().multiply(bone.matrixWorld);
  const local = rel.invert().multiply(place);
  const group = new THREE.Group();
  group.name = 'accessory';
  group.matrixAutoUpdate = false;
  group.matrix.copy(local);
  for (const [g, m] of parts) {
    const mesh = new THREE.Mesh(g, m);
    mesh.castShadow = !(m as THREE.MeshStandardNodeMaterial).transparent;
    mesh.frustumCulled = false;
    group.add(mesh);
  }
  bone.add(group);
}

const faceTurn = (fit: { faceZ: number }): THREE.Quaternion => new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), fit.faceZ < 0 ? Math.PI : 0);

/**
 * Puts a look's accessories on a body built from its model, in its bind pose (call it before any clip plays, like
 * the dye). A look without any leaves the body as loaded.
 */
export function dressBody(model: THREE.Object3D, look: Look): void {
  dressModel(model, bodyOf(look).model, look);
}

/** Puts the accessories of `look` (its hat, eyewear and extras; its body is ignored) on a body built from `modelId`. */
export function dressModel(model: THREE.Object3D, modelId: string, look: Pick<Look, 'hat' | 'eyes' | 'extras'>): void {
  const body = { model: modelId };
  const t = tonesOf(body.model);
  if (!t?.fit) return;
  const fit = t.fit;
  const turn = faceTurn(t);
  const hat = look.hat ? HATS[look.hat - 1] : undefined;
  if (hat) {
    // Round the skull and the hair hugging it (thick hair goes under it, see hatFit). A few millimetres of room: knit
    // ribs and seams must not dip into the forehead. A bun pokes out of the back, as it does from a real cap.
    const h = hatFit(fit);
    if (hat.kind.startsWith('kippah')) {
      // Snug to the scalp, a little toward the back like a worn kippah: 6 mm of room under the cap's shell, not the hat's 1 cm.
      const k = kippahFit(fit, t.faceZ);
      attach(model, 'Bip01_Head', hatParts(hat.kind, kippahDegrees(k.rx)), new THREE.Matrix4().compose(new THREE.Vector3(k.cx, k.band, k.cz), turn, new THREE.Vector3(k.rx / REF_X, k.crown / REF_CROWN, k.rz / REF_Z)));
    } else {
    const sx = (h.rx + 0.004) / REF_X, sz = (h.rz + 0.006) / REF_Z;
    // Taller only where the head stands up under it.
    const sy = Math.max(1, h.crown / REF_CROWN);
    attach(model, 'Bip01_Head', hatParts(hat.kind), new THREE.Matrix4().compose(new THREE.Vector3(h.cx, h.band, h.cz), turn, new THREE.Vector3(sx, sy, sz)));
    }
  }
  const eyes = look.eyes ? EYEWEAR[look.eyes - 1] : undefined;
  if (eyes) attach(model, 'Bip01_Head', glassesParts(eyes.kind, fit), new THREE.Matrix4().compose(new THREE.Vector3(fit.cx, fit.eyeY, fit.eyeZ), turn, new THREE.Vector3(1, 1, 1)));
  EXTRAS.forEach((extra, bit) => {
    if (!(look.extras & (1 << bit))) return;
    if (extra.kind === 'chain') attach(model, 'Bip01_Spine2', [[chainGeometry(body.model, fit), metal(0xd8b04c, 0.22)]], new THREE.Matrix4());
    if (extra.kind === 'watch') {
      const w = fit.watch;
      const z = new THREE.Vector3(...(w.dir as [number, number, number]));
      const y = new THREE.Vector3(...(w.back as [number, number, number]));
      const x = new THREE.Vector3().crossVectors(y, z).normalize();
      y.crossVectors(z, x);
      // The strap is an ellipse on the wrist's own long axis: turn it into the frame by that axis's angle about Z.
      const along = new THREE.Vector3(...(w.axis as [number, number, number]));
      const angle = Math.atan2(along.dot(y), along.dot(x));
      const frame = new THREE.Matrix4().makeBasis(x, y, z).setPosition(w.at[0]!, w.at[1]!, w.at[2]!);
      const p = watchParts(body.model, fit);
      attach(model, 'Bip01_L_Forearm', [[p.steel, metal(0xc9ccd0, 0.2)], [p.face, plastic(0x14181d)]], frame);
      attach(model, 'Bip01_L_Forearm', [[p.strap, cloth(0x1a1512, 0.6)]], frame.clone().multiply(new THREE.Matrix4().makeRotationZ(angle)));
    }
  });
}

/** Every accessory geometry made so far (shared, one per kind and body: bounded, freed with disposeAccessories). */
export const accessoryGeometries = (): Iterable<THREE.BufferGeometry> => geometries.values();

/** Frees every accessory's geometry and materials (a world or the editor closing). */
export function disposeAccessories(): void {
  for (const g of geometries.values()) g.dispose();
  for (const m of materials.values()) m.dispose();
  geometries.clear();
  materials.clear();
}
