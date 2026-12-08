import * as THREE from 'three/webgpu';
import { abs, attribute, cameraPosition, float, materialColor, materialRoughness, mix, mx_noise_float, normalWorld, positionWorld, select, smoothstep, texture, uniform, vec2, vec3 } from 'three/tsl';
import { WATER_LEVEL } from '@game/shared';
import type { AssetLibrary } from '../assets';
import { causticLight, depthBelow, throughWater } from '../reef/water-light';

type Vec3Node = THREE.Node<'vec3'>;
type FloatNode = THREE.Node<'float'>;

/** Metres of wall one repeat of the growth detail (the reef-rock set's crusted rock) covers. */
const DETAIL_TILE = 2.4;

/**
 * Where a structure meets the seabed, for the silt at its foot: a fixed height (a causeway's bents all stand on the same
 * floor), or per vertex from a `bed` attribute (`stampSeabed`), where the floor under it varies (the highway's piers).
 */
export type GrowthBed = number | 'attribute';

/** What the structure is: the colour of what shows between the growth, and how it takes the wet. */
export type GrowthSurface = 'concrete' | 'timber';

/**
 * Marine growth on everything that stands in the sea (bridge piers and pylon footings, the causeway's bents, seawalls,
 * dock piles), painted in the shader from the world height, so it needs no geometry:
 *
 * - above the waterline, a dark tidal and splash band with a sharp, ragged top, a black crust of lichen along it and
 *   salt-grey streaks running down from it;
 * - at the waterline, barnacles and clumps of mussels and oysters;
 * - below, a turf of green-brown algae and slime, thinning with depth into an olive crust with patches of sponge;
 * - at the foot, silt where the structure meets the bed;
 * - all of it lit through the water as the seabed and the reef are (`throughWater`), so the piers sit in the same murk,
 *   with the same caustics, rather than standing out clean and pale.
 *
 * The growth's relief comes from the reef wall's own texture set (ambientCG Rock063, crusted rock), which downloads only
 * once someone dives (`wake`), shared with the wall; until then the growth is drawn from noise alone.
 */
export class MarineGrowth {
  private readonly placeholder: THREE.DataTexture;
  private readonly detail: THREE.TextureNode;
  private readonly held: THREE.Texture[] = [];
  private readonly materials: THREE.Material[] = [];
  private readonly detailOn = uniform(0);
  private requested = false;
  private disposed = false;

  constructor(private readonly assets: AssetLibrary | null, private readonly size: 512 | 1024 = 512) {
    this.placeholder = new THREE.DataTexture(new Uint8Array([128, 128, 128, 255]), 1, 1, THREE.RGBAFormat);
    this.placeholder.colorSpace = THREE.SRGBColorSpace;
    this.placeholder.needsUpdate = true;
    this.detail = texture(this.placeholder);
  }

  /** Downloads the growth's detail texture (once): call when the camera first goes under. */
  wake(): void {
    if (this.requested || !this.assets) return;
    this.requested = true;
    const assets = this.assets;
    const set = assets.material('reef-rock');
    if (!set) return;
    const file = assets.setMaps(set, this.size).color;
    void assets.setTexture(file, { srgb: true, tile: 1, anisotropy: 4 }).then((t) => {
      if (this.disposed) {
        assets.releaseTexture(t);
        return;
      }
      this.held.push(t);
      this.detail.value = t;
      this.detailOn.value = 1;
    }).catch((e: unknown) => console.warn('marine growth texture failed to load', e));
  }

  /**
   * A copy of `source` (a kit material: its maps, tint and roughness kept) with the growth painted below `WATER_LEVEL`.
   * Above the splash band it draws exactly as `source`. `bed`: where the structure meets the floor (see GrowthBed).
   */
  material(source: THREE.Material, surface: GrowthSurface, bed?: GrowthBed): THREE.MeshStandardNodeMaterial {
    const m = (source as THREE.MeshStandardNodeMaterial).clone();
    m.name = `${source.name || 'structure'}-marine`;
    this.apply(m, surface, bed);
    this.materials.push(m);
    return m;
  }

  /**
   * Paints the growth onto `m` itself (for a material only structures in the water use, like the docks' timber, whose
   * maps arrive later on the same object).
   */
  apply(m: THREE.MeshStandardNodeMaterial, surface: GrowthSurface, bed?: GrowthBed): void {
    const g = growth(materialColor.rgb, surface, bed, this.detail, this.detailOn);
    m.colorNode = g.color;
    m.roughnessNode = g.roughness;
    m.emissiveNode = g.emissive;
  }

  dispose(): void {
    this.disposed = true;
    for (const t of this.held) this.assets?.releaseTexture(t);
    this.held.length = 0;
    for (const m of this.materials) m.dispose();
    this.placeholder.dispose();
  }
}

/**
 * Writes each vertex's seabed height into a `bed` attribute (for `GrowthBed` 'attribute'): only vertices near or under the
 * water ask `seabed`; the rest get a floor far below, so no silt.
 */
