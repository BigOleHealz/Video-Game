/**
 * Dev-only contact sheet (`/ped-sheet.html?body=<PED_CAST index>&setting=beach&ids=1,2,3`, not in the production build):
 * dresses people through the same pipeline the street uses (ped-style, head swap, dye, accessories) and draws one row of
 * them, so outfit combinations can be checked by eye. `window.__sheetDone` is set when the row is drawn.
 */
import * as THREE from 'three/webgpu';
import { AssetLibrary } from './assets';
import { dressModel } from './accessories';
import { dyeModel } from './outfit-dye';
import { headDonor, swapHead } from './head-swap';
import { PED_CAST, tierCast } from './pedestrians-view';
import { pedStyle, type PedSetting } from './ped-style';
import { releaseClone } from './release';

const q = new URLSearchParams(location.search);
const body = Number(q.get('body') ?? 0);
const setting = (q.get('setting') ?? 'beach') as PedSetting;
const ids = (q.get('ids') ?? '1,2,3,4,5,6').split(',').map(Number);

async function main(): Promise<void> {
  const renderer = new THREE.WebGPURenderer({ antialias: true, forceWebGL: q.has('webgl') });
  renderer.setPixelRatio(1);
  renderer.setSize(innerWidth, innerHeight);
  document.body.append(renderer.domElement);
  await renderer.init();
  const assets = new AssetLibrary(renderer);
  await assets.init();
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9fb4c8');
  scene.add(new THREE.HemisphereLight('#ffffff', '#8a7a60', 2.2));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.5);
  sun.position.set(2, 4, 4);
  scene.add(sun);
  const held = tierCast(PED_CAST.length).map((c) => c.model);
  const cast = PED_CAST[body]!;
  const gap = 1.1;
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]!;
    const female = cast.clips === 'rocketbox/female';
    const model = await assets.instantiate(cast.model, 0);
    const donorId = headDonor(id, cast.model, held);
    const donor = donorId ? await assets.instantiate(donorId, 0).catch(() => null) : null;
    const swapped = !!donor && swapHead(model, donor);
    if (donor) releaseClone(donor);
    const st = pedStyle(id, cast.model, female, setting);
    dyeModel(model, cast.model, swapped ? { ...st.dye, hat: null, hair: null } : st.dye);
    dressModel(model, cast.model, swapped ? { ...st, hat: 0, eyes: 0 } : st);
    model.rotation.y = Math.PI;
    model.position.x = (i - (ids.length - 1) / 2) * gap;
    scene.add(model);
  }
  const camera = new THREE.PerspectiveCamera(22, innerWidth / innerHeight, 0.1, 50);
  const span = ids.length * gap;
  camera.position.set(0, 1.0, Math.max(5, (span / 2) / Math.tan(THREE.MathUtils.degToRad(11)) / (innerWidth / innerHeight) * 1.0));
  camera.lookAt(0, 0.9, 0);
  for (let f = 0; f < 4; f++) {
    await renderer.renderAsync(scene, camera);
    await new Promise((r) => setTimeout(r, 300));
  }
  (window as unknown as { __sheetDone: boolean }).__sheetDone = true;
}
void main();
