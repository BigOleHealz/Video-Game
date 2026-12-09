export type QualityTier = 'low' | 'medium' | 'high';
export type QualitySetting = QualityTier | 'auto';

/** Everything that varies by tier lives here. Nothing else in the client may branch on device type. */
export interface QualityProfile {
  tier: QualityTier;
  /** Cap on devicePixelRatio. */
  maxPixelRatio: number;
  /**
   * 4x MSAA (on the scene pass, which inherits the renderer's samples, and the canvas) only while the drawn pixel ratio is
   * below this. At 2x the extra pixels already smooth most edges and SMAA cleans up the rest, while MSAA there meant
   * storing and resolving 4 samples of every scene target (colour, GTAO normals, depth) at Retina size each frame.
   * Side-by-side shots at 2x showed no visible difference without it. At 1x and 1.5x it stays on.
   */
  msaaBelowPixelRatio: number;
  shadowMapSize: number;
  shadowsSoft: boolean;
  /** Whether people out of view still cast shadows (the shadow box reaches past the screen's edges). */
  offscreenCharacterShadows: boolean;
  /** Metres the sun's shadow frustum sits ahead of the player along the view (0 centres it on the player). */
  shadowLead: number;
  /**
   * Multiplies the detail ranges (small-cull.ts addRange: plant beds, garden foliage, dock fittings), which are set for
   * Low; Infinity draws them at any distance. Seen from the water or the air the whole bay is in view, and every bed of
   * plants and every cleat would cost its triangles.
   */
  detailScale: number;
  /** SMAA on the finished image (and, below msaaBelowPixelRatio, MSAA). */
  antialias: boolean;
  /** Post-processing switches. */
  ssao: boolean;
  bloom: boolean;
  /** Largest texture side the asset loader picks. */
  maxTextureSize: 1024 | 2048;
  /** Side of the building kit's PBR textures (stucco, concrete, asphalt...). */
  kitTextureSize: 512 | 1024;
  /**
   * Largest side of a texture set's roughness/AO (ORM) map. Roughness and occlusion are soft, low-detail signals: at half the
   * colour map's size they look the same from a player's eye, and every set saves 4.2 MB of GPU memory.
   */
  ormTextureSize: 512 | 1024;
  propShadows: boolean;
  /** Whether a character's alpha-card mesh (lashes, hair fringes) casts a sun shadow (shadow-casters.ts castCharacterShadows). */
  cardShadows: boolean;
  /** Smallest mesh drawn, as bounding radius over distance from the camera (0 draws everything in range). See small-cull.ts. */
  minFeatureSize: number;
  /** How near the camera (m) the street furniture (bins, meters, hydrants, benches, café sets) is drawn. */
  furnitureRange: number;
  /** How near the camera (m) fine wirework is drawn: the military base's razor wire (base-view.ts). */
  fenceDetailRange: number;
  /** How near the military base's land (m) the camera must be to draw the base in full; beyond it, one flat-coloured mesh (base-view.ts). */
  baseDetailRange: number;
  /** Metres beyond which world cells unload. */
  drawDistance: number;
  /** Cells farther than this (metres, to the cell's nearest edge) draw buildings as shells instead of kit pieces. */
  lodDistance: number;
  /** How many of the car styles (car-styles.ts, most common first after the Cheetah) are in use: each is a model to download and its own draws. */
  carStyles: number;
  /** Cars (traffic and parked) are drawn within this distance of the camera, m: past it one is a few pixels, and every car costs its triangles twice (main and shadow pass). */
  carRange: number;
  /** Most cars drawn at once, nearest in view first (Infinity: every car in range). Bounds the cars' triangles whatever the traffic. */
  maxCars: number;
  /** The car models' LOD (0 full). */
  carLod: number;
  /** Palms are drawn within this distance and in view, m (Infinity: every full palm, in view or not, so off-screen ones still cast shadows where props do; lighter palms are only drawn in view). */
  palmRange: number;
  /** Palms closer than this, m, are drawn as the full model; the rest as the lighter one. */
  palmNear: number;
  /**
   * Past this (m) the lighter palms are the lightest model (marina-palm-distant); Infinity never. Medium's 150 m matches
   * Isla Larga's palms: at the perf spawn 141 of the 159 lighter palms stand 200-550 m off, a few pixels tall, and as the
   * 2.4k-triangle model they were ~190k triangles of the view and as many again in the water's reflection.
   */
  palmDistant: number;
  /** Active rigid-body debris pieces from collapses. */
  maxDebris: number;
  /**
   * Real spot lights shared among the street lamps nearest the camera at night. None on Low or Medium: every lamp paints
   * its pool instead (street-lights.ts). Every real light is compiled into every lit shader, so these made each night
   * pixel cost more, and switching them on at dusk rebuilt every shader in the city (a long hitch).
   */
  streetLights: number;
  /**
   * Real point lights in the world scene, handed each frame to the strongest point lights at the camera (light-pool.ts):
   * interior lamps, police light bars, muzzle flashes, blasts. Fixed, so lights coming and going never rebuild shaders.
   */
  pointLights: number;
  water: WaterQuality;
  /** Width in pixels of the captured view out of a hero tower's windows (rendered once, on entering the tower). */
  towerView: number;
  /** Rows of city blocks in the far-shore skyline round the bay (skyline.ts): more rows, a deeper city. */
  skylineRows: number;
  /** The skyline's fabric between its towers (mid-rises, shops, podiums, rooftop plant); Low draws towers only. */
  skylineFill: boolean;
  /** Sea life: most animals drawn, within what range (m), and the dolphin model's LOD. */
  marine: { count: number; range: number; lod: number; manatees: number };
}