export function stampSeabed(g: THREE.BufferGeometry, seabed: (x: number, z: number) => number): THREE.BufferGeometry {
  const pos = g.getAttribute('position');
  const bed = new Float32Array(pos.count);
  for (let i = 0; i < pos.count; i++) bed[i] = pos.getY(i) < WATER_LEVEL + 1 ? seabed(pos.getX(i), pos.getZ(i)) : -1000;
  g.setAttribute('bed', new THREE.BufferAttribute(bed, 1));
  return g;
}

/** Perlin noise over the wall at this fragment: `s` runs round the structure (x + z), `y` up it. -1..1-ish. */
function wallNoise(fs: number, fy: number, seed: number): FloatNode {
  const p = positionWorld;
  return mx_noise_float(vec2(p.x.add(p.z).mul(fs).add(seed), p.y.mul(fy).sub(seed * 0.7)));
}

const luminance = (c: Vec3Node): FloatNode => c.x.mul(0.3).add(c.y.mul(0.59)).add(c.z.mul(0.11));

/** The colour, roughness and emissive (caustics) nodes for a structure standing in the sea. */
function growth(base: Vec3Node, surface: GrowthSurface, bed: GrowthBed | undefined, detail: THREE.TextureNode, detailOn: FloatNode) {
  const y = positionWorld.y;
  const d = float(WATER_LEVEL).sub(y); // depth: negative above the surface
  const p = positionWorld;
  const n = normalWorld;
  // Fine detail (shell speckle, the turf's fuzz) fades to its average with distance, where it would only shimmer.
  const near = smoothstep(32, 5, p.sub(cameraPosition).length());
  const fine = (fs: number, fy: number, seed: number) => wallNoise(fs, fy, seed).mul(near);

  // The detail texture (crusted rock), turned so its strata run down the wall like the streaks of slime and run-off, and
  // taken only as soft light and shade under our own tones (flat until it arrives).
  const side = select(abs(n.x).greaterThan(abs(n.z)), vec2(p.y, p.z), vec2(p.y, p.x));
  const tuv = select(abs(n.y).greaterThan(0.7), p.xz, side).div(DETAIL_TILE);
  const tex = detail.sample(tuv).rgb;
  const relief = mix(float(1), luminance(tex).mul(1.25).add(0.45).clamp(0.72, 1.3), detailOn);

  // The tidal band: from the surface up to a ragged line ~0.7 m above it (wandering over metres, broken over centimetres).
  const top = float(WATER_LEVEL + 0.7).add(wallNoise(0.3, 0, 3).mul(0.16)).add(wallNoise(2.8, 0, 11).mul(0.05)).add(wallNoise(13, 0, 13).mul(0.02));
  const wet = float(1).sub(smoothstep(top.sub(0.015), top.add(0.015), y));
  // Within it, from the top down: a black crust of lichen and cyanobacteria, then a film of green algae, then barnacles.
  const inBand = top.sub(y).max(0);
  const lichen = float(1).sub(smoothstep(0.12, 0.3, inBand.add(wallNoise(3, 0.5, 17).mul(0.08)))).mul(wet);
  const greenFilm = smoothstep(0.3, 0.6, inBand.add(wallNoise(2, 1, 19).mul(0.12))).mul(wet);
  // Streaks down the wall: drips of salt and slime, long and thin (stretched up the wall), above the band and in it.
  const drip = smoothstep(0.15, 0.65, mx_noise_float(vec2(p.x.add(p.z).mul(4.5), y.mul(0.4).add(0.3))));
  const streak = drip.mul(float(1).sub(smoothstep(top, top.add(1.1), y))).mul(float(1).sub(wet));

  const stained = mix(base, base.mul(vec3(0.8, 0.8, 0.77)), streak.mul(0.55));
  // Wet concrete: much darker, a touch green from the slime film; wet timber near black-brown.
  const wetTone = (surface === 'timber' ? base.mul(vec3(0.4, 0.38, 0.34)) : base.mul(vec3(0.42, 0.44, 0.4))).mul(drip.mul(0.25).add(0.88));
  let splash: Vec3Node = mix(wetTone, vec3(0.13, 0.17, 0.08).mul(fine(9, 6, 21).mul(0.25).add(1)), greenFilm.mul(0.75));
  splash = mix(splash, vec3(0.03, 0.033, 0.03).mul(fine(14, 10, 25).mul(0.3).add(1)), lichen.mul(0.9));

  // Barnacles and mussels: crowded from the band's foot to a metre or so under, thinning below. Barnacles are small pale
  // cones (a speckle, grey from afar); mussels lie in dark blue-black beds with a knobbly texture.
  const shellBand = smoothstep(-0.32, -0.05, d.add(wallNoise(4, 0, 27).mul(0.05))).mul(float(1).sub(smoothstep(0.5, 1.4, d.add(wallNoise(0.7, 0, 5).mul(0.45)))));
  const barnacle = smoothstep(0.2, 0.55, wallNoise(38, 38, 23)).mul(near);
  const crust = mix(vec3(0.19, 0.2, 0.16), vec3(0.42, 0.41, 0.37), barnacle.mul(0.8)).mul(fine(70, 70, 29).mul(0.15).add(0.92));
  // The mussels make a bed just under the surface, its lower edge ragged; below it only scattered clumps.
  const bedEdge = float(1).sub(smoothstep(0.3, 0.45, d.add(wallNoise(1.2, 0, 31).mul(0.3)).add(wallNoise(6, 2, 33).mul(0.1))));
  const clumps = smoothstep(0.45, 0.55, wallNoise(3, 3.5, 35).add(wallNoise(9, 9, 37).mul(0.2)));
  const musselAt = bedEdge.max(clumps).mul(smoothstep(-0.12, 0.08, d));
  const musselTone = mix(vec3(0.03, 0.035, 0.05), vec3(0.14, 0.15, 0.17), smoothstep(0.1, 0.7, fine(26, 13, 41)));
  const shells = mix(crust, musselTone, musselAt);

  // Algae and slime: a turf, thick near the light, green-brown, with a fine fuzz; thinning down to an olive-brown crust.
  const turfAt = smoothstep(-0.15, 0.25, wallNoise(0.8, 1.1, 47).add(wallNoise(3.5, 4, 49).mul(0.25)).add(float(0.6).sub(d.div(12)).clamp(0.05, 0.6)));
  const turf = mix(vec3(0.17, 0.22, 0.08), vec3(0.24, 0.2, 0.08), smoothstep(-0.4, 0.4, wallNoise(1.3, 1.1, 53))).mul(fine(22, 9, 55).mul(0.22).add(1));
  const olive = vec3(0.2, 0.18, 0.12).mul(fine(16, 16, 57).mul(0.18).add(1));
  // Encrusting sponge and coralline patches deeper down, 10-60 cm across with crisp, lobed edges: orange, ochre, dull
  // purple and rose, all muted, pitted (the fine noise).
  const lobes = wallNoise(2.4, 2.4, 61).add(wallNoise(7, 7, 63).mul(0.3));
  const spongeAt = smoothstep(0.38, 0.43, lobes).mul(smoothstep(2.5, 7, d));
  const hue = wallNoise(0.9, 0.9, 67);
  const warm = mix(vec3(0.46, 0.2, 0.07), vec3(0.45, 0.36, 0.11), smoothstep(-0.25, 0.15, hue));
  const sponge = mix(warm, mix(vec3(0.26, 0.12, 0.24), vec3(0.42, 0.2, 0.22), smoothstep(0.45, 0.6, hue)), smoothstep(0.25, 0.4, hue)).mul(fine(45, 45, 69).mul(0.2).add(0.95));
  // What shows through: the structure itself, muted and greyed by a film of slime.
  const filmed = mix(vec3(luminance(base)), vec3(0.24, 0.27, 0.22), 0.45).mul(surface === 'timber' ? 0.55 : 0.72);
  let under: Vec3Node = mix(filmed, mix(olive, turf, smoothstep(7, 1.5, d)), turfAt.mul(0.92));
  under = mix(under, sponge, spongeAt.mul(0.7));
  under = mix(under, shells, shellBand.mul(0.9));
  // Silt settles on what faces up, and drifts against the foot.
  const upFacing = smoothstep(0.55, 0.9, n.y).mul(smoothstep(0.3, 1.5, d));
  let silt: FloatNode = upFacing.mul(0.7);
  if (bed !== undefined) {
    // A uniform, not a constant: walls standing on different floors (the seawall, the causeway) share one shader.
    const floor: FloatNode = bed === 'attribute' ? attribute<'float'>('bed', 'float') : uniform(bed);
    const h = y.sub(floor);
    silt = silt.max(float(1).sub(smoothstep(0.1, float(1.2).add(wallNoise(1.1, 0, 71).mul(0.45)), h)));
  }
  under = mix(under, vec3(0.32, 0.3, 0.24).mul(fine(30, 30, 73).mul(0.1).add(1)), silt.clamp(0, 1).mul(0.85));
  under = under.mul(relief);

  // Put together: dry (with streaks) above, the tidal band to the surface, the growth below it.
  const submerged = smoothstep(-0.015, 0.015, d);
  const above = mix(stained, splash, wet);
  const color = throughWater(mix(above, under, submerged));

  // Wet is glossy (the lichen crust less so); growth is matte; dry keeps the material's own.
  const roughness = mix(mix(materialRoughness, float(0.3), wet.mul(float(1).sub(lichen.mul(0.5)))), float(0.85), submerged);
  // Caustics play over the faces near the surface (they fade out by a dozen metres), dimmer on walls than on the sand.
  const emissive = causticLight(0.4).mul(under).mul(submerged).mul(float(1).sub(depthBelow().div(12)).clamp(0, 1));
  return { color, roughness, emissive };
}
