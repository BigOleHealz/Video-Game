import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/**
 * Weapons authored in code, at real sizes (we have no models for them). Each comes in parts by
 * material so a weapon is two or three draws. Frames: the barrel or blade runs along -Z, +Y up.
 */

const box = (w: number, h: number, d: number, x: number, y: number, z: number, rx = 0): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d);
  if (rx) g.rotateX(rx);
  return g.translate(x, y, z);
};

/** A cylinder along Z from z0 to z1 (z0 > z1), centred at (x, y). */
const tube = (r0: number, r1: number, z0: number, z1: number, x = 0, y = 0, segments = 14): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(r1, r0, z0 - z1, segments, 1);
  g.rotateX(-Math.PI / 2);
  return g.translate(x, y, (z0 + z1) / 2);
};

const merge = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
  // Boxes and cylinders carry different attribute sets once indexed; drop to the shared ones.
  const clean = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    for (const name of Object.keys(n.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'uv') n.deleteAttribute(name);
    return n;
  });
  const out = mergeGeometries(clean)!;
  for (const g of [...parts, ...clean]) if (g !== out) g.dispose();
  return out;
};

/**
 * The Meridian scoped rifle: a bolt-action with a composite stock, about 1.12 m overall, a
 * 610 mm barrel and a 3-12x scope. In the hold's frame: the butt plate at z +0.06 (in the
 * shoulder), the grip at z -0.28, the muzzle at z -1.06.
 */
export function rifleGeometry(): { stock: THREE.BufferGeometry; metal: THREE.BufferGeometry } {
  const stock = merge([
    // Butt, comb and the wrist down to the pistol grip, then the forend under the barrel.
    box(0.042, 0.14, 0.2, 0, -0.075, -0.04),
    box(0.04, 0.05, 0.16, 0, -0.012, -0.08),
    box(0.04, 0.06, 0.12, 0, -0.055, -0.2, 0.25),
    box(0.034, 0.1, 0.045, 0, -0.1, -0.27, 0.35),
    box(0.046, 0.05, 0.46, 0, -0.03, -0.5),
    // Rubber butt pad.
    box(0.044, 0.145, 0.02, 0, -0.075, 0.07),
  ]);
  const metal = merge([
    // Receiver, bolt handle out to the right, trigger guard, box magazine.
    tube(0.018, 0.018, -0.22, -0.48),
    box(0.06, 0.008, 0.008, 0.03, 0.002, -0.3),
    new THREE.SphereGeometry(0.009, 8, 6).translate(0.062, 0.002, -0.3),
    box(0.012, 0.006, 0.06, 0, -0.068, -0.31),
    box(0.03, 0.05, 0.07, 0, -0.07, -0.38),
    // Barrel, tapering to a muzzle brake.
    tube(0.012, 0.009, -0.48, -1.02),
    tube(0.012, 0.012, -1.0, -1.06),
    // Scope: rings, the main tube, the eyepiece and objective bells, and the turrets.
    box(0.01, 0.03, 0.012, 0, 0.033, -0.31),
    box(0.01, 0.03, 0.012, 0, 0.033, -0.44),
    tube(0.0127, 0.0127, -0.27, -0.52, 0, 0.058),
    tube(0.019, 0.019, -0.2, -0.27, 0, 0.058),
    tube(0.0127, 0.026, -0.52, -0.58, 0, 0.058),
    tube(0.026, 0.026, -0.58, -0.64, 0, 0.058),
    box(0.02, 0.022, 0.02, 0, 0.078, -0.38),
    box(0.022, 0.02, 0.02, 0.022, 0.058, -0.38),
  ]);
  return { stock, metal };
}

/**
 * A wooden baseball bat: 84 cm, the regulation 2.6 in (66 mm) barrel tapering to a 25 mm handle and
 * a knob. Lathe-turned, so it is smooth from any side. The knob is at z +0.09, the tip at z -0.75.
 */
export function batGeometry(): THREE.BufferGeometry {
  // (radius, distance from the knob end) down the bat's length.
  const profile: [number, number][] = [
    [0, 0], [0.018, 0.002], [0.021, 0.01], [0.019, 0.018], [0.0125, 0.03], [0.0125, 0.25], [0.014, 0.34],
    [0.02, 0.45], [0.028, 0.56], [0.032, 0.66], [0.033, 0.8], [0.03, 0.83], [0.02, 0.838], [0, 0.84],
  ];
  const g = new THREE.LatheGeometry(profile.map(([r, d]) => new THREE.Vector2(r, d)), 24);
  // Lathe runs along +Y from the knob: point it down -Z, knob just behind the hands.
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0, 0.09);
  return g;
}

/**
 * The arcade sword: a straight double-edged blade 76 cm long with a fuller-less diamond section,
 * a cross guard, a leather-wrapped grip for two hands and a pommel. The guard sits at z -0.17,
 * the point at z -0.93, the pommel at z +0.08.
 */
