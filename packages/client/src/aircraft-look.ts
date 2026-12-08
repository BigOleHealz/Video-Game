import * as THREE from 'three/webgpu';
import { atan, float, fract, max, mix, fwidth, length, mx_noise_float, positionGeometry, pow, smoothstep, texture, uv, vec3 } from 'three/tsl';
import { VehicleModel } from '@game/shared';
import { bearingOffBow, navLightSeen, type NavLightKit } from './warship-lights';
import { screenOnly } from './screen-only';

/**
 * The military aircraft's finish and lights, on top of their models:
 *
 * - The F-35B's paint. Its model's skin textures are a near-flat grey, so it read as a plastic toy (#934). The paint is
 *   an even stealth grey with soft weathering, the model's own panel outlines (from its normal map) as fine seams with
 *   relief, and its low-visibility markings; the canopy is the real jet's gold-tinted glass.
 * - The rotor blur discs (#948): a near-clear disc with one soft smear trailing each blade, standing in for the blades once
 *   the rotor is turning fast (a screen capture always strobes real blades into looking still). The disc turns slowly
 *   (ROTOR_SMEAR_REV), as a filmed rotor's blades drift, so the smears never flicker frame to frame.
 * - Navigation lights (#947): red to port, green to starboard, a white tail light, flashing red anti-collision beacons
 *   and white strobes, as soft blooms that glow at night and are dark (hidden) by day. No real lights: a light joining the
 *   scene re-keys every shader.
 */

/** The F-35 skin textures' mean colour (linear). Within a hair of it is the texture's weathering noise; far off it, the markings. */
const SKIN_MEAN = vec3(0.0786, 0.0885, 0.0954);
/**
 * How far off the mean (linear) a texel must be to count as a marking. The model's weathering is three palette greys
 * about 2/255 apart in blocky blobs a few texels wide: lifted, as #986 did, they drew as a pixelated digital camouflage
 * (the jet's "low detail up close"). The roundels, numbers and tail flash are ten times further off.
 */
const MARK_FROM = 0.006;
const MARK_FULL = 0.02;
/** The markings' contrast against the paint (low-visibility greys, as on the real jet). */
const MARK_LIFT = 1.4;
/** The paint's grey (linear): FS 36170-ish, a touch darker than the model's. */
const SKIN = vec3(0.052, 0.058, 0.063);
/** How far the model's normal map (its real panel, door and access-plate outlines) tilts the light, past its own scale. */
const PANEL_RELIEF = 1.6;

/**
 * The F-35's painted skin, for one of its model's three skin materials (top, side and bottom views): an even stealth
 * grey, weathered in soft patches a metre or so across (in the model's own metres, so it never shows texels), the panel,
 * door and access-plate outlines from the model's normal map drawn in as fine darker seams with their own relief, and the
 * low-visibility markings kept from its texture.
 */
export function f35Skin(base: THREE.MeshStandardMaterial): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = `${base.name} (painted)`;
  const p = positionGeometry;
  // Soft weathering: broad patches and a finer mottle, a few per cent either way, as worn radar-absorbent coating.
  const broad = mx_noise_float(p.mul(0.55));
  const fine = mx_noise_float(p.mul(2.7).add(7.3));
  const weather = broad.mul(0.08).add(fine.mul(0.03)).add(1);
  // The markings, where the texture is far off its mean; the weathering blobs near it are left out.
  const tex = base.map ? texture(base.map, uv()).rgb : SKIN_MEAN;
  const off = tex.sub(SKIN_MEAN);
  const mark = smoothstep(MARK_FROM, MARK_FULL, length(off));
  // The panel outlines: wherever the normal map tilts off flat. Faded out once a seam would be finer than a pixel.
  const seam = base.normalMap ? smoothstep(0.06, 0.3, length(texture(base.normalMap, uv()).xy.mul(2).sub(1))).mul(float(1).sub(smoothstep(0.004, 0.02, fwidth(uv().x)))) : float(0);
  if (base.normalMap) {
    m.normalMap = base.normalMap;
    m.normalScale.copy(base.normalScale).multiplyScalar(PANEL_RELIEF);
  }
  m.colorNode = SKIN.mul(weather).add(off.mul(mark).mul(MARK_LIFT)).mul(float(1).sub(seam.mul(0.6)));
  // Matt coating, a touch glossier where it's worn smooth, rougher in the seams' sealant.
  m.roughnessNode = float(0.48).sub(broad.mul(0.1)).add(fine.mul(0.04)).add(seam.mul(0.2));
  m.metalnessNode = float(0.1);
  return m;
}

