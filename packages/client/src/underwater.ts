import * as THREE from 'three/webgpu';
import {
  attribute,
  cameraPosition,
  clamp,
  dot,
  float,
  fract,
  mix,
  mrt,
  mx_noise_float,
  normalize,
  positionWorld,
  pow,
  sin,
  smoothstep,
  texture,
  time,
  uniform,
  vec2,
  vec3,
  vec4,
} from 'three/tsl';
import { BAY_BOUNDS, caveDark, hasTunnel, tunnelCutAt, tunnelDryAt, sunbreakFloodDark, OCEAN_CLEARS, outsideShelf, seabedOutcrops, seabedY, SHELF_BOUNDS, WATER_LEVEL, wallRocks, waterClarity, type Land } from '@game/shared';
import { deepBedGeometry } from './water/deep-bed';
import { DropOffRocks } from './reef/drop-off-rocks';
import type { AssetLibrary } from './assets';
import { ReefWall, wallQuality, type WallQuality } from './reef/reef-wall';
import { ArchesView, archesQuality, type ArchesQuality } from './reef/arches-view';
import { CavesView, inPocketAir } from './reef/caves-view';
import { DebrisFieldView } from './reef/debris-view';
import { VentsView, ventsQuality } from './reef/vents-view';
import { grassCover } from './reef/seagrass';
import { causticLight, depthBelow, ocean, throughWater } from './reef/water-light';

/** Seabed grid spacing (m). The bed is a smooth ramp from the seawall shelf to the floor, so coarse is fine. */
const BED_STEP = 6;
/** Metres per texel of the sea grass cover map the sand reads. */
const COVER_STEP = 4;
/** Rows of that map filled per frame (it builds in the background from the start, long before anyone dives). */
const COVER_ROWS_PER_FRAME = 2;

/** Water colour seen through the murk: silty green off the city, Keys blue over the northern reefs. */
const MURKY = new THREE.Color(0.09, 0.19, 0.13);
const CLEAR = new THREE.Color(0.03, 0.24, 0.37);
/** Fog density well inside the caves: black within about 13 m, so the dive light's reach is what you see. */
const CAVE_DENSITY = 0.13;
/** The Sunbreak Caves' flooded level's water. */
const FLOOD_DENSITY = 0.05;
/** Fog density at clarity 0 and 1 (exp2: 95 % hidden at about 1.73 / density, so ~13 m and ~40 m). */
const DENSITY_MURKY = 0.13;
const DENSITY_CLEAR = 0.043;
/** In the open ocean past the plateau's edge: about 75 m. */
const DENSITY_OCEAN = 0.023;
/**
 * How much daylight is left at `depth` m, 0..1: it goes quickly through the first ten metres (the murk and the reds),
 * then slowly in the clearer deep water past the drop-off, never quite to black by day (blue light reaches 60 m).
 */
export function deepDim(depth: number): number {
  const d = Math.max(0, depth);
  return Math.max(0.12, Math.exp(-0.07 * Math.min(d, 10) - 0.03 * Math.max(0, d - 10)));
}

/** Water clearer than this (shared waterClarity) shows the bottom from above on tiers that refract. */
export const SEE_THROUGH = 0.3;

type U3 = THREE.UniformNode<'vec3', THREE.Vector3>;
type UNum = THREE.UniformNode<'float', number>;

/** How the underwater scene is drawn on a tier. */
export interface UnderwaterQuality {
  /** Floating particles round the camera, and light shafts down from the surface. */
  motes: number;
  shafts: number;
  /** Draw the bed from above too, for tiers whose water refracts what's under it (and only near the surface). */
  fromAbove: boolean;
  /** The reef wall down the drop-off. */
  wall: WallQuality;
  /** The Arches dive site off the west wall. */
  arches: ArchesQuality;
  /** The sunken plane's model detail (0 full, 1 reduced). */
  planeLod: number;
  /** The bubble vents: bubbles per strong vent. */
  vents: { bubbles: number };
}
export function underwaterQuality(tier: 'low' | 'medium' | 'high', refraction: boolean): UnderwaterQuality {
  if (tier === 'low') return { motes: 220, shafts: 10, fromAbove: false, wall: wallQuality(tier), arches: archesQuality(tier), planeLod: 1, vents: ventsQuality(tier) };
  if (tier === 'medium') return { motes: 600, shafts: 18, fromAbove: refraction, wall: wallQuality(tier), arches: archesQuality(tier), planeLod: 0, vents: ventsQuality(tier) };
  return { motes: 1000, shafts: 26, fromAbove: refraction, wall: wallQuality(tier), arches: archesQuality(tier), planeLod: 0, vents: ventsQuality(tier) };
}