export function swordGeometry(): { blade: THREE.BufferGeometry; hilt: THREE.BufferGeometry; grip: THREE.BufferGeometry } {
  // Diamond cross-section: edge, ridge, edge, ridge, tapering to the point.
  const stations: [number, number, number][] = [
    // [distance from the guard, half width, half thickness]
    [0, 0.026, 0.0045], [0.25, 0.023, 0.004], [0.55, 0.019, 0.0035], [0.7, 0.012, 0.003], [0.76, 0, 0],
  ];
  const positions: number[] = [];
  const ring = (w: number, t: number, z: number): THREE.Vector3[] => [new THREE.Vector3(w, 0, z), new THREE.Vector3(0, t, z), new THREE.Vector3(-w, 0, z), new THREE.Vector3(0, -t, z)];
  const z0 = -0.175;
  for (let i = 0; i < stations.length - 1; i++) {
    const [d0, w0, t0] = stations[i]!;
    const [d1, w1, t1] = stations[i + 1]!;
    const a = ring(w0, t0, z0 - d0);
    const b = ring(w1, t1, z0 - d1);
    for (let k = 0; k < 4; k++) {
      const n = (k + 1) % 4;
      positions.push(...a[k]!.toArray(), ...b[k]!.toArray(), ...b[n]!.toArray());
      positions.push(...a[k]!.toArray(), ...b[n]!.toArray(), ...a[n]!.toArray());
    }
  }
  // Close the blade's base under the guard.
  const base = ring(stations[0]![1], stations[0]![2], z0);
  positions.push(...base[0]!.toArray(), ...base[2]!.toArray(), ...base[1]!.toArray(), ...base[0]!.toArray(), ...base[3]!.toArray(), ...base[2]!.toArray());
  const blade = new THREE.BufferGeometry();
  blade.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  blade.computeVertexNormals();
  blade.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((positions.length / 3) * 2), 2));
  const hilt = merge([
    // Cross guard with flared ends, and the pommel.
    box(0.2, 0.016, 0.02, 0, 0, -0.165),
    box(0.024, 0.024, 0.024, 0.1, 0, -0.165),
    box(0.024, 0.024, 0.024, -0.1, 0, -0.165),
    new THREE.SphereGeometry(0.022, 12, 8).scale(1, 0.8, 1).translate(0, 0, 0.085),
  ]);
  // A grip long enough for both hands, slightly waisted.
  const grip = merge([tube(0.015, 0.013, 0.065, -0.05), tube(0.013, 0.015, -0.05, -0.155)]);
  return { blade, hilt, grip };
}

/** A rod of radius `r` from point a to point b. */
const rod = (a: readonly number[], b: readonly number[], r: number, segments = 8): THREE.BufferGeometry => {
  const from = new THREE.Vector3(a[0], a[1], a[2]);
  const to = new THREE.Vector3(b[0], b[1], b[2]);
  const g = new THREE.CylinderGeometry(r, r, from.distanceTo(to), segments, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize()));
  return g.translate((from.x + to.x) / 2, (from.y + to.y) / 2, (from.z + to.z) / 2);
};

/** Where the speargun's parts sit, in its own frame: the grip at the origin, the barrel along -Z. */
export const SPEARGUN = {
  /** The muzzle head's front, and the barrel's top line the shaft rides on. */
  muzzleZ: -0.9,
  shaftY: 0.083,
  /** The shaft's notch the loaded bands hook into, and the shaft's length (its tip pokes past the muzzle). */
  notchZ: -0.36,
  shaftLength: 1.2,
  /** Each band runs from the muzzle's side to the notch; scale its group along Z from about 0.1 (slack) to 1 (loaded). */
  bandLength: 0.54,
} as const;

/**
 * A 90 cm band speargun, the kind reef spearos carry: a teak barrel, a polymer pistol grip and
 * muzzle head, a 1.2 m steel shaft riding a track on top, and one amber latex band loop. Real
 * sizes. The grip is at the origin and the barrel runs along -Z, the butt at z +0.12. The shaft and
 * the band come separately so the loading can move them: the shaft's tip is at z 0 in its own
 * geometry (its tail at +shaftLength), and the band starts at z 0 (the muzzle) and runs back to +bandLength.
 */
export function speargunGeometry(): { wood: THREE.BufferGeometry; fittings: THREE.BufferGeometry; shaft: THREE.BufferGeometry; band: THREE.BufferGeometry } {
  const { muzzleZ, shaftY, bandLength } = SPEARGUN;
  const wood = merge([
    // The barrel, 30 mm wide and 36 mm deep, from the butt to the muzzle head.
    box(0.03, 0.036, 0.98, 0, 0.055, (0.12 + muzzleZ + 0.05) / 2),
  ]);
  const fittings = merge([
    // Pistol grip raked back, the trigger guard and trigger, the butt cap, and the muzzle head with its band slots.
    box(0.032, 0.11, 0.046, 0, -0.012, 0.005, 0.3),
    box(0.012, 0.006, 0.07, 0, -0.045, -0.06),
    box(0.012, 0.03, 0.006, 0, -0.03, -0.095),
    box(0.006, 0.026, 0.006, 0, -0.02, -0.05),
    box(0.034, 0.04, 0.025, 0, 0.055, 0.13),
    box(0.056, 0.05, 0.06, 0, 0.06, muzzleZ + 0.03),
    // The shaft's track along the barrel's top.
    box(0.012, 0.006, 0.9, 0, 0.076, (0.06 + muzzleZ) / 2),
  ]);
  // A 6.5 mm shaft with a flopper-style tip, along +Z from the tip at the origin.
  const shaft = merge([
    tube(0.0045, 0.0001, 0.06, 0, 0, 0, 8),
    tube(0.0033, 0.0033, SPEARGUN.shaftLength, 0.06, 0, 0, 8),
    box(0.003, 0.012, 0.025, 0, 0.007, 0.08),
  ]);
  // Two strands of 16 mm latex from either side of the muzzle in to the shaft's notch, and the wishbone across it.
  const band = merge([
    rod([0.03, 0.06 - shaftY, 0], [0.007, 0.004, bandLength], 0.008),
    rod([-0.03, 0.06 - shaftY, 0], [-0.007, 0.004, bandLength], 0.008),
    box(0.02, 0.006, 0.006, 0, 0.006, bandLength),
  ]);
  return { wood, fittings, shaft, band };
}