/** The F-35's canopy: gold-tinted, mirror-bright glass you can only just see the pilot through. */
export function f35Canopy(): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ name: 'f35 canopy glass', color: new THREE.Color(0.42, 0.31, 0.12), metalness: 0.9, roughness: 0.08, transparent: true, opacity: 0.78, depthWrite: false });
  return m;
}

/** The F-35's model materials restyled (by name), or null to keep the model's own. */
export function f35Material(m: THREE.Material): THREE.Material | null {
  if (/f35_paint/i.test(m.name)) return f35Skin(m as THREE.MeshStandardMaterial);
  // The canopy (its own palette material) and the wingtip lamps, which the model has the wrong way round (green to port).
  if (m.name === 'PaletteMaterial002') return f35Canopy();
  // The gear, nozzle and trim: its palette has a bright green the tyres were painted in. Tyres are black rubber.
  if (m.name === 'PaletteMaterial001' || m.name === 'PaletteMaterial003') return noGreen(m as THREE.MeshStandardMaterial);
  if (m.name === 'PaletteMaterial004') return new THREE.MeshBasicMaterial({ name: 'f35 port lamp', color: 0xff2a1a });
  if (m.name === 'PaletteMaterial005') return new THREE.MeshBasicMaterial({ name: 'f35 starboard lamp', color: 0x2aff6a });
  return null;
}

/** Olive drab per unit of the Black Hawk texture's brightness (linear): FS 34031-ish once its mid grey is put through it. */
const OLIVE_DRAB = vec3(0.34, 0.37, 0.24);

/**
 * The Black Hawk's paint. Its model's skin textures are a light neutral grey, so up close it read as a grey plastic kit
 * beside the olive Apache; the Army's Black Hawks are a dark, flat olive drab (FS 34031/34052). The texture's own shading,
 * rivets, panel lines and stencils are kept, tinted olive and darkened, on a matt finish.
 */
export function blackHawkMaterial(m: THREE.Material): THREE.Material | null {
  const base = m as THREE.MeshStandardMaterial;
  // Its skin, panels and pylons (the opaque greys); the glass (see-through greys) and the pilots stay.
  if (!/fuselage|panel|pal\.jpg|default-grey/i.test(m.name) || base.transparent || base.opacity < 1) return null;
  const out = new THREE.MeshStandardNodeMaterial();
  out.name = `${base.name} (olive drab)`;
  out.side = base.side;
  out.map = base.map;
  if (base.map) {
    const c = texture(base.map, uv()).rgb;
    const lum = c.dot(vec3(0.2126, 0.7152, 0.0722));
    // Shade by the texture's own brightness, coloured olive, with a little of its own hue left for stencils and wear.
    out.colorNode = mix(vec3(lum).mul(OLIVE_DRAB), c.mul(0.45), 0.18);
  } else out.color.copy(base.color).multiply(new THREE.Color(0.17, 0.185, 0.12));
  out.roughness = 0.62;
  out.metalness = 0.05;
  return out;
}

/** A palette material with its bright greens (the F-35's tyres) turned to black rubber. */
function noGreen(base: THREE.MeshStandardMaterial): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial();
  m.name = `${base.name} (no green)`;
  m.roughness = base.roughness;
  m.metalness = base.metalness;
  if (base.metalnessMap) m.metalnessMap = base.metalnessMap;
  if (base.roughnessMap) m.roughnessMap = base.roughnessMap;
  if (base.map) {
    const c = texture(base.map, uv()).rgb;
    const green = smoothstep(1.4, 2.2, c.g.div(max(c.r, c.b).add(0.004)));
    m.colorNode = mix(c, vec3(0.018, 0.018, 0.019), green);
  }
  return m;
}