/**
 * What a diver sees: a rippled sand bed with caustics, darker under the sea grass, siltier toward the city; the
 * surface overhead with Snell's window in it; shafts of sunlight slanting down; specks drifting in the water; and a
 * murk whose colour and reach follow the water's clarity (shared waterClarity) and the depth. Above water the bed is
 * hidden (the bay surface is opaque) and the fog is off, so none of this costs anything until someone dives.
 */
export class Underwater {
  /** The bed, the surface seen from below, the shafts and the motes. */
  readonly group = new THREE.Group();
  private bed: THREE.Mesh;
  private deepBed: THREE.Mesh;
  private deepMaterial: THREE.MeshStandardNodeMaterial;
  /** Rocks down the drop-off's wall and the outcrops on the open floor, the ones near the camera. */
  private rocks: DropOffRocks;
  /** The reef wall down the drop-off: the whole ring coarse, the stretch near the camera fine. */
  private wall: ReefWall;
  /** The Arches: a rock spur off the west wall, its tunnel, chimney and arch (built in the background as the camera nears). */
  readonly arches: ArchesView;
  readonly caves: CavesView;
  /** How deep in Blackwater Caves the camera is, 0 (outside) .. 1 (well in, where only dive lights see). */
  caveDark = 0;
  /** The debris field off the east side: containers down the wall and the sunken plane. */
  readonly debris: DebrisFieldView;
  /** The bubble vents northeast of the wreck: chimneys, mats and bubble streams. */
  readonly vents: VentsView;
  private surface: THREE.Mesh;
  private surfaceMaterial: THREE.MeshBasicNodeMaterial;
  /** Exponential fog, always on the scene (density 0 above water) so diving doesn't recompile shaders. */
  readonly fog = new THREE.FogExp2(CLEAR.getHex(), 0);
  private material: THREE.MeshStandardNodeMaterial;
  private cover: THREE.DataTexture;
  private coverRow = 0;
  private shafts: THREE.Mesh;
  private shaftMaterial: THREE.MeshBasicNodeMaterial;
  private motes: THREE.Mesh;
  private moteMaterial: THREE.MeshBasicNodeMaterial;
  private uCamera = uniform(new THREE.Vector3());
  private uRight = uniform(new THREE.Vector3(1, 0, 0));
  private uUp = uniform(new THREE.Vector3(0, 1, 0));
  private uSun = uniform(new THREE.Vector3(0.3, 0.9, 0.2));
  private uDay = uniform(1);
  /** How far the shafts reach down: to about the bed under the camera, so they never stand in the sand. */
  private uShaft = uniform(8);
  private uWater = uniform(new THREE.Vector3());
  /** The murk colour: also the scene background while submerged (World.setUnderwater keeps this same object). */
  readonly color = CLEAR.clone();
  /** True while the camera is under the surface (the world swaps the sky for the murk colour). */
  submerged = false;
  /**
   * The camera is inside the Mudshark Tunnel (a bore, or down in a cut): nothing under the water shows there, so the
   * seabeds are hidden (this group, and main.ts hides the bay's refracted one), as they would otherwise cross the
   * tunnel's air like a flood where they lie between its road and its roof.
   */
  inTunnel = false;
  /** How far the camera can see through the water now (m): the far plane is pulled in to this while submerged. */
  sight = 60;
  /** Whether the world has the Mudshark Tunnel, whose bores and cuts are dry under the water's level. */
  private readonly tunnel: boolean;