/** How the bay is drawn. See water/water.ts. */
export interface WaterQuality {
  /** Planar reflection of the city as a fraction of screen resolution; 0 reflects only the sky. */
  reflection: number;
  /** Frames between reflection redraws (1 = every frame). */
  reflectionInterval: number;
  /** See the seawall and seabed through the water, tinted by its depth (reads the scene behind it). */
  refraction: boolean;
  /** Vertices per side of the camera-centred surface grid that the swell lifts; 0 keeps the water flat (one quad). */
  grid: number;
  /** Layers of baked chop sampled per pixel (2 or 3). */
  chopLayers: 2 | 3;
  /** Texels per side of the baked chop. */
  chopSize: 64 | 128;
}

export const PROFILES: Record<QualityTier, QualityProfile> = {
  low: { tier: 'low', carStyles: 2, carRange: 140, maxCars: 10, carLod: 2, palmRange: 130, palmNear: 32, palmDistant: 60, maxPixelRatio: 1, msaaBelowPixelRatio: 0, shadowMapSize: 1024, shadowsSoft: false, shadowLead: 20, detailScale: 1, offscreenCharacterShadows: false, antialias: false, ssao: false, bloom: false, maxTextureSize: 1024, kitTextureSize: 512, ormTextureSize: 512, propShadows: false, cardShadows: false, minFeatureSize: 0.015, furnitureRange: 50, fenceDetailRange: 70, baseDetailRange: 150, drawDistance: 180, lodDistance: 60, maxDebris: 80, streetLights: 0, pointLights: 4, water: { reflection: 0, reflectionInterval: 1, refraction: false, grid: 0, chopLayers: 2, chopSize: 64 }, towerView: 320, skylineRows: 1, skylineFill: false, marine: { count: 5, range: 90, lod: 1, manatees: 8 } },
  medium: { tier: 'medium', carStyles: 2, carRange: 200, maxCars: Infinity, carLod: 1, palmRange: Infinity, palmNear: 70, palmDistant: 150, maxPixelRatio: 1.5, msaaBelowPixelRatio: Infinity, shadowMapSize: 2048, shadowsSoft: true, shadowLead: 0, detailScale: 1.5, offscreenCharacterShadows: true, antialias: true, ssao: true, bloom: true, maxTextureSize: 2048, kitTextureSize: 1024, ormTextureSize: 512, propShadows: true, cardShadows: true, minFeatureSize: 0, furnitureRange: 120, fenceDetailRange: 140, baseDetailRange: Infinity, drawDistance: 320, lodDistance: 110, maxDebris: 300, streetLights: 0, pointLights: 5, water: { reflection: 0.35, reflectionInterval: 2, refraction: true, grid: 96, chopLayers: 3, chopSize: 128 }, towerView: 640, skylineRows: 5, skylineFill: true, marine: { count: 8, range: 140, lod: 1, manatees: 12 } },
  high: { tier: 'high', carStyles: 6, carRange: 320, maxCars: Infinity, carLod: 0, palmRange: Infinity, palmNear: 110, palmDistant: Infinity, maxPixelRatio: 2, msaaBelowPixelRatio: 1.75, shadowMapSize: 4096, shadowsSoft: true, shadowLead: 0, detailScale: Infinity, offscreenCharacterShadows: true, antialias: true, ssao: true, bloom: true, maxTextureSize: 2048, kitTextureSize: 1024, ormTextureSize: 1024, propShadows: true, cardShadows: true, minFeatureSize: 0, furnitureRange: Infinity, fenceDetailRange: 220, baseDetailRange: Infinity, drawDistance: 500, lodDistance: 170, maxDebris: 600, streetLights: 12, pointLights: 8, water: { reflection: 0.6, reflectionInterval: 2, refraction: true, grid: 160, chopLayers: 3, chopSize: 128 }, towerView: 1024, skylineRows: 6, skylineFill: true, marine: { count: 13, range: 170, lod: 0, manatees: 16 } },
};