/** Blades on every rotor the blur disc stands in for (the Apache's and the Black Hawk's main and tail rotors all have four). */
export const ROTOR_BLADES = 4;
/** How fast the blur disc's smears turn at full rotor speed (rev/s): a slow drift, like a filmed rotor's, never a strobe. */
export const ROTOR_SMEAR_REV = 0.45;

/**
 * A rotor's blur disc: nearly clear, with a soft smear trailing each blade (darkest at the blade's leading edge, fading
 * over the quarter turn behind it), thin at the hub where the blade roots are narrow, and a faint ring where the tips run.
 * The smears trail toward lower angle: mirror the disc (scale.x -1) for a rotor that turns the other way. `blades`: how
 * many smears (the airboat's fan has three).
 * Replaced the radial starburst streaks of #948, which read as a cartoon sun.
 */
export function rotorDiscMaterial(blades = ROTOR_BLADES): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide });
  m.name = 'rotor blur';
  const c = uv().sub(0.5);
  const r = length(c).mul(2);
  const a = atan(c.y, c.x);
  // 0 just past a blade, rising to 1 at the next blade's leading edge: the smear behind each blade.
  const u = fract(a.mul(blades / (Math.PI * 2)));
  // The blade itself, ghosted (a narrow band at its leading edge), then its smear fading over the turn behind it.
  const blade = smoothstep(0.88, 0.97, u).mul(0.75);
  const smear = max(blade, pow(u, float(2)).mul(0.45)).mul(float(1).sub(smoothstep(0.99, 1, u)));
  // The blades are broad at the tips and narrow at the roots, and nothing is there inside the hub.
  const span = smoothstep(0.1, 0.3, r).mul(smoothstep(0.1, 0.9, r).mul(0.5).add(0.5));
  const tips = smoothstep(0.9, 0.96, r).mul(float(1).sub(smoothstep(0.97, 1, r))).mul(0.18);
  const edge = float(1).sub(smoothstep(0.96, 1, r));
  // The colour as the material's own (a colour node here drew the disc invisible on the WebGL backend).
  m.color.setRGB(0.05, 0.052, 0.055);
  m.opacityNode = span.mul(smear.add(0.12)).mul(edge).add(tips).min(0.8);
  return m;
}

/** Above this rotor speed the blades are drawn as the blur disc alone; the disc shows from ROTOR_DISC_FROM. */
export const ROTOR_BLADES_UNTIL = 0.72;
export const ROTOR_DISC_FROM = 0.4;

type Kind = 'port' | 'starboard' | 'tail' | 'beacon' | 'strobe';
interface AircraftLight {
  kind: Kind;
  at: readonly [number, number, number];
}

const DEG = Math.PI / 180;
const RED = [1, 0.08, 0.04] as const;
const GREEN = [0.1, 1, 0.35] as const;
const WHITE = [1, 0.97, 0.9] as const;
const COLOUR: Record<Kind, readonly [number, number, number]> = { port: RED, starboard: GREEN, tail: WHITE, beacon: RED, strobe: WHITE };
/** Arcs (bearings off the nose, clockwise to starboard): as a ship's sidelights and stern light, as the rules for aircraft. */
const ARC: Partial<Record<Kind, readonly [number, number]>> = { port: [-110 * DEG, 0], starboard: [0, 110 * DEG], tail: [110 * DEG, 250 * DEG] };

