import * as THREE from 'three/webgpu';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ThrownKind } from '@game/shared';

/** A lathe from (radius, height) pairs, up +Y. */
const lathe = (profile: readonly [number, number][], segments: number): THREE.BufferGeometry => new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), segments);

/**
 * A frag grenade like an M67, its centre at the origin and its fuze up +Y: a smooth olive steel ball 64 mm across, the
 * steel fuze body on top with its spoon (the safety lever) running down the side and the pull ring through it.
 */
function grenadeParts(): { body: THREE.BufferGeometry; metal: THREE.BufferGeometry } {
  // A slightly tall ball: 32 mm radius round the middle, the neck where the fuze screws in.
  const body = lathe([[0, -0.034], [0.012, -0.0335], [0.022, -0.029], [0.029, -0.02], [0.032, -0.008], [0.0322, 0.002], [0.03, 0.014], [0.024, 0.024], [0.014, 0.031], [0.0095, 0.033], [0, 0.033]], 20);
  const fuze = lathe([[0, 0.031], [0.0095, 0.031], [0.0095, 0.046], [0.0075, 0.05], [0.0075, 0.056], [0, 0.056]], 14);
  // The spoon: a strip from the fuze head curving down over the ball's shoulder and along its side.
  const strip: THREE.BufferGeometry[] = [];
  const along: [number, number][] = [[0.0, 0.053], [0.012, 0.05], [0.024, 0.036], [0.031, 0.02], [0.034, 0.002], [0.033, -0.014]];
  for (let i = 0; i < along.length - 1; i++) {
    const [x0, y0] = along[i]!;
    const [x1, y1] = along[i + 1]!;
    const len = Math.hypot(x1 - x0, y1 - y0);
    const seg = new THREE.BoxGeometry(0.0022, len, 0.011);
    seg.rotateZ(-Math.atan2(x1 - x0, y1 - y0));
    seg.translate((x0 + x1) / 2 + 0.002, (y0 + y1) / 2, 0);
    strip.push(seg);
  }
  // The ring, through the fuze on the far side from the spoon, standing up.
  const ring = new THREE.TorusGeometry(0.012, 0.0013, 6, 18).translate(-0.017, 0.047, 0);
  const pin = new THREE.CylinderGeometry(0.001, 0.001, 0.02, 5).rotateZ(Math.PI / 2).translate(-0.006, 0.047, 0);
  const metal = mergeGeometries([fuze, ...strip, ring, pin])!;
  for (const g of [fuze, ...strip, ring, pin]) g.dispose();
  return { body, metal };
}

/**
 * A Molotov cocktail, its middle at the origin and its neck up +Y: a dark green wine bottle 30 cm tall, a strip of rag
 * stuffed into the neck and hanging out over the lip.
 */
function molotovParts(): { glass: THREE.BufferGeometry; rag: THREE.BufferGeometry } {
  const glass = lathe([[0, -0.15], [0.03, -0.15], [0.036, -0.146], [0.037, -0.13], [0.037, 0.03], [0.034, 0.05], [0.022, 0.075], [0.0145, 0.095], [0.0135, 0.13], [0.0155, 0.135], [0.0155, 0.142], [0.012, 0.145], [0, 0.145]], 22);
  // In the neck and out of it, then hanging down one side, a little twisted.
  const plug = new THREE.CylinderGeometry(0.012, 0.011, 0.04, 8).translate(0, 0.155, 0);
  const tail = new THREE.BoxGeometry(0.026, 0.07, 0.006, 1, 3, 1);
  const p = tail.attributes.position!;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i);
    // Twist down its length and droop away from the bottle.
    const a = (0.035 - y) * 9;
    const x = p.getX(i);
    p.setXYZ(i, x * Math.cos(a), y, x * Math.sin(a) + p.getZ(i) + (0.035 - y) * 0.25);
  }
  tail.computeVertexNormals();
  tail.translate(0.016, 0.145, 0.004);
  tail.rotateZ(-0.35);
  const rag = mergeGeometries([plug.toNonIndexed(), tail.toNonIndexed()])!;
  plug.dispose();
  tail.dispose();
  return { glass, rag };
}

/**
 * The grenade and the Molotov's geometry and materials, built once and shared by the hand (weapons.ts) and the flight
 * (throwables-view.ts). Each mesh() call is a fresh group drawing the shared buffers.
 */
export class ThrowModels {
  private grenade = grenadeParts();
  private molotov = molotovParts();
  /** Olive drab enamel over steel, worn a little at the edges. */
  private olive = new THREE.MeshStandardNodeMaterial({ color: 0x4a4f32, roughness: 0.55, metalness: 0.35 });
  private steel = new THREE.MeshStandardNodeMaterial({ color: 0x9a9b96, roughness: 0.35, metalness: 0.9 });
  /** Dark bottle-green glass: glossy, nearly black where it's thick. */
  private bottle = new THREE.MeshStandardNodeMaterial({ color: 0x173a20, roughness: 0.06, metalness: 0.1 });
  /** An old cotton rag soaked in fuel. */
  private cloth = new THREE.MeshStandardNodeMaterial({ color: 0xb9a888, roughness: 0.95, metalness: 0 });

  /** A fresh group for one kind of thrown thing, centred on its middle, up +Y. */
  mesh(kind: ThrownKind): THREE.Group {
    const g = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material): void => {
      const m = new THREE.Mesh(geo, mat);
      m.castShadow = true;
      g.add(m);
    };
    if (kind === ThrownKind.Grenade) {
      add(this.grenade.body, this.olive);
      add(this.grenade.metal, this.steel);
    } else {
      add(this.molotov.glass, this.bottle);
      add(this.molotov.rag, this.cloth);
    }
    return g;
  }

  /** Where a Molotov's rag burns, from its middle (m, up its axis). */
  static readonly RAG_TIP = 0.17;

  dispose(): void {
    for (const g of [this.grenade.body, this.grenade.metal, this.molotov.glass, this.molotov.rag]) g.dispose();
    for (const m of [this.olive, this.steel, this.bottle, this.cloth]) m.dispose();
  }
}
