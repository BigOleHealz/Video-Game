import { describe, expect, it } from 'vitest';
import * as THREE from 'three/webgpu';
import { VehicleModel } from '@game/shared';
import { boatSeat, carSeat, gripPoint, seatAvatar, seatedScale, SeatKind, unseatAvatar } from './vehicle-seat';
import { STYLES } from './car-styles';

/** A Rocketbox-shaped body standing with its feet at y = 0, facing -Z: pelvis, spine to the head, arms and legs. */
function body(): THREE.Group {
  const avatar = new THREE.Group();
  const model = new THREE.Group();
  avatar.add(model);
  const bone = (name: string, parent: THREE.Object3D, x: number, y: number, z = 0): THREE.Object3D => {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(x, y, z);
    parent.add(o);
    return o;
  };
  const pelvis = bone('Bip01_Pelvis', model, 0, 0.95);
  const spine = bone('Bip01_Spine', pelvis, 0, 0.1);
  const chest = bone('Bip01_Spine1', spine, 0, 0.3);
  bone('Bip01_Head', chest, 0, 0.25);
  for (const [side, s] of [['L', -1], ['R', 1]] as const) {
    const upper = bone(`Bip01_${side}_UpperArm`, chest, s * 0.18, 0.15);
    const fore = bone(`Bip01_${side}_Forearm`, upper, s * 0.28, 0);
    bone(`Bip01_${side}_Hand`, fore, s * 0.26, 0);
    const thigh = bone(`Bip01_${side}_Thigh`, pelvis, s * 0.1, -0.05);
    const calf = bone(`Bip01_${side}_Calf`, thigh, 0, -0.42);
    bone(`Bip01_${side}_Foot`, calf, 0, -0.42);
  }
  return avatar;
}

const world = (avatar: THREE.Object3D, name: string): THREE.Vector3 => avatar.getObjectByName(name)!.getWorldPosition(new THREE.Vector3());

/** A vehicle turned and tipped somewhere in the world. */
const placed = (): THREE.Matrix4 => new THREE.Matrix4().compose(new THREE.Vector3(12, 0.4, -30), new THREE.Quaternion().setFromEuler(new THREE.Euler(0.05, 0.9, -0.08, 'YXZ')), new THREE.Vector3(1, 1, 1));

