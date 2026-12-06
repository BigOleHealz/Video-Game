import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { QualityProfile } from './quality';
import { enableShadowProxies } from './shadow-casters';
import { addNightSky, type NightSkyUniforms } from './night-sky';
import { duskOf, goldenOf, nightOf, sunAngles } from './daylight';
import { SkyLight } from './sky-light';

/** Moonlight at full night (the directional light, cool). */
const MOON_INTENSITY = 0.38;
/** How much of the shadow the moon's light loses at full night (0 keeps the sun's full-strength shadow). */
const MOON_SHADOW_FADE = 0.55;
/** Extra image light from the night dome, and the hemisphere fill, at full night. */
const NIGHT_ENV = 0.7;
/** Inside a walk-in building: the share of the sky's image light cut, the warm bounce fill by day and by night (lamps), and the exposure opened by day. */
const ROOM_SKY_CUT = 0.85;
const ROOM_FILL_DAY = 0.9;
const ROOM_FILL_NIGHT = 0.3;
const ROOM_EXPOSURE = 0.12;
const ROOM_FILL_SKY = new THREE.Color(0xfff1dc);
const ROOM_FILL_GROUND = new THREE.Color(0xd6bf9f);
const NIGHT_HEMI = 0.15;
/** How far the exposure opens at full night (on top of the day's 0.75). */
const NIGHT_EXPOSURE = 0.4;
/** How much of the sky's image light is cut at the height of the golden hour. */
const GOLDEN_ENV_CUT = 0.45;

/**
 * M0 test world: a sky driven by the time of day, a sun with soft shadows,
 * sky-based image lighting and a ground plane. Real district art arrives in M1.
 */
export class World {
  readonly scene = new THREE.Scene();
  private sky = new SkyMesh();
  private sun = new THREE.DirectionalLight(0xffffff, 3);
  private hemi = new THREE.HemisphereLight(0xbfd8ff, 0x6b5a45, 0.6);
  private ground: THREE.Mesh;
  private sunDirection = new THREE.Vector3();
  private shadowCentre = new THREE.Vector3();
  private shadowLead: number;
  readonly pmrem: THREE.PMREMGenerator;
  private skyLight: SkyLight;
  /** The sun height the image lighting was last baked (or started baking) for. */
  private envSunY = Number.NaN;
  /** The sky state the image lighting was last baked for (see setTimeOfDay). */
  private envHour = Number.NaN;
  /** How many times the sky has been baked into image lighting (for tests). */
  envBakes = 0;
  /** 0 by day, 1 at full dark. Street lamps and window lights follow it. */
  night = 0;
  /** 0 outside dusk and dawn, 1 at the height of the afterglow (sun just under the horizon). */
  dusk = 0;
  /** 0 by day and night, 1 in the golden hour (low sun, still up). */
  golden = 0;
  private nightSky: NightSkyUniforms;
  private moonDirection = new THREE.Vector3(0, 1, 0);
  /** In a pocket interior (the casino): the room lights itself, so no sun, sky light or night exposure gets in. */
  private indoors = false;
  private hour = 12;
  /** The sky fill while indoors (the room's own soft warm fill), or null for none. */
  private indoorFill: { sky: number; ground: number; intensity: number } | null = null;
  /** How far into Blackwater Caves the camera is (0..1): the sun and sky light fade out (setCaveDark). */
  private caveDark = 0;
  /** How far inside a walk-in building the camera is (0..1, eased at the door): see setRoomShade. */
  private roomShade = 0;

