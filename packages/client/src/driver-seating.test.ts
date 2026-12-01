import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import type { AssetLibrary } from './assets';
import { carBounds, roofTop, type CarPose } from './car-fleet';
import { driverFit, POLICE_STYLE, STYLES, styleFor, type CarStyle } from './car-styles';
import { DriversView } from './drivers-view';
import { PED_CAST, POLICE_CAST } from './pedestrians-view';
import { leanBody, MAX_LEAN, seatBody } from './seated-pose';
import { CHEETAH } from '@game/shared';
import { loadGlb } from './test/glb';

/**
 * Traffic drivers posed on the real Rocketbox rigs, in every car, turned every way: the legs stay in the footwell.
 * The thighs hang off the spine bone in these rigs, so a lean of the trunk that forgets them swings the legs up
 * through the windscreen (the pickup driver whose feet stuck out of the glass).
 */

const camera = new THREE.PerspectiveCamera();
const bone = (model: THREE.Object3D, name: string): THREE.Object3D => model.getObjectByName(name) ?? model.getObjectByName(name.replace(/_/g, ' '))!;

/** A car model fitted as the fleet fits it (car-fleet setModel), for its roof. */
async function fittedRoof(style: CarStyle): Promise<number> {
  const model = (await loadGlb(`models/${style.model}.glb`)).scene;
  const size = carBounds(model, style.shadow).getSize(new THREE.Vector3());
  const root = new THREE.Group();
  root.add(model);
  model.scale.setScalar((CHEETAH.halfLength * 2) / Math.max(size.x, size.z));
  if (size.x > size.z) model.rotation.y = Math.PI / 2;
  root.updateMatrixWorld(true);
  model.position.y -= carBounds(model, style.shadow).min.y;
  root.updateMatrixWorld(true);
  return roofTop(root)!.y;
}

/** The car id of the first car drawn in `style`. */
function idFor(style: CarStyle): number {
  const police = style === POLICE_STYLE;
  for (let id = 1; id < 5000; id++) if (styleFor(id, police, STYLES.length) === style) return id;
  throw new Error(style.id);
}

/** Each joint of the seated body, in the car's frame (forward -Z, road at y = 0). */
function joints(view: DriversView, car: CarPose) {
  const root = view.group.children[0]!;
  const body = root.children[0]!;
  root.updateMatrixWorld(true);
  const inv = new THREE.Matrix4().makeRotationY(car.yaw).setPosition(car.x, car.y, car.z).invert();
  const at = (name: string) => bone(body, name).getWorldPosition(new THREE.Vector3()).applyMatrix4(inv);
  return { body, hip: at('Bip01_Pelvis'), head: at('Bip01_Head'), legs: (['L', 'R'] as const).map((s) => ({ knee: at(`Bip01_${s}_Calf`), foot: at(`Bip01_${s}_Foot`) })), hands: (['L', 'R'] as const).map((s) => at(`Bip01_${s}_Hand`)) };
}

const models = [...new Set([...PED_CAST, ...POLICE_CAST].map((c) => c.model))];