  constructor(
    private readonly lands: readonly Land[],
    private readonly quality: UnderwaterQuality = underwaterQuality('medium', true),
    private readonly assets: AssetLibrary | null = null,
  ) {
    this.tunnel = hasTunnel(lands);
    const { west, east, north, south } = SHELF_BOUNDS;
    const cw = Math.ceil((east - west) / COVER_STEP);
    const ch = Math.ceil((south - north) / COVER_STEP);
    this.rocks = new DropOffRocks([...wallRocks(), ...seabedOutcrops(lands).rocks]);
    this.cover = new THREE.DataTexture(new Uint8Array(cw * ch * 4), cw, ch, THREE.RGBAFormat);
    this.cover.magFilter = this.cover.minFilter = THREE.LinearFilter;
    this.cover.needsUpdate = true;
    this.bed = new THREE.Mesh(bedGeometry(lands), (this.material = sandMaterial(this.cover)));
    this.bed.name = 'seabed';
    // Past the plateau: the drop-off and the deep floor, coarse (it's smooth, and seen through fog), bare sand.
    this.deepBed = new THREE.Mesh(deepBedGeometry(), (this.deepMaterial = sandMaterial(null)));
    this.deepBed.name = 'deep seabed';
    this.wall = new ReefWall(this.assets, this.quality.wall, this.deepMaterial);
    this.arches = new ArchesView(this.assets, this.quality.arches);
    this.caves = new CavesView(this.assets, this.quality.arches);
    this.debris = new DebrisFieldView(lands, this.assets, this.quality.planeLod);
    this.vents = new VentsView(this.quality.vents);
    this.surfaceMaterial = surfaceMaterial(this.uSun, this.uDay, this.uWater);
    // The surface from below, over the whole sea and a margin past its walls (one quad: the fog hides its far reaches).
    const sea = BAY_BOUNDS;
    const margin = 300;
    this.surface = new THREE.Mesh(
      new THREE.PlaneGeometry(sea.east - sea.west + 2 * margin, sea.south - sea.north + 2 * margin).rotateX(-Math.PI / 2).translate((sea.west + sea.east) / 2, WATER_LEVEL - 0.01, (sea.north + sea.south) / 2),
      this.surfaceMaterial,
    );
    this.surface.name = 'surface from below';
    this.shaftMaterial = shaftMaterial(this.uCamera, this.uSun, this.uDay, this.uShaft);
    this.shafts = new THREE.Mesh(shaftGeometry(this.quality.shafts), this.shaftMaterial);
    this.shafts.name = 'light shafts';
    this.shafts.frustumCulled = false;
    this.shafts.renderOrder = 2;
    this.moteMaterial = moteMaterial(this.uCamera, this.uRight, this.uUp, this.uWater, this.uDay);
    this.motes = new THREE.Mesh(moteGeometry(this.quality.motes), this.moteMaterial);
    this.motes.name = 'motes';
    this.motes.frustumCulled = false;
    this.motes.renderOrder = 3;
    this.group.add(this.bed, this.deepBed, this.wall.group, this.arches.group, this.caves.group, this.debris.group, this.vents.group, this.rocks.group, this.surface, this.shafts, this.motes);
    this.group.visible = false;
  }

