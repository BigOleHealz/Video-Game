import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { carcassBites, MarinePhase, marineScale, Species, SPECIES, WATER_LEVEL, type MarineSnapshot } from '@game/shared';
import { SeaLife, type TearEvent } from './sea-life';
import { Manatees, standInGeometry } from './manatee';

const shark = (over: Partial<MarineSnapshot> = {}): MarineSnapshot => ({ id: 1, species: Species.Shark, phase: MarinePhase.Cruise, x: 0, y: WATER_LEVEL - 1, z: -10, yaw: 0, pitch: 0, target: 0, ...over });

function camera(): THREE.PerspectiveCamera {
  const c = new THREE.PerspectiveCamera();
  c.position.set(0, 2, 0);
  c.updateMatrixWorld();
  return c;
}

describe('sea life view', () => {
  it('draws the nearest few within range, and lets the rest go', () => {
    // Without assets every animal is the code-built body, which is enough to test the choice.
    const life = new SeaLife(null, { count: 2, range: 50, lod: 0 });
    const cam = camera();
    const animals = [shark({ id: 1, z: -40 }), shark({ id: 2, z: -10 }), shark({ id: 3, z: -20 }), shark({ id: 4, z: -80 })];
    life.update(animals, cam, 1 / 60);
    expect(life.drawn).toBe(2);
    // Stand-ins for the missing shark model, drawn in the herd's single instanced draw.
    const herd = life.group.getObjectByName('manatees') as THREE.Mesh;
    expect(life.group.children).toEqual([herd]);
    expect((herd.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(2);
    expect(life.jaws(2, new THREE.Vector3())).not.toBeNull();
    expect(life.jaws(1, new THREE.Vector3())).toBeNull();
    life.update([shark({ id: 1, z: -5 })], cam, 1 / 60);
    expect((herd.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(1);
    expect(life.jaws(2, new THREE.Vector3())).toBeNull();
    life.dispose();
  });

  it('puts the jaws at the nose, ahead along the heading and pitch', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const a = shark({ yaw: Math.PI / 2, pitch: 0.3 });
    life.update([a], camera(), 1 / 60);
    const jaw = life.jaws(1, new THREE.Vector3())!;
    const half = (SPECIES[Species.Shark].length / 2) * marineScale(1);
    // Heading -X, nose up.
    expect(jaw.x).toBeLessThan(a.x - half * 0.8);
    expect(jaw.y).toBeGreaterThan(a.y + half * 0.2);
    expect(Math.abs(jaw.z - a.z)).toBeLessThan(0.05);
    life.dispose();
  });

  it('puts blood in the water on a bite and a kill, and rolls the dead belly up', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const blood: { y: number; amount: number }[] = [];
    life.onBlood = (_x, y, _z, amount) => blood.push({ y, amount });
    const cam = camera();
    life.update([shark({ phase: MarinePhase.Charge })], cam, 1 / 60);
    life.update([shark({ phase: MarinePhase.Bite, y: WATER_LEVEL + 0.5 })], cam, 1 / 60);
    expect(blood).toHaveLength(1);
    // Under the surface even when the bite breaks it.
    expect(blood[0]!.y).toBeLessThan(WATER_LEVEL);
    life.update([shark({ phase: MarinePhase.Feed })], cam, 1 / 60);
    expect(blood.at(-1)!.amount).toBeGreaterThan(1);
    for (let i = 0; i < 300; i++) life.update([shark({ phase: MarinePhase.Dead })], cam, 1 / 60);
    // Belly up: the body's up axis (the instance matrix's second column) points down.
    const herd = life.group.getObjectByName('manatees') as THREE.Mesh;
    const rows = [0, 1, 2].map((r) => herd.geometry.getAttribute(`mRow${r}`) as THREE.InstancedBufferAttribute);
    expect(rows[1]!.getY(0)).toBeLessThan(0);
    life.dispose();
  });
});

describe('shark bite blood', () => {
  it('calls for the bite cloud on each bite, a bigger one on the kill, and still on a kill whose bite fell between two frames', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const bites: { y: number; amount: number }[] = [];
    life.onBite = (_x, y, _z, amount) => bites.push({ y, amount });
    const cam = camera();
    life.update([shark({ phase: MarinePhase.Charge })], cam, 1 / 60);
    life.update([shark({ phase: MarinePhase.Bite, y: WATER_LEVEL + 0.5 })], cam, 1 / 60);
    expect(bites.map((b) => b.amount)).toEqual([1]);
    expect(bites[0]!.y).toBeLessThan(WATER_LEVEL);
    life.update([shark({ phase: MarinePhase.Feed })], cam, 1 / 60);
    expect(bites.map((b) => b.amount)).toEqual([1, 3]);
    // A low frame rate can step from the charge straight to the feed: the kill still bleeds, bigger.
    const slow = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const seen: number[] = [];
    slow.onBite = (_x, _y, _z, amount) => seen.push(amount);
    slow.update([shark({ phase: MarinePhase.Charge })], cam, 1);
    slow.update([shark({ phase: MarinePhase.Feed })], cam, 1);
    expect(seen).toEqual([4]);
    life.dispose();
    slow.dispose();
  });
});

const manatee = (over: Partial<MarineSnapshot> = {}): MarineSnapshot => ({ id: 20, species: Species.Manatee, phase: MarinePhase.Cruise, x: 0, y: WATER_LEVEL - 1.5, z: -10, yaw: 0, pitch: 0, target: 0, ...over });

describe('manatees', () => {
  it('draws manatees and calves in one instanced draw, each its own length, a calf chubbier', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    life.update([manatee(), manatee({ id: 21, species: Species.ManateeCalf, x: 1 })], camera(), 1 / 60, 100);
    const herd = life.group.getObjectByName('manatees') as THREE.Mesh;
    expect(life.group.children).toEqual([herd]);
    const g = herd.geometry as THREE.InstancedBufferGeometry;
    expect(g.instanceCount).toBe(2);
    const rows = [0, 1, 2].map((r) => g.getAttribute(`mRow${r}`) as THREE.InstancedBufferAttribute);
    // Column lengths of the matrix: girth (x, y) and length (z).
    const scale = (i: number, c: 'x' | 'y' | 'z') => Math.hypot(...rows.map((r) => (c === 'x' ? r.getX(i) : c === 'y' ? r.getY(i) : r.getZ(i))));
    expect(scale(0, 'z')).toBeCloseTo(SPECIES[Species.Manatee].length * marineScale(20), 3);
    expect(scale(1, 'z')).toBeCloseTo(SPECIES[Species.ManateeCalf].length * marineScale(21), 3);
    expect(scale(1, 'x') / scale(1, 'z')).toBeGreaterThan(scale(0, 'x') / scale(0, 'z'));
    // Translation is the body's centre.
    expect(rows[0]!.getW(1)).toBeCloseTo(1, 5);
    expect(rows[2]!.getW(0)).toBeCloseTo(-10, 5);
    life.dispose();
  });

  it('draws a whole group under its own cap, beside the other animals\' cap', () => {
    const life = new SeaLife(null, { count: 1, range: 100, lod: 0, manatees: 5 });
    const group = [0, 1, 2, 3, 4, 5].map((i) => manatee({ id: 30 + i, x: i * 2 }));
    life.update([shark({ id: 1, z: -5 }), shark({ id: 2, z: -6 }), ...group], camera(), 1 / 60, 10);
    // One shark (the nearer) and the five nearest manatees.
    expect(life.drawn).toBe(6);
    expect(life.jaws(1, new THREE.Vector3())).not.toBeNull();
    expect(life.jaws(2, new THREE.Vector3())).toBeNull();
    life.dispose();
  });

  it('dips its head to graze, and splashes once when its nostrils break the surface', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const herd = life.group.getObjectByName('manatees') as THREE.Mesh;
    const pose = herd.geometry.getAttribute('mPose') as THREE.InstancedBufferAttribute;
    for (let i = 0; i < 120; i++) life.update([manatee({ phase: MarinePhase.Graze })], camera(), 1 / 60, i);
    expect(pose.getZ(0)).toBeGreaterThan(0.4);
    const breaths: number[] = [];
    life.onBreath = (_x, _z, size) => breaths.push(size);
    const half = (SPECIES[Species.Manatee].length / 2) * marineScale(20);
    const under = manatee({ phase: MarinePhase.Breathe, pitch: 0.34, y: WATER_LEVEL - 1.2 });
    const up = { ...under, y: WATER_LEVEL - Math.sin(0.34) * half - 0.12 * half + 0.01 };
    life.update([under], camera(), 1 / 60, 200);
    expect(breaths).toHaveLength(0);
    for (let i = 0; i < 10; i++) life.update([up], camera(), 1 / 60, 201 + i);
    expect(breaths).toHaveLength(1);
    life.dispose();
  });

  it('draws only what was added this frame, and nothing when none were', () => {
    const m = new Manatees(4);
    const matrix = new THREE.Matrix4();
    m.begin();
    m.add({ matrix, stroke: 1, effort: 0.5, nod: 0, seed: 0.3 });
    m.add({ matrix, stroke: 2, effort: 0, nod: 1, seed: 0.6 });
    m.end();
    expect((m.mesh.geometry as THREE.InstancedBufferGeometry).instanceCount).toBe(2);
    expect(m.mesh.visible).toBe(true);
    m.begin();
    m.end();
    expect(m.mesh.visible).toBe(false);
    m.dispose();
  });

  it('has a stand-in of a manatee\'s proportions: about a third as wide as long, the paddle as wide as the body', () => {
    const g = standInGeometry();
    g.computeBoundingBox();
    const size = g.boundingBox!.getSize(new THREE.Vector3());
    expect(size.z).toBeCloseTo(1, 1);
    expect(size.x / size.z).toBeGreaterThan(0.28);
    expect(size.x / size.z).toBeLessThan(0.4);
    g.dispose();
  });

  it('jerks a parried shark in a burst of blood and spray, with spears riding its body', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const blood: number[] = [];
    const churn: number[] = [];
    life.onBlood = (_x, _y, _z, amount) => blood.push(amount);
    life.onChurn = (_x, _z, size) => churn.push(size);
    life.update([shark({ phase: MarinePhase.Charge })], camera(), 1 / 60);
    expect(life.mount(1)).not.toBeNull();
    expect(churn).toHaveLength(0);
    life.update([shark({ phase: MarinePhase.Flinch })], camera(), 1 / 60);
    expect(churn).toHaveLength(1);
    expect(blood.length).toBeGreaterThan(0);
    const views = (life as unknown as { views: Map<number, { root: THREE.Group }> }).views;
    const rest = new THREE.Quaternion();
    const root = views.get(1)!.root;
    life.update([shark({ phase: MarinePhase.Charge })], camera(), 1 / 60);
    rest.copy(root.quaternion);
    life.update([shark({ phase: MarinePhase.Flinch })], camera(), 1 / 60);
    // Thrown off its heading at once, and one splash for the whole flinch.
    expect(root.quaternion.angleTo(rest)).toBeGreaterThan(0.3);
    life.update([shark({ phase: MarinePhase.Flinch })], camera(), 1 / 60);
    expect(churn).toHaveLength(2);
    // The mount follows the body: the shark's place is in the matrix.
    const at = new THREE.Vector3().setFromMatrixPosition(life.mount(1)!.matrix);
    expect(at.toArray()).toEqual([0, WATER_LEVEL - 1, -10]);
    // Gone from the water (blown apart or out of range): nothing to ride.
    life.update([], camera(), 1 / 60);
    expect(life.mount(1)).toBeNull();
    life.dispose();
  });

  it('shrinks a floating body by each chunk torn off it, throws the chunk from the jaws that took it, and draws nothing when it is eaten', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const tears: TearEvent[] = [];
    life.onTear = (e) => tears.push(e);
    const cam = camera();
    const herd = life.group.getObjectByName('manatees') as THREE.Mesh;
    const geometry = herd.geometry as THREE.InstancedBufferGeometry;
    const body = (bites: number): MarineSnapshot => ({ id: 9, species: Species.Dolphin, phase: MarinePhase.Dead, x: 0, y: WATER_LEVEL - 0.25, z: -8, yaw: 0, pitch: 0, target: bites });
    // The shark tearing at it, nose on the body from the south.
    const tearing = shark({ id: 1, phase: MarinePhase.Tear, target: 9, z: -8 + 2.2, y: WATER_LEVEL - 0.4 });
    // Whole and floating: the body's matrix length is its full length.
    life.update([body(0)], cam, 1 / 60);
    // The first instance's length: its matrix's z column, read down the three rows.
    const length = (): number => Math.hypot(...[0, 1, 2].map((r) => (geometry.getAttribute(`mRow${r}`) as THREE.InstancedBufferAttribute).getZ(0)));
    const whole = length();
    expect(tears).toHaveLength(0);
    life.update([body(0), tearing], cam, 1 / 60);
    life.update([body(1), tearing], cam, 1 / 60);
    expect(tears).toHaveLength(1);
    // From the shark's jaws, just under the surface, and not the last.
    expect(tears[0]!.z).toBeGreaterThan(-8);
    expect(tears[0]!.z).toBeLessThan(-8 + 1);
    expect(tears[0]!.y).toBeLessThan(WATER_LEVEL);
    expect(tears[0]!.last).toBe(false);
    // Several chunks gone between two frames: thrown in one go.
    life.update([body(3), tearing], cam, 1 / 60);
    expect(tears.at(-1)!.count).toBe(2);
    const all = carcassBites(Species.Dolphin);
    life.update([body(all - 1)], cam, 1 / 60);
    expect(geometry.instanceCount).toBe(1);
    // Down to a scrap of itself.
    expect(length()).toBeLessThan(whole * 0.5);
    life.update([body(all)], cam, 1 / 60);
    expect(tears.at(-1)!.last).toBe(true);
    expect(life.tears).toBe(all);
    // Nothing left to draw.
    expect(geometry.instanceCount).toBe(0);
    life.dispose();
  });

  it('a body that comes into view already part eaten throws nothing for the chunks gone before', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const tears: TearEvent[] = [];
    life.onTear = (e) => tears.push(e);
    life.update([{ id: 9, species: Species.Manatee, phase: MarinePhase.Dead, x: 0, y: WATER_LEVEL - 0.25, z: -8, yaw: 0, pitch: 0, target: 4 }], camera(), 1 / 60);
    expect(tears).toHaveLength(0);
    life.dispose();
  });
});

