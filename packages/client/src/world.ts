import * as THREE from 'three/webgpu';
import { SkyMesh } from 'three/addons/objects/SkyMesh.js';
import type { QualityProfile } from './quality';
import { enableShadowProxies } from './shadow-casters';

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
  private envTarget: THREE.RenderTarget | null = null;
  private envHour = -1;
  /** 0 by day, 1 at full dark. Street lamps and window lights follow it. */
  night = 0;
  /** In a pocket interior (the casino): the room lights itself, so no sun, sky light or night exposure gets in. */
  private indoors = false;
  private hour = 12;
  /** The interior's own image-based light while indoors (a prefiltered HDR of a lit hall), and how strong it is. */
  private interiorEnv: THREE.Texture | null = null;
  private interiorIntensity = 1;

  constructor(private readonly renderer: THREE.WebGPURenderer, profile: QualityProfile) {
    this.sky.scale.setScalar(4500);
    this.sky.turbidity.value = 6;
    this.sky.rayleigh.value = 1.6;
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
  }

  /** hour: 0..24. Moves the sun, sets light colour and strength, and refreshes image lighting when it has changed enough. */
  setTimeOfDay(hour: number): void {
    this.hour = hour;
    // Sun rises at 6, peaks at 13, sets at 20 (Miami-ish).
    const dayAngle = ((hour - 6) / 14) * Math.PI;
    const elevation = Math.sin(dayAngle) * 1.25;
    const azimuth = Math.PI * 0.75 - ((hour - 6) / 14) * Math.PI;
    this.sunDirection.setFromSphericalCoords(1, Math.PI / 2 - elevation, azimuth);
    this.sky.sunPosition.value.copy(this.sunDirection);
    const up = Math.max(0, this.sunDirection.y);
    const t = Math.min(1, Math.max(0, (this.sunDirection.y + 0.05) / 0.2));
    this.night = 1 - t * t * (3 - 2 * t);
    if (this.sunDirection.y > -0.02) {
      this.sun.intensity = 3.2 * Math.min(1, up * 3);
      this.sun.color.setHSL(0.09 + 0.04 * Math.min(1, up * 2), 0.8, 0.5 + 0.45 * Math.min(1, up * 2));
    } else {
      // Moonlight: the same shadowed light, cool and dim, from high in the opposite sky.
      this.sunDirection.set(-this.sunDirection.x, 0.8, -this.sunDirection.z).normalize();
      this.sun.intensity = 0.25 * this.night;
      this.sun.color.setHSL(0.6, 0.35, 0.75);
    }
    // The physical sky is very bright as an environment; scale it so the sun stays the key light.
    this.scene.environmentIntensity = 0.04 + 0.22 * Math.min(1, up * 2.5);
    this.hemi.intensity = 0.04 + 0.06 * this.night;
    this.hemi.color.setHSL(0.6, 0.5, 0.7);
    // Open the exposure at night, as an eye or a camera would.
    this.renderer.toneMappingExposure = 0.75 + 0.35 * this.night;
    if (this.indoors) {
      this.sun.intensity = 0;
      this.scene.environmentIntensity = this.interiorEnv ? this.interiorIntensity : 0.03;
      if (this.interiorEnv) this.scene.environment = this.interiorEnv;
      this.hemi.intensity = 0;
      this.renderer.toneMappingExposure = 0.95;
    }
    // The sun's shadow map has nothing to light indoors: stop re-rendering it (the whole city's casters) until we're out.
    this.sun.shadow.autoUpdate = !this.indoors;
    // Re-baking the sky into image lighting costs a few ms, so do it per in-game quarter hour, not per frame.
    const bucket = Math.round(hour * 4);
    if (bucket !== this.envHour) {
      this.envHour = bucket;
      this.refreshEnvironment();
    }
  }

  /** Turns the outside light off (or back on) for a pocket interior that lights itself. */
  setIndoors(indoors: boolean): void {
    if (indoors === this.indoors) return;
    this.indoors = indoors;
    if (!indoors && this.envTarget) this.scene.environment = this.envTarget.texture;
    this.setTimeOfDay(this.hour);
  }

  /** The image-based light to use while indoors (owned by the caller), or null for the dim default. */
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

  setInteriorEnvironment(texture: THREE.Texture | null, intensity = 1): void {
    this.interiorEnv = texture;
    this.interiorIntensity = intensity;
    if (!texture && this.envTarget) this.scene.environment = this.envTarget.texture;
    this.setTimeOfDay(this.hour);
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

  private refreshEnvironment(): void {
    const skyOnly = new THREE.Scene();
    const clone = this.sky.clone();
    skyOnly.add(clone);
    const previous = this.envTarget;
    this.envTarget = this.pmrem.fromScene(skyOnly);
    if (!(this.indoors && this.interiorEnv)) this.scene.environment = this.envTarget.texture;
    previous?.dispose();
  }

  dispose(): void {
    this.envTarget?.dispose();
    this.pmrem.dispose();
    this.ground.geometry.dispose();
    (this.ground.material as THREE.Material).dispose();
    this.sky.geometry.dispose();
    (this.sky.material as THREE.Material).dispose();
    this.sun.dispose();
  }
}