  /**
   * Call once per frame with the camera, the sun's direction and how dark it is (World.night, 0 day .. 1 night).
   * Returns how far under the camera is, 0..1, for the HUD's tint.
   */
  update(camera: THREE.Camera, sun?: THREE.Vector3, night = 0): number {
    this.growCover();
    // Inside the Mudshark Tunnel (its bores, or down in a cut) the camera is in the dry, however far under the water's level.
    const c = camera.position;
    const dry = this.tunnel && (tunnelDryAt(c.x, c.y, c.z) || tunnelCutAt(c.x, c.z) >= 0);
    const depth = dry ? Math.min(0, WATER_LEVEL - c.y) : WATER_LEVEL - c.y;
    this.submerged = depth > 0;
    // (Over a cut only while down in it or just over its parapet: a helicopter passing over still sees the bay floor.)
    this.inTunnel = dry && c.y < 4;
    let murkOverride: number | undefined;
    // From above, only where the water is clear enough for the bottom to show through it (not off the murky city).
    this.group.visible = !this.inTunnel && (depth > -0.6 || (this.quality.fromAbove && depth > -40 && waterClarity(camera.position.x, camera.position.z) > SEE_THROUGH));
    this.surface.visible = this.shafts.visible = this.motes.visible = depth > 0;
    // The rocks only once under (or where the bed shows through the surface): at the surface the water hides them, and
    // above-water frames are where the triangle budget is tight.
    this.rocks.group.visible = depth > 0 || (this.quality.fromAbove && this.group.visible);
    if (this.rocks.group.visible) this.rocks.update(camera.position.x, camera.position.z);
    if (this.group.visible) this.wall.update(camera.position.x, camera.position.z);
    // Built ahead of being seen (from the surface on the way out, too).
    this.arches.update(camera.position.x, camera.position.z);
    // The caves are drawn only once under: their mouths are 19 m down in the wall, out of sight from the surface. They
    // build from near the water on the way (not from an aircraft passing over), so they're there when a diver arrives.
    this.caves.group.visible = depth > 0;
    this.caves.update(camera.position.x, camera.position.y, camera.position.z);
    this.debris.update(camera.position.x, camera.position.z);
    this.vents.update(camera.position.x, camera.position.z);
    if (depth > 0) {
      const p = camera.position;
      const clarity = waterClarity(p.x, p.z);
      const day = 0.06 + 0.94 * (1 - night);
      // Darker the deeper you go (less light comes down), and at night the murk is nearly black.
      const dim = deepDim(depth) * day;
      this.color.copy(MURKY).lerp(CLEAR, clarity).multiplyScalar(dim);
      this.fog.color.copy(this.color);
      // Out past the plateau the open ocean is clearer still: a diver down the drop-off sees the wall and the floor.
      const ocean = Math.min(1, outsideShelf(p.x, p.z) / OCEAN_CLEARS);
      this.fog.density = (DENSITY_MURKY + (DENSITY_CLEAR - DENSITY_MURKY) * clarity) * (1 - ocean) + DENSITY_OCEAN * ocean;
      // In the caves the murk closes in black: the dive lights are what you see by. In a pocket's air it thins (the
      // dark stays, but you're out of the water).
      // (So in the Sunbreak Caves' flooded level, under Palm Cay.)
      const flooded = sunbreakFloodDark(p.x, p.y, p.z);
      const dark = Math.max(caveDark(p.x, p.y, p.z), flooded);
      this.caveDark = dark;
      this.caves.setCameraDark(dark);
      if (dark > 0) {
        const pocket = inPocketAir(p.x, p.y, p.z);
        this.color.multiplyScalar(1 - 0.94 * dark);
        this.fog.color.copy(this.color);
        // (The flooded level under Palm Cay is still, filtered water, clear as a cenote's: the dive light carries.)
        this.fog.density += ((pocket ? 0.02 : flooded >= dark ? FLOOD_DENSITY : CAVE_DENSITY) - this.fog.density) * dark;
        if (pocket) murkOverride = 0;
      }
      this.sight = Math.max(25, 2.2 / this.fog.density);
      this.uCamera.value.copy(p);
      camera.matrixWorld.extractBasis(this.uRight.value, this.uUp.value, new THREE.Vector3());
      if (sun) this.uSun.value.copy(sun);
      this.uDay.value = day;
      this.uShaft.value = Math.max(2.5, WATER_LEVEL - seabedY(this.lands, p.x, p.z) - 0.4);
      this.uWater.value.set(this.color.r, this.color.g, this.color.b);
    } else {
      this.fog.density = 0;
      this.caveDark = 0;
      this.caves.setCameraDark(0);
    }
    return murkOverride ?? Math.max(0, Math.min(1, depth * 1.5));
  }

  /** Fills a few rows of the sea grass cover map (the sand darkens under the meadows the grass grows in). */
  private growCover(): void {
    const { width, height } = this.cover.image;
    if (this.coverRow >= height) return;
    const { west, north } = SHELF_BOUNDS;
    const data = this.cover.image.data as Uint8Array;
    const end = Math.min(height, this.coverRow + COVER_ROWS_PER_FRAME);
    for (let j = this.coverRow; j < end; j++) {
      for (let i = 0; i < width; i++) {
        data[(j * width + i) * 4] = Math.round(grassCover(this.lands, west + (i + 0.5) * COVER_STEP, north + (j + 0.5) * COVER_STEP) * 255);
      }
    }
    this.coverRow = end;
    if (end >= height) this.cover.needsUpdate = true;
  }

