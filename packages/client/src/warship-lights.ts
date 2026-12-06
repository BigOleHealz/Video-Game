import * as THREE from 'three/webgpu';
import { exp, float, length, uniform, uv, vec3 } from 'three/tsl';
import { screenOnly } from './screen-only';

/**
 * The destroyer's navigation lights: no real lights (a light joining the scene re-keys every shader), just soft blooms that
 * glow at night and are dark by day.
 *
 * Under way she shows the international steaming set: a white masthead light on the mast's forward face, a red sidelight
 * on the port bridge wing and a green one on the starboard wing, and a white stern light. Each is seen only across its
 * own arc (COLREGs rule 21), so from her port side the green is hidden. Lying stopped she shows her two all-round white
 * anchor lights instead: one at the jack staff forward, one high aft.
 *
 * Positions are in her hull frame (x to starboard, z aft, bow at -z; heights over the waterline), measured off the model.
 */
export interface NavLight {
  name: string;
  at: readonly [number, number, number];
  colour: readonly [number, number, number];
  /** Arc it shows across, as bearings off the bow (rad, clockwise to starboard): from, to. Omitted: all round. */
  arc?: readonly [number, number];
  /** Shown under way (true) or at anchor (false). */
  underway: boolean;
}

const DEG = Math.PI / 180;
const WHITE = [1, 0.95, 0.85] as const;
export const NAV_LIGHTS: readonly NavLight[] = [
  // The masthead light: 225 degrees, dead ahead to 22.5 degrees abaft either beam.
  { name: 'masthead', at: [0, 35.8, -15.7], colour: WHITE, arc: [-112.5 * DEG, 112.5 * DEG], underway: true },
  { name: 'port', at: [-10.95, 12.3, -17.5], colour: [1, 0.08, 0.04], arc: [-112.5 * DEG, 0], underway: true },
  { name: 'starboard', at: [10.95, 12.3, -17.5], colour: [0.1, 1, 0.35], arc: [0, 112.5 * DEG], underway: true },
  // The stern light on the hangar's aft edge: 135 degrees dead astern.
  { name: 'stern', at: [0, 13.4, 52.9], colour: WHITE, arc: [112.5 * DEG, 247.5 * DEG], underway: true },
  { name: 'anchor-fore', at: [0, 15.6, -75.4], colour: WHITE, underway: false },
  { name: 'anchor-aft', at: [0, 13.6, 52.4], colour: WHITE, underway: false },
];

/** A bloom's size (m across) close to: and how it grows with distance, so it stays a point of light far off. */
const NEAR_SIZE = 0.9;
const GROW = 0.006;
/** Under this speed (m/s) she counts as lying stopped, at anchor. */
export const ANCHORED_SPEED = 0.3;

/** Whether `light` is seen from a viewer at bearing `bearing` off her bow (rad, clockwise to starboard). */
export function navLightSeen(light: NavLight, bearing: number): boolean {
  if (!light.arc) return true;
  let b = bearing;
  while (b < light.arc[0]) b += 2 * Math.PI;
  while (b > light.arc[0] + 2 * Math.PI) b -= 2 * Math.PI;
  return b <= light.arc[1];
}

/** The bearing (rad, clockwise to starboard) off the bow of a ship at (x, z) heading `yaw`, to a viewer at (vx, vz). */
export function bearingOffBow(x: number, z: number, yaw: number, vx: number, vz: number): number {
  // Her bow points along (-sin yaw, -cos yaw); her starboard along (cos yaw, -sin yaw).
  const dx = vx - x;
  const dz = vz - z;
  const ahead = -Math.sin(yaw) * dx - Math.cos(yaw) * dz;
  const starboard = Math.cos(yaw) * dx - Math.sin(yaw) * dz;
  return Math.atan2(starboard, ahead);
}

/** The materials every destroyer's lights share (one per colour), and the night uniform they glow by. */
export class NavLightKit {
  readonly glow = uniform(0);
  private readonly materials = new Map<string, THREE.SpriteNodeMaterial>();

  material(colour: readonly [number, number, number]): THREE.SpriteNodeMaterial {
    const key = colour.join(',');
    let m = this.materials.get(key);
    if (m) return m;
    m = new THREE.SpriteNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false });
    const r = length(uv().sub(0.5)).mul(2);
    const bloom = exp(r.mul(r).mul(-9)).mul(float(1).sub(r).max(0));
    m.colorNode = vec3(...colour).mul(bloom.mul(3)).mul(this.glow);
    m.opacityNode = float(1);
    this.materials.set(key, m);
    return m;
  }

  /** One ship's lights, to hang on her hull frame. */
  lights(): ShipNavLights {
    const group = new THREE.Group();
    group.name = 'nav lights';
    const sprites = NAV_LIGHTS.map((l) => {
      const s = new THREE.Sprite(this.material(l.colour));
      s.name = `nav-${l.name}`;
      s.position.set(...l.at);
      s.renderOrder = 2;
      // Main view only: the water's reflection camera blew a sprite up into a white sheet behind her hull.
      screenOnly(s);
      group.add(s);
      return s;
    });
    return new ShipNavLights(group, sprites);
  }

  setNight(night: number): void {
    this.glow.value = night;
  }

  get night(): number {
    return this.glow.value;
  }

  dispose(): void {
    for (const m of this.materials.values()) m.dispose();
    this.materials.clear();
  }
}

export class ShipNavLights {
  constructor(
    readonly group: THREE.Group,
    readonly sprites: readonly THREE.Sprite[],
  ) {}

  /**
   * Shows the set she'd burn now (under way or at anchor), each light only across its arc from the viewer, sized to stay a
   * point of light at range. Hidden altogether by day, so they cost nothing then.
   */
  update(on: boolean, ship: { x: number; z: number; yaw: number; speed: number }, viewer: { x: number; z: number }): void {
    this.group.visible = on;
    if (!on) return;
    const underway = Math.abs(ship.speed) >= ANCHORED_SPEED;
    const bearing = bearingOffBow(ship.x, ship.z, ship.yaw, viewer.x, viewer.z);
    const size = NEAR_SIZE + Math.hypot(viewer.x - ship.x, viewer.z - ship.z) * GROW;
    NAV_LIGHTS.forEach((l, i) => {
      const s = this.sprites[i]!;
      s.visible = l.underway === underway && navLightSeen(l, bearing);
      s.scale.setScalar(size);
    });
  }
}