describe('players at the controls of a vehicle', () => {
  it('gives every hull a helm, the jet ski astride with its feet in the footwells', () => {
    for (const model of [VehicleModel.Paloma, VehicleModel.JetSki, VehicleModel.Speedboat, VehicleModel.Rib]) expect(boatSeat(model)).toBeTruthy();
    expect(boatSeat(VehicleModel.JetSki).kind).toBe(SeatKind.Straddle);
    expect(boatSeat(VehicleModel.JetSki).feet).toBeTruthy();
    expect(boatSeat(VehicleModel.Rib).kind).toBe(SeatKind.Stand);
  });

  it('seats a patrol boat\'s helmsman at the police boat\'s console, not up on the cruiser\'s flybridge', async () => {
    const { hullModel, POLICE_HULL } = await import('./marine');
    expect(hullModel({ model: VehicleModel.Paloma, police: true })).toBe(POLICE_HULL);
    expect(hullModel({ model: VehicleModel.Paloma })).toBe(VehicleModel.Paloma);
    expect(hullModel({})).toBe(VehicleModel.Paloma);
    const police = boatSeat(VehicleModel.Paloma, true);
    expect(police).not.toBe(boatSeat(VehicleModel.Paloma));
    // Standing on the RHIB's deck behind the console (the flybridge chair is 2.5 m up), the wheel ahead of the feet.
    expect(police.kind).toBe(SeatKind.Stand);
    expect(police.hip.y).toBeLessThan(0.6);
    expect(police.grip.z).toBeLessThan(police.hip.z);
  });

  it('paints the police RHIB matte charcoal with a near-black collar, leaving its other parts alone', async () => {
    const { policeLivery, POLICE_LIVERY } = await import('./marine');
    const mat = (name: string) => Object.assign(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.1 }), { name });
    const boat = new THREE.Group().add(new THREE.Mesh(new THREE.BoxGeometry(), [mat('Carbon_Fiber'), mat('Rubber'), mat('Glass')]));
    policeLivery(boat);
    const [hull, tube, glass] = ((boat.children[0] as THREE.Mesh).material as THREE.MeshStandardMaterial[]);
    expect(hull!.color.getHex()).toBe(POLICE_LIVERY.Carbon_Fiber!.color);
    expect(hull!.roughness).toBeGreaterThan(0.5);
    expect(tube!.color.getHex()).toBe(POLICE_LIVERY.Rubber!.color);
    expect(tube!.roughness).toBeGreaterThan(0.7);
    expect(glass!.color.getHex()).toBe(0xffffff);
  });

  it('letters POLICE on both sides of the RHIB\'s collar, facing outboard', async () => {
    const { drawPoliceDecal, policeDecals, POLICE_DECAL } = await import('./marine');
    const decals = policeDecals();
    const pos = decals.mesh.geometry.getAttribute('position');
    const normal = decals.mesh.geometry.getAttribute('normal');
    const sides = new Set<number>();
    for (let i = 0; i < pos.count; i++) {
      // Each band wraps the outboard side of the collar (the tube's skin runs out to x 1.77) and faces away from the hull.
      expect(Math.abs(pos.getX(i))).toBeGreaterThan(POLICE_DECAL.axis.x);
      expect(Math.abs(pos.getX(i))).toBeLessThan(1.8);
      expect(Math.sign(normal.getX(i))).toBe(Math.sign(pos.getX(i)));
      sides.add(Math.sign(pos.getX(i)));
    }
    expect([...sides].sort()).toEqual([-1, 1]);
    // Read from outside, the word runs left to right: the stern end of the starboard band (bow on the viewer's right)
    // and the bow end of the port band start the line (u 0), and the band's top edge is the canvas's top row (v 0).
    const uv = decals.mesh.geometry.getAttribute('uv');
    for (let i = 0; i < pos.count; i++) {
      const starboard = pos.getX(i) > 0;
      if (Math.abs(pos.getZ(i) - POLICE_DECAL.z1) < 1e-6) expect(uv.getX(i)).toBeCloseTo(starboard ? 0 : 1, 5);
      if (Math.abs(pos.getZ(i) - POLICE_DECAL.z0) < 1e-6) expect(uv.getX(i)).toBeCloseTo(starboard ? 1 : 0, 5);
    }
    const top = [...Array(pos.count).keys()].reduce((a, b) => (pos.getY(b) > pos.getY(a) ? b : a));
    expect(uv.getY(top)).toBeCloseTo(0, 5);
    decals.dispose();
    const text: string[] = [];
    const ctx = { fillRect: () => {}, fillText: (t: string) => text.push(t) } as unknown as CanvasRenderingContext2D;
    drawPoliceDecal(ctx, 1024, 64);
    expect(text).toEqual(['POLICE']);
  });

  it('wraps the lettering onto the loaded collar, in the model\'s frame wherever the model is placed', async () => {
    const { policeDecals, POLICE_DECAL } = await import('./marine');
    // Two straight tubes of radius 0.3 on the decal's axes, in a model sat at the keel's depth as marine.ts places it.
    const model = new THREE.Group();
    const tube = new THREE.CylinderGeometry(0.3, 0.3, 6, 32).rotateX(Math.PI / 2);
    for (const side of [1, -1]) {
      const mesh = new THREE.Mesh(tube, Object.assign(new THREE.MeshStandardMaterial(), { name: 'Rubber' }));
      mesh.position.set(side * POLICE_DECAL.axis.x, POLICE_DECAL.axis.y, 1);
      model.add(mesh);
    }
    model.position.y = -1.68;
    const decals = policeDecals(model);
    const pos = decals.mesh.geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const r = Math.hypot(Math.abs(pos.getX(i)) - POLICE_DECAL.axis.x, pos.getY(i) - POLICE_DECAL.axis.y);
      expect(r).toBeCloseTo(0.3 + POLICE_DECAL.lift, 2);
    }
    decals.dispose();
  });

  it('puts the pelvis on the seat of a turned and tipped car, and the hands on the wheel', () => {
    const avatar = body();
    const seat = carSeat(STYLES[0]!.seat);
    const m = placed();
    seatAvatar(avatar, seat, m, 0);
    expect(world(avatar, 'Bip01_Pelvis').distanceTo(seat.hip.clone().applyMatrix4(m))).toBeLessThan(1e-4);
    for (const [side, s] of [['L', -1], ['R', 1]] as const) {
      const grip = gripPoint(seat, s, 0, new THREE.Vector3()).applyMatrix4(m);
      expect(world(avatar, `Bip01_${side}_Hand`).distanceTo(grip)).toBeLessThan(0.01);
    }
    // Carried with the car: it sits tipped the way the car is.
    expect(avatar.quaternion.angleTo(new THREE.Quaternion().setFromRotationMatrix(m))).toBeLessThan(1e-4);
  });

  it('seats passengers where the server traces them: the front one mirrored across the car, hands in the lap', () => {
    const driver = carSeat(STYLES[1]!.seat);
    const front = carSeat(STYLES[1]!.seat, 1);
    const rear = carSeat(STYLES[1]!.seat, 3);
    expect(front.hip.x).toBeCloseTo(-driver.hip.x, 6);
    expect(front.hip.z).toBeCloseTo(driver.hip.z, 6);
    expect(rear.hip.z).toBeGreaterThan(driver.hip.z + 0.5);
    expect(driver.free).toBeUndefined();
    expect(front.free).toBe(true);
    const avatar = body();
    const m = placed();
    seatAvatar(avatar, front, m, 0);
    expect(world(avatar, 'Bip01_Pelvis').distanceTo(front.hip.clone().applyMatrix4(m))).toBeLessThan(1e-4);
    // Nothing to hold: both hands down in front of the hips, not up on a wheel.
    const inv = m.clone().invert();
    for (const side of ['L', 'R']) {
      const hand = world(avatar, `Bip01_${side}_Hand`).applyMatrix4(inv);
      expect(hand.y).toBeLessThan(front.hip.y + 0.2);
      expect(hand.z).toBeLessThan(front.hip.z);
    }
  });

  it('puts boat passengers aboard at the shared seat points: a pillion astride behind the jet ski\'s helm', () => {
    const helm = boatSeat(VehicleModel.JetSki);
    const pillion = boatSeat(VehicleModel.JetSki, false, 1);
    expect(pillion.kind).toBe(SeatKind.Straddle);
    expect(pillion.hip.z).toBeGreaterThan(helm.hip.z + 0.4);
    expect(pillion.feet!.z).toBeLessThan(pillion.hip.z);
    expect(boatSeat(VehicleModel.Rib, false, 1).kind).toBe(SeatKind.Stand);
    expect(boatSeat(VehicleModel.Speedboat, false, 1).hip.x).toBeLessThan(0);
  });

  it('turns the hands with the helm: a right turn drops the right hand and raises the left', () => {
    const seat = carSeat(STYLES[0]!.seat);
    const r0 = gripPoint(seat, 1, 0, new THREE.Vector3());
    const l0 = gripPoint(seat, -1, 0, new THREE.Vector3());
    expect(r0.y).toBeCloseTo(l0.y, 6);
    expect(gripPoint(seat, 1, 0.5, new THREE.Vector3()).y).toBeLessThan(r0.y);
    expect(gripPoint(seat, -1, 0.5, new THREE.Vector3()).y).toBeGreaterThan(l0.y);
    // Bars pivot instead: the right grip swings back toward the rider.
    const ski = boatSeat(VehicleModel.JetSki);
    expect(gripPoint(ski, 1, 0.3, new THREE.Vector3()).z).toBeGreaterThan(gripPoint(ski, 1, 0, new THREE.Vector3()).z);
  });

  it('sits a jet skier astride, feet in the footwells either side', () => {
    const avatar = body();
    const seat = boatSeat(VehicleModel.JetSki);
    const m = placed();
    seatAvatar(avatar, seat, m, 0);
    const inv = m.clone().invert();
    const l = world(avatar, 'Bip01_L_Foot').applyMatrix4(inv);
    const r = world(avatar, 'Bip01_R_Foot').applyMatrix4(inv);
    expect(l.x).toBeLessThan(-0.15);
    expect(r.x).toBeGreaterThan(0.15);
    expect(l.y).toBeLessThan(seat.hip.y - 0.2);
  });

  it('leans a rider over the bars by the same amount every frame, even when the clip holds still', () => {
    // The mixer leaves a bone alone when its clip value hasn't changed, so the lean must not add up frame on frame.
    const avatar = body();
    const seat = boatSeat(VehicleModel.JetSki);
    const m = placed();
    seatAvatar(avatar, seat, m, 0);
    const head = world(avatar, 'Bip01_Head');
    for (let i = 0; i < 10; i++) seatAvatar(avatar, seat, m, 0);
    expect(world(avatar, 'Bip01_Head').distanceTo(head)).toBeLessThan(1e-4);
  });

  it('stands a RIB driver on the deck at the console', () => {
    const avatar = body();
    const seat = boatSeat(VehicleModel.Rib);
    const m = placed();
    seatAvatar(avatar, seat, m, 0);
    expect(avatar.position.distanceTo(seat.hip.clone().applyMatrix4(m))).toBeLessThan(1e-4);
  });

  it('shrinks a seated body under a low roof no further than 80%, and never on an open boat', () => {
    const seat = carSeat(new THREE.Vector3(-0.37, 0.23, -0.22));
    expect(seatedScale(seat, 0.6, 2)).toBe(1);
    expect(seatedScale(seat, 0.85, 1.075)).toBeCloseTo((1.075 - 0.04 - 0.23) / 0.85, 4);
    expect(seatedScale(seat, 2, 1)).toBe(0.8);
    expect(seatedScale(boatSeat(VehicleModel.Speedboat), 2, Infinity)).toBe(1);
  });

  it('stands the body back up, full size and level, when it gets out', () => {
    const avatar = body();
    seatAvatar(avatar, carSeat(STYLES[0]!.seat), placed(), 0.4, 1.0);
    unseatAvatar(avatar);
    expect(avatar.rotation.x).toBe(0);
    expect(avatar.rotation.z).toBe(0);
    expect(avatar.scale.x).toBe(1);
  });
});