  dispose(): void {
    this.bed.geometry.dispose();
    this.deepBed.geometry.dispose();
    this.deepMaterial.dispose();
    this.rocks.dispose();
    this.wall.dispose();
    this.arches.dispose();
    this.caves.dispose();
    this.debris.dispose();
    this.vents.dispose();
    this.surface.geometry.dispose();
    this.shafts.geometry.dispose();
    this.motes.geometry.dispose();
    this.material.dispose();
    this.surfaceMaterial.dispose();
    this.shaftMaterial.dispose();
    this.moteMaterial.dispose();
    this.cover.dispose();
  }
}

/** The bed over the plateau (the islands' shelves and beaches, and the flat bay floor), on a fine grid. */
function bedGeometry(lands: readonly Land[]): THREE.BufferGeometry {
  const { west, east, north, south } = SHELF_BOUNDS;
  const nx = Math.ceil((east - west) / BED_STEP);
  const nz = Math.ceil((south - north) / BED_STEP);
  const g = new THREE.PlaneGeometry(east - west, south - north, nx, nz).rotateX(-Math.PI / 2).translate((west + east) / 2, 0, (north + south) / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, seabedY(lands, pos.getX(i), pos.getZ(i)));
  g.computeVertexNormals();
  return g;
}

/** Sand, darkened under the sea grass in `cover` (a map over the plateau); bare where there is no cover map. */
export function sandMaterial(cover: THREE.Texture | null, meadow: THREE.Node<"float"> | null = null): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const p = positionWorld.xz;
  const { west, east, north, south } = SHELF_BOUNDS;
  // Ripples: crests about 45 cm apart running across the current, wandering where the noise bends them.
  const warp = mx_noise_float(vec2(p.x.mul(0.09), p.y.mul(0.09))).mul(6).add(mx_noise_float(vec2(p.x.mul(0.4), p.y.mul(0.4))).mul(1.2));
  const across = p.x.mul(0.94).add(p.y.mul(0.34)).mul((Math.PI * 2) / 0.5).add(warp);
  // Fade the ripples out with distance (they'd shimmer), and let them die away in patches.
  const near = smoothstep(28, 6, positionWorld.sub(cameraPosition).length());
  const patchy = smoothstep(-0.3, 0.4, mx_noise_float(vec2(p.x.mul(0.05).add(9), p.y.mul(0.05))));
  const ripple = pow(sin(across).mul(0.5).add(0.5), 1.6).sub(0.5).mul(near).mul(patchy).add(0.5);
  // Sand waves: long low ridges a few metres apart, seen as soft bands of light and shade much further than the ripples.
  const waveWarp = mx_noise_float(vec2(p.x.mul(0.03).add(4), p.y.mul(0.03))).mul(5);
  const sandWave = sin(p.x.mul(0.3).sub(p.y.mul(0.8)).mul((Math.PI * 2) / 4.2).add(waveWarp)).mul(smoothstep(80, 20, positionWorld.sub(cameraPosition).length())).mul(smoothstep(-0.4, 0.2, mx_noise_float(vec2(p.x.mul(0.02), p.y.mul(0.02).add(5)))));
  // Mottling: darker drifts of shell grit and weed, and paler bare patches.
  const mottle = mx_noise_float(vec2(p.x.mul(0.08), p.y.mul(0.08))).mul(0.5).add(mx_noise_float(vec2(p.x.mul(0.5), p.y.mul(0.5))).mul(0.18));
  // Toward the city (the south of the bay) the bottom is silt, greyer and greener; out north it's clean coral sand.
  // Out in the open sea past the plateau it's clean sand again, whichever side of the islands.
  const north01 = clamp(p.y.negate().sub(40).div(300).add(ocean()), 0, 1);
  const clean = mix(vec3(0.27, 0.28, 0.21), vec3(0.44, 0.41, 0.32), north01);
  // Deep down past the drop-off the sand turns to a finer, greyer ooze (the colour loss is the water's, on top).
  const sand = mix(clean, vec3(0.3, 0.31, 0.3), smoothstep(14, 45, depthBelow()).mul(0.6));
  // Under the meadows: dark with roots, detritus and the grass's own shade.
  const coverUv = vec2(p.x.sub(west).div(east - west), p.y.sub(north).div(south - north));
  // (Or, outside the bay's cover map, a meadow share the caller works out: the keys' turtle grass, cays-view.ts.)
  const grassShare = cover ? smoothstep(0.05, 0.7, texture(cover, coverUv).r) : meadow;
  const grassBed = grassShare ? mix(sand, vec3(0.2, 0.22, 0.13), grassShare) : sand;
  // Patches of shell hash and coral rubble: coarse, pale and speckled, tens of metres apart.
  const hashAt = smoothstep(0.28, 0.45, mx_noise_float(vec2(p.x.mul(0.07).add(21), p.y.mul(0.07).sub(7))));
  const speckle = smoothstep(0.25, 0.6, mx_noise_float(vec2(p.x.mul(13), p.y.mul(13)))).mul(smoothstep(16, 3, positionWorld.sub(cameraPosition).length()));
  const shell = mix(vec3(0.58, 0.55, 0.47), vec3(0.34, 0.31, 0.26), speckle.mul(0.6));
  // And mats of brown-green algae and diatom film, darker, in the hollows between.
  const matAt = smoothstep(0.22, 0.42, mx_noise_float(vec2(p.x.mul(0.09).sub(13), p.y.mul(0.09).add(29)))).mul(float(1).sub(hashAt));
  const bed = mix(mix(grassBed, shell, hashAt.mul(0.85)), vec3(0.13, 0.15, 0.08), matAt.mul(0.75));
  const color = bed.mul(mottle.mul(0.4).add(0.9)).mul(ripple.mul(0.22).add(0.88)).mul(sandWave.mul(0.1).add(1));
  m.colorNode = throughWater(color);
  // Caustics are sunlight: they light the sand by its own colour, and the ripple crests catch more of them.
  m.emissiveNode = causticLight(1.5).mul(color).mul(ripple.mul(0.5).add(0.75));
  return m;
}

