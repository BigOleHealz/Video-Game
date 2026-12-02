import * as THREE from 'three/webgpu';

/**
 * Gives a loaded model (shared materials) the hall's light on copies of its materials, kept in `own` to free with the
 * room. Polished metal is satined on the way: chair and stool feet caught the hall's lamps as clusters of hot dots.
 */
export function lightCopies(root: THREE.Object3D, env: THREE.Texture | null, intensity: number, own: THREE.Material[]): void {
  const copies = new Map<THREE.Material, THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const mat = mesh.material as THREE.MeshStandardMaterial | undefined;
    if (!mesh.isMesh || !mat || Array.isArray(mat) || !mat.isMeshStandardMaterial) return;
    const satin = mat.metalness > 0.5 && mat.roughness < 0.45;
    if (!env && !satin) return;
    let copy = copies.get(mat) as THREE.MeshStandardMaterial | undefined;
    if (!copy) {
      copy = mat.clone();
      if (satin) copy.roughness = 0.55;
      if (env) {
        copy.envMap = env;
        copy.envMapIntensity = intensity;
      }
      copies.set(mat, copy);
      own.push(copy);
    }
    mesh.material = copy;
  });
}
