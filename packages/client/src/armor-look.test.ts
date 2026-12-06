import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { bakePaintFrame, humveeMaterial, PAINT_AT, tankMaterial, weatheredPaint } from './armor-look';
import { blackHawkMaterial } from './aircraft-look';

describe('motor pool finish', () => {
  it("cuts the tank's paint to a trace of metal (its metalness map mirrored the sky as chrome)", () => {
    const hull = new THREE.MeshStandardMaterial({ name: 'Material_001', metalness: 1, metalnessMap: new THREE.Texture() });
    const painted = tankMaterial(hull) as THREE.MeshStandardMaterial;
    expect(painted).not.toBe(hull);
    expect(painted.metalness).toBeLessThan(0.1);
    expect(painted.metalnessMap).toBe(hull.metalnessMap);
    // The track links: blended in the model, cut out here, still steel.
    const links = tankMaterial(new THREE.MeshStandardMaterial({ name: 'Material_002', metalness: 1, transparent: true })) as THREE.MeshStandardMaterial;
    expect(links.transparent).toBe(false);
    expect(links.alphaTest).toBeGreaterThan(0);
    expect(links.metalness).toBe(1);
  });

  it("darkens only the Humvee atlas that holds its tyres, and keeps its colour as a factor (wrecks still char)", () => {
    const tyres = humveeMaterial(new THREE.MeshStandardMaterial({ name: 'mat_1-HMMWV_Utility_mat3_D.jpg', map: new THREE.Texture() })) as THREE.MeshStandardNodeMaterial;
    expect(tyres.colorNode).toBeTruthy();
    expect(tyres.map).toBeTruthy();
    expect(humveeMaterial(new THREE.MeshStandardMaterial({ name: 'mat_0-HMMWV_Utility_mat1_D.jpg' }))).toBeNull();
  });

  it("weathers the HIMARS's flat paint in the model's own metres, baked once per mesh", () => {
    const model = new THREE.Group();
    const wheel = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial());
    wheel.position.set(1, 0.5, 2);
    wheel.scale.setScalar(0.5);
    model.add(wheel);
    model.position.set(100, 0, 100);
    bakePaintFrame(model);
    const at = wheel.geometry.getAttribute(PAINT_AT);
    // A corner (0.5, 0.5, 0.5) of the box lands at the wheel's place in the model plus half its scale.
    expect([at.getX(0), at.getY(0), at.getZ(0)]).toEqual([1.25, 0.75, 2.25]);
    const paint = weatheredPaint(new THREE.MeshStandardMaterial({ name: 'lambert1', color: new THREE.Color(0.09, 0.1, 0.05) }));
    expect(paint.colorNode).toBeTruthy();
    expect(paint.color.g).toBeCloseTo(0.1);
  });

  it("paints the Black Hawk's opaque skin olive drab and leaves its glass and pilots alone", () => {
    expect(blackHawkMaterial(new THREE.MeshStandardMaterial({ name: 'mat_8-fuselage.jpg', map: new THREE.Texture() }))).toBeTruthy();
    expect(blackHawkMaterial(new THREE.MeshStandardMaterial({ name: 'mat_7-default-grey.jpg', transparent: true, opacity: 0.16 }))).toBeNull();
    expect(blackHawkMaterial(new THREE.MeshStandardMaterial({ name: 'mat_0-Plt.jpg', map: new THREE.Texture() }))).toBeNull();
  });
});