/**
 * The surface from below. Inside Snell's window (48.6 degrees round straight up) the sky shows through, bright and
 * broken up by the waves, with the sun in it; outside the window the surface is a mirror of the murk below (total
 * internal reflection), a little lighter than the water.
 */
function surfaceMaterial(sun: U3, day: UNum, water: U3): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ side: THREE.BackSide, fog: true });
  const view = normalize(positionWorld.sub(cameraPosition));
  const p = positionWorld.xz;
  const wobble = mx_noise_float(vec2(p.x.mul(0.6).add(time.mul(0.4)), p.y.mul(0.6).sub(time.mul(0.3)))).mul(0.06);
  const up = view.y.add(wobble);
  // A crisp edge (the window is sharp to a diver's eye, only wavering with the waves).
  const window = smoothstep(0.645, 0.675, up);
  // The sky through the window: bright and pale overhead, deeper toward the rim where the horizon is squeezed in, and
  // rippled: broad swells, with the crests' facets catching the light in a bright wavering net.
  const n1 = mx_noise_float(vec2(p.x.mul(0.35).add(time.mul(0.35)), p.y.mul(0.35).sub(time.mul(0.28))));
  const n2 = mx_noise_float(vec2(p.x.mul(1.1).sub(time.mul(0.5)), p.y.mul(1.1).add(time.mul(0.42))));
  const waves = n1.mul(0.6).add(n2.mul(0.4)).mul(0.5).add(0.5);
  const n3 = mx_noise_float(vec2(p.x.mul(0.9).add(n1.mul(0.8)).add(time.mul(0.3)), p.y.mul(0.9).sub(n2.mul(0.8)).sub(time.mul(0.25))));
  const crest = pow(float(1).sub(n3.abs()), 6);
  const zenith = smoothstep(0.66, 0.97, up);
  const sky = mix(vec3(0.16, 0.45, 0.62), vec3(0.5, 0.78, 0.92), zenith).mul(waves.mul(0.3).add(0.8).add(crest.mul(0.28)));
  // The sun, refracted toward the vertical (n = 1.33): a hot core the waves break up, in a soft glow.
  const refracted = normalize(vec3(sun.x.div(1.33), sun.y.max(0.2), sun.z.div(1.33)));
  const toSun = dot(view, refracted).max(0);
  const disc = pow(toSun, 900).mul(crest.add(0.4)).mul(4).add(pow(toSun, 60).mul(0.45)).add(pow(toSun, 8).mul(0.12));
  // Outside the window: total internal reflection of the depths, darker than the water around, the waves' slopes
  // catching a little light.
  const mirror = vec3(water).mul(waves.mul(0.3).add(0.8).add(crest.mul(0.15)));
  // A thin bright rim at the window's edge, where the whole horizon is squeezed together.
  const rim = smoothstep(0.62, 0.66, up).mul(smoothstep(0.69, 0.66, up)).mul(0.3);
  m.colorNode = mix(mirror, sky.add(disc), window).add(rim).mul(day);
  return m;
}

