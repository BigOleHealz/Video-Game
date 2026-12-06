import * as THREE from 'three/webgpu';
import { tonesOf } from './outfit-dye';
import { roll } from './ped-style';

/**
 * Head swaps for the street cast's women: a passer-by can wear another woman's head (face, scalp and hair cards) on her
 * own body, so a tier holding a handful of women scans shows many more faces. Every Rocketbox woman shares one skeleton
 * (same 80 joints in the same order, same bind pose) and one neck ring (the head's lowest vertex sits at the same point
 * on every one of them), so a head drops onto any of the bodies without a seam. The men's statures differ, so their
 * necks don't line up: no swaps for men.
 *
 * Only heads of bodies the tier already holds are used, so a swap downloads nothing and holds no extra texture.
 */

/** Women whose heads and bodies take part: bare-headed scans (civilian-36 wears a headscarf, civilian-1 is every new player's body). */
export const HEAD_SWAP: ReadonlySet<string> = new Set([
  'characters/civilian-3', 'characters/civilian-5', 'characters/civilian-10', 'characters/civilian-11', 'characters/civilian-12',
  'characters/civilian-14', 'characters/civilian-15', 'characters/civilian-16', 'characters/civilian-27', 'characters/civilian-28',
  'characters/civilian-29',
]);

/** Share of eligible people who keep their own head. */
export const KEEP_OWN_HEAD = 0.4;
/** How far a donor's skin may be from the body's (luma, and chroma per channel, in the tones' YCbCr) before the neck shows it. */
const MAX_LUMA = 0.035;
const MAX_CHROMA = 0.025;

/** Whether a head from `donor` matches the skin of `body`'s neck, arms and hands. */
export function skinMatches(body: string, donor: string): boolean {
  const a = tonesOf(body)?.skinYcc;
  const b = tonesOf(donor)?.skinYcc;
  if (!a || !b) return false;
  return Math.abs(a[0]! - b[0]!) <= MAX_LUMA && Math.abs(a[1]! - b[1]!) <= MAX_CHROMA && Math.abs(a[2]! - b[2]!) <= MAX_CHROMA;
}

/** The model whose head person `id` wearing `model` gets, from the bodies the tier holds (`held`), or null for their own. */
export function headDonor(id: number, model: string, held: readonly string[]): string | null {
  if (!HEAD_SWAP.has(model) || roll(id, 21) < KEEP_OWN_HEAD) return null;
  const donors = held.filter((m) => m !== model && HEAD_SWAP.has(m) && skinMatches(model, m));
  if (!donors.length) return null;
  return donors[Math.min(donors.length - 1, Math.floor(roll(id, 22) * donors.length))]!;
}

const partName = (o: THREE.Object3D): string => {
  const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
  return (Array.isArray(m) ? m[0]?.name : m?.name) ?? '';
};

/**
 * Puts `donor`'s head and hair cards on `model` (both instances of street-cast women): `model`'s own come off, and the
 * donor's geometry and materials (shared with the loaded scan) are bound to `model`'s skeleton. Run before any clip
 * plays and before shadows are set up. Returns whether it swapped; the caller drops `donor` (releaseClone) either way.
 */
export function swapHead(model: THREE.Object3D, donor: THREE.Object3D): boolean {
  let body: THREE.SkinnedMesh | null = null;
  const own: THREE.Object3D[] = [];
  const given: THREE.SkinnedMesh[] = [];
  model.traverse((o) => {
    if (!(o as THREE.SkinnedMesh).isSkinnedMesh) return;
    const name = partName(o);
    if (name.endsWith('_body')) body = o as THREE.SkinnedMesh;
    else if (name.endsWith('_head') || name.endsWith('_opacity')) own.push(o);
  });
  donor.traverse((o) => {
    const name = partName(o);
    if ((o as THREE.SkinnedMesh).isSkinnedMesh && (name.endsWith('_head') || name.endsWith('_opacity'))) given.push(o as THREE.SkinnedMesh);
  });
  const target = body as THREE.SkinnedMesh | null;
  if (!target?.parent || !given.some((g) => partName(g).endsWith('_head'))) return false;
  if (target.skeleton.bones.length !== given[0]!.skeleton.bones.length) return false;
  for (const o of own) {
    o.removeFromParent();
    // The removed meshes were the renderer's to draw: let it forget them (shared geometry and materials stay).
    (o as unknown as THREE.EventDispatcher<{ dispose: object }>).dispatchEvent({ type: 'dispose' });
  }
  for (const g of given) {
    const mesh = new THREE.SkinnedMesh(g.geometry, g.material);
    mesh.name = g.name;
    mesh.frustumCulled = g.frustumCulled;
    mesh.bind(target.skeleton, target.bindMatrix);
    target.parent.add(mesh);
  }
  return true;
}