  constructor(private readonly renderer: THREE.WebGPURenderer, profile: QualityProfile) {
    this.sky.scale.setScalar(4500);
    // Before the far sea (skyline.ts), which draws without depth over it.
    this.sky.renderOrder = -2;
    this.sky.turbidity.value = 6;
    this.sky.rayleigh.value = 1.6;
    this.nightSky = addNightSky(this.sky);
    this.scene.add(this.sky);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.setScalar(profile.shadowMapSize);
    const s = this.sun.shadow.camera;
    s.left = s.bottom = -40;
    s.right = s.top = 40;
    s.near = 1;
    s.far = 300;
    this.sun.shadow.bias = -0.0005;
    this.sun.shadow.normalBias = 0.02;
    enableShadowProxies(s);
    this.shadowLead = profile.shadowLead;
    this.scene.add(this.sun, this.sun.target, this.hemi);

    this.ground = new THREE.Mesh(
      new THREE.PlaneGeometry(600, 600),
      new THREE.MeshStandardNodeMaterial({ color: 0x77756f, roughness: 0.92, metalness: 0 }),
    );
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);

    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.skyLight = new SkyLight(renderer, this.sky);
  }

  /**
   * hour: 0..24. Moves the sun, sets light colour and strength, and refreshes image lighting when it has changed enough.
   * `settle` bakes that light at once instead of over the next few frames (a jump in time, a screenshot).
   */
  setTimeOfDay(hour: number, settle = false): void {
    this.hour = hour;
    const { elevation, azimuth } = sunAngles(hour);
    this.sunDirection.setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
    this.sky.sunPosition.value.copy(this.sunDirection);
    // A full moon, opposite the sun: it rises as the sun sets and stands about 55 degrees up at midnight.
    this.moonDirection.copy(this.sunDirection).negate();
    this.nightSky.sunDir.value.copy(this.sunDirection);
    this.nightSky.moonDir.value.copy(this.moonDirection);
    const up = Math.max(0, this.sunDirection.y);
    this.night = nightOf(this.sunDirection.y);
    this.dusk = duskOf(this.sunDirection.y);
    this.nightSky.night.value = this.night;
    this.nightSky.dusk.value = this.dusk;
    // Golden hour: the low sun warms to amber, and the hazy glow round it (Mie scattering) is thinned, or the sky it
    // bakes into the image light flooded every shaded wall facing the sun near-white.
    const golden = goldenOf(this.sunDirection.y);
    this.golden = golden;
    this.sky.mieCoefficient.value = 0.005 - 0.0025 * golden;
    if (this.sunDirection.y > -0.02) {
      this.sun.intensity = 3.2 * Math.min(1, up * 3);
      this.sun.color.setHSL(0.09 + 0.04 * Math.min(1, up * 2) - 0.03 * golden, 0.8 + 0.1 * golden, 0.5 + 0.45 * Math.min(1, up * 2) - 0.16 * golden);
    } else {
      // Moonlight: the same shadowed light, cool and dim, from the moon (never lower than about 20 degrees, so its
      // shadows don't run the length of the street while it rises).
      this.sunDirection.copy(this.moonDirection);
      this.sunDirection.y = Math.max(this.sunDirection.y, 0.36);
      this.sunDirection.normalize();
      this.sun.intensity = MOON_INTENSITY * this.night;
      this.sun.color.setHSL(0.6, 0.45, 0.78);
    }
    // Moon shadows are faint: crisp black palm shadows on a night road read as daylight (#916).
    this.sun.shadow.intensity = 1 - MOON_SHADOW_FADE * this.night;
    // The physical sky is very bright as an environment; scale it so the sun stays the key light. At night the baked
    // sky is the dim blue dome (night-sky.ts), so it's opened up to give the shade a cool fill instead of black.
    this.scene.environmentIntensity = 0.04 + 0.22 * Math.min(1, up * 2.5) * (1 - GOLDEN_ENV_CUT * golden) + NIGHT_ENV * this.night;
    // Sky fill: pale blue by day; by night a moonlit blue that keeps faces and streets readable away from the lamps.
    this.hemi.intensity = 0.04 + NIGHT_HEMI * this.night;
    this.hemi.color.setHSL(0.6, 0.5 + 0.1 * this.night, 0.7 - 0.08 * this.night);
    this.hemi.groundColor.setHSL(0.08 - 0.02 * this.night, 0.25, 0.32 - 0.12 * this.night);
    // Open the exposure at night, as an eye or a camera would.
    this.renderer.toneMappingExposure = 0.75 + NIGHT_EXPOSURE * this.night;
    if (this.caveDark > 0) {
      // Under the plateau no daylight gets in: only intensities change, so no shader's key does.
      const keep = 1 - 0.96 * this.caveDark;
      this.sun.intensity *= keep;
      this.scene.environmentIntensity *= keep;
      this.hemi.intensity *= keep;
    }
    if (this.roomShade > 0) {
      // Inside a walk-in building the sky light is the image light of the whole open sky, but a room only sees the sky
      // through its windows: unshadowed, it lit every wall, floor and sofa the sky's blue (renders read cold and flat).
      // Cut it, and stand in the light bounced off the room's own floor and walls with a warm hemisphere fill, as a
      // daylit room is lit (by night, its lamps). The sun stays: it still falls through the windows. Only intensities
      // and colours change here, so no shader's key does (light-pool.ts).
      const k = this.roomShade;
      this.scene.environmentIntensity *= 1 - ROOM_SKY_CUT * k;
      const day = 1 - this.night;
      this.hemi.color.lerp(ROOM_FILL_SKY, k);
      this.hemi.groundColor.lerp(ROOM_FILL_GROUND, k);
      this.hemi.intensity += k * (ROOM_FILL_DAY * day + ROOM_FILL_NIGHT * this.night);
      this.renderer.toneMappingExposure += ROOM_EXPOSURE * k * day;
    }
    if (this.indoors) {
      // The room brings its own image light on its own materials: the scene's environment is never swapped, as that is
      // part of every lit shader's key and would rebuild (and black out) everything in view at the door.
      this.sun.intensity = 0;
      this.scene.environmentIntensity = 0.03;
      const fill = this.indoorFill;
      this.hemi.intensity = fill?.intensity ?? 0;
      if (fill) {
        this.hemi.color.set(fill.sky);
        this.hemi.groundColor.set(fill.ground);
      }
      this.renderer.toneMappingExposure = 0.95;
    }
    // The sun's shadow map has nothing to light indoors: stop re-rendering it (the whole city's casters) until we're out.
    this.sun.shadow.autoUpdate = !this.indoors;
    // The sky is re-baked into image lighting only when it has visibly changed: the sun's height in steps, finer round
    // the horizon where the colours move fast, coarse in the full night where only the moon creeps along. A step of the
    // day is spread over a few frames (SkyLight); a jump of more than a couple of steps is baked at once.
    const sunY = this.sky.sunPosition.value.y;
    const step = this.night >= 0.999 ? 0.15 : Math.abs(sunY) < 0.3 ? 0.04 : 0.1;
    const bucket = Math.round(sunY / step) * 1000 + Math.round(step * 100);
    if (bucket !== this.envHour) {
      this.envHour = bucket;
      this.envBakes++;
      const jump = !(Math.abs(sunY - this.envSunY) <= 2.5 * step);
      this.envSunY = sunY;
      if (settle || jump || !this.skyLight.texture) this.skyLight.bakeNow();
      else this.skyLight.request();
      const texture = this.skyLight.texture;
      if (texture) this.scene.environment = texture;
    } else if (settle && this.skyLight.baking) {
      this.skyLight.bakeNow();
    }
  }

  /** Runs the next part of a spread sky bake. Call once a frame. */
  stepEnvironment(): void {
    this.skyLight.step();
  }

  /** Turns the outside light off (or back on) for a pocket interior that lights itself. */
  setIndoors(indoors: boolean): void {
    if (indoors === this.indoors) return;
    this.indoors = indoors;
    this.setTimeOfDay(this.hour);
  }

  /** Runs `draw` (an extra view such as a reflection capture) without re-rendering the sun's shadow map for it. */
  withoutShadowUpdate<T>(draw: () => T): T {
    const was = this.sun.shadow.autoUpdate;
    this.sun.shadow.autoUpdate = false;
    try {
      return draw();
    } finally {
      this.sun.shadow.autoUpdate = was;
    }
  }

  /**
   * The sky fill to use while indoors (a pocket room's soft warm light, so nothing falls to black on tiers without point
   * lights), or null for none. It drives the world's own hemisphere light: a room adding a light of its own would change
   * every lit shader's key.
   */
  setIndoorFill(fill: { sky: number; ground: number; intensity: number } | null): void {
    this.indoorFill = fill;
    this.setTimeOfDay(this.hour);
  }

  /**
   * How far inside a walk-in building (a shop, home, office or mansion) the camera is: 1 inside, 0 outside, eased by the
   * caller across the door so the light doesn't snap.
   */
  get roomShadeLevel(): number {
    return this.roomShade;
  }

  /** The scene's image-light intensity and exposure now (tests). */
  get lightLevels(): { env: number; hemi: number; exposure: number } {
    return { env: this.scene.environmentIntensity, hemi: this.hemi.intensity, exposure: this.renderer.toneMappingExposure };
  }

  setRoomShade(shade: number): void {
    const k = Math.round(shade * 25) / 25;
    if (k === this.roomShade) return;
    this.roomShade = k;
    this.setTimeOfDay(this.hour);
  }

  /** How deep in Blackwater Caves the camera is (Underwater.caveDark): the daylight fades with it. */
  setCaveDark(dark: number): void {
    const k = Math.round(dark * 50) / 50;
    if (k === this.caveDark) return;
    this.caveDark = k;
    this.setTimeOfDay(this.hour);
  }

  /** The direction toward the moon, unit length. */
  get moonDir(): THREE.Vector3 {
    return this.moonDirection;
  }

  /** The direction toward the sun (or where it would be), unit length. */
  get sunDir(): THREE.Vector3 {
    return this.sunDirection;
  }

  /** Under water the sky is never visible: anything that would show it shows the murk instead. */
  setUnderwater(color: THREE.Color | null): void {
    this.sky.visible = !color;
    this.scene.background = color;
  }

  /** The plain test ground, hidden once real streets and ground are built. */
  setGroundVisible(visible: boolean): void {
    this.ground.visible = visible;
  }

  /**
   * Keeps the shadow frustum on whatever the camera follows. With a shadow lead (Low) the frustum
   * moves that far ahead of the target along the view, so its area goes to what's on screen and
   * casters behind the camera aren't drawn into the shadow map.
   */
  follow(target: THREE.Vector3, camera?: THREE.Camera): void {
    // The sky dome rides with the camera: it is 4.5 km across, and Isla Larga is 4.6 km out, where a dome left at the
    // origin would be behind the camera and the sky black.
    if (camera) this.sky.position.set(camera.position.x, 0, camera.position.z);
    const c = this.shadowCentre.copy(target);
    if (camera && this.shadowLead > 0) {
      const dx = target.x - camera.position.x;
      const dz = target.z - camera.position.z;
      const d = Math.hypot(dx, dz);
      if (d > 1e-3) c.set(target.x + (dx / d) * this.shadowLead, target.y, target.z + (dz / d) * this.shadowLead);
    }
    this.sun.target.position.copy(c);
    this.sun.position.copy(c).addScaledVector(this.sunDirection, 120);
  }

  dispose(): void {
    this.skyLight.dispose();
    this.pmrem.dispose();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.sky.geometry.dispose();
    (this.sky.material as THREE.Material).dispose();
    this.sun.dispose();
  }
}