/**
 * Shafts of sunlight: tall soft sheets hanging from the surface in cells fixed to the world (so a diver swims past
 * them), each turned to face the camera about its own slanted axis, flickering as the waves above focus and lose
 * the light. Additive, no fog (light added along the view), faded out near and far.
 */
function shaftGeometry(count: number): THREE.BufferGeometry {
  // Each shaft: a quad, corners (-1..1, 0..1) in `corner`, its random seed in `seed`.
  const corner: number[] = [];
  const seed: number[] = [];
  const index: number[] = [];
  for (let i = 0; i < count; i++) {
    const s = (i * 0.618034) % 1;
    for (const [cx, cy] of [
      [-1, 0],
      [1, 0],
      [1, 1],
      [-1, 1],
    ]) {
      corner.push(cx!, cy!);
      seed.push(i, s);
    }
    const b = i * 4;
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 4 * 3), 3));
  g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('seed', new THREE.Float32BufferAttribute(seed, 2));
  // Transparent things still write the normal buffer GTAO reads: without a sane normal it shades them as dark slabs.
  g.setAttribute('normal', upNormals(count * 4));
  g.setIndex(index);
  return g;
}

/**
 * Leaves the normal buffer GTAO reads as the opaque scene wrote it: this thing's normal goes out with zero alpha, so
 * blending keeps what was there. (Light in the water occludes nothing.)
 */
function keepNormals(m: THREE.NodeMaterial): void {
  m.mrtNode = mrt({ normal: vec4(0, 0, 1, 0) }).setBlendMode('normal', new THREE.BlendMode(THREE.NormalBlending));
  // Blend colour over what's behind, but leave the target's alpha alone: lowering it lets the page show through the
  // canvas, which reads as dark slabs wherever a shaft or speck is drawn.
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.SrcAlphaFactor;
  m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.ZeroFactor;
  m.blendDstAlpha = THREE.OneFactor;
}

function upNormals(n: number): THREE.BufferAttribute {
  return new THREE.Float32BufferAttribute(new Float32Array(n * 3).map((_, i) => (i % 3 === 1 ? 1 : 0)), 3);
}

/** Shafts sit in a 40 m tile that repeats round the camera: each one's place in the tile comes from its seed. */
const SHAFT_TILE = 40;

