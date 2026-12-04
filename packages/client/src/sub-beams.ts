import * as THREE from 'three/webgpu';
import { attribute, float, normalView, positionViewDirection, smoothstep, vec3 } from 'three/tsl';

/** How far the floodlights' glow reaches ahead of the lamps (m), and how wide it has spread there. */
export const BEAM_LENGTH = 11;
const BEAM_FAR_WIDTH = 5;
const BEAM_NEAR_WIDTH = 0.35;
/** The two floodlights on the sub's bow frame (hull frame: the waterline amidships, bow -Z), measured off the model. */
export const SUB_LAMPS: readonly (readonly [number, number, number])[] = [[-0.85, -0.65, -3.05], [0.85, -0.65, -3.05]];
/** Each beam tips this far down (rad), to light the bottom ahead. */
const DROOP = 0.12;
/** Glow added at the lamp end of a beam: added light, before exposure. */
const GLOW = 0.12;

/**
 * The submarine's floodlights under the water: a soft wedge of added light ahead of each bow lamp, brightest at the lamp
 * and fading along and across it, so the beams read in the murk (shared/sub.ts). Each beam is two crossed quads (one
 * upright, one flat) that fade as they turn edge-on, so it reads as a glow from any side and never shows an outline.
 * Not a light: nothing joins the scene, so the light pool's shaders never change (lightKeyChanges stays 0). One
 * geometry and one material for every sub; each sub hangs a mesh of it on its hull. `dispose()` with the boats.
 */
export class SubBeams {
  readonly geometry: THREE.BufferGeometry;
  readonly material: THREE.MeshBasicNodeMaterial;

  constructor() {
    const positions: number[] = [];
    const normals: number[] = [];
    const beam: number[] = [];
    const index: number[] = [];
    const n = 0.5 * BEAM_NEAR_WIDTH;
    const f = 0.5 * BEAM_FAR_WIDTH;
    const tilt = new THREE.Matrix4().makeRotationX(-DROOP);
    const p = new THREE.Vector3();
    const q = new THREE.Vector3();
    for (const [x, y, z] of SUB_LAMPS) {
      // An upright quad (spread in y, normal along x) and a flat one (spread in x, normal along y).
      for (const upright of [true, false]) {
        const base = positions.length / 3;
        const corners: [number, number, number, number][] = [
          [-n, 0, 0, 0],
          [n, 0, 1, 0],
          [-f, -BEAM_LENGTH, 0, 1],
          [f, -BEAM_LENGTH, 1, 1],
        ];
        for (const [side, ahead, u, v] of corners) {
          p.set(upright ? 0 : side, upright ? side : 0, ahead).applyMatrix4(tilt);
          positions.push(x + p.x, y + p.y, z + p.z);
          q.set(upright ? 1 : 0, upright ? 0 : 1, 0).applyMatrix4(tilt).normalize();
          normals.push(q.x, q.y, q.z);
          beam.push(u, v);
        }
        index.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
      }
    }
    this.geometry = new THREE.BufferGeometry();
    this.geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    this.geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    this.geometry.setAttribute('beam', new THREE.Float32BufferAttribute(beam, 2));
    this.geometry.setIndex(index);
    this.geometry.computeBoundingSphere();
    const m = new THREE.MeshBasicNodeMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide });
    const uv = attribute('beam', 'vec2');
    // Along: 0 at the lamp, 1 at the far end. Across: 0 on the beam's middle line, 1 at its edge.
    const along = uv.y;
    const across = uv.x.sub(0.5).abs().mul(2);
    // Turned edge-on to the view, a quad fades out: the crossed pair always shows its soft face, never a line.
    const facing = normalView.dot(positionViewDirection).abs();
    const fade = smoothstep(0, 0.06, along).mul(float(1).sub(along).pow(2)).mul(smoothstep(1, 0.2, across)).mul(facing);
    m.colorNode = vec3(0.78, 0.9, 1.0).mul(fade.mul(GLOW));
    m.opacityNode = float(1);
    m.toneMapped = true;
    this.material = m;
  }

  /** A mesh of the beams for one sub, to hang on its hull's frame. */
  mesh(): THREE.Mesh {
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.name = 'sub beams';
    mesh.renderOrder = 2;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.frustumCulled = false;
    mesh.visible = false;
    return mesh;
  }

  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}