/** Each aircraft's lights, in its built model's metres (wheels at y 0, nose -Z, x to starboard), measured off the models. */
export const AIRCRAFT_LIGHTS: Record<number, readonly AircraftLight[]> = {
  [VehicleModel.F35B]: [
    { kind: 'port', at: [-5.36, 2.03, 2.95] },
    { kind: 'starboard', at: [5.36, 2.03, 2.95] },
    { kind: 'strobe', at: [-5.3, 2.03, 3.2] },
    { kind: 'strobe', at: [5.3, 2.03, 3.2] },
    { kind: 'tail', at: [0, 2.12, 7.85] },
    { kind: 'beacon', at: [0, 3.12, 0.6] },
  ],
  [VehicleModel.Apache]: [
    { kind: 'port', at: [-2.98, 1.72, -1.7] },
    { kind: 'starboard', at: [3.02, 1.56, -1.5] },
    { kind: 'tail', at: [-0.05, 2.38, 8.98] },
    { kind: 'beacon', at: [0.1, 3.47, 7.62] },
    { kind: 'beacon', at: [0, 0.82, -0.6] },
  ],
  [VehicleModel.BlackHawk]: [
    { kind: 'port', at: [-3.47, 1.6, -0.5] },
    { kind: 'starboard', at: [3.43, 1.62, -0.45] },
    { kind: 'tail', at: [0.03, 3.0, 8.82] },
    { kind: 'beacon', at: [0.06, 3.56, 8.6] },
    { kind: 'beacon', at: [0, 0.62, -0.8] },
  ],
};

/** A light's bloom size (m) close to, and its growth with distance so it stays a point of light far off. */
const NEAR_SIZE = 0.55;
const GROW = 0.006;
/** The beacon's flash: once a second, 0.12 s on. The strobes: a double flash every 1.3 s. */
const BEACON_PERIOD = 1;
const BEACON_ON = 0.12;
const STROBE_PERIOD = 1.3;

export class AircraftLights {
  private constructor(
    readonly group: THREE.Group,
    private readonly sprites: THREE.Sprite[],
    private readonly lights: readonly AircraftLight[],
    private readonly phase: number,
  ) {}

  /** The lights for one aircraft of `model` (null if it has none), to hang in its model's frame. */
  static create(kit: NavLightKit, model: number, seed: number): AircraftLights | null {
    const lights = AIRCRAFT_LIGHTS[model];
    if (!lights) return null;
    const group = new THREE.Group();
    group.name = 'aircraft lights';
    group.visible = false;
    const sprites = lights.map((l) => {
      const s = new THREE.Sprite(kit.material(COLOUR[l.kind]));
      s.name = `light-${l.kind}`;
      s.position.set(...l.at);
      s.renderOrder = 2;
      // Main view only: the water's reflection camera blew sprites up into sheets.
      screenOnly(s);
      group.add(s);
      return s;
    });
    return new AircraftLights(group, sprites, lights, (seed * 0.37) % 1);
  }

  /**
   * Shows the lights at night (on: there's a crew aboard or the aircraft is running; parked and empty they're out), each
   * sidelight only across its arc from the viewer, beacons and strobes flashing on the clock `t` (s).
   */
  update(on: boolean, t: number, craft: { x: number; z: number; yaw: number }, viewer: { x: number; z: number }): void {
    this.group.visible = on;
    if (!on) return;
    const bearing = bearingOffBow(craft.x, craft.z, craft.yaw, viewer.x, viewer.z);
    const size = NEAR_SIZE + Math.hypot(viewer.x - craft.x, viewer.z - craft.z) * GROW;
    const beacon = (t / BEACON_PERIOD + this.phase) % 1 < BEACON_ON / BEACON_PERIOD;
    const s = ((t + this.phase * 0.5) % STROBE_PERIOD) / STROBE_PERIOD;
    const strobe = s < 0.04 || (s > 0.1 && s < 0.14);
    this.lights.forEach((l, i) => {
      const sprite = this.sprites[i]!;
      const arc = ARC[l.kind];
      sprite.visible = l.kind === 'beacon' ? beacon : l.kind === 'strobe' ? strobe : !arc || navLightSeen({ name: l.kind, at: l.at, colour: COLOUR[l.kind], arc, underway: true }, bearing);
      sprite.scale.setScalar(l.kind === 'beacon' || l.kind === 'strobe' ? size * 1.5 : size);
    });
  }
}