function shaftMaterial(cam: U3, sun: U3, day: UNum, length: UNum): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide });
  const corner = attribute('corner', 'vec2');
  const seed = attribute('seed', 'vec2');
  // Place in the tile, wrapped to the tile round the camera so shafts stay put in the world.
  const hx = fract(sin(seed.x.mul(12.9898)).mul(43758.5453));
  const hz = fract(sin(seed.x.mul(78.233)).mul(24634.6345));
  const local = vec2(hx, hz).mul(SHAFT_TILE);
  const rel = fract(local.sub(vec2(cam.x, cam.z)).div(SHAFT_TILE).add(0.5)).sub(0.5).mul(SHAFT_TILE);
  const top = vec3(cam.x.add(rel.x), WATER_LEVEL, cam.z.add(rel.y));
  // Slant: down along the refracted sun.
  const down = normalize(vec3(sun.x.negate().div(1.33), sun.y.max(0.25).negate(), sun.z.negate().div(1.33)));
  const along = down.mul(corner.y.mul(length));
  // Face the camera: the quad's width runs across the view about the shaft's axis.
  const mid = top.add(down.mul(length.mul(0.5)));
  const side = normalize(down.cross(mid.sub(cameraPosition)));
  const width = float(0.6).add(seed.y.mul(1.6));
  m.positionNode = top.add(along).add(side.mul(corner.x.mul(width)));
  // Soft across, fading down the shaft and toward the surface, flickering with the waves.
  const across = float(1).sub(corner.x.mul(corner.x));
  const fall = pow(float(1).sub(corner.y), 1.2).mul(smoothstep(0, 0.06, corner.y)).mul(smoothstep(1, 0.7, corner.y));
  const flicker = sin(time.mul(0.6).add(seed.x.mul(3.7))).mul(0.5).add(0.5).mul(sin(time.mul(1.7).add(seed.x)).mul(0.25).add(0.75));
  const dist = positionWorld.sub(cameraPosition).length();
  const fade = smoothstep(1.5, 5, dist).mul(smoothstep(36, 16, dist));
  // Light gets used up going down: strong in the top few metres, gone by about 20 m (so at the wreck, 40 m down,
  // none hang in front of the diver), and dim when seen from deep, the water above them in the way.
  const shallow = smoothstep(22, 4, float(WATER_LEVEL).sub(positionWorld.y));
  const fromDeep = smoothstep(30, 8, float(WATER_LEVEL).sub(cam.y));
  // Plain alpha over the water behind, in a bright pale colour: reads as light in the water and, unlike additive
  // blending, survives every backend and the post chain.
  const strength = across.mul(across).mul(across).mul(fall).mul(flicker).mul(fade).mul(shallow).mul(fromDeep).mul(day).mul(0.3);
  m.colorNode = vec3(0.7, 0.92, 0.98);
  m.opacityNode = strength;
  keepNormals(m);
  return m;
}

/** Specks in the water (marine snow, plankton, silt): tiny camera-facing quads in a box that wraps round the camera. */
const MOTE_BOX = 14;
function moteGeometry(count: number): THREE.BufferGeometry {
  const corner: number[] = [];
  const home: number[] = [];
  const index: number[] = [];
  let s = 12345;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < count; i++) {
    const hx = rnd() * MOTE_BOX;
    const hy = rnd() * MOTE_BOX;
    const hz = rnd() * MOTE_BOX;
    for (const [cx, cy] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
    ]) {
      corner.push(cx!, cy!);
      home.push(hx, hy, hz);
    }
    const b = i * 4;
    index.push(b, b + 1, b + 2, b, b + 2, b + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(new Float32Array(count * 4 * 3), 3));
  g.setAttribute('corner', new THREE.Float32BufferAttribute(corner, 2));
  g.setAttribute('home', new THREE.Float32BufferAttribute(home, 3));
  g.setAttribute('normal', upNormals(count * 4));
  g.setIndex(index);
  return g;
}

function moteMaterial(
  cam: U3,
  right: U3,
  up: U3,
  water: U3,
  day: UNum,
): THREE.MeshBasicNodeMaterial {
  const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, fog: false });
  const corner = attribute('corner', 'vec2');
  const home = attribute('home', 'vec3');
  // Drift with the current and sink slowly; wrap into the box round the camera.
  const drift = vec3(time.mul(0.12), time.mul(-0.03), time.mul(0.05));
  const rel = fract(home.add(drift).sub(vec3(cam)).div(MOTE_BOX)).sub(0.5).mul(MOTE_BOX);
  const centre = vec3(cam).add(rel);
  const size = float(0.008).add(fract(home.x.mul(7.31)).mul(0.012));
  const pos = centre.add(vec3(right).mul(corner.x.mul(size))).add(vec3(up).mul(corner.y.mul(size)));
  // Above the surface there's no water to hang in.
  m.positionNode = vec3(pos.x, pos.y.min(WATER_LEVEL - 0.05), pos.z);
  const dist = rel.length();
  const round = float(1).sub(corner.length()).max(0);
  const alpha = round.mul(smoothstep(MOTE_BOX * 0.5, MOTE_BOX * 0.2, dist)).mul(smoothstep(0.25, 0.8, dist)).mul(0.75);
  m.colorNode = vec3(water).mul(2.2).add(vec3(0.12, 0.13, 0.12).mul(day));
  m.opacityNode = alpha;
  keepNormals(m);
  return m;
}
