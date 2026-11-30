import * as THREE from 'three/webgpu';
import { abs, float, mx_noise_float, positionWorld, pow, time, vec2, vec3 } from 'three/tsl';
import { BAY_BOUNDS, seabedY, WATER_LEVEL, type Land } from '@game/shared';

/** Seabed grid spacing (m). The bed is a smooth ramp from the seawall shelf to the floor, so coarse is fine. */
const BED_STEP = 6;
/** Underwater fog: a teal murk that swallows the view within about 25 m. */
const FOG_COLOR = new THREE.Color(0x14606a);
const FOG_DENSITY = 0.11;

/**
 * What a diver sees: a sandy seabed with moving caustics, and a scene fog that thickens the moment
 * the camera goes under. Above water the bed is hidden (the bay surface is opaque) and the fog is
 * off, so this costs nothing until someone dives.
 */
export class Underwater {
  /** The bed, and the surface seen from below (a bright sheet; the bay's own surface faces up only). */
  readonly group = new THREE.Group();
  private bed: THREE.Mesh;
  private surface: THREE.Mesh;
  private surfaceMaterial = new THREE.MeshBasicNodeMaterial({ color: 0x6cc4c4, side: THREE.BackSide, fog: true });
  /** Exponential fog, always on the scene (density 0 above water) so diving doesn't recompile shaders. */
  readonly fog = new THREE.FogExp2(FOG_COLOR.getHex(), 0);
  private material: THREE.MeshStandardNodeMaterial;

  constructor(lands: readonly Land[]) {
    this.bed = new THREE.Mesh(bedGeometry(lands), (this.material = sandMaterial()));
    this.bed.name = 'seabed';
    const { west, east, north, south } = BAY_BOUNDS;
    this.surface = new THREE.Mesh(
      new THREE.PlaneGeometry(east - west, south - north).rotateX(-Math.PI / 2).translate((west + east) / 2, WATER_LEVEL - 0.01, (north + south) / 2),
      this.surfaceMaterial,
    );
    this.surface.name = 'surface from below';
    this.group.add(this.bed, this.surface);
    this.group.visible = false;
  }

  /** True while the camera is under the surface (the world swaps the sky for the murk colour). */
  submerged = false;
  readonly color = FOG_COLOR;

  /** Call once per frame with the camera. Returns how far under the camera is, 0..1, for the HUD's tint. */
  update(camera: THREE.Camera): number {
    const depth = WATER_LEVEL - camera.position.y;
    this.submerged = depth > 0;
    this.group.visible = depth > -0.6;
    this.surface.visible = depth > 0;
    this.fog.density = depth > 0 ? FOG_DENSITY : 0;
    return Math.max(0, Math.min(1, depth * 1.5));
  }

  dispose(): void {
    this.bed.geometry.dispose();
    this.surface.geometry.dispose();
    this.material.dispose();
    this.surfaceMaterial.dispose();
  }
}

function bedGeometry(lands: readonly Land[]): THREE.BufferGeometry {
  const { west, east, north, south } = BAY_BOUNDS;
  const nx = Math.ceil((east - west) / BED_STEP);
  const nz = Math.ceil((south - north) / BED_STEP);
  const g = new THREE.PlaneGeometry(east - west, south - north, nx, nz).rotateX(-Math.PI / 2).translate((west + east) / 2, 0, (north + south) / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setY(i, seabedY(lands, pos.getX(i), pos.getZ(i)));
  g.computeVertexNormals();
  return g;
}

function sandMaterial(): THREE.MeshStandardNodeMaterial {
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 0.95, metalness: 0 });
  const p = positionWorld.xz;
  // Ripples in the sand, and light pooling through the waves above: the sharp bright web is the
  // ridges of two drifting noise fields.
  const ripple = mx_noise_float(vec2(p.x.mul(0.9), p.y.mul(0.35))).mul(0.06).add(1);
  const web = (s: number, k: number) => pow(float(1).sub(abs(mx_noise_float(vec2(p.x.mul(s).add(time.mul(0.25 * k)), p.y.mul(s).sub(time.mul(0.18 * k)))))), 10);
  // Fainter with depth: the shelf by the seawall glitters, the deep floor barely does.
  const shallow = positionWorld.y.sub(WATER_LEVEL - 9).div(6.6).clamp(0.15, 1);
  const caustic = web(0.45, 1).mul(web(0.62, -1.3)).mul(shallow);
  // Sunlight is mostly absorbed by the time it reaches the bed: darker sand, and the caustics carry the light.
  m.colorNode = vec3(0.3, 0.3, 0.24).mul(ripple);
  m.emissiveNode = vec3(0.55, 0.85, 0.8).mul(caustic).mul(1.6);
  return m;
}
