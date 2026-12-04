import * as THREE from 'three/webgpu';
import type { TropicalIslandPlan } from '@game/shared';

/** The cave's visual rock reads exactly the world-space triangles registered with Rapier. */
export class SunbreakCavesView {
  readonly group = new THREE.Group();
  private readonly source;
  private readonly centre: { x: number; z: number };
  private rock: THREE.Mesh | null = null;
  private readonly lamp = new THREE.PointLight(0xffe6b2, 0, 11, 2);
  private readonly material = new THREE.MeshStandardNodeMaterial({
    color: 0xd2c6a7, roughness: 0.96, metalness: 0, vertexColors: true, side: THREE.DoubleSide,
  });

  constructor(plan: TropicalIslandPlan) {
    const source = plan.land.interiorCollision?.[0];
    const dry = plan.pois.find((p) => p.id === 'sunbreak-dry-entry');
    if (!source || !dry) throw new Error('Sunbreak view needs shared collision triangles and the dry entry anchor');
    this.source = source;
    this.centre = { x: dry.x + 35, z: dry.z - 35 };
    this.group.name = 'Sunbreak Caves';
    this.lamp.name = 'automatic Sunbreak cave light';
    this.lamp.castShadow = false;
    this.group.add(this.lamp);
  }

  /** Build and release near detail with distance; the one pool light follows the visitor only at night. */
  update(camera: { x: number; z: number }, player: { x: number; y: number; z: number }, night: number, terrainHeight: (x: number, z: number) => number): void {
    const distance = Math.hypot(camera.x - this.centre.x, camera.z - this.centre.z);
    if (distance < 210 && !this.rock) this.load();
    if (distance > 350 && this.rock) this.unload();
    const nearCave = Math.hypot(player.x - this.centre.x, player.z - this.centre.z) < 105;
    const sheltered = nearCave && player.y + 0.3 < terrainHeight(player.x, player.z);
    this.lamp.intensity = sheltered ? Math.max(0, night) * 3.0 : 0;
    this.lamp.position.set(player.x, player.y + 1.3, player.z);
  }

  private load(): void {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(this.source.positions, 3));
    geometry.setIndex(new THREE.BufferAttribute(this.source.indices, 1));
    geometry.computeVertexNormals();
    const colours = new Float32Array(this.source.positions.length);
    for (let i = 0; i < colours.length; i += 3) {
      const y = this.source.positions[i + 1]!;
      const bed = Math.sin(this.source.positions[i]! * 0.37 + this.source.positions[i + 2]! * 0.21 + y * 1.4) * 0.045;
      const wet = y < -0.7 ? 0.67 : y < 0.35 ? 0.78 : 0.93;
      colours[i] = Math.min(1, (0.88 + bed) * wet);
      colours[i + 1] = Math.min(1, (0.85 + bed) * wet);
      colours[i + 2] = Math.min(1, (0.77 + bed) * wet);
    }
    geometry.setAttribute('color', new THREE.BufferAttribute(colours, 3));
    geometry.computeBoundingSphere();
    const rock = new THREE.Mesh(geometry, this.material);
    rock.name = 'shared Sunbreak cave rock';
    rock.receiveShadow = true;
    this.rock = rock;
    this.group.add(rock);
  }

  private unload(): void {
    if (!this.rock) return;
    this.rock.removeFromParent();
    this.rock.geometry.dispose();
    this.rock = null;
  }

  get triangles(): number { return this.source.indices.length / 3; }
  get loaded(): boolean { return this.rock !== null; }

  dispose(): void {
    this.unload();
    this.material.dispose();
    this.lamp.dispose();
    this.group.removeFromParent();
    this.group.clear();
  }
}