export interface DeviceHints {
  /** True on phones and tablets (coarse pointer, small screen). */
  mobile: boolean;
  /** navigator.deviceMemory in GB, when the browser reports it. */
  memoryGb?: number | undefined;
  cores?: number | undefined;
  webgpu: boolean;
  /** UNMASKED_RENDERER string, when available. */
  gpu?: string | undefined;
}

const DISCRETE_GPU = /nvidia|geforce|rtx|radeon rx|apple m\d (pro|max|ultra)/i;

/** A conservative first guess. There is no runtime governor: players change the tier (and resolution) in settings. */
export function pickAutoTier(hints: DeviceHints): QualityTier {
  if (hints.mobile) return 'low';
  if (hints.memoryGb !== undefined && hints.memoryGb < 4) return 'low';
  if (hints.gpu && DISCRETE_GPU.test(hints.gpu) && (hints.cores ?? 4) >= 8) return 'high';
  return 'medium';
}

/** How sharp the 3D image is drawn: the tier's own cap, or a lower one the player picked. The HUD is always full sharpness. */
export type ResolutionSetting = 'auto' | 'sharp' | 'balanced' | 'fast';
const RESOLUTION_CAPS: Record<Exclude<ResolutionSetting, 'auto'>, number> = { sharp: 2, balanced: 1.5, fast: 1 };

/** The pixel ratio the 3D view is drawn at, and whether MSAA is worth it there. */
export function renderScale(profile: QualityProfile, setting: ResolutionSetting, devicePixelRatio: number): { pixelRatio: number; msaa: boolean } {
  const cap = setting === 'auto' ? profile.maxPixelRatio : RESOLUTION_CAPS[setting];
  const pixelRatio = Math.min(devicePixelRatio || 1, cap);
  return { pixelRatio, msaa: profile.antialias && pixelRatio < profile.msaaBelowPixelRatio };
}

export function resolveQuality(setting: QualitySetting, hints: DeviceHints): QualityProfile {
  return PROFILES[setting === 'auto' ? pickAutoTier(hints) : setting];
}

const STORAGE_KEY = 'quality';

export function loadQualitySetting(): QualitySetting {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    if (value === 'low' || value === 'medium' || value === 'high' || value === 'auto') return value;
  } catch {
    // Storage can be blocked (private mode); fall through to auto.
  }
  return 'auto';
}

export function saveQualitySetting(setting: QualitySetting): void {
  try {
    localStorage.setItem(STORAGE_KEY, setting);
  } catch {
    // Not fatal: the setting just won't persist.
  }
}

const RESOLUTION_KEY = 'resolution';

export function loadResolutionSetting(): ResolutionSetting {
  try {
    const value = localStorage.getItem(RESOLUTION_KEY);
    if (value === 'sharp' || value === 'balanced' || value === 'fast' || value === 'auto') return value;
  } catch {
    // Storage can be blocked (private mode); fall through to auto.
  }
  return 'auto';
}

export function saveResolutionSetting(setting: ResolutionSetting): void {
  try {
    localStorage.setItem(RESOLUTION_KEY, setting);
  } catch {
    // Not fatal: the setting just won't persist.
  }
}