describe('traffic drivers on the real rigs', () => {
  it('keeps the legs in place when the trunk leans back and forth, wherever the car has turned the body', async () => {
    const model = (await loadGlb('models/characters/civilian-2.glb')).scene;
    seatBody(model);
    const car = new THREE.Group();
    car.rotation.y = 1.3;
    car.add(model);
    car.updateMatrixWorld(true);
    const foot = () => bone(model, 'Bip01_L_Foot').getWorldPosition(new THREE.Vector3());
    const head = () => bone(model, 'Bip01_Head').getWorldPosition(new THREE.Vector3());
    const foot0 = foot();
    const head0 = head();
    leanBody(model, MAX_LEAN);
    // The head drops back toward the seat; the feet barely move (the thigh joints ride a few cm on the spine).
    expect(head().y).toBeLessThan(head0.y - 0.01);
    expect(head().distanceTo(head0)).toBeGreaterThan(0.05);
    expect(foot().distanceTo(foot0)).toBeLessThan(0.08);
    leanBody(model, 0);
    expect(head().distanceTo(head0)).toBeLessThan(1e-3);
    expect(foot().distanceTo(foot0)).toBeLessThan(1e-3);
  });

  it('moves a driver to their own car\'s seat once its model loads (until then the car is drawn as the first style)', async () => {
    const taxi = STYLES.find((s) => s.id === 'taxi')!;
    let drawn: CarStyle = STYLES[0]!;
    const assets = { has: () => true, instantiate: async (id: string) => (await loadGlb(`models/${id}.glb`)).scene } as unknown as AssetLibrary;
    const view = new DriversView(assets, new THREE.MeshBasicMaterial(), 2, 60, PED_CAST.length, 0, (c, out) => out.makeRotationY(c.yaw).setPosition(c.x, c.y, c.z), STYLES.length, () => Infinity, () => driverFit(drawn));
    const car: CarPose = { id: idFor(taxi), x: 0, y: 0, z: 0, yaw: 0.7, wrecked: false, occupant: 2 };
    view.update([car], camera);
    for (let i = 0; i < 200 && !view.group.children[0]?.children[0]?.getObjectByName('Bip01_Pelvis'); i++) await new Promise((r) => setTimeout(r, 1));
    view.update([car], camera);
    expect(joints(view, car).hip.distanceTo(STYLES[0]!.seat)).toBeLessThan(0.02);
    drawn = taxi;
    view.update([car], camera);
    const { hip, legs } = joints(view, car);
    expect(hip.distanceTo(taxi.seat)).toBeLessThan(0.02);
    for (const { foot } of legs) expect(foot.y).toBeLessThan(taxi.cabin.floor + 0.15);
    view.dispose();
  });

  for (const style of [...STYLES, POLICE_STYLE]) {
    it(`sits every cast body in the ${style.id} with its feet in the footwell, at any heading, before and after the car loads`, async () => {
      const roof = await fittedRoof(style);
      // Before the car's model has loaded the fleet reports its placeholder roof (1.1 m): a body in a tall car leans
      // and shrinks for it, then sits up again once the real roof is measured, by then turned with the car.
      let roofNow = 1.1;
      const police = style === POLICE_STYLE;
      const casts = police ? POLICE_CAST : PED_CAST;
      for (const yaw of [0, 1.3, Math.PI, -2.2]) {
        const car: CarPose = { id: idFor(style), x: 40, y: 0, z: -12, yaw, wrecked: false, occupant: 1, police };
        for (let look = 0; look < casts.length; look++) {
          const cast = casts[look]!;
          if (!models.includes(cast.model)) continue;
          const assets = { has: () => true, instantiate: async (id: string) => (await loadGlb(`models/${id}.glb`)).scene } as unknown as AssetLibrary;
          const view = new DriversView(assets, new THREE.MeshBasicMaterial(), 2, 60, PED_CAST.length, 0, (c, out) => out.makeRotationY(c.yaw).setPosition(c.x, c.y, c.z), STYLES.length, () => roofNow);
          roofNow = 1.1;
          const c = { ...car, occupant: 1 + look + (police ? 1000 : 0) };
          view.update([c], camera);
          for (let i = 0; i < 200 && !(view.group.children[0]?.children[0] as THREE.Object3D | undefined)?.getObjectByName('Bip01_Pelvis'); i++) await new Promise((r) => setTimeout(r, 1));
          view.update([c], camera);
          roofNow = roof;
          view.update([c], camera);
          const { body, hip, head, legs, hands } = joints(view, c);
          const tag = `${style.id} yaw ${yaw.toFixed(1)} ${cast.model}`;
          const fit = driverFit(style);
          const scale = body.scale.x;
          // On the seat.
          expect(hip.distanceTo(style.seat), tag).toBeLessThan(0.02);
          for (const { knee, foot } of legs) {
            // Thighs forward along the cushion, the knees never up above the lap (the legs through the windscreen).
            expect(knee.z, tag).toBeLessThan(hip.z - 0.25);
            expect(knee.y, tag).toBeLessThan(hip.y + 0.3);
            expect(Math.abs(knee.x - hip.x), tag).toBeLessThan(0.2);
            // Heels on the footwell floor, short of the toe board, straight ahead of the hip.
            expect(foot.y, tag).toBeGreaterThan(fit.floor + 0.03);
            expect(foot.y, tag).toBeLessThan(fit.floor + 0.15);
            expect(foot.z, tag).toBeGreaterThan(fit.pedals + 0.05);
            expect(foot.z, tag).toBeLessThan(hip.z - 0.35);
            expect(Math.abs(foot.x - hip.x), tag).toBeLessThan(0.2);
          }
          // Hands on the rim of the wheel.
          for (const hand of hands) {
            expect(Math.abs(hand.z - fit.wheel.z), `${tag} hand z`).toBeLessThan(0.1);
            const off = Math.hypot(hand.x - fit.wheel.x, hand.y - fit.wheel.y);
            expect(off, tag).toBeGreaterThan(0.05);
            expect(off, tag).toBeLessThan(0.2);
          }
          // Upright, over the hip, the head under the headliner.
          expect(head.y - hip.y, tag).toBeGreaterThan(0.35 * scale);
          expect(Math.abs(head.x - hip.x), `${tag} head x`).toBeLessThan(0.08);
          expect(head.y + 0.2 * scale, tag).toBeLessThan(style.cabin.roof);
          view.dispose();
        }
      }
    });
  }
});