describe('alligator calls', () => {
  it('growls as it lunges and as it rolls, hisses as it slides off its bank, and says nothing while it just swims', () => {
    const life = new SeaLife(null, { count: 5, range: 100, lod: 0 });
    const calls: string[] = [];
    life.onGatorCall = (_at, kind) => calls.push(kind);
    const cam = camera();
    const gator = (phase: MarinePhase) => [shark({ species: Species.Alligator, phase })];
    life.update(gator(MarinePhase.Bask), cam, 1 / 60);
    life.update(gator(MarinePhase.Retreat), cam, 1 / 60);
    life.update(gator(MarinePhase.Cruise), cam, 1 / 60);
    life.update(gator(MarinePhase.Stalk), cam, 1 / 60);
    life.update(gator(MarinePhase.Charge), cam, 1 / 60);
    life.update(gator(MarinePhase.Bite), cam, 1 / 60);
    life.update(gator(MarinePhase.Feed), cam, 1 / 60);
    // After a bite it swims off without a sound, and a shark's charge is silent.
    life.update(gator(MarinePhase.Retreat), cam, 1 / 60);
    life.update([shark({ id: 2, phase: MarinePhase.Cruise })], cam, 1 / 60);
    life.update([shark({ id: 2, phase: MarinePhase.Charge })], cam, 1 / 60);
    expect(calls).toEqual(['hiss', 'growl', 'growl']);
    life.dispose();
  });
});
